import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { callTool } from "../apps/web/lib/mcp-tools";
import { GET as fileGet } from "../apps/web/app/api/projects/[id]/filament/file/route";
import { POST as filamentPost } from "../apps/web/app/api/projects/[id]/filament/route";
import { GET as mineGet, POST as minePost } from "../apps/web/app/api/me/filaments/route";
import { BODY_EXAMPLES } from "../apps/web/lib/body/examples";
import { applyUse, mergeFilaments } from "../apps/web/lib/filament/service";
import { bodyLooks, filamentNudge, findFilament, NEUTRAL, pieceLook, readFilament, seeThrough, shownColor, tintForm, type Filament } from "../apps/web/lib/filament/filament";
import { arrangePlates, PLATE_EDGE, PLATE_GAP } from "../apps/web/lib/filament/plate";
import { filamentReport, reportText, withFilament } from "../apps/web/lib/filament/report";
import { getProject } from "../apps/web/lib/local-project-store";
import type { LocalProject } from "../apps/web/lib/project-types";
import { userSessionValue } from "../apps/web/lib/session";
import { printFact, type PrintFact } from "../apps/web/lib/shape/print-estimate";
import { projectShape } from "../apps/web/lib/shape/print-service";
import { analyzeUpload } from "../apps/web/lib/uploads/analyze";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { analyzeAndStart } from "./build-gate";

// 가진 필라멘트 → 조각마다의 색 → 색별 시간·무게·파일.

type J = Record<string, any>;
const ORIGIN = "http://localhost:3000";
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-filament-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json")); vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json")); vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock"); vi.stubEnv("SESSION_SECRET", "test-secret-for-filaments-0123456789"); vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

const fil = (id: string, material: string, colorName: string, more: Partial<Filament> = {}): Filament => ({ id, material, colorName, ...more });
const WHITE = fil("w", "PLA", "흰색", { gramsLeft: 300 }), CLEAR = fil("c", "PETG", "투명", { translucent: true });
const piece = (id: string, name: string, more: J = {}) => ({ id, name, print: { turn: [0, 0, 0] }, ...more });
const project = (pieces: J[], owned: Filament[], filaments?: J, more: J = {}): LocalProject => ({ id: "p", name: "불꽃 상자", bodyDesign: { pieces, parts: [], moves: [], touches: [], source: "", result: { pieces: [] } }, workflow: { profile: { ownedFilaments: owned } }, ...(filaments ? { filaments } : {}), ...more } as unknown as LocalProject);
const fact = (id: string, name: string, size: [number, number, number] = [40, 40, 20], count = 1): PrintFact => printFact({ id, bodyId: "body", name, source: "mesh", count, measure: { sizeMm: size, volumeMm3: size[0] * size[1] * size[2] * 0.3, areaMm2: 2 * (size[0] * size[1] + size[1] * size[2] + size[0] * size[2]), overhangMm3: 0 } as never });
const use = (map: Record<string, string>) => Object.fromEntries(Object.entries(map).map(([k, v]) => [k, { filamentId: v, by: "agent", at: "" }]));

describe("가진 필라멘트", () => {
  it("모르는 재질과 색도 그대로 둔다", () => {
    const list = mergeFilaments([], [{ material: "우드 PLA+", colorName: "호두", gramsLeft: 120 }, { material: "이상한재질", colorName: "안개빛" }]);
    expect(list.map((f) => [f.material, f.colorName])).toEqual([["우드 PLA+", "호두"], ["이상한재질", "안개빛"]]); expect(list[1].gramsLeft).toBeNull();
    expect(shownColor(list[1])).toMatchObject({ hex: NEUTRAL, known: false });
  });
  it("같은 필라멘트를 다시 말하면 그 줄을 고치고, 보내지 않은 칸은 남긴다", () => {
    const one = mergeFilaments([], [{ material: "PLA", colorName: "흰색", diameterMm: 1.75, gramsLeft: 500 }]), two = mergeFilaments(one, [{ material: "pla", colorName: "흰색", gramsLeft: 200 }]);
    expect(two).toHaveLength(1); expect(two[0]).toMatchObject({ id: one[0].id, diameterMm: 1.75, gramsLeft: 200 });
    expect(mergeFilaments(two, [], [one[0].id])).toEqual([]);
  });
  it("이름으로 찾고, 여럿이면 가장 많이 남은 것", () => {
    const list = [fil("a", "PLA", "흰색", { gramsLeft: 20 }), fil("b", "PLA", "흰색", { gramsLeft: 400 })].map((f) => ({ ...f, owned: true }));
    expect(findFilament(list, "흰색 PLA")).toMatchObject({ found: { id: "b" }, many: 2 }); expect(findFilament(list, "PLA 흰색").found!.id).toBe("b"); expect(findFilament(list, "검정 PLA").found).toBeNull();
    expect(readFilament("빨간 PETG")).toEqual({ material: "PETG", colorName: "빨간" }); expect(readFilament("형광 연두")).toEqual({ material: "", colorName: "형광 연두" });
  });
  it("불투명은 투명이 아니다", () => { expect(seeThrough(fil("x", "PLA", "불투명 흰색"))).toBe(false); expect(seeThrough(fil("x", "PETG", "반투명"))).toBe(true); });
});

