import { describe, expect, it } from "vitest";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { housingFiles } from "../apps/web/lib/housing";
import { netSvg, netTexts, pdfPages, unfoldNet, UNFOLD_FONT_FAMILY, type Net } from "../apps/web/lib/housing-unfold";
import { netPdf, netSvgEmbedded, pdfTexts, unfoldFile } from "../apps/web/lib/housing-unfold-pdf";
import { loadUnfoldFont, parseFont, subsetFont, textWidth, unfoldFontPath } from "../apps/web/lib/unfold-font";
import type { HousingPlan, HousingRegion, LocalProject, ProductForm } from "../apps/web/lib/project-types";

// 전개도 PDF가 SVG와 같게 보이는가: 같은 글(한글), 같은 글꼴(쓰는 글자만 넣은 IBM Plex Sans KR), 같은 선.
// 눈으로 본 비교(같은 해상도 PNG, 픽셀 차이)는 docs/MAKE-FILES.md 에 적은 방법으로 따로 했다. 여기서는 파일 안을 본다.

const form: ProductForm = {
  summary: "상자와 통", answers: [{ question: "크기", answer: "손바닥" }],
  shape: [{ name: "케이스", primitive: "box", size: [60, 40, 24], position: [0, 0, 0] }, { name: "통", primitive: "cylinder", size: [40, 40, 50], position: [100, 0, 0] }, { name: "큰 상자", primitive: "box", size: [180, 120, 70], position: [300, 0, 0] }],
  features: [{ name: "충전 구멍", kind: "port", facing: "front", position: [10, -20, 8], size: [10, 4] }, { name: "단추", kind: "button", facing: "top", position: [-10, 5, 24], size: [8, 8] }],
  internals: [], material: "PP", updatedAt: ""
};
const sheet = (o: Partial<HousingRegion> = {}): HousingRegion => ({ id: "wrap", name: "감싸개", role: "부품을 감싼다", shapeRefs: [0], method: "pp_sheet", why: "가벼워서", material: { name: "PP", thicknessMm: 0.75 }, join: [], toleranceMm: null, outputs: [], process: ["자르기", "접기", "붙이기"], costKRW: null, timeHours: null, feasible: "unknown", ...o });
const projectWith = (regions: HousingRegion[]): LocalProject => ({ id: "p1", name: "말랑이", tasks: [], productForm: form, housing: { summary: "s", regions, environment: { indoorOutdoor: "indoor", water: "none", heatSources: [], skinContact: false, childUse: false }, assemblyOrder: [], totals: { costKRW: null, timeHours: null, partial: true }, risks: [], updatedAt: "" } as HousingPlan }) as unknown as LocalProject;

const nets: Record<string, Net> = {
  "얇은-상자": unfoldNet(sheet(), form).net!,
  "두꺼운-상자": unfoldNet(sheet({ method: "plastic_form", material: { name: "PP 판", thicknessMm: 3 } }), form).net!,
  "둥근-상자": unfoldNet(sheet({ unfold: { style: "rounded_box", lid: "separate", cornerRadiusMm: 6 } }), form).net!,
  "감는-통": unfoldNet(sheet({ shapeRefs: [1] }), form).net!,
  "큰-상자-여러-장": unfoldNet(sheet({ shapeRefs: [2] }), form).net!
};

const latin = (pdf: Uint8Array) => Buffer.from(pdf).toString("latin1");
/** PDF 안의 눌러 둔 덩어리(stream)를 차례로 푼다 */
function streams(pdf: Uint8Array): Array<{ dict: string; data: Buffer }> {
  const text = latin(pdf), out: Array<{ dict: string; data: Buffer }> = [];
  const re = /<< ([^\n]*?)\/Filter \/FlateDecode \/Length (\d+)([^\n]*?) >>\nstream\n/g;
  for (let m = re.exec(text); m; m = re.exec(text)) out.push({ dict: m[1] + m[3], data: inflateSync(Buffer.from(pdf).subarray(m.index + m[0].length, m.index + m[0].length + Number(m[2]))) });
  return out;
}
/** ToUnicode 표: 글리프 번호 → 글자 */
function toUnicode(pdf: Uint8Array): Map<number, string> {
  const cmap = streams(pdf).map((s) => s.data.toString("latin1")).find((s) => s.includes("beginbfchar"))!;
  const map = new Map<number, string>();
  for (const m of cmap.slice(cmap.indexOf("beginbfchar")).matchAll(/<([0-9a-f]{4})> <([0-9a-f]+)>/g)) map.set(parseInt(m[1], 16), Buffer.from(m[2], "hex").swap16().toString("utf16le"));
  return map;
}
const embeddedFont = (pdf: Uint8Array) => parseFont(streams(pdf).find((s) => s.dict.includes("/Length1"))!.data);
const charsOf = (texts: string[]) => new Set([...texts.join("")]);

