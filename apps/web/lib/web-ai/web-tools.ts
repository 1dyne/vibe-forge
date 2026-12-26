import type { CostPrice } from "./pricing";

// 웹 안의 AI가 웹을 읽는 길: Anthropic 서버 도구 두 가지(웹 검색, 링크 읽기).
// 서버 도구는 Anthropic 쪽에서 돌고, 결과가 같은 응답 안에 블록으로 온다. 우리 서버는 실행하지 않는다.
//
// 타입 이름·요금 확인(2026-12-07, Anthropic 문서):
// - Claude 4.6 이후 모델: web_search_20260318 / web_fetch_20260318. 그보다 옛 모델은 기본형.
// - 웹 검색은 1,000번에 10달러 + 검색 결과가 입력 토큰. 실패한 검색은 값을 내지 않는다.
// - 링크 읽기는 건당 값이 없고, 읽어 온 글이 입력 토큰이다. max_content_tokens로 한 번에 읽는 양을 막는다.
// - 이 두 도구가 안에서 쓰는 코드 실행(결과 걸러 내기)은 따로 값을 내지 않는다.
// - 링크 읽기는 대화에 이미 나온 주소(사용자가 준 링크, 검색 결과)만 읽을 수 있다.

export type ServerToolDef = {
  type: string;
  name: "web_search" | "web_fetch";
  max_uses?: number;
  max_content_tokens?: number;
  citations?: { enabled: boolean };
};

export type WebTools = {
  /** 요청에 넣을 서버 도구 정의. 한 턴 안에서는 바꾸지 않는다(바꾸면 캐시와 앞선 생각 블록이 깨진다) */
  tools: ServerToolDef[];
  /** 한 턴에 쓸 수 있는 횟수 */
  maxSearches: number;
  maxFetches: number;
  /** 링크 하나에서 읽는 글의 상한(토큰) */
  fetchMaxTokens: number;
  /** 검색 한 번이 대화에 들이는 글의 어림(토큰). 상한이 따로 없어 어림값을 쓴다 */
  searchEstTokens: number;
};

export const NO_WEB: WebTools = { tools: [], maxSearches: 0, maxFetches: 0, fetchMaxTokens: 0, searchEstTokens: 0 };

const count = (name: string, fallback: number) => {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
};

const OFF = new Set(["off", "0", "false", "no"]);
/** WEB_AI_WEB_TOOLS=off 면 끈다. 기본은 켬 */
export const webToolsWanted = () => !OFF.has((process.env.WEB_AI_WEB_TOOLS ?? "").trim().toLowerCase());

/** 4.6보다 옛 모델은 기본형 서버 도구만 받는다 */
const OLD_MODEL = /(haiku-4-5|sonnet-4-5|sonnet-4(?!-6)|opus-4-[015](?!\d)|opus-4(?!-\d))/;

/**
 * 이 모델·값표로 켤 웹 도구.
 * - WEB_AI_WEB_TOOLS=off 면 둘 다 끈다.
 * - 웹 검색의 값을 모르면(price.webSearchPer1k가 null) 검색은 켜지 않는다: 얼마를 뺄지 모르는 채 돈을 쓰지 않는다.
 * - 횟수 상한이 0이면 그 도구는 켜지 않는다.
 */
export function webToolsFor(modelId: string, price: Pick<CostPrice, "webSearchPer1k">): WebTools {
  if (!webToolsWanted()) return NO_WEB;
  const maxSearches = price.webSearchPer1k === null || price.webSearchPer1k === undefined ? 0 : count("WEB_AI_MAX_WEB_SEARCHES", 5);
  const maxFetches = count("WEB_AI_MAX_WEB_FETCHES", 3);
  const fetchMaxTokens = Math.max(1000, count("WEB_AI_WEB_FETCH_MAX_TOKENS", 8000));
  return webToolsWith(modelId, { maxSearches, maxFetches, fetchMaxTokens, searchEstTokens: count("WEB_AI_WEB_SEARCH_EST_TOKENS", 2000) });
}

