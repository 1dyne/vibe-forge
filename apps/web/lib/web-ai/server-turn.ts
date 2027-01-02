import { workflowFor } from "../workflow";
import { nowBrief } from "../now-brief";
import { awaitingFirstAnswers, gateState } from "../analysis";
import { randomUUID } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import { parsePdf, type DocFile } from "../attach-rules";
import { after } from "next/server";
import { looseCreatedIn, movedTo, openServerJob, pushJobEvent, putTurnAnswer, spokenSoFar, type HelperImage, type HelperJob } from "../helper-relay";
import { leaveMoveNote, placeAnswer, saveTurn } from "../turn-save";
import { getProject, mutateProject } from "../local-project-store";
import type { AgentId, ChatChannel, ChatMessage, LocalProject } from "../project-types";
import type { PublicUser } from "../users";
import { withVault, type Vault } from "../vault";
import { toolLabel } from "../tool-labels";
import { keepSteps, type TurnStep } from "../turn-progress";
import { chargeTurn } from "./credit";
import { turnBudget } from "./plan";
import { settleOrphans } from "./recover";
import { parsePhoto, photoProblemText, type RejectedPhoto } from "../photo-rules";
import { effortForTurn, turnWeight } from "./effort";
import { STOP_TEXT, emptyTurn, firstCallUsd, runToolLoop, turnLimits, type TurnResult } from "./loop";
import { approxTokens } from "./estimate";
import { turnEstimate } from "./turn-estimate";
import { callTool } from "../mcp-tools";
import type { ToolContext } from "../tool-kit";
import { codingLimits } from "../code-space/coding-turn";
import { isCodingTurn } from "../code-space/service";
import { mockModelFor } from "./mock";
import { ANALYSIS_STEPS, designEndText, designRunOf, designSpent, designStepText, instructionLiveStatus, instructionState, personText, resumeNote, resumesDesign, stepTextIn } from "./instruction";
import { anthropicModel, warmPrefix, type WebAiModel } from "./model";
import { touchKeepWarm } from "./keep-warm";
import { cacheWrite1hPrice, krwText, priceFor, sharedReadsMode, type Price } from "./pricing";
import { linuxDeviceNote } from "../linux-device";
import { cacheTtl, sharedPrefixEstimate, systemBlocks, toolList, type Room, type TurnMode, type TurnSituation } from "./prompt";
import { mockResearchModel, researchCaps, researchEffort, researchModelId, researchReserveUsd, researchWanted, type ResearchSetup } from "./research";
import { SpendDenied, loadTurnStats, noteSpent, recordAlert, reserve, settle, type TurnKind } from "./spend-guard";
import { NO_WEB, clipKeepingSources, designSearches, sourcesText, webReserveUsd, webToolsFor, webToolsWanted, type WebTools } from "./web-tools";
import { trueSearchWords } from "./search-facts";
import { takeDocChanges } from "../design-doc";
import { knownNote } from "../known";

// 연결 앱 대신 서버가 답하는 한 턴. 화면은 연결 앱 경로와 똑같이 /api/helper/jobs/<id>로 답을 흘려 받는다.
// 1. 턴을 시작하기 전에: 모델·값표가 있는지, 잔액이 있는지, 운영자 전체 상한과 계정당 속도를 넘지 않는지 본다.
// 2. 뒤에서(응답을 돌려준 뒤) 도구 고리를 돌리고, 끝나면 답을 프로젝트 기록에 남기고 실제 비용을 잔액에서 뺀다.
//
// 웹 검색·링크 읽기(서버 도구)의 블록은 그 턴 안에서만 대화에 남는다. 다음 턴의 대화 기록(historyOf)은
// 프로젝트에 저장된 글로만 다시 만들므로 서버 도구 블록은 넘어가지 않고, 답 글과 그 끝의 출처 목록(주소)만 남는다.
// 주소가 글로 남아 있으므로 다음 턴에 그 링크를 다시 읽을 수 있다(링크 읽기는 대화에 나온 주소만 읽는다).

export type Denial = { status: number; code: string; error: string; balanceUsd?: number; /** 잠깐 자리가 없을 때: 몇 초 뒤에 다시 보내면 되는지와 앞에 도는 턴 수 */ retryAfterSec?: number; ahead?: number; /** 설계 받기가 줄을 섰다: 서버가 자리가 나면 스스로 시작한다(lib/web-ai/design-queue.ts) */ queued?: boolean };
export const MIN_BALANCE_USD = () => { const value = Number(process.env.WEB_AI_MIN_BALANCE_USD ?? 0.01); return Number.isFinite(value) && value >= 0 ? value : 0.01; };

/** 잔액이 모자랄 때 사람에게 하는 말. 충전은 곧 열린다 + 지금 바로 이어 가는 두 길 */
export const CREDIT_EXHAUSTED = "웹 안의 AI에 쓸 잔액을 다 썼어요. 충전은 곧 열려요.\n\n지금 바로 이어 가려면 내 AI를 연결해 쓰시면 돼요. 내 AI로 쓰면 잔액이 줄지 않아요.\n- 커넥터: Claude나 ChatGPT 채팅에 달그락을 연결해요.\n- 연결 앱: 내 컴퓨터에서 달그락 연결 앱을 켜면 이 화면에서 그대로 대화해요.";

/**
 * 금액 때문에 모델을 한 번도 부르지 못했을 때 사람에게 하는 말: 왜 못 했는지 한 줄과 할 수 있는 것.
 * 잔액이 모자란 경우와, 잔액은 있는데 한 번의 답 상한(운영 설정)이 첫 호출보다 작은 경우를 가른다.
 */
export function cannotStartText(needUsd: number, spendableUsd: number, turnCapUsd: number): string {
  if (spendableUsd < turnCapUsd) return `남은 잔액(${krwText(spendableUsd)})이 이번 답을 시작하는 데 필요한 금액(${krwText(needUsd)})보다 적어서 시작하지 못했어요. 이번 답에는 비용이 들지 않았어요.\n\n- 충전은 곧 열려요.\n- 내 AI를 연결하면 잔액과 상관없이 이어 가요(커넥터, 또는 내 컴퓨터의 달그락 연결 앱).`;
  return `이 대화가 길어져서 한 번의 답에 쓸 수 있는 비용(${krwText(turnCapUsd)})으로는 시작하지 못했어요. 이번 답에는 비용이 들지 않았고, 잔액은 그대로예요.\n\n- 다른 방에서 이어서 말해 주세요. 지금까지 정한 설계는 달그락에 남아 있어요.\n- 같은 일이 되풀이되면 달그락 쪽 설정 문제예요. 운영자에게 알림을 남겼어요.`;
}

/** 잔액이 설계 받기의 최소 비용에 못 미칠 때 사람에게 하는 한 줄 */
export const designShortText = (spendableUsd: number, minUsd: number) => `남은 잔액(${krwText(spendableUsd)})이 설계 받기에 드는 최소 비용(${krwText(minUsd)})보다 적어서 시작하지 않았어요. 비용은 들지 않았어요.`;

export { turnEstimate } from "./turn-estimate";

