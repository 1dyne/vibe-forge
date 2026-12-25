import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "../../../../../../lib/audit";
import { hasValidOrigin } from "../../../../../../lib/request-security";
import { accountById } from "../../../../../../lib/users";
import { getViewer } from "../../../../../../lib/viewer";
import { PlanError, assignPlan, planSummary } from "../../../../../../lib/web-ai/plan";

// 운영자가 참여자의 요금제를 정한다(결제가 붙기 전에 월정액을 줄 수 있는 유일한 길).
// 올리기는 바로 바뀌고 이번 달 제공분의 차액이 들어간다. 낮추기·무료로 돌리기는 다음 달 1일부터다.
const forbidden = () => NextResponse.json({ error: "운영자만 사용할 수 있어요." }, { status: 403 });

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  if ((await getViewer(request))?.kind !== "operator") return forbidden();
  const parsed = z.object({ tier: z.string().min(1).max(24), months: z.number().int().min(1).max(24).nullable().default(null) }).strict().safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "요금제와 기간(1~24달)을 확인해주세요." }, { status: 400 });
  const { id } = await context.params;
  if (!(await accountById(id))) return NextResponse.json({ error: "사용자를 찾을 수 없습니다." }, { status: 404 });
  try {
    const result = await assignPlan(id, parsed.data.tier, "operator", parsed.data.months ? { months: parsed.data.months } : {});
    await audit("plan_changed", { userId: id, note: `${parsed.data.tier}${parsed.data.months ? ` · ${parsed.data.months}달` : ""} · ${result.when}` });
    const account = await accountById(id);
    return NextResponse.json({ when: result.when, plan: account ? planSummary(account) : null });
  } catch (error) {
    if (error instanceof PlanError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}
