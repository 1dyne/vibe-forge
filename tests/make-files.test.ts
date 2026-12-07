import { describe, expect, it } from "vitest";
import { analyzeMesh, parseStl } from "@dalgeurak/print-check";
import { checkHousing, finalizeHousing, generatedKinds, housingFiles, moldPlanMd } from "../apps/web/lib/housing";
import { castVolumeMm3, moldSpec, proposeSplit, shellSpec, solidFiles } from "../apps/web/lib/housing-make";
import { buildRegion, buildTray, SolidError } from "../apps/web/lib/housing-solid";
import { netSvg, pdfPages, unfoldNet } from "../apps/web/lib/housing-unfold";
import { netPdf, unfoldFile } from "../apps/web/lib/housing-unfold-pdf";
import { workbenchItems } from "../apps/web/lib/workbench";
import type { HousingPlan, HousingRegion, LocalProject, ProductForm } from "../apps/web/lib/project-types";

// 만들 파일을 실제로 낸다: 두 쪽 주형 틀, 여러 모양의 전개도, 속 빈 두 쪽 껍데기.
// 여기서 보는 것은 "파일이 닫힌 덩어리로 나오고 값이 맞는가"까지다. 실제로 뽑거나 부어 본 것이 아니다.

const form: ProductForm = {
  summary: "말랑한 손목 케이스와 캐릭터", answers: [{ question: "크기", answer: "손바닥" }],
  shape: [
    { name: "케이스", primitive: "box", size: [60, 40, 24], position: [0, 0, 0] },
    { name: "통", primitive: "cylinder", size: [40, 40, 50], position: [100, 0, 0] },
    { name: "머리", primitive: "sphere", size: [70, 70, 70], position: [200, 0, 0] },
    { name: "모자", primitive: "cone", size: [40, 40, 40], position: [300, 0, 0] }
  ],
  features: [{ name: "충전 구멍", kind: "port", facing: "front", position: [10, -20, 8], size: [10, 4] }, { name: "단추", kind: "button", facing: "top", position: [-10, 5, 24], size: [8, 8] }],
  internals: [{ ref: "U1", label: "보드", size: [30, 20, 5], position: [0, 0, 3] }, { ref: "BAT1", label: "전지", size: [30, 20, 6], position: [200, 0, 20] }],
  material: "실리콘", updatedAt: ""
};
const region = (o: Partial<HousingRegion>): HousingRegion => ({ id: "case", name: "케이스", role: "부품을 감싼다", shapeRefs: [0], method: "soft_cast", why: "말랑해야 해서", material: { name: "실리콘 쇼어 20A", thicknessMm: 2 }, join: [], toleranceMm: 0.3, outputs: [], process: ["틀 뽑기", "섞어 붓기", "굳히고 빼기"], costKRW: null, timeHours: null, feasible: "unknown", ...o });
const projectWith = (regions: HousingRegion[], extra: Partial<LocalProject> = {}): LocalProject => ({ id: "p1", name: "말랑이", tasks: [], productForm: form, housing: { summary: "s", regions, environment: { indoorOutdoor: "indoor", water: "none", heatSources: [], skinContact: false, childUse: false }, assemblyOrder: [], totals: { costKRW: null, timeHours: null, partial: true }, risks: [], updatedAt: "" } as HousingPlan, ...extra }) as unknown as LocalProject;
const meshOf = (stl: Uint8Array) => { const r = parseStl(stl); if (!r.ok) throw new Error(r.error); const m = analyzeMesh(r.mesh); return { ...m, watertight: m.openEdges === 0 && m.nonManifoldEdges === 0 && m.inconsistentEdges === 0 }; };

