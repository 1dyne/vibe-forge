import { holeText } from "./breadboard";
import type { BreadEnd, BreadHole, GuideConnection, GuidePin, GuideStep, PrintJob, WireColor } from "./types";

// 단계마다의 그림을 회로 기록에서 그린다(SVG 글). 바깥 그림 파일을 쓰지 않는다.
//
// 그림은 '어느 부품의 어느 글자에 무엇을 대는지'만 보여 준다. 부품을 왼쪽·오른쪽 카드로 놓고,
// 이번 단계에 쓰는 핀만 인쇄된 이름으로 적고, 선은 실제로 쓸 선의 색으로 긋는다.
// 확인 단계는 리드 두 개를 그 핀에 올리고 멀티미터 모드를 아래에 적는다.
// 색은 CSS 변수(--bgd-*)를 따르고, 없으면 밝은 화면·어두운 화면 기본값을 쓴다(그림 파일로 열어도 된다).

const W = 320;
export const WIRE_HEX: Record<WireColor, string> = { red: "#e5484d", black: "#30383a", yellow: "#f2c230", green: "#3fa66b", blue: "#3b82d6", orange: "#f08c3a", white: "#f6f7f7", purple: "#8e63ce" };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const STYLE = `<style>
.bgd{--i:var(--bgd-ink,#1f2e2b);--m:var(--bgd-muted,#5a6c68);--c:var(--bgd-card,#ffffff);--l:var(--bgd-line,#cfe0db);--b:var(--bgd-bg,#f1f8f6);--k:var(--bgd-mint,#9DD2C8);font-family:inherit}
.bgd .bg{fill:var(--b)}.bgd .card{fill:var(--c);stroke:var(--l);stroke-width:1.5}.bgd .name{fill:var(--i);font-size:12px;font-weight:600}
.bgd .pin{fill:var(--i);font-size:11px;font-weight:600}.bgd .dim{fill:var(--m);font-size:10px}.bgd .dot{fill:var(--c);stroke:var(--i);stroke-width:1.6}
.bgd .halo{fill:none;stroke:var(--k);stroke-width:3}.bgd .under{fill:none;stroke:var(--i);stroke-opacity:.55;stroke-linecap:round}.bgd .wire{fill:none;stroke-linecap:round}
.bgd .ink{fill:none;stroke:var(--i);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.bgd .mint{fill:var(--k)}.bgd .chip{fill:var(--k);fill-opacity:.35;stroke:var(--k)}
</style>`;

