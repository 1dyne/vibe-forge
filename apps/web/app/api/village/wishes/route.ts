import { bodyOf, villageRoute } from "../../../../lib/village/http";
import { WishInput, createWish, listWishes } from "../../../../lib/village/service";

export const dynamic = "force-dynamic";

// 소원 연등: 목록과 걸기.
export const GET = villageRoute(async ({ user, request }) => ({ wishes: await listWishes(user.id, { ownerId: request.nextUrl.searchParams.get("owner") === "me" ? user.id : request.nextUrl.searchParams.get("owner") || undefined }) }));
export const POST = villageRoute(async ({ user, request }) => ({ wish: await createWish(user.id, WishInput.parse(await bodyOf(request))) }));
