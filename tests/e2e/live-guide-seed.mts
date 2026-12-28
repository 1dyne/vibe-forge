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
    Object.assign(p, raw, { id: made.id, ownerId, createdAt, name: "자세 밴드", messages: [] }); delete p.scope;
    // 같은 포드 일곱 대와, 코드만 다른 정강이 포드 두 대를 브레드보드 없이 바로 납땜한다. 센서의 AD0도 GND에 잇는다(한 구멍에 두 가닥)
    p.buildPlan = { track: "hardware", summary: "포드 아홉 대", board: { choice: "xiao", model: "XIAO ESP32C3", why: "작아요", alternatives: "" }, connection: { method: "solder", why: "바로 납땜해요" }, modules: [], structure: [], stages: [], prerequisites: [], cost: { totalKRW: 0, budgetKRW: null, verdict: "unknown", options: [], marginNote: "" }, setupItems: [], fabrication: { needs3DPrint: true, plan: "" }, risks: [], updatedAt: new Date().toISOString() };
    p.build = { ...p.build, blueprint: { ...p.build.blueprint, components: p.build.blueprint.components.filter((c: { ref: string }) => c.ref !== "DRV1"), nets: p.build.blueprint.nets.map((n: { name: string; members: string[] }) => ({ ...n, members: [...n.members.filter((m) => !m.startsWith("DRV1")), ...(n.name === "GND" ? ["IMU1.AD0"] : [])] })), units: [{ id: "pod", name: "포드", role: "각도 재기", board: "XIAO ESP32C3", boardRef: "U1", platform: "arduino", count: 7, instances: ["1", "2", "3", "4", "5", "6", "7"].map((n) => ({ id: n, label: `${n}번` })), refs: ["U1", "IMU1", "BT1"], firmware: { behavior: "각도를 보내요", pinAssignments: [], loopSteps: [] }, upload: { method: "usb_ide" } }] } };
    const twin = (m: string) => m.replace(/^(U|IMU|BT)1/, "$12"), b = p.build.blueprint, pod = b.units[0];
    b.nets = b.nets.map((n: { members: string[] }) => ({ ...n, members: n.members.filter((m) => /^(U1|IMU1|BT1)\./.test(m)) })).filter((n: { members: string[] }) => n.members.length > 1); b.components = b.components.filter((c: { ref: string }) => pod.refs.includes(c.ref));
    b.nets.push(...b.nets.map((n: { name: string; members: string[] }) => ({ ...n, name: `SHIN_${n.name}`, members: n.members.map(twin) }))); b.components.push(...b.components.map((c: { ref: string }) => ({ ...c, ref: twin(c.ref) })));
    b.units.push({ ...pod, id: "shin", name: "정강이 포드", role: "정강이 각도 재기", boardRef: "U2", count: 2, instances: pod.instances.slice(0, 2), refs: pod.refs.map(twin), firmware: { behavior: "정강이 각도를 보내요", pinAssignments: [], loopSteps: [] } });
    p.productForm = { source: "designed", body: "box", summary: "작은 상자", decisions: [], updatedAt: new Date().toISOString(), shape: [{ primitive: "box", name: "상자", size: [70, 34, 16], position: [0, 0, 0] }], features: [], ...p.productForm, internals: [{ ref: "U1", label: "보드", size: [17.8, 21, 5], position: [-15, 0, 2] }, { ref: "IMU1", label: "움직임 센서", size: [21.6, 16.1, 3], position: [14, 0, 2] }] };
    p.workflow = { ...workflowFor(p), phase: "workshop", activeAgents: ["hw"], circuitApprovedAt: createdAt, mockupApprovedAt: createdAt };
    const now = new Date().toISOString();
    p.board = { ...emptyBoard(), real: { now: null, availability: null, events: [], deliveries: p.build.blueprint.components.map((c: { ref: string; valueOrModel: string }) => ({ id: `d-${c.ref}`, label: c.valueOrModel, ref: c.ref, status: "arrived", orderedAt: now, updatedAt: now })) } };
    // 전원 끄는 법은 이미 정했다: 한 번만 묻는 카드라 여기서는 납땜 화면만 본다
    p.known = [...(p.known ?? []), { id: "power-e2e", kind: "decided", topic: "전원 스위치", text: "커넥터로 빼기", via: "card", at: now }];
    ensureBuildGuide(p);
    for (const s of p.buildGuide.guide.steps) { if (s.kind === "solder") break; p.buildGuide.state = recordStep(p.buildGuide, s.id, "done", "person"); }
  });
  return made.id as string;
});
console.log(JSON.stringify({ token, id }));
