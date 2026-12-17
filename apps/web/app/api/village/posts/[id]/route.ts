import { z } from "zod";
import { bodyOf, villageRoute } from "../../../../../lib/village/http";
import { actOnPost, deletePost, joinersOf, readPost } from "../../../../../lib/village/service";

export const dynamic = "force-dynamic";
type P = { id: string };
const Act = z.object({ like: z.boolean().optional(), save: z.boolean().optional(), join: z.boolean().optional() }).strict();

// 글 하나: 읽기(댓글 포함), 좋아요·담아 두기·같이하기, 내 글 지우기.
export const GET = villageRoute<P>(async ({ user, params }) => {
  const found = await readPost(user.id, params.id);
  return found ? { ...found, joiners: found.post.mine && found.post.kind === "team" ? await joinersOf(user.id, params.id) : null } : null;
});
export const PATCH = villageRoute<P>(async ({ user, params, request }) => { const post = await actOnPost(user.id, params.id, Act.parse(await bodyOf(request))); return post ? { post } : null; });
export const DELETE = villageRoute<P>(async ({ user, params }) => (await deletePost(user.id, params.id)) ? { ok: true } : null);
