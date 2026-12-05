// 조립 설명서(Instruction) 한 번의 비용 어림: 완성품 형태 → 설계도와 비용 → 회로 → 하우징 → 조립 가이드.
//
// 유료 호출 없이 한다: 실제 서버 고리(runToolLoop)를 실제 도구·실제 지침·실제 도구 결과로 돌리고,
// 모델 자리만 사만다 시드의 도구 입력을 내는 가짜로 세운다. 가짜 모델은 매 호출마다 실제로 보내질
// 요청(도구 정의 + 지침 + 대화 + 도구 결과)의 글자를 세어 토큰을 어림하고, 캐시가 어떻게 읽히고
// 쓰이는지(도구·지침 앞부분, 매 호출의 마지막 메시지에 캐시 표시)를 흉내 내 사용량을 돌려준다.
//
// 토큰 어림: 한글 1자 ≈ 1토큰, 그 밖의 글자 3.5자 ≈ 1토큰. 실제 토크나이저로 센 값이 아니다.
// 모델의 생각(thinking) 토큰은 넣지 않았다. 실제 모델이 생각을 하면 출력 토큰이 그만큼 늘어난다(아래 THINK 배수로 따로 본다).
// 실행: NODE_ENV=test npx tsx scripts/estimate-instruction.mts
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "instruction-"));
Object.assign(process.env, { NODE_ENV: "test", APP_MODE: "mock", FORGE_TEST_DATA_FILE: path.join(dir, "p.json"), FORGE_TEST_USERS_FILE: path.join(dir, "u.json"), SESSION_SECRET: "estimate-instruction-0123456789abcdef" });
const root = path.join(import.meta.dirname, "..", "apps", "web", "lib");
const { createUser } = await import(path.join(root, "users"));
const { callTool } = await import(path.join(root, "mcp-tools"));
const { vaultFor, withVault } = await import(path.join(root, "vault"));
const { runToolLoop } = await import(path.join(root, "web-ai", "loop"));
const { scriptedModel } = await import(path.join(root, "web-ai", "model"));
const { systemBlocks, toolList } = await import(path.join(root, "web-ai", "prompt"));
const { costUsd, addUse, noUse } = await import(path.join(root, "web-ai", "pricing"));
type Use = { input: number; output: number; cacheRead: number; cacheWrite: number };

const tokens = (text: string) => { let hangul = 0; for (const ch of text) if (/[ㄱ-힝]/.test(ch)) hangul++; return Math.ceil(hangul + (text.length - hangul) / 3.5); };
const seed = JSON.parse(readFileSync(path.join(root, "bench", "sam-seed.json"), "utf8")) as { calls: Array<{ tool: string; args: Record<string, unknown> }> };
const PRICES: Record<string, Use> = {
  "Opus 5.5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "Sonnet 5.5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "Haiku 5.5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 }
};
const THINK = Number(process.env.THINK ?? 1.5); // 출력 토큰에 생각 토큰을 더하는 어림 배수

type Call = { name: string; input: unknown };
type Step = { text?: string; tools?: Call[] };
function sizingModel(steps: Step[], warmPrefix: boolean) {
  let prev = 0;
  let i = 0;
  return scriptedModel(steps.map((step) => (request: { system: unknown[]; tools: unknown; messages: unknown }) => {
    const prefix = tokens(JSON.stringify(request.tools)) + tokens(JSON.stringify(request.system[0]));
    const total = prefix + tokens(JSON.stringify(request.system[1])) + tokens(JSON.stringify(request.messages));
    const output = tokens(JSON.stringify(step.tools ?? [])) + tokens(step.text ?? "") + 60;
    const usage = i++ === 0 ? (warmPrefix ? { cacheRead: prefix, cacheWrite: total - prefix, input: 0 } : { cacheRead: 0, cacheWrite: total, input: 0 }) : { cacheRead: prev, cacheWrite: total - prev, input: 0 };
    prev = total;
    return { ...step, usage: { ...usage, output } };
  }));
}

const { user, token } = await createUser("어림", true);
const context = { user, dashboardUrl: "https://dalgrak.app/" };
const STEPS = ["완성품 모양", "설계도와 어림 비용", "회로", "하우징", "조립 가이드"];

