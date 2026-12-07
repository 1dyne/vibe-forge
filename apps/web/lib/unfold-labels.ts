// 전개도의 글 자리 잡기: 글 상자끼리 겹치지 않고, 자르는 선·접는 선·구멍 윤곽을 가리지 않는 자리를 고른다.
// 같은 입력이면 늘 같은 자리가 나온다(정해진 순서의 후보 자리를 차례로 본다. 무작위 없음).
// 화면도 읽으므로 node 모듈을 쓰지 않는다. 글자 폭은 전개도 글꼴(IBM Plex Sans KR Regular)의 값을 옮겨 적은 표다:
// 글꼴 파일의 값과 같은지는 tests/unfold-labels.test.ts 가 확인한다.

/** 글자 폭 (글자 크기 1000일 때). 0x20(빈칸)부터 0x7e(~)까지 */
const ASCII_ADVANCE = [236, 284, 419, 713, 598, 927, 694, 242, 335, 335, 450, 600, 272, 399, 272, 383, 600, 600, 600, 600, 600, 600, 600, 600, 600, 600, 292, 292, 600, 600, 600, 477, 891, 641, 653, 621, 671, 583, 559, 695, 707, 400, 510, 634, 501, 812, 707, 708, 606, 708, 640, 581, 572, 678, 609, 891, 613, 593, 580, 317, 383, 317, 600, 565, 600, 534, 580, 503, 580, 549, 324, 528, 568, 250, 250, 527, 272, 873, 568, 560, 580, 580, 367, 487, 351, 568, 492, 768, 507, 499, 464, 343, 314, 343, 600];
/** 한글 한 자(음절·낱자)의 폭 */
const HANGUL_ADVANCE = 892;
const OTHER_ADVANCE: Record<string, number> = { "·": 326, "×": 600, "…": 803, "°": 468, "±": 600, "“": 475, "”": 474, "‘": 273, "’": 273, "–": 588, "—": 780, "→": 820, "←": 820, "↑": 820, "↓": 820, "℃": 953 };
/** 표에 없는 글자(한자·그림 글자 등)는 한 칸(글자 크기만큼)으로 넉넉히 잡는다 */
const UNKNOWN_ADVANCE = 1000;

/** 글자 하나의 폭 (글자 크기 1일 때) */
export function charAdvance(ch: string): number {
  const cp = ch.codePointAt(0)!;
  if (cp >= 0x20 && cp <= 0x7e) return ASCII_ADVANCE[cp - 0x20] / 1000;
  if ((cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0x3131 && cp <= 0x318e)) return HANGUL_ADVANCE / 1000;
  return (OTHER_ADVANCE[ch] ?? UNKNOWN_ADVANCE) / 1000;
}
/** 글의 폭 (글자 크기 1일 때) */
export function textAdvance(text: string): number {
  let w = 0;
  for (const ch of text) w += charAdvance(ch);
  return w;
}

/** 글 상자의 높이: 글꼴이 정한 줄 높이 그대로(기준선 위로 글자 크기의 1.085배, 아래로 0.415배). 브라우저가 재는 글 상자와 같다 */
export const TEXT_ASCENT = 1.085;
export const TEXT_DESCENT = 0.415;
/** 줄여도 되는 가장 작은 글자 크기 mm (약 7pt). 이보다 작으면 인쇄해서 읽기 어렵다 */
export const MIN_LABEL_SIZE = 2.5;
/** 구멍 이름의 글자 크기 mm */
export const HOLE_LABEL_SIZE = 3;

export type Box = { x0: number; y0: number; x1: number; y1: number };
export type Rect = { x: number; y: number; w: number; h: number };
export type Seg = [number, number, number, number];
/** 찍는 글 하나: (x, y)는 기준선 위의 한 점. center면 글의 가운데, 아니면 왼쪽 끝. rot면 아래에서 위로 읽게 돌린 글((x, y)를 축으로 왼쪽으로 90도) */
export type PlacedText = { x: number; y: number; size: number; text: string; center?: boolean; rot?: boolean };

