import { z } from "zod";
import { bodyOf, villageRoute } from "../../../../../lib/village/http";
import { actOnWish, deleteWish, readWish } from "../../../../../lib/village/service";

export const dynamic = "force-dynamic";
type P = { id: string };
const Act = z.object({ need: z.boolean().optional(), make: z.boolean().optional(), done: z.boolean().optional() }).strict();

// 연등 하나: 읽기(풀어 볼 방법·이어진 작업물 포함), 나도 필요해요·만들어 볼게요·이뤄졌어요, 내 연등 내리기.
export const GET = villageRoute<P>(async ({ user, params }) => readWish(user.id, params.id));
export const PATCH = villageRoute<P>(async ({ user, params, request }) => { const wish = await actOnWish(user.id, params.id, Act.parse(await bodyOf(request))); return wish ? { wish } : null; });
export const DELETE = villageRoute<P>(async ({ user, params }) => (await deleteWish(user.id, params.id)) ? { ok: true } : null);
