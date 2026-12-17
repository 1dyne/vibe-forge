import { NextRequest, NextResponse } from "next/server";
import { audit } from "../../../../lib/audit";
import { exportOwnerData } from "../../../../lib/local-project-store";
import { getViewer, unauthorized, withViewerVault } from "../../../../lib/viewer";
import { listOwnerSuggestions } from "../../../../lib/suggestions/store";
import { mine } from "../../../../lib/suggestions/service";
import { listNotes } from "../../../../lib/village/notes";
import { listDocs } from "../../../../lib/village/store";

// The participant's own records as one JSON file (data portability).
async function handleGET(request: NextRequest) {
  const viewer = await getViewer(request);
  if (!viewer || viewer.kind !== "user") return unauthorized();
  const data = await exportOwnerData(viewer.user.id);
  // 개발자에게 보낸 건의와 받은 답글도 내 기록이다 (lib/suggestions)
  const suggestions = (await listOwnerSuggestions(viewer.user.id)).map(mine);
  // 달그락 마을에 남긴 것(프로필·글·댓글·연등)과 대장장이 노트도 내 기록이다 (lib/village)
  const village = { profile: (await listDocs("profile", viewer.user.id))[0] ?? null, posts: await listDocs("post", viewer.user.id), comments: await listDocs("comment", viewer.user.id), wishes: await listDocs("wish", viewer.user.id), notes: (await listNotes(viewer.vault)).notes };
  await audit("data_exported", { userId: viewer.user.id });
  const body = JSON.stringify({ exportedAt: new Date().toISOString(), account: { name: viewer.user.name, createdAt: viewer.user.createdAt, consent: viewer.user.consent ?? null }, ...data, suggestions, village }, null, 2);
  return new NextResponse(body, { headers: { "content-type": "application/json; charset=utf-8", "content-disposition": 'attachment; filename="dalgeurak-my-data.json"', "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}

export const GET = withViewerVault(handleGET);
