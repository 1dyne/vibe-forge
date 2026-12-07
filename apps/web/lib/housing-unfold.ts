import type { HousingRegion, ProductForm } from "./project-types";
import { regionBox, type Box3 } from "./housing-geom";

// 전개도 (1:1 mm): 얇은 PP 시트(pp_sheet)와 두꺼운 PP 판(plastic_form)을 펼친 그림.
// 완성품 형태의 도형과 겉 기능(단추·화면·케이블 구멍)에서 그대로 만든다. 값을 지어내지 않는다:
// 둥근 모서리의 반지름처럼 도형에 없는 값은 사람에게 묻는 자리(ask)로 돌려준다.
// 그림은 판의 바깥 면이다. 접는 선은 뒤로(그림 반대쪽으로) 접는다.
// 화면도 읽으므로 node 모듈을 쓰지 않는다. 같은 그림을 SVG(한글)와 PDF(영문·기호)로 낸다.

type Pt = [number, number];
export type NetPath = { pts: Pt[]; closed?: boolean };
export type NetLabel = { x: number; y: number; size: number; ko: string; en: string };
export type Net = {
  title: string; w: number; h: number; thick: boolean; style: UnfoldStyle; lid: UnfoldLid;
  cut: NetPath[]; fold: NetPath[]; grooves: NetPath[]; zones: NetPath[]; flaps: NetPath[];
  labels: NetLabel[]; notesKo: string[]; notesEn: string[];
  /** 구멍 번호와 이름 (PDF에는 번호만 찍힌다) */
  holes: Array<{ n: number; name: string; piece: string }>;
};
export type UnfoldStyle = "box" | "rounded_box" | "wrap" | "band";
export type UnfoldLid = "attached" | "separate" | "none";
export type UnfoldResult = { net: Net; ask?: undefined } | { net?: undefined; ask: string };

export const UNFOLD_STYLE_LABEL: Record<UnfoldStyle, string> = { box: "각진 상자", rounded_box: "모서리가 둥근 상자", wrap: "둥글게 감는 통", band: "띠·밴드" };
/** 붙이는 날개의 폭 mm (기존 상자 전개도와 같은 값) */
const FLAP = 10;
const MARGIN = 15;
const GAP = 12;

type Hole = { face: "front" | "back" | "left" | "right" | "top" | "bottom"; fx: number; fy: number; fz: number; w: number; h: number; name: string };
function holesOf(box: Box3, form: ProductForm): Hole[] {
  const [x0, y0, z0] = box.min, [x1, y1, z1] = box.max;
  return form.features.filter((f) => { const [fx, fy, fz] = f.position; return fx >= x0 - 6 && fx <= x1 + 6 && fy >= y0 - 6 && fy <= y1 + 6 && fz >= z0 - 6 && fz <= z1 + 6; })
    .map((f) => ({ face: f.facing, fx: f.position[0], fy: f.position[1], fz: f.position[2], w: f.size[0], h: f.size[1], name: f.name }));
}

