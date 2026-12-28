// 기판(PCB·PCBA) 제안: 꺼낼 만한 프로젝트에만 꺼내는지, 넘기는 자료가 저장된 설계와 같은지.
import { inflateRawSync } from "node:zlib";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import PcbCard from "../apps/web/app/pcb-card";
import { GUIDE_PARTS, SERVER_INSTRUCTIONS, guideDocument } from "../apps/web/lib/mcp-tools";
import { PCB_WORDS, handJoints, pcbBrief, pcbHandoff, readWish } from "../apps/web/lib/pcb-handoff";
import { connectionsCsv, kicadNetlist, partsCsv, pcbBriefHtml, pcbFiles, pcbPackage, pcbZip } from "../apps/web/lib/pcb-package";
import type { LocalProject } from "../apps/web/lib/project-types";
import { workflowFor } from "../apps/web/lib/workflow";
import robotFixture from "./desk-robot.fixture.json";
import bandFixture from "./forearm-band.fixture.json";
import computerFixture from "./computer-pi5.fixture.json";

type More = { idea?: string; said?: string[]; purpose?: string } & Record<string, unknown>;
const from = (fixture: unknown, { idea = "", said = [], purpose, ...more }: More = {}): LocalProject => {
  const p = { idea, oneLiner: "", messages: said.map((text, i) => ({ id: `m${i}`, role: "user", text, createdAt: "2026-12-28T00:00:00.000Z" })), ...structuredClone(fixture as object), ...more } as unknown as LocalProject;
  p.workflow = workflowFor(p);
  if (purpose) p.workflow.profile = { ...p.workflow.profile, purpose: purpose as "sell" };
  return p;
};
const robot = (more?: More) => from(robotFixture, more), band = (more?: More) => from(bandFixture, more);
const ids = (p: LocalProject) => pcbHandoff(p).reasons.map((r) => r.id);

describe("기판을 꺼내지 않는 때", () => {
  it("하나 만들어 쓰는 보통의 물건", () => {
    for (const p of [robot({ idea: "책상 위에서 고개를 움직이는 로봇 친구" }), band(), from(computerFixture)]) expect(ids(p)).toEqual([]);
    expect(ids(robot({ purpose: "gift" }))).toEqual([]);
    expect(ids(robot({ purpose: "personal" }))).toEqual([]);
  });
  it("팔고 싶어도 꽂기만 하는 물건이면 필요 없다", () => {
    const p = band({ purpose: "sell", said: ["제품화하고 싶어요. 100개 만들어 팔 거예요."] });
    expect(pcbHandoff(p)).toMatchObject({ suggest: false, wantsMany: true });
  });
  it("회로가 아직 없으면 팔고 싶다는 말만으로 꺼내지 않는다", () => {
    expect(ids(robot({ build: null, said: ["나중에 팔고 싶어요"] }))).toEqual([]);
  });
  it("출력이나 케이스를 맡기는 말, 부품 개수, 로봇 팔은 기판 이야기가 아니다", () => {
    for (const text of ["3D 출력은 업체에 맡길게요", "케이스는 외주로 제작할래요", "버튼 10개 만들어 주세요", "로봇 팔 거치대를 만들고 싶어요", "만능기판에 만들고 싶어요", "공장에서 쓰는 알림등이에요", "판매 페이지를 알려 주세요", "2개 만들어 하나는 선물할래요", "이거 하나만 만들어요"]) expect(readWish([text]), text).toMatchObject({ factory: false, product: false, several: false });
  });
  it("싫다는 말과, 나중에 고친 말을 따른다", () => {
    for (const text of ["공장에 맡기지 않을래요", "PCB 만들기는 싫어요", "제품화할 생각은 없어요", "팔지 않을 거예요", "공장 제작은 필요 없어요"]) expect(readWish([text]), text).toMatchObject({ factory: false, product: false });
    expect(readWish(["공장에 맡기고 싶어요", "역시 공장은 말고 직접 만들게요"]).factory).toBe(false);
    expect(readWish(["팔고 싶어요", "파는 건 관두고, 팔지 않을래요"]).product).toBe(false);
  });
  it("단추가 대신 보낸 말과 붙여 넣은 긴 자료는 사람의 뜻이 아니다", () => {
    const p = robot({ said: [`공장에 맡기고 싶어요 ${"자료 ".repeat(500)}`] });
    p.messages.push({ id: "b", role: "user", text: "공장에 맡기고 싶어요", button: true, createdAt: "" } as never);
    expect(ids(p)).toEqual([]);
  });
});

