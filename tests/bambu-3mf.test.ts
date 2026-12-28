import { inflateRawSync } from "node:zlib";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { ColorGroups } from "../apps/web/app/filament/filament-card";
import { bambuModel, bambuName, bambuPreset, bambuPrinter, searchBambu } from "../apps/web/lib/filament/bambu";
import { BAMBU_FILAMENTS, BAMBU_MODELS } from "../apps/web/lib/filament/bambu-table";
import { findFilament, readLabel, type Filament } from "../apps/web/lib/filament/filament";
import { BAMBU_VERSION, plate3mf } from "../apps/web/lib/filament/files";
import { filamentReport } from "../apps/web/lib/filament/report";
import { mergeFilaments, setPrinter } from "../apps/web/lib/filament/service";
import { FilamentSchema } from "../apps/web/lib/profile-schema";
import type { LocalProject } from "../apps/web/lib/project-types";
import { printFact } from "../apps/web/lib/shape/print-estimate";
import { tools } from "../apps/web/lib/tools/filament-tools";
import { analyzeUpload } from "../apps/web/lib/uploads/analyze";
import { binaryStl } from "../apps/web/lib/body/make";

// 뱀부 스튜디오의 이름으로 적고, 색별 3MF가 뱀부 프로젝트로 열리게.

const fil = (material: string, more: Partial<Filament> = {}): Filament => ({ id: "f", material, colorName: "", ...more });
const project = (over: Record<string, unknown> = {}, owned: Filament[] = [fil("PLA", { colorName: "marble", brand: "Generic" })]): LocalProject => ({ id: "p", name: "상자", bodyDesign: { pieces: [{ id: "a", name: "몸통", print: { turn: [0, 0, 0] } }], parts: [], moves: [], touches: [], source: "", result: { pieces: [] } }, workflow: { profile: { ownedFilaments: owned } }, filaments: { use: { "body:a": { filamentId: "f", by: "agent", at: "" } }, ...over } } as unknown as LocalProject);
const cube = (x: number, y: number, z: number) => binaryStl({ positions: [0, 0, 0, x, 0, 0, x, y, 0, 0, y, 0, 0, 0, z, x, 0, z, x, y, z, 0, y, z], indices: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7] });
const facts = [printFact({ id: "body:a", bodyId: "body", name: "몸통", source: "mesh", count: 2, measure: { sizeMm: [60, 40, 20], volumeMm3: 48000, areaMm2: 8800, overhangMm3: 0 } as never })];
/** 압축 묶음 안의 글 */
function unzip(zip: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  for (let at = 0; zip.readUInt32LE(at) === 0x04034b50;) { const how = zip.readUInt16LE(at + 8), size = zip.readUInt32LE(at + 18), n = zip.readUInt16LE(at + 26), extra = zip.readUInt16LE(at + 28), from = at + 30 + n + extra, body = zip.subarray(from, from + size); out[zip.toString("utf8", at + 30, at + 30 + n)] = (how ? inflateRawSync(body) : body).toString("utf8"); at = from + size; }
  return out;
}
const plateOf = (p: LocalProject) => { const g = filamentReport(p, facts, null).groups[0]; return { g, zip: plate3mf(g.plan.plates[0], new Map([["body:a", cube(60, 40, 20)]]), g) }; };

describe("뱀부 이름", () => {
  it("적은 말에서 읽는다", () => {
    for (const [f, want] of [
      [fil("PLA"), "Generic PLA"], [fil("PLA", { brand: "Generic", colorName: "marble" }), "Generic PLA"], [fil("Generic PLA marble"), "Generic PLA"], [fil("실크 PLA"), "Generic PLA Silk"], [fil("PLA Matte", { brand: "Bambu Lab" }), "Bambu PLA Matte"],
      [fil("PLA", { brand: "Bambu", colorName: "Marble" }), "Bambu PLA Marble"], [fil("TPU 95A"), "Generic TPU"], [fil("PETG-CF"), "Generic PETG-CF"], [fil("나일론"), "Generic PA"], [fil("PLA+", { brand: "eSUN" }), "eSUN PLA+"], [fil("우드 PLA+"), "Generic PLA"]
    ] as const) expect(bambuName(f), JSON.stringify(f)).toBe(want);
  });
  it("모르는 재질은 비워 둔다", () => { for (const m of ["", "이상한재질", "PC-ABS", "ABS-GF", "LW-PLA", "TPE", "PAHT-CF"]) expect(bambuName(fil(m)), m).toBeNull(); });
  it("고른 이름이 먼저고, 목록에 없는 이름도 그대로 둔다", () => {
    expect(bambuName(fil("우드 PLA+", { bambu: "bambu pla wood" }))).toBe("Bambu PLA Wood"); expect(bambuName(fil("PLA", { bambu: "Bambu PLA Next" }))).toBe("Bambu PLA Next");
  });
  it("이름은 모두 찾을 수 있다", () => { expect(searchBambu("")).toEqual(BAMBU_FILAMENTS); expect(searchBambu("bambu 매트")).toContain("Bambu PLA Matte"); expect(searchBambu("pla silk")).toContain("Generic PLA Silk"); expect(new Set(BAMBU_FILAMENTS).size).toBe(BAMBU_FILAMENTS.length); });
  it("봉투 글을 이름과 색으로 나눈다", () => {
    expect(readLabel("Generic PLA marble")).toEqual({ brand: "Generic", material: "PLA", colorName: "marble", diameterMm: null });
    expect(readLabel("Bambu PLA Silk+ Gold 1.75mm")).toEqual({ brand: "Bambu", material: "PLA Silk+", colorName: "Gold", diameterMm: 1.75 });
  });
});