async function fresh() {
  const created = await callTool("create_project", seed.calls[0].args, context);
  const id = (created.structuredContent as { id: string }).id;
  const arg = (tool: string) => JSON.parse(JSON.stringify(seed.calls.find((c) => c.tool === tool)!.args).replaceAll("$PROJECT", id));
  const progress = (doing: number): Call => ({ name: "report_progress", input: { projectId: id, title: "조립 설명서를 만들고 있어요", plan: STEPS.map((label, i) => ({ label, status: i < doing ? "done" : i === doing ? "doing" : "todo" })), thinking: "다음 단계를 준비하고 있어요." } });
  return { id, arg, progress };
}

async function run(label: string, build: (f: Awaited<ReturnType<typeof fresh>>) => Step[], options: { warm?: boolean; retries?: Array<{ before: string }> } = {}) {
  const f = await fresh();
  const situation = { projectId: f.id, projectName: "재고 저울", channel: "main" as const, mode: "work" as const, instruction: true };
  const steps = build(f);
  const result = await runToolLoop({ model: sizingModel(steps, !!options.warm), price: PRICES["Sonnet 5.5"], system: await systemBlocks(context, situation), tools: toolList(), history: [], user: "내 조립 설명서를 만들어 주세요.", context, limits: { maxToolCalls: 100, maxUsd: 100, maxMs: 600_000, maxTokensPerCall: 8000 }, onDelta: () => {}, onStatus: () => {} });
  const rejected = result.toolCalls.filter((c: { ok: boolean }) => !c.ok).map((c: { name: string }) => c.name);
  const use: Use = result.use;
  const withThink = { ...use, output: Math.round(use.output * THINK) };
  return { label, rounds: result.rounds, tools: result.toolCalls.length, rejected, use, cost: Object.fromEntries(Object.entries(PRICES).map(([name, price]) => [name, { 생각없이: Number(costUsd(price, use).toFixed(3)), [`생각x${THINK}`]: Number(costUsd(price, withThink).toFixed(3)) }])) };
}

const finish: Step = { text: "조립 설명서가 준비됐어요.\n\n가정한 것:\n- 가진 도구는 없다고 보고 정했어요.\n- 보드에 프로그램을 올려 본 적이 없다고 보고 정했어요.\n\n승인과 '이대로 만들게요'는 화면에서 직접 눌러 주세요." };
const ORDER = ["set_maker_profile", "set_product_form", "set_build_plan", "submit_circuit", "set_housing_plan", "set_assembly_guide"];
const DOING: Record<string, number> = { set_product_form: 0, set_build_plan: 1, submit_circuit: 2, set_housing_plan: 3, set_assembly_guide: 4 };