describe("기판을 꺼내는 때", () => {
  it("공장에 맡기거나 기판을 바란다고 말하면 회로가 없어도 알려 준다", () => {
    for (const text of ["직접 만들기 싫어서 공장에 맡기고 싶어요", "PCB로 만들고 싶어요", "외주 제작하고 싶은데 가능해요?", "납땜 없이 업체에 맡길래요", "전용 기판을 주문하고 싶어요"]) expect(ids(robot({ build: null, said: [text] })), text).toEqual(["factory"]);
    expect(pcbHandoff(robot({ build: null, idea: "PCBA로 주문하고 싶은 무드등" })).ready).toBe(false);
  });
  it("여러 개를 만들거나 팔 생각이고 손으로 이을 곳이 많을 때", () => {
    expect(ids(robot({ purpose: "sell" }))).toEqual(["many"]);
    expect(ids(robot({ said: ["친구들한테 여러 개 만들어 주고 싶어요"] }))).toEqual(["many"]);
    expect(pcbHandoff(robot({ said: ["50개 만들어서 팔고 싶어요"] }))).toMatchObject({ suggest: true, quantity: 50 });
    expect(ids(robot({ said: ["2개 만들 거예요"] }))).toEqual([]);
  });
  it("같은 장치를 여러 대 만드는 설계", () => {
    const p = robot(), bp = p.build!.blueprint;
    const unit = { id: "node", name: "노드", role: "", boardRef: "U1", board: "ESP32", platform: "arduino", instances: [], refs: bp.components.map((c) => c.ref), firmware: { behavior: "", pinAssignments: [], loopSteps: [] }, upload: { method: "usb_web", note: "" } };
    bp.units = [{ ...unit, count: 8 }] as never;
    expect(pcbHandoff(p)).toMatchObject({ suggest: true, quantity: 8 });
    bp.units = [{ ...unit, count: 2 }] as never;
    expect(ids(p)).toEqual([]);
  });
  it("모듈만으로 안쪽이 차는 작은 물건", () => {
    const small = (size: number[]) => { const p = robot(); p.productForm = { ...p.productForm!, shape: [{ name: "몸", primitive: "box", size, position: [0, 0, 0] }] as never, internals: [{ ref: "U1", label: "보드", size: [28, 52, 14], position: [0, 0, 0] }, { ref: "TOF1", label: "센서", size: [13, 18, 4], position: [0, 0, 14] }] }; return p; };
    expect(ids(small([36, 57, 13]))).toEqual(["tiny"]);
    expect(ids(small([60, 60, 40]))).toEqual([]);
    // 모터가 자리를 다 차지하는 물건은 기판으로 바꿔도 작아지지 않는다
    const motors = small([30, 30, 30]); motors.productForm!.internals = [{ ref: "SRV1", label: "서보", size: [23, 12, 29], position: [0, 0, 0] }, { ref: "SRV2", label: "서보", size: [29, 23, 29], position: [0, 0, 0] }];
    expect(ids(motors)).toEqual([]);
  });
  it("모듈로 나오지 않은 촘촘한 칩", () => {
    const chip = (valueOrModel: string) => { const p = band(); p.build!.blueprint.components.push({ ref: "IC1", type: "ic", valueOrModel, reason: "" }); return ids(p); };
    expect(chip("nPM1300 QFN-32")).toEqual(["bare"]);
    expect(chip("BMI270 LGA 브레이크아웃 모듈")).toEqual([]);
    expect(chip("ATmega328P DIP")).toEqual([]);
  });
  it("몸에 차는데 이은 곳이 많을 때", () => {
    const worn = { scope: { domains: ["wearable"] } };
    expect(ids(robot(worn))).toEqual(["shake"]);
    expect(ids(band(worn))).toEqual([]);
  });
  it("브레드보드의 구멍은 이을 곳으로 세지 않는다", () => {
    const p = robot(), pins = p.build!.blueprint.nets.flatMap((n) => n.members);
    expect(handJoints(p)).toBe(pins.filter((m) => !m.startsWith("BB1.")).length);
  });
});

