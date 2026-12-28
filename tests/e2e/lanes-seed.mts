// 만들기 단계의 로봇 프로젝트를 가진 사람을 하나 만들어 둔다 (helper-lanes.e2e.mjs가 서버를 켜기 전에 부른다).
// 저장 자리는 지금 폴더의 .data다. 시험용 임시 폴더에서 실행한다.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const forge = process.argv[2];
const lib = (name: string) => import(pathToFileURL(path.join(forge, "apps/web/lib", name)).href);
const { createUser } = await lib("users.ts"); const { vaultFor, withVault } = await lib("vault.ts");
const { createProject, mutateProject } = await lib("local-project-store.ts"); const { emptyBoard } = await lib("board.ts");
const { workflowFor } = await lib("workflow.ts"); const { deriveBuildGuide, emptyState } = await lib("build-guide/guide.ts");
const raw = JSON.parse(await readFile(path.join(forge, "tests/desk-robot.fixture.json"), "utf8"));
const { user, token } = await createUser("나란히 e2e", false);
const id = await withVault(vaultFor(token, user.id), async () => {
  const made = await createProject("두 바퀴로 움직이는 책상 로봇", { projectName: "책상 로봇", oneLiner: "작은 로봇", reply: "", slotUpdates: [], tasks: [] }, "mock", [], { ownerId: user.id });
  await mutateProject(made.id, (p: Record<string, any>) => {
    const { ownerId, createdAt } = p; const now = new Date().toISOString();
    Object.assign(p, raw, { id: made.id, ownerId, createdAt, name: "책상 로봇", messages: [], buildPlan: { ...raw.buildPlan, cost: { totalKRW: 80000, budgetKRW: null, verdict: "unknown", options: [], marginNote: "" } } });
    p.workflow = { ...workflowFor(p), phase: "workshop", activeAgents: ["hw", "sw", "me", "id"], circuitApprovedAt: createdAt, mockupApprovedAt: createdAt };
    p.buildGuide = { guide: deriveBuildGuide(p), state: emptyState() };
    const card = (cid: string, title: string, owner: string, order: number) => ({ id: cid, title, owner, order, detail: "", dependsOn: [], turn: "agent", createdAt: now, updatedAt: now, history: [] });
    p.board = { ...emptyBoard(), cards: [card("fw", "로봇 펌웨어 쓰기", "hw", 1), card("case", "바퀴 덮개 손보기", "me", 2), card("dock", "나중에: 충전 거치대", "id", 3)] };
  });
  return made.id as string;
});
// 전지를 보드에 바로 이은 채 조립하고 있는 프로젝트. 뒤의 일은 꺼 두어 고른 답이 대장에게 간다
const cell = await withVault(vaultFor(token, user.id), async () => {
  const made = await createProject("전지로 도는 책상 로봇", { projectName: "전지 로봇", oneLiner: "작은 로봇", reply: "", slotUpdates: [], tasks: [] }, "mock", [], { ownerId: user.id });
  await mutateProject(made.id, (p: Record<string, any>) => {
    const { ownerId, createdAt } = p, own = structuredClone(raw), b = own.build.blueprint, board = b.components.find((c: any) => /board|controller/i.test(c.type)) ?? b.components[0];
    Object.assign(p, own, { id: made.id, ownerId, createdAt, name: "전지 로봇", messages: [], buildPlan: { ...own.buildPlan, cost: { totalKRW: 80000, budgetKRW: null, verdict: "unknown", options: [], marginNote: "" } } });
    b.components.push({ ...b.components[0], ref: "BT9", type: "power", valueOrModel: "리튬폴리머 1셀 전지", catalogId: "lipo-1s-jstph" }); b.nets.push({ name: "BAT+", kind: "power", members: ["BT9.+", `${board.ref}.VIN`] });
    p.workflow = { ...workflowFor(p), phase: "workshop", activeAgents: ["hw", "sw", "me", "id"], circuitApprovedAt: createdAt, mockupApprovedAt: createdAt };
    p.board = { ...emptyBoard(), auto: { on: false } };
  });
  return made.id as string;
});
console.log(JSON.stringify({ token, id, cell }));
