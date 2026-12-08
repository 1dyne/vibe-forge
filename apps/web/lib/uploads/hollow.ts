import type { IndexedMesh } from "@dalgeurak/print-check";
import { requiredInner } from "../housing-fit";
import { printToleranceOf, proposeSplit, type SplitAxis } from "../housing-make";
import type { LocalProject } from "../project-types";
import { mm, mm2, type HollowJoint, type HollowedView, type ShapeUpload, type UploadHollow } from "./types";

// 올린 외형 파일(캐릭터 껍데기 등)의 속: 이미 비어 있는지, 안 부품에 얼마나 모자란지, 어떻게 비울지.
//
// 속을 비우는 길은 둘이다.
//   (1) 달그락 서버가 직접 비운다: 사람이 화면에서 '속 비우기'를 누르면 lib/uploads/hollow-make.ts가 격자에서 계산해
//       속 빈 파일을 만들고, 닫힘·부피·벽 두께를 검증한 것만 낸다. 이 파일은 그 결과의 요약(upload.hollowed)을 글로 옮긴다.
//   (2) 슬라이서에서 비운다: 서버가 못 하는 경우(닫히지 않은 메시, 덩어리가 여럿, 격자 상한을 넘는 큰 파일)와
//       사람이 슬라이서를 쓰고 싶은 경우를 위해, 이 파일의 치수에 맞춘 안내를 그대로 둔다.
// 그 밖에 파일을 재서 속이 비었는지 판정하고, 모자란 공간을 말하고, 가르는 자리 제안과 부품 받침대 STL을 낸다.
// 화면도 읽으므로 node 모듈을 쓰지 않는다.

/** 벽 두께 어림 ÷ 가장 짧은 바깥 치수가 이 값보다 작으면 껍데기 모양으로 본다 */
const THIN_RATIO = 0.15;
/** 이 값 이상이면 속이 찬 덩어리로 본다 (꽉 찬 상자·공은 약 0.33). 사이는 판정하기 어렵다고 말한다 */
const SOLID_RATIO = 0.25;
/** 하우징 벽 권장 값 mm (print-check FDM_ENCLOSURE_WALL_MM). 부위에 벽 두께가 없을 때 안내의 기준으로만 쓴다 */
const GUIDE_WALL_MM = 2;

type V3 = [number, number, number];

/**
 * 메시에서 속이 비었는지 잰다. 닫힌 면이 아니면 판정하지 않는다(값이 없으면 통과가 아니다).
 * - 안쪽을 향한 닫힌 면(부피가 음수인 덩어리)이 바깥 덩어리 안에 있으면: 속이 막힌 채 비어 있다. 빈 속의 상자를 그대로 잰다.
 * - 덩어리가 하나면: 벽 두께 어림 = 2 × 부피 ÷ 겉넓이 (얇은 껍데기는 안팎 두 면이 겉넓이에 들어가므로 이 값이 벽 두께에 가깝다).
 */
