import { randomUUID } from "node:crypto";
import { viewBoard, boardOf } from "./board";
import { looseCreatedIn, movedTo, putTurnAnswer, spokenSoFar, takeCutJobs, type HelperJob } from "./helper-relay";
import { CREW_NAME } from "./crew-rooms";
import { takeDocChanges } from "./design-doc";
import { workSummary, type HelperActivity } from "./helper-activity";
import { isJoRecord } from "./jo";
import { joOf, saveJoAnswer } from "./jo-chat";
import { getProject, mutateProject } from "./local-project-store";
import type { AgentId, ChatChannel, ChatMessage, LocalProject } from "./project-types";

// 턴의 끝을 대화에 남기는 한 곳.
//
// 답은 물은 말 바로 아래에 있어야 한다. 답하는 동안 사람이 다른 말을 더 보냈으면 끝에 붙이는 것만으로는 순서가 뒤바뀐다.
// 답이 끝까지 오지 못해도(사용 한도, 시간 초과, 연결 앱이 꺼짐) 그때까지 한 말은 남긴다. 다른 기기나 새로 연 화면에서는
// 그 글이 남아 있지 않으면 물은 말만 덩그러니 보인다.

const own = (m: ChatMessage, room: string) => (m.channel ?? "main") === room && !m.behind;
const asked = (m: ChatMessage) => m.role === "user" && !m.auto && !isJoRecord(m);
const answered = (m: ChatMessage) => m.role === "assistant" && !m.auto && !isJoRecord(m);

/** 답을 물은 말(askId)의 자리에 둔다. replace면(다시 보내기) 그 말에 이미 있던 답을 새 답으로 바꾼다 */
export function placeAnswer(messages: ChatMessage[], answer: ChatMessage, opts: { askId?: string | null; replace?: boolean }): boolean {
  const same = messages.findIndex((m) => m.id === answer.id);
  if (same >= 0) { messages[same] = answer; return true; }
  const at = opts.askId ? messages.findIndex((m) => m.id === opts.askId) : -1;
  if (at < 0) return false;
  const room = answer.channel ?? "main";
  const next = messages.findIndex((m, i) => i > at && own(m, room) && asked(m));
  const end = next < 0 ? messages.length : next;
  if (opts.replace) {
    const old = messages.findIndex((m, i) => i > at && i < end && own(m, room) && answered(m));
    if (old >= 0) { messages[old] = answer; return true; }
  }
  messages.splice(end, 0, answer);
  return true;
}

/** 맡긴 일이 끝났을 때의 한 줄: 무엇이 끝났고, 사람이 지금 할 수 있는 것 */
export function outcomeLine(project: LocalProject, job: Pick<HelperJob, "card" | "talk" | "channel">, cut?: string): string {
  if (job.talk) return `${CREW_NAME[job.channel as AgentId] ?? "달그락"} · ${cut ? "답하다 멈춤" : "내 말에 답함"}`;
  const card = job.card ? boardOf(project).cards.find((c) => c.id === job.card!.id) : null;
  const title = card?.title ?? job.card?.title ?? "맡은 일";
  if (cut) return `${title} · 멈춤`;
  if (!card) return `${title} · 확인`;
  if (card.turn === "person") return `${title} · 내 차례`;
  if (card.turn === "waiting") return `${title} · 기다리는 중`;
  if (card.turn === "blocked") return `${title} · 막힘`;
  if (card.turn !== "done") return `${title} · 이어서 할 것 있음`;
  const firmware = (card.owner === "hw" || card.owner === "sw") && /펌웨어|스케치|코드|firmware/i.test(card.title);
  if (firmware && project.buildGuide?.guide.steps.some((s) => s.kind === "flash")) return `${title} · 완료 · 이제 코드를 올릴 수 있어요`;
  const next = viewBoard(boardOf(project)).nextForPerson;
  return `${title} · 완료${next ? ` · 다음 내 차례: ${next.title}` : ""}`;
}

