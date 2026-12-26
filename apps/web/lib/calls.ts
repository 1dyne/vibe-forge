import { boardOf, viewBoard } from "./board";
import { cartOf } from "./cart-jobs";
import { currentTab, imagineState, printInfo, shopGroups, shopsLeft, type TabId } from "./forge-tabs";
import type { LocalProject } from "./project-types";
import { qaOf, qaProgress } from "./qa";
import { isComplete } from "./release";
import { PROPOSAL_CALL, pendingProposals } from "./revision";
import { workflowFor } from "./workflow";

// 부름: 달그락이나 조가 사람을 부를 때의 규칙.
//   1) 부름 하나는 사람이 확인할 것 '한 가지'를 짧은 명사로 말한다 (장바구니 확인, 출력일 정하기, 3D 확인).
//   2) 누르면 그 한 가지가 있는 자리(탭 + 화면의 자리)에 바로 닿고, 할 일이 거기 있다.
//   3) 사람이 할 것이 없으면 부르지 않는다. 진행 소식은 조용히 쌓이고, 들여다볼 때만 보인다.
//   4) 여러 개면 수를 보이고, 막는 것부터 한 줄씩 늘어놓는다.
// 새 사실을 만들지 않는다. 저장된 상태에서 '사람 차례인 것'만 골라 낸다.

/** 화면의 자리. 프로젝트 화면이 이 이름의 자리(data-call)로 스크롤해 잠깐 비춘다 */
export type CallTarget = "ask" | "proposal" | "primary" | "declare" | "mockup" | "cart" | "visit-date" | "print-date" | "try" | /** 대장이 물어본 것에 답하기: 대화가 열린다 */ "reply";
export type Call = { id: string; label: string; tab: TabId; target: CallTarget; /** target이 ask일 때 그 카드 */ cardId?: string };

export const CALL_LABEL_MAX = 14;
/** 대장이 물은 것에 답하라는 부름의 이름 */
export const REPLY_CALL = "답하기";
const short = (text: string) => { const t = text.trim().replace(/[.!?。]+$/, ""); return t.length > CALL_LABEL_MAX ? `${t.slice(0, CALL_LABEL_MAX - 1)}…` : t; };

