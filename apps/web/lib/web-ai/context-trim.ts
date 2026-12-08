import type Anthropic from "@anthropic-ai/sdk";
import { TOOLS } from "../mcp-tools";
import type { ContextManagement } from "./model";
import type { CostPrice } from "./pricing";

// 긴 턴 안에서 오래된 도구 결과 덜어 내기. 조건은 "품질 저하가 없을 것"이다.
//
// 원문으로 확인한 것(Anthropic 문서 context editing · prompt caching · preserved thinking, 2026-12-08):
// - 앞선 메시지를 우리 쪽에서 고치면(도구 결과를 줄이거나 비우기 포함) 그 지점 뒤의 생각 블록이 무효가 된다.
//   생각 블록을 지키는 모델(Claude Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.1·5.2 등)에서는 요청이 400으로 거절되거나
//   모델이 맞지 않는 생각을 읽게 된다. 서버 쪽 덜어 내기(context editing)는 "보낸 그대로"를 견주므로 여기에 걸리지 않는다.
// - 어느 쪽이든 덜어 낸 지점 뒤의 캐시는 다시 쓰인다. Anthropic의 비용 안내는 context editing을
//   "비용을 아끼는 수단이 아니라 맥락 창을 비우는 수단"이라 하고, 문서에 잰 예에서는 아낀 것보다 더 들었다고 적는다.
//
// 그래서:
// - dedupe(기본): 우리 쪽에서, 더 새 결과가 있는 중복 결과만 덜어 낸다. 단, 고칠 자리 뒤에 생각 블록이 하나라도 있으면
//   손대지 않는다(생각 블록은 어떤 경우에도 지우지 않는다). 생각이 늘 켜져 있는 모델에서는 사실상 일하지 않는다.
// - readonly: dedupe에 더해, 달그락 서버에서 언제든 다시 읽을 수 있는 읽기 전용 도구의 옛 결과도 덜어 낸다(같은 생각 블록 조건).
//   모델이 그 내용을 다시 보려면 도구를 한 번 더 불러야 하므로 기본은 아니다.
// - server: Anthropic 서버 쪽 context editing(clear_tool_uses_20250919, 베타)에 맡긴다. 생각 블록과 부딪히지 않지만,
//   서버는 가장 오래된 도구 결과부터 비우고 오류 결과를 따로 지키는지는 문서에서 확인하지 못했다. 그래서 기본이 아니다.
// - off: 아무것도 하지 않는다.
//
// 어느 방식이든 건드리지 않는 것: 사람의 말, 모델이 낸 블록(글·생각·도구 호출·웹 검색과 링크 읽기의 호출과 결과),
// 오류 결과([거절됨]), 가장 최근 N개 결과, 사람이 붙인 사진. 우리 쪽 방식은 달그락 도구의 결과 블록(tool_result)만 바꾼다.

export type TrimMode = "off" | "dedupe" | "readonly" | "server";
export type TrimSettings = { mode: TrimMode; /** 다음 요청의 입력이 이만큼(토큰 어림)을 넘을 때만 살펴본다 */ triggerTokens: number; /** 가장 최근 결과 몇 개는 건드리지 않는다 */ keepRecent: number; /** server 방식에서 한 번에 적어도 이만큼은 비워야 비운다 */ clearAtLeast: number };

const count = (name: string, fallback: number, min = 0) => {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= min ? Math.floor(value) : fallback;
};