const open = (height: number, label: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${height}" class="bgd" role="img" aria-label="${esc(label)}">${STYLE}<rect class="bg" width="${W}" height="${height}" rx="14"/>`;

type Card = { ref: string; name: string; pins: GuidePin[]; x: number; y: number; w: number; h: number; side: "left" | "right" };
const ROW = 26, HEAD = 30, CARD_W = 118;

function layout(connections: GuideConnection[], extra: Array<{ a: GuidePin; b: GuidePin }>): { cards: Card[]; height: number } {
  const pairs = [...connections.map((c) => ({ a: c.from, b: c.to })), ...extra];
  const refs: string[] = [];
  for (const p of pairs) for (const pin of [p.a, p.b]) if (!refs.includes(pin.ref)) refs.push(pin.ref);
  const pinsOf = (ref: string) => { const seen = new Map<string, GuidePin>(); for (const p of pairs) for (const pin of [p.a, p.b]) if (pin.ref === ref) seen.set(pin.pin, pin); return [...seen.values()]; };
  // 한 부품 안의 두 핀을 짚는 확인(전원↔GND)은 카드 하나만 가운데 둔다
  if (refs.length === 1) {
    const pins = pinsOf(refs[0]);
    const h = HEAD + pins.length * ROW + 10;
    return { cards: [{ ref: refs[0], name: pins[0].partName, pins, x: (W - 150) / 2, y: 16, w: 150, h, side: "left" }], height: h + 32 };
  }
  const left = refs[0], rights = refs.slice(1);
  const cards: Card[] = [];
  const leftPins = pinsOf(left);
  let y = 16;
  for (const ref of rights) {
    const pins = pinsOf(ref);
    const h = HEAD + pins.length * ROW + 10;
    cards.push({ ref, name: pins[0].partName, pins, x: W - 16 - CARD_W, y, w: CARD_W, h, side: "right" });
    y += h + 10;
  }
  const rightBottom = y - 10;
  const lh = Math.max(HEAD + leftPins.length * ROW + 10, rightBottom - 16);
  cards.unshift({ ref: left, name: leftPins[0].partName, pins: leftPins, x: 16, y: 16, w: CARD_W, h: lh, side: "left" });
  return { cards, height: Math.max(lh, rightBottom - 16) + 32 };
}

function pinPoint(cards: Card[], pin: GuidePin): { x: number; y: number; card: Card } | null {
  const card = cards.find((c) => c.ref === pin.ref);
  if (!card) return null;
  const index = card.pins.findIndex((p) => p.pin === pin.pin);
  const spread = card.side === "left" && card.pins.length ? (card.h - HEAD - 10) / card.pins.length : ROW;
  return { x: card.side === "left" ? card.x + card.w - 12 : card.x + 12, y: card.y + HEAD + spread * index + spread / 2, card };
}

function drawCards(cards: Card[]): string {
  return cards.map((card) => {
    const pins = card.pins.map((pin) => {
      const pt = pinPoint(cards, pin)!;
      const tx = card.side === "left" ? pt.x - 10 : pt.x + 10;
      return `<circle class="dot" cx="${pt.x}" cy="${pt.y}" r="4.5"/><text class="pin" x="${tx}" y="${pt.y + 4}" text-anchor="${card.side === "left" ? "end" : "start"}">${esc(clip(pin.label, 12))}</text>`;
    }).join("");
    return `<rect class="card" x="${card.x}" y="${card.y}" width="${card.w}" height="${card.h}" rx="10"/><text class="name" x="${card.x + 10}" y="${card.y + 19}">${esc(clip(card.name, 13))}</text>${pins}`;
  }).join("");
}

function drawWire(cards: Card[], c: GuideConnection, emphasis: boolean): string {
  const a = pinPoint(cards, c.from), b = pinPoint(cards, c.to);
  if (!a || !b) return "";
  const bend = Math.max(30, Math.abs(b.x - a.x) / 2);
  const d = a.card === b.card ? `M${a.x} ${a.y} C${a.x + 46} ${a.y}, ${b.x + 46} ${b.y}, ${b.x} ${b.y}` : `M${a.x} ${a.y} C${a.x + bend} ${a.y}, ${b.x - bend} ${b.y}, ${b.x} ${b.y}`;
  const halo = emphasis ? `<circle class="halo" cx="${a.x}" cy="${a.y}" r="8.5"/><circle class="halo" cx="${b.x}" cy="${b.y}" r="8.5"/>` : "";
  return `<path class="under" d="${d}" stroke-width="6.5"/><path class="wire" d="${d}" stroke="${WIRE_HEX[c.color]}" stroke-width="4" data-color="${c.color}"/>${halo}`;
}

/** 리드 두 개(빨강·검정)를 핀에 올린다 */
function drawProbes(cards: Card[], probes: Array<{ a: GuidePin; b: GuidePin }>): string {
  return probes.slice(0, 3).map((p) => [[p.a, WIRE_HEX.red], [p.b, WIRE_HEX.black]].map(([pin, color]) => {
    const pt = pinPoint(cards, pin as GuidePin);
    if (!pt) return "";
    const dir = pt.card.side === "left" ? 1 : -1;
    return `<g data-probe="${esc((pin as GuidePin).label)}"><path class="under" d="M${pt.x} ${pt.y} l${dir * 20} -14" stroke-width="6.5"/><path class="wire" d="M${pt.x} ${pt.y} l${dir * 20} -14" stroke="${color}" stroke-width="4"/><circle class="halo" cx="${pt.x}" cy="${pt.y}" r="8.5"/></g>`;
  }).join("")).join("");
}

function meterBadge(height: number, mode: string | null, expect: string): string {
  const y = height - 24;
  const glyph = mode === "DC 전압" ? `<text class="name" x="30" y="${y + 13}">V</text>` : `<path class="ink" d="M24 ${y + 9}h4l4 -4v8l-4 -4M36 ${y + 5}c2 2 2 6 0 8M40 ${y + 2}c4 4 4 10 0 14"/>`;
  return `<rect class="chip" x="16" y="${y - 2}" width="${W - 32}" height="22" rx="11"/>${mode ? glyph : `<path class="ink" d="M22 ${y + 9}c4 -6 12 -6 16 0c-4 6 -12 6 -16 0Z"/><circle class="mint" cx="30" cy="${y + 9}" r="2.4"/>`}<text class="pin" x="50" y="${y + 13}">${esc(clip(expect, 30))}</text>`;
}

function connectionDiagram(step: GuideStep): string {
  const probes = step.check?.probes ?? [];
  const { cards, height } = layout(step.connections, probes);
  const total = height + (step.check ? 30 : 0);
  const wires = step.connections.map((c) => drawWire(cards, c, !step.check)).join("");
  return `${open(total, step.title)}${drawCards(cards)}${wires}${step.check ? drawProbes(cards, probes) + meterBadge(total, step.check.meter, step.check.expect) : ""}</svg>`;
}

/** 프린터 판 위에 조각을 실제 비율로 놓는다 */
function printDiagram(step: GuideStep, jobs: PrintJob[]): string {
  const height = 190;
  const sized = jobs.filter((j) => j.sizeMm);
  const bed = { x: 40, y: 22, w: 240, h: 120 };
  let body = `<rect class="card" x="${bed.x}" y="${bed.y}" width="${bed.w}" height="${bed.h}" rx="8"/><path class="ink" d="M${bed.x + 10} ${bed.y - 8}h${bed.w - 20}M${W / 2} ${bed.y - 8}v8"/>`;
  if (sized.length) {
    const totalW = sized.reduce((sum, j) => sum + j.sizeMm![0], 0), maxH = Math.max(...sized.map((j) => j.sizeMm![1]));
    const scale = Math.min((bed.w - 20 - (sized.length - 1) * 8) / totalW, (bed.h - 48) / maxH);
    let x = bed.x + (bed.w - (totalW * scale + (sized.length - 1) * 8)) / 2, last = -99, up = false;
    for (const job of sized) {
      const w = job.sizeMm![0] * scale, h = job.sizeMm![1] * scale;
      const y = bed.y + (bed.h - 34 - h) / 2;
      // 작은 조각이 나란하면 이름이 겹친다: 한 줄 올려 쓴다
      const mid = x + w / 2; up = !up && mid - last < 62; last = mid;
      body += `<rect class="chip" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="3" data-region="${esc(job.regionId)}"/><text class="dim" x="${(x + w / 2).toFixed(1)}" y="${bed.y + bed.h - (up ? 18 : 6)}" text-anchor="middle">${esc(clip(job.name, 6))}</text>`;
      x += w + 8;
    }
    const big = [...sized].sort((a, b) => b.sizeMm![0] * b.sizeMm![1] - a.sizeMm![0] * a.sizeMm![1])[0];
    body += `<text class="pin" x="${W / 2}" y="${bed.y + bed.h + 20}" text-anchor="middle">${big.sizeMm!.join("×")}mm</text>`;
  } else {
    body += `<rect class="chip" x="${W / 2 - 30}" y="${bed.y + 34}" width="60" height="40" rx="4"/>`;
  }
  const minutes = step.waitMinutes;
  if (minutes != null) body += `<circle class="ink" cx="${W / 2 - 44}" cy="${height - 18}" r="7"/><path class="ink" d="M${W / 2 - 44} ${height - 22}v4l3 2"/><text class="pin" x="${W / 2 - 30}" y="${height - 14}">${Math.floor(minutes / 60)}:${String(Math.round(minutes % 60)).padStart(2, "0")}</text>`;
  return `${open(height, step.title)}${body}</svg>`;
}

/** 하우징: 상자에 조각을 내려놓는 그림 */
function housingDiagram(step: GuideStep): string {
  const height = 170;
  const name = step.parts[0]?.name ?? "";
  const closing = step.kind === "close";
  const body = `<path class="card" d="M70 96h180v44a10 10 0 0 1 -10 10h-160a10 10 0 0 1 -10 -10Z"/>`
    + `<rect class="chip" x="${closing ? 64 : 110}" y="${closing ? 44 : 40}" width="${closing ? 192 : 100}" height="${closing ? 20 : 34}" rx="6"/>`
    + `<path class="ink" d="M160 ${closing ? 70 : 80}v14m-6 -6l6 6l6 -6"/>`
    + `<text class="name" x="160" y="30" text-anchor="middle">${esc(clip(name, 16))}</text>`;
  return `${open(height, step.title)}${body}</svg>`;
}

const GLYPH: Partial<Record<GuideStep["kind"], string>> = {
  flash: `<rect class="card" x="100" y="40" width="120" height="60" rx="8"/><path class="ink" d="M160 100v26M148 126h24v14h-24ZM160 82v-24m-8 8l8 -8l8 8"/>`,
  tryout: `<rect class="chip" x="122" y="34" width="76" height="46" rx="10"/><path class="ink" d="M104 112c10 -18 26 -24 44 -22h30c8 0 8 12 0 12h-22M104 112v22c24 10 56 10 86 -8c8 -5 3 -14 -6 -10l-22 8"/>`,
  wait: `<circle class="card" cx="160" cy="82" r="44"/><path class="ink" d="M160 54v28l18 12"/>`,
  print_collect: `<rect class="card" x="60" y="104" width="200" height="14" rx="5"/><rect class="chip" x="120" y="56" width="80" height="40" rx="5"/><path class="ink" d="M160 50v-22m-7 7l7 -7l7 7"/>`
};

/** 정해 둔 종류. 이 밖의 말은 달그락이 자유롭게 적은 것이다 */
export const KNOWN_KINDS: ReadonlySet<string> = new Set(["prepare", "print_start", "print_watch", "print_collect", "place", "wire", "solder", "check", "wait", "flash", "housing", "close", "tryout", "fix"]);
/** 두루 쓰는 그림: 작업대 위의 물건과 렌치 */
const GENERIC = `<rect class="card" x="56" y="116" width="208" height="12" rx="5"/><rect class="chip" x="84" y="66" width="76" height="50" rx="9"/><path class="ink" d="M190 108l34 -34M224 74a13 13 0 1 0 17 -17l-8 9l-9 -1l-1 -9l8 -8"/>`;

function chipsDiagram(step: GuideStep): string {
  const names = step.parts.slice(0, 8).map((p) => clip(p.name, 9));
  const cols = 2, w = 136, h = 28;
  const rows = Math.max(1, Math.ceil(names.length / cols));
  const height = 24 + rows * (h + 8) + 8;
  const chips = names.map((name, i) => { const x = 20 + (i % cols) * (w + 8), y = 16 + Math.floor(i / cols) * (h + 8); return `<rect class="card" x="${x}" y="${y}" width="${w}" height="${h}" rx="8"/><circle class="mint" cx="${x + 14}" cy="${y + h / 2}" r="4"/><text class="pin" x="${x + 26}" y="${y + h / 2 + 4}">${esc(name)}</text>`; }).join("");
  return `${open(height, step.title)}${chips}</svg>`;
}

/**
 * 브레드보드 단계의 평면 그림: 위에서 본 브레드보드(1번 줄이 위)와 이번에 꽂는 구멍. 줄 번호와 선 끝은 그 단계의 글·3D 장면과 같은 자리(step.bread)에서 온다.
 * 3D를 못 쓰는 기기와 첫 그리기에 보인다. 부품은 브레드보드 밖에 이름과 핀 글자로만 놓는다(핀의 차례를 아는 척하지 않는다)
 */
function breadDiagram(step: GuideStep): string {
  const b = step.bread!, wires = b.wires ?? [], seats = b.seats ?? [], bus = b.bus;
  const holes = [...wires.flatMap((w) => [w.from.hole, w.to.hole]), ...seats.flatMap((s) => s.legs.map((l) => l.hole))].filter((h): h is BreadHole => !!h);
  const used = new Set([...holes.flatMap((h) => (h.row ? [h.row] : [])), ...(bus && !bus.rail ? bus.rows : [])]), rails = !!bus?.rail || holes.some((h) => h.rail);
  const rows = Math.max(9, ...used) + 2, P = rows > 24 ? 10 : 15, C = 11, top = 26, bw = 11 * C + (rails ? 74 : 26), x0 = (W - 11 * C) / 2, left = (W - bw) / 2, height = top + rows * P + 40;
  const X = (col: number) => x0 + col * C, Y = (row: number) => top + (row - 0.5) * P, RAIL: Record<string, number> = { "L-": left + 9, "L+": left + 20, "R+": left + bw - 20, "R-": left + bw - 9 };
  const at = (h: BreadHole) => (h.rail ? { x: RAIL[h.rail], y: Y(3 + ((h.n ?? 0) % Math.max(1, rows - 4))) } : { x: X(h.col ?? 0), y: Y(h.row ?? 1) });
  let body = `<rect class="card" x="${left}" y="${top - 6}" width="${bw}" height="${rows * P + 12}" rx="6"/><path class="ink" d="M${W / 2} ${top}v${rows * P}" stroke-opacity=".25"/>`;
  if (rails) for (const [k, x] of Object.entries(RAIL)) body += `<path d="M${x} ${top}v${rows * P}" stroke="${k[1] === "+" ? WIRE_HEX.red : WIRE_HEX.blue}" stroke-width="2"/>`;
  const hot = new Map<string, { side: "L" | "R"; row: number }>();
  for (const h of holes) if (h.row && h.side) hot.set(h.side + h.row, { side: h.side, row: h.row });
  if (bus && !bus.rail) for (const row of bus.rows) hot.set(bus.side + row, { side: bus.side, row });
  for (const [k, { side, row }] of hot) body += `<rect class="chip" data-row="${k}" x="${X(side === "L" ? 0 : 7) - 5}" y="${Y(row) - P / 2 + 1}" width="${4 * C + 10}" height="${P - 2}" rx="3"/>`;
  for (let r = 1; r <= rows; r++) {
    for (const c of [0, 1, 2, 3, 4, 7, 8, 9, 10, 11]) body += `<circle cx="${X(c)}" cy="${Y(r)}" r="1.7" fill="var(--m)" fill-opacity=".55"/>`;
    // 눈금: 1번과 5줄마다, 그리고 이번에 쓰는 줄
    if (used.has(r)) body += `<text class="pin" x="${left - 5}" y="${Y(r) + 4}" text-anchor="end">${r}</text>`;
    else if ((r === 1 || r % 5 === 0) && !used.has(r - 1) && !used.has(r + 1)) body += `<text class="dim" x="${left - 5}" y="${Y(r) + 4}" text-anchor="end">${r}</text>`;
  }
  for (const s of seats) {
    const pts = s.legs.map((l) => ({ ...at(l.hole), l })), xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    if (s.board) body += `<rect x="${Math.min(...xs) - 6}" y="${Math.min(...ys) - 7}" width="${Math.max(...xs) - Math.min(...xs) + 12}" height="${Math.max(...ys) - Math.min(...ys) + 14}" rx="4" fill="var(--k)" stroke="var(--i)"/><text class="name" x="${W / 2}" y="${(Math.min(...ys) + Math.max(...ys)) / 2 + 4}" text-anchor="middle">${esc(clip(step.parts.find((p) => p.ref === s.ref)?.name ?? s.ref, 9))}</text>`;
    else if (pts.length === 2) body += `<path class="ink" d="M${pts[0].x} ${pts[0].y}L${pts[1].x} ${pts[1].y}"/>`;
    for (const { x, y, l } of pts) body += `<circle class="dot" cx="${x}" cy="${y}" r="3" data-hole="${l.hole.rail ?? `${l.hole.side}${l.hole.row}`}"/>${s.board ? "" : `<text class="pin" x="${left + bw + 5}" y="${y + 4}">${esc(clip(l.label, 6))}</text>`}`;
  }
  // 부품 쪽 끝: 회로 기록의 이름과 인쇄된 글자
  const pinOf = (e: BreadEnd): GuidePin | undefined => { const hit = step.connections.flatMap((c) => [c.from, c.to]).find((p) => `${p.ref}.${p.pin}` === e.pin); return hit ?? step.connections.flatMap((c) => [c.from, c.to]).find((p) => p.ref === e.pin!.split(".")[0]); };
  const out = { L: top + 4, R: top + 4 };
  const outer = (e: BreadEnd, side: "L" | "R") => { const p = pinOf(e), y = out[side]; out[side] += 46; const w = Math.max(52, left - 24), x = side === "L" ? 4 : W - 4 - w; body += `<rect class="card" x="${x}" y="${y}" width="${w}" height="38" rx="7"/><text class="dim" x="${x + 6}" y="${y + 14}">${esc(clip(p?.partName ?? e.pin!.split(".")[0], 6))}</text><text class="pin" x="${x + 6}" y="${y + 30}">${esc(clip(p?.label ?? e.pin!.split(".").slice(1).join("."), 7))}</text>`; return { x: side === "L" ? x + w : x, y: y + 27 }; };
  for (const w of wires) {
    const h = w.from.hole ?? w.to.hole, side: "L" | "R" = h ? ((h.rail ? h.rail[0] : h.side) === "R" ? "R" : "L") : "L";
    const a = w.from.hole ? at(w.from.hole) : outer(w.from, side), z = w.to.hole ? at(w.to.hole) : outer(w.to, w.from.pin ? "R" : side), up = w.from.hole && w.to.hole ? 12 : 0;
    const d = `M${a.x} ${a.y}Q${(a.x + z.x) / 2 - up} ${(a.y + z.y) / 2} ${z.x} ${z.y}`;
    body += `<path class="under" d="${d}" stroke-width="5"/><path class="wire" d="${d}" stroke="${WIRE_HEX[w.color]}" stroke-width="3" data-color="${w.color}"/>`;
    for (const e of [w.from, w.to]) if (e.hole) { const q = at(e.hole); body += `<circle class="halo" cx="${q.x}" cy="${q.y}" r="4.5" data-hole="${e.hole.rail ?? `${e.hole.side}${e.hole.row}`}"/>`; }
  }
  if (b.beside) { const p = step.parts.find((x) => x.ref === b.beside); body += `<rect x="6" y="${top + 6}" width="${left - 30}" height="110" rx="5" fill="var(--k)" stroke="var(--i)"/><rect x="${6 + (left - 30) / 2 - 9}" y="${top}" width="18" height="12" rx="2" fill="var(--m)"/><text class="dim" x="6" y="${top - 6}">USB</text><text class="dim" x="10" y="${top + 64}">${esc(clip(p?.name ?? "보드", 7))}</text>`; }
  const words = bus ? `${bus.name}${bus.rail ? "" : ` · ${bus.side === "L" ? "왼쪽" : "오른쪽"} ${bus.rows.join("·")}번 줄`}` : [...new Set(holes.map(holeText))].slice(0, 2).join(" · ");
  if (words && !seats.some((s) => s.board)) body += `<text class="pin" x="${W / 2}" y="${height - 12}" text-anchor="middle">${esc(clip(words, 34))}</text>`;
  return `${open(height, step.title)}${body}</svg>`;
}

/** 단계의 그림 한 장. 언제나 그림이 나온다(빈 그림 자리가 없다) */
export function stepDiagram(step: GuideStep, jobs: PrintJob[] = []): string {
  if (step.bread && (step.bread.beside || step.bread.seats?.length || step.bread.wires?.some((w) => w.from.hole || w.to.hole))) return breadDiagram(step);
  if (step.connections.length || step.check?.probes.length) return connectionDiagram(step);
  if (step.kind === "print_start" || step.kind === "print_watch") return printDiagram(step, jobs);
  if (step.kind === "housing" || step.kind === "close") return housingDiagram(step);
  const glyph = GLYPH[step.kind] ?? (step.check ? GLYPH.flash!.replace(/<path class="ink"[^>]*\/>$/, `<path class="ink" d="M140 70l14 14l28 -30"/>`) : null);
  if (glyph) {
    // 긴 글은 그림에 넣지 않는다(잘려 보인다). 같은 글이 카드의 '다 된 모습'에 온전히 있다
    const expect = step.check && step.check.expect.length <= 30 ? meterBadge(170, null, step.check.expect) : "";
    return `${open(170, step.title)}${glyph}${expect}</svg>`;
  }
  // 종류를 자유롭게 적은 단계, 달그락이 쓴 단계: 늘어놓을 부품이 없으면 두루 쓰는 그림 한 장
  if (!step.parts.length && (step.keep || !KNOWN_KINDS.has(step.kind))) return `${open(170, step.title)}${GENERIC}</svg>`;
  return chipsDiagram(step);
}
