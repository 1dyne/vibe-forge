import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getProject, mutateProject } from "../../../../../lib/local-project-store";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";

export const dynamic = "force-dynamic";

// "내 조립 설명서"에서 사람이 "바꾸고 싶어요"를 골랐을 때. 승인은 하지 않는다(프로젝트 단계는 그대로).
// 대장 방에 "어디를 바꾸고 싶은지" 첫 안내를 한 번 남긴다. AI를 부르지 않으므로 비용이 없다.
const changeGuide = (has3d: boolean) => `조립 설명서를 바꾸고 싶으시군요.\n\n어디를 바꾸고 싶은지 말해 주세요. 예를 들어 크기·모양, 쓰는 부품, 예산, 알려 주는 방법(빛·소리 등)처럼요.\n\n${has3d ? "작업대에 완성품 3D를 열어 두었어요. " : ""}회로부터 다시 볼 수도 있어요. 회로와 3D는 보시고 직접 승인해 주세요.`;
const Body = z.object({ action: z.literal("change") }).strict();

async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  if (!Body.safeParse(await request.json().catch(() => null)).success) return NextResponse.json({ error: "입력을 확인해 주세요." }, { status: 400 });
  // 같은 안내가 이미 끝자락에 있으면 다시 적지 않는다(여러 번 눌러도 한 번)
  const text = changeGuide(!!project.productForm);
  const already = project.messages.slice(-3).some((m) => m.role === "assistant" && m.text === text);
  const updated = already ? project : await mutateProject(id, (p) => {
    p.messages.push({ id: randomUUID(), role: "assistant", agent: "chief", channel: "main", text, createdAt: new Date().toISOString(), shared: true });
  });
  return NextResponse.json({ project: updated });
}

export const POST = withViewerVault(handlePOST);
