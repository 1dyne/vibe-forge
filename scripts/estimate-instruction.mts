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
//
// 캐시와 맥락 관리의 전·후 어림(아래 "캐시전후"): ONLY=cache 를 주면 이 부분만 돈다.
//   NODE_ENV=test ONLY=cache npx tsx scripts/estimate-instruction.mts
// - 전: 앞부분 5분 캐시, 덜어 내기 없음(이전 동작). 후: 앞부분 1시간 캐시, 덜어 내기 기본값(dedupe, 문턱 12만 토큰).
// - 가짜 모델은 앞선 요청과 글자 그대로 같은 앞부분만 캐시에서 읽었다고 센다. 그래서 도구 결과를 덜어 내면
//   그 지점 뒤가 다시 쓰이는 것이 사용량에 그대로 드러난다.
// - 코딩 턴 시나리오는 실제 코드 도구(code_list·code_write·code_read·code_edit·code_search·code_compile)를 40번 부른다.
//   이 컴퓨터에는 컴파일러가 없어 code_compile은 짧은 거절로 돌아온다(실제 컴파일 로그의 크기는 들어 있지 않다).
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
const { scriptedModel, sends1hCache } = await import(path.join(root, "web-ai", "model"));
const { systemBlocks, toolList } = await import(path.join(root, "web-ai", "prompt"));
const { costUsd, addUse, noUse } = await import(path.join(root, "web-ai", "pricing"));
type Use = { input: number; output: number; cacheRead: number; cacheWrite: number; cacheWrite1h?: number };
type Ttl = "1h" | "5m";
type Trim = { mode: "off" | "dedupe" | "readonly" | "server"; triggerTokens: number; keepRecent: number; clearAtLeast: number };
const TRIM_OFF: Trim = { mode: "off", triggerTokens: 120_000, keepRecent: 6, clearAtLeast: 30_000 };
const TRIM_DEFAULT: Trim = { ...TRIM_OFF, mode: "dedupe" };

const tokens = (text: string) => { let hangul = 0; for (const ch of text) if (/[ㄱ-힝]/.test(ch)) hangul++; return Math.ceil(hangul + (text.length - hangul) / 3.5); };
const seed = JSON.parse(readFileSync(path.join(root, "bench", "sam-seed.json"), "utf8")) as { calls: Array<{ tool: string; args: Record<string, unknown> }> };
const PRICES: Record<string, Use> = {
  "Opus 5.5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, cacheWrite1h: 8 },
  "Sonnet 5.5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, cacheWrite1h: 4 },
  "Haiku 5.5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125, cacheWrite1h: 0.2 }
};
const THINK = Number(process.env.THINK ?? 1.5); // 출력 토큰에 생각 토큰을 더하는 어림 배수

type Call = { name: string; input: unknown };
type Step = { text?: string; tools?: Call[] };
/**
 * 요청의 크기를 세어 사용량을 돌려주는 가짜 모델.
 * 앞선 요청과 글자 그대로 같은 메시지까지만 캐시에서 읽었다고 센다(캐시 표시는 빼고 견준다).
 * 첫 호출: 앞부분(도구 + 바뀌지 않는 지침)이 데워져 있으면 읽고, 아니면 쓴다. 1시간 표시가 달려 있으면 그 몫을 1시간 쓰기로 센다.
 * thinking을 주면 차례마다 생각 블록을 하나 낸다(생각이 늘 켜진 모델 흉내. 생각 토큰의 크기는 넣지 않는다).
 */