describe("물어볼 차례와 색", () => {
  const cap = piece("cap", "뚜껑");
  it("뽑을 것이 있고 확인 전이면 묻는다. 있으면 읽어 준다", () => {
    expect(filamentNudge(project([cap], []))).toContain("가진 필라멘트"); expect(filamentNudge(project([cap], [WHITE]))).toContain("흰색 PLA (300g 남음)");
    expect(filamentNudge(project([cap], [], { asked: { state: "unknown", at: "" }, use: {} }))).toBe(""); expect(filamentNudge({} as LocalProject)).toBe("");
  });
  it("필라멘트가 없는 프로젝트는 예전 색, 모름이면 회색, 정하면 그 색", () => {
    expect(pieceLook(project([cap], []), "body:cap")).toBeNull(); expect(pieceLook(project([cap], [], { asked: { state: "unknown", at: "" }, use: {} }), "body:cap")).toMatchObject({ hex: NEUTRAL, neutral: true });
    expect(pieceLook(project([cap], [CLEAR], { use: use({ "body:cap": "c" }) }), "body:cap")).toMatchObject({ clear: true, neutral: false });
  });
  it("하우징은 부위 전체에 정하고, 한 조각만 따로 바꿀 수 있다", () => {
    const p = project([], [WHITE, CLEAR], undefined, { bodyDesign: undefined, housing: { regions: [{ id: "case", name: "케이스", shapeRefs: [0], method: "print_fdm" }] } });
    applyUse(p, [{ piece: "case", filament: "흰색 PLA" }], "agent"); applyUse(p, [{ piece: "housing:case:lid", filament: "c" }], "person");
    const facts = [{ ...fact("housing:case:body", "케이스 몸통"), bodyId: "b" }, { ...fact("housing:case:lid", "케이스 뚜껑"), bodyId: "b" }];
    expect(bodyLooks(p, [{ id: "b" }], facts)).toMatchObject({ b: { hex: shownColor(WHITE).hex, clear: false, lid: { clear: true } } });
    const form = { shape: [{ color: "#111111" }, { color: "#222222" }] }, made = tintForm(p, form); expect(made.shape.map((x) => x.color)).toEqual([shownColor(WHITE).hex, "#222222"]); expect(tintForm(p, form)).toBe(made);
    applyUse(p, [{ piece: "housing:case:lid", filament: null }], "person"); expect(filamentReport(p, facts, null).groups.map((g) => g.title)).toEqual(["흰색 PLA", "색 미정"]);
    expect(filamentReport(p, facts, null).findings.some((f) => f.code === "gone")).toBe(false);
    applyUse(p, [{ piece: "case", filament: "c" }], "agent"); expect(filamentReport(p, facts, null).groups).toHaveLength(1);
  });
  it("가진 것에 없는 색은 살 것으로 적고, 쓰지 않게 되면 지운다", () => {
    const p = project([cap], [WHITE]), said = applyUse(p, [{ piece: "cap", filament: "빨간 PETG" }], "agent");
    expect(said.join()).toContain("살 것"); expect(p.filaments!.toBuy).toHaveLength(1); expect(p.workflow!.profile.ownedFilaments).toHaveLength(1);
    expect(filamentReport(p, [fact("body:cap", "뚜껑")], null).findings.map((f) => f.code)).toContain("to-buy");
    applyUse(p, [{ piece: "뚜껑", filament: "w" }], "person"); expect(p.filaments!.toBuy).toBeUndefined();
  });
});

