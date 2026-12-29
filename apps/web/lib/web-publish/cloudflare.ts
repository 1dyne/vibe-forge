import { fileHash, PublishError, type Site } from "./bundle";

// 사용자 자기 Cloudflare 계정에 정적 파일만 올린다(서버 코드 없음). 정적 파일 요청은 무료 요금제에서도 무료이고 횟수 제한이 없다.
// 순서는 공식 문서의 Direct Uploads 그대로다: 파일 목록 → 없는 파일만 올리기 → 붙이기 → workers.dev 주소 켜기.
//   https://developers.cloudflare.com/workers/static-assets/direct-upload/

const base = () => (process.env.CLOUDFLARE_API_BASE || "https://api.cloudflare.com/client/v4").replace(/\/$/, "");
/** 필요한 권한만 채워진 열쇠 만들기 화면. 문서: fundamentals/api/how-to/account-owned-token-template */
export const TOKEN_PAGE = `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${encodeURIComponent(JSON.stringify([{ key: "workers_scripts", type: "edit" }, { key: "account_settings", type: "read" }]))}&accountId=*&zoneId=all&name=Dalgrak`;

export type CloudAccount = { id: string; name: string };
export class CloudError extends PublishError { constructor(message: string, readonly status: number, readonly code: number | null) { super(message); } }

type Reply<T> = { success?: boolean; result?: T; errors?: Array<{ code?: number; message?: string }> | null };
async function ask<T>(token: string, path: string, init: { method?: string; json?: unknown; form?: FormData } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${base()}${path}`, { method: init.method ?? "GET", redirect: "error", signal: AbortSignal.timeout(30_000), headers: { authorization: `Bearer ${token}`, ...(init.json !== undefined ? { "content-type": "application/json" } : {}) }, body: init.form ?? (init.json !== undefined ? JSON.stringify(init.json) : undefined) });
  } catch { throw new CloudError("Cloudflare에 닿지 못했어요. 잠시 뒤 다시 눌러 주세요.", 0, null); }
  const body = await response.json().catch(() => null) as Reply<T> | null;
  if (response.ok && body?.success !== false) return (body?.result ?? {}) as T;
  const error = body?.errors?.[0], code = error?.code ?? null;
  if (response.status === 401 || response.status === 403 || code === 10000) throw new CloudError("Cloudflare 열쇠가 맞지 않거나 권한이 모자라요. 열쇠를 새로 만들어 다시 연결해 주세요.", response.status, code);
  if (response.status === 429) throw new CloudError("Cloudflare가 잠시 쉬어 달라고 해요. 몇 분 뒤 다시 눌러 주세요.", 429, code);
  throw new CloudError(`Cloudflare가 받지 않았어요${code ? ` (${code})` : ""}: ${String(error?.message ?? response.status).slice(0, 160)}`, response.status, code);
}

export async function listAccounts(token: string): Promise<CloudAccount[]> {
  const list = await ask<CloudAccount[]>(token, "/accounts?per_page=50");
  return (Array.isArray(list) ? list : []).map(({ id, name }) => ({ id: String(id), name: String(name).slice(0, 80) })).filter((a) => /^[0-9a-f]{32}$/.test(a.id));
}

/** 계정의 workers.dev 이름. 한 번도 안 쓴 계정에는 없어서 만든다(계정에 하나, Cloudflare 화면에서 바꿀 수 있다) */
export async function workersDev(token: string, account: string, make: () => string): Promise<string> {
  try { const got = await ask<{ subdomain?: string }>(token, `/accounts/${account}/workers/subdomain`); if (got.subdomain) return got.subdomain; }
  catch (error) { if (!(error instanceof CloudError) || error.code !== 10007) throw error; }
  for (let i = 0; ; i++) {
    try { const name = make(); return (await ask<{ subdomain?: string }>(token, `/accounts/${account}/workers/subdomain`, { method: "PUT", json: { subdomain: name } })).subdomain ?? name; }
    catch (error) { if (!(error instanceof CloudError) || error.code !== 10031 || i >= 2) throw error; } // 이미 누가 쓰는 이름
  }
}

export async function nameTaken(token: string, account: string, name: string): Promise<boolean> {
  const list = await ask<Array<{ id: string }>>(token, `/accounts/${account}/workers/scripts`);
  return Array.isArray(list) && list.some((s) => s.id === name);
}

const HEADERS = "/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  X-Robots-Tag: noindex\n";
export async function uploadSite(token: string, account: string, name: string, site: Site): Promise<void> {
  const script = `/accounts/${account}/workers/scripts/${name}`;
  const byHash = new Map(site.files.map((f) => [fileHash(f), f]));
  const session = await ask<{ jwt?: string; buckets?: string[][] }>(token, `${script}/assets-upload-session`, { method: "POST", json: { manifest: Object.fromEntries(site.files.map((f) => [f.path, { hash: fileHash(f), size: f.body.length }])) } });
  // 모두 전에 올린 파일이면 buckets가 비어 있고 jwt가 곧 마침표다
  let finished = session.buckets?.length ? null : session.jwt ?? null;
  for (const bucket of session.buckets ?? []) {
    const form = new FormData();
    for (const hash of bucket) { const file = byHash.get(hash); if (!file) throw new PublishError("Cloudflare가 모르는 파일을 물어봤어요. 다시 눌러 주세요."); form.append(hash, new File([file.body.toString("base64")], hash, { type: file.type }), hash); }
    finished = (await ask<{ jwt?: string }>(session.jwt!, `/accounts/${account}/workers/assets/upload?base64=true`, { method: "POST", form })).jwt ?? finished;
  }
  if (!finished) throw new PublishError("파일을 다 올리지 못했어요. 다시 눌러 주세요.");
  const form = new FormData();
  form.append("metadata", JSON.stringify({ assets: { jwt: finished, config: { html_handling: "auto-trailing-slash", not_found_handling: "none", _headers: HEADERS } }, compatibility_date: "2026-01-01" }));
  await ask(token, script, { method: "PUT", form });
  await ask(token, `${script}/subdomain`, { method: "POST", json: { enabled: true, previews_enabled: false } });
}

export const removeSite = (token: string, account: string, name: string) => ask(token, `/accounts/${account}/workers/scripts/${name}`, { method: "DELETE" }).catch((error) => { if (!(error instanceof CloudError && error.status === 404)) throw error; });

/** 주소가 정말 열리는지 본다. 새 주소는 퍼지는 데 몇 분 걸릴 수 있다 */
export async function isLive(url: string, tries = 4): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((done) => setTimeout(done, 2000));
    try { const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(5000), headers: { "user-agent": "dalgrak-publish-check/1.0", "cache-control": "no-cache" } }); await r.body?.cancel(); if (r.ok) return true; } catch { /* 아직 안 퍼졌다 */ }
  }
  return false;
}
