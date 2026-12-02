// 첫 설계 한 번(체크리스트에서 꼭 필요한 것만 묻기 → 완성품 형태 → 설계 계획 → 회로 초안)의 비용 어림.
//
// 유료 호출 없이 한다: 실제 서버 고리(runToolLoop)를 실제 도구·실제 지침·실제 도구 결과로 돌리고,
// 모델 자리만 사만다 시드의 도구 입력을 그대로 내는 가짜로 세운다. 가짜 모델은 매 호출마다
// 실제로 보내질 요청(지침+도구 정의+대화+도구 결과)의 글자를 세어 토큰을 어림하고, 캐시가 어떻게
// 읽히고 쓰이는지(마지막 메시지에 캐시 표시)를 흉내 내 사용량을 돌려준다. 그 사용량에 값표를 곱한다.
//
// 토큰 어림: 한글 1자 ≈ 1토큰, 그 밖의 글자 3.5자 ≈ 1토큰 (실제 토크나이저로 센 값이 아니다).
// 실행: NODE_ENV=test npx tsx scripts/estimate-first-design.mts
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "first-design-"));
Object.assign(process.env, { NODE_ENV: "test", APP_MODE: "mock", FORGE_TEST_DATA_FILE: path.join(dir, "p.json"), FORGE_TEST_USERS_FILE: path.join(dir, "u.json"), SESSION_SECRET: "estimate-first-design-0123456789abcdef" });
const root = path.join(import.meta.dirname, "..", "apps", "web", "lib");
const { createUser } = await import(path.join(root, "users"));
const { callTool } = await import(path.join(root, "mcp-tools"));
const { vaultFor, withVault } = await import(path.join(root, "vault"));
const { runToolLoop, turnLimits } = await import(path.join(root, "web-ai", "loop"));
const { scriptedModel } = await import(path.join(root, "web-ai", "model"));
const { systemBlocks, toolList } = await import(path.join(root, "web-ai", "prompt"));
const { costUsd, addUse, noUse } = await import(path.join(root, "web-ai", "pricing"));

const tokens = (text: string) => { let hangul = 0; for (const ch of text) if (/[ㄱ-힝]/.test(ch)) hangul++; return Math.ceil(hangul + (text.length - hangul) / 3.5); };
const seed = JSON.parse(readFileSync(path.join(root, "bench", "sam-seed.json"), "utf8")) as { calls: Array<{ tool: string; args: Record<string, unknown> }> };
const { user, token } = await createUser("어림", true);
const context = { user, dashboardUrl: "https://dalgrak.app/" };

type Step = { text?: string; tools?: Array<{ name: string; input: unknown }> };
/** 요청 크기로 사용량을 어림하는 가짜 모델. warm이면 도구+지침 앞부분이 이미 캐시에 있다고 본다 */
function sizingModel(steps: Step[], warm: boolean) {
  let prev = 0;
  let i = 0;
  return scriptedModel(steps.map((step) => (request: { system: unknown; tools: unknown; messages: unknown }) => {
    const prefix = tokens(JSON.stringify(request.tools)) + tokens(JSON.stringify((request.system as unknown[])[0]));
    const total = prefix + tokens(JSON.stringify((request.system as unknown[])[1])) + tokens(JSON.stringify(request.messages));
    const output = tokens(JSON.stringify(step.tools ?? [])) + tokens(step.text ?? "") + 40;
    const usage = i++ === 0
      ? (warm ? { cacheRead: prefix, cacheWrite: total - prefix, input: 0 } : { cacheRead: 0, cacheWrite: total, input: 0 })
      : { cacheRead: prev, cacheWrite: total - prev, input: 0 };
    prev = total;
    return { ...step, usage: { ...usage, output } };
  }));
}

const prices: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "Sonnet 5.5 ($2 / $10)": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "Haiku 5.5 ($0.10 / $0.50)": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "Opus 5.5 ($4 / $20)": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }
};