export function analyzeHollow(mesh: IndexedMesh, watertight: boolean): UploadHollow {
  const nV = mesh.positions.length / 3, nT = Math.floor(mesh.indices.length / 3);
  if (!watertight || !nT) return { kind: "unknown", why: "닫힌 면이 아니라서 속이 비었는지 판정하지 못했어요. 슬라이서나 CAD에서 메시를 고친 뒤 다시 올려 주세요.", outerMm3: null, cavityMm3: null, wallEstimateMm: null, innerBoxMm: null, cavities: 0 };
  const parent = new Int32Array(nV).map((_, i) => i);
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (let t = 0; t < nT; t++) { const a = find(mesh.indices[t * 3]), b = find(mesh.indices[t * 3 + 1]), c = find(mesh.indices[t * 3 + 2]); if (a !== b) parent[a] = b; const b2 = find(b); if (c !== b2) parent[find(c)] = b2; }
  type Shell = { volume: number; area: number; min: V3; max: V3 };
  const shells = new Map<number, Shell>();
  const P = (i: number): V3 => [mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2]];
  for (let t = 0; t < nT; t++) {
    const ia = mesh.indices[t * 3], a = P(ia), b = P(mesh.indices[t * 3 + 1]), c = P(mesh.indices[t * 3 + 2]);
    const root = find(ia);
    let s = shells.get(root);
    if (!s) { s = { volume: 0, area: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }; shells.set(root, s); }
    const cx = b[1] * c[2] - b[2] * c[1], cy = b[2] * c[0] - b[0] * c[2], cz = b[0] * c[1] - b[1] * c[0];
    s.volume += (a[0] * cx + a[1] * cy + a[2] * cz) / 6;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
    s.area += Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
    for (const p of [a, b, c]) for (let k = 0; k < 3; k++) { if (p[k] < s.min[k]) s.min[k] = p[k]; if (p[k] > s.max[k]) s.max[k] = p[k]; }
  }
  const all = [...shells.values()];
  const outer = all.filter((s) => s.volume > 0).sort((p, q) => q.volume - p.volume);
  if (!outer.length) return { kind: "unknown", why: "면의 방향이 뒤집혀 있어 속이 비었는지 판정하지 못했어요. 슬라이서나 CAD에서 메시를 고친 뒤 다시 올려 주세요.", outerMm3: null, cavityMm3: null, wallEstimateMm: null, innerBoxMm: null, cavities: 0 };
  const main = outer[0];
  const inside = (s: Shell) => [0, 1, 2].every((k) => s.min[k] >= main.min[k] - 1e-6 && s.max[k] <= main.max[k] + 1e-6);
  const cavities = all.filter((s) => s.volume < 0 && inside(s)).sort((p, q) => p.volume - q.volume);
  const outerMm3 = outer.reduce((sum, s) => sum + s.volume, 0);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  if (cavities.length) {
    const big = cavities[0];
    // 벽 두께 어림: 바깥 상자와 빈 속 상자 사이의 가장 좁은 틈 (상자끼리 견준 값이라 굽은 곳의 실제 벽은 다를 수 있다)
    const gaps = [0, 1, 2].flatMap((k) => [big.min[k] - main.min[k], main.max[k] - big.max[k]]);
    return {
      kind: "hollow_closed", why: `안쪽을 향한 닫힌 면이 ${cavities.length}개 있어요. 속이 막힌 채 비어 있는 모양이에요.`,
      outerMm3: r2(outerMm3), cavityMm3: r2(-cavities.reduce((sum, s) => sum + s.volume, 0)), wallEstimateMm: r2(Math.max(0, Math.min(...gaps))),
      innerBoxMm: [0, 1, 2].map((k) => r2(big.max[k] - big.min[k])) as V3, cavities: cavities.length
    };
  }
  const size = [0, 1, 2].map((k) => main.max[k] - main.min[k]);
  const wall = (2 * main.volume) / main.area, ratio = wall / Math.min(...size);
  if (ratio < THIN_RATIO) return {
    kind: "thin_shell", why: `부피에 비해 겉넓이가 넓어요. 벽이 얇은 껍데기나 그릇 모양으로 보여요(벽 두께 어림 ${mm(wall)}mm).`,
    outerMm3: r2(outerMm3), cavityMm3: null, wallEstimateMm: r2(wall),
    innerBoxMm: size.map((v) => r2(Math.max(0, v - 2 * wall))) as V3, cavities: 0
  };
  if (ratio >= SOLID_RATIO) return { kind: "solid", why: "속이 찬 덩어리로 보여요. 안에 부품을 넣으려면 속을 비워야 해요.", outerMm3: r2(outerMm3), cavityMm3: null, wallEstimateMm: null, innerBoxMm: null, cavities: 0 };
  return { kind: "unknown", why: `벽이 두꺼운 껍데기인지 속이 찬 덩어리인지 판정하기 어려워요(벽 두께 어림 ${mm(wall)}mm). 슬라이서의 단면 보기로 속을 확인해 주세요.`, outerMm3: r2(outerMm3), cavityMm3: null, wallEstimateMm: null, innerBoxMm: null, cavities: 0 };
}

export const HOLLOW_LABEL: Record<UploadHollow["kind"], string> = { hollow_closed: "속이 비어 있어요 (막힌 채)", thin_shell: "얇은 껍데기 모양이에요", solid: "속이 찬 덩어리예요", unknown: "속을 판정하지 못했어요" };

const AXIS_KO: Record<SplitAxis, string> = { x: "가로", y: "세로", z: "높이" };
const AXES: SplitAxis[] = ["x", "y", "z"];
const PERMS: Array<[number, number, number]> = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

