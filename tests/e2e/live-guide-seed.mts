// 납땜하는 단계에 와 있는 프로젝트를 가진 사람을 하나 만들어 둔다 (live-guide.e2e.mjs가 서버를 켜기 전에 부른다).
// 저장 자리는 지금 폴더의 .data다. 시험용 임시 폴더에서 실행한다.
import path from "node:path";
import { pathToFileURL } from "node:url";

const forge = process.argv[2];
const lib = (name: string) => import(pathToFileURL(path.join(forge, "apps/web/lib", name)).href);
const { createUser } = await lib("users.ts"); const { vaultFor, withVault } = await lib("vault.ts");
const { createProject, mutateProject } = await lib("local-project-store.ts"); const { emptyBoard } = await lib("board.ts");
const { workflowFor } = await lib("workflow.ts"); const { deriveBuildGuide, ensureBuildGuide, recordStep } = await lib("build-guide/index.ts");
const { demoBandProject } = await lib("build-guide/demo.ts"); void deriveBuildGuide;
const { user, token } = await createUser("납땜 e2e", true);
const id = await withVault(vaultFor(token, user.id), async () => {
  const made = await createProject("허리를 굽히면 알려 주는 밴드", { projectName: "자세 밴드", oneLiner: "자세 밴드", reply: "", slotUpdates: [], tasks: [] }, "mock", [], { ownerId: user.id });
  await mutateProject(made.id, (p: Record<string, any>) => {
    const { ownerId, createdAt } = p, raw = demoBandProject();
    Object.assign(p, raw, { id: made.id, ownerId, createdAt, name: "자세 밴드", messages: [] }); delete p.scope; delete p.buildPlan;
    p.productForm = { source: "designed", body: "box", summary: "작은 상자", decisions: [], updatedAt: new Date().toISOString(), shape: [{ primitive: "box", name: "상자", size: [70, 34, 16], position: [0, 0, 0] }], features: [], ...p.productForm, internals: [{ ref: "U1", label: "보드", size: [17.8, 21, 5], position: [-15, 0, 2] }, { ref: "IMU1", label: "움직임 센서", size: [21.6, 16.1, 3], position: [14, 0, 2] }] };
    p.workflow = { ...workflowFor(p), phase: "workshop", activeAgents: ["hw"], circuitApprovedAt: createdAt, mockupApprovedAt: createdAt };
    const now = new Date().toISOString();
    p.board = { ...emptyBoard(), real: { now: null, availability: null, events: [], deliveries: p.build.blueprint.components.map((c: { ref: string; valueOrModel: string }) => ({ id: `d-${c.ref}`, label: c.valueOrModel, ref: c.ref, status: "arrived", orderedAt: now, updatedAt: now })) } };
    ensureBuildGuide(p);
    for (const s of p.buildGuide.guide.steps) { if (s.kind === "solder") break; p.buildGuide.state = recordStep(p.buildGuide, s.id, "done", "person"); }
  });
  return made.id as string;
});
console.log(JSON.stringify({ token, id }));