const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n = 12): Pt[] => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as Pt; });
/** 모서리가 둥근 네모 (r=0이면 그냥 네모) */
function roundRect(x: number, y: number, w: number, h: number, r: number): NetPath {
  const q = Math.max(0, Math.min(r, w / 2, h / 2));
  if (q < 0.05) return { pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true };
  const H = Math.PI / 2;
  return { closed: true, pts: [...arc(x + w - q, y + q, q, -H, 0), ...arc(x + w - q, y + h - q, q, 0, H), ...arc(x + q, y + h - q, q, H, 2 * H), ...arc(x + q, y + q, q, 2 * H, 3 * H)] };
}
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
  const style = unfoldStyleOf(region, form);
  if (!style || first.primitive === "sphere" || first.primitive === "cone") return { ask: `${region.name}: 공·원뿔 모양은 판 한 장으로 펼 수 없어요. 상자나 원통으로 바꾸거나, 띠로 감는 모양(unfold.style을 band로)으로 정해 주세요.` };
  const thick = region.method === "plastic_form";
  const t = region.material.thicknessMm;
  if (thick && t == null) return { ask: `${region.name}: 두꺼운 판은 두께(material.thicknessMm)를 알아야 접는 홈과 굽힘 길이를 그릴 수 있어요. 판 두께를 정해 주세요.` };
  const W = box.max[0] - box.min[0], D = box.max[1] - box.min[1], H = box.max[2] - box.min[2];
  const lid: UnfoldLid = region.unfold?.lid ?? (style === "box" ? "attached" : style === "band" ? "none" : "separate");
  const net: Net = { title: `${region.name} 전개도 (1:1)`, w: 0, h: 0, thick, style, lid, cut: [], fold: [], grooves: [], zones: [], flaps: [], labels: [], notesKo: [], notesEn: [], holes: [] };
  const holes = holesOf(box, form);
  const addHole = (cx: number, cy: number, w: number, h: number, name: string, piece: string) => {
    const n = net.holes.length + 1; net.holes.push({ n, name, piece });
    net.cut.push(rect(cx - w / 2, cy - h / 2, w, h));
    net.labels.push({ x: cx, y: cy + h / 2 + 4, size: 3, ko: `${n}. ${name}`, en: `H${n}` });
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
  const label = (x: number, y: number, ko: string, en: string, size = 5) => net.labels.push({ x, y, size, ko, en });
  const [x0, y0, z0] = box.min, [x1, y1] = box.max;
  let bottomY = MARGIN; // 다음 조각을 놓을 y

  if (style === "box") {
    // 십자 전개도: 바닥을 가운데, 벽 넷을 둘레에. 그림은 바깥 면(바닥은 아래에서 본 모습)이라 왼쪽·오른쪽이 뒤집혀 보인다.
    const topH = lid === "attached" ? D : 0;
    const ox = MARGIN + FLAP + H, yb = MARGIN + (lid === "attached" ? FLAP : 0) + topH, oy = yb + H;
    const panels: Record<string, { x: number; y: number; w: number; h: number; ko: string; en: string }> = {
      back: { x: ox, y: yb, w: W, h: H, ko: "뒤", en: "BACK" }, bottom: { x: ox, y: oy, w: W, h: D, ko: "바닥", en: "BOTTOM" },
      front: { x: ox, y: oy + D, w: W, h: H, ko: "앞", en: "FRONT" }, right: { x: ox - H, y: oy, w: H, h: D, ko: "오른쪽", en: "RIGHT" }, left: { x: ox + W, y: oy, w: H, h: D, ko: "왼쪽", en: "LEFT" },
      ...(lid === "attached" ? { top: { x: ox, y: yb - D, w: W, h: D, ko: "뚜껑", en: "LID" } } : {})
    };
    for (const p of Object.values(panels)) label(p.x + p.w / 2, p.y + p.h / 2, p.ko, p.en);
    const yTop = yb - topH;
    net.cut.push({ closed: true, pts: [[ox, yTop], [ox + W, yTop], [ox + W, oy], [ox + W + H, oy], [ox + W + H, oy + D], [ox + W, oy + D], [ox + W, oy + D + H], [ox, oy + D + H], [ox, oy + D], [ox - H, oy + D], [ox - H, oy], [ox, oy]] });
    foldLine(ox, oy, ox + W, oy); foldLine(ox, oy + D, ox + W, oy + D); foldLine(ox, oy, ox, oy + D); foldLine(ox + W, oy, ox + W, oy + D);
    if (lid === "attached") foldLine(ox, yb, ox + W, yb);
    flap(ox, yb, H, "l"); flap(ox + W, yb, H, "r"); flap(ox, oy + D, H, "l"); flap(ox + W, oy + D, H, "r");
    if (lid === "attached") flap(ox, yTop, W, "t");
    for (const h of holes) {
      const dz = h.fz - z0, mx = x1 - h.fx, my = y1 - h.fy; // 바깥에서 본 좌표: x는 뒤집힌다
      if (h.face === "bottom") addHole(ox + mx, oy + my, h.w, h.h, h.name, "바닥");
      else if (h.face === "back") addHole(ox + mx, oy - dz, h.w, h.h, h.name, "뒤");
      else if (h.face === "front") addHole(ox + mx, oy + D + dz, h.w, h.h, h.name, "앞");
      else if (h.face === "left") addHole(ox + W + dz, oy + my, h.h, h.w, h.name, "왼쪽");
      else if (h.face === "right") addHole(ox - dz, oy + my, h.h, h.w, h.name, "오른쪽");
      else if (h.face === "top" && lid === "attached") addHole(ox + mx, yb - my, h.w, h.h, h.name, "뚜껑");
    }
    net.w = ox + W + H + FLAP + MARGIN; bottomY = oy + D + H + FLAP;
    if (lid === "separate") {
      // 따로 자르는 뚜껑: 판 + 사방 턱(날개 폭만큼). 두꺼운 판은 판만 자른다
      const rim = thick ? 0 : FLAP, lx = MARGIN + FLAP + rim, ly = bottomY + GAP + rim;
      label(lx + W / 2, ly + D / 2, "뚜껑 (따로)", "LID (separate)");
      if (thick) net.cut.push(rect(lx, ly, W, D));
      else {
        net.cut.push({ closed: true, pts: [[lx, ly - rim], [lx + W, ly - rim], [lx + W, ly], [lx + W + rim, ly], [lx + W + rim, ly + D], [lx + W, ly + D], [lx + W, ly + D + rim], [lx, ly + D + rim], [lx, ly + D], [lx - rim, ly + D], [lx - rim, ly], [lx, ly]] });
        foldLine(lx, ly, lx + W, ly); foldLine(lx, ly + D, lx + W, ly + D); foldLine(lx, ly, lx, ly + D); foldLine(lx + W, ly, lx + W, ly + D);
        flap(lx, ly - rim, rim, "l"); flap(lx + W, ly - rim, rim, "r"); flap(lx, ly + D, rim, "l"); flap(lx + W, ly + D, rim, "r");
      }
      for (const h of holes.filter((x) => x.face === "top")) addHole(lx + (h.fx - x0), ly + (y1 - h.fy), h.w, h.h, h.name, "뚜껑");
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
    type Seg = { kind: "flat" | "corner"; len: number; face?: Hole["face"]; from?: number; ko?: string; en?: string };
    const segs: Seg[] = [
      { kind: "flat", len: fw / 2, face: "back", from: fw / 2, ko: "뒤", en: "BACK" }, { kind: "corner", len: corner },
      { kind: "flat", len: fd, face: "left", from: 0, ko: "왼쪽", en: "LEFT" }, { kind: "corner", len: corner },
      { kind: "flat", len: fw, face: "front", from: 0, ko: "앞", en: "FRONT" }, { kind: "corner", len: corner },
      { kind: "flat", len: fd, face: "right", from: 0, ko: "오른쪽", en: "RIGHT" }, { kind: "corner", len: corner },
      { kind: "flat", len: fw / 2, face: "back", from: 0, ko: "뒤", en: "BACK" }
    ];
    const L = segs.reduce((a, s) => a + s.len, 0);
    net.notesKo.push(`옆면 띠의 길이는 ${L.toFixed(1)}mm예요(붙이는 날개는 빼고). 판을 살 때 이 길이보다 넉넉한 것으로 골라 주세요.`); net.notesEn.push(`Side strip length: ${L.toFixed(1)} mm (without the glue tab).`);
    const hasBottom = style !== "band";
    const strip = (sx: number, sy: number, height: number, teeth: boolean, ko: string, en: string, withHoles: boolean) => {
      net.cut.push(rect(sx, sy, L, height));
      label(sx + L / 2, sy + height / 2, ko, en, Math.min(5, Math.max(3, height / 3)));
      // 이음: 얇은 시트는 겹쳐 붙이는 날개, 두꺼운 판은 맞대기
      flap(sx + L, sy, height, "r");
      let at = sx;
      segs.forEach((s, k) => {
        if (s.len <= 0.01) { at += s.len; return; }
        if (s.kind === "corner") {
          if (bendR > 0.05) net.zones.push(rect(at, sy, s.len, height));
        } else if (s.ko && height > 12 && s.len > 14 && k !== 0) label(at + s.len / 2, sy + 6, s.ko, s.en!, 3.5);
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
          addHole(at + along, sy + height - (h.fz - z0), h.w, h.h, h.name, "옆면 띠");
        }
        at += s.len;
      });
      if (teeth && !thick) foldLine(sx, sy + height, sx + L, sy + height);
      if (fw < 0.01 && fd < 0.01) {
        // 원통: 구멍은 각도로 자리를 잡는다(이음은 뒤쪽 가운데, 바깥에서 볼 때 왼쪽에서 오른쪽으로 뒤→왼쪽→앞→오른쪽)
        if (withHoles) for (const h of holes.filter((x) => x.face !== "top" && x.face !== "bottom")) {
          const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
          let a = Math.atan2(h.fy - cy, h.fx - cx) - Math.PI / 2; while (a < 0) a += 2 * Math.PI;
          addHole(sx + (a / (2 * Math.PI)) * L, sy + height - (h.fz - z0), h.w, h.h, h.name, "옆면 띠");
        }
      }
    };
    const sx = MARGIN, sy = MARGIN;
    strip(sx, sy, H, hasBottom, style === "band" ? "띠" : "옆면 띠", style === "band" ? "BAND" : "SIDE STRIP", true);
    net.w = sx + L + FLAP + MARGIN; bottomY = sy + H + (hasBottom && !thick ? FLAP : 0);
    let px = MARGIN;
    const rowY = bottomY + GAP; let rowH = 0;
    if (hasBottom) {
      // 바닥 판: 얇은 시트는 띠의 날개를 판 밑에 붙이고, 두꺼운 판은 띠 안쪽에 끼운다(판 두께만큼 작게)
      const inset = thick ? (t ?? 0) : 0, bw = W - 2 * inset, bd = D - 2 * inset;
      net.cut.push(roundRect(px, rowY, bw, bd, Math.max(0, r - inset)));
      label(px + bw / 2, rowY + bd / 2, "바닥", "BOTTOM");
      for (const h of holes.filter((x) => x.face === "bottom")) addHole(px + (x1 - h.fx) - inset, rowY + (y1 - h.fy) - inset, h.w, h.h, h.name, "바닥");
      px += bw + GAP; rowH = Math.max(rowH, bd);
    }
    if (lid === "separate" || (lid === "attached" && hasBottom)) {
      net.cut.push(roundRect(px, rowY, W, D, r));
      label(px + W / 2, rowY + D / 2, "뚜껑 (따로)", "LID (separate)");
      for (const h of holes.filter((x) => x.face === "top")) addHole(px + (h.fx - x0), rowY + (y1 - h.fy), h.w, h.h, h.name, "뚜껑");
      px += W + GAP; rowH = Math.max(rowH, D);
    }
    net.w = Math.max(net.w, px - GAP + MARGIN);
    bottomY = rowH ? rowY + rowH : bottomY;
    if ((lid === "separate" || (lid === "attached" && hasBottom)) && !thick) {
      // 뚜껑 턱: 뚜껑 판 밑에 붙여 몸통 위에 씌우는 낮은 띠
      const ry = bottomY + GAP;
      strip(MARGIN, ry, FLAP, true, "뚜껑 턱", "LID RIM", false);
      bottomY = ry + 2 * FLAP;
    }
    if (bendR > 0.05) { net.notesKo.push(thick ? "옅은 띠: 접지 말고 열풍기로 데워 둥글게 굽히는 자리예요. 굽힘 길이는 판 두께 가운데를 기준으로 잡은 어림이라, 자투리로 먼저 굽혀 보고 길이를 맞춰요." : "옅은 띠: 접지 말고 둥글게 마는 자리예요."); net.notesEn.push(thick ? "Light band: heat and bend round, do not crease. Bend length is an estimate (mid-thickness)." : "Light band: roll round, do not crease."); }
    if (style === "band") { net.notesKo.push("띠 끝의 날개만큼 겹쳐서 고정해요(벨크로·단추·끈). 몸에 차는 띠는 손가락 하나가 들어갈 만큼만 조여요."); net.notesEn.push("Overlap the end tab to close (velcro / snap / cord)."); }
  }

  // 눈금과 안내
  const footY = bottomY + GAP + 6;
  const dims = `${W.toFixed(1)} x ${D.toFixed(1)} x ${H.toFixed(1)} mm`;
  net.notesKo.unshift(
    `${region.name} · ${region.material.name || "PP"} ${t ?? "두께 확인 필요"}mm · ${dims.replaceAll(" x ", "×").replace(" mm", "mm")} · ${UNFOLD_STYLE_LABEL[style]} · 뚜껑 ${{ attached: "붙어 있음", separate: "따로", none: "없음" }[lid]}`,
    "보이는 면이 바깥이에요. 접는 선은 뒤로(그림 반대쪽으로) 접어요. 바닥은 아래에서 본 모습이라 왼쪽·오른쪽이 뒤집혀 보여요.",
    thick ? `실선: 톱·칼로 자르기 / 주황 띠(폭 ${t}mm): 접는 홈 자리. 이 자리의 안쪽(반대쪽) 면에 칼이나 조각칼로 V자 홈을 내고, 열풍기로 데워 접어요. 홈 깊이는 자투리로 먼저 접어 보고 정해요.` : "실선: 자르기 / 파란 점선: 접기(칼등으로 금을 긋고 접어요) / 회색 날개: 양면테이프를 붙이는 자리",
    ...(thick ? ["두꺼운 PP는 날개를 접어 붙이지 않아요. 테이프·접착제가 잘 붙지 않아 모서리는 맞대고 나사·끈·리벳으로 고정해요. 데운 판은 식을 때까지 맨손으로 잡지 않아요."] : [])
  );
  net.notesEn.unshift(
    `${dims}, sheet ${t ?? "?"} mm, ${style}, lid: ${lid}. Outside face shown; fold away from you.`,
    thick ? `Solid: cut (saw/knife). Orange band (${t} mm): groove on the INSIDE face, then heat and fold. No glue tabs.` : "Solid: cut. Blue dashed: fold (score first). Grey tabs: double-sided tape."
  );
  // 눈금 안내 한 줄(약 120mm)이 잘리지 않을 폭은 지키고, 긴 안내 글은 그림 폭에 맞춰 줄을 나눈다
  net.w = Math.max(net.w, 2 * MARGIN + 120);
  const perLine = Math.max(20, Math.floor((net.w - 2 * MARGIN) / 3.5));
  net.notesKo = net.notesKo.flatMap((line) => wrapWords(line, perLine));
  net.h = footY + 8 + 5 * (net.notesKo.length + 1) + MARGIN;
  return { net };
}

