import { makeZip } from "./code-space/zip";
import { currentSafety } from "./safety";
import { findCard, type PartCard } from "./parts/catalog";
import { partsList } from "./parts-list";
import { requiredInner, requiredOpenings } from "./housing-fit";
import { innerSpace, outerSize } from "./shape/record";
import { linksOf, unitsOf } from "./units";
import { VILLAGE_DESIGNER_PATH, isBreadboard, pcbHandoff, refOf, type PcbReason } from "./pcb-handoff";
import type { CircuitComponent, LocalProject } from "./project-types";

// 기판 설계자에게 넘기는 자료 묶음. 저장된 설계(회로·전원·크기)를 옮겨 적을 뿐이고 새 값을 만들지 않는다.
// 부품 배치, 선 그리기, 거버 파일은 없다. 모르는 값은 비우고 '확인할 것'에 적는다.
// 사용자의 이름과 대화는 넣지 않는다.
//
//   의뢰서.html        사람이 읽는 글 (휴대폰에서도 열리고 인쇄된다)
//   parts.csv          부품표
//   connections.csv    연결표 (한 줄 = 핀 하나)
//   netlist.net        같은 연결을 KiCad 넷리스트 형식으로. 풋프린트는 비어 있다
//   design.json        위의 값 전부 (기계용)

type Place = "board" | "wire" | "review";
const PLACE_LABEL: Record<Place, string> = { board: "기판 위", wire: "기판 밖(커넥터)", review: "설계자가 정함" };
export type PcbPart = { ref: string; model: string; kind: string; role: string; unit: string; place: Place; voltage: string; sizeMm: string; sources: string[]; warnings: string[] };
export type PcbPin = { ref: string; pin: string; /** 커넥터에 번호가 인쇄된 핀의 번호 */ physical: string };
export type PcbNet = { name: string; kind: "power" | "ground" | "signal"; pins: PcbPin[] };
export type PcbPackage = {
  project: { name: string; summary: string; version: number; behavior: string };
  reasons: PcbReason[];
  quantity: number | null;
  units: Array<{ id: string; name: string; role: string; count: number; board: string; pins: Array<{ symbol: string; pin: number; role: string }> }>;
  links: Array<{ from: string; to: string; kind: string; note: string }>;
  parts: PcbPart[];
  nets: PcbNet[];
  power: null | { source: string; averageMa: number; peakMa: number; hours: number | null; estimated: boolean; rails: Array<{ name: string; voltage: number; peakMa: number | null; from: string }>; loads: Array<{ mode: string; dutyPct: number; ref: string; currentMa: number; basis: string }>; warnings: string[] };
  size: { bodies: Array<{ name: string; outerMm: number[]; innerMm: number[] | null; wallMm: number | null; round: boolean }>; modulesNeedMm: number[] | null; openings: Array<{ name: string; where: string; sizeMm: number[]; part: string }>; environment: string[] };
  safety: string[];
  assumptions: string[];
  /** 확인하지 못했거나 어긋난 것. 설계자가 먼저 볼 것 */
  checks: string[];
};

const BASIS: Record<string, string> = { card_typical: "부품 자료의 보통 값", card_max: "부품 자료의 최대 값", datasheet: "데이터시트", measured: "잰 값", assumed: "어림" };
const ROLE: Record<string, string> = { digital_input: "켜짐·꺼짐 읽기", analog_input: "세기 읽기", digital_output: "켜고 끄기", pwm_output: "세기 조절", servo: "서보" };
const SOURCE: Record<string, string> = { usb: "USB", battery: "전지", adapter: "어댑터" };
const r1 = (n: number) => Math.round(n * 10) / 10;
const uniq = <T,>(list: T[]) => [...new Set(list)];

