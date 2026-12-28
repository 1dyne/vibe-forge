import type { HousingRegion, ProductForm } from "./project-types";
import { freeShape, frontOf, regionBox, type Box3 } from "./housing-geom";
import { placeLabels, wrapToWidth, type FaceRequest, type HoleRequest, type Rect, type Seg } from "./unfold-labels";

// 전개도 (1:1 mm): 얇은 PP 시트(pp_sheet)와 두꺼운 PP 판(plastic_form)을 펼친 그림.
// 완성품 형태의 도형과 겉 기능(단추·화면·케이블 구멍)에서 그대로 만든다. 값을 지어내지 않는다:
// 둥근 모서리의 반지름처럼 도형에 없는 값은 사람에게 묻는 자리(ask)로 돌려준다.
// 그림은 판의 바깥 면이다. 접는 선은 뒤로(그림 반대쪽으로) 접는다.
// 글 자리(면 이름·구멍 이름)는 lib/unfold-labels.ts가 잡는다: 글끼리 겹치지 않고 선을 가리지 않는 자리를 정해진 순서로 찾는다.
// 화면도 읽으므로 node 모듈을 쓰지 않는다. 같은 그림과 같은 글을 SVG와 PDF로 낸다.
// PDF와 글꼴을 넣은 SVG는 서버 전용 lib/housing-unfold-pdf.ts가 만든다(글꼴 파일을 읽어야 해서).

type Pt = [number, number];
export type NetPath = { pts: Pt[]; closed?: boolean };
/** 그림 안의 글 하나. (x, y)는 글 가운데의 기준선. rot면 아래에서 위로 읽게 세운 글 */
export type NetLabel = { x: number; y: number; size: number; ko: string; gray?: boolean; rot?: boolean };
export type Net = {
  title: string; w: number; h: number; thick: boolean; style: UnfoldStyle; lid: UnfoldLid;
  cut: NetPath[]; fold: NetPath[]; grooves: NetPath[]; zones: NetPath[]; flaps: NetPath[];
  labels: NetLabel[]; notesKo: string[];
  /** 구멍 번호와 이름 */
  holes: Array<{ n: number; name: string; piece: string; /** 구멍이 있는 면(그림 좌표 mm, r은 모서리 반지름). 구멍 이름은 이 안에만 적는다 */ area: Rect & { r?: number } }>;
};
export type UnfoldStyle = "box" | "rounded_box" | "wrap" | "band";
export type UnfoldLid = "attached" | "separate" | "none";
export type UnfoldResult = { net: Net; ask?: undefined } | { net?: undefined; ask: string };

export const UNFOLD_STYLE_LABEL: Record<UnfoldStyle, string> = { box: "각진 상자", rounded_box: "모서리가 둥근 상자", wrap: "둥글게 감는 통", band: "띠·밴드" };
/** 붙이는 날개의 폭 mm (기존 상자 전개도와 같은 값) */
const FLAP = 10;
const MARGIN = 15;
/** 아래 안내 글의 글자 크기 mm */
const NOTE_SIZE = 3.5;
/** 안내 글의 줄 간격 mm (글 상자 높이 5.25mm보다 넓게) */
const NOTE_PITCH = 5.5;
const GAP = 12;

/** 그림의 셈은 앞이 −y인 오른손 좌표로 한다. 설계의 좌표는 앞이 +y인 거울 좌표라 여기서 한 번 뒤집는다. 앞이 −y로 놓인 설계는 뒤집고 반 바퀴 돌려 앞을 맞춘다(좌우 이름은 설계에 적힌 그대로) */
type Hole = { face: "front" | "back" | "left" | "right" | "top" | "bottom"; fx: number; fy: number; fz: number; w: number; h: number; name: string };
function holesOf(box: Box3, form: ProductForm): Hole[] {
  const [x0, y0, z0] = box.min, [x1, y1, z1] = box.max;
  const front = frontOf(form), turn = { left: "right", right: "left" } as const;
  return form.features.filter((f) => { const [fx, fy, fz] = f.position; return fx >= x0 - 6 && fx <= x1 + 6 && fy >= y0 - 6 && fy <= y1 + 6 && fz >= z0 - 6 && fz <= z1 + 6; })
    .map((f) => ({ face: front < 0 && (f.facing === "left" || f.facing === "right") ? turn[f.facing] : f.facing, fx: front > 0 ? f.position[0] : x0 + x1 - f.position[0], fy: front > 0 ? y0 + y1 - f.position[1] : f.position[1], fz: f.position[2], w: f.size[0], h: f.size[1], name: f.name }));
}