describe("색별 시간과 무게", () => {
  const pieces = [piece("a", "몸통"), piece("b", "뚜껑"), piece("f", "불꽃", { material: "빛이 비치는 반투명" })], facts = [fact("body:a", "몸통", [80, 60, 40]), fact("body:b", "뚜껑"), fact("body:f", "불꽃")];
  it("필라멘트를 정하지 않으면 값이 그대로다", () => { const p = project(pieces, []); for (const f of facts) expect(withFilament(p, f)).toEqual(f); });
  it("색마다 더하고, 바꾸는 횟수를 센다", () => {
    const p = project(pieces, [WHITE, CLEAR], { use: use({ "body:a": "w", "body:b": "w", "body:f": "c" }) }), made = facts.map((f) => withFilament(p, f)), r = filamentReport(p, made, null);
    expect(r.groups.map((g) => [g.title, g.pieceCount])).toEqual([["흰색 PLA", 2], ["투명 PETG", 1]]); expect(r.swaps).toBe(1);
    expect(r.groups[0].minutes.mid).toBeCloseTo(facts[0].minutes.mid + facts[1].minutes.mid, 0); expect(r.minutes.mid).toBeCloseTo(r.groups[0].minutes.mid + r.groups[1].minutes.mid, 0);
    expect(made[2].grams.mid).toBeGreaterThan(facts[2].grams.mid); expect(r.findings).toEqual([]); expect(reportText(p, r)).toContain("흰색 PLA · 2조각");
  });
  it("TPU는 더 걸리고, 빠른 프린터는 덜 걸린다", () => {
    const tpu = fil("t", "TPU 95A", "검정"), slow = withFilament(project(pieces, [tpu], { use: use({ "body:a": "t" }) }), facts[0]), quick = withFilament(project(pieces, [WHITE], { use: use({ "body:a": "w" }), fast: true }), facts[0]);
    expect(slow.minutes.mid).toBeGreaterThan(facts[0].minutes.mid * 1.4); expect(quick.minutes.mid).toBe(facts[0].fastMinutes);
  });
  it("안 맞는 배정과 모자란 양을 말하되 막지 않는다", () => {
    const black = fil("k", "PLA", "검정", { gramsLeft: 5 }), p = project([...pieces.slice(0, 2), piece("f", "불꽃", { material: "투명" }), piece("s", "걸쇠"), piece("g", "말랑 받침", { material: "고무처럼" })], [black], { use: use({ "body:a": "k", "body:f": "k", "body:s": "k", "body:g": "k" }) });
    const codes = filamentReport(p, [...facts, fact("body:s", "걸쇠"), fact("body:g", "말랑 받침")], null).findings.map((f) => f.code);
    for (const c of ["opaque-light", "stiff-flex", "rigid-soft", "grams"]) expect(codes).toContain(c);
    const strange = project(pieces, [fil("z", "무지개실", "은하")], { use: use({ "body:a": "z" }) }); expect(filamentReport(strange, [facts[0]], null).guessed).toEqual(["무지개실"]);
  });
  it("예약 시간에 맞춰 색이 바뀌는 데서 나눈다", () => {
    const p = project(pieces, [WHITE, CLEAR], { use: use({ "body:a": "w", "body:b": "w", "body:f": "c" }), slotMinutes: 1 }), whole = filamentReport(p, facts, null);
    const slot = Math.ceil(whole.groups[0].minutes.high) + 1, r = filamentReport({ ...p, filaments: { ...p.filaments!, slotMinutes: slot } }, facts, null);
    expect(whole.visits.every((v) => v.tooLong)).toBe(true); expect(r.groups[0].slot).toBe("in"); expect(r.visits.every((v) => v.minutes <= slot)).toBe(true); expect(r.visits.flatMap((v) => v.items.flatMap((i) => i.names)).sort()).toEqual(["몸통", "뚜껑", "불꽃"].sort());
  });
});