describe("화면과 대장", () => {
  it("꺼낼 까닭이 없으면 카드가 없고, 있으면 까닭과 두 단추가 보인다", () => {
    expect(renderToStaticMarkup(createElement(PcbCard, { project: robot() }))).toBe("");
    const html = renderToStaticMarkup(createElement(PcbCard, { project: robot({ purpose: "sell" }) }));
    for (const text of [PCB_WORDS.title, "PCBA", "몇 주", "모듈 버전이 먼저", "의뢰서", "자료 묶음", "이을 곳이"]) expect(html).toContain(text);
    expect(html).not.toMatch(/\d원|넷리스트|거버|https?:/);
    const early = renderToStaticMarkup(createElement(PcbCard, { project: robot({ build: null, idea: "공장에 맡기고 싶어요" }) }));
    expect(early).toContain(PCB_WORDS.waiting);
    expect(early).not.toContain("/pcb");
  });
  it("대장은 pcb.suggest일 때만 먼저 꺼낸다", () => {
    expect(pcbBrief(robot())).toEqual({ suggest: false, reasons: [] });
    expect(pcbBrief(robot({ purpose: "sell" })).suggest).toBe(true);
    expect(SERVER_INSTRUCTIONS).toContain("pcb.suggest");
    for (const guide of [guideDocument({ dashboardUrl: "" }), guideDocument({ dashboardUrl: "" }, { skip: Object.values(GUIDE_PARTS) })]) { expect(guide).toContain("달그락은 기판을 설계하지 않는다"); expect(guide).toContain("하던 설계나 빌드를 멈추지 않는다"); }
  });
});

/** 넷리스트를 다시 읽는 작은 s-expression 읽기 */
type Sexp = string | Sexp[];
function parse(text: string): Sexp {
  const tokens = text.match(/"(?:\\.|[^"\\])*"|[()]|[^\s()"]+/g)!; let i = 0;
  const read = (): Sexp => { const t = tokens[i++]!; if (t !== "(") return t.startsWith('"') ? t.slice(1, -1).replace(/\\(.)/g, "$1") : t; const out: Sexp[] = []; while (tokens[i] !== ")") { if (i >= tokens.length) throw new Error("괄호가 닫히지 않았다"); out.push(read()); } i += 1; return out; };
  const out = read(); if (i !== tokens.length) throw new Error("남은 글이 있다"); return out;
}
const kids = (node: Sexp, name: string) => (node as Sexp[]).filter((x): x is Sexp[] => Array.isArray(x) && x[0] === name);
const val = (node: Sexp, name: string) => kids(node, name)[0]?.[1];

