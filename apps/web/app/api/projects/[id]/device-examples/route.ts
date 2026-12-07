import { NextRequest, NextResponse } from "next/server";
import { EXAMPLE_FILES } from "../../../../../lib/device/examples";
import { putDeviceExamples } from "../../../../../lib/device/workbench-files";
import { getProject } from "../../../../../lib/local-project-store";
import { hasValidOrigin, publicOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";

// 기기 쪽 예제 코드(ESP32·리눅스)를 작업대에 둔다. 열쇠는 들어가지 않는다.
async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const updated = await putDeviceExamples(id, publicOrigin(request));
  return updated ? NextResponse.json({ project: updated, files: Object.values(EXAMPLE_FILES) }) : notFound();
}

export const POST = withViewerVault(handlePOST);
