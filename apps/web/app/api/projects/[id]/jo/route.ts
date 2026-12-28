import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { RelayError, enqueueJob, helperStatus } from "../../../../../lib/helper-relay";
import { HANDOFF_DONE, HANDOFF_TEXT, JO_TEXT_MAX, addLearned, currentEntry, joEntries, joOf, joOpening, joStep, joTurnText, myWork, pushJo, removeLearned, wantsChange, type JoEntry, type JoState } from "../../../../../lib/jo-chat";
import { getProject, mutateProject } from "../../../../../lib/local-project-store";
import { addMemo, memosOf } from "../../../../../lib/memo";
import type { LocalProject } from "../../../../../lib/project-types";
import { hit } from "../../../../../lib/rate-limit";
import { hasValidOrigin, publicUrl } from "../../../../../lib/request-security";
import { JoEntryInput } from "../../../../../lib/tools/jo-tools";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";
import { JO_TYPICAL_USD, startJoTurn } from "../../../../../lib/web-ai/jo-turn";
import { usdKrwRate } from "../../../../../lib/web-ai/pricing";
import { pathFor } from "../../../../../lib/web-ai/path";

// 조와의 채팅. 대장과의 대화(/api/helper/chat)와 따로 간다.
// - open·more(step)·handoff·learn·forget은 AI를 부르지 않는다(낱말 사전과 프로젝트 기록으로 답한다).
// - ask만 AI를 부른다: 연결 앱이 켜져 있으면 연결 앱(내 AI), 아니면 웹 안의 AI의 작은 턴(lib/web-ai/jo-turn.ts).
//   답은 /api/helper/jobs/<jobId>로 흘려 받고, 끝나면 조의 기록(project.jo)에 남는다.
// - 설계·코드를 바꿔 달라는 말은 AI에 보내지 않고 "대장에게 넘길까요?"로 받는다. 넘기면 쪽지가 된다.
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open"), entry: JoEntryInput }).strict(),
  z.object({ action: z.literal("more"), messageId: z.string().max(60) }).strict(),
  z.object({ action: z.literal("ask"), text: z.string().trim().min(1).max(JO_TEXT_MAX), entry: JoEntryInput.optional() }).strict(),
  z.object({ action: z.literal("handoff"), messageId: z.string().max(60) }).strict(),
  z.object({ action: z.literal("learn"), title: z.string().trim().min(1).max(24), text: z.string().trim().min(1).max(200) }).strict(),
  z.object({ action: z.literal("forget"), learnedId: z.string().max(60) }).strict()
]);

// 요금: 조의 답마다 낸 금액(m.usd)을 원으로 보이게 환율을 함께 준다.
// 묻기 전에는 누가 답하는지에 따라: 웹 안의 AI면 한 번의 어림(ask, 연습 모드는 없음), 연결 앱이면 내 요금제로 한다는 표시(own).
type Fee = { ask?: { minUsd: number; maxUsd: number }; own?: true };
const feeOf = (viewer: Awaited<ReturnType<typeof getViewer>>): Fee => {
  if (viewer?.kind !== "user") return {};
  const path = pathFor(viewer.user, helperStatus(viewer.user.id).online);
  return path === "helper" ? { own: true } : path === "server" && process.env.APP_MODE === "live" ? { ask: JO_TYPICAL_USD } : {};
};
const joView = (project: LocalProject, fee: Fee) => ({ jo: joOf(project), entries: joEntries(project), myWork: myWork(project), usdKrw: usdKrwRate(), ...fee });

async function handleGET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const project = await getProject((await context.params).id);
  if (!project || !canAccess(viewer, project)) return notFound();
  return NextResponse.json(joView(project, feeOf(viewer)), { headers: { "cache-control": "private, no-store" } });
}

