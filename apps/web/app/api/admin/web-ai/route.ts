import { NextRequest, NextResponse } from "next/server";
import { getViewer } from "../../../../lib/viewer";
import { spendSummary } from "../../../../lib/web-ai/spend-guard";

// 운영자 화면: 웹 안의 AI 전체 지출(오늘·이번 달), 상한, 상한에 닿은 기록.
export async function GET(request: NextRequest) {
  if ((await getViewer(request))?.kind !== "operator") return NextResponse.json({ error: "운영자만 사용할 수 있어요." }, { status: 403 });
  return NextResponse.json({ ...(await spendSummary()), model: (process.env.ANTHROPIC_MODEL_WEB_AI || process.env.ANTHROPIC_MODEL_SMALL || "") || null, live: process.env.APP_MODE === "live" }, { headers: { "cache-control": "no-store" } });
}
