import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "../../../../lib/audit";
import { broadcastNotice, TITLE_MAX } from "../../../../lib/device/notify";
import { hasValidOrigin } from "../../../../lib/request-security";
import { getViewer } from "../../../../lib/viewer";

// 운영자 공지: 끊기지 않은 모든 기기에 짧은 알림을 보낸다(종류 'notice'를 꺼 둔 기기는 빼고).
const Body = z.object({ title: z.string().trim().min(1).max(TITLE_MAX), level: z.enum(["info", "warn", "urgent"]).default("info") }).strict();

export async function POST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  if ((await getViewer(request))?.kind !== "operator") return NextResponse.json({ error: "운영자만 사용할 수 있어요." }, { status: 403 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: `공지는 ${TITLE_MAX}자 안으로 적어 주세요.` }, { status: 400 });
  const sent = await broadcastNotice(parsed.data.title, parsed.data.level);
  await audit("device_notice_sent", { note: `${sent}건` });
  return NextResponse.json({ sent });
}