describe("전개도 글꼴: 쓰는 글자만 남긴 IBM Plex Sans KR", () => {
  it("글꼴 파일과 라이선스 글이 저장소에 함께 있다", () => {
    const file = unfoldFontPath();
    expect(file).toBeTruthy();
    const license = readFileSync(path.join(path.dirname(file!), "IBMPlexSansKR-LICENSE.txt"), "utf8");
    expect(license).toContain("SIL Open Font License"); expect(license).toContain("IBM Corp");
    expect(readFileSync("THIRD_PARTY_NOTICES.md", "utf8")).toContain("IBM Plex Sans KR");
    expect(loadUnfoldFont().numGlyphs).toBeGreaterThan(11172);
  });

  it("쓴 글자만 들어가고, 글자마다 글리프가 있고, 폭이 원래 글꼴과 같다", () => {
    const text = "뚜껑 (따로) 50mm 눈금: ×·/ abc";
    const sub = subsetFont(text);
    expect(sub.missing).toEqual([]);
    const small = parseFont(sub.ttf), full = loadUnfoldFont();
    expect(small.numGlyphs).toBe(new Set([...text]).size + 1); // 빈 네모(0번) 하나를 더한다
    for (const ch of new Set([...text])) expect(small.glyphOf(ch.codePointAt(0)!), ch).toBe(sub.gidOf.get(ch.codePointAt(0)!));
    expect(small.glyphOf("가".codePointAt(0)!)).toBe(0); // 쓰지 않은 글자는 없다
    expect(sub.ttf.length).toBeLessThan(full.tables.get("glyf")!.length / 50);
    // 폭: 한글 한 자는 글자 크기와 거의 같고, 원래 글꼴의 값 그대로다
    const adv = (ch: string) => full.tables.get("hmtx")!.readUInt16BE(full.glyphOf(ch.codePointAt(0)!) * 4) / full.unitsPerEm;
    expect(textWidth("뚜껑", sub)).toBeCloseTo(adv("뚜") + adv("껑"), 3);
    expect(subsetFont(text).ttf.equals(sub.ttf)).toBe(true);
  });

  it("글꼴에 없는 글자는 숨기지 않고 알려 준다", () => {
    const sub = subsetFont("가😀");
    expect(sub.missing).toEqual(["😀"]); expect(sub.gidOf.get("😀".codePointAt(0)!)).toBe(0);
  });
});

