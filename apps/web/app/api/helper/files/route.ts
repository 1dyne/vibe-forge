import { NextRequest, NextResponse } from "next/server";
import { UPLOAD_LIMITS } from "../../../../lib/uploads/analyze";
import { fillAddress, ticketOwner } from "../../../../lib/uploads/hand";
import { UploadError } from "../../../../lib/uploads/types";
import { hit } from "../../../../lib/rate-limit";

export const dynamic = "force-dynamic";

// put_project_file(address: true)이 내준 한 번 쓰는 표로 파일 바이트를 받는다 (lib/uploads/hand.ts).
// 쿠키를 쓰지 않는다. 표가 맞으면 정해진 빈 자리 하나를 잠가 채울 뿐이고, 프로젝트에 넣는 것은 도구가 주인을 확인한 뒤에 한다.
async function take(request: NextRequest) {
  const token = request.headers.get("x-dalgrak-file") ?? "";
  const owner = ticketOwner(token);
  if (!owner) return NextResponse.json({ error: "주소의 때가 지났거나 맞지 않아요. 다시 받아 주세요." }, { status: 401 });
  if (!hit("mcp", `file:${owner.who}`).ok) return NextResponse.json({ error: "요청이 너무 많아요. 1분 뒤 다시 해 주세요." }, { status: 429 });
  const limit = UPLOAD_LIMITS.handFileBytes();
  const tooBig = () => NextResponse.json({ error: `파일 하나는 ${Math.floor(limit / 1_000_000)}MB까지예요.` }, { status: 413 });
  if (Number(request.headers.get("content-length") ?? 0) > limit) return tooBig();
  // 길이를 속여 보내도 상한에서 멈추게 조각으로 읽는다
  const chunks: Uint8Array[] = []; let size = 0;
  const reader = request.body?.getReader();
  while (reader) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > limit) { await reader.cancel().catch(() => {}); return tooBig(); } chunks.push(value); }
  try { const id = await fillAddress(token, Buffer.concat(chunks)); return NextResponse.json({ sent: id, bytes: size, next: "put_project_file을 sent로 다시 불러 저장해 주세요." }, { headers: { "cache-control": "no-store" } }); }
  catch (error) { if (error instanceof UploadError) return NextResponse.json({ error: error.message }, { status: error.status }); throw error; }
}
export const PUT = take;
export const POST = take;
