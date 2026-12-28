// 무거운 턴(분석, 설계 받기, 이어서 설계, 코드 만들기, 빌드 시작)을 누르기 전에 보이는 한 줄: 예상 비용의 범위와 지금 잔액.
// 순수 계산만 둔다. 값은 /api/helper/status의 webAi.estimate에서 온다(lib/web-ai/status.ts).

import { awaitingFirstAnswers } from "./analysis";
import { isCodingTurn } from "./code-space/is-coding-turn";
import type { LocalProject } from "./project-types";
import { resumesDesign } from "./web-ai/instruction";

export type TurnCostKind = "analysis" | "design" | "resume" | "code" | "turn";
export type TurnEstimate = { minKrw: number; maxKrw: number; /** 시작할 수 있는 가장 적은 잔액(달러와 원). 보이는 범위의 아래쪽보다 낮을 수 있다 */ minUsd: number; startKrw?: number; wait: string; /** 한 번에 끝나지 않고 나뉠 수 있다(설계 받기) */ split?: boolean };
export type CostStatus = { path?: string | null; webAi?: { balanceUsd: number; balanceKrw: number; /** 사전 조사 한 번의 값(원). 조사 카드에 보인다 */ researchKrw?: number; estimate?: Partial<Record<TurnCostKind, TurnEstimate>>; /** 수정안 승인 뒤 새 코드를 쓰는 턴의 어림 */ approve?: { krw: number; minUsd: number }; mock?: boolean } | null };

const won = (krw: number) => `${Math.max(0, Math.round(krw)).toLocaleString("ko-KR")}원`;

/** 범위 한 줄. 아래위가 같으면 값 하나만 적는다("200원~200원"이 아니라 "200원") */
export const wonRange = (minKrw: number, maxKrw: number): string => (Math.round(minKrw) >= Math.round(maxKrw) ? won(maxKrw) : `${won(minKrw)}~${won(maxKrw)}`);

/** 연결 앱이 켜져 있으면 그 사람의 AI 요금제로 답한다. 달그락 잔액이 들지 않으니 값 대신 이 한 줄을 보인다 */
export const OWN_PLAN_LINE = "내 AI 요금제로 해요";

/** 사전 조사 카드의 제목. 값은 달그락 AI가 조사할 때만 붙는다 */
export const researchTitle = (status: CostStatus | null): string => {
  if (status?.path === "helper") return `사전 조사 · 1~2분 · ${OWN_PLAN_LINE}`;
  return `사전 조사${status?.webAi?.researchKrw ? ` 약 ${won(status.webAi.researchKrw)}` : ""} · 1~2분`;
};

/**
 * 버튼 위의 한 줄. 웹 안의 AI가 답하면 예상 비용과 잔액, 연결 앱이 답하면 값 없이 '내 AI 요금제로 해요'. 답할 곳이 없거나 아직 모르면 null.
 * short: 잔액이 최소 비용에 못 미쳐 시작할 수 없다. 버튼은 눌리지 않고, 이 줄이 까닭을 말한다.
 */
export function turnCostLine(status: CostStatus | null, kind: TurnCostKind): { line: string; short: boolean } | null {
  if (status?.path === "helper") return { line: OWN_PLAN_LINE, short: false };
  const e = status?.path === "server" ? status.webAi?.estimate?.[kind] : null;
  if (!e || !status?.webAi) return null;
  const short = status.webAi.balanceUsd < e.minUsd;
  if (short) return { line: `잔액 부족 · 최소 약 ${won(e.startKrw ?? e.minKrw)} 필요 (잔액 약 ${won(status.webAi.balanceKrw)})`, short };
  return { line: `예상 약 ${wonRange(e.minKrw, e.maxKrw)} · 잔액 약 ${won(status.webAi.balanceKrw)} · ${e.wait}${e.split ? " · 나눠서 진행될 수 있어요" : ""}`, short };
}

/** 이 말을 달그락 AI가 답하면 어떤 종류의 턴이 되는가. 서버(lib/web-ai/server-turn.ts)와 같은 순서로 본다 */
export function turnKindFor(project: LocalProject | null, channel: string, instruction = false): TurnCostKind {
  if (instruction) return resumesDesign(project) ? "resume" : "design";
  if (isCodingTurn(project, channel)) return "code";
  return project && (channel === "main" || channel === "chief") && awaitingFirstAnswers(project) ? "analysis" : "turn";
}

/**
 * 내 AI가 답하지 못했을 때의 "달그락 AI로 받기" 단추 곁의 한 줄. 돈이 드는 길이라 누르기 전에 반드시 보인다.
 * 운영자가 막은 계정이면 null(단추도 없다). short면 잔액이 모자라 누를 수 없다.
 * 달그락 AI를 한 번도 쓰지 않은 계정(chosen이 아님)의 잔액에는 시작 한도·이번 달 제공분이 아직 안 들어 있을 수 있어 막지 않는다. 서버가 다시 본다.
 */
export function takeOverLine(webAi: (NonNullable<CostStatus["webAi"]> & { allowed?: boolean; chosen?: boolean }) | null | undefined, kind: TurnCostKind): { line: string; short: boolean } | null {
  if (!webAi?.allowed) return null;
  if (webAi.mock) return { line: "연습 모드 · 비용 없음", short: false };
  const cost = turnCostLine({ path: "server", webAi }, kind);
  if (cost?.short && webAi.chosen) return cost;
  const e = webAi.estimate?.[kind];
  return { line: `잔액에서 빠져요${e ? ` · 약 ${wonRange(e.minKrw, e.maxKrw)}` : ""}${webAi.chosen ? ` · 잔액 약 ${won(webAi.balanceKrw)}` : ""}`, short: false };
}