describe("판에 늘어놓기", () => {
  it("겹치지 않고 판 안에 있다. 넘치면 판을 더한다", () => {
    const plan = arrangePlates([{ id: "a", name: "a", count: 7, sizeMm: [90, 60, 10] }, { id: "b", name: "b", count: 5, sizeMm: [30, 100, 10] }, { id: "big", name: "큰 것", count: 1, sizeMm: [300, 300, 10] }], [220, 220, 250]);
    expect(plan.plates.length).toBeGreaterThan(1); expect(plan.plates.flat()).toHaveLength(12); expect(plan.left).toEqual([{ id: "big", name: "큰 것", fit: "no" }]);
    for (const items of plan.plates) for (const [i, a] of items.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(PLATE_EDGE); expect(a.x + a.w).toBeLessThanOrEqual(220 - PLATE_EDGE); expect(a.y + a.d).toBeLessThanOrEqual(220 - PLATE_EDGE);
      for (const b of items.slice(i + 1)) expect(a.x + a.w + PLATE_GAP <= b.x || b.x + b.w + PLATE_GAP <= a.x || a.y + a.d + PLATE_GAP <= b.y || b.y + b.d + PLATE_GAP <= a.y).toBe(true);
    }
  });
});

describe("도구와 화면이 부르는 길", () => {
  async function start() {
    const { user, token } = await createUser(`실-${Math.random().toString(36).slice(2, 8)}`, false), context = { user, dashboardUrl: "https://forge.example/" }, vault = vaultFor(token, user.id), cookie = "dalgeurak_session=" + userSessionValue(token);
    const call = async (tool: string, args: J) => { const r = await withVault(vault, () => callTool(tool, args, context)); return { error: !!r.isError, text: r.content?.[0]?.text ?? "", data: r.structuredContent as J }; };
    const create = async (name: string) => { const made = await call("create_project", { idea: "뚜껑을 열면 켜지는 작은 불꽃 상자를 만들고 싶어요.", plan: { projectName: name, oneLiner: "뚜껑을 열면 켜지는 상자", reply: "같이 정해 봐요.", slotUpdates: [], tasks: [] } }); expect(made.error, made.text).toBe(false); const id = made.data.id as string; await analyzeAndStart(token, id, (t, a) => withVault(vault, () => callTool(t, a, context))); return id; };
    const read = async (id: string) => (await withVault(vault, () => getProject(id)))!;
    const req = (url: string, body?: J) => new NextRequest(`${ORIGIN}${url}`, { ...(body ? { method: "POST", body: JSON.stringify(body) } : {}), headers: { cookie, origin: ORIGIN, "content-type": "application/json" } });
    const file = async (id: string, q: string) => { const r = await fileGet(req(`/api/projects/${id}/filament/file?${q}`), { params: Promise.resolve({ id }) }); return { status: r.status, name: decodeURIComponent(/filename\*=UTF-8''(.*)$/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? ""), bytes: new Uint8Array(await r.arrayBuffer()) }; };
    const post = async (id: string, body: J) => { const r = await filamentPost(req(`/api/projects/${id}/filament`, body), { params: Promise.resolve({ id }) }); return { status: r.status, body: await r.json() as J }; };
    const mine = async (body?: J) => { const r = await (body ? minePost(req("/api/me/filaments", body)) : mineGet(req("/api/me/filaments"))); return { status: r.status, body: await r.json() as J }; };
    return { call, create, read, file, post, mine };
  }
  it("묻기 → 적기 → 조각에 정하기 → 색별 파일", async () => {
    const s = await start(), id = await s.create("불꽃 / 상자"), { title: _t, shows: _s, ...lid } = BODY_EXAMPLES.flip_lid;
    const saved = await s.call("set_body_shapes", { projectId: id, ...lid }); expect(saved.error, saved.text).toBe(false); expect(JSON.stringify(saved)).toContain("가진 필라멘트(재질·색·굵기");
    const before = await withoutVault(s, id);
    const own = await s.call("set_filaments", { projectId: id, owned: [{ material: "PLA", colorName: "흰색", diameterMm: 1.75, gramsLeft: 400 }, { material: "PETG", colorName: "반투명 주황", hex: "#ff9a3c", translucent: true }] });
    expect(own.error, own.text).toBe(false); expect(own.text).toContain("맞는지 물은 뒤"); expect((await s.read(id)).filaments?.asked ?? null).toBeNull();
    // 조각 도구로도, 필라멘트 도구로도 정한다. 설계에는 남기지 않는다
    const again = await s.call("set_body_shapes", { projectId: id, pieces: lid.pieces.map((p) => ({ ...p, filament: p.id === "flame" ? "반투명 주황 PETG" : "흰색 PLA" })) }); expect(again.error, again.text).toBe(false);
    const p = await s.read(id); expect(JSON.stringify(p.bodyDesign!.pieces)).not.toContain("filament"); expect(Object.keys(p.filaments!.use).sort()).toEqual(["body:body_back", "body:body_front", "body:cap", "body:flame"]);
    const done = await s.call("set_filaments", { projectId: id, asked: "known", slotMinutes: 180 }); expect(done.text).toContain("흰색 PLA · 3조각"); expect(done.text).toContain("색 교체 1번"); expect(done.text).toContain("예약 3시간씩");
    const facts = await s.call("get_print_facts", { projectId: id }); expect(facts.text).toContain("색별 출력"); expect(facts.data.colors.groups).toHaveLength(2);
    const got = await s.call("get_project", { projectId: id }); expect(got.error, got.text).toBe(false); expect(JSON.stringify(got)).toMatch(/asked\W+known/);
    // 파일: 판 하나(3MF)와 조각 하나(STL)
    const list = p.workflow!.profile.ownedFilaments!, white = list.find((f) => f.material === "PLA")!, plate = await s.file(id, `color=${white.id}&plate=1`);
    expect(plate.status).toBe(200); expect(plate.name).toBe("불꽃 - 상자-흰색 PLA-판.3mf");
    const read = analyzeUpload(plate.name, plate.bytes); expect(read.mesh, JSON.stringify(read)).toBeTruthy(); expect(read.measure!.sizeMm[0]).toBeLessThan(210);
    const want = before.facts.filter((f) => f.id !== "body:flame").reduce((n, f) => n + f.volumeMm3, 0); expect(Math.abs(read.measure!.volumeMm3! - want) / want).toBeLessThan(0.01);
    const cap = await s.file(id, "piece=body%3Acap"); expect(cap.status).toBe(200); expect(cap.name).toBe("불꽃 - 상자-흰색 PLA-뚜껑.stl");
    expect((await s.file(id, "color=none&plate=1")).status).toBe(404);
  }, 90_000);
  it("가진 필라멘트는 다음 프로젝트에도 이어지고, 확인은 프로젝트마다 한다", async () => {
    const s = await start(), first = await s.create("하나"); await s.call("set_filaments", { projectId: first, owned: [{ material: "TPU", colorName: "검정" }], asked: "known" });
    const second = await s.create("둘"), { title: _t, shows: _s, ...lid } = BODY_EXAMPLES.flip_lid; await s.call("set_body_shapes", { projectId: second, ...lid });
    const got = await s.call("get_project", { projectId: second }); expect(JSON.stringify(got)).toContain("검정 TPU"); expect(JSON.stringify(got)).toContain("이 프로젝트에 쓸지");
    // 화면에서 더하고 지운다
    const added = await s.mine({ save: { material: "PLA", colorName: "민트" } }); expect(added.body.filaments).toHaveLength(2); expect((await s.read(second)).workflow!.profile.ownedFilaments).toHaveLength(2);
    expect((await s.mine({ save: { gramsLeft: 3 } })).status).toBe(400); expect((await s.mine({ remove: added.body.filaments[0].id })).body.filaments).toHaveLength(1); expect((await s.mine()).body.filaments[0].colorName).toBe("민트");
    const picked = await s.post(second, { use: [{ piece: "body:cap", filament: added.body.filaments[1].id }], slotMinutes: 120 }); expect(picked.status).toBe(200); expect(picked.body.filaments).toMatchObject({ slotMinutes: 120, use: { "body:cap": { by: "person" } } });
    expect((await s.post(second, { slotMinutes: 1 })).status).toBe(400);
    // 필라멘트를 모르는 체크리스트 저장이 목록을 지우지 않는다
    const list = await s.call("set_maker_profile", { projectId: second, coreBehavior: "뚜껑을 열면 켜진다", tools: ["자"], toolsConfirmed: true, firmwareExperience: "none" }); expect(list.error, list.text).toBe(false); expect((await s.mine()).body.filaments).toHaveLength(1); expect((await s.read(second)).workflow!.profile.ownedFilaments).toHaveLength(1);
    const none = await s.post(second, { asked: "unknown" }); expect(none.body.filaments.asked.state).toBe("unknown");
  }, 60_000);
  it("하우징 계획의 부위에도 정하고, 색별 판을 받는다", async () => {
    const s = await start(), id = await s.create("표시등 상자");
    const box = (name: string, z: number, h: number) => ({ name, primitive: "box", size: [50, 40, h], position: [0, 0, z] });
    const form = await s.call("set_product_form", { projectId: id, form: { summary: "책상 위에 두는 작은 표시등 상자예요.", bodyFeel: "rigid", answers: [{ question: "몸의 느낌은요?", answer: "딱딱한 상자요." }], shape: [box("몸통", 0, 24), box("뚜껑", 24, 2)], features: [{ name: "USB 구멍", kind: "port", facing: "back", position: [0, -10, 4], size: [9, 4], linkedRef: "U1" }], internals: [{ ref: "U1", label: "보드", size: [30, 20, 5], position: [0, 0, 2], sizeBasis: "measured" }], material: "플라스틱" } }); expect(form.error, form.text).toBe(false);
    const region = (o: J) => ({ role: "부품을 담아요", method: "print_fdm", why: "프린터를 쓸 수 있어요", material: { name: "PLA", thicknessMm: 2 }, toleranceMm: 0.3, outputs: [], process: ["바닥을 아래로 놓고 서포트 없이 뽑아요"], costKRW: 3000, timeHours: null, ...o });
    const plan = await s.call("set_housing_plan", { projectId: id, plan: { summary: "몸통과 뚜껑으로 나눠요.", environment: { indoorOutdoor: "indoor", water: "none", heatSources: [], skinContact: false, childUse: false }, assemblyOrder: [], regions: [
      region({ id: "main", name: "몸통", shapeRefs: [0], join: [{ to: "lid", method: "screw", detail: "M2×6 나사 4개" }], access: { purpose: "debug", how: "뒷면 USB 구멍" }, filament: "검정 PLA" }), region({ id: "lid", name: "뚜껑", shapeRefs: [1], join: [{ to: "main", method: "screw", detail: "M2×6 나사 4개" }], filament: "흰색 PLA" })] } });
    expect(plan.error, plan.text).toBe(false);
    const p = await s.read(id); expect(p.housing!.regions.some((r) => "filament" in r)).toBe(false); expect(Object.keys(p.filaments!.use)).toEqual(["housing:main", "housing:lid"]); expect(p.filaments!.toBuy).toHaveLength(2);
    const facts = await s.call("get_print_facts", { projectId: id }), groups = facts.data.colors.groups as J[]; expect(groups.length, facts.text).toBeGreaterThan(0); expect(groups.every((g) => g.filament), facts.text).toBe(true);
    const plate = await s.file(id, `color=${groups[0].key}&plate=1`); expect(plate.status, new TextDecoder().decode(plate.bytes.slice(0, 400))).toBe(200); expect(analyzeUpload(plate.name, plate.bytes).mesh).toBeTruthy();
    // 대장이 넘긴 파일을 부위에 이으면, 달그락이 만든 도형 대신 그 파일이 그 색의 조각이 된다
    const tri = (await projectShape(await s.read(id))).facts.length, cap = await s.file(id, `piece=${encodeURIComponent(groups[0].pieces[0].id)}`); expect(tri).toBeGreaterThan(0);
    const put = await s.call("put_project_file", { projectId: id, filename: "top.stl", what: "뚜껑", regionId: "lid", base64: Buffer.from(cap.bytes).toString("base64") }); expect(put.error, put.text).toBe(false);
    const after = await s.call("get_print_facts", { projectId: id }), top = (after.data.colors.groups as J[]).find((g) => g.title === "흰색 PLA")!; expect(top, after.text).toBeTruthy(); expect(top.pieces[0]).toMatchObject({ name: "뚜껑", file: true }); expect(top.pieces[0].id).toContain("housing:lid:file-");
    await s.call("set_filaments", { projectId: id, use: [{ piece: "top.stl", filament: "투명 PETG" }] }); expect(filamentReport(await s.read(id), (await projectShape(await s.read(id))).facts, null).groups.map((g) => g.title)).toContain("투명 PETG");
  }, 60_000);
  const withoutVault = async (s: Awaited<ReturnType<typeof start>>, id: string) => projectShape(await s.read(id));
});
