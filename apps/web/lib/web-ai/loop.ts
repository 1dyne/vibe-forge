import type Anthropic from "@anthropic-ai/sdk";
import { approxTokens } from "./estimate";
import { callTool } from "../mcp-tools";
import { loadGroups, loadHint, realCall } from "./tool-groups";
import type { ToolContext } from "../tool-kit";
import type { Effort, ModelRequest, WebAiModel } from "./model";
import { addUse, costUsd, noUse, sharedReadsMode, sharedUsd, userUsd, type CostPrice, type SharedReads, type TokenUse } from "./pricing";
import { RESEARCH_MESSAGES, runResearch, type ResearchAsk, type ResearchOutcome, type ResearchSetup } from "./research";
import { toolLabel } from "../tool-labels";
import type { StepMark } from "../turn-progress";
import { sends1hCache } from "./model";
import { applyTrim, isReadOnlyTool, metaOf, planTrim, remainingCallsGuess, serverClearConfig, trimSettings, trimWorthIt, type ResultMeta, type TrimSettings } from "./context-trim";
import { withCacheMark } from "./cache-mark";
import { failedSearches, searchFactNote } from "./search-facts";
import { NO_WEB, countSearches, mergeSources, sourcesOf, webReserveUsd, webStatus, type Source, type WebTools } from "./web-tools";

// 서버에서 도는 도구 사용 고리. 모델이 도구를 부르면 커넥터와 똑같이 callTool로 실행하고,
// 결과(거절 포함)를 그대로 돌려줘 모델이 스스로 고치게 한다. 연결 앱(src/agent.mjs runTurn)과 같은 일을
// 사용자 컴퓨터 대신 서버가 한다.
//
// 한 턴의 상한 세 가지(도구 호출 수, 비용, 시간) 중 하나에 닿으면 모델을 더 부르지 않고
// "여기까지 했어요, 이어서 할까요?"로 사람에게 넘긴다.
//
// 웹 검색·링크 읽기는 Anthropic 서버 도구라 우리 서버가 실행하지 않는다. 응답 안에 호출 블록과 결과 블록이
// 함께 오고, 우리는 그 블록들을 고치지 않고 대화에 그대로 이어 붙인다.
// - stop_reason이 pause_turn이면(서버 쪽 고리가 중간에 쉼) 응답을 assistant로 붙이고 사용자 말 없이 다시 부른다.
// - 달그락 도구 호출과 섞여 오면 달그락 도구의 결과만 돌려준다(서버 도구의 결과는 이미 응답 안에 있다).
// - 한 턴에 쓸 수 있는 검색·읽기 횟수가 있고, 그 몫이 낼 수 있는 값은 모델을 부르기 전 어림에 넣는다.
//
// 조수의 사전 조사(research_brief 도구)는 이 고리가 모델을 따로 불러 돌린다(research.ts). 조수가 쓴 실제 사용량과 비용은
// 이 턴의 use·usd에 더해지고 턴의 전체 상한(maxTotalUsd)에 들어간다. 조수가 쓴 시간은 대장의 시간 상한에서 뺀다(조수는 자기 시간 상한이 따로 있다).
// 캐시: 앞부분(도구 + 바뀌지 않는 지침)은 prompt.ts가 단 표시(기본 1시간)를 그대로 쓰고, 턴 안에서는 마지막 사용자 메시지에
// 5분 표시를 단다. 긴 턴에서 오래된 도구 결과를 덜어 내는 규칙은 context-trim.ts에 있다(생각 블록은 지우지 않는다).

export type TurnLimits = { maxToolCalls: number; maxUsd: number; maxMs: number; maxTokensPerCall: number; /** 서버 도구가 쉬었다 이어 가는(pause_turn) 횟수의 상한. 기본 5 */ maxPauses?: number; /** 조수의 조사까지 합친 턴 전체의 비용 상한. 없으면 maxUsd와 같다(조수는 대장의 남은 몫 안에서만 쓴다) */ maxTotalUsd?: number; /** 상한에 닿았을 때 마지막 답을 쓰는 호출의 길이 상한. 기본은 maxTokensPerCall과 1,500 가운데 작은 쪽 */ wrapTokens?: number; /** 설계 받기 턴: 웹 횟수를 넘겼다고 턴을 끊지 않는다(설계의 남은 조각이 만들어지지 않은 채 값만 나간다). 더 찾지 말라고 알리고 이어 가고, 두 배를 넘으면 멈춘다. 금액 상한은 그대로다 */ webSoft?: boolean; /** 살 곳을 찾는 데 남겨 둘 검색 횟수. 남은 검색이 이만큼이 되면 한 번 알린다 */ keepSearches?: number };
export type StopReason = "tools" | "budget" | "time" | "refusal" | "max_tokens" | "web";
export type TurnResult = {
  text: string;
  /** 마지막 호출이 도구 없이 끝낸 답 글(사람에게 하는 마지막 말). 상한에 닿으면 도구 없이 답만 쓰는 호출을 한 번 더 해서 채운다(wrapped). 그것도 못 했으면 빈 글이다. text에는 도구 사이사이에 한 말까지 다 들어 있다 */
  finalText: string;
  /** 상한(도구 수·비용·시간·웹)에 닿아, 도구를 멈추고 마지막 답을 쓰게 한 턴 */
  wrapped?: boolean;
  stopped: StopReason | null; toolCalls: Array<{ name: string; ok: boolean; error?: string }>; use: TokenUse;
  /** 사용자의 잔액에서 뺄 금액(조수 몫 포함). 공용 캐시 쓰기의 운영자 몫은 들어 있지 않다 */
  usd: number;
  /** 공용 캐시 쓰기 가운데 운영자가 내는 몫(pricing.ts sharedUsd). 실제 비용은 usd + sharedUsd */
  sharedUsd: number; rounds: number;
  /** 모델을 한 번도 부르지 못하고 금액 때문에 멈췄을 때: 첫 호출에 필요하다고 본 금액(어림). 이때 stopped는 "budget", rounds는 0이다 */
  needUsd?: number;
  /** 이 턴에 한 웹 검색(값을 낸 것)과 읽은 링크 수 */
  web: { searches: number; fetches: number; /** 검색 가운데 살 곳을 찾은 것 */ shop?: number; /** 오류로 끝난 검색(값을 내지 않아 searches에는 없다) */ failed?: number; /** 검색 횟수를 다 썼다 */ spent?: boolean };
  /** 답이 인용했거나 직접 읽은 주소 */
  sources: Source[];
  /** 이 턴에 조수가 한 사전 조사: 보낸 횟수와 그 비용(usd·use에 이미 들어 있다), 조수가 한 검색·읽기 */
  research?: { briefs: number; usd: number; searches: number; fetches: number; /** 조수가 쓴 토큰(use에 이미 들어 있는 것 가운데 조수의 몫) */ use?: TokenUse };
  /** 모델 호출이 실패했으면 그 오류. 그 전까지 쓴 비용은 use·usd에 남는다 */
  error?: unknown;
  /** 이 턴에 오래된 도구 결과를 덜어 낸 횟수와 줄어든 토큰(우리 쪽은 어림, 서버 쪽은 서버가 알려 준 값). 덜어 내지 않았으면 없다 */
  trimmed?: { times: number; results: number; tokens: number; by: "client" | "server" };
};
export const emptyTurn = (error?: unknown): TurnResult => ({ text: "", finalText: "", stopped: null, toolCalls: [], use: noUse(), usd: 0, sharedUsd: 0, rounds: 0, web: { searches: 0, fetches: 0 }, sources: [], ...(error === undefined ? {} : { error }) });

