import { bodyOf, villageRoute } from "../../../../../lib/village/http";
import { NotePatch, deleteNote, updateNote } from "../../../../../lib/village/notes";

export const dynamic = "force-dynamic";
type P = { id: string };
export const PATCH = villageRoute<P>(async ({ vault, params, request }) => { const note = await updateNote(vault, params.id, NotePatch.parse(await bodyOf(request))); return note ? { note } : null; });
export const DELETE = villageRoute<P>(async ({ user, params }) => (await deleteNote(user.id, params.id)) ? { ok: true } : null);