describe("저장", () => {
  it("대장이 통째로 적어도 나눠 저장하고, 모르는 재질은 그대로 둔다", () => {
    const [a, b, c] = mergeFilaments([], [{ material: "Generic PLA marble" }, { material: "Generic PLA black" }, { material: "이상한재질", colorName: "안개빛" }]);
    expect(a).toMatchObject({ brand: "Generic", material: "PLA", colorName: "marble" }); expect(b).toMatchObject({ material: "PLA", colorName: "black" }); expect(c).toMatchObject({ material: "이상한재질", colorName: "안개빛" });
    expect(mergeFilaments([a], [{ material: "Generic PLA marble", gramsLeft: 200 }])).toHaveLength(1);
  });
  it("고른 이름은 남고, 재질을 바꾸면 지운다", () => {
    const one = mergeFilaments([], [{ material: "PLA", colorName: "흰색", bambu: "Bambu PLA Basic" }]), id = one[0].id;
    expect(mergeFilaments(one, [{ id, gramsLeft: 10 }])[0].bambu).toBe("Bambu PLA Basic"); expect(mergeFilaments(one, [{ id, material: "PETG" }])[0].bambu).toBeUndefined(); expect(mergeFilaments(one, [{ id, bambu: "" }])[0].bambu).toBeUndefined();
  });
  it("이미 저장된 필라멘트도 읽힌다", () => { expect(FilamentSchema.parse({ id: "x", material: "Generic PLA", colorName: "black" })).toEqual({ id: "x", material: "Generic PLA", colorName: "black" }); });
  it("대장의 도구가 이름과 프린터를 받는다", () => {
    const props = (tools[0].inputSchema as { properties: Record<string, { items?: { properties: object } }> }).properties; expect(props.printer).toBeTruthy(); expect(props.owned.items!.properties).toHaveProperty("bambu");
  });
  it("뱀부 이름으로도 찾는다", () => { expect(findFilament([{ ...fil("PLA", { colorName: "black" }), owned: true }], "Generic PLA black").found?.id).toBe("f"); });
});

describe("프린터와 프리셋", () => {
  it("기종을 읽는다. 다른 회사이거나 둘 이상이면 모른다고 한다", () => {
    for (const [t, want] of [["Bambu Lab X2D", "Bambu Lab X2D"], ["x2d", "Bambu Lab X2D"], ["뱀부랩 A1 미니", "Bambu Lab A1 mini"], ["Bambu Lab P1S 3대, 레이저 커터", "Bambu Lab P1S"], ["Bambu X1C", "Bambu Lab X1 Carbon"], ["Bambu H2D Pro", "Bambu Lab H2D Pro"], ["Ender 3", null], ["A1", null], ["Bambu P1S, Bambu A1", null], ["", null]] as const) expect(bambuModel(t)?.name ?? null, t).toBe(want);
  });
  it("노즐: 적은 것 → 0.4. 없는 노즐이면 모른다고 한다", () => {
    expect(bambuPrinter(project({ printer: "X2D" }))?.nozzle).toBe("0.4"); expect(bambuPrinter(project({ printer: "X2D 0.6 노즐" }))?.nozzle).toBe("0.6"); expect(bambuPrinter(project({ printer: "X2D 0.5" }))).toBeNull(); expect(bambuPrinter(project())).toBeNull();
    const p = project(); p.housing = { regions: [], printer: { name: "Bambu Lab X2D", nozzleMm: 0.2 } } as never; expect(bambuPrinter(p)).toMatchObject({ nozzle: "0.2" });
    setPrinter(p, "Bambu Lab P1S"); expect(bambuPrinter(p)!.model.name).toBe("Bambu Lab P1S"); setPrinter(p, null); expect(p.filaments!.printer).toBeUndefined();
  });
  it("기종과 노즐마다 다른 프리셋 이름", () => {
    const id = (printer: string, f: Filament) => bambuPreset(bambuPrinter(project({ printer })), f)?.filamentId;
    expect(id("X2D", fil("PLA"))).toBe("Generic PLA @BBL X2D 0.4 nozzle"); expect(id("X2D 0.6", fil("PLA"))).toBe("Generic PLA @BBL X2D"); expect(id("Bambu X1C", fil("PLA"))).toBe("Generic PLA"); expect(id("X2D", fil("이상한재질"))).toBeUndefined();
    // 이 기종에 없는 필라멘트는 같은 재질의 Generic으로
    expect(bambuPreset(bambuPrinter(project({ printer: "X2D" })), fil("PLA+", { brand: "SUNLU" }))).toMatchObject({ filament: "Generic PLA" });
  });
  it("이름표의 칸 수가 맞는다", () => {
    for (const m of BAMBU_MODELS) for (const [d, n] of Object.entries(m.nozzles)) { expect(n.process, `${m.name} ${d}`).toBeTruthy(); expect(n.fits).toHaveLength(BAMBU_FILAMENTS.length); expect([...n.fits].every((c) => c === "." || !!n.tails[c.charCodeAt(0) - 97] || n.tails[c.charCodeAt(0) - 97] === "")).toBe(true); }
  });
});