/**
 * 수정안 확인 카드의 '승인하면' 한 줄: 승인 뒤에 무엇이 일어나는지와 예상 비용.
 * - needsCode: 이 수정안이 코드를 바꾸는가. 바꾸면 승인 뒤 대장이 새 코드를 쓴다(AI 턴 하나). 아니면 순서만 바뀌고 비용이 없다.
 * - follow: 승인 뒤 대장의 턴을 이어서 돌릴지. 잔액이 모자라면 돌리지 않고 그렇다고 말한다.
 * 사람이 누르기 전에 알아야 하는 것이라, 승인 단추 바로 위에 둔다.
 */
export function approveNextLine(status: CostStatus | null, needsCode: boolean): { line: string; follow: boolean } {
  if (!needsCode) return { line: "승인하면 순서가 바로 바뀌어요 · 비용 없음", follow: false };
  const head = "승인하면 대장이 새 코드와 순서를 만들어요";
  const ai = status?.path === "server" ? status.webAi : null;
  if (status?.path === "helper") return { line: `${head} · ${OWN_PLAN_LINE}`, follow: true };
  // 내 AI(커넥터)로 답하면 달그락 잔액이 들지 않는다
  if (!ai) return { line: head, follow: true };
  if (ai.mock || !ai.approve) return { line: `${head} · 연습 모드라 비용 없음`, follow: true };
  if (ai.balanceUsd < ai.approve.minUsd) return { line: `승인하면 순서가 바로 바뀌어요 · 새 코드는 잔액이 모자라 아직 못 만들어요 (잔액 약 ${won(ai.balanceKrw)})`, follow: false };
  return { line: `${head} · 예상 약 ${won(ai.approve.krw)}`, follow: true };
}
/** '코드 만들기'를 누르면 대장에게 가는 말. 첫 줄은 대화에 '누른 것 한 줄'로 보인다 */
export const CODE_MAKE_TEXT = "코드 만들기\n\n(사람이 만들기 화면에서 '코드 만들기'를 눌렀어요. 승인된 설계대로 보드에 올릴 코드를 만들고, 다 되면 '코드 올리기'를 누르라고 한 줄로 알려 주세요.)";
/** 리눅스 컴퓨터(라즈베리 파이)는 USB로 올리지 않는다: '코드 올리기' 단추가 없고, 만들기의 '설정 넣기' 단계에서 기기로 옮긴다 */
export const CODE_MAKE_TEXT_LINUX = "코드 만들기\n\n(사람이 만들기 화면에서 '코드 만들기'를 눌렀어요. 승인된 설계대로 이 기기에서 돌릴 프로그램을 만들어 주세요. 이 기기는 리눅스 컴퓨터라 화면에 '코드 올리기' 단추가 없어요. 설치 스크립트·서비스 파일·설치 순서 README는 만들지 마세요: 서버가 만든 코드로 설정 파일 하나를 만들고, 만들기 탭에서 기기에 넣는 단계('설정 넣기' 또는 '달그락 연결 앱 깔기')가 넣는 순서를 보여 줘요. 시작 파일(firmware/main.py) 하나를 띄우면 다 돌게 하고, 띄울 명령을 정하지 않은 채 끝내지 마세요. 다 되면 만들기 탭에서 기기에 넣는 단계('설정 넣기' 또는 '달그락 연결 앱 깔기')를 그대로 따라 하라고 한 줄로 알려 주세요.)";
/** 장치 하나의 코드를 만들어 달라는 말 */
export const unitCodeText = (name: string) => `${name}에 올릴 코드를 만들어 주세요. 설계대로 센서를 읽고 다른 장치와 주고받는 것까지 채워 주세요.`;
export const codeMakeText = (linux: boolean) => (linux ? CODE_MAKE_TEXT_LINUX : CODE_MAKE_TEXT);
/**
 * 만들기의 '코드 만들기' 카드가 보일 때인가: 회로는 있는데 보드에 올릴 코드가 아직 없다.
 * 코드가 생기면 같은 자리에 '코드 올리기' 카드가 온다(코드 만들기 → 코드 올리기 순서가 화면에 보인다).
 */
export const needsCodeMake = (hasCircuit: boolean, hasCode: boolean): boolean => hasCircuit && !hasCode;
/**
 * 지금 대장이 그 코드를 만들고 있는가. 첫 파일이 생겨도 턴이 끝나야 다 된 것이다
 * (누른 지 15초 만에 '코드 만들었어요'로 바뀌고, 대장은 2분을 더 일했다).
 */
export function codeMaking(project: { messages?: Array<{ role: string; text: string; createdAt: string }>; codeSpace?: { createdAt: string } | null }, busy: boolean, /** 뒤에서 하는 코드 일이 이 프로젝트에 있는가 */ behind = false): boolean {
  if (behind) return true;
  if (!busy) return false;
  const said = [...(project.messages ?? [])].reverse().find((m) => m.role === "user");
  return !!said?.text.startsWith("코드 만들기") || (!!project.codeSpace && !!said && project.codeSpace.createdAt >= said.createdAt);
}
/** 승인 뒤 대장에게 가는 말. 첫 줄은 대화에 '누른 것 한 줄'로 보인다(사람의 말풍선이 아니다. lib/action-line.ts) */
export const APPROVED_TEXT = "수정안 승인 · 새 코드와 순서 만들기\n\n(사람이 화면에서 수정안의 '승인'을 눌렀어요. 승인된 설계대로 새 코드를 만들고, 다 되면 사람이 지금 할 일 하나를 알려 주세요.)";