describe("넘기는 자료", () => {
  const p = robot({ purpose: "sell", oneLiner: "책상 친구" });
  p.messages.push({ id: "x", role: "user", text: "제 이름은 홍길동이에요", createdAt: "" } as never);
  const pack = pcbPackage(p)!;
  const wanted = p.build!.blueprint.nets.map((n) => ({ name: n.name, pins: n.members.filter((m) => !m.startsWith("BB1.")).sort() }));

  it("회로가 없으면 만들지 않는다", () => expect(pcbPackage(robot({ build: null }))).toBeNull());
  it("연결은 저장된 회로와 똑같고 브레드보드만 빠진다", () => {
    expect(pack.nets.map((n) => ({ name: n.name, pins: n.pins.map((x) => `${x.ref}.${x.pin}`).sort() }))).toEqual(wanted);
    expect(pack.parts.map((x) => x.ref)).toEqual(p.build!.blueprint.components.map((c) => c.ref).filter((r) => r !== "BB1"));
    expect(connectionsCsv(pack).split("\r\n").length - 2).toBe(wanted.flatMap((n) => n.pins).length);
  });
  it("KiCad 넷리스트를 다시 읽으면 같은 부품과 연결이 나온다", () => {
    p.build!.blueprint.components[0]!.reason = '따옴표 " 와 \\ 와 (괄호)';
    const tree = parse(kicadNetlist(pcbPackage(p)!));
    expect((tree as Sexp[])[0]).toBe("export");
    expect(val(tree, "version")).toBe("E");
    const comps = kids(kids(tree, "components")[0]!, "comp");
    expect(comps.map((c) => val(c, "ref"))).toEqual(pack.parts.map((x) => x.ref));
    expect(kids(kids(comps[0]!, "fields")[0]!, "field")[0]![2]).toBe('따옴표 " 와 \\ 와 (괄호)');
    expect(kids(kids(tree, "nets")[0]!, "net").map((n) => ({ name: val(n, "name"), pins: kids(n, "node").map((x) => `${val(x, "ref")}.${val(x, "pin")}`).sort() }))).toEqual(wanted);
  });
  it("모르는 것은 지어내지 않고 확인할 것에 적는다", () => {
    expect(pack.power).toBeNull();
    expect(pack.checks.join("\n")).toContain("전류를 아직 계산하지 않았어요");
    expect(pack.checks.join("\n")).toContain("모듈 버전이 아직 완성되지 않았어요");
    const dangling = robot(); dangling.build!.blueprint.nets.push({ name: "X", kind: "signal", members: ["U1.D5", "BB1.A1"] }); dangling.build!.blueprint.components.push({ ref: "Z9", type: "sensor", valueOrModel: "모르는 센서", reason: "" });
    const checks = pcbPackage(dangling)!.checks.join("\n");
    expect(checks).toContain("X: 이어지는 곳이 하나뿐");
    expect(checks).toContain("Z9 모르는 센서: 연결표에 없어요");
  });
  it("드라이버는 기판 위, 모터와 어댑터는 기판 밖, 창에 닿는 센서는 설계자가 정한다", () => {
    const place = Object.fromEntries(pack.parts.map((x) => [x.ref, x.place]));
    expect(place).toMatchObject({ U1: "board", DRV1: "board", SRV1: "wire", PSU1: "wire", C1: "board", TOF1: "review" });
  });
  it("확인할 것에 같은 말을 되풀이하지 않고, 브레드보드 이야기를 옮기지 않는다", () => {
    expect(pack.checks.filter((c) => c.includes("SG90"))).toHaveLength(1);
    expect(pack.checks.join("\n")).not.toContain("브레드보드");
    expect(pack.checks.join("\n")).toContain("모듈 배치에 필요한 크기(113×81.7×167mm)가 커요");
  });
  it("전원과 크기를 옮긴다", () => {
    const more = robot({ power: { source: { kind: "adapter", voltage: 5, maxCurrentMa: 3000 }, modes: [{ name: "움직임", dutyPct: 100, loads: [{ ref: "SRV1", currentMa: 220, basis: "assumed" }] }], regulatorEfficiency: 1, derating: 1, result: { avgCurrentMa: 220, peakCurrentMa: 700, hours: null, estimated: true, railWarnings: ["갈래 경고"] }, updatedAt: "" } });
    const got = pcbPackage(more)!, html = pcbBriefHtml(got);
    expect(got.power).toMatchObject({ peakMa: 700, loads: [{ ref: "SRV1", currentMa: 220, basis: "어림" }] });
    expect(got.size.bodies[0]!.outerMm).toEqual([88, 58, 26]);
    expect(got.size.modulesNeedMm).not.toBeNull();
    for (const text of ["최대 3000mA", "최대 700mA", "88×58×26mm", "갈래 경고"]) expect(html).toContain(text);
  });
  it("의뢰서는 없는 것을 밝히고, 사람의 말·값·업체를 넣지 않고, 글자를 안전하게 적는다", () => {
    const bad = robot({ name: "<script>alert(1)</script>" }), html = pcbBriefHtml(pcbPackage(bad)!);
    expect(html).not.toContain("<script>");
    expect(html).toContain("부품 배치, 선 그리기, 제작용 도면 파일은 없어요");
    const all = pcbFiles(pack).map((f) => f.content).join("\n");
    expect(all).not.toContain("홍길동");
    expect(all).not.toMatch(/\d원|JLC|PCBWay|한샘/i);
  });
  it("표가 수식으로 열리지 않는다", () => {
    const evil = robot(); evil.build!.blueprint.components[0]!.reason = '=HYPERLINK("x")';
    expect(partsCsv(pcbPackage(evil)!)).toContain(`"'=HYPERLINK(""x"")"`);
    expect(partsCsv(pack).startsWith("\uFEFF")).toBe(true);
  });
  it("묶음에는 파일 다섯이 들어 있다", () => {
    const zip = pcbZip(pack), found: Record<string, string> = {};
    for (let at = 0; zip.readUInt32LE(at) === 0x04034b50;) { const size = zip.readUInt32LE(at + 18), name = zip.readUInt16LE(at + 26), start = at + 30 + name, raw = zip.subarray(start, start + size); found[zip.subarray(at + 30, start).toString("utf8")] = (zip.readUInt16LE(at + 8) ? inflateRawSync(raw) : raw).toString("utf8"); at = start + size; }
    expect(Object.keys(found)).toEqual(["의뢰서.html", "parts.csv", "connections.csv", "netlist.net", "design.json"]);
    expect(JSON.parse(found["design.json"]!)).toMatchObject({ format: "dalgrak-pcb-handoff", nets: pack.nets });
  });
});
