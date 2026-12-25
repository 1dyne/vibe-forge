// 웹 안의 AI 앞부분(도구 목록 + 바뀌지 않는 지침)의 토큰을 도구마다, 지침 덩어리마다 재어 표로 낸다.
//
// - ANTHROPIC_API_KEY와 모델 이름(ANTHROPIC_MODEL_WEB_AI 또는 ANTHROPIC_MODEL_SMALL)이 있으면 API의 토큰 세기(count_tokens)로 센다(값 없음).
// - 없으면 호출 전 어림(lib/web-ai/estimate.ts approxTokens: 글자 수 ÷ 2)으로 센다. 한글이 많아 실제보다 작게 나온다
//   (실제 호출로 잰 앞부분 약 18만 토큰이 이 어림으로는 11.6만이었다: 실제 ≈ 어림 × 1.55).
// 실행: NODE_ENV=test npx tsx scripts/measure-prefix.mts          (위에서 20개씩)
//       NODE_ENV=test TOP=0 npx tsx scripts/measure-prefix.mts    (전부)
//       JSON=1 을 주면 JSON으로 낸다.
import path from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

const dir = mkdtempSync(path.join(tmpdir(), "measure-prefix-"));
Object.assign(process.env, { NODE_ENV: "test", FORGE_TEST_DATA_FILE: path.join(dir, "p.json"), FORGE_TEST_USERS_FILE: path.join(dir, "u.json"), SESSION_SECRET: "measure-prefix-0123456789abcdef" });
const root = path.join(import.meta.dirname, "..", "apps", "web", "lib");
const { prefixParts } = await import(path.join(root, "web-ai", "prefix-budget"));
const { approxTokens } = await import(path.join(root, "web-ai", "estimate"));

type Part = { kind: "tool" | "instruction"; name: string; value: unknown };
const parts: Part[] = await prefixParts();

const model = (process.env.ANTHROPIC_MODEL_WEB_AI || process.env.ANTHROPIC_MODEL_SMALL || "").trim();
const useApi = !!process.env.ANTHROPIC_API_KEY && !!model;
let count: (part: Part) => Promise<number>;
if (useApi) {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic();
  const of = async (body: Record<string, unknown>) => (await client.messages.countTokens({ model, messages: [{ role: "user", content: "." }], ...body } as never)).input_tokens;
  const base = await of({});
  // 도구가 하나라도 있으면 붙는 고정 몫(도구 쓰는 법 안내)을 빼려고, 가장 작은 도구 하나의 값을 기준으로 삼는다
  const tiny = { name: "x", description: "x", input_schema: { type: "object", properties: {} } };
  const toolBase = await of({ tools: [tiny] });
  count = async (part) => part.kind === "tool" ? (await of({ tools: [tiny, part.value] })) - toolBase : (await of({ system: [{ type: "text", text: String(part.value) }] })) - base;
} else {
  count = async (part) => approxTokens(part.value);
}

const rows: Array<{ kind: string; name: string; tokens: number }> = [];
for (const part of parts) rows.push({ kind: part.kind, name: part.name, tokens: await count(part) });
const sum = (kind: string) => rows.filter((r) => r.kind === kind).reduce((a, r) => a + r.tokens, 0);
const total = sum("tool") + sum("instruction");

if (process.env.JSON) { console.log(JSON.stringify({ by: useApi ? `count_tokens(${model})` : "approxTokens", total, tools: sum("tool"), instructions: sum("instruction"), rows }, null, 1)); process.exit(0); }
const top = process.env.TOP === undefined ? 20 : Number(process.env.TOP);
const table = (kind: string, title: string) => {
  const list = rows.filter((r) => r.kind === kind).sort((a, b) => b.tokens - a.tokens);
  console.log(`\n## ${title}: ${list.length}개, ${sum(kind).toLocaleString()} 토큰`);
  console.log("| 이름 | 토큰 | 앞부분에서 |\n|---|---:|---:|");
  for (const r of top > 0 ? list.slice(0, top) : list) console.log(`| ${r.name} | ${r.tokens.toLocaleString()} | ${(r.tokens / total * 100).toFixed(1)}% |`);
  if (top > 0 && list.length > top) console.log(`| (나머지 ${list.length - top}개) | ${list.slice(top).reduce((a, r) => a + r.tokens, 0).toLocaleString()} | |`);
};
console.log(`세는 법: ${useApi ? `API 토큰 세기(${model})` : "어림(글자 수 ÷ 2). 실제 ≈ 어림 × 1.55"}`);
console.log(`앞부분 전체: ${total.toLocaleString()} 토큰 (도구 ${sum("tool").toLocaleString()} + 지침 ${sum("instruction").toLocaleString()})`);
table("tool", "도구 정의");
table("instruction", "지침 덩어리");