describe("두 쪽으로 갈라지는 주형 틀 (스펙 1)", () => {
  it("상자 모양 말랑한 주형: 틀 왼쪽·오른쪽·밑판과 속심이 닫힌 덩어리로 나오고, 부을 양은 속 빈 모양으로 잰다", async () => {
    const r = region({});
    const built = await buildRegion(projectWith([r]), "case");
    expect(built?.kind).toBe("mold");
    if (built?.kind !== "mold") return;
    expect(built.pieces.map((p) => p.piece)).toEqual(["mold-a", "mold-b", "mold-core"]);
    for (const p of built.pieces) { const m = meshOf(p.stl); expect(m.watertight, p.label).toBe(true); expect(p.volumeMm3).toBeGreaterThan(1000); expect(p.triangles).toBeGreaterThan(12); }
    // 속 빈 그릇의 부피: 겉 60×40×24 − 속 56×36×22
    const hollow = 60 * 40 * 24 - 56 * 36 * 22;
    expect(built.hollow).toBe(true);
    expect(built.castMm3).toBeCloseTo(hollow, -1);
    expect(built.castMl).toBe(Math.ceil((built.castMm3 / 1000) * 1.1));
    // 계획 글의 어림과 서버가 잰 값이 같은 계산이다
    expect(castVolumeMm3(r, form).mm3).toBeCloseTo(hollow, 5);
    // 두 쪽 틀을 합치면: 바깥 상자 − 겉모양 − 붓는 구멍·공기 구멍 (+핀, −핀 구멍)
    const block = 80 * 60 * 34 - 60 * 40 * 24;
    const halves = built.pieces[0].volumeMm3 + built.pieces[1].volumeMm3;
    expect(halves).toBeLessThan(block); expect(halves).toBeGreaterThan(block * 0.9);
    // 메시 검사를 틀에도 돌렸다 (결과가 있거나, 건너뛴 이유가 있다)
    expect(built.pieces.every((p) => Array.isArray(p.findings) && Array.isArray(p.skipped))).toBe(true);
    expect(built.spec.pourMm).toBe(8); expect(built.spec.ventMm).toBe(2); expect(built.spec.pinMm).toBe(5);
  });

  it("값이 없으면 지어내지 않는다: 기울기와 핀 여유는 묻는 자리로 남고, 딱딱한 레진의 속심은 기울기 없이 만들지 않는다", async () => {
    const soft = moldSpec(region({ toleranceMm: null }), form, null);
    expect(soft.draftDeg).toBe(0); expect(soft.pinClearanceMm).toBeNull();
    expect(soft.questions.join(" ")).toContain("빼기 기울기"); expect(soft.questions.join(" ")).toContain("핀 없이");
    expect(soft.blocked).toBeNull();
    const hard = region({ method: "resin_cast", material: { name: "에폭시", thicknessMm: 2 } });
    expect(moldSpec(hard, form, 0.3).blocked).toContain("빼기 기울기");
    expect(solidFiles(hard, form, 0.3).files).toEqual([]);
    await expect(buildRegion(projectWith([hard]), "case")).rejects.toBeInstanceOf(SolidError);
    // 기울기를 정하면 만들어지고, 속심 아래쪽이 좁아져 부을 양이 늘어난다
    const drafted = await buildRegion(projectWith([{ ...hard, mold: { draftDeg: 3 } }]), "case");
    expect(drafted?.kind === "mold" && drafted.castMm3).toBeGreaterThan(60 * 40 * 24 - 56 * 36 * 22);
    // 벽 두께가 없는 레진 주형: 꽉 찬 모양의 틀(속심 없음)과 묻는 자리
    const solid = moldSpec(region({ method: "resin_cast", material: { name: "에폭시", thicknessMm: null } }), form, 0.3);
    expect(solid.cores.every((c) => c.kind === "none")).toBe(true); expect(solid.questions.join(" ")).toContain("벽 두께");
    // 핀 여유가 없으면 핀 없이 만든다
    const noPin = await buildRegion(projectWith([region({ toleranceMm: null })]), "case");
    expect(noPin?.kind === "mold" && noPin.pieces.length).toBe(3);
  });

  it("원기둥·공 모양도 틀이 나온다. 공은 말랑한 재료에서만 안 부품이 지나갈 입구를 두고 속을 비운다", async () => {
    const tube = await buildRegion(projectWith([region({ id: "tube", name: "통", shapeRefs: [1] })]), "tube");
    expect(tube?.kind === "mold" && tube.hollow).toBe(true);
    if (tube?.kind === "mold") { expect(tube.castMm3).toBeCloseTo(Math.PI * (20 * 20 * 50 - 18 * 18 * 48), -3); for (const p of tube.pieces) expect(meshOf(p.stl).watertight).toBe(true); }
    const head = region({ id: "head", name: "머리", shapeRefs: [2] });
    const spec = moldSpec(head, form, 0.3);
    expect(spec.cores[0].kind).toBe("neck");
    // 입구: 전지(30×20×6)의 가장 좁은 단면 대각선의 반 + 여유
    expect(spec.cores[0].neckRadiusMm).toBeCloseTo(Math.hypot(6, 20) / 2 + 0.3, 5);
    const ball = await buildRegion(projectWith([head]), "head");
    expect(ball?.kind === "mold" && ball.hollow).toBe(true);
    if (ball?.kind === "mold") for (const p of ball.pieces) expect(meshOf(p.stl).watertight).toBe(true);
    // 딱딱한 레진의 공은 속을 채워 붓는다고 말한다
    expect(moldSpec({ ...head, method: "resin_cast" }, form, 0.3).notes.join(" ")).toContain("빠지지 않아요");
  });

  it("작업대에 틀 파일이 올라오고, 계획 글의 양이 속 빈 모양으로 바뀐다", () => {
    const r = region({});
    const project = projectWith([r]);
    expect(generatedKinds("soft_cast")).toEqual(["stl", "mold_plan", "mold_stl"]);
    const files = housingFiles(project);
    expect(files.map((f) => f.id)).toEqual(["housing:case:stl", "housing:case:mold", "housing:case:mold-a", "housing:case:mold-b", "housing:case:mold-core"]);
    expect(files.filter((f) => f.generate).map((f) => f.kind)).toEqual(["mold_stl", "mold_stl", "mold_stl"]);
    expect(workbenchItems(project, { files: true }).find((i) => i.id === "housing:case:mold-a")?.generate).toEqual({ kind: "housing-solid", regionId: "case", piece: "mold-a" });
    const md = moldPlanMd(r, form, 0.3)!;
    const ml = Math.ceil(((60 * 40 * 24 - 56 * 36 * 22) / 1000) * 1.1);
    expect(md).toContain(`말랑한 재료 양 (속 빈 모양, 여유 10% 포함) | 약 ${ml} ml`);
    expect(md).toContain("틀 파일"); expect(md).toContain("빼기 기울기"); expect(md).not.toContain("만들어 주지 못하는 것");
    const saved = finalizeHousing({ ...project.housing!, regions: [region({ toleranceMm: null })] }, project, []);
    const out = saved.regions[0].outputs.find((o) => o.kind === "mold_stl")!;
    expect(out.status).toBe("ready"); expect(out.note).toContain("정할 것");
    const hard = finalizeHousing({ ...project.housing!, regions: [region({ method: "resin_cast" })] }, project, []);
    expect(hard.regions[0].outputs.find((o) => o.kind === "mold_stl")).toMatchObject({ status: "todo" });
    expect(checkHousing({ ...project.housing!, regions: [r] }, project).warnings.join(" ")).not.toContain("만들어 주지 못해요");
  });
});