/** 대화에서 줄의 꾸밈(굵게, 목록 표시, 번호)을 뗀다 */
const bare = (line: string) => line.replace(/[*#`]/g, "").replace(/^\s*>\s*/, "").replace(/^\s*(?:[-•·]|\d{1,2}[.)])\s+/, "").trim();
const LIST = /^\s*(?:[-•·*]|\d{1,2}[.)]|[①-⑳])\s+/;
/** 답에서 사람에게 묻는 줄들(물음표로 끝나는 줄). 선택지 줄은 묻는 줄이 아니다 */
export function questionLines(text: string): string[] {
  return text.split("\n").map((raw) => ({ raw, line: bare(raw) })).filter(({ line }) => /[?？]$/.test(line) && line.length >= 4).map(({ line }) => line);
}
/**
 * 접힌 대화에 보일 한 줄. 대장이 물은 것이 있으면 그 물음(여럿이면 첫 물음과 수)을, 없으면 마지막 글 줄을 보인다.
 * 선택지의 마지막 줄("- 알아서 정해 주세요")이 미리보기가 되지 않게 한다.
 */
export function previewLine(text: string): string {
  const asked = questionLines(text);
  if (asked.length) return asked.length > 1 ? `${asked[0]} 외 ${asked.length - 1}개` : asked[0];
  const lines = text.split("\n").filter((l) => l.trim());
  const prose = lines.filter((l) => !LIST.test(l));
  return bare((prose.length ? prose : lines).at(-1) ?? "");
}
/** 준비하기를 지나면 낡는 안내인지: 주문을 마치고 만들기에 와 있는데 "살 것을 주문해요"가 접힌 줄에 남아 있었다 */
export const staleShopLine = (text: string): boolean => /준비하기에서 살 것을 (?:확인해 주세요|주문해요)/.test(text);

const REPLY_DAYS = 30;
/** 대장이 물어 놓고 사람의 답을 기다리는 말. 사람이 답했거나(뒤에 사람의 말이 있다) 묻지 않았으면 null */
export function openQuestion(project: Pick<LocalProject, "messages">, now = Date.now()): { id: string; question: string; count: number } | null {
  const main = (project.messages ?? []).filter((m) => (m.channel ?? "main") === "main" && !m.auto);
  const last = main.at(-1);
  if (!last || last.role !== "assistant") return null;
  if (now - Date.parse(last.createdAt) > REPLY_DAYS * 86_400_000) return null;
  const asked = questionLines(last.text);
  return asked.length ? { id: last.id, question: asked[0], count: asked.length } : null;
}

/** 이 프로젝트에서 사람을 기다리는 것. 막는 것부터 */
export function callsFor(project: LocalProject): Call[] {
  const out: Call[] = [];
  const started = workflowFor(project).phase === "workshop";
  const here = currentTab(project);
  // 1) 달그락이 넘긴 질문·부탁: 답이 있어야 달그락이 다음으로 간다
  for (const card of viewBoard(boardOf(project)).cards.filter((c) => c.active && c.turn === "person")) out.push({ id: `ask:${card.id}`, label: short(card.title), tab: here === "try" ? "build" : here, target: "ask", cardId: card.id });
  // 2) 승인을 기다리는 수정안
  // 부르는 이름은 할 일("수정안 확인")이고, 닿는 곳은 지금 탭 맨 위의 그 카드다
  for (const p of pendingProposals(project)) out.push({ id: `proposal:${p.id}`, label: PROPOSAL_CALL, tab: here, target: "proposal" });
  // 2-1) 대장이 대화에서 물은 것: 답이 있어야 대장이 다음으로 간다. 누르면 대화가 열린다
  // (아직 설계 전의 상상하기는 대화가 곧 화면이라 따로 부르지 않는다)
  const asked = openQuestion(project);
  if (asked && (started || imagineState(project) === "declare") && !pendingProposals(project).length) out.push({ id: `reply:${asked.id}`, label: REPLY_CALL, tab: here, target: "reply" });
  if (!started) {
    const state = imagineState(project);
    if (state === "confirm") out.push({ id: "confirm", label: "아이디어 확인", tab: "imagine", target: "primary" });
    if (state === "declare") out.push({ id: "declare", label: "기기 확인", tab: "imagine", target: "declare" });
    if (state === "ready") out.push({ id: "ready", label: "3D 확인", tab: "imagine", target: "mockup" });
    return out;
  }
  if (isComplete(project)) return out;
  // 3) 준비하기: 주문, 갈 날짜, 출력일
  const groups = shopGroups(project);
  if (shopsLeft(groups).length) out.push({ id: "cart", label: "장바구니 확인", tab: "prepare", target: "cart" });
  const print = printInfo(project);
  if (print.needed && !print.date && !print.done) out.push({ id: "print-date", label: "출력일 정하기", tab: "prepare", target: "print-date" });
  // 4) 써 보기: 답하지 않은 확인, 다 답했으면 완성
  const qa = qaOf(project);
  if (qa.enabled) { const left = qaProgress(qa).unanswered; out.push(left ? { id: "try", label: `써 보기 ${left}개`, tab: "try", target: "try" } : { id: "finish", label: "완성 확인", tab: "try", target: "primary" }); }
  return out;
}

/** 사람이 바꿔 담은 상품을 달그락이 아직 견주지 않았다(사람 차례가 아니라 달그락 차례다. 부르지 않는다) */
export const swapsWaiting = (project: LocalProject) => cartOf(project).swaps.filter((s) => s.recheck).length;

// ── 부를 수 있는 말인가 ─────────────────────────────────────────────────────
const ACTION = /[?？]|주세요|주실|줄래요|할까요|될까요|인가요|나요|골라|고르|정해|확인|재서|재 주|알려|눌러|올려|찍어|꽂|끼우|납땜|조립|주문|결제|예약|승인|답해|적어|보내/;
const STATUS = /(했어요|됐어요|마쳤어요|끝났어요|저장했어요|만들었어요|넣었어요|바꿨어요|하는 중이에요|중이에요|예정이에요|할게요|드릴게요)[.!\s]*$/;

/**
 * 사람 차례로 넘기는 카드에 '사람이 할 한 가지'가 있는지 본다. 없으면 달그락에게 돌려줄 말(해요체), 있으면 null.
 * 소식만 전하는 부름(다 했어요, 저장했어요)은 받지 않는다. 그런 것은 부르지 않고 note·진행 기록으로 남긴다.
 */
export function callGuard(input: { title: string; ask?: string; hasPrompt?: boolean }): string | null {
  const ask = input.ask?.trim() ?? "";
  if (input.hasPrompt) return ask ? null : "사람을 부를 때는 확인할 것 한 가지를 ask에 한 문장으로 적어 주세요.";
  if (!ask) return `「${input.title}」: 사람을 부를 때는 사람이 할 것 한 가지를 ask에 적어 주세요(예: 출력일을 정해 주세요). 알릴 소식뿐이면 부르지 않아요. turn은 그대로 두고 note에 남겨 주세요.`;
  if (!ACTION.test(ask) || (STATUS.test(ask) && !/[?？]|주세요|할까요|될까요/.test(ask))) return `「${input.title}」: 사람이 할 것이 없는 소식이에요("${ask.slice(0, 40)}"). 소식으로는 사람을 부르지 않아요. turn은 그대로 두고 note에 남기거나, 사람이 확인·결정할 한 가지를 ask에 적어 주세요.`;
  return null;
}
