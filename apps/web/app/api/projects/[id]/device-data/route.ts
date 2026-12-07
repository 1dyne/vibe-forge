import { NextRequest, NextResponse } from "next/server";
import { holdStream, intParam, sseResponse } from "../../../../../lib/device/http";
import { syncContract } from "../../../../../lib/device/notify";
import { ownerOf, readData } from "../../../../../lib/device/registry";
import { clearData, DEVICE_LIMITS } from "../../../../../lib/device/store";
import { getProject } from "../../../../../lib/local-project-store";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";

// '기기 데이터' 화면이 서버를 거쳐 온 값을 읽는 자리.
// ?stream=1 이면 SSE로 새 묶음을 흘려보낸다(저장소를 1초마다 읽는다). 아니면 after 뒤의 묶음을 한 번 준다.
async function handleGET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const owner = ownerOf(viewer);
  if (!owner) return NextResponse.json({ error: "기기 기능을 쓸 수 없는 설정이에요." }, { status: 503 });
  // 화면을 열 때 약속 사본을 맞춘다(약속이 바뀐 뒤 기기가 옛 약속으로 검사받지 않게)
  await syncContract(owner.ownerId, id, project.dataContract ?? null);
  const query = request.nextUrl.searchParams;
  let after = intParam(request.headers.get("last-event-id")) ?? intParam(query.get("after")) ?? -1;
  if (query.get("stream") === "1") {
    const release = holdStream(`view:${owner.ownerId}`, 4);
    if (!release) return NextResponse.json({ error: "이 계정으로 열린 실시간 화면이 너무 많아요. 다른 탭을 닫아 주세요." }, { status: 429 });
    return sseResponse(request, async () => {
      const page = await readData(owner, id, after, 50);
      after = page.next;
      return page.batches.map((batch) => ({ id: batch.seq, event: "data", data: batch }));
    }, { pollMs: 1000, onClose: release });
  }
  const page = await readData(owner, id, after, 200);
  return NextResponse.json({ ...page, retention: { days: DEVICE_LIMITS.dataDays, bytesPerDevice: DEVICE_LIMITS.dataBytesPerDevice } }, { headers: { "cache-control": "private, no-store" } });
}

// 서버에 쌓인 값을 지운다(기기는 그대로)
async function handleDELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const owner = ownerOf(viewer);
  if (!owner) return unauthorized();
  await clearData(id, owner.ownerId);
  return NextResponse.json({ ok: true });
}

export const GET = withViewerVault(handleGET);
export const DELETE = withViewerVault(handleDELETE);