/** WEB_AI_CONTEXT_TRIM(off|dedupe|readonly|server, 기본 dedupe) · WEB_AI_CONTEXT_TRIM_TRIGGER_TOKENS(기본 120000) · WEB_AI_CONTEXT_TRIM_KEEP_RECENT(기본 6) · WEB_AI_CONTEXT_TRIM_CLEAR_AT_LEAST(기본 30000) */
export function trimSettings(): TrimSettings {
  const raw = (process.env.WEB_AI_CONTEXT_TRIM ?? "").trim().toLowerCase();
  const mode: TrimMode = raw === "off" || raw === "0" || raw === "false" || raw === "no" ? "off" : raw === "readonly" ? "readonly" : raw === "server" ? "server" : "dedupe";
  return { mode, triggerTokens: count("WEB_AI_CONTEXT_TRIM_TRIGGER_TOKENS", 120_000, 1), keepRecent: count("WEB_AI_CONTEXT_TRIM_KEEP_RECENT", 6, 1), clearAtLeast: count("WEB_AI_CONTEXT_TRIM_CLEAR_AT_LEAST", 30_000, 0) };
}

/** 토큰 어림: 한글 1자 ≈ 1토큰, 그 밖의 글자 3.5자 ≈ 1토큰(scripts/estimate-instruction.mts와 같은 어림). 실제 토크나이저가 아니다 */
export function estimateTokens(value: unknown): number {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
  let hangul = 0;
  for (const ch of text) if (ch >= "ㄱ" && ch <= "힝") hangul += 1;
  return Math.ceil(hangul + (text.length - hangul) / 3.5);
}

const READ_ONLY = new Set(TOOLS.filter((tool) => tool.annotations?.readOnlyHint).map((tool) => tool.name));
/** 달그락 서버에서 언제든 다시 읽을 수 있는 읽기 전용 도구인지 */
export const isReadOnlyTool = (name: string) => READ_ONLY.has(name);

const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value as object).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
  return JSON.stringify(value ?? null);
};

/** 고리가 도구를 실행할 때 남기는 기록. 무엇을 덜어 내도 되는지는 이 기록으로만 정한다(결과 글을 읽고 짐작하지 않는다) */
export type ResultMeta = { name: string; /** 같은 대상인지 견주는 열쇠(도구 이름 + 입력) */ key: string; isError: boolean; /** code_compile이 성공했는지 */ compileOk?: boolean; /** 컴파일 대상(프로젝트 + 장치) */ compileTarget?: string };
export function metaOf(name: string, input: unknown, result: { isError?: boolean; structuredContent?: unknown }): ResultMeta {
  const args = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const data = (result.structuredContent && typeof result.structuredContent === "object" ? result.structuredContent : {}) as Record<string, unknown>;
  return {
    name, key: `${name}:${canonical(input)}`, isError: !!result.isError,
    ...(name === "code_compile" ? { compileOk: !result.isError && data.compiled === true && data.ok === true, compileTarget: canonical([args.projectId ?? null, args.unitId ?? null]) } : {})
  };
}

export const TRIMMED_MARK = "[덜어 냄]";
/** 덜어 낸 자리에 남기는 말 */
export function trimmedText(name: string, why: "newer" | "compiled" | "readonly"): string {
  const reason = why === "compiled" ? "이 뒤에 성공한 컴파일 결과가 있어요." : why === "newer" ? "같은 호출의 더 새 결과가 이 뒤에 있어요." : "달그락에 그대로 있어 다시 읽을 수 있어요.";
  return `${TRIMMED_MARK} 이 결과는 길어서 덜어 냈어요. ${reason} 필요하면 ${name}를 다시 부르세요.`;
}

export type TrimEdit = { message: number; block: number; toolUseId: string; name: string; why: "newer" | "compiled" | "readonly"; /** 줄어드는 토큰(어림) */ saved: number };
export type TrimPlan = {
  edits: TrimEdit[];
  /** 덜어 내는 토큰 합(어림) */
  removed: number;
  /** 가장 앞의 고칠 자리부터 끝까지, 덜어 낸 뒤에 남아 캐시에 다시 써야 하는 토큰(어림) */
  rewrite: number;
  /** 뒤에 생각 블록이 있어 손대지 않은 후보 수 */
  heldByThinking: number;
};

type Block = { type?: string; tool_use_id?: string; content?: unknown; is_error?: boolean };
const blocksOf = (message: Anthropic.MessageParam): Block[] => Array.isArray(message.content) ? message.content as Block[] : [];
const isThinking = (block: Block) => block.type === "thinking" || block.type === "redacted_thinking";

