// 만들기 단계에서 앱 카드가 처음 시작을 기다리는 프로젝트 둘을 만들어 둔다 (sw-spec.e2e.mjs가 서버를 켜기 전에 부른다).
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
const { user, token } = await createUser("명세서 e2e", false);
const make = (name: string) => withVault(vaultFor(token, user.id), async () => {
  const made = await createProject("두 바퀴로 움직이는 책상 로봇", { projectName: name, oneLiner: "작은 로봇", reply: "", slotUpdates: [], tasks: [] }, "mock", [], { ownerId: user.id });
  await mutateProject(made.id, (p: Record<string, any>) => {
    const { ownerId, createdAt } = p; const now = new Date().toISOString();
    Object.assign(p, structuredClone(raw), { id: made.id, ownerId, createdAt, name, messages: [], codeSpace: undefined, buildPlan: { ...raw.buildPlan, cost: { totalKRW: 80000, budgetKRW: null, verdict: "unknown", options: [], marginNote: "" } } });
    p.workflow = { ...workflowFor(p), phase: "workshop", activeAgents: ["hw", "sw", "me", "id"], circuitApprovedAt: createdAt, mockupApprovedAt: createdAt };
    p.buildGuide = { guide: deriveBuildGuide(p), state: emptyState() };
    const card = (id: string, title: string, owner: string, order: number) => ({ id, title, owner, order, detail: "", dependsOn: [], turn: "agent", createdAt: now, updatedAt: now, history: [] });
    p.board = { ...emptyBoard(), auto: { on: false }, cards: [card("fw", "로봇 펌웨어 쓰기", "hw", 1), card("app", "조종 앱 만들기", "sw", 2)] };
  });
  return made.id as string;
});
console.log(JSON.stringify({ token, mine: await make("책상 로봇"), auto: await make("작은 로봇") }));
