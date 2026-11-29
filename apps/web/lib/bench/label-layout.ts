// 작업대 라벨 배치 (화면 px). DOM·three 없이 숫자만 다뤄서 테스트할 수 있다.
// 규칙(SimuLab 검수 목록): 라벨끼리 겹치지 않는다, 라벨이 눌러야 할 점(핀·구멍)을 가리지 않는다,
// 보이는 띠(카드에 가리지 않는 곳) 밖으로 나가지 않는다. 부품을 덮는 것은 되도록 피한다(벌점).
// 자리가 없으면 → 글자를 줄여 다시 → 연장 라벨을 빼고 다시 → 번호 배지 + 범례로 바꾼다.

export type Rect = { x: number; y: number; w: number; h: number };
export type LayoutItem = { id: string; ax: number; ay: number; w: number; h: number; priority: number };
export type Placed = { id: string; ax: number; ay: number; box: Rect; scale: number; badge?: number };
export type Layout = { mode: "callout" | "legend"; placed: Placed[]; dropped: string[]; failed: string[]; reserved?: Rect[]; legend?: { box: Rect; ids: string[]; lineH: number } };

const hit = (a: Rect, b: Rect, pad = 0) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
const area = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const inside = (a: Rect, band: Rect) => a.x >= band.x && a.y >= band.y && a.x + a.w <= band.x + band.w && a.y + a.h <= band.y + band.h;
const coversPoint = (r: Rect, x: number, y: number, pad: number) => x > r.x - pad && x < r.x + r.w + pad && y > r.y - pad && y < r.y + r.h + pad;

/** 선분이 사각형을 지나는가 (지시선이 다른 라벨을 가로지르면 벌점) */
function segHitsRect(x1: number, y1: number, x2: number, y2: number, r: Rect): boolean {
  for (let i = 1; i < 12; i++) { const t = i / 12, x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t; if (x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) return true; }
  return false;
}
function segsCross(a: [number, number, number, number], b: [number, number, number, number]): boolean {
  const d = (p: number[], q: number[], r: number[]) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const p1 = [a[0], a[1]], p2 = [a[2], a[3]], p3 = [b[0], b[1]], p4 = [b[2], b[3]];
  return d(p1, p2, p3) * d(p1, p2, p4) < 0 && d(p3, p4, p1) * d(p3, p4, p2) < 0;
}
/** 지시선이 닿는 라벨 가장자리 점 */
export function leaderEnd(p: Placed): [number, number] {
  const b = p.box, cx = b.x + b.w / 2, cy = b.y + b.h / 2, dx = p.ax - cx, dy = p.ay - cy;
  if (Math.abs(dx) * b.h > Math.abs(dy) * b.w) return [dx > 0 ? b.x + b.w : b.x, cy];
  return [cx, dy > 0 ? b.y + b.h : b.y];
}

