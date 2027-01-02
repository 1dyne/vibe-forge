// 상상하기의 '설계 중' 프로젝트(페달 발전 충전기)를 만든다: 기본 도형 스케치, 완성품 형태, 연결도 그림. whole-look.e2e.mjs가 서버를 켜기 전에 부른다.
// 도구(show_concept·set_product_form)를 그대로 불러 저장한다. AI는 부르지 않는다. 저장 자리는 지금 폴더의 .data다.
import path from "node:path";
import { pathToFileURL } from "node:url";
const forge = process.argv[2], lib = (name: string) => import(pathToFileURL(path.join(forge, "apps/web/lib", name)).href);
const { createUser } = await lib("users.ts"); const { vaultFor, withVault } = await lib("vault.ts"); const { createProject, mutateProject } = await lib("local-project-store.ts"); const { callTool } = await lib("mcp-tools.ts");
const { user, token } = await createUser("완성 모습 e2e", true);
const DIAGRAM = `<svg viewBox="0 0 640 300"><rect width="640" height="300" fill="#fff"/><g fill="#eef6f3" stroke="#3f8e7c" stroke-width="3"><rect x="20" y="110" width="120" height="80" rx="12"/><rect x="180" y="110" width="120" height="80" rx="12"/><rect x="340" y="110" width="120" height="80" rx="12"/><rect x="500" y="110" width="120" height="80" rx="12"/></g><g stroke="#26312e" stroke-width="4"><path d="M140 150h40M300 150h40M460 150h40"/></g><g font-size="20" text-anchor="middle" fill="#26312e"><text x="80" y="156">페달</text><text x="240" y="156">발전기</text><text x="400" y="156">충전 회로</text><text x="560" y="156">USB</text></g></svg>`;
const at = (name: string, primitive: string, size: number[], position: number[], color: string, rotation?: number[]) => ({ name, primitive, size, position, color, ...(rotation ? { rotation } : {}) });
const id = await withVault(vaultFor(token, user.id), async () => {
  const made = await createProject("페달을 밟아 휴대폰을 충전하는 기기", { projectName: "페달 발전 충전기", oneLiner: "페달을 밟아 휴대폰을 충전해요", reply: "", slotUpdates: [], tasks: [] }, "mock", [], { ownerId: user.id });
  const now = new Date().toISOString();
  await mutateProject(made.id, (p: Record<string, any>) => { p.buildStart = { startedAt: now }; p.designRun = { state: "running", left: ["회로"], at: now }; p.messages = [{ id: "m1", role: "user", channel: "main", text: "페달을 밟아 휴대폰을 충전하는 기기를 만들고 싶어요", createdAt: now }]; });
  const call = async (name: string, args: object) => { const r = await callTool(name, { projectId: made.id, ...args }, { user, dashboardUrl: "http://localhost" }); if (r.isError) throw new Error(`${name}: ${r.content[0].text}`); return r.content[0].text as string; };
  await call("show_concept", { title: "페달 충전기 모양", note: "치수는 어림이에요", parts: [
    at("받침", "box", [300, 220, 24], [0, 0, 0], "#4F8F83"), at("기둥", "cylinder", [50, 50, 190], [0, 0, 24], "#9AA5A1"), at("발전기", "cylinder", [90, 90, 60], [0, 0, 110], "#C98A4B", [90, 0, 0]),
    at("크랭크", "box", [16, 12, 150], [0, 66, 70], "#5F6F92"), at("왼 페달", "box", [90, 60, 18], [0, 100, 60], "#2B3136"), at("오른 페달", "box", [90, 60, 18], [0, -100, 205], "#2B3136"), at("휴대폰 거치대", "box", [80, 14, 130], [0, 0, 214], "#7C6FB8", [-20, 0, 0])
  ] });
  await call("set_product_form", { form: { summary: "책상 아래에 두고 페달을 밟아 휴대폰을 충전해요", material: "PLA", bodyFeel: "rigid", answers: [{ question: "두는 곳", answer: "책상 아래" }], shape: [{ name: "몸통", primitive: "box", size: [300, 180, 240], position: [0, 0, 0], color: "#9DD2C8" }], features: [], internals: [{ ref: "GEN1", label: "발전기", size: [60, 60, 50], position: [0, 0, 20], sizeBasis: "assumed" }] } });
  await call("show_concept", { title: "페달 충전기 연결도", svg: DIAGRAM });
  await mutateProject(made.id, (p: Record<string, any>) => { p.messages.push({ id: "m2", role: "assistant", channel: "main", text: "연결도를 작업대에 띄웠어요. 치수는 어림이에요.", createdAt: new Date().toISOString() }); });
  return made.id as string;
});
console.log(JSON.stringify({ token, id }));