/** 설계 받기 턴에서 저장 도구의 결과를 줄여 보낼지(기본 켬). WEB_AI_INSTRUCTION_COMPACT=0이면 끈다 */
const compactOn = () => !/^(0|off|false|no)$/i.test((process.env.WEB_AI_INSTRUCTION_COMPACT ?? "").trim());

/**
 * 답이 흘러오는 동안 사람에게 보이는 글에서 한글 없는 문단(모델의 영어 작업 메모)을 걸러 낸다.
 * 문단이 한글을 만나기 전까지는 붙잡아 두고, 한글이 나오면 그 문단을 흘려보낸다. 끝난 답은 personText가 한 번 더 거른다.
 */
export function deltaGate(emit: (text: string) => void): (delta: string) => void {
  let held = "";
  let open = false;
  return (delta) => {
    for (const piece of delta.split(/(\n{2,})/)) {
      if (!piece) continue;
      if (/^\n{2,}$/.test(piece)) { if (open) emit(piece); held = ""; open = false; continue; }
      if (open) { emit(piece); continue; }
      held += piece;
      if (/[가-힣]/.test(held) || /^\s*```/.test(held) || (!/[A-Za-z]{2,}/.test(held) && /\S/.test(held) && held.length > 12)) { emit(held); held = ""; open = true; }
    }
  };
}

/** 답 없이 끝난 턴에 붙이는 한 줄: 돈을 받지 않았다 */
export const NO_ANSWER_FREE = "이번 답은 비용을 받지 않았어요.";
/** 상한에 닿아 도구를 멈추고 답한 턴의 끝에 붙이는 한 줄 */
export const WRAPPED_NOTE = "여기까지 하고 답했어요. 남은 일은 “이어서 해 주세요”라고 보내면 이어 가요.";

/**
 * 이 턴이 사람에게 쓸 답을 냈는가. 답이 없으면 사람에게 돈을 받지 않는다.
 * - 보통 턴: 마지막 호출이 쓴 답 글이 있어야 한다(상한에 닿았으면 도구 없이 쓰게 한 마지막 답). 모델 호출이 실패한 턴은 답이 없는 턴이다.
 * - 설계 받기 턴: 끝말은 서버가 쓴다. 저장된 것이 하나라도 있거나 답 글이 있으면 답이 있는 턴이다.
 */
export function turnAnswered(done: Pick<TurnResult, "finalText" | "toolCalls" | "error" | "stopped">, instruction = false): boolean {
  if (done.stopped === "refusal") return false;
  if (instruction) return !done.error && (done.toolCalls.some((call) => call.ok) || !!done.finalText.trim());
  return !done.error && !!personText(done.finalText).trim();
}

/** 스스로 정한 한도에 닿았을 때 사람에게 하는 말: 무엇에 닿았는지와 다음에 할 수 있는 것 */
export const USER_LIMIT_TEXT: Record<"month" | "project", string> = {
  month: "이번 달 한도를 다 썼어요.\n\n- 다음 달 1일에 다시 열려요.\n- 내 계정 → 요금에서 한도를 올릴 수 있어요.\n- 내 AI를 연결하면 한도와 상관없이 이어 가요.",
  project: "이 프로젝트 한도를 다 썼어요.\n\n- 내 계정 → 요금에서 한도를 올릴 수 있어요.\n- 내 AI를 연결하면 한도와 상관없이 이어 가요."
};

// 테스트가 모델 자리를 가짜로 세울 수 있게 한다.
type ModelFactory = (situation: TurnSituation) => WebAiModel;
const factoryKey = Symbol.for("dalgeurak.webAiModelFactory");
export function setWebAiModelFactory(factory: ModelFactory | null) { (globalThis as Record<symbol, unknown>)[factoryKey] = factory; }
const injected = () => (globalThis as Record<symbol, unknown>)[factoryKey] as ModelFactory | null | undefined;

// 조수(사전 조사)의 모델 자리도 가짜로 세울 수 있다. 세우지 않으면 연습 모드의 가짜 조수(mockResearchModel)가 선다.
const researchKey = Symbol.for("dalgeurak.webAiResearchModelFactory");
export function setWebAiResearchModelFactory(factory: (() => WebAiModel) | null) { (globalThis as Record<symbol, unknown>)[researchKey] = factory; }
const injectedResearch = () => (globalThis as Record<symbol, unknown>)[researchKey] as (() => WebAiModel) | null | undefined;

const live = () => process.env.APP_MODE === "live";
/** 장부 줄의 모델 이름으로 값표를 찾는다. 이름이 없는 예전 줄은 지금 설정된 모델의 값표로 본다. 모르면 null */
export const linePrice = (model?: string): Price | null => priceFor(model || modelId() || "");
const modelId = () => (process.env.ANTHROPIC_MODEL_WEB_AI || process.env.ANTHROPIC_MODEL_SMALL || "").trim();
const ZERO_PRICE: Price = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, source: "mock", webSearchPer1k: 0 };
let searchPriceAlerted = false;
let researchPriceAlerted = false;

type Chosen = { model: WebAiModel; /** 값표를 찾을 때 쓴 모델 이름(장부 줄에 남긴다) */ priceModel: string; price: Price; web: WebTools; /** 조수의 모델·값표·상한. 조수를 쓸 수 없으면 없다 */ research?: ResearchSetup };

/**
 * 조수(사전 조사)의 자리. 따로 정하지 않으면 대장과 같은 모델이다.
 * 실제 호출에서는 조수 모델의 값과 웹 검색의 값을 둘 다 알아야 켠다: 얼마를 뺄지 모르는 채 돈을 쓰지 않는다.
 */
function researchSetup(chiefId: string, chiefPrice: Price, isLive: boolean): ResearchSetup | undefined {
  if (!researchWanted()) return undefined;
  const caps = researchCaps();
  if (caps.maxPerTurn < 1 || caps.maxSearches < 1) return undefined;
  const effort = researchEffort();
  const custom = injectedResearch();
  if (!isLive) return { model: custom ? custom() : mockResearchModel(), price: custom ? chiefPrice : ZERO_PRICE, caps, ...(effort ? { effort } : {}) };
  const id = researchModelId(chiefId);
  const price = id === chiefId ? chiefPrice : priceFor(id);
  if (!price || price.webSearchPer1k == null) {
    if (!researchPriceAlerted) { researchPriceAlerted = true; void recordAlert("price_unknown", !price ? `조수 모델 ${id}의 값을 몰라 사전 조사를 껐어요. 값표에 있는 모델을 ANTHROPIC_MODEL_WEB_AI_RESEARCH에 넣어 주세요.` : "웹 검색의 값을 몰라 사전 조사를 껐어요. WEB_AI_PRICE_WEB_SEARCH_PER_1K를 넣어 주세요.").catch(() => {}); }
    return undefined;
  }
  return { model: custom ? custom() : anthropicModel(id), price, caps, ...(effort ? { effort } : {}) };
}

/** 조의 턴(lib/web-ai/jo-turn.ts)도 같은 모델·값표를 쓴다 */
export function modelAndPrice(situation: TurnSituation, text: string): Chosen | Denial {
  const custom = injected();
  if (custom) {
    // 가짜 모델에도 값표를 붙여 차감을 시험할 수 있게 한다 (WEB_AI_PRICE_* 또는 모델 이름)
    const price = priceFor(modelId() || "test") ?? ZERO_PRICE;
    return { model: custom(situation), priceModel: modelId() || "test", price, web: webToolsFor(modelId() || "test", price), research: researchSetup(modelId() || "test", price, false) };
  }
  if (!live()) return { model: mockModelFor(situation, text), priceModel: "mock", price: ZERO_PRICE, web: NO_WEB, research: researchSetup("mock", ZERO_PRICE, false) };
  const id = modelId();
  const price = priceFor(id);
  if (!id || !process.env.ANTHROPIC_API_KEY || !price) {
    void recordAlert("price_unknown", !id ? "ANTHROPIC_MODEL_WEB_AI(또는 ANTHROPIC_MODEL_SMALL)이 비어 있어요." : !process.env.ANTHROPIC_API_KEY ? "ANTHROPIC_API_KEY가 없어요." : `모델 ${id}의 값을 몰라요. WEB_AI_PRICE_INPUT_PER_M·WEB_AI_PRICE_OUTPUT_PER_M을 넣어 주세요.`).catch(() => {});
    return { status: 503, code: "web_ai_unavailable", error: "지금은 웹 안의 AI를 쓸 수 없어요. 운영자에게 알렸어요. 그동안은 내 AI(커넥터·연결 앱)로 이어 갈 수 있어요." };
  }
  // 웹 검색의 값을 모르면 검색 도구는 켜지 않고(링크 읽기는 토큰 값만 들어 그대로 쓴다) 운영자에게 한 번 알린다.
  if (webToolsWanted() && price.webSearchPer1k == null && !searchPriceAlerted) {
    searchPriceAlerted = true;
    void recordAlert("price_unknown", "웹 검색의 값을 몰라 검색 도구를 껐어요. WEB_AI_PRICE_WEB_SEARCH_PER_1K에 1,000번당 달러 값을 숫자로 넣어 주세요.").catch(() => {});
  }
  return { model: anthropicModel(id), priceModel: id, price, web: webToolsFor(id, price), research: researchSetup(id, price, true) };
}

/**
 * 공용 앞부분을 캐시에 새로 쓸 때 운영자가 낼 수 있는 가장 큰 몫의 어림. 전체 상한의 예약에만 쓴다.
 * 토큰 어림(글자 수 ÷ 2)은 실제보다 작게 나올 수 있어(한글) 2배로 넉넉히 잡는다.
 */
/** 공용 앞부분을 호출마다 다시 읽는 값의 가장 큰 어림(운영자 몫일 때 전체 상한의 예약에 쓴다). 토큰 어림은 2배로 넉넉히 잡는다 */
export const sharedReadReserveUsd = (price: Price, prefixTokens: number, calls: number) => Math.round(prefixTokens * 2 * price.cacheRead * Math.max(1, calls)) / 1_000_000;
export const sharedWriteReserveUsd = (price: Price, prefixTokens: number) => Math.round(prefixTokens * 2 * Math.max(0, (cacheTtl() === "1h" ? cacheWrite1hPrice(price) : price.cacheWrite) - price.cacheRead)) / 1_000_000;

const ROOM_LABEL: Record<string, string> = { main: "대장 방", chief: "대장 방", hwlead: "하드웨어 방", hw: "전자회로 방", sw: "소프트웨어 방", me: "기구설계 방", id: "제품 디자인 방" };

/** 지난 대화에서 보내는 메시지 수와 메시지 하나의 글자 상한 */
export const HISTORY_MAX_MESSAGES = 24;
export const HISTORY_MAX_CHARS = 4000;

/**
 * 이 방의 지난 대화를 모델에게 보낼 모양으로. 최근 24개, 메시지당 4,000자.
 * - 자른 자리가 답(assistant)으로 시작하면 그 답의 질문(바로 앞 사용자 메시지)까지 넣는다. 질문 없는 답이 맨 앞에 남지 않게 한다.
 * - 길어서 줄인 메시지에는 줄였다고 적고, 끝의 출처 목록은 줄 단위로 남긴다(clipKeepingSources).
 * - 보내지 않은 메시지 수(dropped)를 돌려준다. 지침의 바뀌는 부분이 모델에게 알린다(prompt.ts droppedHistoryNote).
 * 지난 대화는 저장된 글뿐이라 도구 호출·결과 블록은 들어 있지 않다(호출과 결과의 짝이 갈라질 일이 없다).
 */
export function historyOf(project: Pick<LocalProject, "messages"> | null, channel: string, text: string): { messages: Anthropic.MessageParam[]; dropped: number } {
  const said = (project?.messages ?? []).filter((m) => (m.channel ?? "main") === channel);
  // 방금 기록한 내 말(과 끊긴 턴의 답)은 이번 턴의 것이므로 뺀다. 연결 앱의 /api/helper/poll과 같은 규칙.
  const asked = said.findLastIndex((m) => m.role === "user" && (m.text === text || m.text.startsWith(`${text}\n\n(사진`) || m.text.startsWith(`${text}\n\n(파일`)));
  const past = (asked >= 0 && asked >= said.length - 2 ? said.slice(0, asked) : said).filter((m) => m.text?.trim());
  let start = Math.max(0, past.length - HISTORY_MAX_MESSAGES);
  if (start > 0 && past[start].role === "assistant" && past[start - 1].role !== "assistant") start -= 1;
  const history: Anthropic.MessageParam[] = past.slice(start).map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: clipKeepingSources(m.text, HISTORY_MAX_CHARS) }));
  // 대화의 첫 말은 사람 쪽이어야 한다. 프로젝트가 대장의 인사로 시작했으면 앞에 한 줄을 둔다.
  if (history[0]?.role === "assistant") history.unshift({ role: "user", content: "(지금까지의 대화예요)" });
  return { messages: history, dropped: start };
}

/**
 * 사용자의 말과 사진을 모델이 받는 모양으로 바꾼다. 사진은 글 앞에 둔다.
 * 받지 못하는 사진은 말없이 빼지 않는다: dropped로 돌려주고(화면에 알린다), 모델에게도 그 사진은 보지 못했다고 적어 준다.
 */
export function userContent(text: string, images: HelperImage[], docs: DocFile[] = []): { content: Anthropic.MessageParam["content"]; dropped: RejectedPhoto[] } {
  const pictures: Anthropic.ImageBlockParam[] = [];
  const dropped: RejectedPhoto[] = [];
  for (const image of images) {
    const photo = parsePhoto(image.dataUrl);
    if (photo) pictures.push({ type: "image", source: { type: "base64", media_type: photo.mediaType, data: photo.data } });
    else dropped.push({ name: image.name || "사진", problem: "format" });
  }
  const said = dropped.length ? `${text}\n\n(달그락 서버 알림: 사용자가 붙인 사진 ${dropped.length}장은 받지 못하는 형식이라 전달되지 않았어요. 본 것처럼 말하지 않아요.)` : text;
  // 붙인 PDF는 문서로 넘긴다(사진처럼 글 앞에 둔다)
  const papers: Anthropic.DocumentBlockParam[] = [];
  for (const doc of docs) { const data = parsePdf(doc.dataUrl); if (data) papers.push({ type: "document", title: doc.name.slice(0, 120), source: { type: "base64", media_type: "application/pdf", data } }); }
  return { content: pictures.length || papers.length ? [...papers, ...pictures, { type: "text", text: said }] : said, dropped };
}

/** 끝난 턴이 실제로 한 일: 달그락 도구 호출(순서대로)과 웹 검색·링크 읽기 횟수 */
export function turnSteps(done: Pick<TurnResult, "toolCalls" | "web">): TurnStep[] {
  return [
    ...done.toolCalls.map((call) => ({ label: toolLabel(call.name), ok: call.ok })),
    ...(done.web.searches ? [{ label: `${toolLabel("web_search")} ${done.web.searches}번${done.web.shop ? ` · 살 곳 ${done.web.shop}번` : ""}`, ok: true }] : []),
    ...(done.web.failed ? [{ label: `${toolLabel("web_search")} ${done.web.failed}번 안 됨`, ok: false }] : []),
    ...(done.web.fetches ? [{ label: `${toolLabel("web_fetch")} ${done.web.fetches}번`, ok: true }] : [])
  ];
}

/** 서버가 뒤에서 일을 돌린다. Next의 after()가 있으면 그것으로(응답 뒤에도 끝까지 돈다), 없으면(테스트) 바로 */
function background(task: () => Promise<void>) {
  try { after(task); } catch { void task(); }
}

const running = new Map<string, Promise<void>>();
/** 테스트용: 그 일이 끝날 때까지 기다린다 */
export const serverTurnDone = (jobId: string) => running.get(jobId) ?? Promise.resolve();

export async function startServerTurn(input: {
  user: PublicUser; vault: Vault; project: LocalProject | null; channel: Room; text: string; images: HelperImage[];
  /** 붙인 글 파일의 내용(모델에게만 간다. 기록과 지난 대화 맞추기에는 text만 쓴다)과 붙인 PDF. lib/attach-rules.ts */
  attach?: string; docs?: DocFile[];
  /** 대화에 적힌 그 말의 id. 다른 기기에서 열어도 그 말 아래에 흘러나오는 답을 보인다 */
  askId?: string | null;
  /** 다시 보내기·다시 응답 받기일 때 기록에 있는 그 말 (lib/helper-relay.ts putTurnAnswer) */
  redoOf?: string | null;
  mode: TurnMode; instruction: boolean; analysisFirst?: boolean; dashboardUrl: string;
  /** 사람이 '조사하기'를 눌러 보낸 턴: 사용자 몫의 사전 조사를 보내도 된다 */
  researchConsent?: boolean;
}): Promise<{ job: HelperJob } | Denial> {
  const situation: TurnSituation = { projectId: input.project?.id ?? null, projectName: input.project?.name ?? null, channel: input.channel, mode: input.mode, instruction: input.instruction && !!input.project, analysisFirst: !!input.analysisFirst && !!input.project, needsAnalysis: !!input.project && gateState(input.project) === "need_analysis" };
  const chosen = modelAndPrice(situation, input.text);
  if ("status" in chosen) return chosen;
  // 잔액(시작 한도와 이번 달 제공분이 들어간 뒤의)과, 사람이 스스로 정한 한도까지 남은 금액
  const projectId = input.project?.id ?? null;
  // 서버가 다시 켜져 끝나지 못한 턴이 있으면 그 비용부터 뺀다(lib/web-ai/recover.ts)
  await settleOrphans().catch(() => {});
  const budget = await turnBudget(input.user.id, projectId);
  const credit = budget.credit;
  const denied = (b: typeof budget): Denial | null =>
    b.credit.balanceUsd < MIN_BALANCE_USD() ? { status: 402, code: "credit_exhausted", error: CREDIT_EXHAUSTED, balanceUsd: b.credit.balanceUsd }
      : b.room.leftUsd !== null && b.room.leftUsd < MIN_BALANCE_USD() ? { status: 402, code: "user_limit", error: USER_LIMIT_TEXT[b.room.hit ?? "month"], balanceUsd: b.credit.balanceUsd }
        : null;
  const blocked = denied(budget);
  if (blocked) return blocked;
  // 이 턴이 쓸 수 있는 가장 큰 금액: 잔액과 한도 가운데 작은 쪽
  const spendable = Math.min(credit.balanceUsd, budget.room.leftUsd ?? Infinity);
  // 설계 받기: 잔액이 최소 비용에 못 미치면 시작하지 않는다(조금 하다 끊기고 돈만 나가는 일을 막는다). 남은 것은 '이어서 설계'로 남긴다.
  const designMin = situation.instruction && chosen.price.source !== "mock" ? turnEstimate(resumesDesign(input.project) ? "resume" : "design").startUsd : 0;
  if (situation.instruction && input.project && spendable < designMin) {
    await mutateProject(input.project.id, (p) => { if (p.ownerId === input.user.id && p.designRun?.state !== "done") p.designRun = { ...designRunOf(instructionState(p), true), ...designSpent(p.designRun), unstarted: true }; }).catch(() => {});
    return { status: 402, code: "credit_short", error: designShortText(spendable, designMin), balanceUsd: credit.balanceUsd };
  }
  // 코딩 턴(코드 작업 공간을 쓰는 턴)은 상한 자리가 따로 있다. lib/code-space/coding-turn.ts
  const coding = !situation.instruction && !situation.analysisFirst && isCodingTurn(input.project, input.channel);
  if (coding) situation.coding = true;
  const limits = coding ? codingLimits(turnLimits(false)) : turnLimits(situation.instruction);
  // 설계 받기는 부품마다 살 곳을 찾아야 해서 검색을 더 준다. 도구 정의(max_uses)는 그대로 두어 공용 캐시를 함께 쓰고, 턴의 몫만 늘린다.
  // 웹 횟수를 넘겨도 설계를 끊지 않는다: 1,028원을 내고 다섯 가지 중 한 가지만 받은 사람이 있었다(바깥 테스터).
  if (situation.instruction) limits.webSoft = true;
  if (situation.instruction && chosen.web.maxSearches > 0) {
    const searches = Math.max(chosen.web.maxSearches, designSearches());
    chosen.web = { ...chosen.web, maxSearches: searches };
    limits.keepSearches = Math.ceil(searches * 0.7);
  }
  // 웹 몫: 이 턴에서 검색·링크 읽기가 낼 수 있는 가장 큰 값을 턴 상한에 더해 잡아 둔다.
  // 고리는 모델을 부르기 전마다 "아직 안 쓴 웹 몫"을 어림에 넣으므로, 웹을 안 쓰는 턴이 쓸 수 있는 금액은 전과 같다.
  const ownMaxUsd = limits.maxUsd + webReserveUsd(chosen.web, chosen.price);
  limits.maxUsd = Math.min(ownMaxUsd, spendable);
  // 조수 몫: 사전 조사는 설계를 시작하는 턴(코딩·평가 턴이 아닌 턴)에서만 보낸다. 조수가 쓸 수 있는 가장 큰 값을 턴의 전체 상한에 더해 잡아 둔다.
  // 대장이 쓸 수 있는 금액(maxUsd)은 전과 같고, 조수가 쓴 것까지 합친 금액이 전체 상한(maxTotalUsd)과 잔액을 넘지 않는다.
  const research = !coding && situation.mode !== "evaluate" ? chosen.research : undefined;
  limits.maxTotalUsd = Math.min(ownMaxUsd + (research ? researchReserveUsd(research.caps) : 0), spendable);
  // 운영자 전체 상한에는 사용자 몫의 최대에 더해, 공용 앞부분을 캐시에 새로 쓸 때 운영자가 낼 몫도 잡아 둔다(사용자의 잔액·턴 상한과는 견주지 않는다).
  const context: ToolContext = { user: input.user, dashboardUrl: input.dashboardUrl, turnProjectId: input.project?.id ?? null, ...(input.researchConsent ? { researchConsent: true } : {}) };
  const ability = { search: chosen.web.maxSearches > 0, fetch: chosen.web.maxFetches > 0 };
  const prefixEst = chosen.price.source === "mock" ? 0 : await sharedPrefixEstimate(context, ability);
  // 공용 앞부분을 다시 읽는 값도 운영자 몫이면(WEB_AI_SHARED_READS=operator, 기본) 이 턴이 부를 수 있는 호출 수만큼 그 값도 잡아 둔다.
  const sharedReserve = chosen.price.source === "mock" ? 0 : sharedWriteReserveUsd(chosen.price, prefixEst) + (sharedReadsMode() === "operator" ? sharedReadReserveUsd(chosen.price, prefixEst, limits.maxToolCalls + 8) : 0);
  let ticket: string;
  // 다른 턴과 자리를 견줄 때는 이 턴이 낼 수 있는 가장 큰 금액이 아니라 이 종류의 턴이 보통 쓰는 금액(잰 값의 위쪽에 여유 25%)으로 본다(spend-guard.ts).
  await loadTurnStats().catch(() => {});
  const likelyKind: TurnKind = situation.instruction ? (resumesDesign(input.project) ? "resume" : "design") : coding ? "code" : situation.needsAnalysis && input.project && awaitingFirstAnswers(input.project) ? "analysis" : "turn";
  const likely = turnEstimate(likelyKind);
  try { ticket = await reserve(input.user.id, chosen.price.source === "mock" ? 0 : limits.maxTotalUsd + sharedReserve, new Date(), { maxMs: limits.maxMs, what: `웹 안의 AI · ${ROOM_LABEL[input.channel] ?? "대화"}`, model: chosen.priceModel, projectId, expectUsd: likely.maxUsd * 1.25, expectSec: likely.sec, ...(sharedReserve ? { sharedMaxUsd: sharedReserve } : {}) }); }
  catch (error) {
    if (error instanceof SpendDenied) {
      const waiting = error.code === "spend_wait" || ((error.code === "busy" || error.code === "rate_limited") && input.project?.designRun?.state === "queued");
      // 설계 받기를 눌렀는데 자리가 없다: 줄을 선 것으로 프로젝트에 적는다(화면을 닫았다 열어도, 다른 기기에서도 보인다). 자리가 나면 서버가 스스로 시작한다(design-queue.ts).
      // 그 밖의 까닭으로 시작하지 못했으면 화면이 '설계 중'으로 남지 않게, 다시 누를 수 있는 상태로 적어 둔다.
      if (situation.instruction && input.project) await mutateProject(input.project.id, (p) => {
        if (p.ownerId !== input.user.id || p.designRun?.state === "done") return;
        if (!waiting) { p.designRun = { ...designRunOf(instructionState(p), true), ...designSpent(p.designRun), unstarted: true }; return; }
        const before = p.designRun?.state === "queued" ? p.designRun : null;
        const waitSec = error.code === "spend_wait" ? error.waitSec || likely.sec : before?.waitSec ?? likely.sec;
        p.designRun = { state: "queued", left: instructionState(p).pieces.filter((x) => !x.done).map((x) => x.label), at: new Date().toISOString(), ...designSpent(p.designRun), since: before?.since ?? new Date().toISOString(), ahead: error.code === "spend_wait" ? error.ahead : before?.ahead ?? 0, waitSec, text: input.text };
      }).catch(() => {});
      return { status: error.code === "spend_cap" || error.code === "spend_wait" ? 503 : 429, code: error.code, error: error.code === "spend_cap" ? `${error.message}\n\n그동안은 내 AI(커넥터·연결 앱)로 이어 갈 수 있어요. 잔액은 줄지 않아요.` : error.message, ...(error.code === "spend_wait" ? { retryAfterSec: Math.max(15, Math.min(120, error.waitSec || 45)), ahead: error.ahead } : {}), ...(waiting && situation.instruction && input.project ? { queued: true } : {}) };
    }
    throw error;
  }
  // 자리를 잡은 뒤 한 번 더 본다. 이 계정의 앞선 턴은 돈을 뺀 뒤에야 자리를 내놓으므로, 지금 읽는 값이 마지막 값이다.
  // 거의 동시에 온 두 요청이 같은 잔액·한도를 보고 둘 다 지나가는 일을 여기서 막는다.
  const fresh = await turnBudget(input.user.id, projectId);
  const late = denied(fresh);
  if (late) { await settle(ticket, 0).catch(() => {}); return late; }
  const freshSpendable = Math.min(fresh.credit.balanceUsd, fresh.room.leftUsd ?? Infinity);
  limits.maxUsd = Math.min(limits.maxUsd, freshSpendable);
  limits.maxTotalUsd = Math.min(limits.maxTotalUsd, freshSpendable);
  // 이 턴의 상한을 정한 것이 스스로 정한 한도인가(턴 상한이나 잔액보다 한도까지 남은 금액이 작다). 그러면 상한에서 멈췄을 때 한도 이야기를 한다.
  const limitBound = fresh.room.leftUsd !== null && fresh.room.leftUsd <= fresh.credit.balanceUsd && fresh.room.leftUsd < ownMaxUsd ? fresh.room.hit ?? "month" : null;

  // 모델에게 보낼 것을 먼저 다 만든다. 첫 호출에 드는 금액을 알아야, 잔액이 모자랄 때 턴을 열지 않고 바로 알릴 수 있다.
  const turnProject = input.project ? await getProject(input.project.id) : null;
  const designBefore = situation.instruction && turnProject ? instructionState(turnProject) : null;
  // 설계 받기: 지금 프로젝트 상태를 서버가 한 번 붙여 준다(모델이 get_project를 부르는 호출 한 번을 아낀다).
  let stateNote = "";
  // 아이디어 분석 전의 턴(첫 질문에 답한 뒤 분석을 만드는 턴)도 같다: 그때의 프로젝트는 작아서 붙이는 값이 호출 한 번보다 싸다.
  const attachState = !!turnProject && (situation.instruction || (!!situation.needsAnalysis && situation.mode === "work" && (input.channel === "main" || input.channel === "chief")));
  if (attachState && turnProject) {
    const state = await withVault(input.vault, () => callTool("get_project", { projectId: turnProject.id }, { ...context, path: "web" })).catch(() => null);
    if (state && !state.isError) situation.stateAttached = true;
    if (state && !state.isError) stateNote = `\n\n— 달그락 서버가 붙인 지금 프로젝트 상태 (get_project와 같은 내용이에요. 이 턴에서 get_project를 다시 부르지 않아요) —\n${state.content.map((part) => part.text).join("\n").slice(0, 40_000)}`;
  }
  // 만들기 단계의 물음("선 몇 cm로 잘라요?")에는 지금 상황 한 장을 붙인다: 프로젝트 전체를 먼저 읽는 호출 없이 바로 답하게 (lib/now-brief.ts)
  if (turnProject && !attachState && !situation.analysisFirst && situation.mode === "work" && (input.channel === "main" || input.channel === "chief") && workflowFor(turnProject).phase === "workshop") { try { situation.now = nowBrief(turnProject, [], { known: false }) ?? undefined; } catch { /* 지금까지처럼 get_project로 읽는다 */ } }
  const said = userContent(`${input.text}${input.attach ?? ""}${stateNote}`, input.images, input.docs ?? []);
  const history = historyOf(turnProject, input.channel, input.text);
  const turnEffort = effortForTurn(turnWeight({ instruction: situation.instruction, mode: situation.mode, phase: turnProject?.workflow?.phase }));
  const resume = designBefore ? resumeNote(designBefore) : "";
  const linux = linuxDeviceNote(turnProject ?? { idea: input.text });
  const system = await systemBlocks(context, { ...situation, ...(resume ? { resume } : {}), ...(linux ? { linux } : {}), ...(history.dropped ? { droppedHistory: history.dropped } : {}), ...(turnProject && knownNote(turnProject) ? { known: knownNote(turnProject) } : {}), ...(ability.search || ability.fetch ? { today: new Date().toISOString().slice(0, 10) } : {}) }, ability);
  const tools = toolList();
  // 첫 호출의 어림이 쓸 수 있는 금액을 넘으면(잔액이 모자라면) 시작하지 않는다. 모델을 부르지 않으니 비용도 없다.
  // 잔액은 넉넉한데 한 번의 답 상한이 첫 호출보다 작은 경우(운영 설정 문제)는 예전처럼 고리가 알아서 멈추고 운영자에게 알린다.
  let firstNeed = 0;
  if (chosen.price.source !== "mock" && !limitBound) {
    const need = firstNeed = firstCallUsd(chosen.price, { sharedTokens: approxTokens(tools) + approxTokens(system.filter((block) => block.cache_control)), inputTokens: approxTokens(system) + approxTokens(tools) + approxTokens([...history.messages, { role: "user", content: said.content }]), maxTokensPerCall: limits.maxTokensPerCall }) + (chosen.web.tools.length ? webReserveUsd(chosen.web, chosen.price) : 0);
    if (need > limits.maxUsd && freshSpendable < ownMaxUsd) {
      await settle(ticket, 0).catch(() => {});
      return { status: 402, code: "credit_short", error: cannotStartText(need, freshSpendable, ownMaxUsd), balanceUsd: fresh.credit.balanceUsd };
    }
  }
  if (situation.instruction && turnProject) await mutateProject(turnProject.id, (p) => { if (p.ownerId === input.user.id) p.designRun = { state: "running", left: instructionState(p).pieces.filter((x) => !x.done).map((x) => x.label), at: new Date().toISOString(), ...designSpent(p.designRun) }; }).catch(() => {});
  // 이 설계에 앞서 든 금액(설계 받기가 끊겨 '이어서 설계'로 온 경우). 끝나면 전체가 어림의 표본이 된다
  const before = designSpent(turnProject?.designRun);

  // 이 턴의 종류(어림과 기다림 글에 쓴다). 분석 전의 턴은 분석을 만들 수도, 질문만 할 수도 있다: 끝난 뒤 한 일을 보고 표본의 종류를 정한다.
  // 끊긴 설계를 잇는 턴은 따로 센다(어림도 따로 보인다)
  const resuming = !!situation.instruction && resumesDesign(turnProject);
  const guess: TurnKind = situation.instruction ? (resuming ? "resume" : "design") : coding ? "code" : situation.stateAttached && situation.needsAnalysis && turnProject && awaitingFirstAnswers(turnProject) ? "analysis" : "turn";
  const startedAt = Date.now();
  // 자리를 기다렸다면 그 시간(사람이 누른 때부터)
  const queuedSince = turnProject?.designRun?.state === "queued" ? Date.parse(turnProject.designRun.since ?? "") : NaN;
  const queuedSec = Number.isFinite(queuedSince) ? Math.max(0, Math.min(1800, (startedAt - queuedSince) / 1000)) : 0;
  const job = openServerJob({ userId: input.user.id, projectId: input.project?.id ?? null, channel: input.channel, text: input.text, askId: input.askId });
  // 도구 호출에 이 턴의 id를 싣는다: 여러 턴이 함께 돌 때 이 턴이 만든 프로젝트를 가려낸다(lib/helper-relay.ts movedTo)
  context.jobId = job.id;
  // 이 턴이 쓸 수 있는 프로젝트는 지금 열린 것 하나다(프로젝트 없이 시작한 턴은 lib/helper-relay.ts의 규칙을 따른다): 위의 context
  const run = withVault(input.vault, async () => {
    let result: TurnResult | null = null;
    let droppedPhotos: RejectedPhoto[] = [];
    try {
      droppedPhotos = said.dropped;
      // 설계 받기 턴: 걸음("부품 고르는 중 2/7")과 보통 걸리는 시간을 진행 글에 붙인다. 도구 사이의 글(작업 메모)은 흘려보내지 않는다.
      // 분석 턴과 코드 턴도 같다: 무엇을 하는 중인지와 보통 걸리는 시간(잰 값의 가운데)을 보인다.
      let reached = 0;
      const eta = turnEstimate(guess).wait;
      const staged = (tool?: string) => {
        if (!tool) return {};
        const at = situation.instruction ? designStepText(tool, reached) : guess === "analysis" ? stepTextIn(ANALYSIS_STEPS, tool, reached) : null;
        if (!at) return guess === "turn" ? {} : { eta };
        reached = at.at; return { stage: at.text, eta };
      };
      const stream = deltaGate((text) => pushJobEvent(job.id, input.user.id, { type: "delta", text }));
      if (situation.instruction) pushJobEvent(job.id, input.user.id, { type: "status", text: "설계 시작", stage: "설계 시작", eta });
      else if (guess !== "turn") pushJobEvent(job.id, input.user.id, { type: "status", text: guess === "analysis" ? "답 읽는 중" : "코드 준비 중", stage: guess === "analysis" ? `답 읽는 중 1/${ANALYSIS_STEPS.length}` : "코드 준비 중", eta });
      result = await runToolLoop({
        model: chosen.model, price: chosen.price, context, limits, web: chosen.web, sharedPrefix: true, ...(research ? { research } : {}),
        effort: turnEffort, system, tools, compactResults: !!situation.stateAttached && compactOn(),
        history: history.messages, user: said.content,
        onDelta: (text) => { if (!situation.instruction) stream(text); },
        onStatus: (text, step, tool) => pushJobEvent(job.id, input.user.id, { type: "status", text, ...(step ? { step } : {}), ...staged(tool) }),
        onStepEnd: (text, step) => pushJobEvent(job.id, input.user.id, { type: "status", text, step }),
        onThink: () => pushJobEvent(job.id, input.user.id, { type: "status", text: "생각하는 중", phase: "think" }),
        onSpend: (usd, sharedUsd) => { void noteSpent(ticket, usd, sharedUsd).catch(() => {}); }
      });
      // 실제 호출이 한 번이라도 나갔으면 공용 앞부분이 방금 읽혔다. 턴이 없는 동안 그 캐시를 싸게 데워 둔다(keep-warm.ts).
      if (live() && !injected() && result.rounds > 0 && !result.error) {
        touchKeepWarm({ key: `${chosen.priceModel}|${cacheTtl()}`, price: chosen.price, ttl: cacheTtl(), ping: () => warmPrefix(chosen.priceModel, { system, tools, serverTools: chosen.web.tools, ...(turnEffort ? { effort: turnEffort } : {}) }) });
      }
    } catch (error) {
      result = emptyTurn(error);
    }
    const done = result;
    // 사람에게 쓸 답이 나왔는가. 답이 없는 턴(상한에서 멈춰 마지막 답도 못 썼거나, 모델 호출이 실패했거나)은 사람에게 받지 않고 운영자가 낸다.
    // 설계 받기 턴은 마지막 말을 서버가 쓰므로(무엇이 됐고 무엇이 남았는지), 저장된 것이 하나라도 있으면 답이 있는 턴이다.
    const answered = turnAnswered(done, !!situation.instruction);
    // 사람 몫은 이 턴의 상한을 넘지 않는다(마지막 답을 쓰는 호출이 상한을 조금 넘겼으면 넘긴 만큼은 운영자 몫).
    const chargeUsd = !answered ? 0 : done.wrapped ? Math.min(done.usd, limits.maxTotalUsd ?? limits.maxUsd) : done.usd;
    const absorbedUsd = Math.max(0, Math.round((done.usd - chargeUsd) * 1_000_000) / 1_000_000);
    let balanceUsd = credit.balanceUsd;
    try {
      if (chargeUsd > 0) {
        const what = `웹 안의 AI · ${ROOM_LABEL[input.channel] ?? "대화"} · 도구 ${done.toolCalls.length}번${done.web.searches ? ` · 웹 검색 ${done.web.searches}번${done.web.shop ? `(살 곳 ${done.web.shop}번)` : ""}` : ""}${done.web.fetches ? ` · 링크 읽기 ${done.web.fetches}번` : ""}${done.research ? ` · 사전 조사 ${done.research.briefs}번(검색 ${done.research.searches}번)` : ""}${situation.instruction ? " · 조립 설명서" : ""}${coding ? " · 코딩" : ""}${done.trimmed ? ` · 옛 도구 결과 ${done.trimmed.results}개 덜어 냄` : ""}${done.stopped ? " · 상한에서 멈춤" : ""}`;
        const line = await chargeTurn(input.user.id, chargeUsd, what, done.use, { model: chosen.priceModel, projectId: job.projectId ?? looseCreatedIn(job), ...(done.research?.use && done.research.usd > 0 ? { research: { usd: done.research.usd, tokens: done.research.use } } : {}) });
        balanceUsd = line?.balanceUsd ?? balanceUsd;
      }
    } finally {
      // 끝까지 간 턴만 어림의 표본으로 남긴다(상한에서 멈췄거나 실패한 턴은 보통의 값이 아니다).
      const ok = (name: string) => done.toolCalls.some((call) => call.ok && call.name === name);
      // 설계: 끝까지 간 것(가이드가 저장됨)만 design 표본이고, 여러 번 눌러 끝냈으면 앞에 든 값까지 합친 전체다(whole. 이 턴만의 값은 settle이 resume 표본으로 남긴다).
      // 끝나지 않은 처음 턴은 표본이 아니라 아래에서 프로젝트에 쌓아 둔다. 이어서 한 턴은 끊겼어도 resume 표본이다(사람이 낸 값이다). 시간은 자리를 기다린 시간부터 센다.
      const designKind = guess === "design" || guess === "resume";
      const sec = (Date.now() - startedAt) / 1000 + (designKind ? queuedSec : 0);
      const spent = { usd: (before.spentUsd ?? 0) + chargeUsd, sec: (before.spentSec ?? 0) + sec, parts: (before.presses ?? 0) + 1 };
      const kind: TurnKind | null = done.error || (designKind ? chargeUsd <= 0 : done.stopped || !answered) ? null
        // 앞에 든 값을 모르는 옛 기록을 이은 것은 전체를 알 수 없어 resume으로만 남긴다
        : designKind ? (ok("set_assembly_guide") && (!resuming || before.presses) ? "design" : resuming ? "resume" : null)
        : guess === "analysis" ? (ok("set_project_scope") ? "analysis" : "turn") : guess === "code" ? (ok("code_write") || ok("code_edit") ? "code" : "turn") : "turn";
      await settle(ticket, chargeUsd, new Date(), done.sharedUsd, absorbedUsd, kind ? { kind, sec, ...(kind === "design" ? { whole: spent } : {}) } : undefined).catch(() => {});
      if (situation.instruction && job.projectId && chargeUsd > 0) await mutateProject(job.projectId, (p) => { if (p.ownerId === input.user.id && p.designRun) p.designRun = { ...p.designRun, spentUsd: Math.round(spent.usd * 1e6) / 1e6, spentSec: Math.round(spent.sec), presses: spent.parts }; }).catch(() => {});
    }
    if (absorbedUsd > 0 && !answered) void recordAlert("no_answer", `${ROOM_LABEL[input.channel] ?? "대화"} · 답 없이 끝난 턴 $${absorbedUsd.toFixed(3)}을 운영자가 냈어요 (${done.error ? "모델 호출 실패" : done.stopped ? `상한: ${done.stopped}` : "빈 답"} · 도구 ${done.toolCalls.length}번 · 사용자 ${input.user.id.slice(0, 8)})`).catch(() => {});
    if (done.error) {
      const message = done.error instanceof Error ? done.error.message : String(done.error);
      console.error("web ai turn failed", message.slice(0, 200));
      void recordAlert("model_error", message).catch(() => {});
    }
    // 설계 턴이 모델 호출 실패로 끝났으면 '설계 중'으로 남겨 두지 않는다(20분 동안 단추가 잠겼다). 저장된 것은 두고 '이어서 설계'를 바로 누를 수 있게 한다.
    if (done.error && situation.instruction && job.projectId) await mutateProject(job.projectId, (p) => { if (p.ownerId === input.user.id && p.designRun?.state === "running") p.designRun = { ...designRunOf(instructionState(p), true), ...designSpent(p.designRun) }; }).catch(() => {});
    // 모델을 한 번도 부르지 못했으면 "이어서 할까요?"라고 묻지 않는다(다시 보내도 똑같이 멈춘다). 왜 못 했는지와 할 수 있는 것을 말한다.
    // 모델을 불렀더라도 답 없이 금액 때문에 멈췄으면 같다: 값을 받지 않았고(위), "이어서 할까요?" 대신 왜 못 했는지를 말한다.
    const unstarted = done.stopped === "budget" && (done.rounds === 0 || !answered) && !limitBound ? cannotStartText(done.needUsd ?? firstNeed, freshSpendable, ownMaxUsd) : "";
    if (unstarted && freshSpendable >= ownMaxUsd) void recordAlert("model_error", `웹 안의 AI가 턴을 시작하지 못했어요: 첫 호출 어림 ${(done.needUsd ?? 0).toFixed(3)}달러가 한 턴 상한 ${ownMaxUsd.toFixed(3)}달러를 넘어요. WEB_AI_MAX_TURN_USD를 올리거나 대화 길이 설정을 확인해 주세요.`).catch(() => {});
    const note = unstarted ? unstarted : done.stopped === "budget" && limitBound ? `${USER_LIMIT_TEXT[limitBound]}${done.toolCalls.length || done.usd > 0 ? `\n\n여기까지 했어요 (도구 ${done.toolCalls.length}번 · ${krwText(done.usd)}).` : ""}`
      : done.stopped === "refusal" ? STOP_TEXT.refusal
      : done.stopped && answered ? (done.wrapped ? WRAPPED_NOTE : STOP_TEXT[done.stopped])
      : done.stopped ? `${STOP_TEXT[done.stopped]}\n\n${NO_ANSWER_FREE} 다시 보내 주세요.` : "";
    // 답 끝에 출처(인용했거나 직접 읽은 주소)를 붙인다. 프로젝트 기록에도 같이 남아 다음 턴이 그 주소를 다시 읽을 수 있다.
    const photoNote = droppedPhotos.length ? `사진을 받지 못해서 보지 못했어요.\n${photoProblemText(droppedPhotos)}` : "";
    // 하지 않은 검색을 막혔다거나 한도에 걸렸다고 한 말은 사실로 바꾼다 (search-facts.ts)
    const facts = { on: ability.search, done: done.web.searches + (done.research?.searches ?? 0), failed: done.web.failed ?? 0, spent: !!done.web.spent || done.stopped === "web" };
    // 사람에게 가는 글에서 한글 없는 문단(모델의 영어 작업 메모)은 뺀다.
    const body = trueSearchWords(personText(answered || done.stopped === "refusal" || situation.instruction ? done.text : ""), facts);
    let text = [body, body ? sourcesText(done.sources) : "", photoNote, note].filter(Boolean).join("\n\n");
    // 설계 받기 턴: 마지막 말은 서버가 쓴다. 무엇이 됐고 무엇이 남았는지 한 줄과 할 일 하나. 도구 사이의 메모는 넣지 않는다.
    // 무엇이 찼고 무엇이 막혔는지를 진행 표시로도 남긴다(모델이 빠뜨려도 서버가 계산한다).
    if (situation.instruction && job.projectId && !done.error && !(done.stopped === "refusal")) {
      const rejected = done.toolCalls.filter((c) => !c.ok && c.error).map((c) => ({ name: c.name, error: c.error! }));
      const limited = !!done.stopped || !!unstarted;
      let ended: { state: ReturnType<typeof instructionState>; run: ReturnType<typeof designRunOf> } | null = null;
      await mutateProject(job.projectId, (p) => {
        if (p.ownerId !== input.user.id) return;
        const state = instructionState(p, rejected);
        p.liveStatus = instructionLiveStatus(state);
        p.designRun = { ...designRunOf(state, limited), ...designSpent(p.designRun) };
        ended = { state, run: p.designRun };
      }).catch(() => {});
      const end = ended as { state: ReturnType<typeof instructionState>; run: ReturnType<typeof designRunOf> } | null;
      if (end) {
        const limitNote = end.run.state !== "done" && done.stopped === "budget" && limitBound ? USER_LIMIT_TEXT[limitBound] : end.run.state !== "done" && unstarted ? unstarted : "";
        text = [designEndText({ state: end.state, run: end.run, stopped: done.stopped, finalText: trueSearchWords(done.finalText, facts), ...(chargeUsd > 0 ? { costText: krwText(chargeUsd) } : {}) }), limitNote, photoNote].filter(Boolean).join("\n\n");
      }
    }
    // 단추로 시작한 코드 만들기는 화면을 닫았다 와도 든 값이 답에 남는다(설계 받기와 같다)
    if (text && !situation.instruction && !done.error && chargeUsd > 0 && (guess === "code" || /^(코드 만들기|수정안 승인)/.test(input.text))) text = `${text}\n\n이번 답 ${krwText(chargeUsd)}`;
    // 이 턴에 한 일(도구 이름표와 됐는지만). 답 아래 '한 일 n가지'로 접혀 보인다. 도구에 넣은 값은 남기지 않는다.
    const steps = keepSteps(turnSteps(done));
    // 프로젝트 없이 시작한 대화가 이 턴에 프로젝트를 만들었으면, 답을 그 프로젝트에 남긴다
    // 열린 프로젝트에서 다른 물건을 새 프로젝트로 만들었으면 답도 그리로 간다(화면이 따라 옮긴다). 앞 프로젝트에는 옮겼다는 한 줄만 둔다
    const moved = situation.instruction || done.error ? null : movedTo(job);
    const madeHere = looseCreatedIn(job) ?? moved;
    const target = moved ?? job.projectId ?? madeHere;
    if (text && target && !done.error) {
      await mutateProject(target, (p) => {
        if (p.ownerId !== input.user.id) return;
        const agent: AgentId = input.channel === "main" || input.channel === "chief" ? "chief" : input.channel as AgentId;
        const said: ChatMessage = { id: randomUUID(), role: "assistant", agent, channel: input.channel as ChatChannel, text, createdAt: new Date().toISOString(), ...(steps.length ? { steps } : {}), ...takeDocChanges(p) };
        if (!placeAnswer(p.messages, said, { askId: input.askId, replace: input.redoOf != null })) putTurnAnswer(p.messages, said, !!madeHere, input.redoOf);
      }).catch((error) => console.error("web ai reply not saved", error instanceof Error ? error.message : "unknown"));
      if (moved) await leaveMoveNote(job, moved).catch(() => {});
    }
    pushJobEvent(job.id, input.user.id, { type: "usage", usd: chargeUsd, balanceUsd, stopped: done.stopped });
    // 말하다가 멈췄으면 그때까지 한 말은 남긴다. 새로 연 화면에서는 기록에 없는 글을 볼 수 없다
    if (done.error && !text && spokenSoFar(job)) await saveTurn(job, { text: spokenSoFar(job), cut: "답을 만들다가 멈췄어요." }).catch(() => {});
    if (done.error && !answered) pushJobEvent(job.id, input.user.id, { type: "error", code: "web_ai_failed", message: `답을 만들다가 멈췄어요. ${NO_ANSWER_FREE} 잠시 후 다시 보내 주세요.` });
    else pushJobEvent(job.id, input.user.id, { type: "done", text });
  });
  const tracked = run.finally(() => running.delete(job.id));
  running.set(job.id, tracked);
  background(() => tracked);
  return { job };
}