describe("전개도: 상자 말고도, 얇은 시트와 두꺼운 판을 다르게 (스펙 2)", () => {
  const sheet = (o: Partial<HousingRegion> = {}) => region({ id: "wrap", name: "감싸개", method: "pp_sheet", material: { name: "PP", thicknessMm: 0.75 }, toleranceMm: null, ...o });

  it("각진 상자, 둥근 모서리 상자, 감는 통, 띠, 따로 떨어진 뚜껑을 낸다", () => {
    const box = unfoldNet(sheet(), form).net!;
    expect(box.style).toBe("box"); expect(box.lid).toBe("attached");
    const lidApart = unfoldNet(sheet({ unfold: { lid: "separate" } }), form).net!;
    expect(lidApart.lid).toBe("separate");
    expect(lidApart.cut.length).toBeGreaterThan(unfoldNet(sheet({ unfold: { lid: "none" } }), form).net!.cut.length);
    const rounded = unfoldNet(sheet({ unfold: { style: "rounded_box", cornerRadiusMm: 6 } }), form).net!;
    expect(rounded.style).toBe("rounded_box"); expect(rounded.zones.length).toBeGreaterThanOrEqual(4);
    // 띠 길이 = 곧은 변 + 둥근 모서리 네 개(원 한 바퀴): 2(60−12) + 2(40−12) + 2π·6
    expect(rounded.notesKo.join(" ")).toContain((2 * 48 + 2 * 28 + 2 * Math.PI * 6).toFixed(1));
    const tube = unfoldNet(sheet({ shapeRefs: [1] }), form).net!;
    expect(tube.style).toBe("wrap"); expect(tube.notesKo.join(" ")).toContain((Math.PI * 40).toFixed(1));
    const band = unfoldNet(sheet({ unfold: { style: "band" } }), form).net!;
    expect(band.lid).toBe("none");
    // 구멍은 부품 배치(겉 기능)에서 온다
    expect(box.holes.map((h) => h.name)).toEqual(expect.arrayContaining(["충전 구멍", "단추"]));
    expect(rounded.holes.map((h) => h.name)).toContain("충전 구멍");
  });

  it("도형에 없는 값은 묻는다: 둥근 모서리의 반지름, 판으로 펼 수 없는 공", () => {
    expect(unfoldNet(sheet({ unfold: { style: "rounded_box" } }), form).ask).toContain("반지름");
    expect(unfoldNet(sheet({ shapeRefs: [2] }), form).ask).toContain("펼 수 없어요");
    const saved = finalizeHousing({ ...projectWith([]).housing!, regions: [sheet({ unfold: { style: "rounded_box" } })] }, projectWith([]), []);
    expect(saved.regions[0].outputs.filter((o) => o.kind === "dxf_unfold" || o.kind === "pdf_unfold").map((o) => o.status)).toEqual(["todo", "todo"]);
    expect(housingFiles(projectWith([sheet({ unfold: { style: "rounded_box" } })]))).toEqual([]);
  });

  it("얇은 시트는 점선과 날개, 두꺼운 판은 홈 띠와 다른 안내", () => {
    const thin = unfoldNet(sheet(), form).net!;
    const thick = unfoldNet(sheet({ method: "plastic_form", material: { name: "PP 판", thicknessMm: 3 } }), form).net!;
    expect(thin.thick).toBe(false); expect(thin.fold.length).toBeGreaterThan(0); expect(thin.grooves.length).toBe(0); expect(thin.flaps.length).toBeGreaterThan(0);
    expect(thick.thick).toBe(true); expect(thick.grooves.length).toBeGreaterThan(0); expect(thick.fold.length).toBe(0); expect(thick.flaps.length).toBe(0);
    expect(netSvg(thin)).toContain("칼등"); expect(netSvg(thin)).toContain("50mm 눈금");
    expect(netSvg(thick)).toContain("홈"); expect(netSvg(thick)).not.toContain("칼등으로");
    expect(unfoldNet(sheet({ method: "plastic_form", material: { name: "PP 판", thicknessMm: null } }), form).ask).toContain("두께");
  });

  it("같은 그림을 1:1 SVG와 여러 장짜리 A4 PDF로 낸다", () => {
    const project = projectWith([sheet(), sheet({ id: "thick", name: "두꺼운 판", shapeRefs: [1], method: "plastic_form", material: { name: "PP 판", thicknessMm: 3 } })]);
    const files = housingFiles(project);
    expect(files.map((f) => f.id)).toEqual(["housing:wrap:unfold", "housing:wrap:unfold-pdf", "housing:thick:unfold", "housing:thick:unfold-pdf"]);
    // PDF는 내려받을 때 서버가 만든다(글꼴을 넣는다). 자세한 검사는 tests/unfold-pdf.test.ts
    const svg = files[0].content, pdf = Buffer.from(unfoldFile(project, "wrap", "pdf") as Uint8Array).toString("latin1");
    const net = unfoldNet(sheet(), form).net!;
    expect(svg).toContain(`width="${net.w}mm"`);
    expect(pdf.startsWith("%PDF-1.4")).toBe(true); expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
    const xref = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    expect(pdf.slice(xref, xref + 4)).toBe("xref");
    expect((pdf.match(/\/Type \/Page\b/g) ?? []).length).toBe(pdfPages(net));
    expect(Buffer.from(netPdf(net)).toString("latin1")).toBe(pdf);
    expect(files[1].mimeType).toBe("application/pdf");
    expect(generatedKinds("plastic_form")).toEqual(["dxf_unfold", "pdf_unfold"]);
  });
});