/** 설계 받기 한 턴에 쓸 수 있는 웹 검색 횟수(부품마다 살 곳을 찾는다) */
export const designSearches = () => count("WEB_AI_INSTRUCTION_MAX_WEB_SEARCHES", 10);

/** 횟수와 읽는 양을 직접 정해 만든 웹 도구 묶음. 조수의 사전 조사(research.ts)가 자기 몫으로 쓴다 */
export function webToolsWith(modelId: string, caps: { maxSearches: number; maxFetches: number; fetchMaxTokens: number; searchEstTokens: number }): WebTools {
  const old = OLD_MODEL.test(modelId);
  const { maxSearches, maxFetches, fetchMaxTokens } = caps;
  const tools: ServerToolDef[] = [];
  if (maxSearches > 0) tools.push({ type: old ? "web_search_20250305" : "web_search_20260318", name: "web_search", max_uses: maxSearches });
  if (maxFetches > 0) tools.push({ type: old ? "web_fetch_20250910" : "web_fetch_20260318", name: "web_fetch", max_uses: maxFetches, max_content_tokens: fetchMaxTokens, citations: { enabled: true } });
  if (!tools.length) return NO_WEB;
  return { tools, maxSearches, maxFetches, fetchMaxTokens, searchEstTokens: caps.searchEstTokens };
}

/**
 * 남은 웹 몫이 낼 수 있는 가장 큰 값(달러). 턴을 시작할 때는 이만큼을 턴 상한에 더해 잡아 두고,
 * 모델을 부르기 전 어림에는 "아직 안 쓴 몫"을 더한다. 쓴 만큼은 실제 비용으로 바뀐다.
 */
