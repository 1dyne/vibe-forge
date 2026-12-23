// Sends account email through Resend's HTTP API. Without RESEND_API_KEY the
// messages go to an in-memory outbox (tests, local runs with MAIL_MODE=outbox);
// in production without a key, sending fails with MailNotConfigured.
export type Mail = { to: string; subject: string; text: string; html: string; replyTo?: string; headers?: Record<string, string> };
export const outbox: Mail[] = [];
export class MailNotConfigured extends Error {}

export function mailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM) || process.env.MAIL_MODE === "outbox" || process.env.NODE_ENV === "test";
}

export async function sendMail(mail: Mail): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from) {
    if (process.env.MAIL_MODE === "outbox" || process.env.NODE_ENV === "test") { outbox.push(mail); return; }
    throw new MailNotConfigured("메일 발송이 아직 설정되지 않았어요.");
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ from, to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html })
  });
  // Never log the body: it carries the one-time link.
  if (!response.ok) throw new Error(`mail provider returned ${response.status}`);
}

/** 여러 사람에게 한 통씩 따로 보낸다(서로의 주소는 보이지 않는다). Resend 한 번에 100통까지. */
export async function sendMailBatch(mails: Mail[], idempotencyKey: string): Promise<void> {
  if (!mails.length) return;
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from) {
    if (process.env.MAIL_MODE === "outbox" || process.env.NODE_ENV === "test") { outbox.push(...mails); return; }
    throw new MailNotConfigured("메일 발송이 아직 설정되지 않았어요.");
  }
  const response = await fetch("https://api.resend.com/emails/batch", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "idempotency-key": idempotencyKey },
    body: JSON.stringify(mails.map((m) => ({ from, to: [m.to], subject: m.subject, text: m.text, html: m.html, reply_to: m.replyTo, headers: m.headers }))),
    signal: AbortSignal.timeout(30_000)
  });
  if (!response.ok) throw new Error(`메일 회사가 거절했어요 (${response.status})`);
}

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function layout(title: string, lines: string[], button: { label: string; url: string }, after: string) {
  const html = `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:auto;padding:24px;color:#1f2a24">
<h2 style="font-size:18px">${escape(title)}</h2>${lines.map((line) => `<p style="line-height:1.7">${escape(line)}</p>`).join("")}
<p><a href="${escape(button.url)}" style="display:inline-block;background:#8fd0bd;color:#10241c;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:600">${escape(button.label)}</a></p>
<p style="font-size:12px;color:#6b776f;line-height:1.7">${escape(after)}</p><p style="font-size:12px;color:#6b776f">달그락 대장간</p></div>`;
  const text = `${title}\n\n${lines.join("\n")}\n\n${button.label}: ${button.url}\n\n${after}\n\n달그락 대장간`;
  return { html, text };
}

export function verifyMail(to: string, name: string, url: string): Mail {
  return { to, subject: "[달그락 대장간] 이메일 인증", ...layout(`${name}님, 이메일을 인증해주세요`, ["아래 버튼을 누르면 가입이 끝나고 로그인할 수 있어요.", "링크는 48시간 동안 한 번만 쓸 수 있어요."], { label: "이메일 인증하기", url }, "직접 가입하지 않았다면 이 메일을 무시하세요. 계정은 인증 전까지 쓸 수 없어요.") };
}

export function resetMail(to: string, url: string): Mail {
  return { to, subject: "[달그락 대장간] 비밀번호 다시 만들기", ...layout("비밀번호를 다시 만들 수 있어요", ["아래 버튼을 눌러 새 비밀번호를 만들어주세요. 내 기록을 그대로 열려면 가입할 때 받은 복구 코드가 필요해요.", "링크는 30분 동안 한 번만 쓸 수 있어요."], { label: "비밀번호 다시 만들기", url }, "요청하지 않았다면 이 메일을 무시하세요. 비밀번호는 바뀌지 않아요.") };
}

/** 신고·건의가 들어왔을 때 운영자에게 보내는 알림 메일. 받는 곳은 운영자 연락처 하나뿐이다 */
export function reportMail(to: string, input: { source: string; kind: string; body: string; details: Array<[string, string]>; adminUrl: string }): Mail {
  const first = input.body.replace(/\s+/g, " ").trim().slice(0, 40);
  const rows = input.details.filter(([, v]) => v);
  const text = `${input.source} · ${input.kind}\n\n${input.body}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n운영자 화면에서 보기: ${input.adminUrl}\n\n달그락 대장간`;
  const html = `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:auto;padding:24px;color:#1f2a24">
<p style="font-size:13px;color:#6b776f;margin:0">${escape(input.source)} · ${escape(input.kind)}</p>
<p style="white-space:pre-wrap;line-height:1.7;font-size:15px">${escape(input.body)}</p>
<table style="font-size:12px;color:#6b776f;border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0">${escape(k)}</td><td>${escape(v)}</td></tr>`).join("")}</table>
<p><a href="${escape(input.adminUrl)}" style="display:inline-block;background:#8fd0bd;color:#10241c;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600">운영자 화면에서 보기</a></p></div>`;
  return { to, subject: `[달그락 신고] ${input.kind}: ${first}`, text, html };
}

/** 운영자에게 알림 메일을 보낸다. 메일이 설정돼 있지 않거나 실패해도 신고 저장을 막지 않는다 */
export async function notifyOperator(input: { source: string; kind: string; body: string; details?: Array<[string, string]>; adminPath: string }): Promise<boolean> {
  if (!mailConfigured()) return false;
  const to = process.env.OPERATOR_CONTACT_EMAIL || "1dyne.official@gmail.com";
  const base = (process.env.APP_BASE_URL ?? "").replace(/\/+$/, "");
  try { await sendMail(reportMail(to, { source: input.source, kind: input.kind, body: input.body, details: input.details ?? [], adminUrl: `${base}${input.adminPath}` })); return true; }
  catch (error) { console.error("operator mail failed", error instanceof Error ? error.message : "unknown error"); return false; }
}