describe("속 빈 두 쪽 껍데기: 기본 도형으로 만든 캐릭터 몸통 (스펙 3)", () => {
  const body = (o: Partial<HousingRegion> = {}) => region({ id: "head", name: "머리", shapeRefs: [2], method: "print_fdm", material: { name: "PLA", thicknessMm: 2 }, process: ["가른 면이 바닥으로, 서포트 없음"], ...o });

  it("공 모양은 속 빈 두 쪽과 맞춤 턱으로 나온다", async () => {
    const spec = shellSpec(body(), form, null);
    expect(spec.applies).toBe(true); expect(spec.wallMm).toBe(2); expect(spec.clearanceMm).toBe(0.3);
    const built = await buildRegion(projectWith([body()]), "head");
    expect(built?.kind).toBe("shell");
    if (built?.kind !== "shell") return;
    expect(built.lip).toBe(true);
    for (const p of built.pieces) expect(meshOf(p.stl).watertight, p.label).toBe(true);
    // 껍데기 부피 ≈ 겉 공 − 벽 2mm 들어간 공 (삼각형으로 근사해서 조금 작다)
    const exact = (4 / 3) * Math.PI * (35 ** 3 - 33 ** 3);
    expect(built.shellMm3).toBeGreaterThan(exact * 0.97); expect(built.shellMm3).toBeLessThan(exact * 1.01);
    expect(built.cavityMm3).toBeGreaterThan((4 / 3) * Math.PI * 33 ** 3 * 0.97);
    // 턱이 붙은 쪽이 더 크다
    expect(built.pieces[0].volumeMm3).toBeGreaterThan(built.pieces[1].volumeMm3);
    expect(built.pieces[0].sizeMm[2]).toBeGreaterThan(built.pieces[1].sizeMm[2]);
  });

  it("끼움 여유가 없으면 턱 없이 만들고 묻는다. 상자·캡슐(원기둥+공)도 split을 정하면 두 쪽으로 낸다", async () => {
    const noTol = await buildRegion(projectWith([body({ toleranceMm: null })]), "head");
    expect(noTol?.kind === "shell" && noTol.lip).toBe(false);
    expect(shellSpec(body({ toleranceMm: null }), form, null).questions.join(" ")).toContain("턱 없이");
    expect(shellSpec(body({ shapeRefs: [0] }), form, 0.3).applies).toBe(false);
    const box = await buildRegion(projectWith([body({ id: "b", shapeRefs: [0], split: { axis: "z", atMm: 12 } })]), "b");
    expect(box?.kind).toBe("shell");
    if (box?.kind === "shell") {
      expect(box.openings).toBe(2); // 충전 구멍, 단추
      for (const p of box.pieces) expect(meshOf(p.stl).watertight).toBe(true);
      expect(box.pieces[1].sizeMm[2]).toBeCloseTo(12, 1);
    }
    const cone = await buildRegion(projectWith([body({ id: "hat", shapeRefs: [3] })]), "hat");
    expect(cone?.kind).toBe("shell");
    expect(proposeSplit([70, 40, 90], [0, 0, 0])).toMatchObject({ axis: "y", atMm: 20 });
  });

  it("작업대에 두 쪽 파일이 올라오고, 계획의 산출물에 적힌다", () => {
    const project = projectWith([body()]);
    expect(housingFiles(project).map((f) => f.id)).toEqual(["housing:head:stl", "housing:head:shell-a", "housing:head:shell-b"]);
    const saved = finalizeHousing({ ...project.housing!, regions: [body()] }, project, []);
    expect(saved.regions[0].outputs.map((o) => o.kind)).toEqual(["stl", "shell_stl"]);
    expect(checkHousing({ ...project.housing!, regions: [body()] }, project).warnings.join(" ")).toContain("두 쪽 껍데기");
  });
});

