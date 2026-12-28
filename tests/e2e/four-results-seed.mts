// 보드 열한 개짜리 설계를 조립하는 중인 사람을 하나 만든다 (four-results.e2e.mjs가 서버를 켜기 전에 부른다).
// 저장 자리는 지금 폴더의 .data다. 시험용 임시 폴더에서 실행한다.
import path from "node:path";
import { pathToFileURL } from "node:url";

const forge = process.argv[2], load = (file: string) => import(pathToFileURL(path.join(forge, file)).href), lib = (name: string) => load(`apps/web/lib/${name}`);
const { createUser } = await lib("users.ts"); const { vaultFor, withVault } = await lib("vault.ts"); const { createProject, mutateProject } = await lib("local-project-store.ts");
const { workflowFor } = await lib("workflow.ts"); const { emptyBoard } = await lib("board.ts"); const { ensureBuildGuide, recordStep } = await lib("build-guide/index.ts"); const { podProject } = await load("tests/pod-fixture.ts");
const { user, token } = await createUser("결과 넷 e2e", true);
const id = await withVault(vaultFor(token, user.id), async () => {
  const made = await createProject("자세 측정 세트", { projectName: "자세 측정 세트", oneLiner: "자세 측정 세트", reply: "", slotUpdates: [], tasks: [] }, "mock", [], { ownerId: user.id });
  await mutateProject(made.id, (p: Record<string, any>) => {
    const { ownerId, createdAt } = p, now = new Date().toISOString();
    Object.assign(p, podProject(), { id: made.id, ownerId, createdAt }); delete p.codeSpace; delete p.scope;
    p.messages = [
      { id: "m1", role: "user", channel: "main", text: "이제 뭐 해요?", createdAt: now },
      { id: "m2", role: "assistant", channel: "main", text: "수신기부터 켜 봐요. '펌웨어 · 수신기'에서 올려 주세요. 케이스는 '출력 파일'에서 받아요.", createdAt: now }
    ];
    p.workflow = { ...workflowFor(p), phase: "workshop", activeAgents: ["hw"], circuitApprovedAt: createdAt, mockupApprovedAt: createdAt };
    p.productForm = { source: "designed", body: "box", summary: "작은 상자", decisions: [], updatedAt: now, features: [], internals: [], answers: [], ...p.productForm };
    p.board = { ...emptyBoard(), real: { now: null, availability: null, events: [], deliveries: p.build.blueprint.components.map((c: { ref: string; valueOrModel: string }) => ({ id: `d-${c.ref}`, label: c.valueOrModel, ref: c.ref, status: "arrived", orderedAt: now, updatedAt: now })) } };
    ensureBuildGuide(p);
    for (const s of p.buildGuide.guide.steps) { if (s.kind === "flash") break; p.buildGuide.state = recordStep(p.buildGuide, s.id, "done", "person"); }
  });
  return made.id as string;
});
console.log(JSON.stringify({ token, id }));