const answerIds = new WeakMap<HelperJob, string>();
/**
 * 한 턴의 답을 남긴다. cut이 있으면 끝까지 오지 못한 답이다(까닭). 같은 턴을 두 번 남기면 앞의 것을 바꾼다:
 * 서버가 끊긴 줄 알고 하다 만 답을 남긴 뒤에 온전한 답이 오면 그 답이 자리를 차지한다.
 * 부르는 쪽이 그 사람의 기록을 열 수 있는 상태(withVault)여야 한다.
 */
export async function saveTurn(job: HelperJob, input: { text: string; activity?: HelperActivity | null; cut?: string }): Promise<void> {
  const text = input.text.trim();
  // 새 프로젝트로 옮겨 가는 턴의 답은 새 프로젝트에 남긴다. 끝까지 오지 못한 답은 물은 자리에 남긴다
  const moved = input.cut || job.background ? null : movedTo(job);
  const madeHere = looseCreatedIn(job) ?? moved;
  const target = moved ?? job.projectId ?? madeHere;
  if (!target || (!text && !input.cut)) return;
  const project = await getProject(target);
  if (!project || project.ownerId !== job.userId) return;
  if (job.channel === "jo") {
    // 조와의 채팅의 답은 대장 방의 기록이 아니라 조의 기록에 남긴다 (lib/jo-chat.ts)
    if (text && !input.cut) await mutateProject(project.id, (p) => { p.jo = saveJoAnswer(joOf(p), text, randomUUID(), new Date().toISOString()); });
    return;
  }
  const id = answerIds.get(job) ?? randomUUID();
  answerIds.set(job, id);
  const agent: AgentId = job.channel === "main" || job.channel === "chief" ? "chief" : job.channel as AgentId;
  await mutateProject(project.id, (p) => {
    const answer: ChatMessage = { id, role: "assistant", agent, channel: job.channel as ChatChannel, text, createdAt: new Date().toISOString(), ...(input.cut ? { cut: input.cut.slice(0, 300) } : {}), ...(input.activity ? { work: workSummary(input.activity, job.id) } : {}) };
    if (job.background) {
      const said: ChatMessage = { ...answer, behind: job.id, outcome: outcomeLine(p, job, input.cut), ...(job.card ? { cardTitle: job.card.title } : job.talk ? { cardTitle: job.talk.title, direct: true } : {}) };
      if (!placeAnswer(p.messages, said, {})) p.messages.push(said);
      return;
    }
    Object.assign(answer, takeDocChanges(p));
    if (!placeAnswer(p.messages, answer, { askId: job.askId, replace: job.redoOf != null })) putTurnAnswer(p.messages, answer, !!madeHere, job.redoOf);
  });
  if (moved) await leaveMoveNote(job, moved);
}

/** 옮겨 가기 전의 프로젝트에 한 줄을 둔다: 물은 말만 답 없이 남지 않게 */
export async function leaveMoveNote(job: HelperJob, movedId: string): Promise<void> {
  const made = await getProject(movedId);
  if (!job.projectId || !made || made.ownerId !== job.userId) return;
  await mutateProject(job.projectId, (p) => {
    if (p.ownerId !== job.userId) return;
    const line: ChatMessage = { id: randomUUID(), role: "assistant", agent: "chief", channel: job.channel as ChatChannel, text: `이 이야기는 새 프로젝트 「${made.name}」에서 이어 가요. 이 프로젝트는 바뀌지 않았어요.`, createdAt: new Date().toISOString() };
    if (!placeAnswer(p.messages, line, { askId: job.askId, replace: job.redoOf != null })) p.messages.push(line);
  });
}

/** 끊겨 끝난 턴들이 그때까지 한 말을 남긴다. 기록을 열 수 있는 요청(연결 앱의 인사, 화면의 상태 읽기)이 부른다 */
export async function saveCutTurns(userId: string): Promise<void> {
  for (const job of takeCutJobs(userId)) {
    const last = job.events[job.events.length - 1];
    if (job.saved) continue;
    job.saved = true;
    await saveTurn(job, { text: spokenSoFar(job), activity: job.activity, cut: last?.type === "error" ? last.message : "답을 마치지 못했어요." })
      .catch((error) => console.error("cut turn not saved", error instanceof Error ? error.message : "unknown"));
  }
}