/** 기판 위에 둘지, 커넥터로 이을지의 첫 제안. 전선 끝에 달리는 것(모터·어댑터·전지)만 밖으로 본다 */
function placeOf(c: CircuitComponent, card: PartCard | null): Place {
  const words = `${c.type} ${c.valueOrModel}`;
  // 모터를 움직이는 보드(드라이버)와 전지를 충전하는 보드는 기판 위에 올라가는 회로다
  if (/드라이버|driver|충전\s?(모듈|보드)|charger/i.test(words)) return "board";
  if (card?.isMotor || /motor|servo|actuator|모터|서보|펌프|솔레노이드|어댑터|adapter|전지|배터리|batter|LiPo|18650|스피커|speaker|로드셀/i.test(words)) return "wire";
  if (/^(board|module|passive|indicator|connector|sensor|display|input|audio|power)$/i.test(card?.type ?? c.type)) return /display|화면/i.test(card?.type ?? c.type) ? "review" : "board";
  return "review";
}

export function pcbPackage(project: LocalProject): PcbPackage | null {
  const bp = project.build?.blueprint;
  if (!bp?.nets.length) return null;
  const units = unitsOf(bp);
  const unitName = (ref: string) => units.length > 1 ? units.filter((u) => u.refs.includes(ref)).map((u) => u.name).join(", ") || "함께 씀" : "";
  const dropped = new Set(bp.components.filter(isBreadboard).map((c) => c.ref));
  const builtin = bp.components.filter((c) => c.connection === "builtin");
  const rows = partsList(project).rows;
  const kept = bp.components.filter((c) => !dropped.has(c.ref));
  const checks: string[] = [], unknown = new Map<string, string[]>();

  // 밖으로 나와야 하는 부품은 기판의 자리와 구멍의 자리가 맞아야 해서 설계자가 정한다
  const atWall = new Set(requiredOpenings(project.productForm).map((o) => o.linkedRef));
  const parts = kept.map((c): PcbPart => {
    const card = findCard(c.catalogId);
    const form = project.productForm?.internals.find((p) => p.ref === c.ref);
    const row = rows.find((r) => r.ref === c.ref);
    const size = card?.dimensionsMm ? card.dimensionsMm.map((v) => v ?? "?").join("×") : form ? `${form.size.join("×")}${form.sizeBasis === "measured" || form.sizeBasis === "datasheet" ? "" : " (어림)"}` : "";
    if (!card && c.connection !== "builtin" && !/passive|resistor|capacitor|저항|콘덴서|커패시터|다이오드/i.test(c.type)) unknown.set(c.valueOrModel, [...(unknown.get(c.valueOrModel) ?? []), c.ref]);
    return {
      ref: c.ref, model: c.valueOrModel, kind: card?.type ?? c.type, role: c.reason, unit: unitName(c.ref), place: c.connection === "builtin" || (atWall.has(c.ref) && placeOf(c, card) === "board") ? "review" : placeOf(c, card),
      voltage: card?.voltageMin != null && card.voltageMax != null ? `${card.voltageMin}~${card.voltageMax}V` : "", sizeMm: size,
      sources: uniq([...(row?.sources ?? []).map((s) => s.url), ...(card?.sourceUrls ?? [])]), warnings: card?.warnings ?? []
    };
  });

  if (unknown.size) checks.push(`달그락에 자료가 없어 핀 순서와 전압을 확인하지 못한 부품: ${[...unknown].map(([model, refs]) => `${model} (${refs.join(", ")})`).join(", ")}. 데이터시트로 확인해 주세요.`);

  const seen = new Map<string, string>();
  const refs = new Set(kept.map((c) => c.ref));
  const nets: PcbNet[] = [];
  for (const net of bp.nets) {
    const pins = uniq(net.members).filter((m) => !dropped.has(refOf(m))).map((m): PcbPin => {
      const ref = refOf(m), pin = m.slice(ref.length + 1);
      const same = seen.get(m);
      if (same && same !== net.name) checks.push(`${m}: 연결 ${same}과 ${net.name} 두 곳에 있어요.`);
      seen.set(m, net.name);
      if (!refs.has(ref)) checks.push(`${m}: 부품표에 없는 부품이에요.`);
      const physical = findCard(kept.find((c) => c.ref === ref)?.catalogId)?.pins.find((p) => p.name === pin || p.aliases?.includes(pin))?.physical;
      return { ref, pin, physical: physical?.join("/") ?? "" };
    });
    if (pins.length < 2) { if (pins.length) checks.push(`${net.name}: 이어지는 곳이 하나뿐이에요 (${pins[0]!.ref}.${pins[0]!.pin}).`); if (!pins.length) continue; }
    nets.push({ name: net.name, kind: net.kind, pins });
  }
  const wired = new Set(nets.flatMap((n) => n.pins.map((p) => p.ref)));
  for (const c of kept) if (!wired.has(c.ref) && c.connection !== "builtin") checks.push(`${c.ref} ${c.valueOrModel}: 연결표에 없어요. 끼우는 방식이면 그 자리를 정해 주세요.`);
  for (const c of builtin) checks.push(`${c.ref} ${c.valueOrModel}: 지금은 산 보드 안에 들어 있어요. 보드를 칩으로 바꾸면 따로 넣어야 해요.`);
  // 부품 자료가 없다는 말은 위에서 한 줄로 했고, 브레드보드에 꽂는 이야기는 기판과 상관없다
  for (const f of project.build!.checks) if (f.verdict !== "pass" && f.severity !== "info" && f.id !== "CARD_MISSING" && !/브레드보드|점퍼선/.test(f.message)) checks.push(f.message);

  const p = project.power;
  if (!p) checks.push("전류를 아직 계산하지 않았어요. 전원 부품의 용량은 다시 계산해 주세요.");
  else checks.push(...p.result.railWarnings);
  const record = project.shapeRecord?.bodies ?? [];
  const e = bp.enclosure;
  const bodies = record.length
    ? record.map((b) => ({ name: b.name, outerMm: outerSize(b.shell).map(r1), innerMm: innerSpace(b.shell)?.size.map(r1) ?? null, wallMm: b.shell.kind === "mesh" ? null : b.shell.wall, round: b.shell.kind === "cylinder" }))
    : bp.sizeUnknown ? []
    : [{ name: "완성품", outerMm: [e.widthMm, e.depthMm, e.heightMm], innerMm: [e.widthMm - 2 * e.wallMm, e.depthMm - 2 * e.wallMm, e.heightMm - 2 * e.wallMm].map(r1), wallMm: e.wallMm, round: false }];
  if (!record.length && bp.sizeUnknown) checks.push("겉 크기를 아직 정하지 않았어요. 기판 크기를 정하기 전에 정해 주세요.");
  else if (!record.length) checks.push("외형의 실제 치수 기록이 없어 회로에 적힌 크기를 옮겼어요. 기판 크기를 정하기 전에 다시 재 주세요.");
  const need = requiredInner(project.productForm)?.innerMm ?? null;
  const fits = (inner: number[] | null) => !need || !inner || [...need].sort((a, b) => a - b).every((v, i) => v <= [...inner].sort((a, b) => a - b)[i]!);
  if (bodies.length === 1 && !fits(bodies[0]!.innerMm)) checks.push(`적힌 안쪽 크기(${bodies[0]!.innerMm!.join("×")}mm)보다 지금 모듈 배치에 필요한 크기(${need!.join("×")}mm)가 커요. 어느 쪽이 맞는지 먼저 정해 주세요.`);
  const env = project.housing?.environment;
  if (project.referenceBuild) checks.push("공개된 원작을 들여온 설계예요. 기판을 만들거나 팔기 전에 원작의 라이선스 조건을 확인해 주세요.");
  if ((project.release?.status ?? "building") !== "complete" ) checks.push("모듈 버전이 아직 완성되지 않았어요. 잘 되는 것을 본 뒤에 기판을 주문해 주세요.");
  const handoff = pcbHandoff(project);

  return {
    project: { name: project.name, summary: project.oneLiner ?? "", version: project.release?.current ?? 1, behavior: bp.firmware.behavior },
    reasons: handoff.reasons, quantity: handoff.quantity,
    units: units.map((u) => ({ id: u.id, name: u.name, role: u.role, count: u.count, board: u.board, pins: u.firmware.pinAssignments.map((a) => ({ symbol: a.symbol, pin: a.pin, role: a.role })) })),
    links: linksOf(bp).map((l) => ({ from: l.from, to: l.to, kind: l.kind, note: l.note })),
    parts, nets,
    power: p ? {
      source: `${SOURCE[p.source.kind]}${p.source.part ? ` · ${p.source.part}` : ""} · ${p.source.voltage}V${p.source.capacityMah ? ` · ${p.source.capacityMah}mAh` : ""}${p.source.maxCurrentMa ? ` · 최대 ${p.source.maxCurrentMa}mA` : ""}`,
      averageMa: p.result.avgCurrentMa, peakMa: p.result.peakCurrentMa, hours: p.result.hours, estimated: p.result.estimated,
      rails: (p.rails ?? []).map((r) => ({ name: r.name, voltage: r.voltage, from: r.from === "source" ? "전원에서 바로" : r.from, peakMa: p.result.rails?.find((x) => x.name === r.name)?.peakMa ?? null })),
      loads: p.modes.flatMap((m) => m.loads.map((l) => ({ mode: m.name, dutyPct: m.dutyPct, ref: l.ref, currentMa: l.currentMa, basis: BASIS[l.basis] ?? l.basis }))),
      warnings: p.result.railWarnings
    } : null,
    size: {
      bodies, modulesNeedMm: need,
      openings: requiredOpenings(project.productForm).map((o) => ({ name: o.name, where: o.where, sizeMm: o.sizeMm, part: o.linkedRef ?? "" })),
      environment: env ? [{ indoor: "실내", outdoor: "실외", both: "실내·실외" }[env.indoorOutdoor], { none: "", splash: "물이 튐", rain: "비를 맞음", submerge: "물에 잠김" }[env.water], env.skinContact ? "피부에 닿음" : "", env.childUse ? "아이가 씀" : ""].filter(Boolean) : []
    },
    safety: currentSafety(project).items.map((i) => i.text),
    assumptions: [...bp.assumptions, ...bp.humanChecks],
    checks: uniq(checks)
  };
}