describe("올린 껍데기 안에 넣는 부품 받침대 (스펙 3 라)", () => {
  it("끼움 여유가 있으면 부품 자리가 파인 받침대를, 나사 규격이 있으면 기둥까지 낸다", async () => {
    const plain = await buildTray(projectWith([region({ id: "shell", method: "print_fdm", material: { name: "PLA", thicknessMm: 2 } })]), "shell");
    expect(meshOf(plain.piece.stl).watertight).toBe(true);
    expect(plain.pockets).toEqual(["U1 보드"]); expect(plain.skipped).toEqual(["BAT1 전지"]);
    expect(plain.spec.screw).toBeNull(); expect(plain.spec.questions.join(" ")).toContain("나사 기둥");
    const screwed = await buildTray(projectWith([region({ id: "shell", method: "print_fdm", material: { name: "PLA", thicknessMm: 2 }, join: [{ to: "base", method: "screw", detail: "M3×8 4개" }] })]), "shell");
    expect(screwed.spec.screw).toEqual({ name: "M3", mm: 3 });
    expect(screwed.piece.sizeMm[2]).toBeCloseTo(2 + 2 * 3 + 1, 1);
    expect(screwed.piece.sizeMm[0]).toBeGreaterThan(plain.piece.sizeMm[0]);
  });
  it("끼움 여유를 모르면 만들지 않는다", async () => {
    await expect(buildTray(projectWith([region({ id: "shell", toleranceMm: null })]), "shell")).rejects.toThrow("끼움 여유");
  });
});
