import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { WISH_KINDS, chooseComputer, dismissTakeover, putWish, recallChoice } from "../../../../lib/helper-home";
import { helperPlaces, nudgeHelpers, wishTarget } from "../../../../lib/helper-relay";
import { hit, tooMany } from "../../../../lib/rate-limit";
import { hasValidOrigin } from "../../../../lib/request-security";
import { changeAccount } from "../../../../lib/users";
import { getViewer, unauthorized } from "../../../../lib/viewer";

export const dynamic = "force-dynamic";

const Key = z.string().min(1).max(64);
const Body = z.discriminatedUnion("do", [
  z.object({ do: z.literal("choose"), key: Key.nullable() }).strict(),
  z.object({ do: z.literal("dismiss") }).strict(),
  z.object({ do: z.literal("wish"), kind: z.enum(WISH_KINDS), key: Key.optional() }).strict()
]);

// 사람이 화면에서 연결 앱을 다루는 자리: 답할 컴퓨터 고르기, 코딩 권한·함께 켜기·로그인·끄기 부탁.
// 브라우저의 로그인만 받는다. 연결 앱의 증표나 AI의 도구(OAuth)로는 부를 수 없다: AI가 자기 권한을 넓히지 못하게.
// 코딩 권한은 여기서 켜지지 않는다. 연결 앱이 허락 카드(app/helper-asks.tsx)로 한 번 더 묻는다.
export async function POST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer || viewer.kind !== "user") return unauthorized();
  const userId = viewer.user.id;
  const limited = hit("helperControl", userId);
  if (!limited.ok) return tooMany(limited.retryAfterSec);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "입력을 확인해 주세요." }, { status: 400 });
  const body = parsed.data;
  recallChoice(userId, viewer.user.helperHome);
  if (body.do === "dismiss") dismissTakeover(userId);
  if (body.do === "choose") {
    if (body.key !== null && !helperPlaces(userId).computers.some((c) => c.key === body.key && c.online)) return NextResponse.json({ error: "그 컴퓨터가 꺼져 있어요." }, { status: 409 });
    const { key } = body;
    await changeAccount(userId, (record) => { if (key === null) delete record.helperHome; else record.helperHome = key; });
    chooseComputer(userId, key);
    nudgeHelpers(userId);
  }
  if (body.do === "wish") {
    const target = wishTarget(userId, body.key);
    if (typeof target === "string") return NextResponse.json({ error: target === "off" ? "연결 앱이 꺼져 있어요. 먼저 켜 주세요." : "옛 연결 앱이라 화면에서 바꿀 수 없어요. 다시 설치해 주세요.", code: target }, { status: 409 });
    putWish(userId, target.key, body.kind);
    nudgeHelpers(userId);
  }
  return NextResponse.json({ ok: true, ...helperPlaces(userId) }, { headers: { "cache-control": "no-store" } });
}
