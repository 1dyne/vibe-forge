// 설계가 끝나 '빌드 시작'을 앞둔 연습용 프로젝트를 만든다. live-run-fixes.e2e.mjs가 서버를 켜기 전에 부른다. AI는 부르지 않는다. 저장 자리는 지금 폴더의 .data다.
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
const forge = process.argv[2], lib = (name: string) => import(pathToFileURL(path.join(forge, "apps/web/lib", name)).href);
const { createUser } = await lib("users.ts"); const { vaultFor, withVault } = await lib("vault.ts"); const { mutateProject } = await lib("local-project-store.ts"); const { callTool } = await lib("mcp-tools.ts");
const seed = JSON.parse(readFileSync(path.join(forge, "apps/web/lib/bench/sam-seed.json"), "utf8")).calls as { tool: string; args: Record<string, any> }[];
// 이 예시에는 전지가 없어 진짜 카드(power-switch)는 서버가 닫는다. 같은 모양의 카드를 다른 이름으로 둔다
// 막힌 검사가 남은 채 설계 턴이 '끝남'으로 닫히고, 답 뒤에 자동 기록이 붙은 상태
const STUCK = "설계가 준비됐어요. 한 군데가 아직 막혀 있어요(부품이 받침판 안에 안 들어간다는 검사). 지금 하실 일은 답 아래의 '이어서 하기'를 누르는 거예요.";
const ASK = "power-ask";
const html = readFileSync(process.argv[3], "utf8");
const { user, token } = await createUser("연습 계정", true);
// 화면 폭마다 하나씩: 앞의 차례가 남긴 대화가 뒤의 차례에 섞이지 않게
const one = (said: string) => withVault(vaultFor(token, user.id), async () => {
  const run = async (tool: string, args: object) => { const r = await callTool(tool, args, { user, dashboardUrl: "http://localhost" }); if (r.isError) throw new Error(`${tool}: ${r.content[0].text}`); return r; };
  const made = (await run("create_project", seed[0].args)).structuredContent!.id as string;
  await mutateProject(made, (p: Record<string, any>) => { p.name = "연습용 작은 저울"; p.buildStart = { startedAt: new Date().toISOString() }; });
  for (const name of ["set_project_scope", "set_maker_profile", "set_product_form", "set_build_plan", "submit_circuit", "set_housing_plan", "set_assembly_guide"]) {
    const args = JSON.parse(JSON.stringify(seed.find((c) => c.tool === name)!.args).replaceAll("$PROJECT", made));
    // 대장이 맡기고 기다리는 사흘을 출력 시간으로 적은 경우
    if (name === "set_housing_plan") for (const r of args.plan.regions) r.timeHours = 72 / args.plan.regions.length;
    await run(name, args);
  }
  await run("set_safety_review", { projectId: made, items: [{ id: "battery", topic: "전지", text: "전지를 뾰족한 것으로 찌르지 않아요", status: "risk" }, { id: "heat", topic: "열", text: "뜨거워지면 바로 전원을 빼요", status: "risk" }] });
  await run("show_concept", { projectId: made, title: "완성 모습", shows: "product", html });
  const now = new Date().toISOString();
  await mutateProject(made, (p: Record<string, any>) => {
    p.workflow.phase = "mockup"; p.designRun = { state: "done", left: [], at: now };
    p.board = { ...(p.board ?? {}), cards: [...(p.board?.cards ?? []).filter((c: any) => c.id !== ASK), { id: ASK, title: "전원 끄는 법", detail: "", owner: "chief", turn: "person", ask: "전지를 어떻게 끌까요?", prompt: { kind: "choice", options: [{ id: "switch", label: "스위치 달기" }, { id: "connector", label: "커넥터로 빼기" }] }, dependsOn: [], order: -1, createdAt: now, updatedAt: now, history: [] }], updatedAt: now };
    p.messages = [{ id: "m1", role: "user", channel: "main", text: "작은 저울을 만들고 싶어요", createdAt: now }, { id: "m2", role: "assistant", agent: "chief", channel: "main", text: said, createdAt: now }, { id: "m3", role: "assistant", agent: "id", channel: "main", shared: true, text: "안전 검토를 했어요.", createdAt: now }];
  });
  return made;
});
console.log(JSON.stringify({ token, ids: [await one(STUCK), await one(STUCK)] }));