// ── 파일로 적기 ─────────────────────────────────────────────────────────────

/** 표 계산 프로그램이 수식으로 읽지 않게 하고(=, +, -, @로 시작하는 글), 쉼표·따옴표를 감싼다 */
function cell(value: string | number): string {
  let text = String(value).replace(/\r?\n/g, " ");
  if (/^[=+\-@\t]./.test(text) && !/^[+-]?\d+(\.\d+)?V?$/i.test(text)) text = `'${text}`;
  return /[",]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
/** 앞의 BOM은 엑셀이 한글을 바르게 읽게 한다 */
const csv = (rows: Array<Array<string | number>>) => `\uFEFF${rows.map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
export const partsCsv = (p: PcbPackage) => csv([["번호", "부품", "종류", "하는 일", "장치", "자리 제안", "동작 전압", "크기 mm", "자료 주소"], ...p.parts.map((x) => [x.ref, x.model, x.kind, x.role, x.unit, PLACE_LABEL[x.place], x.voltage, x.sizeMm, x.sources.join(" ")])]);
export const connectionsCsv = (p: PcbPackage) => csv([["연결", "종류", "부품", "핀", "핀 번호", "부품 이름"], ...p.nets.flatMap((n) => n.pins.map((x) => [n.name, { power: "전원", ground: "GND", signal: "신호" }[n.kind], x.ref, x.pin, x.physical, p.parts.find((c) => c.ref === x.ref)?.model ?? ""]))]);

const q = (text: string) => `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\s+/g, " ")}"`;
/** KiCad 넷리스트(s-expression, version E). 핀은 산 모듈에 적힌 이름이고 풋프린트는 비워 둔다: 어떤 풋프린트를 쓸지는 설계자가 정한다 */
export function kicadNetlist(p: PcbPackage): string {
  return [
    "(export (version \"E\")",
    `  (design (source ${q(p.project.name)}) (tool "dalgrak"))`,
    "  (components",
    ...p.parts.map((c) => `    (comp (ref ${q(c.ref)}) (value ${q(c.model)}) (footprint "") (fields (field (name "Role") ${q(c.role)})${c.sources[0] ? ` (field (name "Reference") ${q(c.sources[0])})` : ""}))`),
    "  )",
    "  (nets",
    ...p.nets.map((n, i) => `    (net (code ${q(String(i + 1))}) (name ${q(n.name)})${n.pins.map((x) => ` (node (ref ${q(x.ref)}) (pin ${q(x.pin)}))`).join("")})`),
    "  )",
    ")", ""
  ].join("\n");
}