export type HollowGuide = {
  /** 분석한 값. 아직 분석하지 않은 파일이면 null */
  hollow: UploadHollow | null;
  /** 안쪽 공간을 어떤 값으로 봤는지 */
  inner: { boxMm: V3; basis: string } | null;
  /** 안 부품에 모자란 곳. need가 없으면(부품 배치 없음) null */
  shortage: { verdict: "short" | "box_ok"; needMm: V3; text: string; perAxis: Array<{ axis: SplitAxis; shortMm: number }> } | null;
  /** 슬라이서에서 속을 비우는 방법 (이 파일의 치수 기준) */
  slicer: string[];
  /** 가르는 자리 제안 (파일 좌표) */
  split: { axis: SplitAxis; atMm: number; openingMm: [number, number]; text: string } | null;
  /** 달그락이 만들어 주는 것 */
  kit: { tray: boolean; text: string };
  /** 서버가 속을 비워 만든 파일의 요약 줄. 아직 만들지 않았으면 null */
  made: string[] | null;
  /** 값이 없어 답하지 못한 것 */
  unknown: string[];
};

/**
 * 올린 파일 하나의 속 안내: (가) 속이 비었는지 (나) 어디가 얼마나 모자란지 (다) 슬라이서 안내 (라) 달그락이 만들 수 있는 것.
 * 모든 치수는 상자끼리 견준 값이다. 굽은 모양의 실제 속은 상자보다 좁다.
 */
