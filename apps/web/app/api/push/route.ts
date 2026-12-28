import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { pushTo } from "../../../lib/push/notify";
import { listSubscriptions, removeSubscription, saveSubscription, subscriptionId } from "../../../lib/push/store";
import { validEndpoint, vapidKeys } from "../../../lib/push/webpush";
import { hasValidOrigin } from "../../../lib/request-security";
import { getViewer, unauthorized } from "../../../lib/viewer";

// 이 브라우저로 알림 받기. 구독은 브라우저가 만들고(서비스 워커), 서버는 그 주소와 열쇠만 받아 둔다.
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("subscribe"), subscription: z.object({ endpoint: z.string().url().max(1000), keys: z.object({ p256dh: z.string().min(80).max(100), auth: z.string().min(16).max(40) }).strict() }).passthrough(), label: z.string().max(80).default("") }).strict(),
  z.object({ action: z.literal("unsubscribe"), endpoint: z.string().max(1000) }).strict(),
  z.object({ action: z.literal("test") }).strict()
]);

export async function GET(request: NextRequest) {
  const viewer = await getViewer(request);
  if (!viewer || viewer.kind !== "user") return unauthorized();
  const keys = vapidKeys();
  const rows = keys ? await listSubscriptions(viewer.user.id) : [];
  return NextResponse.json({ available: Boolean(keys), publicKey: keys?.publicKey ?? null, devices: rows.map((r) => ({ id: r.id, label: r.label, createdAt: r.createdAt })) }, { headers: { "cache-control": "private, no-store" } });
}

export async function POST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer || viewer.kind !== "user") return unauthorized();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "입력을 확인해주세요." }, { status: 400 });
  const input = parsed.data;
  if (!vapidKeys()) return NextResponse.json({ error: "이 서버에서는 아직 알림을 보낼 수 없어요." }, { status: 503 });
  if (input.action === "subscribe") {
    if (!validEndpoint(input.subscription.endpoint)) return NextResponse.json({ error: "이 브라우저의 알림 주소를 쓸 수 없어요." }, { status: 400 });
    await saveSubscription(viewer.user.id, { endpoint: input.subscription.endpoint, keys: input.subscription.keys }, input.label);
    return NextResponse.json({ ok: true, id: subscriptionId(input.subscription.endpoint) });
  }
  if (input.action === "unsubscribe") { await removeSubscription(subscriptionId(input.endpoint), viewer.user.id); return NextResponse.json({ ok: true }); }
  const sent = await pushTo(viewer.user.id, { title: "달그락 대장간", body: "알림이 잘 와요. 달그락이 나를 기다릴 때 이렇게 알려 드릴게요.", url: "/", tag: "test" });
  return NextResponse.json({ ok: sent > 0, sent });
}