const DIRS: Array<[number, number]> = [[1, -1], [-1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [1, 0], [-1, 0]];

function placeAll(items: LayoutItem[], band: Rect, points: Array<[number, number]>, soft: Rect[], radii: number[], scale: number, fixed: Rect[] = []): { placed: Placed[]; failed: LayoutItem[] } {
  const placed: Placed[] = [], failed: LayoutItem[] = [];
  const order = [...items].sort((a, b) => b.priority - a.priority || a.ax - b.ax);
  const ptPad = 5;
  for (const it of order) {
    const w = it.w * scale, h = it.h * scale;
    let best: { box: Rect; cost: number } | null = null;
    const cands: Rect[] = [];
    for (const r of radii) for (const [dx, dy] of DIRS) {
      const cx = it.ax + dx * (r + (w / 2) * Math.abs(dx)), cy = it.ay + dy * (r + (h / 2) * Math.abs(dy));
      cands.push({ x: cx - w / 2, y: cy - h / 2, w, h });
    }
    // 띠 양쪽 끝 기둥 (SimuLab의 옆으로 뺀 지시선 라벨)
    for (let k = -3; k <= 3; k++) { const y = it.ay - h / 2 + k * (h + 6); cands.push({ x: band.x + 4, y, w, h }, { x: band.x + band.w - w - 4, y, w, h }); }
    for (const box of cands) {
      if (!inside(box, band)) continue;
      if (fixed.some((f) => hit(box, f, 2))) continue;
      if (placed.some((p) => hit(box, p.box, 3))) continue;
      if (points.some(([x, y]) => coversPoint(box, x, y, ptPad))) continue;
      const tmp: Placed = { id: it.id, ax: it.ax, ay: it.ay, box, scale };
      const [ex, ey] = leaderEnd(tmp);
      let cost = Math.hypot(ex - it.ax, ey - it.ay) * 0.6;
      for (const s of soft) cost += area(box, s) * 0.02;
      for (const p of placed) { if (segHitsRect(it.ax, it.ay, ex, ey, p.box)) cost += 400; const [px, py] = leaderEnd(p); if (segsCross([it.ax, it.ay, ex, ey], [p.ax, p.ay, px, py])) cost += 700; }
      if (!best || cost < best.cost) best = { box, cost };
    }
    if (best) placed.push({ id: it.id, ax: it.ax, ay: it.ay, box: best.box, scale });
    else failed.push(it);
  }
  return { placed, failed };
}

/**
 * 라벨을 놓는다. points = 가리면 안 되는 점(이번 단계의 모든 핀·구멍), soft = 되도록 덮지 않을 부품 상자.
 * legendLine = 범례 한 줄 높이·글자 폭 계산용 (범례 모드에서만)
 */
/** 단면 확대창 같은 고정 상자를 놓을 귀퉁이: 점을 가장 적게 가리는 곳 (같으면 오른쪽 위) */
export function pickCorner(band: Rect, w: number, h: number, points: Array<[number, number]>): Rect {
  const cs: Rect[] = [[band.x + band.w - w - 4, band.y + 4], [band.x + 4, band.y + 4], [band.x + band.w - w - 4, band.y + band.h - h - 4], [band.x + 4, band.y + band.h - h - 4]].map(([x, y]) => ({ x, y, w, h }));
  const n = (c: Rect) => points.filter(([x, y]) => coversPoint(c, x, y, 6)).length;
  return cs.reduce((a, b) => (n(b) < n(a) ? b : a));
}

export function layoutLabels(items: LayoutItem[], band: Rect, points: Array<[number, number]>, soft: Rect[] = [], o: { legendW?: (ids: string[]) => number; lineH?: number; reserve?: Rect[] } = {}): Layout {
  const reserve = o.reserve ?? [];
  const done = (l: Layout): Layout => ({ ...l, reserved: reserve });
  const pts: Array<[number, number]> = [...points, ...items.map((i) => [i.ax, i.ay] as [number, number])];
  const radii = [26, 46, 72, 104, 140];
  for (const scale of [1, 0.88]) {
    const r = placeAll(items, band, pts, soft, radii, scale, reserve);
    if (!r.failed.length) return done({ mode: "callout", placed: r.placed, dropped: [], failed: [] });
  }
  // 연장 라벨(우선순위 낮음)을 빼고 다시
  const keep = items.filter((i) => i.priority > 3), dropped = items.filter((i) => i.priority <= 3).map((i) => i.id);
  if (dropped.length) {
    const r = placeAll(keep, band, pts, soft, radii, 0.88, reserve);
    if (!r.failed.length) return done({ mode: "callout", placed: r.placed, dropped, failed: [] });
  }
  // 범례: 띠 왼쪽 위에 번호 목록, 점 옆에는 번호 배지만
  // 띠가 낮으면 범례 줄 간격을 줄인다 (14px 아래로는 줄이지 않는다)
  const lineH = Math.max(14, Math.min(o.lineH ?? 20, (band.h - 16) / Math.max(1, keep.length)));
  const lw = Math.min(band.w - 8, o.legendW ? o.legendW(keep.map((i) => i.id)) : 220);
  const lh = keep.length * lineH + 8;
  // 네 귀퉁이 중 점을 가리지 않는 곳
  const corners: Rect[] = [[band.x + 4, band.y + 4], [band.x + band.w - lw - 4, band.y + 4], [band.x + 4, band.y + band.h - lh - 4], [band.x + band.w - lw - 4, band.y + band.h - lh - 4]].map(([x, y]) => ({ x, y, w: lw, h: lh }));
  // 다 가리면 가장 적게 가리는 귀퉁이 (layoutProblems가 그 수를 센다)
  const covered = (c: Rect) => pts.filter(([x, y]) => coversPoint(c, x, y, 4)).length + (reserve.some((r) => hit(c, r, 2)) ? 100 : 0);
  const legendBox = corners.reduce((a, b) => (covered(b) < covered(a) ? b : a));
  const badges = keep.map((i) => ({ ...i, w: 20, h: 20 }));
  const r = placeAll(badges, band, pts, [], [10, 20, 32, 48], 1, [legendBox, ...reserve]);
  return done({ mode: "legend", placed: r.placed.map((p) => ({ ...p, badge: keep.findIndex((k) => k.id === p.id) + 1 })), dropped, failed: r.failed.map((f) => f.id), legend: { box: legendBox, ids: keep.map((k) => k.id), lineH } });
}

/** 검수용: 겹친 쌍 + 점을 가린 라벨 + 띠 밖 라벨 (0이어야 한다). why에 이유를 적는다 */
export function layoutProblems(l: Layout, band: Rect, points: Array<[number, number]>, why: string[] = []): number {
  const boxes: Array<[string, Rect]> = [...l.placed.map((p) => [p.id, p.box] as [string, Rect]), ...(l.legend ? [["범례", l.legend.box] as [string, Rect]] : []), ...(l.reserved ?? []).map((r) => ["단면", r] as [string, Rect])];
  for (let i = 0; i < boxes.length; i++) {
    const [ni, bi] = boxes[i];
    if (!inside(bi, band)) why.push(`${ni}: 띠 밖`);
    for (let j = i + 1; j < boxes.length; j++) if (hit(bi, boxes[j][1])) why.push(`${ni} ↔ ${boxes[j][0]} 겹침`);
    const covered = points.filter(([x, y]) => coversPoint(bi, x, y, 1)).length;
    if (covered) why.push(`${ni}: 점 ${covered}개 가림`);
  }
  for (const f of l.failed) why.push(`${f}: 자리 없음`);
  return why.length;
}