const h = (text: string | number) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const table = (head: string[], rows: Array<Array<string | number>>) => `<div class="t"><table><thead><tr>${head.map((x) => `<th>${h(x)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((x) => `<td>${h(x)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const list = (items: string[]) => `<ul>${items.map((x) => `<li>${h(x)}</li>`).join("")}</ul>`;

/** 사람이 읽는 의뢰서. 파일 하나로 열리고 바깥 주소를 부르지 않는다 */
export function pcbBriefHtml(p: PcbPackage): string {
  const dims = (v: number[] | null) => v ? `${v.join("×")}mm` : "모름";
  const pw = p.power;
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(p.project.name)} 기판 의뢰서</title><style>
body{margin:0 auto;max-width:860px;padding:24px 18px 60px;font:15px/1.65 system-ui,-apple-system,"Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",sans-serif;color:#22302d;background:#fff;word-break:keep-all;overflow-wrap:anywhere}
h1{font-size:23px;line-height:1.35;margin:0 0 4px}h2{font-size:17px;margin:30px 0 8px;padding-top:14px;border-top:1px solid #d5e3df}p{margin:6px 0}ul{margin:6px 0;padding-left:20px}li{margin:3px 0}
.m{color:#5d6f6a;font-size:13.5px}.w{background:#fff6e5;border-radius:10px;padding:10px 14px}.t{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:13px}th,td{border:1px solid #d5e3df;padding:6px 8px;text-align:left;vertical-align:top;min-width:52px}th{background:#eef6f4;white-space:nowrap}
@media print{body{padding:0;max-width:none}h2{break-after:avoid}tr{break-inside:avoid}}</style></head><body>
<h1>${h(p.project.name)} 기판 의뢰서</h1><p class="m">v${p.project.version} 설계 기준 · 기판 설계자가 시작할 때 보는 자료</p>
${p.project.summary ? `<p>${h(p.project.summary)}</p>` : ""}${p.project.behavior ? `<p>${h(p.project.behavior)}</p>` : ""}
<div class="w"><p><b>이 자료에 없는 것</b> 부품 배치, 선 그리기, 제작용 도면 파일은 없어요. 산 모듈과 선으로 만든 설계를 옮겨 적은 자료예요.</p></div>
<h2>부탁할 것</h2>${list([...p.reasons.map((r) => r.text), `만들 개수: ${p.quantity ? `${p.quantity}개` : "정하지 않았어요"}`, "산 모듈을 그대로 꽂는 기판으로 할지, 칩으로 바꿀지 제안해 주세요.", "칩으로 바꾸면 둘레 부품과 코드가 달라질 수 있어요. 바뀌는 곳을 알려 주세요.", "시제품을 먼저 만들어 확인한 뒤 수량을 주문하고 싶어요."])}
<h2>확인할 것</h2>${list(p.checks)}
${p.units.length > 1 || p.units.some((u) => u.count > 1) ? `<h2>장치</h2>${table(["장치", "하는 일", "보드", "대수"], p.units.map((u) => [u.name, u.role, u.board, u.count]))}${p.links.length ? list(p.links.map((l) => `${l.from} → ${l.to}: ${l.kind}${l.note ? ` · ${l.note}` : ""}`)) : ""}` : ""}
<h2>부품 ${p.parts.length}개</h2><p class="m">자리는 달그락의 제안이에요. 설계자가 바꿔도 돼요.</p>${table(["번호", "부품", "하는 일", "자리", "전압", "크기 mm"], p.parts.map((x) => [x.ref, x.model, x.role, PLACE_LABEL[x.place], x.voltage || "모름", x.sizeMm || "모름"]))}
<h2>연결 ${p.nets.length}줄</h2><p class="m">핀은 산 모듈에 적힌 이름이에요. 칩의 핀 번호가 아니에요.</p>${table(["연결", "종류", "이어지는 핀"], p.nets.map((n) => [n.name, { power: "전원", ground: "GND", signal: "신호" }[n.kind], n.pins.map((x) => `${x.ref}.${x.pin}`).join(", ")]))}
${p.units.some((u) => u.pins.length) ? `<h2>코드가 쓰는 핀</h2><p class="m">핀을 옮기면 코드도 함께 고쳐야 해요.</p>${table(["장치", "이름", "핀", "쓰임"], p.units.flatMap((u) => u.pins.map((x) => [u.name, x.symbol, x.pin, ROLE[x.role] ?? x.role])))}` : ""}
<h2>전원</h2>${pw ? `${list([pw.source, `평균 ${r1(pw.averageMa)}mA · 최대 ${r1(pw.peakMa)}mA${pw.estimated ? " (어림 값이 들어 있어요)" : ""}`, ...(pw.hours != null ? [`쓰는 시간 약 ${r1(pw.hours)}시간`] : [])])}${pw.rails.length ? table(["전원 갈래", "전압", "최대 전류", "만드는 곳"], pw.rails.map((r) => [r.name, `${r.voltage}V`, r.peakMa == null ? "모름" : `${r1(r.peakMa)}mA`, r.from])) : ""}${table(["부품", "때", "전류", "근거"], pw.loads.map((l) => [l.ref, `${l.mode} (${l.dutyPct}%)`, `${l.currentMa}mA`, l.basis]))}` : "<p>아직 계산하지 않았어요.</p>"}
<h2>크기</h2>${table(["몸체", "바깥", "안쪽", "벽"], p.size.bodies.map((b) => [`${b.name}${b.round ? " (원통)" : ""}`, dims(b.outerMm), dims(b.innerMm), b.wallMm == null ? "모름" : `${b.wallMm}mm`]))}${p.size.modulesNeedMm ? `<p>지금 모듈 배치에 필요한 안쪽: ${dims(p.size.modulesNeedMm)}</p>` : ""}${p.size.openings.length ? `<p><b>밖으로 나와야 하는 곳</b></p>${list(p.size.openings.map((o) => `${o.name}${o.part ? ` (${o.part})` : ""}: ${o.where} · ${o.sizeMm.join("×")}mm`))}` : ""}${p.size.environment.length ? `<p>쓰는 곳: ${h(p.size.environment.join(", "))}</p>` : ""}
${p.safety.length ? `<h2>안전</h2>${list(p.safety)}` : ""}${p.assumptions.length ? `<h2>가정한 것</h2>${list(p.assumptions)}` : ""}
<h2>다음 순서</h2>${list(["기판 설계자에게 이 의뢰서와 자료 묶음을 전해요.", "제작사에 직접 주문하려면 기판 도면 파일이 먼저 있어야 해요. 이 자료만으로는 주문할 수 없어요.", "팔 물건이면 전파·전기 안전 인증이 필요한지 설계 전에 확인해요.", ...(VILLAGE_DESIGNER_PATH ? ["달그락 마을에서 설계자를 찾을 수 있어요."] : [])])}
<p class="m">자료 묶음: parts.csv 부품표 · connections.csv 연결표 · netlist.net KiCad 넷리스트(풋프린트는 비어 있어요) · design.json 전체 값</p>
</body></html>
`;
}

export function pcbFiles(p: PcbPackage): Array<{ path: string; content: string }> {
  return [
    { path: "의뢰서.html", content: pcbBriefHtml(p) },
    { path: "parts.csv", content: partsCsv(p) },
    { path: "connections.csv", content: connectionsCsv(p) },
    { path: "netlist.net", content: kicadNetlist(p) },
    { path: "design.json", content: `${JSON.stringify({ format: "dalgrak-pcb-handoff", version: 1, ...p }, null, 2)}\n` }
  ];
}
export const pcbZip = (p: PcbPackage, at?: Date) => makeZip(pcbFiles(p).map((f) => ({ ...f, ...(at ? { at } : {}) })));
