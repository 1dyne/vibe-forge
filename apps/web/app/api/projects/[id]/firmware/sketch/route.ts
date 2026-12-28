import { NextRequest, NextResponse } from "next/server";
import { flashSketch } from "../../../../../../lib/code-space/compile";
import { withCodeSpace } from "../../../../../../lib/code-space/service";
import { getProject } from "../../../../../../lib/local-project-store";
import { sketchFolder } from "../../../../../../lib/sketch-folder";
import { hasUnits, instanceIndex, unitById } from "../../../../../../lib/units";
import { numberFiles } from "../../../../../../lib/unit-number";
import { canAccess, getViewer, notFound, ownerIdOf, unauthorized, withViewerVault } from "../../../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 한 대의 소스를 그대로 열리는 폴더로. 서버가 컴파일할 때 쓰는 것과 같은 파일이고, 그 한 대의 번호가 들어 있다.
async function handleGET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const q = request.nextUrl.searchParams, unitId = q.get("unitId") || null, instance = q.get("instance") || null;
  const unit = hasUnits(project.build?.blueprint) ? unitById(project.build?.blueprint, unitId) : null, index = instanceIndex(unit, instance);
  if (hasUnits(project.build?.blueprint) ? !unit || (instance !== null && index === null) : unitId || instance) return NextResponse.json({ error: "그 장치를 설계에서 찾지 못했어요. 화면을 새로 고친 뒤 다시 눌러 주세요." }, { status: 400 });
  const owner = ownerIdOf(viewer);
  const sketch = await flashSketch(project, owner, unit?.id ?? null, instance);
  let files = sketch?.files ?? [], name = sketch?.sketchName ?? null;
  if (!files.length && project.codeSpace) {
    // 스케치가 아닌 장치(파이썬 보드): 그 장치 폴더의 파일을 그대로 담는다
    const dir = unit ? `units/${unit.id}/` : "firmware/", { result } = await withCodeSpace(id, owner, { create: false }, ({ space }) => space.files.filter((f) => f.path.startsWith(dir)).map((f) => ({ name: f.path.slice(dir.length), content: f.content })));
    files = numberFiles(result, unit, instance).files; name = null;
  }
  if (!files.length) return NextResponse.json({ error: "아직 내려받을 코드가 없어요." }, { status: 404 });
  const made = sketchFolder(files, name, [unit?.id, instance].filter(Boolean).join("_"));
  return new NextResponse(new Uint8Array(made.zip), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${made.name}.zip"`, "cache-control": "no-store" } });
}

export const GET = withViewerVault(handleGET);
