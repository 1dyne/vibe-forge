import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "../../../../../../lib/audit";
import { hasValidOrigin } from "../../../../../../lib/request-security";
import { accountById } from "../../../../../../lib/users";
import { getViewer } from "../../../../../../lib/viewer";
import { addCredit } from "../../../../../../lib/web-ai/credit";
import { creditOf } from "../../../../../../lib/web-ai/credit-core";
import { linePrice } from "../../../../../../lib/web-ai/server-turn";
import { usageReport } from "../../../../../../lib/web-ai/usage-report";

// 운영자가 참여자의 웹 안의 AI 잔액을 더한다(결제 연동 전의 충전 자리).
// 결제가 붙으면 결제 확인 뒤에 같은 addCredit(…, "payment")을 부른다.
const forbidden = () => NextResponse.json({ error: "운영자만 사용할 수 있어요." }, { status: 403 });

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if ((await getViewer(request))?.kind !== "operator") return forbidden();
  const account = await accountById((await context.params).id);
  if (!account) return NextResponse.json({ error: "사용자를 찾을 수 없습니다." }, { status: 404 });
  // usage: 쓴 돈을 어디에 썼는지 나눈 것(참여자의 계정 화면과 같은 계산)
  return NextResponse.json({ credit: creditOf(account), usage: usageReport(creditOf(account).lines, linePrice) });
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  if ((await getViewer(request))?.kind !== "operator") return forbidden();
  const parsed = z.object({ usd: z.number().min(-1000).max(1000).refine((v) => v !== 0), note: z.string().trim().max(120).default("운영자가 더함") }).strict().safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "금액을 확인해주세요 (0이 아닌 -1000~1000달러)." }, { status: 400 });
  const { id } = await context.params;
  try {
    const line = await addCredit(id, parsed.data.usd, parsed.data.note || "운영자가 더함", "operator");
    await audit("credit_changed", { userId: id, note: `${parsed.data.usd} USD · ${parsed.data.note}` });
    return NextResponse.json({ line });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "더하지 못했습니다." }, { status: 404 });
  }
}
