import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isOperator } from "../../../../../lib/find/admin-auth";
import { BroadcastError, broadcastMail, sendBroadcast } from "../../../../../lib/find/broadcast";
import { MailNotConfigured, mailConfigured, sendMailBatch } from "../../../../../lib/mailer";
import { hasValidOrigin, publicOrigin } from "../../../../../lib/request-security";

const Body = z.object({
  id: z.string().uuid(), kind: z.enum(["open", "news"]), test: z.boolean(),
  subject: z.string().trim().min(1).max(100).regex(/^[^\r\n]*$/), body: z.string().trim().min(1).max(10_000)
}).strict();

// 기다리는 사람들에게 메일 보내기 (운영자만). test면 운영자 주소로 한 통만 보낸다.
export async function POST(request: NextRequest) {
  if (!(await isOperator())) return NextResponse.json({ error: "운영자만 보낼 수 있어요." }, { status: 403 });
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "제목(100자까지)과 내용을 적어 주세요." }, { status: 400 });
  if (!mailConfigured()) return NextResponse.json({ error: "메일 발송 설정(RESEND_API_KEY, MAIL_FROM)이 아직 없어요." }, { status: 409 });
  const { id, kind, subject, body, test } = parsed.data as z.infer<typeof Body>;
  const origin = publicOrigin(request);
  try {
    if (test) {
      const to = process.env.OPERATOR_CONTACT_EMAIL || "1dyne.official@gmail.com";
      await sendMailBatch([broadcastMail({ to, id: "test", kind, subject, body, origin })], `test-${crypto.randomUUID()}`);
      return NextResponse.json({ testTo: to });
    }
    return NextResponse.json(await sendBroadcast({ id, kind, subject, body, origin }));
  } catch (error) {
    if (error instanceof BroadcastError || error instanceof MailNotConfigured) return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("broadcast failed", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: error instanceof Error ? error.message : "보내지 못했어요." }, { status: 502 });
  }
}
