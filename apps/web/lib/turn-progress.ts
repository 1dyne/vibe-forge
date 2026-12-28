// 한 턴이 도는 동안 "지금 무엇을 하고 있는지"를 화면에 그리기 위한 계산. 순수 함수만 둔다(화면과 서버가 같이 쓴다).
//
// 원칙: 지어내지 않는다. 목록의 줄 하나하나는 실제로 온 사건에서만 생긴다.
//   - 도구 한 번 = 한 줄. 서버(웹 안의 AI)가 부르기 직전에 "하는 중"을 보내고, 끝나면 "됨/안 됨"을 보낸다.
//   - "생각하는 중"은 서버가 모델을 부르고 답의 첫 글자를 기다리는 동안, "답을 쓰는 중"은 글이 실제로 흘러오는 동안이다.
//   - 연결 앱은 진행 글(status)만 보낸다. 그 글을 그대로 한 줄씩 쌓고, 다음 소식이 오면 앞 줄을 끝난 것으로 본다
//     (됐는지 안 됐는지는 연결 앱이 알려 주지 않으므로 '안 됨' 표시는 웹 안의 AI에서만 나온다).

/** 진행 글에 붙는 표식. 웹 안의 AI만 붙인다 */
export type StepMark = { id: string; state: "run" | "ok" | "fail" };
export type ProgressEvent =
  | { type: "status"; text: string; step?: StepMark; phase?: "think"; /** 긴 턴의 걸음("부품 고르는 중 2/7")과 보통 걸리는 시간 한 줄. 웹 안의 AI의 설계 받기 턴이 붙인다 */ stage?: string; eta?: string }
  | { type: "delta" }
  | { type: "done" };

export type LiveStep = { key: string; label: string; state: "run" | "ok" | "fail" };
/** send: 내 말을 보내는 중 · wait: 보냈고 연결 앱이 받아 가기를 기다리는 중 · taken: 연결 앱이 받았고 첫 소식을 기다리는 중 · think: 모델의 답을 기다리는 중 · write: 글이 흘러오는 중 · tool: 도구가 도는 중 */
export type TurnPhase = "send" | "wait" | "taken" | "think" | "write" | "tool";
export type TurnProgress = { steps: LiveStep[]; phase: TurnPhase; /** 표식 없는 줄에 붙이는 번호 */ seq: number; /** 긴 턴의 걸음("부품 고르는 중 2/7") */ stage?: string; /** 보통 걸리는 시간 한 줄("보통 3~6분") */ eta?: string };

/** 끝난 턴의 답에 남기는 한 줄(프로젝트 기록에 저장된다). 도구에 넣은 값이나 결과는 남기지 않는다 */
export type TurnStep = { label: string; ok: boolean };

export const MAX_LIVE_STEPS = 60;
export const emptyProgress = (phase: TurnPhase = "send"): TurnProgress => ({ steps: [], phase, seq: 0 });

const clean = (text: string) => text.replace(/\s+/g, " ").replace(/[.…·\s]+$/u, "").trim().slice(0, 80);
/** 연결 앱 창에서 사람의 확인을 기다린다는 글은 '한 일'이 아니다(따로 노란 상자로 보인다) */
const isWaitingText = (text: string) => /^컴퓨터의 연결 앱 창에서/.test(text);
const isLoose = (step: LiveStep) => step.key.startsWith("s");
const closeLoose = (steps: LiveStep[]): LiveStep[] => steps.some((s) => isLoose(s) && s.state === "run") ? steps.map((s) => isLoose(s) && s.state === "run" ? { ...s, state: "ok" } : s) : steps;

export function reduceProgress(start: TurnProgress, event: ProgressEvent): TurnProgress {
  // 걸음과 걸리는 시간은 온 대로 적어 둔다(뒤의 소식이 지우지 않는다)
  const before = event.type === "status" && (event.stage || event.eta) ? { ...start, ...(event.stage ? { stage: event.stage } : {}), ...(event.eta ? { eta: event.eta } : {}) } : start;
  if (event.type === "delta") return { ...before, steps: closeLoose(before.steps), phase: "write" };
  if (event.type === "done") return { ...before, steps: before.steps.map((s) => s.state === "run" ? { ...s, state: "ok" } : s) };
  if (event.phase === "think") return { ...before, steps: closeLoose(before.steps), phase: "think" };
  const label = clean(event.text);
  if (event.step) {
    const key = `t${event.step.id}`;
    const at = before.steps.findIndex((s) => s.key === key);
    if (event.step.state === "run") {
      if (at >= 0) return before;
      return { ...before, steps: [...closeLoose(before.steps), { key, label: label || "달그락 도구 쓰기", state: "run" as const }].slice(-MAX_LIVE_STEPS), phase: "tool" };
    }
    // 끝났다는 소식: 그 사이에 쌓인 표식 없는 줄(조수의 진행 등)도 끝난 것이다
    const closed = closeLoose(before.steps);
    if (at < 0) return { ...before, steps: [...closed, { key, label: label || "달그락 도구 쓰기", state: event.step.state }].slice(-MAX_LIVE_STEPS) };
    return { ...before, steps: closed.map((s) => s.key === key ? { ...s, state: event.step!.state } : s) };
  }
  if (!label || isWaitingText(label)) return before;
  const last = before.steps[before.steps.length - 1];
  if (last && isLoose(last) && last.state === "run" && last.label === label) return before;
  return { ...before, steps: [...closeLoose(before.steps), { key: `s${before.seq + 1}`, label, state: "run" as const }].slice(-MAX_LIVE_STEPS), phase: "tool", seq: before.seq + 1 };
}

/** 지금 도구가 돌고 있지 않을 때 보일 말. 도구가 도는 중이면 null(그 줄이 스스로 말한다) */
export function phaseText(progress: TurnProgress): string | null {
  if (progress.steps.some((s) => s.state === "run")) return null;
  // wait: 연결 앱은 생각하는 중인지 알려 주지 않는다. 모르는 것을 "생각하는 중"이라고 하지 않는다.
  return progress.phase === "write" ? "답을 쓰는 중" : progress.phase === "send" ? "전하는 중" : progress.phase === "wait" ? "답을 기다리는 중" : progress.phase === "taken" ? "받았어요 · 답 준비 중" : progress.phase === "tool" ? "다음 일을 기다리는 중" : "생각하는 중";
}

/** 걸린 시간을 0:07, 12:03처럼 */
export function elapsedText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** 턴이 끝났을 때 답 아래에 접어 둘 목록 */
export const finishedSteps = (progress: TurnProgress): TurnStep[] => progress.steps.map((s) => ({ label: s.label, ok: s.state !== "fail" }));

export const STEPS_KEPT = 40;
/** 프로젝트 기록에 남길 모양으로 다듬는다(길이와 개수를 자른다) */
export const keepSteps = (steps: TurnStep[]): TurnStep[] => steps.slice(0, STEPS_KEPT).map((s) => ({ label: clean(s.label) || "달그락 도구 쓰기", ok: !!s.ok }));

/** '한 일 n가지' 한 줄 */
export function stepsSummary(steps: TurnStep[]): string {
  const failed = steps.filter((s) => !s.ok).length;
  return `한 일 ${steps.length}가지${failed ? ` · 안 된 것 ${failed}가지` : ""}`;
}