export function hollowGuide(project: Pick<LocalProject, "productForm" | "housing" | "workflow">, upload: ShapeUpload): HollowGuide {
  const m = upload.measure, h = upload.hollow ?? null;
  const unknown: string[] = [];
  const made = upload.hollowed ? hollowedLines(upload.hollowed) : null;
  const empty: HollowGuide = { hollow: h, inner: null, shortage: null, slicer: [], split: null, kit: { tray: false, text: "" }, made, unknown };
  if (!m) { unknown.push("이 형식은 치수를 재지 못해서 속을 분석하지 못했어요. STL로 내보내 함께 올려 주세요."); return empty; }
  if (!h) { unknown.push("이 파일은 속 분석 전에 올린 파일이에요. '속 분석하기'를 누르면 다시 재요."); return empty; }
  const region = project.housing?.regions.find((r) => r.id === upload.regionId);
  const wallSet = region?.material.thicknessMm ?? null;
  const wall = wallSet ?? GUIDE_WALL_MM;
  const wallFrom = wallSet != null ? `이은 부위의 벽 두께 ${mm(wallSet)}mm` : `달그락의 하우징 벽 권장 값 ${GUIDE_WALL_MM}mm(이 파일을 부위에 잇고 벽 두께를 정하면 그 값으로 바뀌어요)`;
  // 안쪽 공간: 잰 값이 있으면 그것, 없으면 바깥 상자에서 양쪽 벽을 뺀 어림
  let inner: HollowGuide["inner"];
  if (h.innerBoxMm && h.kind === "hollow_closed") inner = { boxMm: h.innerBoxMm, basis: "파일 안의 빈 속을 잰 상자예요." };
  else if (h.innerBoxMm) inner = { boxMm: h.innerBoxMm, basis: `바깥 상자에서 벽 두께 어림 ${mm(h.wallEstimateMm ?? 0)}mm를 양쪽으로 뺀 값이에요.` };
  else inner = { boxMm: m.sizeMm.map((v) => Math.max(0, Math.round((v - 2 * wall) * 10) / 10)) as V3, basis: `속을 비웠다고 보고, 바깥 상자에서 ${wallFrom}를 양쪽으로 뺀 값이에요.` };

  const need = requiredInner(project.productForm);
  let shortage: HollowGuide["shortage"] = null;
  if (!need) unknown.push("안에 들어갈 부품 배치가 아직 없어서 모자란 곳을 계산하지 못했어요.");
  else {
    // 부품 묶음을 여섯 방향으로 돌려 보고 가장 덜 모자란 방향을 고른다
    const tries = PERMS.map((perm) => { const gaps = perm.map((src, k) => inner!.boxMm[k] - need.innerMm[src]); return { perm, gaps, lack: gaps.reduce((sum, g) => sum + Math.max(0, -g), 0) }; }).sort((p, q) => p.lack - q.lack);
    const best = tries[0];
    const perAxis = best.gaps.map((g, k) => ({ axis: AXES[k], shortMm: Math.round(Math.max(0, -g) * 10) / 10 })).filter((x) => x.shortMm > 0);
    const turned = best.perm.join("") !== "012" ? ` 부품 묶음을 돌려 넣은 경우예요(부품의 ${best.perm.map((src, k) => `${AXIS_KO[AXES[src]]}를 파일의 ${AXIS_KO[AXES[k]]} 방향으로`).join(", ")}).` : "";
    shortage = perAxis.length
      ? { verdict: "short", needMm: need.innerMm, perAxis, text: `안쪽 공간이 모자라요. ${perAxis.map((x) => `${AXIS_KO[x.axis]} 방향으로 ${mm(x.shortMm)}mm`).join(", ")} 모자라요. 부품에 필요한 안쪽은 ${need.innerMm.map(mm).join(" × ")}mm, 이 파일의 안쪽은 ${inner.boxMm.map(mm).join(" × ")}mm예요.${turned} 가장 덜 모자란 방향으로 견줬어요. 파일을 그만큼 키우거나(슬라이서의 크기 조절), 부품을 줄여야 해요.` }
      : { verdict: "box_ok", needMm: need.innerMm, perAxis: [], text: `상자끼리 견주면 모자라지 않아요. 부품에 필요한 안쪽은 ${need.innerMm.map(mm).join(" × ")}mm, 이 파일의 안쪽은 ${inner.boxMm.map(mm).join(" × ")}mm예요.${turned} 둥근 모양은 모서리 쪽에 자리가 없어서 실제 속은 이보다 좁아요. 들어간다고 확인한 것이 아니에요.` };
  }

  const printer = project.housing?.printer;
  const nozzle = printer?.nozzleMm ?? null, layer = printer?.layerHeightMm ?? null;
  const tol = region?.toleranceMm ?? printToleranceOf(project);
  const proposal = proposeSplit(m.sizeMm, m.bboxMin);
  const split = { axis: proposal.axis, atMm: proposal.atMm, openingMm: proposal.openingMm, text: `${AXIS_KO[proposal.axis]} 방향의 ${mm(proposal.atMm)}mm 자리(파일 좌표)에서 가르는 것을 제안해요. ${proposal.why} 얼굴처럼 이음매가 보이면 안 되는 면은 피해서 옮겨도 돼요.` };
  const slicer: string[] = [];
  if (h.kind === "hollow_closed") slicer.push(`이 파일은 이미 속이 비어 있어요(빈 속 ${h.innerBoxMm!.map(mm).join(" × ")}mm, 벽 어림 ${mm(h.wallEstimateMm ?? 0)}mm). 속을 다시 비울 필요는 없어요. 속이 막혀 있으니 부품을 넣으려면 갈라야 해요.`);
  else if (h.kind === "thin_shell") slicer.push(`이 파일은 이미 얇은 껍데기 모양이에요(벽 어림 ${mm(h.wallEstimateMm ?? 0)}mm). 속을 따로 비울 필요는 없어 보여요. 슬라이서의 단면 보기로 확인해 주세요.`);
  else {
    slicer.push(`슬라이서에서 비우는 방법이에요(달그락의 '속 비우기'를 쓰지 않을 때). 속 채움(infill)을 0%로 두면 벽만 남고 속이 비어요. 벽 두께는 ${wallFrom}로 잡았어요.`);
    slicer.push(nozzle != null ? `벽 줄 수(벽 루프): 노즐 ${mm(nozzle)}mm로 벽 ${mm(wall)}mm를 내려면 ${Math.ceil(wall / nozzle - 1e-9)}줄이에요.` : `벽 줄 수(벽 루프): 프린터의 노즐 지름을 알려 주시면 계산해요. 벽 두께 ÷ 노즐 지름을 올림한 값이에요(벽 ${mm(wall)}mm 기준).`);
    slicer.push(layer != null ? `윗면·바닥 층 수: 층 높이 ${mm(layer)}mm로 ${mm(wall)}mm를 내려면 ${Math.ceil(wall / layer - 1e-9)}층이에요.` : `윗면·바닥 층 수: 층 높이를 알려 주시면 계산해요. 벽 두께 ÷ 층 높이를 올림한 값이에요.`);
    slicer.push("속 채움이 0%면 넓은 윗면이 처질 수 있어요. 가른 면이 바닥으로 가게 놓으면 윗면이 둥근 지붕이 되어 덜 처져요.");
  }
  slicer.push(`가르기: 슬라이서의 자르기(Cut) 기능에서 ${AXIS_KO[proposal.axis]} 방향 ${mm(proposal.atMm)}mm 자리를 골라요. 가른 뒤 입구는 ${proposal.openingMm.map(mm).join(" × ")}mm예요.${need ? ` 부품 묶음의 가장 좁은 단면은 ${[...need.innerMm].sort((p, q) => p - q).slice(0, 2).map(mm).join(" × ")}mm예요.` : ""}`);
  slicer.push(tol != null ? `끼움 자리: 자르기 기능의 맞춤 핀(커넥터)을 켜고, 핀과 구멍 사이 여유를 ${mm(tol)}mm로 두세요(이 프로젝트의 끼움 여유 값).` : "끼움 자리: 자르기 기능의 맞춤 핀(커넥터)을 켤 수 있어요. 핀과 구멍 사이 여유는 프린터마다 달라서 달그락이 정해 드리지 못해요. 프린터 오차(printToleranceMm)나 부위의 끼움 공차를 알려 주세요.");
  slicer.push("메뉴 이름은 슬라이서마다 달라요. 달그락이 이 파일을 실제로 썰어 본 것은 아니에요. 미리보기의 단면에서 벽과 빈 속을 꼭 확인해 주세요.");
  if (nozzle == null) unknown.push("노즐 지름을 몰라 벽 줄 수를 계산하지 못했어요.");
  if (layer == null) unknown.push("층 높이를 몰라 윗면·바닥 층 수를 계산하지 못했어요.");
  if (tol == null) unknown.push("끼움 여유를 몰라 맞춤 핀의 여유를 정하지 못했어요.");
  const hasParts = !!project.productForm?.internals.length;
  const kit = { tray: hasParts && tol != null, text: !hasParts ? "안 부품 배치가 생기면 부품 받침대 STL을 만들 수 있어요." : tol == null ? "부품 받침대 STL은 끼움 여유(부위의 toleranceMm이나 프린터 오차)를 정해야 만들 수 있어요." : "부품 받침대 STL을 받을 수 있어요. 안 부품을 제자리에 앉히는 판이에요. 이은 부위의 결합이 나사이고 규격(M2·M2.5·M3·M4)이 적혀 있으면 나사 기둥도 넣어요. 껍데기 안 어디에 어떻게 붙일지는 달그락이 속 모양을 몰라서 정해 드리지 못해요." };
  return { hollow: h, inner, shortage, slicer, split, kit, made, unknown };
}

