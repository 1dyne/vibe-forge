import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { helperStatus } from "../../../../lib/helper-relay";
import { hit, tooMany } from "../../../../lib/rate-limit";
import { hasValidOrigin } from "../../../../lib/request-security";
import { accountById, changeAccount } from "../../../../lib/users";
import { getViewer, unauthorized } from "../../../../lib/viewer";
import { creditOf } from "../../../../lib/web-ai/credit-core";
import { webAiStatus } from "../../../../lib/web-ai/status";
import { NEEDS_WEB_AI, choosePath, webAiAllowed } from "../../../../lib/web-ai/path";
import { linePrice } from "../../../../lib/web-ai/server-turn";
import { usageReport } from "../../../../lib/web-ai/usage-report";

// 계정 화면의 "어느 길로 쓰나요". 웹 안의 AI(달그락이 AI 비용을 내고 잔액에서 뺀다)와
// 내 AI(커넥터·연결 앱) 가운데 사람이 고른다. 고르는 길의 뜻은 lib/web-ai/path.ts의 PathChoice.
// 입력창의 "달그락 AI로 받기"(server)와 "내 AI로 돌아가기"(mine)도 여기로 온다. 급할 때 누르는 단추라 요금 화면과 같은 횟수 제한(계정마다)을 쓴다.
const noStore = { "cache-control": "private, no-store" };

async function view(userId: string) {
  const account = await accountById(userId);
  const status = await webAiStatus(userId, helperStatus(userId).online);
  // 잔액 줄은 최근 것부터 열 줄만 보인다
  // 쓴 돈을 나눠 본 것은 남아 있는 줄 전부(가장 많이 200줄)로 계산하고, 턴 목록은 최근 20개만 보낸다
  const lines = account ? creditOf(account).lines : [];
  return { ...status, lines: lines.slice(-10).reverse(), usage: usageReport(lines, linePrice) };
}

export async function GET(request: NextRequest) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  if (viewer.kind !== "user") return NextResponse.json({ error: "참여자 계정에서만 쓸 수 있어요." }, { status: 403 });
  return NextResponse.json(await view(viewer.user.id), { headers: noStore });
}

export async function POST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  if (viewer.kind !== "user") return NextResponse.json({ error: "참여자 계정에서만 쓸 수 있어요." }, { status: 403 });
  const limited = hit("plan", viewer.user.id);
  if (!limited.ok) return tooMany(limited.retryAfterSec);
  const parsed = z.object({ path: z.enum(["server", "web", "own", "mine"]) }).strict().safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "쓸 길을 골라 주세요." }, { status: 400 });
  if (NEEDS_WEB_AI.includes(parsed.data.path) && !webAiAllowed(viewer.user)) return NextResponse.json({ error: "이 계정은 운영자가 웹 안의 AI를 꺼 두었어요. 내 AI(커넥터·연결 앱)로 이어 가 주세요." }, { status: 403 });
  await changeAccount(viewer.user.id, (record) => choosePath(record, parsed.data.path));
  return NextResponse.json(await view(viewer.user.id), { headers: noStore });
}
