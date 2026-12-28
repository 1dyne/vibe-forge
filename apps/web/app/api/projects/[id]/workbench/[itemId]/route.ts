import { currentMockup } from "../../../../../../lib/shape/current";
import type { NextRequest } from "next/server";
import { canAccess, getViewer, withViewerVault } from "../../../../../../lib/viewer";
import { getProject } from "../../../../../../lib/local-project-store";
import { workbenchItems } from "../../../../../../lib/workbench";
import { partStl } from "../../../../../../lib/mockup-stl";
import { buildRegion, SolidError } from "../../../../../../lib/housing-solid";
import { unfoldFile } from "../../../../../../lib/housing-unfold-pdf";
import { designFiles } from "../../../../../../lib/body/service";
import { SETUP_FILE, setupItemId } from "../../../../../../lib/linux-device";
import { deviceSetup } from "../../../../../../lib/device-setup";
import { unitsOf } from "../../../../../../lib/units";
import { fabricationBlockers, fabricationNext } from "../../../../../../lib/housing-fit";

async function handleGET(request: NextRequest, context: { params: Promise<{ id: string; itemId: string }> }) {
  const { id, itemId } = await context.params;
  const viewer = await getViewer(request);
  const found = await getProject(id);
  // 리눅스 기기의 설정 파일: 만든 코드까지 담은 파일 하나. 화면의 명령과 같은 이름으로 내려간다
  const unit = found && viewer && canAccess(viewer, found) ? unitsOf(found.build?.blueprint).find((u) => u.platform === "linux" && setupItemId(u.id) === itemId) : undefined;
  if (found && unit) return new Response(await deviceSetup(found, unit), { headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${SETUP_FILE}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  const item = workbenchItems(viewer && canAccess(viewer, found) ? found : null, { files: true }).find(i => i.id === itemId);
  // 제작 파일이 막혀 있으면 '없다'가 아니라 왜 막혔는지와 다음 할 일을 말한다
  if (!item && viewer && found && canAccess(viewer, found) && /^(housing:|body:|mockup:|artifact:)/.test(itemId) && fabricationBlockers(found).length) return Response.json({ error: `제작 파일은 아직 받을 수 없어요. ${fabricationBlockers(found).join(" ")} ${fabricationNext(found)}` }, { status: 409 });
  if (!item) return Response.json({ error: "작업물을 찾을 수 없습니다." }, { status: 404 });
  // ?name= 으로 통일된 이름을 주면 그 이름으로 내려받는다. 경로 문자와 제어 문자는 뺀다. 확장자는 원래 것을 지킨다.
  const asked = (request.nextUrl.searchParams.get("name") ?? "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").slice(0, 120);
  const ext = item.filename.includes(".") ? item.filename.slice(item.filename.lastIndexOf(".")) : "";
  // 폴더 이름은 내려받는 이름에 넣지 않는다: "linux-setup_first-boot-setup.sh"로 저장돼 화면의 명령(scp first-boot-setup.sh)이 실패했다
  const filename = asked && (!ext || asked.toLowerCase().endsWith(ext.toLowerCase())) ? asked : item.id.startsWith("unit:") ? item.filename.split("/").pop()! : item.filename;
  const fallback = filename.replace(/[^A-Za-z0-9._-]/g, "_");
  let body: BodyInit = item.content;
  if (item.generate?.kind === "mockup-stl") {
    const part = (found ? currentMockup(found) : undefined)?.parts.find((p) => p.id === (item.generate as { partId: string }).partId);
    if (!part) return Response.json({ error: "작업물을 찾을 수 없습니다." }, { status: 404 });
    try { body = (await partStl(part, { place: request.nextUrl.searchParams.get("place") === "model" ? "model" : "bed" })).stl as unknown as BodyInit; }
    catch { return Response.json({ error: "이 부위는 출력 파일로 만들지 못했어요. 목업의 도형을 확인해주세요." }, { status: 422 }); }
  }
  if (item.generate?.kind === "body-piece" && found) {
    // 대장이 직접 만든 모양: 저장된 글에서 다시 만든다. place=model이면 조립한 자리 그대로
    const want = item.generate.pieceId;
    try {
      const piece = (await designFiles(found)).find((p) => p.id === want);
      if (!piece) return Response.json({ error: "작업물을 찾을 수 없습니다." }, { status: 404 });
      body = piece[request.nextUrl.searchParams.get("place") === "model" ? "model" : "bed"] as unknown as BodyInit;
    } catch (error) { console.error("body piece failed", error); return Response.json({ error: "이 조각은 파일로 만들지 못했어요. 달그락에게 모양을 다시 봐 달라고 해 주세요." }, { status: 422 }); }
  }
  if (item.generate?.kind === "housing-solid" && found) {
    // 틀·속 빈 껍데기: 도형에서 바로 깎아 만든다. 값이 모자라면 무엇을 정해야 하는지 말한다
    const want = item.generate;
    try {
      const built = await buildRegion(found, want.regionId);
      const piece = built?.pieces.find((p) => p.piece === want.piece);
      if (!piece) return Response.json({ error: "작업물을 찾을 수 없습니다." }, { status: 404 });
      body = piece.stl as unknown as BodyInit;
    } catch (error) { return Response.json({ error: error instanceof SolidError ? error.message : "이 부위는 파일로 만들지 못했어요. 도형과 벽 두께를 확인해 주세요." }, { status: 422 }); }
  }
  if (item.generate?.kind === "unfold" && found) {
    // 전개도: 글꼴(쓰는 글자만)을 넣은 SVG와 PDF를 만든다. 둘이 같은 글꼴로 같게 보인다
    try {
      const made = unfoldFile(found, item.generate.regionId, item.generate.format);
      if (!made) return Response.json({ error: "작업물을 찾을 수 없습니다." }, { status: 404 });
      body = made as BodyInit;
    } catch (error) {
      console.error("unfold file failed", error);
      return Response.json({ error: "전개도 파일을 만들지 못했어요. 서버에 전개도 글꼴 파일이 있는지 확인이 필요해요." }, { status: 500 });
    }
  }
  return new Response(body, { headers: {
    "content-type": item.mimeType,
    "content-disposition": `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16)}`)}`,
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff"
  } });
}

export const GET = withViewerVault(handleGET);
