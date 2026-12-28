import { bedFit, BEDS } from "../shape/print-estimate";
import type { Vec3 } from "../shape/record";

// 한 색의 조각을 판에 늘어놓는다. 감싸는 네모끼리 겹치지 않게 줄 맞춰 놓는 단순한 배치다(돌리는 것은 90도만).
// 화면은 몇 판인지를, 서버는 같은 배치로 파일을 만든다.

export const PLATE_GAP = 5, PLATE_EDGE = 5;
export type PlateItem = { id: string; name: string; /** 같은 조각의 몇 번째 */ copy: number; /** 감싸는 네모의 왼쪽 앞 모서리 */ x: number; y: number; w: number; d: number; turned: boolean };
export type PlatePlan = { plates: PlateItem[][]; /** 눕히거나 나눠야 해서 판에 놓지 못한 조각 */ left: Array<{ id: string; name: string; fit: "turn" | "no" }> };

export const bedOf = (own: Vec3 | null): { size: Vec3; own: boolean } => (own ? { size: own, own: true } : { size: BEDS[0].size, own: false });

export function arrangePlates(pieces: Array<{ id: string; name: string; count: number; sizeMm: Vec3 }>, bed: Vec3): PlatePlan {
  const left: PlatePlan["left"] = [], items: PlateItem[] = [], W = bed[0] - PLATE_EDGE * 2, D = bed[1] - PLATE_EDGE * 2;
  for (const p of pieces) {
    const [x, y, z] = p.sizeMm, straight = x <= W && y <= D, turned = y <= W && x <= D;
    if (z > bed[2] || (!straight && !turned)) { left.push({ id: p.id, name: p.name, fit: bedFit(p.sizeMm, [W, D, bed[2]]) === "turn" ? "turn" : "no" }); continue; }
    // 줄이 낮아지게 긴 쪽을 가로로 놓는다
    const turn = straight && turned ? y > x : !straight;
    for (let copy = 1; copy <= p.count; copy++) items.push({ id: p.id, name: p.name, copy, x: 0, y: 0, w: turn ? y : x, d: turn ? x : y, turned: turn });
  }
  items.sort((a, b) => b.d - a.d || b.w - a.w);
  const plates: Array<{ items: PlateItem[]; rows: Array<{ y: number; d: number; x: number }> }> = [];
  for (const it of items) {
    const put = (plate: (typeof plates)[number]): boolean => {
      let row = plate.rows.find((r) => it.d <= r.d && r.x + it.w <= W);
      if (!row) { const last = plate.rows.at(-1), y = last ? last.y + last.d + PLATE_GAP : 0; if (y + it.d > D) return false; row = { y, d: it.d, x: 0 }; plate.rows.push(row); }
      it.x = PLATE_EDGE + row.x; it.y = PLATE_EDGE + row.y; row.x += it.w + PLATE_GAP; plate.items.push(it); return true;
    };
    if (!plates.some(put)) { const plate = { items: [], rows: [] } as (typeof plates)[number]; plates.push(plate); put(plate); }
  }
  return { plates: plates.map((p) => p.items), left };
}