/**
 * 무엇을 덜어 낼 수 있는지 고른다(메시지는 바꾸지 않는다).
 * - 후보는 이 턴에 우리가 실행한 달그락 도구의 결과 블록뿐이다(meta에 기록이 있는 것).
 * - 오류 결과, 가장 최근 keepRecent개, 이미 덜어 낸 것, 글이 아닌 결과는 후보가 아니다.
 * - dedupe: 읽기 전용 도구를 같은 입력으로 다시 불러 오류 없이 받은 더 새 결과가 있으면 옛 결과. code_compile은 같은 장치의 더 새 성공이 있으면 옛 결과.
 * - readonly: 위에 더해 읽기 전용 도구의 옛 결과 전부.
 * - 마지막 생각 블록보다 앞에 있는 후보는 손대지 않는다(고치면 뒤의 생각 블록이 무효가 된다).
 */
export function planTrim(messages: Anthropic.MessageParam[], meta: ReadonlyMap<string, ResultMeta>, options: { mode: TrimMode; keepRecent: number }): TrimPlan {
  const none: TrimPlan = { edits: [], removed: 0, rewrite: 0, heldByThinking: 0 };
  if (options.mode !== "dedupe" && options.mode !== "readonly") return none;
  const found: Array<{ message: number; block: number; id: string; meta: ResultMeta; text: string; error: boolean }> = [];
  let lastThinking = -1;
  messages.forEach((message, m) => {
    if (message.role === "assistant") { if (blocksOf(message).some(isThinking)) lastThinking = m; return; }
    blocksOf(message).forEach((block, b) => {
      if (block.type !== "tool_result" || typeof block.tool_use_id !== "string") return;
      const info = meta.get(block.tool_use_id);
      if (!info || typeof block.content !== "string") return;
      found.push({ message: m, block: b, id: block.tool_use_id, meta: info, text: block.content, error: !!block.is_error || info.isError });
    });
  });
  const old = found.slice(0, Math.max(0, found.length - Math.max(1, options.keepRecent)));
  const picked: TrimEdit[] = [];
  let held = 0;
  old.forEach((item, index) => {
    if (item.error || item.text.startsWith(TRIMMED_MARK)) return;
    const later = found.slice(index + 1);
    let why: TrimEdit["why"] | null = null;
    if (item.meta.name === "code_compile") { if (later.some((next) => next.meta.name === "code_compile" && next.meta.compileOk && next.meta.compileTarget === item.meta.compileTarget)) why = "compiled"; }
    else if (isReadOnlyTool(item.meta.name)) {
      if (later.some((next) => next.meta.key === item.meta.key && !next.error && !next.text.startsWith(TRIMMED_MARK))) why = "newer";
      else if (options.mode === "readonly") why = "readonly";
    }
    if (!why) return;
    const saved = estimateTokens(item.text) - estimateTokens(trimmedText(item.meta.name, why));
    if (saved <= 0) return;
    if (item.message < lastThinking) { held += 1; return; }
    picked.push({ message: item.message, block: item.block, toolUseId: item.id, name: item.meta.name, why, saved });
  });
  if (!picked.length) return { ...none, heldByThinking: held };
  const removed = picked.reduce((sum, edit) => sum + edit.saved, 0);
  const first = Math.min(...picked.map((edit) => edit.message));
  // 다시 쓰는 양은 메시지 전체(도구 호출의 이름·입력·ID 포함)로 센다. 덜 세면 값어치 계산이 후해진다.
  const rewrite = Math.max(0, messages.slice(first).reduce((sum, message) => sum + estimateTokens(message), 0) - removed);
  return { edits: picked, removed, rewrite, heldByThinking: held };
}