describe("색별 3MF", () => {
  it("X2D면 프린터·필라멘트·색이 잡힌 뱀부 프로젝트", () => {
    const { g, zip } = plateOf(project({ printer: "Bambu Lab X2D" })), files = unzip(zip), set = JSON.parse(files["Metadata/project_settings.config"]);
    expect(files["3D/3dmodel.model"]).toContain(`<metadata name="Application">BambuStudio-${BAMBU_VERSION}</metadata>`); expect(files["[Content_Types].xml"]).toContain('Extension="config"');
    expect(set).toMatchObject({ printer_settings_id: "Bambu Lab X2D 0.4 nozzle", printer_model: "Bambu Lab X2D", print_settings_id: "0.20mm Standard @BBL X2D", filament_settings_id: ["Generic PLA @BBL X2D 0.4 nozzle"], filament_colour: [g.hex.toUpperCase()] });
    // 노즐이 둘인 기종은 두 칸이 같이 있어야 설정을 읽는다
    expect(set.nozzle_diameter).toEqual(["0.4", "0.4"]); expect(set.extruder_type).toHaveLength(2);
    expect(files["Metadata/model_settings.config"].match(/<object /g)).toHaveLength(2); expect(files["Metadata/model_settings.config"]).toContain('value="몸통 2"');
    // 놓은 것이 X2D 판(256mm) 가운데에 있다
    const at = [...files["3D/3dmodel.model"].matchAll(/<item [^>]*transform="1 0 0 0 1 0 0 0 1 (\S+) (\S+) 0"/g)].map((m) => [Number(m[1]), Number(m[2])]); expect((Math.min(...at.map((a) => a[0])) + Math.max(...at.map((a) => a[0])) + 60) / 2).toBeCloseTo(128, 2); expect((Math.min(...at.map((a) => a[1])) + Math.max(...at.map((a) => a[1])) + 40) / 2).toBeCloseTo(128, 2);
    expect(analyzeUpload("판.3mf", new Uint8Array(zip)).measure!.volumeMm3).toBeCloseTo(96000, -1);
  });
  it("뱀부가 아니거나 재질을 모르면 지금 형식 그대로", () => {
    for (const p of [project(), project({ printer: "Ender 3" }), project({ printer: "X2D" }, [fil("이상한재질")])]) { const { g, zip } = plateOf(p), files = unzip(zip); expect(g.bambu).toBeNull(); expect(Object.keys(files)).toEqual(["[Content_Types].xml", "_rels/.rels", "3D/3dmodel.model"]); expect(files["3D/3dmodel.model"]).not.toContain("BambuStudio"); expect(files["[Content_Types].xml"]).not.toContain("config"); }
  });
  it("판은 그 기종의 크기로 늘어놓고, 화면에 뱀부 파일이라고 보인다", () => {
    const p = project({ printer: "Bambu A1 mini" }), r = filamentReport(p, facts, null); expect(r.bed).toMatchObject({ size: [180, 180, 180], own: true });
    const html = (q: LocalProject) => renderToStaticMarkup(createElement(ColorGroups, { project: q, report: filamentReport(q, facts, null), blocked: false }));
    expect(html(p)).toContain("뱀부 스튜디오 · A1 mini 0.4 · Generic PLA"); expect(html(project())).not.toContain("뱀부");
  });
});
