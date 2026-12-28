// 지어낸 걷는 로봇(다리 센서 넷, 코드만 다른 꼬리 센서 둘, 조종기, 수신기)을 가진 사람을 만들어 둔다 (places.e2e.mjs가 부른다).
import path from "node:path";
import { pathToFileURL } from "node:url";

const forge = process.argv[2], lib = (name: string) => import(pathToFileURL(path.join(forge, "apps/web/lib", name)).href);
const { createUser } = await lib("users.ts"), { vaultFor, withVault } = await lib("vault.ts"), { createProject, mutateProject } = await lib("local-project-store.ts"), { emptyBoard } = await lib("board.ts"), { workflowFor } = await lib("workflow.ts"), { ensureBuildGuide } = await lib("build-guide/index.ts");
const { legsProject } = await import(pathToFileURL(path.join(forge, "tests/legs-fixture.ts")).href);
const { user, token } = await createUser("자리 이름 e2e", true);
const id = await withVault(vaultFor(token, user.id), async () => {
  const made = await createProject("걷는 로봇의 다리 각도를 재요", { projectName: "걷는 로봇", oneLiner: "걷는 로봇", reply: "", slotUpdates: [], tasks: [] }, "mock", [], { ownerId: user.id });
  await mutateProject(made.id, (p: Record<string, any>) => {
    const { ownerId, createdAt } = p, now = new Date().toISOString(); Object.assign(p, legsProject(), { id: made.id, ownerId, createdAt, name: "걷는 로봇", messages: [] }); delete p.scope;
    p.buildPlan = { track: "hardware", summary: "센서 여섯 대", board: { choice: "xiao", model: "XIAO ESP32C3", why: "작아요", alternatives: "" }, connection: { method: "solder", why: "바로 납땜해요" }, modules: [], structure: [], stages: [], prerequisites: [], cost: { totalKRW: 0, budgetKRW: null, verdict: "unknown", options: [], marginNote: "" }, setupItems: [], fabrication: { needs3DPrint: false, plan: "" }, risks: [], updatedAt: now };
    p.workflow = { ...workflowFor(p), phase: "workshop", activeAgents: ["hw"], circuitApprovedAt: createdAt, mockupApprovedAt: createdAt };
    p.board = { ...emptyBoard(), real: { now: null, availability: null, events: [], deliveries: p.build.blueprint.components.map((c: { ref: string; valueOrModel: string }) => ({ id: `d-${c.ref}`, label: c.valueOrModel, ref: c.ref, status: "arrived", orderedAt: now, updatedAt: now })) } };
    p.known = [{ id: "power-e2e", kind: "decided", topic: "전원 스위치", text: "커넥터로 빼기", via: "card", at: now }]; ensureBuildGuide(p);
  });
  return made.id as string;
});
console.log(JSON.stringify({ token, id }));
