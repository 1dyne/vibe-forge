import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { CartError, addSwap, cartOf, cartPlan, recordCartResults, recordSwap, removeSwap } from "../../../../../lib/cart-jobs";
import { getProject, mutateProject } from "../../../../../lib/local-project-store";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";
import { workflowFor } from "../../../../../lib/workflow";

// 조 장바구니에서 사람이 하는 자리: 가게별 담을 목록 읽기, 조가 담아 본 결과 적기, 바꿔 담은 상품 알리기.
// 담는 일 자체는 사람의 브라우저에서 확장 프로그램이 한다. 서버는 가게에 접속하지 않는다.
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("results"), results: z.array(z.object({ key: z.string().min(1).max(160), url: z.string().url().max(600), outcome: z.enum(["added", "needs_option", "sold_out", "failed", "opened"]), reason: z.string().max(200).optional(), at: z.string().max(40).optional() })).min(1).max(80) }).strict(),
  z.object({ action: z.literal("swap"), key: z.string().min(1).max(160), url: z.string().trim().url().max(600), title: z.string().trim().max(200).optional(), note: z.string().trim().max(300).optional() }).strict(),
  z.object({ action: z.literal("swap_undo"), swapId: z.string().min(1).max(60) }).strict()
]);

async function handleGET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const project = await getProject((await context.params).id);
  if (!project || !canAccess(viewer, project)) return notFound();
  return NextResponse.json({ plan: cartPlan(project) }, { headers: { "cache-control": "private, no-store" } });
}

async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "입력을 확인해주세요." }, { status: 400 });
  const input = parsed.data;
  try {
    const updated = await mutateProject(id, (p) => {
      const now = new Date().toISOString();
      if (input.action === "results") p.cart = recordCartResults(cartOf(p), input.results.map((r) => ({ ...r, at: now })), now);
      else if (input.action === "swap_undo") p.cart = removeSwap(cartOf(p), input.swapId);
      else {
        const swap = recordSwap(p, input, randomUUID().slice(0, 8), now);
        p.cart = addSwap(cartOf(p), swap);
        // 달그락이 다음 턴에 알아보게 공유 소식에도 남긴다 (get_project의 cartSwaps와 같은 내용)
        const w = workflowFor(p);
        w.sharedUpdates.push({ id: randomUUID(), agent: "hw", text: `사람이 '${swap.name}'을(를) 다른 상품으로 바꿔 담았어요: ${swap.title} · ${swap.url}. 설계와 맞는지 견줘 review_part_swap으로 남겨 주세요.`, createdAt: now });
        p.workflow = w;
      }
    });
    return NextResponse.json({ plan: cartPlan(updated) });
  } catch (error) {
    if (error instanceof CartError) return NextResponse.json({ error: error.message }, { status: 409 });
    throw error;
  }
}

export const GET = withViewerVault(handleGET);
export const POST = withViewerVault(handlePOST);
