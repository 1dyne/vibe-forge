import type { ToolContext } from "../tool-kit";
import { approxTokens } from "./estimate";
import { systemBlocks, toolList } from "./prompt";

// 웹 안의 AI 앞부분(도구 목록 + 바뀌지 않는 지침)을 조각으로 나눠 크기를 잰다.
// scripts/measure-prefix.mts가 표로 내고, tests/web-ai-prefix-budget.test.ts가 앞부분이 다시 커지지 않는지 본다.

/** 줄이기 전(2026-12-25)의 크기. 어림(글자 수 ÷ 2) */
export const PREFIX_BASELINE = { total: 118_563, tools: 75_414, instructions: 43_149 };
/** 지금 정해 둔 크기. tests/web-ai-prefix-budget.test.ts가 이 값 + 10%를 넘으면 실패한다. 늘려야 하면 이유를 docs/WEB-AI.md에 적고 고친다 */
export const PREFIX_BUDGET = { total: 76_800, tools: 49_600, instructions: 27_200 };

export type PrefixPart = { kind: "tool" | "instruction"; name: string; value: unknown };

const MEASURE_CONTEXT = { user: { id: "measure", name: "measure" }, dashboardUrl: "https://dalgrak.app", turnProjectId: null } as unknown as ToolContext;
/** 재는 기준: 웹 검색·링크 읽기가 켜진 배포(운영 기본값) */
const WEB_ON = { search: true, fetch: true };

/** 앞부분의 조각들: 도구 정의 하나하나, 그리고 지침을 제목(#, ##)에서 나눈 덩어리 */
export async function prefixParts(context: ToolContext = MEASURE_CONTEXT): Promise<PrefixPart[]> {
  const tools = toolList("5m").map(({ cache_control: _mark, ...tool }): PrefixPart => ({ kind: "tool", name: tool.name, value: tool }));
  const [stable] = await systemBlocks(context, { projectId: null, projectName: null, channel: "main", mode: "work" }, WEB_ON, "5m");
  const sections: PrefixPart[] = [];
  let name = "기본 규칙 (prompt.ts)";
  let lines: string[] = [];
  const flush = () => { if (lines.join("\n").trim()) sections.push({ kind: "instruction", name, value: lines.join("\n") }); lines = []; };
  for (const line of stable.text.split("\n")) {
    const heading = /^#{1,2} (.+)$/.exec(line);
    if (heading) { flush(); name = heading[1].slice(0, 60); }
    lines.push(line);
  }
  flush();
  return [...tools, ...sections];
}

/** 어림(글자 수 ÷ 2)으로 잰 앞부분의 크기 */
export async function prefixEstimate(context?: ToolContext): Promise<{ total: number; tools: number; instructions: number; toolCount: number }> {
  const parts = await prefixParts(context);
  const sum = (kind: PrefixPart["kind"]) => parts.filter((part) => part.kind === kind).reduce((total, part) => total + approxTokens(part.value), 0);
  const tools = sum("tool"), instructions = sum("instruction");
  return { total: tools + instructions, tools, instructions, toolCount: parts.filter((part) => part.kind === "tool").length };
}