const num = (name: string, fallback: number) => { const raw = process.env[name]; const value = raw === undefined || raw.trim() === "" ? fallback : Number(raw); return Number.isFinite(value) && value > 0 ? value : fallback; };
// 한 턴의 금액 상한 기본값은 1달러다. 지침과 도구 목록이 길어(어림 11만 토큰) 캐시가 식은 첫 호출만으로 0.5달러 가까이 들기 때문에,
// 예전 기본값 0.5달러로는 모델을 한 번도 부르지 못하고 멈췄다. 상한은 도는 고리를 막는 것이지 첫 호출을 막는 것이 아니다.
/**
 * 턴 하나의 상한. 설계 받기는 다섯 조각을 한 번에 끝낼 수 있게 넉넉히 둔다:
 * 큰 설계(책상 로봇)가 예전 상한(2달러·8분·32번)의 비용에서 다섯 가지 중 두 가지만 하고 멈췄고, 이어서 한 값까지 합쳐 약 3.4달러·13분·40번쯤이었다.
 * 나눠 하면 앞의 것을 다시 읽는 값이 한 번 더 든다. 사람이 누르기 전에 보는 어림(turn-estimate.ts)이 이 전체를 말한다.
 */
export function turnLimits(instruction = false): TurnLimits {
  return {
    maxToolCalls: num(instruction ? "WEB_AI_INSTRUCTION_MAX_TOOL_CALLS" : "WEB_AI_MAX_TOOL_CALLS", instruction ? 64 : 16),
    maxUsd: num(instruction ? "WEB_AI_INSTRUCTION_MAX_USD" : "WEB_AI_MAX_TURN_USD", instruction ? 4 : 1),
    maxMs: num(instruction ? "WEB_AI_INSTRUCTION_MAX_SECONDS" : "WEB_AI_MAX_TURN_SECONDS", instruction ? 960 : 180) * 1000,
    maxTokensPerCall: num("WEB_AI_MAX_OUTPUT_TOKENS", 8000)
  };
}

const MAX_RESULT_CHARS = 60_000;
/** 줄여 보내기(compact)에서 거절 하나의 글자 상한. 거절은 고칠 것의 목록이라 이 안에 다 들어온다 */
const COMPACT_REJECT_CHARS = 6000;
/** 줄여 보내기에서 저장 도구가 성공했을 때의 글자 상한(그 도구의 말과 검사 결과) */
const COMPACT_OK_CHARS = 4000;
/**
 * 도구 결과의 데이터 부분은 들여쓰기 없이 보낸다(같은 내용, 토큰은 덜 든다).
 * compact(설계 받기 턴): 저장하는 도구가 성공할 때마다 따라오는 것 가운데 턴 안에서 바뀌지 않는 것을 뺀다.
 * - 프로젝트 요약(structuredContent)과 "다음: …" 순서 안내, [작업대] 덩어리. 프로젝트 상태는 턴을 시작할 때 서버가 한 번 붙여 주고, 순서는 지침에 있다.
 * - 남는 것: 그 도구가 한 말과 검사 결과(꼭 고쳐 주세요 · 한 번 봐 주세요). 읽는 도구(get_project, find_part_cards …)의 결과는 줄이지 않는다.
 * 호출마다 앞선 대화를 다시 읽으므로, 결과 하나가 5천~1만 5천 자씩 붙으면 그만큼이 남은 모든 호출에 얹힌다.
 */