const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n = 12): Pt[] => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as Pt; });
/** 모서리가 둥근 네모 (r=0이면 그냥 네모) */
function roundRect(x: number, y: number, w: number, h: number, r: number): NetPath {
  const q = Math.max(0, Math.min(r, w / 2, h / 2));
  if (q < 0.05) return { pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true };
  const H = Math.PI / 2;
  return { closed: true, pts: [...arc(x + w - q, y + q, q, -H, 0), ...arc(x + w - q, y + h - q, q, 0, H), ...arc(x + q, y + h - q, q, H, 2 * H), ...arc(x + q, y + q, q, 2 * H, 3 * H)] };
}
/** 모서리가 둥근 네모 안에서 글을 둘 수 있는 네모(둥근 모서리 밖으로 나가지 않게 안으로 들인다) */
const roundInner = (x: number, y: number, w: number, h: number, r: number): Rect => { const k = Math.max(0, Math.min(r, w / 2, h / 2)) * 0.3; return { x: x + k, y: y + k, w: w - 2 * k, h: h - 2 * k }; };
const rect = (x: number, y: number, w: number, h: number): NetPath => ({ pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true });

/** 부위의 전개 방식: 사람이 정한 것(region.unfold)이 먼저, 없으면 도형에서 고른다 */
export function unfoldStyleOf(region: HousingRegion, form: ProductForm): UnfoldStyle | null {
  if (region.unfold?.style) return region.unfold.style;
  const first = region.shapeRefs.map((i) => form.shape[i]).find(Boolean);
  if (!first) return null;
  if (first.primitive === "cylinder") return "wrap";
  if (first.primitive === "box") return "box";
  return null;
}

/**
 * 부위의 전개도를 만든다. 만들 수 없으면 무엇을 정해야 하는지(ask)를 돌려준다.
 * radiusHint: 정밀 목업의 같은 부위에 적힌 모서리 반지름(있으면 rounded_box에 쓴다).
 */
