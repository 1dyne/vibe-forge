import { villageRoute } from "../../../../../lib/village/http";
import { deleteComment } from "../../../../../lib/village/service";

export const dynamic = "force-dynamic";
export const DELETE = villageRoute<{ id: string }>(async ({ user, params }) => (await deleteComment(user.id, params.id)) ? { ok: true } : null);