const HALF_KO: Record<SplitAxis, string> = { x: "왼쪽과 오른쪽", y: "뒤쪽과 앞쪽", z: "아래쪽과 위쪽" };

/** 서버가 속을 비워 만든 파일의 요약 줄 (화면·문서·AI가 같은 글을 쓴다). 값은 서버가 만든 파일을 다시 읽어 잰 것이다 */
const CLEARANCE_FROM: Record<NonNullable<HollowJoint["clearanceFrom"]>, string> = { region: "이은 부위의 끼움 공차", printer: "프린터 오차", person: "사람이 화면에 적은 값" };

/** 맞춤 턱과 핀의 요약 줄. a·b는 두 조각의 이름(턱과 핀은 a에 서고, 홈과 구멍은 b에 파인다) */
export function jointLines(j: HollowJoint, a: string, b: string): string[] {
  if (!j.applied) {
    const same = !j.lip.ok && !j.pins.ok && j.lip.why === j.pins.why;
    return [same && !j.lip.ok ? `맞춤 턱과 핀: 넣지 않았어요. ${j.lip.why} 가른 면은 평평해요.` : `맞춤 턱과 핀: 넣지 않았어요. 턱: ${j.lip.ok ? "" : j.lip.why} 핀: ${j.pins.ok ? "" : j.pins.why} 가른 면은 평평해요.`, ...j.fellBack.map((x) => `검증에서 떨어진 것: ${x}`)];
  }
  const out: string[] = [`끼움 여유: ${mm2(j.clearanceMm!)}mm (${CLEARANCE_FROM[j.clearanceFrom ?? "person"]}). 턱과 홈 사이, 핀과 구멍 사이에 이만큼 틈을 뒀어요.`];
  const l = j.lip, p = j.pins;
  if (l.ok) out.push([
    `맞춤 턱: ${a}의 가른 면에 높이 ${mm2(l.heightMm)}mm, 폭 ${mm2(l.widthMm)}mm인 턱이 서 있고, ${b}에는 그 턱이 들어가는 홈이 파여 있어요. 홈 바깥에는 벽이 ${mm2(l.flankMm)}mm 남아요.`,
    `가른 둘레 ${mm2(l.seamMm)}mm 가운데 ${mm2(l.coveredMm)}mm에 턱이 있어요(선 턱의 평균 폭 ${mm2(l.meanWidthMm)}mm).`,
    l.thinGaps ? `벽이 얇거나 기울어서 턱을 끊은 구간이 ${l.thinGaps}곳(합쳐서 약 ${mm2(l.thinGapMm)}mm) 있어요. 폭이 ${mm2(l.minWidthMm)}mm보다 좁아지는 곳은 끊어요.` : "벽이 얇아서 끊은 구간은 없어요.",
    l.pinGaps ? `핀 자리 둘레 ${l.pinGaps}곳(약 ${mm2(l.pinGapMm)}mm)에서는 턱을 비웠어요.` : "",
    l.lowered ? "가른 자리의 벽이 기울어 있어서 턱 높이를 벽 두께의 두 배에서 벽 두께만큼으로 낮췄어요." : "",
    l.weak ?? ""
  ].filter(Boolean).join(" "));
  else out.push(`맞춤 턱: 넣지 못했어요. ${l.why}`);
  if (p.ok) out.push([
    `맞춤 핀: 지름 ${mm2(p.diameterMm)}mm, 높이 ${mm2(p.heightMm)}mm인 핀 ${p.count}개가 ${a}에 서 있고, ${b}에는 지름 ${mm2(p.holeMm)}mm, 깊이 ${mm2(p.holeDepthMm)}mm인 구멍이 있어요.`,
    p.bosses ? `벽이 핀을 담기에 얇아서 안벽에 지름 ${mm2(p.bossMm)}mm인 덧살을 ${p.bosses}곳(조각마다) 붙였어요. 덧살은 안벽에서 빈 속으로 ${mm2(p.bossReachMm)}mm쯤 들어와요. 덧살을 뺀 빈 속에도 부품 상자가 들어가는지는 다시 봤어요(부품 배치가 있을 때).` : "벽이 두꺼운 곳에 세워서 덧살은 붙이지 않았어요.",
    `두 핀의 가운데를 단면의 가운데에서 ${mm2(p.offCenterMm)}mm 비켜 놓았어요.`,
    p.flipBlocked ? `${b}을 반 바퀴 돌려서는 끼워지지 않아요(서버가 맞대 봤어요).` : `${b}을 반 바퀴 돌려도 서버 계산으로는 겹치는 곳이 없었어요. 겉모양을 보고 방향을 맞춰 주세요.`,
    p.weak ?? ""
  ].filter(Boolean).join(" "));
  else out.push(`맞춤 핀: 넣지 못했어요. ${p.why}`);
  for (const c of j.checks) out.push(`서버가 확인한 것 · ${c}`);
  for (const f of j.fellBack) out.push(`검증에서 떨어져 뺀 것 · ${f}`);
  out.push(`턱과 핀이 있는 ${a}은 가른 면을 위로, 홈과 구멍이 있는 ${b}은 가른 면을 바닥으로 놓고 뽑으면 받침이 덜 들어요. 실제 프린터에서 이 끼움 여유로 맞는지는 뽑아 봐야 알아요.`);
  return out;
}

