import { randomBytes } from "node:crypto";
import { previewEntries } from "../code-space/preview";
import { updateCodeMeta, withCodeSpace } from "../code-space/service";
import type { PublishedApp } from "../code-space/types";
import type { Vault } from "../vault";
import { buildSite, PublishError } from "./bundle";
import { isLive, listAccounts, nameTaken, removeSite, TOKEN_PAGE, uploadSite, workersDev, type CloudAccount } from "./cloudflare";
import { deleteLink, readLink, saveLink } from "./store";

// 달그락이 만든 웹 화면을 사용자의 Cloudflare에 올린다.
// 처음 올리는 것은 사람이 화면에서 누른다(인터넷에 공개되는 일이라). 그 뒤로 같은 주소에 새 내용을 올리는 것은 AI도 부탁받으면 한다.

export type AppView = { entry: string; suggested: string; published: (PublishedApp & { changed: boolean }) | null; notes: string[]; problem: string | null };
export type PublishView = { account: string | null; tokenPage: string; apps: AppView[] };
type Who = { projectId: string; /** 프로젝트의 소유자(운영자는 null) */ ownerId: string | null; vault: Vault };

export const APP_NAME = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
const suggest = (projectId: string, entry: string) => { const folder = entry.split("/").slice(0, -1).pop()?.toLowerCase().replace(/[^a-z0-9-]/g, "") ?? ""; return `${folder && folder !== "web" ? folder.slice(0, 24) : "app"}-${projectId.slice(0, 6)}`.replace(/^-+/, ""); };
const opened = (who: Who) => withCodeSpace(who.projectId, who.ownerId, { create: false }, ({ space }) => space.files.map(({ path, content }) => ({ path, content })));

export async function publishView(who: Who): Promise<PublishView> {
  const [link, space] = [await readLink(who.vault), await opened(who)];
  return { account: link?.accountName ?? null, tokenPage: TOKEN_PAGE, apps: previewEntries(space.result).map((entry) => {
    const before = space.meta.published?.[entry] ?? null;
    try { const site = buildSite(space.result, entry, space.project.name); return { entry, suggested: suggest(who.projectId, entry), published: before && { ...before, changed: before.hash !== site.hash }, notes: site.notes, problem: null }; }
    catch (error) { if (!(error instanceof PublishError)) throw error; return { entry, suggested: suggest(who.projectId, entry), published: before && { ...before, changed: true }, notes: [], problem: error.message }; }
  }) };
}

/** 열쇠를 확인하고 잇는다. 계정이 여럿이면 고를 목록을 돌려준다 */
export async function connect(vault: Vault, token: string, accountId?: string): Promise<{ connected: true } | { pick: CloudAccount[] }> {
  const accounts = await listAccounts(token);
  if (!accounts.length) throw new PublishError("이 열쇠로 열 수 있는 Cloudflare 계정이 없어요. 열쇠를 다시 만들어 주세요.");
  const account = accountId ? accounts.find((a) => a.id === accountId) : accounts.length === 1 ? accounts[0] : null;
  if (!account) return { pick: accounts };
  await nameTaken(token, account.id, "-"); // 올릴 권한이 있는지 미리 본다
  await saveLink(vault, { token, accountId: account.id, accountName: account.name, at: new Date().toISOString() });
  return { connected: true };
}
export const disconnect = (vault: Vault) => deleteLink(vault.ownerId);

export class NeedsPerson extends PublishError {}
const busy = new Set<string>();

export async function publish(who: Who, input: { entry?: string; name?: string; by: "person" | "ai" }): Promise<{ app: PublishedApp; live: boolean; notes: string[]; same: boolean }> {
  const space = await opened(who);
  const entries = previewEntries(space.result), done = space.meta.published ?? {};
  const entry = input.entry ?? entries.find((e) => done[e]) ?? entries[0];
  if (!entry || !entries.includes(entry)) throw new PublishError(entries.length ? `그 화면이 없어요. 올릴 수 있는 화면: ${entries.join(", ")}` : "올릴 웹 화면(HTML 파일)이 아직 없어요.");
  const before = done[entry], link = await readLink(who.vault);
  const site = buildSite(space.result, entry, space.project.name);
  if (!link) throw new NeedsPerson("Cloudflare가 아직 연결되지 않았어요. 사람이 웹 화면의 '휴대폰 앱'에서 연결해요.");
  if (!before && input.by === "ai") throw new NeedsPerson("처음 올리는 것은 인터넷에 공개되는 일이라 사람이 웹 화면의 '휴대폰 앱'에서 눌러요. 그다음부터는 이 도구로 새 내용을 올릴 수 있어요.");
  // 다른 계정으로 바꿔 이었으면 전의 주소에 덮어쓸 수 없다: 새로 올리는 것으로 본다
  const same = !!before && before.accountId === link.accountId;
  if (before && !same && input.by === "ai") throw new NeedsPerson("연결한 Cloudflare 계정이 바뀌었어요. 사람이 웹 화면의 '휴대폰 앱'에서 한 번 다시 올려요.");
  const name = same ? before.name : (input.name ?? suggest(who.projectId, entry));
  if (!APP_NAME.test(name)) throw new PublishError("주소 이름은 영문 소문자·숫자·-로 3~40자예요.");
  const lock = `${link.accountId}/${name}`;
  if (busy.has(lock)) throw new PublishError("지금 올리는 중이에요. 끝나면 다시 눌러 주세요.");
  busy.add(lock);
  try {
    // 그 계정에 이미 있는 다른 프로그램을 덮어쓰지 않는다
    if (!same && await nameTaken(link.token, link.accountId, name)) throw new PublishError(`${name}은(는) 이 계정에서 이미 쓰는 이름이에요. 다른 이름으로 바꿔 주세요.`);
    const subdomain = await workersDev(link.token, link.accountId, () => `dalgrak-${randomBytes(4).toString("hex")}`);
    await uploadSite(link.token, link.accountId, name, site);
    const app: PublishedApp = { name, url: `https://${name}.${subdomain}.workers.dev${site.start}`, accountId: link.accountId, hash: site.hash, at: new Date().toISOString() };
    await updateCodeMeta(who.projectId, who.ownerId, (meta) => { meta.published = { ...meta.published, [entry]: app }; });
    return { app, live: process.env.CLOUDFLARE_API_BASE ? true : await isLive(app.url), notes: site.notes, same: before?.hash === site.hash };
  } finally { busy.delete(lock); }
}

/** 주소를 내린다. 사람만 한다 */
export async function unpublish(who: Who, entry: string): Promise<void> {
  const app = (await opened(who)).meta.published?.[entry]; if (!app) return;
  const link = await readLink(who.vault);
  if (!link || link.accountId !== app.accountId) throw new PublishError("올릴 때 쓴 Cloudflare 계정을 연결해야 내릴 수 있어요.");
  await removeSite(link.token, link.accountId, app.name);
  await updateCodeMeta(who.projectId, who.ownerId, (meta) => { if (meta.published) { const { [entry]: _gone, ...rest } = meta.published; meta.published = rest; } });
}
