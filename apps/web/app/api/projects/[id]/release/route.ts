import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getProject, mutateProject } from "../../../../../lib/local-project-store";
import { DECLARED_LINE, NEXT_VERSION_WHERE, ReleaseError, completeVersion, declareBuilt, designAt, releaseOf, releaseSummary, reopenVersion, startNextVersion } from "../../../../../lib/release";
import { workflowFor } from "../../../../../lib/workflow";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";

// 완성과 다음 버전 시작. 사람만 한다(달그락에게는 이 동작을 하는 도구가 없다).
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("complete"), note: z.string().max(300).default(""), unbuilt: z.boolean().optional() }).strict(),
  z.object({ action: z.literal("next_version") }).strict(),
  // 이미 만든 기기: 단계와 QA를 거치지 않고 지금 적힌 설계를 v1로 남긴다. 사람만 누른다
  z.object({ action: z.literal("declare_built"), note: z.string().max(300).default("") }).strict(),
  z.object({ action: z.literal("reopen") }).strict()
]);

async function handleGET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const project = await getProject((await context.params).id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const version = Number(request.nextUrl.searchParams.get("version") ?? "");
  const design = Number.isInteger(version) && version > 0 ? designAt(project, version) : null;
  return NextResponse.json({ release: releaseSummary(project), ...(design ? { design } : {}) }, { headers: { "cache-control": "private, no-store" } });
}

async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "입력을 확인해주세요." }, { status: 400 });
  const input = parsed.data;
  try {
    const updated = await mutateProject(id, (p) => {
      const now = new Date().toISOString();
      const say = (text: string) => p.messages.push({ id: randomUUID(), role: "assistant", agent: "chief", channel: "main", text, createdAt: now, shared: true });
      if (input.action === "complete") {
        p.release = completeVersion(p, input.note, now, { unbuilt: !!input.unbuilt });
        const record = p.release.history.at(-1)!;
        if (record.unbuilt) say(`v${record.version}을 **만들지 않고 닫았어요**. 완성으로 세지 않아요. 설계는 그대로 남겨 뒀어요.\n\n만들게 되면 '다시 열기'로 이어 갈 수 있어요.`);
        else say(`**v${record.version} 완성**으로 적었어요. 지금의 설계를 그대로 남겨 뒀어요.${record.openIssues.length ? `\n\n열려 있는 문제 ${record.openIssues.length}개는 다음 버전의 할 일로 이어져요.` : ""}\n\n${NEXT_VERSION_WHERE}`);
      } else if (input.action === "declare_built") {
        if (!p.existingDevice) throw new ReleaseError("이미 만든 기기로 들여온 설계가 없어요. 달그락에게 지금 기기의 부품과 배선을 먼저 알려 주세요.");
        p.release = declareBuilt(p, input.note, now);
        p.existingDevice = { ...p.existingDevice, declaredAt: now };
        // 여기서 처음으로 영역별 도구가 열린다. 적어 두기만 한 동안에는 닫혀 있었다(lib/analysis.ts의 need_declare)
        p.buildStart = { startedAt: now, by: "person" };
        // 실물이 이미 있으므로 대장간 단계로 둔다. 회로 승인 표시는 하지 않는다(단계마다 확인한 것이 아니다)
        p.workflow = { ...workflowFor(p), phase: "workshop" };
        say(`**v1**로 적었어요. ${DECLARED_LINE}\n\n${NEXT_VERSION_WHERE} 바꾸는 곳만 실물과 맞춰 보면서 고쳐요.`);
      } else if (input.action === "next_version") {
        const next = startNextVersion(p, now);
        p.release = next.release;
        p.qa = next.qa;
        say(`**v${next.release.current}** 시작.  v${next.release.current - 1}의 설계와 기록은 그대로 남아 있고, 달그락들이 그것을 보면서 고쳐요.\n\n바꾸고 싶은 것을 대장에게 말해 주세요. 가진 부품은 다시 사지 않아요.`);
      } else {
        const version = releaseOf(p).current;
        p.release = reopenVersion(p);
        say(`v${version} 완성을 되돌렸어요. 다시 만드는 중으로 돌아왔어요.`);
      }
    });
    return NextResponse.json({ project: updated, release: releaseSummary(updated) });
  } catch (error) {
    if (error instanceof ReleaseError) return NextResponse.json({ error: error.message }, { status: 409 });
    throw error;
  }
}

export const GET = withViewerVault(handleGET);
export const POST = withViewerVault(handlePOST);
