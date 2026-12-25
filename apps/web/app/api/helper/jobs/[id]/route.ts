import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { helperSession, helperUnauthorized } from "../../../../../lib/helper-auth";
import { ActivityEvent, ApprovalEvent, activityEmpty, stripActivityReport, workSummary } from "../../../../../lib/helper-activity";
import { joOf, saveJoAnswer } from "../../../../../lib/jo-chat";
import { DONE_MAX_CHARS, RelayError, jobFor, looseCreatedIn, pushJobEvent, putTurnAnswer, readJobEvents, touchHelper, type HelperEvent } from "../../../../../lib/helper-relay";
import { getProject, mutateProject } from "../../../../../lib/local-project-store";
import type { AgentId, ChatChannel } from "../../../../../lib/project-types";
import { hit } from "../../../../../lib/rate-limit";
import { getViewer, unauthorized } from "../../../../../lib/viewer";
import { Shape3dEventSchema } from "../../../../../lib/shape3d-schema";
import { dispatchForUser } from "../../../../../lib/dispatcher";
import { withVault } from "../../../../../lib/vault";
import { takeDocChanges } from "../../../../../lib/design-doc";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Event = z.discriminatedUnion("type", [
  z.object({ type: z.literal("delta"), text: z.string().max(8000) }).strict(),
  z.object({ type: z.literal("status"), text: z.string().max(200) }).strict(),
  // 답의 끝은 넉넉히 받아 DONE_MAX_CHARS에서 자른다. 길이 때문에 거절하면 화면이 끝없이 기다린다.
  z.object({ type: z.literal("done"), text: z.string().max(60000) }).strict(),
  z.object({ type: z.literal("error"), code: z.string().max(80), message: z.string().max(500) }).strict(),
  ActivityEvent,
  ApprovalEvent,
  // 그림으로 외형 만들기의 진행. 올린 파일은 연결 앱이 외형 파일 올리기 길로 따로 올린다(docs/SHAPE3D.md)
  Shape3dEventSchema
]);
const Body = z.object({ events: z.array(Event).min(1).max(50) }).strict();

// 연결 앱이 답을 조금씩 올려보내는 자리. 다 됐다고 하면(done) 그 답을 프로젝트의
// 대화 기록에 남긴다. 그래야 다른 기기에서 열어도 같은 대화가 보인다.
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await helperSession(request);
  if (!session) return helperUnauthorized();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid request" }, { status: 400 });
  const { id } = await context.params;
  touchHelper(session.user.id);
  try {
    // apps/web는 strict가 꺼져 있어 zod가 추론한 타입의 필드가 선택으로 보인다. 검증은 위에서 끝났다.
    for (const raw of parsed.data.events as HelperEvent[]) {
      const before = jobFor(id, session.user.id);
      if (before.finished) break;
      // 한 일 목록을 activity로 따로 받은 턴이면, 답의 끝에 글로 붙은 같은 목록은 떼어 낸다.
      // 화면에 두 번 보이지 않고, 명령 원문이 프로젝트 기록에 남지 않는다.
      const work = raw.type === "done" && !activityEmpty(before.activity) ? before.activity : null;
      const event: HelperEvent = raw.type === "done" ? { type: "done", text: (work ? stripActivityReport(raw.text) || "코드 작업을 마쳤어요. 한 일은 아래에 있어요." : raw.text).slice(0, DONE_MAX_CHARS) } : raw;
      const job = pushJobEvent(id, session.user.id, event);
      // 프로젝트 없이 시작한 대화가 이 턴에 프로젝트를 만들었으면, 답을 그 프로젝트에 남긴다
      const madeHere = looseCreatedIn(job);
      const target = job.projectId ?? madeHere;
      if (event.type === "done" && event.text.trim() && target) {
        await withVault(session.vault, async () => {
          const project = await getProject(target);
          if (!project || project.ownerId !== session.user.id) return;
          // 조와의 채팅의 답은 대장 방의 기록이 아니라 조의 기록에 남긴다 (lib/jo-chat.ts)
          if (job.channel === "jo") await mutateProject(project.id, (p) => { p.jo = saveJoAnswer(joOf(p), event.text, randomUUID(), new Date().toISOString()); });
          else {
          const agent: AgentId = job.channel === "main" || job.channel === "chief" ? "chief" : job.channel as AgentId;
          await mutateProject(project.id, (p) => { putTurnAnswer(p.messages, { id: randomUUID(), role: "assistant", agent, channel: job.channel as ChatChannel, text: event.text.trim(), createdAt: new Date().toISOString(), ...(work ? { work: workSummary(work, job.id) } : {}), ...takeDocChanges(p) }, !!madeHere, job.redoOf); });
          }
        });
      }
    }
    // 한 턴이 끝났으면 대장이 다음 일을 넘긴다(자동 진행을 켠 프로젝트만).
    if (jobFor(id, session.user.id).finished) await withVault(session.vault, () => dispatchForUser(session.user.id)).catch((error) => console.error("auto dispatch failed", error instanceof Error ? error.message : "unknown"));
    // 사람이 화면에서 그림으로 외형 만들기를 취소했으면 알린다. 연결 앱은 cancel: true를 보면 멈춘다(docs/SHAPE3D.md)
    return NextResponse.json({ ok: true, ...(jobFor(id, session.user.id).shape3d?.cancel ? { cancel: true } : {}) });
  } catch (error) {
    if (error instanceof RelayError) return NextResponse.json({ error: error.message, code: error.code }, { status: 404 });
    throw error;
  }
}

// 화면이 답을 읽는 자리(로그인한 본인만). ?from=<지금까지 읽은 개수>
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer || viewer.kind !== "user") return unauthorized();
  if (!hit("mcp", `helper-read:${viewer.user.id}`).ok) return NextResponse.json({ error: "요청이 너무 많아요." }, { status: 429 });
  const { id } = await context.params;
  const from = Math.max(0, Number(request.nextUrl.searchParams.get("from")) || 0);
  try {
    return NextResponse.json(await readJobEvents(id, viewer.user.id, from), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof RelayError) return NextResponse.json({ error: error.message, code: error.code }, { status: 404 });
    throw error;
  }
}