async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: `${JO_TEXT_MAX}자 이내로 물어봐 주세요.` }, { status: 400 });
  const input = parsed.data;
  const view = (p: LocalProject) => joView(p, feeOf(viewer));
  const now = new Date().toISOString();
  const say = (state: JoState, role: "user" | "jo", text: string, extra: Partial<JoState["messages"][number]> = {}) => pushJo(state, { id: randomUUID(), role, text, at: now, ...extra });

  if (input.action === "open") {
    const entry = input.entry as JoEntry;
    const opening = joOpening(project, entry);
    const updated = await mutateProject(id, (p) => { p.jo = say(joOf(p), "jo", opening.text, { entry, ...(opening.more ? { more: opening.more } : {}) }); });
    return NextResponse.json(view(updated));
  }
  if (input.action === "learn" || input.action === "forget") {
    const updated = await mutateProject(id, (p) => { p.jo = input.action === "learn" ? addLearned(joOf(p), input, randomUUID(), now) : removeLearned(joOf(p), input.learnedId); });
    return NextResponse.json(view(updated));
  }
  if (input.action === "handoff") {
    const asked = joOf(project).messages.find((m) => m.id === input.messageId);
    if (!asked?.handoff) return NextResponse.json({ error: "넘길 내용을 찾지 못했어요." }, { status: 400 });
    const updated = await mutateProject(id, (p) => {
      p.memos = addMemo(memosOf(p), { kind: "change", text: asked.handoff!, from: "jo" }, randomUUID(), now).list;
      p.jo = say({ ...joOf(p), messages: joOf(p).messages.map((m) => m.id === asked.id ? { ...m, handoff: undefined } : m) }, "jo", HANDOFF_DONE);
    });
    return NextResponse.json(view(updated));
  }

  // more: 다음 걸음. 사전에 있는 걸음(step)이면 AI 없이 답하고, 아니면 그 물음(ask)을 AI에 보낸다
  let text: string; let entry = currentEntry(joOf(project));
  if (input.action === "more") {
    const from = joOf(project).messages.find((m) => m.id === input.messageId);
    if (!from?.more) return NextResponse.json({ error: "더 볼 것이 없어요." }, { status: 400 });
    const label = from.more.label;
    if (from.more.step && entry) {
      const next = joStep(project, entry, from.more.step);
      if (next) {
        const updated = await mutateProject(id, (p) => {
          let state = say(say(joOf(p), "user", label), "jo", next.text, next.more ? { more: next.more } : {});
          if (next.learned) state = addLearned(state, next.learned, randomUUID(), now);
          p.jo = state;
        });
        return NextResponse.json(view(updated));
      }
    }
    text = from.more.ask ?? label;
  } else {
    text = input.text;
    if (input.entry) entry = input.entry as JoEntry;
    // 조는 설계와 코드를 바꾸지 못한다: AI에 보내지 않고 넘길지 묻는다
    if (wantsChange(text)) {
      const updated = await mutateProject(id, (p) => { p.jo = say(say(joOf(p), "user", text), "jo", HANDOFF_TEXT, { handoff: text.slice(0, 200) }); });
      return NextResponse.json(view(updated));
    }
  }

  if (viewer.kind !== "user") return NextResponse.json({ error: "조에게 묻는 것은 참여자 계정에서 쓸 수 있어요." }, { status: 403 });
  if (!hit("mcp", `jo-chat:${viewer.user.id}`).ok) return NextResponse.json({ error: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요." }, { status: 429 });
  const path = pathFor(viewer.user, helperStatus(viewer.user.id).online);
  if (path === "own") return NextResponse.json({ error: "지금은 조가 답할 AI가 연결돼 있지 않아요. 연결 앱을 켜거나, 내 AI 채팅에서 \"조에게 물어볼게요\"라고 해 주세요.", code: "offline" }, { status: 409 });
  const asked = await mutateProject(id, (p) => { p.jo = say(joOf(p), "user", text, input.action === "ask" && input.entry ? { entry: input.entry as JoEntry } : {}); });
  try {
    if (path === "server") {
      const started = await startJoTurn({ user: viewer.user, vault: viewer.vault, project: asked, entry, text, dashboardUrl: publicUrl(request, "/").toString() });
      if ("status" in started) return NextResponse.json({ error: started.error, code: started.code, ...view(asked) }, { status: started.status });
      return NextResponse.json({ jobId: started.job.id, path, ...view(asked) });
    }
    const job = enqueueJob({ userId: viewer.user.id, projectId: id, channel: "jo", text: joTurnText(asked, entry, text) });
    return NextResponse.json({ jobId: job.id, path, ...view(asked) });
  } catch (error) {
    if (error instanceof RelayError) return NextResponse.json({ error: error.message, code: error.code, ...view(asked) }, { status: 409 });
    throw error;
  }
}

export const GET = withViewerVault(handleGET);
export const POST = withViewerVault(handlePOST);