function sizingModel(steps: Step[], warmPrefix: boolean, thinking = false) {
  let prev: string[] = [];
  let i = 0;
  return scriptedModel(steps.map((step) => (request: { system: unknown[]; tools: unknown[]; messages: unknown[] }) => {
    const prefix = tokens(JSON.stringify(request.tools)) + tokens(JSON.stringify(request.system[0]));
    const volatile = tokens(JSON.stringify(request.system[1] ?? ""));
    const now = request.messages.map((message) => JSON.stringify(message, (key, value) => key === "cache_control" ? undefined : value));
    const sizes = now.map(tokens);
    let same = 0;
    while (same < prev.length && same < now.length && prev[same] === now[same]) same += 1;
    const total = prefix + volatile + sizes.reduce((sum, size) => sum + size, 0);
    const first = i++ === 0;
    const cacheRead = first ? (warmPrefix ? prefix : 0) : prefix + volatile + sizes.slice(0, same).reduce((sum, size) => sum + size, 0);
    const cacheWrite1h = first && !warmPrefix && sends1hCache(request) ? prefix : 0;
    const output = tokens(JSON.stringify(step.tools ?? [])) + tokens(step.text ?? "") + 60;
    prev = now;
    return { ...step, ...(thinking ? { content: [{ type: "thinking", thinking: "", signature: `sig-${i}` }] } : {}), usage: { input: 0, cacheRead, cacheWrite: total - cacheRead, ...(cacheWrite1h ? { cacheWrite1h } : {}), output } };
  }));
}

const { user, token } = await createUser("어림", true);
const context = { user, dashboardUrl: "https://dalgrak.app/" };
const STEPS = ["완성품 모양", "설계도와 어림 비용", "회로", "하우징", "조립 가이드"];

async function fresh(started = false) {
  const created = await callTool("create_project", seed.calls[0].args, context);
  const id = (created.structuredContent as { id: string }).id;
  // started: 아이디어 분석을 저장하고 사람이 '빌드 시작'을 누른 상태로 만든다(그 전에는 설계 도구가 거절된다).
  // 기존 표(A~D)는 이 문이 생기기 전의 흐름이라 그대로 두고, "캐시전후"만 이 상태에서 돈다.
  if (started) {
    const scope = await callTool("set_project_scope", JSON.parse(JSON.stringify(seed.calls.find((c) => c.tool === "set_project_scope")!.args).replaceAll("$PROJECT", id)), context);
    if (scope.isError) throw new Error(`set_project_scope: ${scope.content[0]?.text}`);
    const { mutateProject } = await import(path.join(root, "local-project-store"));
    const { startBuild } = await import(path.join(root, "analysis"));
    await mutateProject(id, (p: unknown) => { startBuild(p, "person"); });
  }
  const arg = (tool: string) => JSON.parse(JSON.stringify(seed.calls.find((c) => c.tool === tool)!.args).replaceAll("$PROJECT", id));
  const progress = (doing: number): Call => ({ name: "report_progress", input: { projectId: id, title: "조립 설명서를 만들고 있어요", plan: STEPS.map((label, i) => ({ label, status: i < doing ? "done" : i === doing ? "doing" : "todo" })), thinking: "다음 단계를 준비하고 있어요." } });
  return { id, arg, progress };
}