export function webReserveUsd(web: WebTools, price: CostPrice, used: { searches: number; fetches: number } = { searches: 0, fetches: 0 }): number {
  const searches = Math.max(0, web.maxSearches - used.searches);
  const fetches = Math.max(0, web.maxFetches - used.fetches);
  const usd = searches * ((price.webSearchPer1k ?? 0) / 1000 + web.searchEstTokens * price.input / 1_000_000) + fetches * web.fetchMaxTokens * price.input / 1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

const SHOP_QUERY = /\bsite:|devicemart|디바이스마트|eleparts|엘레파츠|icbanq|아이씨뱅큐|mechasolution|메카솔루션|smartstore|스마트스토어|coupang|쿠팡|11번가|네이버\s*쇼핑|vctec|가격|구매|구입|판매|파는\s*곳|살\s*곳|최저가|재고/i;
/** 사양 자료를 보는 자리(가게가 아니다). site:가 붙어도 살 곳 찾기로 세지 않는다 */
const DOC_SITE = /site:\s*\S*(raspberrypi|seeedstudio|espressif|arduino\.cc|ti\.com|datasheet|github|wikipedia|adafruit|sparkfun)/i;
/** 이 검색이 살 곳을 찾은 것인가, 사양·방법을 찾은 것인가 */
export const searchKind = (query: string): "shop" | "spec" => SHOP_QUERY.test(query) && !DOC_SITE.test(query) ? "shop" : "spec";
/** 답 한 덩어리에 든 검색을 갈래별로 센다 */
export function countSearches(content: readonly unknown[]): { shop: number; spec: number } {
  const out = { shop: 0, spec: 0 };
  for (const block of content as Array<{ type?: string; name?: string; input?: { query?: unknown } }>) {
    if (block.type === "server_tool_use" && block.name === "web_search") out[searchKind(String(block.input?.query ?? ""))] += 1;
  }
  return out;
}

const shortUrl = (raw: unknown) => {
  if (typeof raw !== "string" || !raw) return "";
  try {
    const url = new URL(raw);
    const text = `${url.hostname.replace(/^www\./, "")}${url.pathname === "/" ? "" : url.pathname}`;
    return text.length > 60 ? `${text.slice(0, 59)}…` : text;
  } catch { return raw.slice(0, 60); }
};

/** 서버 도구가 도는 동안 화면에 보일 진행 표시 */
export function webStatus(name: string, input: unknown): string {
  const args = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  if (name === "web_fetch") { const where = shortUrl(args.url); return where ? `링크를 읽는 중이에요(${where})` : "링크를 읽는 중이에요"; }
  if (name === "web_search") return "웹에서 찾는 중이에요";
  // 코드 실행 등: 웹 도구가 찾은 것을 걸러 내는 단계
  return "웹에서 찾은 자료를 살펴보는 중이에요";
}

export type Source = { url: string; title?: string };
const isHttp = (url: unknown): url is string => typeof url === "string" && /^https?:\/\//i.test(url);

/**
 * 답에 붙일 출처: 답 글이 실제로 인용한 주소와, 읽기에 성공한 링크.
 * 검색 결과에 나왔을 뿐 답에 쓰이지 않은 주소는 넣지 않는다.
 */
export function sourcesOf(content: readonly unknown[]): Source[] {
  const found: Source[] = [];
  for (const raw of content) {
    const block = raw as { type?: string; citations?: unknown; content?: unknown };
    if (block.type === "text" && Array.isArray(block.citations)) {
      for (const cite of block.citations as Array<{ url?: unknown; title?: unknown }>) if (isHttp(cite?.url)) found.push({ url: cite.url, ...(typeof cite.title === "string" && cite.title ? { title: cite.title } : {}) });
    }
    if (block.type === "web_fetch_tool_result") {
      const result = block.content as { type?: string; url?: unknown; content?: { title?: unknown } } | undefined;
      if (result?.type === "web_fetch_result" && isHttp(result.url)) found.push({ url: result.url, ...(typeof result.content?.title === "string" && result.content.title ? { title: result.content.title } : {}) });
    }
  }
  return found;
}

export function mergeSources(a: Source[], b: Source[]): Source[] {
  const seen = new Map<string, Source>();
  for (const source of [...a, ...b]) { const before = seen.get(source.url); if (!before) seen.set(source.url, source); else if (!before.title && source.title) before.title = source.title; }
  return [...seen.values()].slice(0, 12);
}

export const SOURCES_HEADING = "출처";
/** 답 끝에 붙는 출처 목록. 주소를 글로 남겨 두면 다음 턴에 다시 읽을 수 있다 */
export function sourcesText(sources: Source[]): string {
  if (!sources.length) return "";
  const clean = (title: string) => title.replace(/\s+/g, " ").trim().slice(0, 80);
  return [SOURCES_HEADING, ...sources.map((source) => `- ${source.title ? `${clean(source.title)}: ` : ""}${source.url}`)].join("\n");
}

/** 대화 기록에 넣을 때 길어서 자르더라도 끝의 출처 목록은 남긴다 */
export const CLIPPED_NOTE = "\n…(길어서 여기까지만 보냈어요)";
/**
 * 대화 기록에 넣을 때 길어서 자르더라도 끝의 출처 목록은 남긴다.
 * 자른 글에는 줄였다고 적고, 출처 목록은 줄 단위로만 줄인다(주소가 반쪽 난 줄을 남기지 않는다). 결과는 max를 넘지 않는다.
 */
export function clipKeepingSources(text: string, max: number): string {
  if (text.length <= max) return text;
  const at = text.lastIndexOf(`\n\n${SOURCES_HEADING}\n- `);
  if (at < 0) return `${text.slice(0, Math.max(0, max - CLIPPED_NOTE.length))}${CLIPPED_NOTE}`;
  const room = Math.floor(max / 2);
  const lines: string[] = [];
  let size = -1;
  for (const line of text.slice(at).split("\n")) {
    if (size + 1 + line.length > room) break;
    lines.push(line);
    size += 1 + line.length;
  }
  const tail = lines.join("\n");
  // 출처 줄이 하나도 못 들어가면(주소 하나가 아주 길 때) 목록 없이 본문만 줄인다
  if (!tail.includes("\n- ")) return `${text.slice(0, Math.max(0, max - CLIPPED_NOTE.length))}${CLIPPED_NOTE}`;
  const head = text.slice(0, Math.min(at, Math.max(0, max - tail.length - CLIPPED_NOTE.length)));
  return head.length < at ? `${head}${CLIPPED_NOTE}${tail}` : `${head}${tail}`;
}