/** 글이 차지하는 상자 (그림 좌표 mm) */
export function textBox(t: PlacedText): Box {
  const w = textAdvance(t.text) * t.size, up = TEXT_ASCENT * t.size, down = TEXT_DESCENT * t.size;
  if (t.rot) { const y0 = t.center ? t.y - w / 2 : t.y - w; return { x0: t.x - up, y0, x1: t.x + down, y1: y0 + w }; }
  const x0 = t.center ? t.x - w / 2 : t.x;
  return { x0, y0: t.y - up, x1: x0 + w, y1: t.y + down };
}
export const boxesOverlap = (a: Box, b: Box, pad = 0): boolean => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;
const rectBox = (r: Rect): Box => ({ x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h });
const inside = (a: Box, outer: Box): boolean => a.x0 >= outer.x0 && a.y0 >= outer.y0 && a.x1 <= outer.x1 && a.y1 <= outer.y1;
/** 상자가 모서리가 둥근 네모(면) 안에 다 들어가는가 */
export function insideFace(b: Box, area: Rect & { r?: number }): boolean {
  const a = rectBox(area), eps = 1e-6;
  if (b.x0 < a.x0 - eps || b.y0 < a.y0 - eps || b.x1 > a.x1 + eps || b.y1 > a.y1 + eps) return false;
  const r = Math.max(0, Math.min(area.r ?? 0, area.w / 2, area.h / 2));
  if (r < 0.05) return true;
  // 둥근 모서리: 상자의 네 꼭짓점이 모서리 원 밖(네모 귀퉁이 쪽)에 있으면 안 된다
  for (const [px, py] of [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]]) {
    const cx = px < a.x0 + r ? a.x0 + r : px > a.x1 - r ? a.x1 - r : null, cy = py < a.y0 + r ? a.y0 + r : py > a.y1 - r ? a.y1 - r : null;
    if (cx != null && cy != null && (px - cx) ** 2 + (py - cy) ** 2 > r * r + eps) return false;
  }
  return true;
}
/** 선분이 상자 안을 지나는가 */
export function segmentCrossesBox([ax, ay, bx, by]: Seg, b: Box): boolean {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  for (const [p, q] of [[-dx, ax - b.x0], [dx, b.x1 - ax], [-dy, ay - b.y0], [dy, b.y1 - ay]]) {
    if (Math.abs(p) < 1e-9) { if (q <= 0) return false; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return t1 - t0 > 1e-9;
}
/** 상자를 지나는 선분의 수 */
export const crossings = (b: Box, lines: Seg[]): number => { let n = 0; for (const s of lines) if (segmentCrossesBox(s, b)) n++; return n; };

/** 면·조각 이름: area 안에서 자리를 찾는다. prefer가 top이면 위쪽부터(띠의 구간 이름) */
export type FaceRequest = { ko: string; area: Rect; size: number; prefer: "center" | "top"; gray: boolean };
/** 구멍 이름: 구멍 둘레에서, 그 구멍이 있는 면(area) 안에서만 자리를 찾는다. area.r은 면의 모서리 반지름 */
export type HoleRequest = { n: number; name: string; rect: Rect; area: Rect & { r?: number } };
export type LabelLayout = {
  labels: Array<{ x: number; y: number; size: number; ko: string; gray: boolean; rot?: boolean }>;
  /** 이름을 그림에 적지 못해 번호만 둔 구멍(아래 안내 목록으로 내린다) */
  listedHoles: number[];
  /** 번호도 적을 자리가 없던 구멍 */
  unplacedHoles: number[];
  /** 적을 자리가 없던 면 이름 */
  unplacedFaces: string[];
};

/** 글 사이에 두는 틈 mm */
const TEXT_GAP = 0.2;
/** 글과 선 사이에 두는 틈 mm */
const LINE_GAP = 0.3;
const pad = (b: Box, by: number): Box => ({ x0: b.x0 - by, y0: b.y0 - by, x1: b.x1 + by, y1: b.y1 + by });

/** 글 상자의 가운데가 (cx, cy)에 오게 놓은 글 */
function centered(text: string, size: number, cx: number, cy: number, rot = false): PlacedText {
  const h = (TEXT_ASCENT + TEXT_DESCENT) * size;
  return rot ? { text, size, center: true, rot: true, x: cx - h / 2 + TEXT_ASCENT * size, y: cy } : { text, size, center: true, x: cx, y: cy - h / 2 + TEXT_ASCENT * size };
}
/** pref에서 하한까지 줄여 가는 글자 크기들 */
function sizesFrom(pref: number): number[] {
  return [pref, ...[4, 3.5, 3, MIN_LABEL_SIZE].filter((s) => s < pref - 0.01)].filter((s) => s >= MIN_LABEL_SIZE - 0.01);
}

/**
 * 글 자리를 잡는다. 구멍 이름을 먼저(구멍 번호 순서로), 그다음 면 이름을 놓는다.
 * 구멍 이름: 구멍 아래 → 위 → 오른쪽 → 왼쪽 → 한쪽으로 맞춘 아래·위 → 조금 떨어진 아래·위, 글자 크기 3 → 2.5.
 *   구멍이 있는 면 안에서만 찾는다. 자리가 없으면 번호만 둔다(구멍 안 → 아래 → 위 → 오른쪽 → 왼쪽 → 모서리 넷). 이름은 listedHoles로 돌려준다.
 * 면 이름: 면 가운데 → 위·아래 → 왼쪽·오른쪽 → 모서리, 글자 크기를 3.5까지 줄이고, 세워서도 놓아 보고, 하한(2.5)까지 줄인다.
 * lines: 가리면 안 되는 선(자르는 선, 접는 선·홈, 날개 윤곽). bounds: 글이 들어가야 하는 그림 범위.
 */
export function placeLabels(input: { holes: HoleRequest[]; faces: FaceRequest[]; lines: Seg[]; bounds: Box }): LabelLayout {
  const { lines, bounds } = input;
  const out: LabelLayout = { labels: [], listedHoles: [], unplacedHoles: [], unplacedFaces: [] };
  const taken: Box[] = [];
  const holeBoxes = input.holes.map((h) => rectBox(h.rect));
  /** 다른 글과 겹치지 않고, 구멍 안이 아니고, 그림 안인가. ownHole: 번호를 제 구멍 안에 둘 때 그 구멍은 봐준다 */
  const free = (b: Box, ownHole = -1) => inside(b, bounds) && !taken.some((t) => boxesOverlap(b, t, TEXT_GAP)) && !holeBoxes.some((h, i) => i !== ownHole && boxesOverlap(b, h, LINE_GAP));
  const clear = (b: Box) => crossings(pad(b, LINE_GAP), lines) === 0;
  const put = (t: PlacedText, gray: boolean) => { taken.push(textBox(t)); out.labels.push({ x: t.x, y: t.y, size: t.size, ko: t.text, gray, ...(t.rot ? { rot: true } : {}) }); };

  input.holes.forEach((hole, index) => {
    const { x, y, w, h } = hole.rect, cx = x + w / 2, cy = y + h / 2;
    // 구멍 이름과 번호는 그 구멍이 있는 면 안에만 둔다(윤곽 밖 빈 종이에 두면 어느 구멍 것인지 헷갈린다)
    const own = (b: Box) => insideFace(b, hole.area);
    const around = (text: string, size: number, gap: number, wide: boolean): PlacedText[] => {
      const tw = textAdvance(text) * size, th = (TEXT_ASCENT + TEXT_DESCENT) * size;
      const below = y + h + gap + th / 2, above = y - gap - th / 2, right = x + w + gap + tw / 2, left = x - gap - tw / 2;
      return [
        centered(text, size, cx, below), centered(text, size, cx, above), centered(text, size, right, cy), centered(text, size, left, cy),
        ...(wide ? [centered(text, size, x + tw / 2, below), centered(text, size, x + w - tw / 2, below), centered(text, size, x + tw / 2, above), centered(text, size, x + w - tw / 2, above), centered(text, size, cx, below + 2), centered(text, size, cx, above - 2)]
          : [centered(text, size, right, below), centered(text, size, left, below), centered(text, size, right, above), centered(text, size, left, above)])
      ];
    };
    const sizes = [HOLE_LABEL_SIZE, MIN_LABEL_SIZE];
    const full = `${hole.n}. ${hole.name}`, num = `${hole.n}`;
    for (const size of sizes) for (const t of around(full, size, 1, true)) { const b = textBox(t); if (own(b) && free(b) && clear(b)) { put(t, false); return; } }
    out.listedHoles.push(hole.n);
    // 번호만: 구멍 안에 들어가면 안에, 아니면 둘레에
    const numbers: Array<{ t: PlacedText; own: boolean }> = [];
    for (const size of sizes) {
      const t = centered(num, size, cx, cy), b = textBox(t);
      if (b.x1 - b.x0 + 1 <= w && b.y1 - b.y0 + 1 <= h) numbers.push({ t, own: true });
      for (const c of around(num, size, 0.8, false)) numbers.push({ t: c, own: false });
    }
    for (const c of numbers) { const b = textBox(c.t); if (own(b) && free(b, c.own ? index : -1) && clear(b)) { put(c.t, false); return; } }
    // 선을 피할 자리가 없으면 선을 가장 덜 가리는 자리
    let best: PlacedText | null = null, bestN = Infinity;
    for (const c of numbers) { const b = textBox(c.t); if (!own(b) || !free(b, c.own ? index : -1)) continue; const n = crossings(pad(b, LINE_GAP), lines); if (n < bestN) { best = c.t; bestN = n; } }
    if (best) put(best, false); else out.unplacedHoles.push(hole.n);
  });

  for (const face of input.faces) {
    const a = rectBox(face.area), edge = 0.8;
    const fy = face.prefer === "top" ? [0.25, 0.5, 0.75, 0.1, 0.9] : [0.5, 0.25, 0.75, 0.1, 0.9];
    const fx = [0.5, 0.25, 0.75, 0.1, 0.9];
    // 가운데 줄을 먼저(위아래로), 그다음 왼쪽·오른쪽 줄
    const spots: Array<[number, number]> = fx.flatMap((u) => fy.map((v) => [u, v] as [number, number]));
    const candidates = (size: number, rot: boolean, strict: boolean): PlacedText[] => {
      const tw = textAdvance(face.ko) * size, th = (TEXT_ASCENT + TEXT_DESCENT) * size;
      const bw = rot ? th : tw, bh = rot ? tw : th;
      if (strict && (bw > face.area.w - 2 * edge || bh > face.area.h - 2 * edge)) return [];
      const clampTo = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
      const seen = new Set<string>(), list: PlacedText[] = [];
      for (const [u, v] of spots) {
        const cx = clampTo(a.x0 + face.area.w * u, a.x0 + edge + bw / 2, a.x1 - edge - bw / 2), cy = clampTo(a.y0 + face.area.h * v, a.y0 + edge + bh / 2, a.y1 - edge - bh / 2);
        const key = `${cx.toFixed(2)},${cy.toFixed(2)}`;
        if (seen.has(key)) continue;
        seen.add(key); list.push(centered(face.ko, size, cx, cy, rot));
      }
      return list;
    };
    const sizes = sizesFrom(face.size), big = sizes.filter((s) => s >= 3.5), small = sizes.filter((s) => s < 3.5);
    const order: Array<[number[], boolean]> = [[big, false], [big, true], [small, false], [small, true]];
    let placed = false;
    for (const [list, rot] of order) { for (const size of list) { for (const t of candidates(size, rot, true)) { const b = textBox(t); if (free(b) && clear(b)) { put(t, face.gray); placed = true; break; } } if (placed) break; } if (placed) break; }
    if (placed) continue;
    // 면이 글보다 작다: 하한 크기로, 선을 가장 덜 가리는 자리
    let best: PlacedText | null = null, bestN = Infinity;
    for (const rot of [false, true]) for (const t of candidates(MIN_LABEL_SIZE, rot, false)) { const b = textBox(t); if (!free(b)) continue; const n = crossings(pad(b, LINE_GAP), lines); if (n < bestN) { best = t; bestN = n; } }
    if (best) put(best, face.gray); else out.unplacedFaces.push(face.ko);
  }
  return out;
}

/** 낱말 사이에서 줄을 나눈다(실제 글자 폭으로). 한 낱말이 줄보다 길면 글자 사이에서 나눈다 */
export function wrapToWidth(line: string, size: number, maxWidth: number): string[] {
  const fits = (s: string) => textAdvance(s) * size <= maxWidth;
  const out: string[] = [];
  let cur = "";
  for (let word of line.split(" ")) {
    if (cur && !fits(`${cur} ${word}`)) { out.push(cur); cur = ""; }
    while (!fits(word)) {
      let k = 1; const chars = [...word];
      while (k < chars.length && fits(chars.slice(0, k + 1).join(""))) k++;
      out.push(chars.slice(0, k).join("")); word = chars.slice(k).join("");
    }
    cur = cur ? `${cur} ${word}` : word;
  }
  if (cur) out.push(cur);
  return out;
}