// 기존 표(A~D)는 5분 캐시·덜어 내기 없음으로 잰 값이라 그대로 둔다. 전·후 비교는 아래 "캐시전후"가 ttl과 trim을 바꿔 가며 돈다.
async function run(label: string, build: (f: Awaited<ReturnType<typeof fresh>>) => Step[], options: { warm?: boolean; retries?: Array<{ before: string }>; ttl?: Ttl; trim?: Trim; thinking?: boolean; coding?: boolean; user?: string; started?: boolean; /** 저장 도구의 결과를 줄여 보낸다(설계 받기 턴의 지금 동작) */ compact?: boolean; /** 프로젝트 상태를 첫 말에 붙여 보낸다(설계 받기 턴의 지금 동작) */ attachState?: boolean } = {}) {
  const f = await fresh(!!options.started);
  const situation = options.coding ? { projectId: f.id, projectName: "재고 저울", channel: "sw" as const, mode: "work" as const, coding: true } : { projectId: f.id, projectName: "재고 저울", channel: "main" as const, mode: "work" as const, instruction: true };
  const steps = build(f);
  const ttl = options.ttl ?? "5m";
  const attached = options.attachState ? `\n\n— 달그락 서버가 붙인 지금 프로젝트 상태 —\n${(await callTool("get_project", { projectId: f.id }, context)).content.map((part: { text: string }) => part.text).join("\n")}` : "";
  const result = await runToolLoop({ compactResults: !!options.compact, model: sizingModel(steps, !!options.warm, !!options.thinking), price: PRICES["Opus 5.5"], system: await systemBlocks(context, situation, undefined, ttl), tools: toolList(ttl), trim: options.trim ?? TRIM_OFF, history: [], user: `${options.user ?? "내 조립 설명서를 만들어 주세요."}${attached}`, context, limits: { maxToolCalls: options.coding ? 40 : 100, maxUsd: 100, maxMs: 600_000, maxTokensPerCall: 8000 }, onDelta: () => {}, onStatus: () => {} });
  const rejected = result.toolCalls.filter((c: { ok: boolean }) => !c.ok).map((c: { name: string }) => c.name);
  const use: Use = result.use;
  const withThink = { ...use, output: Math.round(use.output * THINK) };
  return { label, rounds: result.rounds, tools: result.toolCalls.length, rejected, use, ...(result.trimmed ? { trimmed: result.trimmed } : {}), cost: Object.fromEntries(Object.entries(PRICES).map(([name, price]) => [name, { 생각없이: Number(costUsd(price, use).toFixed(3)), [`생각x${THINK}`]: Number(costUsd(price, withThink).toFixed(3)) }])) };
}

const finish: Step = { text: "조립 설명서가 준비됐어요.\n\n가정한 것:\n- 가진 도구는 없다고 보고 정했어요.\n- 보드에 프로그램을 올려 본 적이 없다고 보고 정했어요.\n\n승인과 '이대로 만들게요'는 화면에서 직접 눌러 주세요." };
const ORDER = ["set_maker_profile", "set_product_form", "set_build_plan", "submit_circuit", "set_housing_plan", "set_assembly_guide"];
const DOING: Record<string, number> = { set_product_form: 0, set_build_plan: 1, submit_circuit: 2, set_housing_plan: 3, set_assembly_guide: 4 };

// 코딩 턴 40번 호출: 파일 목록 → 프로젝트 읽기 → 펌웨어 쓰기 → (읽기 → 고치기 → 컴파일) 12번 → 찾기 → 한 번 더 읽기.
// 같은 파일을 같은 범위로 되풀이해 읽으므로 옛 읽기 결과가 "더 새 결과가 있는 중복 결과"가 된다.
const FIRMWARE = ["#include <Arduino.h>", "#include \"HX711.h\"", "", ...Array.from({ length: 16 }, (_, n) => [`// 단계 ${n}: 무게를 읽어 평균을 내고 화면에 보여 준다`, `float readStage${n}(HX711 &scale, int samples) {`, "  float sum = 0;", "  for (int i = 0; i < samples; i++) { sum += scale.get_units(1); delay(5); }", `  const float value = sum / samples; // marker-${n}`, "  if (value < 0) { return 0; }", "  return value;", "}", ""]).flat(), "void setup() { Serial.begin(115200); }", "void loop() { delay(100); }", ""].join("\n");
const CODE_PATH = "firmware/main/main.ino";
function codingSteps(f: { id: string }): Step[] {
  const call = (name: string, input: Record<string, unknown> = {}): Step => ({ tools: [{ name, input: { projectId: f.id, ...input } }] });
  const steps: Step[] = [call("code_list"), call("get_project"), call("code_write", { path: CODE_PATH, content: FIRMWARE })];
  for (let n = 0; n < 12; n++) steps.push(call("code_read", { path: CODE_PATH }), call("code_edit", { path: CODE_PATH, edits: [{ old: `// marker-${n}`, new: `// marker-${n} 고침` }] }), call("code_compile"));
  // 40번째 호출에서 코딩 턴의 도구 상한(40)에 닿아 고리가 멈춘다. 마지막 답 글은 그래서 세지 않는다.
  steps.push(call("code_search", { query: "readStage" }), { text: "코드를 고쳤어요. 컴파일은 화면에서 다시 확인해 주세요." });
  return steps;
}

