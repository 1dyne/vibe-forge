import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { dispatchForUser } from "../../../../../lib/dispatcher";
import { getProject, mutateProject } from "../../../../../lib/local-project-store";
import { OrderError, addOrder, confirmPurchase, ledgerOf, mirrorPurchases, purchaseBook, receiveOrder, removeOrder, setQty, updateOrder } from "../../../../../lib/orders";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";

// 구매 장부에서 사람이 직접 하는 일: 주문 적기, 받은 수량 적기, 살 수량 고치기, 구매 확정.
// 달그락은 이 길로 오지 않는다(주문과 도착은 사람이 아는 사실이다). 저장하면 '부품 사기' 카드의
// 차례가 저절로 바뀌고(lib/schedule.ts), 대장이 기다리는 동안 할 수 있는 일을 달그락에게 넘긴다.
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const key = z.string().min(1).max(140);
const line = z.object({ key, name: z.string().min(1).max(120), qty: z.number().int().min(0).max(9999), received: z.number().int().min(0).max(9999).optional() }).strict();
const won = z.number().int().min(0).max(99_999_999).nullable();
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("order"), shop: z.string().min(1).max(60), url: z.string().max(600).optional(), lines: z.array(line).min(1).max(60), totalKRW: won.optional(), expectedAt: date.optional(), orderedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).strict(),
  z.object({ action: z.literal("update"), id: z.string().uuid(), shop: z.string().max(60).optional(), url: z.string().max(600).optional(), lines: z.array(line).max(60).optional(), totalKRW: won.optional(), expectedAt: date.optional(), problem: z.string().max(200).nullable().optional() }).strict(),
  z.object({ action: z.literal("receive"), id: z.string().uuid(), counts: z.record(key, z.number().int().min(0).max(9999)).optional() }).strict(),
  z.object({ action: z.literal("remove"), id: z.string().uuid() }).strict(),
  z.object({ action: z.literal("qty"), key, qty: z.number().int().min(0).max(9999).nullable() }).strict(),
  z.object({ action: z.literal("confirm"), on: z.boolean() }).strict()
]);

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
      const ledger = ledgerOf(p);
      if (input.action === "order") p.ledger = addOrder(ledger, input, randomUUID());
      else if (input.action === "update") { const { action: _a, id: orderId, ...change } = input; void _a; p.ledger = updateOrder(ledger, orderId, change); }
      else if (input.action === "receive") p.ledger = receiveOrder(ledger, input.id, input.counts);
      else if (input.action === "remove") p.ledger = removeOrder(ledger, input.id);
      else if (input.action === "qty") p.ledger = setQty(ledger, input.key, input.qty);
      else p.ledger = confirmPurchase(ledger, purchaseBook(p), input.on);
      mirrorPurchases(p);
    });
    // 주문했거나 도착했으면 대장이 바로 다음 일을 넘긴다(기다리는 동안 할 수 있는 일, 도착 뒤의 조립)
    if (viewer.kind === "user") await dispatchForUser(viewer.user.id).catch(() => null);
    return NextResponse.json({ project: updated });
  } catch (error) {
    if (error instanceof OrderError) return NextResponse.json({ error: error.message }, { status: 409 });
    throw error;
  }
}

export const POST = withViewerVault(handlePOST);