export function unfoldNet(region: HousingRegion, form: ProductForm, radiusHint?: number | null): UnfoldResult {
  const box = regionBox(region, form);
  if (!box) return { ask: `${region.name}: 이 부위가 가리키는 도형이 없어 전개도를 만들지 못했어요.` };
  const first = region.shapeRefs.map((i) => form.shape[i]).find(Boolean)!;
  if (region.shapeRefs.some((i) => form.shape[i] && freeShape(form.shape[i]))) return { ask: `${region.name}: 돌려 놓았거나 파일로 된 모양이라 전개도를 저절로 펼치지 못했어요. 곧게 놓은 상자나 원통으로 바꾸면 그려 드려요.` };
  const style = unfoldStyleOf(region, form);
  if (!style || first.primitive === "sphere" || first.primitive === "cone") return { ask: `${region.name}: 공·원뿔 모양은 판 한 장으로 펼 수 없어요. 상자나 원통으로 바꾸거나, 띠로 감는 모양(unfold.style을 band로)으로 정해 주세요.` };
  const thick = region.method === "plastic_form";
  const t = region.material.thicknessMm;
  if (thick && t == null) return { ask: `${region.name}: 두꺼운 판은 두께(material.thicknessMm)를 알아야 접는 홈과 굽힘 길이를 그릴 수 있어요. 판 두께를 정해 주세요.` };
  const W = box.max[0] - box.min[0], D = box.max[1] - box.min[1], H = box.max[2] - box.min[2];
  const lid: UnfoldLid = region.unfold?.lid ?? (style === "box" ? "attached" : style === "band" ? "none" : "separate");
  const net: Net = { title: `${region.name} 전개도 (1:1)`, w: 0, h: 0, thick, style, lid, cut: [], fold: [], grooves: [], zones: [], flaps: [], labels: [], notesKo: [], holes: [] };
  const holes = holesOf(box, form), [koLeft, koRight] = frontOf(form) > 0 ? ["왼쪽", "오른쪽"] : ["오른쪽", "왼쪽"];
  // 글은 자리를 바로 정하지 않고 모아 두었다가, 그림이 다 그려진 뒤에 한꺼번에 자리를 잡는다
  const holeReqs: HoleRequest[] = [], faceReqs: FaceRequest[] = [];
  const addHole = (cx: number, cy: number, w: number, h: number, name: string, piece: string, area: Rect & { r?: number }) => {
    const n = net.holes.length + 1; net.holes.push({ n, name, piece, area });
    net.cut.push(rect(cx - w / 2, cy - h / 2, w, h));
    holeReqs.push({ n, name, rect: { x: cx - w / 2, y: cy - h / 2, w, h }, area });
  };
  // 접는 선: 얇은 시트는 점선(칼등으로 금), 두꺼운 판은 판 두께만큼의 띠(안쪽 면에 홈을 내는 자리)
  const foldLine = (x1: number, y1: number, x2: number, y2: number) => {
    if (!thick) { net.fold.push({ pts: [[x1, y1], [x2, y2]] }); return; }
    const g = (t ?? 2) / 2;
    net.grooves.push(x1 === x2 ? rect(x1 - g, Math.min(y1, y2), 2 * g, Math.abs(y2 - y1)) : rect(Math.min(x1, x2), y1 - g, Math.abs(x2 - x1), 2 * g));
  };
  const flap = (x: number, y: number, len: number, side: "l" | "r" | "t" | "b") => {
    if (thick) return; // 두꺼운 PP는 날개를 접어 붙이지 않는다(테이프·접착이 잘 붙지 않는다)
    const i = 2, F = FLAP;
    const pts: Pt[] = side === "l" ? [[x, y], [x - F, y + i], [x - F, y + len - i], [x, y + len]] : side === "r" ? [[x, y], [x + F, y + i], [x + F, y + len - i], [x, y + len]]
      : side === "t" ? [[x, y], [x + i, y - F], [x + len - i, y - F], [x + len, y]] : [[x, y], [x + i, y + F], [x + len - i, y + F], [x + len, y]];
    net.flaps.push({ pts, closed: true });
    if (side === "l" || side === "r") foldLine(x, y, x, y + len); else foldLine(x, y, x + len, y);
  };
  /** 면·조각 이름: area 안에서 자리를 찾는다. 크기 5로 시작하는 이름은 옅은 색 */
  const label = (area: Rect, ko: string, size = 5, prefer: "center" | "top" = "center") => faceReqs.push({ ko, area, size, prefer, gray: size >= 5 });
  const [x0, y0, z0] = box.min, [x1, y1] = box.max;
  let bottomY = MARGIN; // 다음 조각을 놓을 y

  if (style === "box") {
    // 십자 전개도: 바닥을 가운데, 벽 넷을 둘레에. 그림은 바깥 면(바닥은 아래에서 본 모습)이라 왼쪽·오른쪽이 뒤집혀 보인다.
    const topH = lid === "attached" ? D : 0;
    const ox = MARGIN + FLAP + H, yb = MARGIN + (lid === "attached" ? FLAP : 0) + topH, oy = yb + H;
    const panels: Record<string, { x: number; y: number; w: number; h: number; ko: string }> = {
      back: { x: ox, y: yb, w: W, h: H, ko: "뒤" }, bottom: { x: ox, y: oy, w: W, h: D, ko: "바닥" },
      front: { x: ox, y: oy + D, w: W, h: H, ko: "앞" }, right: { x: ox - H, y: oy, w: H, h: D, ko: koRight }, left: { x: ox + W, y: oy, w: H, h: D, ko: koLeft },
      ...(lid === "attached" ? { top: { x: ox, y: yb - D, w: W, h: D, ko: "뚜껑" } } : {})
    };
    for (const p of Object.values(panels)) label(p, p.ko);
    const yTop = yb - topH;
    net.cut.push({ closed: true, pts: [[ox, yTop], [ox + W, yTop], [ox + W, oy], [ox + W + H, oy], [ox + W + H, oy + D], [ox + W, oy + D], [ox + W, oy + D + H], [ox, oy + D + H], [ox, oy + D], [ox - H, oy + D], [ox - H, oy], [ox, oy]] });
    foldLine(ox, oy, ox + W, oy); foldLine(ox, oy + D, ox + W, oy + D); foldLine(ox, oy, ox, oy + D); foldLine(ox + W, oy, ox + W, oy + D);
    if (lid === "attached") foldLine(ox, yb, ox + W, yb);
    flap(ox, yb, H, "l"); flap(ox + W, yb, H, "r"); flap(ox, oy + D, H, "l"); flap(ox + W, oy + D, H, "r");
    if (lid === "attached") flap(ox, yTop, W, "t");
    for (const h of holes) {
      const dz = h.fz - z0, mx = x1 - h.fx, my = y1 - h.fy; // 바깥에서 본 좌표: x는 뒤집힌다
      if (h.face === "bottom") addHole(ox + mx, oy + my, h.w, h.h, h.name, "바닥", panels.bottom);
      else if (h.face === "back") addHole(ox + mx, oy - dz, h.w, h.h, h.name, "뒤", panels.back);
      else if (h.face === "front") addHole(ox + mx, oy + D + dz, h.w, h.h, h.name, "앞", panels.front);
      else if (h.face === "left") addHole(ox + W + dz, oy + my, h.h, h.w, h.name, koLeft, panels.left);
      else if (h.face === "right") addHole(ox - dz, oy + my, h.h, h.w, h.name, koRight, panels.right);
      else if (h.face === "top" && lid === "attached") addHole(ox + mx, yb - my, h.w, h.h, h.name, "뚜껑", panels.top);
    }
    net.w = ox + W + H + FLAP + MARGIN; bottomY = oy + D + H + FLAP;
    if (lid === "separate") {
      // 따로 자르는 뚜껑: 판 + 사방 턱(날개 폭만큼). 두꺼운 판은 판만 자른다
      const rim = thick ? 0 : FLAP, lx = MARGIN + FLAP + rim, ly = bottomY + GAP + rim;
      label({ x: lx, y: ly, w: W, h: D }, "뚜껑 (따로)");
      if (thick) net.cut.push(rect(lx, ly, W, D));
      else {
        net.cut.push({ closed: true, pts: [[lx, ly - rim], [lx + W, ly - rim], [lx + W, ly], [lx + W + rim, ly], [lx + W + rim, ly + D], [lx + W, ly + D], [lx + W, ly + D + rim], [lx, ly + D + rim], [lx, ly + D], [lx - rim, ly + D], [lx - rim, ly], [lx, ly]] });
        foldLine(lx, ly, lx + W, ly); foldLine(lx, ly + D, lx + W, ly + D); foldLine(lx, ly, lx, ly + D); foldLine(lx + W, ly, lx + W, ly + D);
        flap(lx, ly - rim, rim, "l"); flap(lx + W, ly - rim, rim, "r"); flap(lx, ly + D, rim, "l"); flap(lx + W, ly + D, rim, "r");
      }
      for (const h of holes.filter((x) => x.face === "top")) addHole(lx + (h.fx - x0), ly + (y1 - h.fy), h.w, h.h, h.name, "뚜껑", { x: lx, y: ly, w: W, h: D });
      net.w = Math.max(net.w, lx + W + rim + FLAP + MARGIN); bottomY = ly + D + rim;
    }
  } else {
    // 띠로 감는 모양: 옆면을 한 줄로 펴고(이음은 뒤 가운데), 바닥과 뚜껑은 따로 자른다.
    let r = style === "rounded_box" ? (region.unfold?.cornerRadiusMm ?? radiusHint ?? null) : style === "wrap" || first.primitive === "cylinder" ? Math.min(W, D) / 2 : (region.unfold?.cornerRadiusMm ?? 0);
    if (r == null) return { ask: `${region.name}: 모서리가 둥근 상자의 전개도는 모서리 반지름을 알아야 그릴 수 있어요. 반지름(unfold.cornerRadiusMm)을 사용자에게 물어 정해 주세요.` };
    r = Math.max(0, Math.min(r, W / 2, D / 2));
    // 두꺼운 판을 둥글게 굽히면 판 두께 가운데가 늘지도 줄지도 않는다고 보고 굽힘 길이를 잡는다(어림)
    const bendR = thick ? Math.max(0, r - (t ?? 0) / 2) : r;
    const corner = (Math.PI / 2) * bendR, fw = W - 2 * r, fd = D - 2 * r;
    type Seg = { kind: "flat" | "corner"; len: number; face?: Hole["face"]; from?: number; ko?: string };
    const segs: Seg[] = [
      { kind: "flat", len: fw / 2, face: "back", from: fw / 2, ko: "뒤" }, { kind: "corner", len: corner },
      { kind: "flat", len: fd, face: "left", from: 0, ko: koLeft }, { kind: "corner", len: corner },
      { kind: "flat", len: fw, face: "front", from: 0, ko: "앞" }, { kind: "corner", len: corner },
      { kind: "flat", len: fd, face: "right", from: 0, ko: koRight }, { kind: "corner", len: corner },
      { kind: "flat", len: fw / 2, face: "back", from: 0, ko: "뒤" }
    ];
    const L = segs.reduce((a, s) => a + s.len, 0);
    net.notesKo.push(`옆면 띠의 길이는 ${L.toFixed(1)}mm예요(붙이는 날개는 빼고). 판을 살 때 이 길이보다 넉넉한 것으로 골라 주세요.`);
    const hasBottom = style !== "band";
    const strip = (sx: number, sy: number, height: number, teeth: boolean, ko: string, withHoles: boolean) => {
      net.cut.push(rect(sx, sy, L, height));
      label({ x: sx, y: sy, w: L, h: height }, ko, Math.min(5, Math.max(3, height / 3)));
      // 이음: 얇은 시트는 겹쳐 붙이는 날개, 두꺼운 판은 맞대기
      flap(sx + L, sy, height, "r");
      let at = sx;
      segs.forEach((s, k) => {
        if (s.len <= 0.01) { at += s.len; return; }
        if (s.kind === "corner") {
          if (bendR > 0.05) net.zones.push(rect(at, sy, s.len, height));
        } else if (s.ko && height > 12 && s.len > 14 && k !== 0) label({ x: at, y: sy, w: s.len, h: height }, s.ko, 3.5, "top");
        // 각진 모서리(r=0)는 접는 선
        if (k > 0 && r < 0.05 && s.kind === "flat" && segs[k - 1].kind === "corner") foldLine(at, sy, at, sy + height);
        if (teeth && !thick) {
          // 바닥에 붙이는 날개: 곧은 구간은 한 장, 굽는 구간은 톱니
          const n = s.kind === "corner" ? Math.max(2, Math.ceil(s.len / 6)) : 1;
          for (let i = 0; i < n; i++) { const a = at + (s.len * i) / n, b = at + (s.len * (i + 1)) / n, inset = Math.min(2, (b - a) / 3); net.flaps.push({ closed: true, pts: [[a, sy + height], [a + inset, sy + height + FLAP], [b - inset, sy + height + FLAP], [b, sy + height]] }); }
        }
        if (withHoles && s.kind === "flat") for (const h of holes.filter((x) => x.face === s.face)) {
          const u = h.face === "front" ? h.fx - x0 : h.face === "right" ? h.fy - y0 : h.face === "back" ? x1 - h.fx : y1 - h.fy; // 면 왼쪽 끝에서 잰 거리(바깥에서 볼 때)
          const along = u - r - (s.from ?? 0);
          if (along < -0.01 || along > s.len + 0.01) continue;
          addHole(at + along, sy + height - (h.fz - z0), h.w, h.h, h.name, "옆면 띠", { x: at, y: sy, w: s.len, h: height });
        }
        at += s.len;
      });
      if (teeth && !thick) foldLine(sx, sy + height, sx + L, sy + height);
      if (fw < 0.01 && fd < 0.01) {
        // 원통: 구멍은 각도로 자리를 잡는다(이음은 뒤쪽 가운데, 바깥에서 볼 때 왼쪽에서 오른쪽으로 뒤→왼쪽→앞→오른쪽)
        if (withHoles) for (const h of holes.filter((x) => x.face !== "top" && x.face !== "bottom")) {
          const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
          let a = Math.atan2(h.fy - cy, h.fx - cx) - Math.PI / 2; while (a < 0) a += 2 * Math.PI;
          addHole(sx + (a / (2 * Math.PI)) * L, sy + height - (h.fz - z0), h.w, h.h, h.name, "옆면 띠", { x: sx, y: sy, w: L, h: height });
        }
      }
    };
    const sx = MARGIN, sy = MARGIN;
    strip(sx, sy, H, hasBottom, style === "band" ? "띠" : "옆면 띠", true);
    net.w = sx + L + FLAP + MARGIN; bottomY = sy + H + (hasBottom && !thick ? FLAP : 0);
    let px = MARGIN;
    const rowY = bottomY + GAP; let rowH = 0;
    if (hasBottom) {
      // 바닥 판: 얇은 시트는 띠의 날개를 판 밑에 붙이고, 두꺼운 판은 띠 안쪽에 끼운다(판 두께만큼 작게)
      const inset = thick ? (t ?? 0) : 0, bw = W - 2 * inset, bd = D - 2 * inset;
      net.cut.push(roundRect(px, rowY, bw, bd, Math.max(0, r - inset)));
      label(roundInner(px, rowY, bw, bd, Math.max(0, r - inset)), "바닥");
      for (const h of holes.filter((x) => x.face === "bottom")) addHole(px + (x1 - h.fx) - inset, rowY + (y1 - h.fy) - inset, h.w, h.h, h.name, "바닥", { x: px, y: rowY, w: bw, h: bd, r: Math.max(0, r - inset) });
      px += bw + GAP; rowH = Math.max(rowH, bd);
    }
    if (lid === "separate" || (lid === "attached" && hasBottom)) {
      net.cut.push(roundRect(px, rowY, W, D, r));
      label(roundInner(px, rowY, W, D, r), "뚜껑 (따로)");
      for (const h of holes.filter((x) => x.face === "top")) addHole(px + (h.fx - x0), rowY + (y1 - h.fy), h.w, h.h, h.name, "뚜껑", { x: px, y: rowY, w: W, h: D, r: r as number });
      px += W + GAP; rowH = Math.max(rowH, D);
    }
    net.w = Math.max(net.w, px - GAP + MARGIN);
    bottomY = rowH ? rowY + rowH : bottomY;
    if ((lid === "separate" || (lid === "attached" && hasBottom)) && !thick) {
      // 뚜껑 턱: 뚜껑 판 밑에 붙여 몸통 위에 씌우는 낮은 띠
      const ry = bottomY + GAP;
      strip(MARGIN, ry, FLAP, true, "뚜껑 턱", false);
      bottomY = ry + 2 * FLAP;
    }
    if (bendR > 0.05) { net.notesKo.push(thick ? "옅은 띠: 접지 말고 열풍기로 데워 둥글게 굽히는 자리예요. 굽힘 길이는 판 두께 가운데를 기준으로 잡은 어림이라, 자투리로 먼저 굽혀 보고 길이를 맞춰요." : "옅은 띠: 접지 말고 둥글게 마는 자리예요."); }
    if (style === "band") { net.notesKo.push("띠 끝의 날개만큼 겹쳐서 고정해요(벨크로·단추·끈). 몸에 차는 띠는 손가락 하나가 들어갈 만큼만 조여요."); }
  }

  // 글 자리 잡기: 그림 안(눈금 위)에서, 선(자르는 선·접는 선·홈·날개 윤곽)을 피한다
  net.w = Math.max(net.w, 2 * MARGIN + 120);
  const footY = bottomY + GAP + 6;
  const lines: Seg[] = [...net.cut, ...net.fold, ...net.grooves, ...net.flaps].flatMap((p) => p.pts.slice(p.closed ? 0 : 1).map((b, i) => { const a = p.closed ? p.pts[(i + p.pts.length - 1) % p.pts.length] : p.pts[i]; return [a[0], a[1], b[0], b[1]] as Seg; }));
  const placed = placeLabels({ holes: holeReqs, faces: faceReqs, lines, bounds: { x0: 2, y0: 2, x1: net.w - 2, y1: footY - 4 } });
  net.labels = placed.labels;
  const holeLine = (n: number) => { const h = net.holes[n - 1]; return `${h.n}. ${h.name} (${h.piece})`; };
  if (placed.listedHoles.length) net.notesKo.push("그림에 번호만 적은 구멍의 이름이에요(자리가 좁아 이름을 옆에 적지 못했어요):", ...placed.listedHoles.map(holeLine));
  if (placed.unplacedHoles.length) net.notesKo.push(`번호를 적을 자리도 없던 구멍: ${placed.unplacedHoles.join(", ")}번. 위 목록의 조각 이름으로 자리를 찾아 주세요.`);
  if (placed.unplacedFaces.length) net.notesKo.push(`자리가 좁아 그림에 적지 못한 면 이름: ${placed.unplacedFaces.join(", ")}`);
  // 눈금과 안내
  const dims = `${W.toFixed(1)} x ${D.toFixed(1)} x ${H.toFixed(1)} mm`;
  net.notesKo.unshift(
    `${region.name} · ${region.material.name || "PP"} ${t ?? "두께 확인 필요"}mm · ${dims.replaceAll(" x ", "×").replace(" mm", "mm")} · ${UNFOLD_STYLE_LABEL[style]} · 뚜껑 ${{ attached: "붙어 있음", separate: "따로", none: "없음" }[lid]}`,
    "보이는 면이 바깥이에요. 접는 선은 뒤로(그림 반대쪽으로) 접어요. 바닥은 아래에서 본 모습이라 왼쪽·오른쪽이 뒤집혀 보여요.",
    thick ? `실선: 톱·칼로 자르기 / 주황 띠(폭 ${t}mm): 접는 홈 자리. 이 자리의 안쪽(반대쪽) 면에 칼이나 조각칼로 V자 홈을 내고, 열풍기로 데워 접어요. 홈 깊이는 자투리로 먼저 접어 보고 정해요.` : "실선: 자르기 / 파란 점선: 접기(칼등으로 금을 긋고 접어요) / 회색 날개: 양면테이프를 붙이는 자리",
    ...(thick ? ["두꺼운 PP는 날개를 접어 붙이지 않아요. 테이프·접착제가 잘 붙지 않아 모서리는 맞대고 나사·끈·리벳으로 고정해요. 데운 판은 식을 때까지 맨손으로 잡지 않아요."] : [])
  );
  // 눈금 안내 한 줄(약 120mm)이 잘리지 않을 폭은 지키고, 긴 안내 글은 그림 폭에 맞춰 줄을 나눈다
  net.notesKo = net.notesKo.flatMap((line) => wrapToWidth(line, NOTE_SIZE, net.w - 2 * MARGIN));
  net.h = footY + 8 + NOTE_PITCH * (net.notesKo.length + 1) + MARGIN;
  return { net };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const n2 = (v: number) => (Math.round(v * 100) / 100).toString();
const d = (p: NetPath) => `M${p.pts.map(([x, y]) => `${n2(x)} ${n2(y)}`).join("L")}${p.closed ? "z" : ""}`;
const footTop = (net: Net) => net.h - MARGIN - NOTE_PITCH * (net.notesKo.length + 1) - 8;

/** 글꼴 이름: PDF에 넣는 글꼴과 같은 것(IBM Plex Sans KR). 달그락 화면의 글꼴이기도 하다 */
export const UNFOLD_FONT_FAMILY = "IBM Plex Sans KR";
/** 그 글꼴이 없는 기기에서 차례로 대신 쓰는 글꼴 */
export const UNFOLD_FONT_STACK = `'${UNFOLD_FONT_FAMILY}', 'Noto Sans KR', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif`;
export const SCALE_NOTE = "50mm 눈금: 인쇄 후 자로 재서 50mm인지 확인 (배율 100%)";

export type NetText = { x: number; y: number; size: number; text: string; center: boolean; gray: boolean; rot: boolean };
/** 그림에 찍는 글 전부(자리·크기·색). SVG와 PDF가 이 목록 하나를 같이 쓴다 */
export function netTexts(net: Net): NetText[] {
  const fy = footTop(net);
  return [
    ...net.labels.map((l) => ({ x: l.x, y: l.y, size: l.size, text: l.ko, center: true, gray: !!l.gray, rot: !!l.rot })),
    { x: MARGIN, y: fy + 8, size: NOTE_SIZE, text: SCALE_NOTE, center: false, gray: false, rot: false },
    ...net.notesKo.map((line, i) => ({ x: MARGIN, y: fy + 8 + NOTE_PITCH * (i + 1), size: NOTE_SIZE, text: line, center: false, gray: false, rot: false }))
  ];
}
/** 50mm 눈금의 선분들 (그림 좌표) */
export function scaleBar(net: Net): NetPath[] {
  const fy = footTop(net);
  return [{ pts: [[MARGIN, fy], [MARGIN + 50, fy]] }, ...[0, 10, 20, 30, 40, 50].map((k) => ({ pts: [[MARGIN + k, fy - (k % 50 ? 1 : 2)], [MARGIN + k, fy + (k % 50 ? 1 : 2)]] as Pt[] }))];
}

/**
 * 전개도 SVG (1:1 mm, 한글 안내).
 * fontCss: 글꼴을 파일 안에 넣는 @font-face 글(서버가 내려받을 때 넣는다). 없으면 기기에 있는 글꼴로 보인다.
 */
export function netSvg(net: Net, fontCss?: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${n2(net.w)}mm" height="${n2(net.h)}mm" viewBox="0 0 ${n2(net.w)} ${n2(net.h)}" font-family="${UNFOLD_FONT_STACK}">
<title>${esc(net.title)}</title>${fontCss ? `\n<style>${fontCss}</style>` : ""}
${net.zones.length ? `<path d="${net.zones.map(d).join(" ")}" fill="#e8eef2" stroke="none"/>` : ""}
${net.flaps.map((f) => `<path d="${d(f)}" fill="#ddd" stroke="#000" stroke-width=".3"/>`).join("\n")}
${net.grooves.length ? `<path d="${net.grooves.map(d).join(" ")}" fill="#f6b26b" fill-opacity=".55" stroke="#c96a00" stroke-width=".2"/>` : ""}
<path d="${net.cut.map(d).join(" ")}" fill="none" stroke="#000" stroke-width=".35"/>
${net.fold.length ? `<path d="${net.fold.map(d).join(" ")}" fill="none" stroke="#2a7fd6" stroke-width=".3" stroke-dasharray="2 1.5"/>` : ""}
<path d="${scaleBar(net).map(d).join(" ")}" stroke="#000" stroke-width=".3" fill="none"/>
${netTexts(net).map((t) => `<text x="${n2(t.x)}" y="${n2(t.y)}" font-size="${t.size}"${t.center ? ' text-anchor="middle"' : ""}${t.gray ? ' fill="#888"' : ""}${t.rot ? ` transform="rotate(-90 ${n2(t.x)} ${n2(t.y)})"` : ""}>${esc(t.text)}</text>`).join("\n")}
</svg>
`;
}

// ───────────── A4로 나눠 찍기 (PDF는 lib/housing-unfold-pdf.ts) ─────────────

export const PAGE_MARGIN = 10;
const A4: Pt = [210, 297];
/** PDF 종이 나눔: 한 장에 들어가면 그 방향의 A4 한 장, 아니면 세로 A4 여러 장 */
export function pdfLayout(net: Net): { pw: number; ph: number; cols: number; rows: number } {
  const fits = (pw: number, ph: number) => net.w <= pw - 2 * PAGE_MARGIN && net.h <= ph - 2 * PAGE_MARGIN;
  const [pw, ph] = fits(A4[0], A4[1]) ? A4 : fits(A4[1], A4[0]) ? [A4[1], A4[0]] : A4;
  return { pw, ph, cols: Math.max(1, Math.ceil(net.w / (pw - 2 * PAGE_MARGIN))), rows: Math.max(1, Math.ceil(net.h / (ph - 2 * PAGE_MARGIN))) };
}
/** PDF 장마다 아래에 찍는 한 줄 (그림 밖, 종이 여백) */
export function pageFooter(page: number, pages: number, row: number, col: number): string {
  return `1:1 · 배율 100%로 인쇄 · ${pages}장 중 ${page}장 · ${row}행 ${col}열${pages > 1 ? " · 점선 틀을 따라 이어 붙여요" : ""}`;
}

/** PDF가 몇 장으로 나뉘는지 (화면 안내용) */
export function pdfPages(net: Net): number {
  const { cols, rows } = pdfLayout(net);
  return cols * rows;
}
