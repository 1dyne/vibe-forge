import { bodyOf, villageRoute } from "../../../../lib/village/http";
import { NoteInput, createNote, listNotes } from "../../../../lib/village/notes";

export const dynamic = "force-dynamic";

// 대장장이 노트: 내 노트 목록과 새 노트. 내용은 내 금고 열쇠로 봉인되어 나만 연다. 마을 프로필이 없어도 쓸 수 있다.
export const GET = villageRoute(async ({ vault }) => listNotes(vault));
export const POST = villageRoute(async ({ vault, request }) => ({ note: await createNote(vault, NoteInput.parse(await bodyOf(request))) }));
