import { bodyOf, villageRoute } from "../../../../lib/village/http";
import { CommentInput, addComment } from "../../../../lib/village/service";

export const dynamic = "force-dynamic";
export const POST = villageRoute(async ({ user, request }) => ({ comment: await addComment(user.id, CommentInput.parse(await bodyOf(request))) }));