/** 낱말 사이에서 줄을 나눈다(한글 한 자를 글자 크기만큼의 폭으로 어림한다) */
function wrapWords(line: string, perLine: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const word of line.split(" ")) {
    if (cur && cur.length + 1 + word.length > perLine) { out.push(cur); cur = word; }
    else cur = cur ? `${cur} ${word}` : word;
  }
  if (cur) out.push(cur);
  return out;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const n2 = (v: number) => (Math.round(v * 100) / 100).toString();
const d = (p: NetPath) => `M${p.pts.map(([x, y]) => `${n2(x)} ${n2(y)}`).join("L")}${p.closed ? "z" : ""}`;
const footTop = (net: Net) => net.h - MARGIN - 5 * (net.notesKo.length + 1) - 8;

/** 전개도 SVG (1:1 mm, 한글 안내) */
export function netSvg(net: Net): string {
  const fy = footTop(net);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${n2(net.w)}mm" height="${n2(net.h)}mm" viewBox="0 0 ${n2(net.w)} ${n2(net.h)}">
<title>${esc(net.title)}</title>
${net.zones.length ? `<path d="${net.zones.map(d).join(" ")}" fill="#e8eef2" stroke="none"/>` : ""}
${net.flaps.map((f) => `<path d="${d(f)}" fill="#ddd" stroke="#000" stroke-width=".3"/>`).join("\n")}
${net.grooves.length ? `<path d="${net.grooves.map(d).join(" ")}" fill="#f6b26b" fill-opacity=".55" stroke="#c96a00" stroke-width=".2"/>` : ""}
<path d="${net.cut.map(d).join(" ")}" fill="none" stroke="#000" stroke-width=".35"/>
${net.fold.length ? `<path d="${net.fold.map(d).join(" ")}" fill="none" stroke="#2a7fd6" stroke-width=".3" stroke-dasharray="2 1.5"/>` : ""}
${net.labels.map((l) => `<text x="${n2(l.x)}" y="${n2(l.y)}" font-size="${l.size}" text-anchor="middle" fill="${l.size >= 5 ? "#888" : "#000"}">${esc(l.ko)}</text>`).join("\n")}
<g transform="translate(${MARGIN} ${n2(fy)})"><path d="M0 0h50M0 -2v4M10 -1v2M20 -1v2M30 -1v2M40 -1v2M50 -2v4" stroke="#000" stroke-width=".3" fill="none"/><text x="0" y="8" font-size="3.5">50mm 눈금: 인쇄 후 자로 재서 50mm인지 확인 (배율 100%)</text>
${net.notesKo.map((line, i) => `<text x="0" y="${13 + i * 5}" font-size="3.5">${esc(line)}</text>`).join("\n")}</g>
</svg>
`;
}

// ───────────── PDF (1:1, A4로 나눠 찍기) ─────────────
// 글꼴을 넣지 않는 작은 PDF다. 한글 글꼴이 없어 글은 영문과 기호만 쓴다(설명은 SVG와 하우징 문서에 있다).

const PT = 72 / 25.4;
const A4: Pt = [210, 297];
const PAGE_MARGIN = 10;

/** 전개도 PDF. 그림이 A4보다 크면 여러 장으로 나눈다(장마다 겹치는 곳 없이 이어 붙인다) */
export function netPdf(net: Net): string {
  const ascii = (s: string) => s.replace(/[^\x20-\x7e]/g, "?").replace(/([\\()])/g, "\\$1");
  const fy = footTop(net);
  const P = (x: number, y: number) => `${n2(x * PT)} ${n2((net.h - y) * PT)}`;
  const path = (p: NetPath) => `${p.pts.map(([x, y], i) => `${P(x, y)} ${i ? "l" : "m"}`).join(" ")}${p.closed ? " h" : ""}`;
  const text = (x: number, y: number, size: number, s: string, center = false) => `BT /F1 ${n2(size * PT)} Tf ${n2((x - (center ? (s.length * size * 0.5) / 2 : 0)) * PT)} ${n2((net.h - y) * PT)} Td (${ascii(s)}) Tj ET`;
  const body = [
    net.zones.length ? `0.91 0.93 0.95 rg ${net.zones.map(path).join(" ")} f` : "",
    ...net.flaps.map((f) => `0.87 0.87 0.87 rg 0 0 0 RG 0.85 w ${path(f)} B`),
    net.grooves.length ? `0.96 0.70 0.42 rg 0.79 0.42 0 RG 0.57 w ${net.grooves.map(path).join(" ")} B` : "",
    `0 0 0 RG 0.99 w [] 0 d ${net.cut.map(path).join(" ")} S`,
    net.fold.length ? `0.16 0.5 0.84 RG 0.85 w [5.67 4.25] 0 d ${net.fold.map(path).join(" ")} S [] 0 d` : "",
    "0 0 0 rg 0 0 0 RG",
    ...net.labels.map((l) => text(l.x, l.y, l.size, l.en, true)),
    `0.85 w ${path({ pts: [[MARGIN, fy], [MARGIN + 50, fy]] })} S ${[0, 10, 20, 30, 40, 50].map((k) => path({ pts: [[MARGIN + k, fy - (k % 50 ? 1 : 2)], [MARGIN + k, fy + (k % 50 ? 1 : 2)]] })).join(" ")} S`,
    text(MARGIN, fy + 8, 3.5, "50 mm scale bar: print at 100% (no fit-to-page), then measure it."),
    ...net.notesEn.map((line, i) => text(MARGIN, fy + 13 + i * 5, 3.5, line)),
    ...(net.holes.length ? [text(MARGIN, fy + 13 + net.notesEn.length * 5, 3.5, `Holes: ${net.holes.map((h) => `H${h.n}`).join(", ")} (names are in the SVG / housing document).`)] : [])
  ].filter(Boolean).join("\n");
  // 한 장에 들어가면 그 방향의 A4 한 장, 아니면 세로 A4로 나눈다
  const fits = (pw: number, ph: number) => net.w <= pw - 2 * PAGE_MARGIN && net.h <= ph - 2 * PAGE_MARGIN;
  const [pw, ph] = fits(A4[0], A4[1]) ? A4 : fits(A4[1], A4[0]) ? [A4[1], A4[0]] : A4;
  const tw = pw - 2 * PAGE_MARGIN, th = ph - 2 * PAGE_MARGIN;
  const cols = Math.max(1, Math.ceil(net.w / tw)), rows = Math.max(1, Math.ceil(net.h / th));
  const objs: string[] = [];
  const add = (s: string) => { objs.push(s); return objs.length; };
  const stream = (dict: string, s: string) => `<< ${dict} /Length ${s.length} >>\nstream\n${s}\nendstream`;
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const form = add(stream(`/Type /XObject /Subtype /Form /BBox [0 0 ${n2(net.w * PT)} ${n2(net.h * PT)}] /Resources << /Font << /F1 ${font} 0 R >> >>`, body));
  const pagesId = objs.length + 1 + cols * rows * 2;
  const kids: number[] = [];
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    // 이 장에 보이는 그림 창: 왼쪽 위에서 (col*tw, row*th)
    const dx = PAGE_MARGIN - col * tw, dy = ph - PAGE_MARGIN - net.h + row * th;
    const content = [
      `q ${n2(PAGE_MARGIN * PT)} ${n2(PAGE_MARGIN * PT)} ${n2(tw * PT)} ${n2(th * PT)} re W n`,
      `1 0 0 1 ${n2(dx * PT)} ${n2(dy * PT)} cm /N1 Do Q`,
      `0.6 0.6 0.6 RG 0.3 w [2 2] 0 d ${n2(PAGE_MARGIN * PT)} ${n2(PAGE_MARGIN * PT)} ${n2(tw * PT)} ${n2(th * PT)} re S [] 0 d`,
      `BT /F1 7 Tf ${n2(PAGE_MARGIN * PT)} ${n2(4 * PT)} Td (${ascii(`1:1  print at 100%  page ${row * cols + col + 1}/${cols * rows}  row ${row + 1} col ${col + 1}${cols * rows > 1 ? "  join pages along the dashed frame" : ""}`)}) Tj ET`
    ].join("\n");
    const c = add(stream("", content));
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${n2(pw * PT)} ${n2(ph * PT)}] /Contents ${c} 0 R /Resources << /Font << /F1 ${font} 0 R >> /XObject << /N1 ${form} 0 R >> >> >>`));
  }
  add(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`);
  const catalog = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

/** PDF가 몇 장으로 나뉘는지 (화면 안내용) */
export function pdfPages(net: Net): number {
  const fits = (pw: number, ph: number) => net.w <= pw - 2 * PAGE_MARGIN && net.h <= ph - 2 * PAGE_MARGIN;
  if (fits(A4[0], A4[1]) || fits(A4[1], A4[0])) return 1;
  return Math.ceil(net.w / (A4[0] - 2 * PAGE_MARGIN)) * Math.ceil(net.h / (A4[1] - 2 * PAGE_MARGIN));
}