await withVault(vaultFor(token, user.id), async () => {
  const created = await callTool("create_project", seed.calls[0].args, context);
  const id = (created.structuredContent as { id: string }).id;
  const args = (tool: string) => JSON.parse(JSON.stringify(seed.calls.find((c) => c.tool === tool)!.args).replaceAll("$PROJECT", id));
  const situation = { projectId: id, projectName: "재고 저울", channel: "main" as const, mode: "work" as const, firstDesign: true };
  const system = await systemBlocks(context, situation);
  const tools = toolList();
  const question = "회로를 그리기 전에 두 가지만 여쭤볼게요.\n\n1. 보드에 프로그램을 올려 본 적이 있나요?\n   1) 없어요 2) 따라 해 본 적 있어요 3) 자주 해요\n2. 납땜 인두가 있나요?\n   1) 없어요 2) 있어요\n\n잘 모르겠으면 '알아서 해 주세요'라고 보내 주세요.";
  const answer = "1번은 없어요, 2번은 없어요. 나머지는 알아서 해 주세요.";
  const finish = "회로 초안을 올렸어요.\n\n오른쪽 작업대에서 회로 미리보기를 열어 보세요. 부품 세 개를 선 네 가닥으로 잇는 구성이에요.\n\n승인은 화면의 버튼으로 직접 해 주세요.";

  const report: Record<string, unknown> = { toolsTokens: tokens(JSON.stringify(tools)), systemStableTokens: tokens(system[0].text) };
  const turns = async (warm: boolean) => {
    const turn1 = await runToolLoop({ model: sizingModel([{ tools: [{ name: "get_project", input: { projectId: id } }, { name: "get_checklist", input: { projectId: id } }] }, { text: question }], warm), price: prices["Sonnet 5.5 ($2 / $10)"], system, tools, history: [], user: "내 회로 미리보기까지 가 보고 싶어요.", context, limits: turnLimits(true), onDelta: () => {}, onStatus: () => {} });
    const turn2 = await runToolLoop({ model: sizingModel([
      { tools: [{ name: "get_project", input: { projectId: id } }] },
      { tools: [{ name: "set_maker_profile", input: args("set_maker_profile") }, { name: "set_product_form", input: args("set_product_form") }] },
      { tools: [{ name: "set_build_plan", input: args("set_build_plan") }] },
      { tools: [{ name: "submit_circuit", input: args("submit_circuit") }] },
      { text: finish }
    ], true), price: prices["Sonnet 5.5 ($2 / $10)"], system, tools, history: [{ role: "user", content: "내 회로 미리보기까지 가 보고 싶어요." }, { role: "assistant", content: question }], user: answer, context, limits: turnLimits(true), onDelta: () => {}, onStatus: () => {} });
    return { turn1, turn2 };
  };
  for (const warm of [false, true]) {
    // 같은 프로젝트에 두 번 돌리면 상태가 달라지므로, 데워진 경우는 새 프로젝트로 다시 시작하지 않고 첫 턴만 다르게 센다.
    const { turn1, turn2 } = await turns(warm);
    const use = addUse(turn1.use, turn2.use);
    report[warm ? "warm" : "cold"] = { turn1: { rounds: turn1.rounds, tools: turn1.toolCalls, use: turn1.use }, turn2: { rounds: turn2.rounds, tools: turn2.toolCalls.map((t: { name: string; ok: boolean }) => `${t.name}:${t.ok ? "ok" : "거절"}`), use: turn2.use }, total: use, cost: Object.fromEntries(Object.entries(prices).map(([name, price]) => [name, Number(costUsd(price, use).toFixed(4))])) };
  }
  report.noCacheSonnet = costUsd(prices["Sonnet 5.5 ($2 / $10)"], (() => { const u = (report.cold as { total: ReturnType<typeof noUse> }).total; return { input: u.input + u.cacheRead + u.cacheWrite, output: u.output, cacheRead: 0, cacheWrite: 0 }; })());
  console.log(JSON.stringify(report, null, 2));
});
