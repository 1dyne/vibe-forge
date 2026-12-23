import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { BIZ } from "../../app/biz-info";
import { sendMailBatch, type Mail } from "../mailer";
import { allWaitlist, type WaitlistRecord } from "./store";
import { getMeta, setMeta } from "./village-store";

// 기다리는 사람들에게 운영자가 보내는 메일.
// open: 신청할 때 필수로 동의한 '대장간 오픈 알림'. 신청한 모두에게 간다.
// news: 새 소식·이벤트(광고성 정보). '새 소식 받기'에 따로 동의한 사람에게만, 제목에 (광고)를 달아 보낸다.
// 어느 쪽이든 '그만 받기'를 누른 사람은 빠진다.
export type BroadcastKind = "open" | "news";
type Broadcast = { id: string; kind: BroadcastKind; subject: string; body: string; recipients: string[]; sent: string[]; createdAt: string };
export type BroadcastResult = { total: number; sent: number; remaining: number; error: string | null };
export class BroadcastError extends Error {}

const LOG = "broadcasts";
const CHUNK = 100;

const sign = (id: string) => {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new BroadcastError("SESSION_SECRET 설정이 없어 메일을 보낼 수 없어요.");
  return createHmac("sha256", secret).update(`find-unsubscribe:${id}`).digest("base64url").slice(0, 32);
};
export const unsubscribeQuery = (id: string) => new URLSearchParams({ id, t: sign(id) }).toString();
export function validUnsubscribe(id: string | null | undefined, token: string | null | undefined): boolean {
  if (!id || !token || !process.env.SESSION_SECRET) return false;
  const a = Buffer.from(sign(id)), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const recipientsFor = (kind: BroadcastKind, list: WaitlistRecord[]) => list.filter((w) => !w.unsubscribedAt && (kind === "open" || w.marketingConsent));

const escape = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
// 본문에 적은 주소는 눌리는 링크로 바꾼다
const linked = (body: string) => body.split(/(https?:\/\/[^\s<>"']+)/).map((part, i) => i % 2 ? `<a href="${escape(part)}" style="color:#2e6b5c">${escape(part)}</a>` : escape(part)).join("");

export function broadcastMail(input: { to: string; id: string; kind: BroadcastKind; subject: string; body: string; origin: string }): Mail {
  const contact = process.env.OPERATOR_CONTACT_EMAIL || "1dyne.official@gmail.com";
  const query = unsubscribeQuery(input.id);
  const page = `${input.origin}/find/unsubscribe?${query}`;
  const why = input.kind === "open" ? "달그락 대장간 오픈 알림을 신청해서 보내는 메일이에요." : "달그락 대장간의 새 소식 받기에 동의해서 보내는 메일이에요.";
  const sender = `${BIZ.name} · ${BIZ.address} · ${contact}`;
  const html = `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:auto;padding:24px;color:#182321">
<p style="white-space:pre-wrap;line-height:1.8;font-size:16px;margin:0">${linked(input.body)}</p>
<p style="margin-top:32px;padding-top:16px;border-top:1px solid #e2ece8;font-size:12px;line-height:1.7;color:#5a6c68">${why}<br>${escape(sender)}<br><a href="${escape(page)}" style="color:#5a6c68">메일 그만 받기(수신거부)</a></p></div>`;
  const text = `${input.body}\n\n---\n${why}\n${sender}\n메일 그만 받기(수신거부): ${page}`;
  return {
    to: input.to, subject: input.kind === "news" ? `(광고) ${input.subject}` : input.subject, text, html, replyTo: contact,
    headers: { "List-Unsubscribe": `<${input.origin}/api/find/unsubscribe?${query}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
  };
}

async function readLog(): Promise<Broadcast[]> {
  const raw = await getMeta(LOG);
  return raw ? JSON.parse(raw) as Broadcast[] : [];
}
export async function listBroadcasts() {
  return (await readLog()).map((b) => ({ id: b.id, kind: b.kind, subject: b.subject, total: b.recipients.length, sent: b.sent.length, createdAt: b.createdAt })).reverse();
}

// 두 번 눌러도 겹쳐 보내지 않게 한 번에 하나씩만 처리한다(웹 서버는 한 대다).
let running: Promise<unknown> = Promise.resolve();
export function sendBroadcast(input: { id: string; kind: BroadcastKind; subject: string; body: string; origin: string }): Promise<BroadcastResult> {
  const next = running.then(() => run(input), () => run(input));
  running = next.catch(() => undefined);
  return next;
}

/** 같은 id로 다시 부르면 처음 정한 글과 받는 사람 그대로, 아직 안 간 사람에게만 이어서 보낸다. */
async function run(input: { id: string; kind: BroadcastKind; subject: string; body: string; origin: string }): Promise<BroadcastResult> {
  const people = new Map((await allWaitlist()).map((w) => [w.id, w]));
  const log = await readLog();
  let job = log.find((b) => b.id === input.id);
  if (job && (job.kind !== input.kind || job.subject !== input.subject || job.body !== input.body)) throw new BroadcastError("이미 보내기 시작한 메일이라 내용을 바꿀 수 없어요. 화면을 새로고침하고 새로 써 주세요.");
  if (!job) {
    job = { id: input.id, kind: input.kind, subject: input.subject, body: input.body, recipients: recipientsFor(input.kind, [...people.values()]).map((w) => w.id), sent: [], createdAt: new Date().toISOString() };
    if (!job.recipients.length) return { total: 0, sent: 0, remaining: 0, error: "받을 사람이 아직 없어요." };
    log.push(job);
    await setMeta(LOG, JSON.stringify(log));
  }
  const done = new Set(job.sent);
  // 그 사이 삭제되거나 그만 받기를 누른 사람은 건너뛴다
  const eligible = new Set(recipientsFor(job.kind, [...people.values()]).map((w) => w.id));
  const pending = job.recipients.filter((id) => !done.has(id) && eligible.has(id));
  let error: string | null = null, sentNow = 0;
  for (let i = 0; i < pending.length; i += CHUNK) {
    const ids = pending.slice(i, i + CHUNK);
    const mails = ids.map((id) => broadcastMail({ ...input, to: people.get(id)!.email, id }));
    // 보냈는데 응답만 끊긴 경우, 같은 열쇠로 다시 보내면 메일 회사가 한 번만 처리한다
    const key = `${job.id}-${createHash("sha256").update(ids.join()).digest("hex").slice(0, 24)}`;
    try { await sendMailBatch(mails, key); }
    catch (e) { console.error("broadcast failed", e instanceof Error ? e.message : "unknown"); error = e instanceof Error ? e.message : "unknown"; break; }
    job.sent.push(...ids); sentNow += ids.length;
    await setMeta(LOG, JSON.stringify(log));
  }
  return { total: job.recipients.length, sent: job.sent.length, remaining: pending.length - sentNow, error };
}