await withVault(vaultFor(token, user.id), async () => {
  const results = [];
  // A. 품질 구성: 한 단계씩, 단계마다 진행 알림, 부품 카드 확인. 실제 모델이 할 법한 순서.
  results.push(await run("A 품질: 한 단계씩 + 진행 알림 + 부품 카드", (f) => [
    { tools: [f.progress(0), { name: "get_project", input: { projectId: f.id } }] },
    { tools: [{ name: "find_part_cards", input: { query: "HX711" } }, { name: "find_part_cards", input: { query: "ATOMS3" } }] },
    ...ORDER.map((tool) => ({ tools: [...(tool in DOING ? [f.progress(DOING[tool])] : []), { name: tool, input: f.arg(tool) }] })),
    finish
  ]));
  // A+. 품질 구성 + 첫 대화의 급 안내·기능 블록(set_project_scope)까지
  results.push(await run("A+ 품질 + 급 안내·기능 블록", (f) => [
    { tools: [f.progress(0), { name: "get_project", input: { projectId: f.id } }] },
    { tools: [{ name: "set_project_scope", input: f.arg("set_project_scope") }] },
    { tools: [{ name: "find_part_cards", input: { query: "HX711" } }, { name: "find_part_cards", input: { query: "ATOMS3" } }] },
    ...ORDER.map((tool) => ({ tools: [...(tool in DOING ? [f.progress(DOING[tool])] : []), { name: tool, input: f.arg(tool) }] })),
    finish
  ]));
  // A'. 품질 구성 + 거절 두 번(회로 한 번, 조립 가이드 한 번 고쳐 다시 냄)
  results.push(await run("A' 품질 + 거절 두 번 고침", (f) => {
    const broken = (tool: string) => ({ name: tool, input: { projectId: f.id } });
    return [
      { tools: [f.progress(0), { name: "get_project", input: { projectId: f.id } }] },
      { tools: [{ name: "find_part_cards", input: { query: "HX711" } }, { name: "find_part_cards", input: { query: "ATOMS3" } }] },
      ...ORDER.flatMap((tool) => [...(tool === "submit_circuit" || tool === "set_assembly_guide" ? [{ tools: [broken(tool)] }] : []), { tools: [...(tool in DOING ? [f.progress(DOING[tool])] : []), { name: tool, input: f.arg(tool) }] }]),
      finish
    ];
  }));
  // A 데운 캐시: 5분 안에 다른 사람이 썼다
  results.push(await run("A 품질 (앞부분 캐시가 데워진 경우)", (f) => [
    { tools: [f.progress(0), { name: "get_project", input: { projectId: f.id } }] },
    { tools: [{ name: "find_part_cards", input: { query: "HX711" } }, { name: "find_part_cards", input: { query: "ATOMS3" } }] },
    ...ORDER.map((tool) => ({ tools: [...(tool in DOING ? [f.progress(DOING[tool])] : []), { name: tool, input: f.arg(tool) }] })),
    finish
  ], { warm: true }));
  // B. 줄인 구성: 진행 알림·부품 카드 확인 없이, 서로 기대지 않는 것을 한 번에 묶어 호출 수를 줄인다
  results.push(await run("B 줄임: 묶어서 5번 호출, 진행 알림 없음", (f) => [
    { tools: [{ name: "set_maker_profile", input: f.arg("set_maker_profile") }, { name: "set_product_form", input: f.arg("set_product_form") }, { name: "set_build_plan", input: f.arg("set_build_plan") }] },
    { tools: [{ name: "submit_circuit", input: f.arg("submit_circuit") }] },
    { tools: [{ name: "set_housing_plan", input: f.arg("set_housing_plan") }] },
    { tools: [{ name: "set_assembly_guide", input: f.arg("set_assembly_guide") }] },
    finish
  ]));
  // D. B + 성공한 도구 결과를 6,000자로 줄임 (WEB_AI_TOOL_RESULT_MAX_CHARS=6000)
  process.env.WEB_AI_TOOL_RESULT_MAX_CHARS = "6000";
  results.push(await run("D 줄임 + 도구 결과 6,000자", (f) => [
    { tools: [{ name: "set_maker_profile", input: f.arg("set_maker_profile") }, { name: "set_product_form", input: f.arg("set_product_form") }, { name: "set_build_plan", input: f.arg("set_build_plan") }] },
    { tools: [{ name: "submit_circuit", input: f.arg("submit_circuit") }] },
    { tools: [{ name: "set_housing_plan", input: f.arg("set_housing_plan") }] },
    { tools: [{ name: "set_assembly_guide", input: f.arg("set_assembly_guide") }] },
    finish
  ]));
  results.push(await run("A 품질 + 도구 결과 6,000자", (f) => [
    { tools: [f.progress(0), { name: "get_project", input: { projectId: f.id } }] },
    { tools: [{ name: "find_part_cards", input: { query: "HX711" } }, { name: "find_part_cards", input: { query: "ATOMS3" } }] },
    ...ORDER.map((tool) => ({ tools: [...(tool in DOING ? [f.progress(DOING[tool])] : []), { name: tool, input: f.arg(tool) }] })),
    finish
  ]));
  delete process.env.WEB_AI_TOOL_RESULT_MAX_CHARS;
  // C. 회로까지만 (조립 설명서 없이 처음 계획 범위)
  results.push(await run("C 회로까지만", (f) => [
    { tools: [{ name: "get_project", input: { projectId: f.id } }] },
    { tools: ["set_maker_profile", "set_product_form"].map((t) => ({ name: t, input: f.arg(t) })) },
    { tools: [{ name: "set_build_plan", input: f.arg("set_build_plan") }] },
    { tools: [{ name: "submit_circuit", input: f.arg("submit_circuit") }] },
    finish
  ]));
  console.log(JSON.stringify({ 토큰어림: "한글 1자=1, 그 밖 3.5자=1", 앞부분토큰: { 도구: tokens(JSON.stringify(toolList())), 지침: tokens((await systemBlocks(context, { projectId: "x", projectName: null, channel: "main", mode: "work", instruction: true }))[0].text) }, results }, null, 2));
});
