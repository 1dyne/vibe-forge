import { randomUUID } from "node:crypto";
import { getProject, mutateProject } from "../local-project-store";
import type { LocalProject } from "../project-types";
import type { PublicUser } from "../users";
import { withVault, type Vault } from "../vault";
import { designRunOf, designSpent, instructionState, DESIGN_RESUME_TEXT } from "./instruction";
import { startServerTurn } from "./server-turn";

// 설계 받기의 줄. 사람이 '설계 받기'를 눌렀는데 자리가 없으면(spend_wait) 요청을 버리지 않고 줄에 세운다.
//
// - 줄을 선 사실은 프로젝트에 남는다(designRun.state = "queued": 줄 선 때·앞에 몇 건·약 몇 분).
//   화면을 닫았다 열어도, 다른 기기에서 열어도 "설계 대기"로 보인다. 화면이 다시 보내 주기를 기다리지 않는다.
// - 서버가 15초마다 다시 해 보고, 자리가 나면 스스로 설계를 시작한다. 사람이 다시 누를 일이 없다.
// - 다시 해 보는 일은 이 프로세스의 메모리에 있다. 서버가 다시 켜지면 사라지므로, 화면이 줄 선 프로젝트를 열고 있으면
//   /api/projects/<id>/design-queue를 불러 다시 세운다(kickDesign). 줄 선 사실 자체는 프로젝트에 남아 있다.
// - 너무 오래(QUEUE_MAX_MS) 자리가 나지 않거나 다른 까닭(잔액 등)으로 시작할 수 없게 되면, 대화에 까닭 한 줄을 남기고 '설계 받기'를 다시 누를 수 있게 돌려놓는다.

type Waiter = { user: PublicUser; vault: Vault; dashboardUrl: string; timer: ReturnType<typeof setTimeout> | null; trying: boolean };
const key = Symbol.for("dalgeurak.designQueue");
const waiters: Map<string, Waiter> = ((globalThis as Record<symbol, unknown>)[key] as Map<string, Waiter> | undefined) ?? new Map();
(globalThis as Record<symbol, unknown>)[key] = waiters;

export const QUEUE_RETRY_MS = 15_000;
export const QUEUE_MAX_MS = 30 * 60_000;
/** 테스트가 기다리는 시간을 줄일 수 있게 한다 */
const retryMs = () => { const raw = Number(process.env.WEB_AI_QUEUE_RETRY_MS); return Number.isFinite(raw) && raw > 0 ? raw : QUEUE_RETRY_MS; };

export type QueueState = { state: "none" | "queued" | "started"; jobId?: string };

function schedule(projectId: string) {
  const waiter = waiters.get(projectId);
  if (!waiter) return;
  if (waiter.timer) clearTimeout(waiter.timer);
  waiter.timer = setTimeout(() => { void attempt(projectId).catch(() => {}); }, retryMs());
  (waiter.timer as { unref?: () => void }).unref?.();
}
function drop(projectId: string) {
  const waiter = waiters.get(projectId);
  if (waiter?.timer) clearTimeout(waiter.timer);
  waiters.delete(projectId);
}

/** 줄에서 빼고, 다시 누를 수 있게 돌려놓고, 까닭을 대화에 한 줄 남긴다 */
async function giveUp(project: LocalProject, why: string) {
  drop(project.id);
  await mutateProject(project.id, (p) => {
    if (p.designRun?.state !== "queued") return;
    p.designRun = { ...designRunOf(instructionState(p), true), ...designSpent(p.designRun), unstarted: true };
    p.messages.push({ id: randomUUID(), role: "assistant", agent: "chief", channel: "main", text: `${why}\n\n'설계 받기'를 다시 눌러 주세요. 기다리는 동안 비용은 들지 않았어요.`, createdAt: new Date().toISOString() });
  }).catch(() => {});
}

/** 한 번 해 본다. 요청 밖(타이머)에서도 도므로 그 사람의 금고를 열고 한다 */
function attempt(projectId: string): Promise<QueueState> {
  const waiter = waiters.get(projectId);
  if (!waiter) return Promise.resolve({ state: "none" });
  if (waiter.trying) return Promise.resolve({ state: "queued" });
  return withVault(waiter.vault, () => attemptIn(projectId, waiter));
}
async function attemptIn(projectId: string, waiter: Waiter): Promise<QueueState> {
  waiter.trying = true;
  try {
    const project = await getProject(projectId);
    if (!project || project.designRun?.state !== "queued" || project.ownerId !== waiter.user.id) { drop(projectId); return { state: "none" }; }
    if (Date.now() - Date.parse(project.designRun.since ?? project.designRun.at) > QUEUE_MAX_MS) { await giveUp(project, "30분 동안 자리가 나지 않아 설계를 시작하지 못했어요."); return { state: "none" }; }
    const started = await startServerTurn({ user: waiter.user, vault: waiter.vault, project, channel: "main", text: project.designRun.text || DESIGN_RESUME_TEXT, images: [], mode: "work", instruction: true, dashboardUrl: waiter.dashboardUrl });
    if ("job" in started) { drop(projectId); return { state: "started", jobId: started.job.id }; }
    if (started.queued) { schedule(projectId); return { state: "queued" }; }
    await giveUp((await getProject(projectId)) ?? project, started.error.split("\n")[0]);
    return { state: "none" };
  } finally { waiter.trying = false; }
}

/** 줄에 세운다(설계 받기를 받았는데 자리가 없었다). 프로젝트에는 startServerTurn이 이미 줄 선 것으로 적어 두었다 */
export function holdDesign(projectId: string, who: { user: PublicUser; vault: Vault; dashboardUrl: string }) {
  const before = waiters.get(projectId);
  if (before?.timer) clearTimeout(before.timer);
  waiters.set(projectId, { ...who, timer: null, trying: before?.trying ?? false });
  schedule(projectId);
}

/**
 * 화면이 줄 선 프로젝트를 보고 있을 때 부른다: 서버가 다시 켜져 줄이 메모리에서 사라졌으면 다시 세우고, 바로 한 번 해 본다.
 * 줄이 살아 있으면 건드리지 않는다(서버가 제 박자로 다시 해 본다).
 */
export async function kickDesign(project: LocalProject, who: { user: PublicUser; vault: Vault; dashboardUrl: string }): Promise<QueueState> {
  if (project.designRun?.state !== "queued" || project.ownerId !== who.user.id) return { state: "none" };
  if (waiters.has(project.id)) return { state: "queued" };
  waiters.set(project.id, { ...who, timer: null, trying: false });
  return attempt(project.id);
}

/** 테스트용: 지금 바로 한 번 해 본다 / 줄을 비운다 */
export const tryQueuedNow = (projectId: string) => attempt(projectId);
export function resetDesignQueue() { for (const id of [...waiters.keys()]) drop(id); }
export const queuedProjects = () => [...waiters.keys()];