describe("전개도 PDF: SVG와 같은 글, 같은 글꼴, 같은 선", () => {
  it.each(Object.entries(nets))("%s: 글꼴이 들어 있고, 쓰인 글자 집합과 넣은 글자 집합이 같다", (_name, net) => {
    const pdf = netPdf(net), text = latin(pdf);
    expect(text.startsWith("%PDF-1.4")).toBe(true); expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toMatch(/\/FontName \/[A-Z]{6}\+IBMPlexSansKR-Regular/); expect(text).toContain("/FontFile2"); expect(text).toContain("/CIDFontType2"); expect(text).toContain("/Identity-H");
    expect(text).not.toContain("Helvetica");
    // 쓰인 글자 = ToUnicode 표의 글자 = 넣은 글꼴의 글자
    const used = charsOf(pdfTexts(net)), map = toUnicode(pdf), font = embeddedFont(pdf);
    expect([...used].some((ch) => /[가-힣]/.test(ch))).toBe(true);
    expect(new Set(map.values())).toEqual(used);
    expect(font.numGlyphs).toBe(used.size + 1);
    for (const ch of used) expect(font.glyphOf(ch.codePointAt(0)!), `글자 ${ch}`).toBeGreaterThan(0);
    expect(subsetFont(pdfTexts(net).join("")).missing).toEqual([]);
    // 바이트 위치(xref)가 맞다
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xref, xref + 4)).toBe("xref");
    const offsets = [...text.slice(xref).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
    offsets.forEach((o, i) => expect(text.slice(o, o + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
    expect((text.match(/\/Type \/Page\b/g) ?? []).length).toBe(pdfPages(net));
    // 파일 크기 상한: 글꼴 전체(약 2.5MB)가 아니라 쓰는 글자만 든다
    expect(pdf.length).toBeLessThan(80_000);
    expect(Buffer.from(netPdf(net)).equals(Buffer.from(pdf))).toBe(true);
  });

  it("PDF에 찍힌 글이 SVG의 글과 한 줄도 다르지 않다 (자리와 크기도)", () => {
    const net = nets["얇은-상자"], pdf = netPdf(net), map = toUnicode(pdf);
    const body = streams(pdf).find((s) => s.dict.includes("/Subtype /Form"))!.data.toString("latin1");
    const shown = [...body.matchAll(/BT \/F1 ([\d.]+) Tf ([\d.-]+) ([\d.-]+) Td <([0-9a-f]+)> Tj ET/g)].map((m) => ({ size: Number(m[1]), y: Number(m[3]), text: (m[4].match(/.{4}/g) ?? []).map((g) => map.get(parseInt(g, 16)) ?? "?").join("") }));
    const texts = netTexts(net), PT = 72 / 25.4;
    expect(shown.map((s) => s.text)).toEqual(texts.map((t) => t.text));
    shown.forEach((s, i) => { expect(s.size).toBeCloseTo(texts[i].size * PT, 1); expect(s.y).toBeCloseTo((net.h - texts[i].y) * PT, 1); });
    expect(shown.map((s) => s.text).join("\n")).toContain("뚜껑"); expect(shown.map((s) => s.text).join("\n")).toContain("50mm 눈금"); expect(shown.map((s) => s.text).join("\n")).toContain("1. 충전 구멍");
    const svg = netSvg(net);
    for (const t of texts) expect(svg).toContain(`>${t.text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")}</text>`);
    expect((svg.match(/<text /g) ?? []).length).toBe(texts.length);
  });

  it("선·점선·홈 띠·날개·굽는 자리가 SVG와 같은 수, 같은 색, 같은 굵기로 들어간다", () => {
    const PT = 72 / 25.4, w = (mm: number) => (Math.round(mm * PT * 100) / 100).toString();
    const body = (net: Net) => streams(netPdf(net)).find((s) => s.dict.includes("/Subtype /Form"))!.data.toString("latin1");
    const thin = body(nets["얇은-상자"]), thick = body(nets["두꺼운-상자"]), round = body(nets["둥근-상자"]);
    // 얇은 시트: 날개(회색, .3mm), 자르는 선(.35mm), 파란 점선(2mm 긋고 1.5mm 띄움)
    expect((thin.match(/0\.867 0\.867 0\.867 rg/g) ?? []).length).toBe(nets["얇은-상자"].flaps.length);
    expect(thin).toContain(`0 0 0 RG ${w(0.35)} w [] 0 d`);
    expect(thin).toContain(`0.165 0.498 0.839 RG ${w(0.3)} w [${w(2)} ${w(1.5)}] 0 d`);
    expect(netSvg(nets["얇은-상자"])).toContain('stroke="#2a7fd6" stroke-width=".3" stroke-dasharray="2 1.5"');
    // 두꺼운 판: 주황 홈 띠(55% 비침), 점선과 날개 없음
    expect(thick).toContain("/GS1 gs 0.965 0.698 0.42 rg"); expect(latin(netPdf(nets["두꺼운-상자"]))).toContain("/GS1 << /ca 0.55 >>");
    expect(thick).not.toContain("0.165 0.498 0.839 RG"); expect(thick).not.toContain("0.867 0.867 0.867 rg");
    // 둥근 모서리: 옅은 띠
    expect(round).toContain("0.91 0.933 0.949 rg");
    // 닫힌 도형 수가 같다 (SVG의 z = PDF의 h)
    for (const net of Object.values(nets)) expect((body(net).match(/ h\b/g) ?? []).length).toBe((netSvg(net).match(/\dz(?=[" ])/g) ?? []).length);
  });

  it("1:1 배율과 A4 여러 장 나눔은 그대로다", () => {
    const big = nets["큰-상자-여러-장"], text = latin(netPdf(big));
    expect(pdfPages(big)).toBeGreaterThan(1);
    expect((text.match(/\/MediaBox \[0 0 595\.28 841\.89\]/g) ?? []).length).toBe(pdfPages(big));
    const one = nets["얇은-상자"], PT = 72 / 25.4;
    expect(latin(netPdf(one))).toContain(`/BBox [0 0 ${Math.round(one.w * PT * 100) / 100} ${Math.round(one.h * PT * 100) / 100}]`);
    expect(pdfTexts(big).join(" ")).toContain("점선 틀을 따라 이어 붙여요"); expect(pdfTexts(one).join(" ")).toContain("1장 중 1장");
  });
});

describe("전개도 SVG: PDF와 같은 글꼴", () => {
  it("글꼴 이름과, 그 글꼴이 없을 때 대신 쓸 글꼴을 적는다", () => {
    const svg = netSvg(nets["얇은-상자"]);
    expect(svg).toContain(`font-family="'${UNFOLD_FONT_FAMILY}', 'Noto Sans KR', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif"`);
    expect(svg).not.toContain("@font-face");
  });

  it("내려받는 SVG에는 PDF와 같은 글꼴(쓰는 글자만)이 들어 있다", () => {
    const net = nets["얇은-상자"], svg = netSvgEmbedded(net);
    const b64 = /@font-face\{font-family:'IBM Plex Sans KR';[^}]*base64,([A-Za-z0-9+/=]+)\)/.exec(svg)![1];
    const font = parseFont(Buffer.from(b64, "base64")), used = charsOf(netTexts(net).map((t) => t.text));
    expect(font.numGlyphs).toBe(used.size + 1);
    for (const ch of used) expect(font.glyphOf(ch.codePointAt(0)!), ch).toBeGreaterThan(0);
    expect(svg.replace(/\n<style>[^<]*<\/style>/, "")).toBe(netSvg(net));
    expect(Buffer.byteLength(svg)).toBeLessThan(120_000);
  });

  it("작업대 파일: 전개도 SVG와 PDF는 내려받을 때 서버가 만든다", () => {
    const project = projectWith([sheet()]);
    const files = housingFiles(project);
    expect(files.map((f) => [f.id, f.generate])).toEqual([["housing:wrap:unfold", { kind: "unfold", regionId: "wrap", format: "svg" }], ["housing:wrap:unfold-pdf", { kind: "unfold", regionId: "wrap", format: "pdf" }]]);
    expect(files[0].content).toBe(netSvg(nets["얇은-상자"]));
    expect(Buffer.from(unfoldFile(project, "wrap", "pdf") as Uint8Array).equals(Buffer.from(netPdf(nets["얇은-상자"])))).toBe(true);
    expect(unfoldFile(project, "wrap", "svg")).toBe(netSvgEmbedded(nets["얇은-상자"]));
    expect(unfoldFile(project, "none", "pdf")).toBeNull();
  });
});

// 눈으로 비교할 때 쓰는 파일을 꺼낸다: UNFOLD_DUMP=<폴더> npx vitest run tests/unfold-pdf.test.ts
const dump = process.env.UNFOLD_DUMP;
describe.skipIf(!dump)("비교용 파일 꺼내기", () => {
  it("SVG(글꼴 넣은 것·안 넣은 것)와 PDF를 폴더에 쓴다", () => {
    if (!existsSync(dump!)) mkdirSync(dump!, { recursive: true });
    for (const [name, net] of Object.entries(nets)) {
      writeFileSync(path.join(dump!, `${name}.svg`), netSvgEmbedded(net));
      writeFileSync(path.join(dump!, `${name}.plain.svg`), netSvg(net));
      writeFileSync(path.join(dump!, `${name}.pdf`), netPdf(net));
      writeFileSync(path.join(dump!, `${name}.json`), JSON.stringify({ w: net.w, h: net.h, pages: pdfPages(net) }));
    }
  });
});