export function hollowedLines(h: HollowedView): string[] {
  const cm3 = (v: number) => `${(v / 1000).toFixed(1)}cm³`;
  const whole = h.pieces.find((p) => p.piece === "whole");
  const halves = h.pieces.filter((p) => p.piece !== "whole");
  return [
    `벽 ${mm(h.wallMm)}mm(${h.wallFrom === "region" ? "이은 부위의 값" : "사람이 화면에 적은 값"})로 속을 비웠어요. 겉면은 올린 파일 그대로이고, 안쪽 면은 격자 ${mm(h.grid.cellMm * h.grid.stride)}mm로 뽑았어요.`,
    `닫힌 덩어리: ${h.pieces.every((p) => p.closed) ? "모든 조각이 닫혀 있어요(모든 모서리가 두 면에 물려 있어요)" : "닫히지 않은 조각이 있어요"}.`,
    `부피: 겉 ${cm3(h.outerMm3)} - 빈 속 ${cm3(h.cavityMm3)} = 재료 ${cm3(h.outerMm3 - h.cavityMm3)}${whole && h.drain ? `(구멍을 뚫은 뒤 ${cm3(whole.volumeMm3)})` : ""}. 빈 속을 격자 점으로 따로 세면 ${cm3(h.cavityGridMm3)}예요.`,
    `벽 두께: 안쪽 면의 점 ${h.wallSamples.toLocaleString("ko-KR")}곳에서 겉면까지 다시 재니 가장 얇은 곳이 ${mm(h.minWallMm)}mm예요. 벽 두께의 두 배보다 얇은 곳(귀·팔 같은 곳)은 비우지 않고 속이 찬 채로 뒀어요.`,
    `빈 속: ${h.cavities > 1 ? `방 ${h.cavities}개, 가장 큰 방의 상자` : "상자"} ${h.cavityBoxMm.map(mm).join(" × ")}mm.${h.cavities > 1 ? " 방끼리는 이어져 있지 않아요." : ""}`,
    `안 부품: ${h.fit.text}`,
    h.split?.ok ? `가르기: ${AXIS_KO[h.split.axis]} 방향 ${mm(h.split.atMm)}mm 자리에서 ${HALF_KO[h.split.axis]} 두 조각으로 갈랐어요(${halves.map((p) => `${p.label} ${p.sizeMm.map(mm).join(" × ")}mm`).join(", ")}). ${h.joint?.applied ? "가른 면에 맞춤 턱이나 핀을 넣었어요." : "잘린 면은 평평하게 막혀 있어요."}` : h.split ? `가르기: 하지 못했어요. ${h.split.why}` : "가르기: 하지 않았어요(한 덩어리).",
    ...(h.split?.ok && h.joint && halves.length === 2 ? jointLines(h.joint, halves[0].label, halves[1].label) : []),
    ...(h.drain ? [`물 빼는 구멍: 지름 ${mm(h.drain.diameterMm)}mm ${h.drain.holes}개. ${h.drain.notes.join(" ")}`] : []),
    ...h.notes,
    ...((probs) => probs.length ? [`메시 검사에서 나온 것: ${probs.join(" / ")}`] : [])(h.pieces.flatMap((p) => p.findings.filter((f) => f.severity !== "info").map((f) => `${p.label}: ${f.message}`)).slice(0, 6)),
    "실제로 뽑아 확인한 것은 아니에요. 슬라이서의 단면 미리보기로 벽과 빈 속을 한 번 더 봐 주세요."
  ];
}