export function toolResultText(result: Awaited<ReturnType<typeof callTool>>, options: { compact?: boolean; readOnly?: boolean } = {}): string {
  let text = result.content.map((part) => part.text).join("\n");
  const squeeze = !!options.compact && !options.readOnly;
  if (result.structuredContent) {
    const pretty = JSON.stringify(result.structuredContent, null, 2);
    if (text.includes(pretty)) text = text.replace(pretty, squeeze && !result.isError ? "" : JSON.stringify(result.structuredContent));
  }
  if (squeeze && !result.isError) {
    const cut = text.indexOf("\n[작업대]");
    if (cut >= 0) text = text.slice(0, cut);
    text = text.split("\n").filter((line) => !line.startsWith("다음: ")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  // WEB_AI_TOOL_RESULT_MAX_CHARS: 성공한 도구 결과를 이만큼만 돌려준다(비용 줄이기 선택지, 기본은 줄이지 않음).
  // 거절은 고치려면 이유를 다 읽어야 하므로 넉넉히 돌려준다. 줄이면 모델이 프로젝트 요약을 덜 보고, 필요하면 get_project를 다시 부른다.
  const cap = result.isError ? (options.compact ? COMPACT_REJECT_CHARS : MAX_RESULT_CHARS) : Math.min(squeeze ? COMPACT_OK_CHARS : MAX_RESULT_CHARS, Number(process.env.WEB_AI_TOOL_RESULT_MAX_CHARS) || MAX_RESULT_CHARS);
  const body = text.length > cap ? `${text.slice(0, cap)}\n…(길어서 줄였어요. 전체는 get_project로 볼 수 있어요)` : text;
  return `${result.isError ? "[거절됨] " : ""}${body}`;
}

/**
 * 모델을 처음 부르는 데 드는 금액의 어림(사용자 몫). 공용 앞부분은 캐시에서 읽는 값으로 세고(쓰는 값은 운영자 몫),
 * 나머지 입력은 캐시에 쓰는 값으로, 출력은 상한의 절반으로 센다. 턴을 열기 전에 잔액으로 시작할 수 있는지 볼 때도 쓴다.
 */
export function firstCallUsd(price: CostPrice, input: { sharedTokens: number; inputTokens: number; maxTokensPerCall: number; /** 공용 앞부분을 읽는 값을 누가 내는가(기본은 환경 변수). operator면 그 몫은 사용자의 어림에 넣지 않는다 */ sharedReads?: SharedReads }): number {
  const free = (input.sharedReads ?? sharedReadsMode()) === "operator";
  return costUsd(price, { input: 0, output: Math.ceil(input.maxTokensPerCall / 2), cacheRead: free ? 0 : Math.min(input.sharedTokens, input.inputTokens), cacheWrite: Math.max(0, input.inputTokens - input.sharedTokens) });
}

export const STOP_TEXT: Record<StopReason, string> = {
  tools: "한 번에 할 수 있는 만큼 도구를 썼어요.",
  budget: "이번 답에 쓸 수 있는 비용만큼 썼어요.",
  time: "이번 답에 쓸 수 있는 시간을 다 썼어요.",
  refusal: "이 요청은 이어서 답하기 어려워요. 다르게 말해 주시면 다시 해 볼게요.",
  max_tokens: "답이 길어져 중간에 멈췄어요.",
  web: "이번 답에서 웹을 찾아볼 수 있는 만큼 찾아봤어요."
};

/** 상한에 닿았을 때 마지막 답을 쓰게 하는 서버의 말. 이 호출은 도구를 부르지 못한다 */
export const WRAP_NOTE = "(달그락 서버 알림: 이번 답에서 쓸 수 있는 도구·비용·시간이 거의 찼어요. 도구를 더 부르지 말고, 지금까지 한 것만으로 사람의 물음에 바로 답해요. 물은 것의 답을 먼저 쓰고, 된 것과 아직 안 된 것, 사람이 지금 할 일 하나를 짧게 말해요. 확인하지 못한 것은 지어내지 말고 확인하지 못했다고 말해요.)";

export const WEB_LIMIT_NOTE = "(달그락 서버 알림: 이번 답에서 쓸 수 있는 웹 검색·링크 읽기 횟수를 다 썼어요. 더 찾지 말고 지금까지 확인한 것만으로 기록하고 답해요. 확인하지 못한 값은 지어내지 말고 확인하지 못했다고 적어요.)";

/** 검색 도구가 없는 화면에서 링크 읽기를 다 썼을 때: 검색을 다 썼다고 말하지 않는다 */
export const FETCH_ONLY_LIMIT_NOTE = "(달그락 서버 알림: 이번 답에서 쓸 수 있는 링크 읽기 횟수를 다 썼어요. 지금까지 확인한 것만으로 기록하고 답해요. 이 화면에는 웹 검색이 없어요. 검색이 막혔거나 한도에 걸렸다고 말하지 않아요.)";

/** 링크 읽기만 다 썼고 검색은 남았을 때. 검색까지 그만두게 하지 않는다(살 곳을 못 찾은 채로 끝난다) */
export const fetchLimitNote = (left: number) => `(달그락 서버 알림: 링크 읽기 횟수를 다 썼어요. 웹 검색은 ${left}번 남았어요. 남은 검색은 살 곳을 찾는 데 쓰고, 검색 결과에 보인 상품 주소와 값으로 기록해요.)`;
/** 설계 받기: 남은 검색을 살 곳 찾기에 쓰게 한다. 치수·사양을 찾느라 검색을 다 써서 상품 링크가 하나도 없던 일이 있었다 */
export const keepSearchNote = (left: number) => `(달그락 서버 알림: 웹 검색이 ${left}번 남았어요. 이제부터 남은 검색은 살 곳을 찾는 데만 써요. 살 부품마다 값이 큰 것부터 한 번씩 가게를 넣어 찾고, 찾은 것은 record_part_source로 남겨요. 치수나 사양을 더 찾지 않아요.)`;
/** 설계 받기: 살 것이 정해진 때(set_build_plan 저장) 바로 상품을 찾게 한다. 뒤로 미루면 다른 검색이 몫을 먼저 쓴다 */
export const shopNowNote = (left: number) => `(달그락 서버 알림: 살 것이 정해졌어요. 살 곳 찾기에 웹 검색 ${left}번이 따로 남아 있어요. 다음 답에서 값이 큰 것부터 부품마다 한 번씩 가게를 넣어 찾고(예: 'site:devicemart.co.kr 상품 낱말'), 상품 주소와 값이 보이면 record_part_source로 한꺼번에 남겨요.)`;
/**
 * 설계 받기에서 남은 검색 횟수. 살 곳의 몫(keep)은 따로 둔다: 사양 검색이 몫을 넘겨 써도 살 곳을 찾을 횟수는 남는다.
 * 다만 모두 합쳐 처음 몫의 1.5배를 넘지 않는다.
 */
export function designSearchesLeft(max: number, keep: number, used: { searches: number; shop: number }): number {
  const total = Math.max(0, max - used.searches);
  const shop = Math.min(Math.max(0, keep - used.shop), Math.max(0, Math.ceil(max * 1.5) - used.searches));
  return Math.max(total, shop);
}

export async function runToolLoop(input: {
  model: WebAiModel;
  price: CostPrice;
  system: Anthropic.TextBlockParam[];
  tools: Anthropic.Tool[];
  history: Anthropic.MessageParam[];
  user: Anthropic.MessageParam["content"];
  context: ToolContext;
  limits: TurnLimits;
  /** 켜 둔 웹 도구. 없으면 웹을 쓰지 않는다 */
  web?: WebTools;
  /** 이 턴의 깊이(없으면 모델 기본 설정) */
  effort?: Effort;
  /** 조수(사전 조사)의 모델·값표·상한. 없으면 이 턴에서는 조수를 보내지 못한다 */
  research?: ResearchSetup;
  /** 오래된 도구 결과 덜어 내기 설정(없으면 환경 변수에서 읽는다) */
  trim?: TrimSettings;
  /** 저장 도구의 결과에서 프로젝트 요약과 순서 안내를 빼고 보낸다(설계 받기 턴. toolResultText의 compact) */
  compactResults?: boolean;
  onDelta: (text: string) => void;
  /** 진행 글. 달그락 도구를 부르기 직전에는 step(이 호출의 번호, 하는 중)이 함께 온다 */
  onStatus: (text: string, step?: StepMark, /** 부르는 달그락 도구의 이름 */ tool?: string) => void;
  /** 달그락 도구 하나가 끝났다(됐는지 거절됐는지). 화면의 진행 목록에 체크 표시를 한다 */
  onStepEnd?: (text: string, step: StepMark, tool?: string) => void;
  /** 모델을 부르고 답을 기다리기 시작했다 */
  onThink?: () => void;
  /** 앞부분(도구 + 캐시 표시가 달린 지침)이 모든 사용자에게 같은 공용 앞부분인가. 없으면 1시간 캐시 표시가 달렸는지로 본다(1시간 표시는 공용 앞부분에만 단다) */
  sharedPrefix?: boolean;
  /** 공용 앞부분을 다시 읽는 값을 누가 내는가. 없으면 환경 변수(WEB_AI_SHARED_READS, 기본 operator) */
  sharedReads?: SharedReads;
  /** 모델 호출 하나가 끝날 때마다 이 턴이 지금까지 쓴 금액: 사용자 몫(조수 몫 포함)과 공용 캐시 쓰기의 운영자 몫. 서버가 꺼져도 남게 예약에 적어 두는 데 쓴다 */
  onSpend?: (usd: number, sharedUsd: number) => void;
  signal?: AbortSignal;
  now?: () => number;
}): Promise<TurnResult> {
  const now = input.now ?? Date.now;
  const started = now();
  const titles = new Map(input.tools.map((tool) => [tool.name, (tool.description ?? tool.name).split(". ")[0]]));
  const messages: Anthropic.MessageParam[] = [...input.history, { role: "user", content: input.user }];
  const toolCalls: TurnResult["toolCalls"] = [];
  let use = noUse();
  // usd는 사용자 몫이다. 공용 앞부분을 캐시에 새로 쓴 값의 운영자 몫(shared)은 턴 상한·잔액과 견주지 않는다.
  let usd = 0;
  let shared = 0;
  let full = "";
  let finalText = "";
  let rounds = 0;
  let stopped: StopReason | null = null;
  let lastInput = approxTokens(input.system) + approxTokens(input.tools) + approxTokens(messages);
  let pending = 0;
  const web = input.web ?? NO_WEB;
  const maxPauses = input.limits.maxPauses ?? 5;
  let pauses = 0;
  let container: string | undefined;
  let sources: Source[] = [];
  let limitNoted = false, fetchNoted = false, keepNoted = false;
  let shopSearches = 0; let shopNoted = false;
  let searchFails = 0, searchSpent = false, factNoted = false;
  const webUsed = () => ({ searches: use.webSearches ?? 0, fetches: use.webFetches ?? 0 });
  const trim = input.trim ?? trimSettings();
  const serverClear = serverClearConfig(trim);
  const resultMeta = new Map<string, ResultMeta>();
  let trimmed: TurnResult["trimmed"];
  // 공용 앞부분(모든 사용자에게 같은 도구 목록 + 바뀌지 않는 지침)의 크기 어림. 이 몫을 캐시에 새로 쓰는 값은 운영자가 내므로,
  // 첫 호출의 어림에서는 캐시에서 읽는 값으로 센다(첫 턴이 "비용 상한"으로 막히거나 잘리지 않는다).
  const prefixIs1h = sends1hCache({ system: input.system, tools: input.tools });
  const sharedPrefix = input.sharedPrefix ?? prefixIs1h;
  const sharedEst = sharedPrefix ? approxTokens(input.tools) + approxTokens(input.system.filter((block) => block.cache_control)) : 0;
  const firstEst = lastInput;
  // 공용 앞부분을 호출마다 다시 읽는 값도 운영자가 내는가(기본). 그러면 사용자의 금액·어림에 그 몫을 넣지 않는다.
  const readsFree = sharedPrefix && (input.sharedReads ?? sharedReadsMode()) === "operator";
  /** 공용 앞부분의 실제 토큰 수. 첫 호출의 응답에서 안다(새 턴의 대화는 캐시에 없으므로 첫 호출이 캐시에서 읽은 것, 또는 새로 쓴 공용 몫이 곧 앞부분이다) */
  let prefixTokens = 0;
  /** 이 응답의 캐시 쓰기 가운데 공용 앞부분의 몫 */
  const sharedOf = (usage: TokenUse, first: boolean): Pick<TokenUse, "sharedWrite" | "sharedWrite1h"> => {
    if (!sharedPrefix || !usage.cacheWrite) return {};
    // 1시간 표시는 공용 앞부분에만 달리므로 1시간으로 쓴 몫이 곧 공용 몫이다. 응답이 5분·1시간을 나눠 주지 않아 전부 1시간으로 센 경우를 생각해 어림의 2.5배에서 자른다.
    if (prefixIs1h) { const write = Math.min(usage.cacheWrite1h ?? 0, usage.cacheWrite, Math.ceil(sharedEst * 2.5)); return write > 0 ? { sharedWrite: write, sharedWrite1h: write } : {}; }
    // 5분 캐시: 첫 호출에서 캐시를 하나도 읽지 못했으면 앞부분까지 새로 쓴 것이다. 쓴 것을 어림의 비율로 나눈다.
    if (!first || usage.cacheRead > 0 || !firstEst) return {};
    const write = Math.min(usage.cacheWrite, Math.round(usage.cacheWrite * Math.min(1, sharedEst / firstEst)));
    return write > 0 ? { sharedWrite: write } : {};
  };
  /** 이 응답의 캐시 읽기 가운데 공용 앞부분의 몫(운영자가 낼 때만 적는다) */
  const sharedReadOf = (usage: TokenUse, first: boolean, wrote: Pick<TokenUse, "sharedWrite">): Pick<TokenUse, "sharedRead"> => {
    if (!readsFree) return {};
    if (first) prefixTokens = Math.min(wrote.sharedWrite ? wrote.sharedWrite : usage.cacheRead, Math.ceil(sharedEst * 2.5));
    return { sharedRead: Math.min(usage.cacheRead, first && wrote.sharedWrite ? 0 : prefixTokens) };
  };

  // 조수가 쓴 것은 따로 센다: 값표가 대장과 다를 수 있고, 대장의 웹 횟수 상한과 섞이면 안 된다.
  let researchUse = noUse();
  let researchUsd = 0;
  let researchMs = 0;
  let briefs = 0;
  // 조수가 쓴 것 가운데 사용자에게 받지 않는 몫(운영자 몫): 실패한 조사 전부, 달그락이 내는 조사(건강·안전) 전부, 상한을 넘겨 쓴 몫.
  let researchOperatorUsd = 0;
  const maxTotalUsd = input.limits.maxTotalUsd ?? input.limits.maxUsd;
  const round6 = (value: number) => Math.round(value * 1_000_000) / 1_000_000;
  const expectedOutput = Math.ceil(input.limits.maxTokensPerCall / 2);
  const research = async (ask: ResearchAsk): Promise<ResearchOutcome> => {
    const setup = input.research;
    const none = { usd: 0, searches: 0, fetches: 0, model: setup?.model.id ?? "" };
    const refuse = (code: "off" | "limit" | "budget", message: string): ResearchOutcome => ({ ok: false, code, message, cost: none, use: noUse() });
    if (!setup) return refuse("off", RESEARCH_MESSAGES.off);
    if (briefs >= setup.caps.maxPerTurn) return refuse("limit", RESEARCH_MESSAGES.limit);
    // 조사 결과를 읽고 답할 대장의 다음 호출 몫은 남겨 둔다.
    const next = costUsd(input.price, { input: 0, output: expectedOutput, cacheRead: Math.max(0, lastInput - (readsFree ? prefixTokens : 0)), cacheWrite: pending + 2000 });
    const free = ask.paidBy === "operator";
    const cap = free ? setup.caps.maxUsd : Math.min(setup.caps.maxUsd, round6(maxTotalUsd - usd - researchUsd - next));
    if (cap < setup.caps.minUsd) return refuse("budget", RESEARCH_MESSAGES.budget);
    briefs += 1;
    const at = now();
    const outcome = await runResearch({ setup, ask, capUsd: cap, onStatus: input.onStatus, signal: input.signal, now });
    researchMs += now() - at;
    researchUse = addUse(researchUse, outcome.use);
    // 사용자에게 받는 값: 결과가 나온 조사만, 그리고 상한(cap)까지만. 실패한 조사와 넘겨 쓴 몫은 운영자가 낸다.
    const charged = outcome.ok && !free ? Math.min(outcome.cost.usd, cap) : 0;
    researchUsd = round6(researchUsd + charged);
    researchOperatorUsd = round6(researchOperatorUsd + Math.max(0, outcome.cost.usd - charged));
    input.onSpend?.(round6(usd + researchUsd), round6(shared + researchOperatorUsd));
    return outcome.ok ? { ...outcome, cost: { ...outcome.cost, usd: charged } } : outcome;
  };
  const context: ToolContext = { ...input.context, path: "web", research };

  let wrapped = false;
  const finish = (reason: StopReason | null): TurnResult => {
    stopped = reason;
    return {
      text: full, finalText: reason === null || reason === "max_tokens" || wrapped ? finalText : "", ...(wrapped ? { wrapped } : {}), stopped, toolCalls, use: briefs ? addUse(use, researchUse) : use, usd: round6(usd + researchUsd), sharedUsd: round6(shared + researchOperatorUsd), rounds, web: { ...webUsed(), ...(shopSearches ? { shop: shopSearches } : {}), ...(searchFails ? { failed: searchFails } : {}), ...(searchSpent ? { spent: true } : {}) }, sources,
      ...(briefs ? { research: { briefs, usd: researchUsd, searches: researchUse.webSearches ?? 0, fetches: researchUse.webFetches ?? 0, use: researchUse } } : {}),
      ...(trimmed ? { trimmed } : {})
    };
  };

  // 상한에 닿았을 때: 도구를 부르지 못하게 하고 마지막 답만 쓰게 하는 호출을 한 번 한다(돈을 내고 답이 없는 턴을 만들지 않는다).
  // 이 호출의 몫은 도구를 쓰는 동안 미리 남겨 둔다(wrapReserve). 대화가 사용자 쪽 말(도구 결과)로 끝나 있을 때만 할 수 있다.
  const wrapTokens = Math.min(input.limits.maxTokensPerCall, input.limits.wrapTokens ?? 1500);
  const promptTokens = approxTokens(input.system) + approxTokens(input.tools);
  /** 마지막 답 호출의 어림: tool_choice를 바꾸면 대화 부분은 캐시에서 읽지 못하므로 대화는 새로 쓰는 값으로 센다 */
  const wrapCost = (extraTokens = 0) => costUsd(input.price, { input: 0, output: wrapTokens, cacheRead: Math.min(promptTokens, lastInput), cacheWrite: Math.max(0, lastInput - promptTokens) + pending + extraTokens });
  const wrapUp = async (reason: StopReason): Promise<TurnResult> => {
    const last = messages[messages.length - 1];
    if (!last || last.role !== "user" || rounds === 0) return finish(reason);
    const blocks: Anthropic.ContentBlockParam[] = typeof last.content === "string" ? [{ type: "text", text: last.content }] : [...last.content];
    // 아직 안 돈 서버 도구 호출이 남아 있으면 뺀다: 마지막 답에는 새 검색이 필요 없고, 남긴 채 글을 붙이면 API가 거절한다(400).
    dropOpenServerCalls(messages);
    messages[messages.length - 1] = { role: "user", content: [...blocks, { type: "text", text: input.limits.webSoft ? `${WRAP_NOTE}\n\n${searchFactNote({ on: web.maxSearches > 0, done: webUsed().searches, failed: searchFails, spent: searchSpent })}` : WRAP_NOTE }] };
    let streamed = "";
    input.onStatus("답을 쓰는 중");
    input.onThink?.();
    let reply: Awaited<ReturnType<WebAiModel["call"]>>;
    try {
      reply = await input.model.call({ system: input.system, tools: input.tools, messages: withCacheMark(messages), maxTokens: wrapTokens, signal: input.signal, noTools: true,
        ...(web.tools.length ? { serverTools: web.tools } : {}), ...(container ? { container } : {}), ...(input.effort ? { effort: input.effort } : {}) },
        (delta) => { if (!streamed && full) input.onDelta("\n\n"); streamed += delta; input.onDelta(delta); });
    } catch (error) {
      return { ...finish(reason), error };
    }
    rounds += 1;
    use = addUse(use, { ...reply.usage, ...sharedOf(reply.usage, false) });
    shared = sharedUsd(input.price, use);
    usd = userUsd(input.price, use);
    input.onSpend?.(round6(usd + researchUsd), shared);
    const text = reply.content.some((block) => block.type === "tool_use") ? "" : textOf(reply.content);
    if (text) { full += (full ? "\n\n" : "") + text; finalText = text; wrapped = true; }
    sources = mergeSources(sources, sourcesOf(reply.content));
    return finish(reason);
  };

  for (;;) {
    if (now() - started - researchMs > input.limits.maxMs) return wrapUp("time");
    // 다음 호출의 어림: 앞서 읽은 것은 캐시로, 새로 붙은 것은 캐시 쓰기로, 출력은 상한의 절반을 쓴다고 본다.
    // 첫 호출은 캐시가 비어 있다고 보고 캐시 쓰기로 센다. 공용 앞부분만은 읽는 값으로 센다(쓰는 값은 운영자 몫). 어림이 남은 몫을 넘으면 부르지 않는다.
    const projected = rounds === 0
      ? firstCallUsd(input.price, { sharedTokens: sharedEst, inputTokens: lastInput, maxTokensPerCall: input.limits.maxTokensPerCall, sharedReads: readsFree ? "operator" : "user" })
      : costUsd(input.price, { input: 0, output: expectedOutput, cacheRead: Math.max(0, lastInput - (readsFree ? prefixTokens : 0)), cacheWrite: pending });
    // 웹 몫: 아직 안 쓴 검색·읽기가 다음 호출에서 낼 수 있는 가장 큰 값(검색 요금 + 읽어 올 글의 토큰)을 더한다.
    const webReserve = web.tools.length ? webReserveUsd(web, input.price, webUsed()) : 0;
    if (rounds === 0) {
      if (usd + projected + webReserve > input.limits.maxUsd || usd + researchUsd + projected > maxTotalUsd) return { ...finish("budget"), needUsd: round6(projected + webReserve) };
    } else {
      // 도구를 더 쓰는 호출은, 그 뒤에 마지막 답을 쓸 몫까지 남을 때만 한다. 남지 않으면 지금 답을 쓰게 한다.
      const after = wrapCost(expectedOutput + 2000);
      if (usd + projected + webReserve + after > input.limits.maxUsd || usd + researchUsd + projected + after > maxTotalUsd) return wrapUp("budget");
    }

    // 마지막 메시지에 캐시 표시를 달아, 같은 턴의 다음 호출이 앞부분을 캐시에서 읽게 한다.
    const request: ModelRequest = {
      system: input.system, tools: input.tools, messages: withCacheMark(messages), maxTokens: input.limits.maxTokensPerCall, signal: input.signal,
      ...(web.tools.length ? { serverTools: web.tools } : {}), ...(container ? { container } : {}), ...(input.effort ? { effort: input.effort } : {}),
      ...(serverClear ? { contextManagement: serverClear } : {})
    };
    let streamed = "";
    let gap = false;
    let reply: Awaited<ReturnType<WebAiModel["call"]>>;
    input.onThink?.();
    try {
      reply = await input.model.call(request,
        (delta) => { if ((!streamed && full) || (gap && streamed)) { input.onDelta("\n\n"); if (streamed) streamed += "\n\n"; } gap = false; streamed += delta; input.onDelta(delta); },
        (event) => { if (event.type === "server_tool") { gap = true; input.onStatus(webStatus(event.name, event.input)); } });
    } catch (error) {
      if (streamed) full += (full ? "\n\n" : "") + streamed;
      return { ...finish(null), error };
    }
    rounds += 1;
    const wrote = sharedOf(reply.usage, rounds === 1);
    use = addUse(use, { ...reply.usage, ...wrote, ...sharedReadOf(reply.usage, rounds === 1, wrote) });
    shared = sharedUsd(input.price, use);
    usd = userUsd(input.price, use);
    input.onSpend?.(round6(usd + researchUsd), round6(shared + researchOperatorUsd));
    lastInput = reply.usage.input + reply.usage.cacheRead + reply.usage.cacheWrite + reply.usage.output;
    if (reply.container) container = reply.container;
    if (reply.cleared && reply.cleared.toolUses > 0) trimmed = { times: (trimmed?.times ?? 0) + 1, results: (trimmed?.results ?? 0) + reply.cleared.toolUses, tokens: (trimmed?.tokens ?? 0) + reply.cleared.inputTokens, by: "server" };
    const text = textOf(reply.content);
    if (text) full += (full ? "\n\n" : "") + text;
    sources = mergeSources(sources, sourcesOf(reply.content));
    if (reply.stopReason === "refusal") return finish("refusal");
    const used = webUsed();
    const kinds = countSearches(reply.content);
    shopSearches += kinds.shop;
    const broke = failedSearches(reply.content); searchFails += broke.length;
    if (broke.length) console.error("web ai search failed", [...new Set(broke)].join(","));
    if (web.maxSearches > 0 && used.searches >= web.maxSearches) searchSpent = true;
    const webTimes = input.limits.webSoft ? 2 : 1;
    const overWeb = web.tools.length > 0 && (used.searches > web.maxSearches * webTimes || used.fetches > web.maxFetches * webTimes);
    const calls = reply.content.filter((block): block is Anthropic.ToolUseBlock => block.type === "tool_use");
    finalText = calls.length ? "" : text;
    if (!calls.length) {
      if (reply.stopReason !== "pause_turn") return finish(reply.stopReason === "max_tokens" ? "max_tokens" : null);
      // 서버 도구가 중간에 쉬었다: 응답을 고치지 않고 그대로 붙여 다시 부르면 서버가 이어서 한다. 사용자 말은 붙이지 않는다.
      if (overWeb || ++pauses > maxPauses) return finish("web");
      messages.push({ role: "assistant", content: reply.content as Anthropic.ContentBlockParam[] });
      pending = approxTokens(reply.content);
      continue;
    }
    if (reply.stopReason !== "tool_use" && reply.stopReason !== "pause_turn") return finish(reply.stopReason === "max_tokens" ? "max_tokens" : null);

    // 서버 도구 블록(호출·결과)과 생각 블록도 받은 그대로 돌려보낸다. 달그락 도구 호출에만 결과를 붙인다.
    messages.push({ role: "assistant", content: reply.content as Anthropic.ContentBlockParam[] });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const call of calls) {
      // 상한을 넘는 호출은 실행하지 않고, 그렇다고 모델에게 알린다(다음 호출은 하지 않는다).
      if (toolCalls.length >= input.limits.maxToolCalls) { results.push({ type: "tool_result", tool_use_id: call.id, content: "이번 턴의 도구 호출 상한에 닿아 실행하지 않았어요.", is_error: true }); continue; }
      // 가끔 쓰는 도구 묶음(tool-groups.ts): load_tools는 여기서 답하고, use_tool은 그 안의 진짜 도구로 풀어 커넥터와 똑같이 callTool로 실행한다.
      const real = realCall(call.name, call.input);
      const label = real.kind === "load" ? "도구 설명 읽는 중" : toolLabel(real.name, titles.get(real.name));
      const stepId = String(toolCalls.length + 1);
      input.onStatus(label, { id: stepId, state: "run" }, real.kind === "tool" ? real.name : undefined);
      const loaded = real.kind === "load" ? loadGroups(real.input) : null;
      const result: Awaited<ReturnType<typeof callTool>> = loaded ? { content: [{ type: "text", text: loaded.text }], ...(loaded.isError ? { isError: true } : {}) }
        : real.kind === "bad" ? { content: [{ type: "text", text: real.text }], isError: true }
        : await callTool(real.name, real.input, context);
      input.onStepEnd?.(label, { id: stepId, state: result.isError ? "fail" : "ok" }, real.kind === "tool" ? real.name : undefined);
      const text = toolResultText(result, { compact: !!input.compactResults, readOnly: real.kind !== "tool" || isReadOnlyTool(real.name) }) + (result.isError && real.kind === "tool" && call.name !== real.name ? loadHint(real.name) : "");
      toolCalls.push({ name: real.name, ok: !result.isError, ...(result.isError ? { error: text.slice(0, 400) } : {}) });
      results.push({ type: "tool_result", tool_use_id: call.id, content: text, ...(result.isError ? { is_error: true } : {}) });
      resultMeta.set(call.id, metaOf(real.name, real.kind === "tool" ? real.input : call.input, result));
    }
    // 웹 몫을 다 썼으면 그렇다고 알린다(도구 목록은 턴 안에서 바꾸지 않는다). 그래도 더 쓰면 그 응답까지만 받고 멈춘다.
    // 링크 읽기만 다 쓴 것과 검색까지 다 쓴 것을 나눠 알린다.
    const keep = input.limits.keepSearches ?? 0;
    const searchesLeft = keep ? designSearchesLeft(web.maxSearches, keep, { searches: used.searches, shop: shopSearches }) : Math.max(0, web.maxSearches - used.searches);
    const fetchSpent = web.tools.length > 0 && web.maxFetches > 0 && used.fetches >= web.maxFetches;
    const spentWeb = web.tools.length > 0 && !searchesLeft && (web.maxSearches > 0 || fetchSpent);
    // 살 곳의 몫만 남았는데 또 사양을 찾았으면 다시 알린다(한 번만 알렸더니 사양 검색이 몫을 다 썼다)
    const keepDue = keep > 0 && used.searches - shopSearches >= web.maxSearches - keep && (!keepNoted || kinds.spec > 0);
    const planned = keep > 0 && !shopNoted && calls.some((c, i) => c.name === "set_build_plan" && !results[i]?.is_error);
    const webSay = spentWeb ? (limitNoted ? "" : web.maxSearches > 0 ? WEB_LIMIT_NOTE : FETCH_ONLY_LIMIT_NOTE)
      : planned && shopSearches < keep ? shopNowNote(searchesLeft)
      : keepDue ? keepSearchNote(searchesLeft)
      : fetchSpent && !fetchNoted ? fetchLimitNote(searchesLeft) : "";
    // 설계의 마지막 조각(조립 가이드)이 저장되면 검색을 실제로 몇 번 했는지 알려 준다: 끝말이 사실과 다르지 않게
    const ending = !!input.limits.webSoft && !factNoted && calls.some((c, i) => c.name === "set_assembly_guide" && !results[i]?.is_error);
    if (ending) factNoted = true;
    const say = [webSay, ending ? searchFactNote({ on: web.maxSearches > 0, done: used.searches, failed: searchFails, spent: spentWeb }, searchesLeft) : ""].filter(Boolean).join("\n\n");
    if (planned) shopNoted = true;
    if (spentWeb) limitNoted = true; else if (webSay) { if (webSay.includes("링크 읽기 횟수")) fetchNoted = true; else if (keepDue) keepNoted = true; }
    // 모델이 웹 도구와 달그락 도구를 함께 부르면, 웹 도구는 우리 결과를 돌려준 다음 요청에서야 돈다.
    // 그때 사용자 말에는 tool_result만 있어야 한다(글 블록이 하나라도 붙으면 400으로 턴 전체가 실패한다). 그래서 알림을 마지막 결과의 글 안에 넣는다.
    const waiting = openServerCalls(messages).size > 0;
    if (say && waiting) { const last = results[results.length - 1]; last.content = `${last.content}\n\n${say}`; }
    const note: Anthropic.TextBlockParam[] = say && !waiting ? [{ type: "text", text: say }] : [];
    messages.push({ role: "user", content: [...results, ...note] });
    pending = approxTokens(reply.content) + approxTokens(results);
    if (overWeb) return wrapUp("web");
    if (toolCalls.length >= input.limits.maxToolCalls) return wrapUp("tools");
    // 오래된 도구 결과 덜어 내기(우리 쪽): 다음 요청이 문턱을 넘을 때만 살펴보고, 한 번에 묶어서, 아끼는 값이 캐시를 다시 쓰는 값보다 클 때만 한다.
    if ((trim.mode === "dedupe" || trim.mode === "readonly") && lastInput + pending >= trim.triggerTokens) {
      const plan = planTrim(messages, resultMeta, trim);
      const worth = trimWorthIt({ plan, price: input.price, nextInputTokens: lastInput + pending, triggerTokens: trim.triggerTokens, remainingCalls: remainingCallsGuess(rounds, toolCalls.length, input.limits.maxToolCalls) });
      if (worth.go) {
        applyTrim(messages, plan);
        trimmed = { times: (trimmed?.times ?? 0) + 1, results: (trimmed?.results ?? 0) + plan.edits.length, tokens: (trimmed?.tokens ?? 0) + plan.removed, by: "client" };
        // 다음 호출의 어림: 덜어 낸 만큼은 사라지고, 고친 자리 뒤는 캐시에서 읽지 못해 다시 쓴다.
        const moved = Math.min(lastInput, plan.rewrite);
        lastInput = Math.max(0, lastInput - moved - plan.removed);
        pending += moved;
      }
    }
  }
}

type LooseBlock = { type: string; id?: string; tool_use_id?: string; caller?: { tool_id?: string } };
const assistantBlocks = (message: Anthropic.MessageParam) => message.role === "assistant" && Array.isArray(message.content) ? message.content as unknown as LooseBlock[] : [];

/** 결과 블록이 아직 오지 않은 서버 도구 호출(웹 검색·링크 읽기·그 안의 코드 실행)의 id. 결과는 뒤의 응답에 올 수도 있어 대화 전체에서 짝을 찾는다 */
export function openServerCalls(messages: readonly Anthropic.MessageParam[]): Set<string> {
  const blocks = messages.flatMap(assistantBlocks);
  const answered = new Set(blocks.map((block) => block.tool_use_id));
  return new Set(blocks.filter((block) => block.type === "server_tool_use" && block.id && !answered.has(block.id)).map((block) => block.id!));
}

/** 결과가 오지 않은 서버 도구 호출과, 그 안에서 불린 것을 대화에서 뺀다. 다른 블록은 받은 그대로 둔다 */
function dropOpenServerCalls(messages: Anthropic.MessageParam[]): void {
  const open = openServerCalls(messages);
  if (!open.size) return;
  for (const block of messages.flatMap(assistantBlocks)) if (block.type === "server_tool_use" && block.id && block.caller?.tool_id && open.has(block.caller.tool_id)) open.add(block.id);
  messages.forEach((message, at) => {
    const blocks = assistantBlocks(message);
    const kept = blocks.filter((block) => !(block.type === "server_tool_use" && open.has(block.id ?? "")) && !open.has(block.tool_use_id ?? ""));
    if (kept.length !== blocks.length) messages[at] = { ...message, content: kept as unknown as Anthropic.ContentBlockParam[] };
  });
}

/** 글 블록을 잇는다. 인용 때문에 잘게 나뉜 글은 그대로 붙이고, 사이에 도구 호출이 끼었으면 문단을 나눈다 */
function textOf(content: readonly Anthropic.ContentBlock[]): string {
  let text = "";
  let gap = false;
  for (const block of content) {
    if (block.type !== "text") { if (block.type !== "thinking" && block.type !== "redacted_thinking") gap = true; continue; }
    if (!block.text) continue;
    text += (text && gap ? "\n\n" : "") + block.text;
    gap = false;
  }
  return text;
}

export { withCacheMark } from "./cache-mark";