/**
 * 덜어 내는 것이 값어치가 있는지. 덜어 내면 그 지점 뒤의 캐시가 한 번 다시 쓰인다.
 *   드는 값 = 다시 쓰는 토큰 × (5분 캐시 쓰기 값 − 캐시 읽기 값)
 *   아끼는 값 = 덜어 낸 토큰 × 캐시 읽기 값 × 이 턴에 남은 모델 호출 수(어림)
 * 다음 요청의 입력(어림)이 문턱을 넘고, 아끼는 값이 드는 값의 2배(TRIM_MARGIN)보다 클 때만 한다.
 * 2배로 잡는 이유: 토큰 수와 남은 호출 수가 둘 다 어림이라, 빠듯하게 이기는 경우는 실제로는 질 수 있다.
 */
export const TRIM_MARGIN = 2;
export function trimWorthIt(input: { plan: Pick<TrimPlan, "removed" | "rewrite">; price: Pick<CostPrice, "cacheRead" | "cacheWrite">; nextInputTokens: number; triggerTokens: number; remainingCalls: number }): { go: boolean; costUsd: number; saveUsd: number; reason: "ok" | "below_trigger" | "nothing" | "not_worth" } {
  const costUsd = input.plan.rewrite * Math.max(0, input.price.cacheWrite - input.price.cacheRead) / 1_000_000;
  const saveUsd = input.plan.removed * input.price.cacheRead * Math.max(0, input.remainingCalls) / 1_000_000;
  if (input.nextInputTokens < input.triggerTokens) return { go: false, costUsd, saveUsd, reason: "below_trigger" };
  if (input.plan.removed <= 0) return { go: false, costUsd, saveUsd, reason: "nothing" };
  if (!(saveUsd > costUsd * TRIM_MARGIN)) return { go: false, costUsd, saveUsd, reason: "not_worth" };
  return { go: true, costUsd, saveUsd, reason: "ok" };
}

/**
 * 이 턴에 남은 모델 호출 수의 어림: 지금까지 돈 호출 수의 절반만큼 더 돈다고 보되, 남은 도구 호출 수를 넘지 않는다.
 * 턴이 언제 끝날지는 알 수 없어 낮게 잡는다(높게 잡으면 덜어 내기가 후하게 통과한다).
 */
export const remainingCallsGuess = (rounds: number, toolCallsUsed: number, maxToolCalls: number) => Math.max(0, Math.min(Math.max(1, Math.ceil(rounds / 2)), maxToolCalls - toolCallsUsed));

/** 고른 자리의 결과 글을 안내 한 줄로 바꾼다. messages를 그 자리에서 고친다(한 번 고친 뒤에는 다시 바꾸지 않아 캐시가 이어진다) */
export function applyTrim(messages: Anthropic.MessageParam[], plan: Pick<TrimPlan, "edits">): void {
  for (const edit of plan.edits) {
    const message = messages[edit.message];
    if (!message || message.role !== "user" || !Array.isArray(message.content)) continue;
    const block = message.content[edit.block] as Block | undefined;
    if (!block || block.type !== "tool_result" || block.tool_use_id !== edit.toolUseId || block.is_error) continue;
    const content = [...message.content];
    content[edit.block] = { ...(block as Anthropic.ToolResultBlockParam), content: trimmedText(edit.name, edit.why) };
    messages[edit.message] = { ...message, content };
  }
}

/**
 * server 방식의 요청 설정(Anthropic context editing 문서의 모양 그대로).
 * 웹 검색·링크 읽기 결과는 다시 얻을 수 없으므로 exclude_tools로 지킨다.
 */
export function serverClearConfig(settings: TrimSettings): ContextManagement | undefined {
  if (settings.mode !== "server") return undefined;
  return { edits: [{
    type: "clear_tool_uses_20250919",
    trigger: { type: "input_tokens", value: settings.triggerTokens },
    keep: { type: "tool_uses", value: settings.keepRecent },
    ...(settings.clearAtLeast > 0 ? { clear_at_least: { type: "input_tokens", value: settings.clearAtLeast } } : {}),
    exclude_tools: ["web_search", "web_fetch"]
  }] };
}