/** AI가 읽는 한 덩어리 글 */
export function hollowText(g: HollowGuide): string {
  if (!g.hollow) return `  속: ${g.unknown.join(" ")}`;
  return [
    `  속: ${HOLLOW_LABEL[g.hollow.kind]}. ${g.hollow.why}`,
    g.shortage ? `  모자란 곳: ${g.shortage.text}` : "",
    g.inner ? `  안쪽 공간의 근거: ${g.inner.basis}` : "",
    g.slicer.length ? `  슬라이서 안내:\n${g.slicer.map((s) => `   - ${s}`).join("\n")}` : "",
    g.split ? `  가르는 자리: ${g.split.text}` : "",
    g.kit.text ? `  달그락이 만드는 것: ${g.kit.text}` : "",
    g.made ? `  서버가 속을 비운 결과(사람이 화면에서 눌러 만들었어요):\n${g.made.map((s) => `   - ${s}`).join("\n")}` : "  서버의 속 비우기: 아직 하지 않았어요. 사람이 작업대의 '외형 파일'에서 '속 비우기'를 누르면 서버가 속 빈 파일을 만들어요(닫힌 덩어리 하나일 때만).",
    g.unknown.length ? `  확인하지 못함: ${g.unknown.join(" ")}` : ""
  ].filter(Boolean).join("\n");
}