await withVault(vaultFor(token, user.id), async () => {
  const instructionA = (f: Awaited<ReturnType<typeof fresh>>): Step[] => [
    { tools: [f.progress(0), { name: "get_project", input: { projectId: f.id } }] },
    { tools: [{ name: "find_part_cards", input: { query: "HX711" } }, { name: "find_part_cards", input: { query: "ATOMS3" } }] },
    ...ORDER.map((tool) => ({ tools: [...(tool in DOING ? [f.progress(DOING[tool])] : []), { name: tool, input: f.arg(tool) }] })),
    finish
  ];
  const coding = { coding: true, started: true, user: "펌웨어를 단계별로 고쳐 주세요." };
  const built = { started: true };
  // 문턱을 낮춰(2만 토큰) 덜어 내기가 실제로 일어나는 경우도 본다. 기본 문턱(12만)은 이 시나리오에서 닿지 않는다.
  const lowTrigger: Trim = { ...TRIM_DEFAULT, triggerTokens: 20_000 };
  const 캐시전후 = [
    await run("가-전 조립 설명서 · 5분 캐시 · 앞부분 식음", instructionA, { ...built, ttl: "5m" }),
    await run("가-전 조립 설명서 · 5분 캐시 · 앞부분 데워짐", instructionA, { ...built, ttl: "5m", warm: true }),
    await run("가-후 조립 설명서 · 1시간 캐시 · 앞부분 식음", instructionA, { ...built, ttl: "1h", trim: TRIM_DEFAULT }),
    await run("가-후 조립 설명서 · 1시간 캐시 · 앞부분 데워짐", instructionA, { ...built, ttl: "1h", warm: true, trim: TRIM_DEFAULT }),
    await run("나-전 코딩 40번 · 5분 캐시 · 앞부분 식음", codingSteps, { ...coding, ttl: "5m" }),
    await run("나-전 코딩 40번 · 5분 캐시 · 앞부분 데워짐", codingSteps, { ...coding, ttl: "5m", warm: true }),
    await run("나-후 코딩 40번 · 1시간 캐시 · 앞부분 식음", codingSteps, { ...coding, ttl: "1h", trim: TRIM_DEFAULT }),
    await run("나-후 코딩 40번 · 1시간 캐시 · 앞부분 데워짐", codingSteps, { ...coding, ttl: "1h", warm: true, trim: TRIM_DEFAULT }),
    await run("나-참고 코딩 40번 · 데워짐 · 덜어 내기 문턱 2만 · 생각 블록 없는 모델", codingSteps, { ...coding, ttl: "1h", warm: true, trim: lowTrigger }),
    await run("나-참고 코딩 40번 · 데워짐 · 덜어 내기 문턱 2만 · 생각 블록 있는 모델", codingSteps, { ...coding, ttl: "1h", warm: true, trim: lowTrigger, thinking: true }),
    await run("나-참고 코딩 40번 · 데워짐 · 읽기 전용 결과까지(readonly) 문턱 2만 · 생각 블록 없는 모델", codingSteps, { ...coding, ttl: "1h", warm: true, trim: { ...lowTrigger, mode: "readonly" } })
  ];
  const 앞부분 = { 도구: tokens(JSON.stringify(toolList("5m"))), 지침: tokens((await systemBlocks(context, { projectId: "x", projectName: null, channel: "main", mode: "work", instruction: true }, undefined, "5m"))[0].text) };
  // 바깥 테스트(2026-12-25, 아래팔 재활 밴드·하늘 무드등)에서 '설계 받기' 한 번이 도구 22~30번, 9분, 4천~5천 원이었다.
  // 그때의 흐름(도구 하나에 호출 한 번, 단계마다 진행 알림, get_project, 거절 네 번)과 고친 흐름을 같은 가짜 모델로 견준다.
  //   NODE_ENV=test ONLY=turn npx tsx scripts/estimate-instruction.mts
  if (process.env.ONLY === "turn") {
    const one = (name: string, input: unknown): Step => ({ tools: [{ name, input }] });
    const broken = (f: { id: string }, tool: string): Step => one(tool, { projectId: f.id });
    const before = (f: Awaited<ReturnType<typeof fresh>>): Step[] => [
      { tools: [f.progress(0)] }, one("get_project", { projectId: f.id }), one("set_project_scope", f.arg("set_project_scope")),
      one("find_part_cards", { query: "HX711" }), one("find_part_cards", { query: "ATOMS3" }), one("set_maker_profile", f.arg("set_maker_profile")),
      one("set_product_form", f.arg("set_product_form")), { tools: [f.progress(1)] }, one("set_build_plan", f.arg("set_build_plan")), { tools: [f.progress(2)] },
      broken(f, "submit_circuit"), { text: "Now resubmit the circuit." , tools: [{ name: "submit_circuit", input: f.arg("submit_circuit") }] }, { tools: [f.progress(3)] },
      broken(f, "set_housing_plan"), broken(f, "set_housing_plan"), broken(f, "set_housing_plan"), one("set_housing_plan", f.arg("set_housing_plan")), { tools: [f.progress(4)] },
      one("get_project", { projectId: f.id }), one("set_assembly_guide", f.arg("set_assembly_guide")), { tools: [f.progress(5)] }, finish
    ];
    // 고친 흐름: 프로젝트 상태는 서버가 첫 말에 붙여 준다(get_project 없음), 진행 알림은 서버가 도구에서 읽는다(report_progress 없음),
    // 서로 기대지 않는 저장은 한 번에 묶고, 거절은 한 번에 고친다.
    const after = (f: Awaited<ReturnType<typeof fresh>>): Step[] => [
      { tools: [{ name: "find_part_cards", input: { query: "HX711" } }, { name: "find_part_cards", input: { query: "ATOMS3" } }, { name: "set_maker_profile", input: f.arg("set_maker_profile") }, { name: "set_product_form", input: f.arg("set_product_form") }] },
      one("set_build_plan", f.arg("set_build_plan")),
      broken(f, "submit_circuit"), one("submit_circuit", f.arg("submit_circuit")),
      broken(f, "set_housing_plan"), one("set_housing_plan", f.arg("set_housing_plan")),
      one("set_assembly_guide", f.arg("set_assembly_guide")), finish
    ];
    const opt = { started: true, ttl: "1h" as const, warm: true, trim: TRIM_DEFAULT };
    const b = await run("전: 바깥 테스트의 흐름(도구 하나에 호출 한 번, 진행 알림, get_project 두 번, 거절 네 번)", before, opt);
    // 모델이 예전과 똑같이 굴어도(지침을 따르지 않아도) 서버 쪽 변화만으로 줄어드는 몫
    const m = await run("중: 같은 흐름 · 저장 도구 결과만 줄여 보냄", before, { ...opt, compact: true });
    const a = await run("후: 고친 흐름(상태를 붙여 줌 · 결과 줄임 · 묶어 부르기 · 진행 알림 없음 · 거절은 한 번에 고침)", after, { ...opt, compact: true, attachState: true });
    console.log(JSON.stringify({ 토큰어림: "한글 1자=1, 그 밖 3.5자=1", 전: b, 중: m, 후: a }, null, 2));
    return;
  }
  if (process.env.ONLY === "cache") { console.log(JSON.stringify({ 토큰어림: "한글 1자=1, 그 밖 3.5자=1", 앞부분토큰: 앞부분, 캐시전후 }, null, 2)); return; }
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
  console.log(JSON.stringify({ 토큰어림: "한글 1자=1, 그 밖 3.5자=1", 앞부분토큰: 앞부분, results, 캐시전후 }, null, 2));
});
