import { PART_CARDS, type PartCard } from "../parts/catalog";
import { ANATOMY, HUMAN_BODIES, POSES, type AnatomyLayer, type HumanBodyId } from "./humans";
import { SOLID_ASSETS, type ParamSpec } from "./parts";
import type { AssetBasis, AssetFeature, PlacedAsset, Vec3 } from "./types";

// 기본 제공 에셋 목록. 달그락(AI)이 이름으로 불러 스케치에 놓거나(show_concept의 assets), 치수와 자리를 읽어(get_asset) 설계와 코드에 쓴다.
// 에셋은 재료일 뿐이다: 무엇을 어디에 붙일지는 여기서 정하지 않는다.
// 이 파일은 서버에서만 쓴다(부품 카드 전체를 끌어온다). 화면은 저장된 PlacedAsset만 본다.

export type AssetCategory = "human" | "actuator" | "wheel" | "structure" | "power" | "robot" | "reference" | "part";
export const CATEGORY_LABEL: Record<AssetCategory, string> = { human: "사람 몸", actuator: "구동(모터·서보)", wheel: "바퀴", structure: "구조·뼈대", power: "전지", robot: "로봇 조합", reference: "크기 견줌", part: "전자 부품(부품 카드)" };
export type AssetInfo = {
  id: string; name: string; category: AssetCategory; summary: string; kind: "model" | "solids"; sizeMm: Vec3;
  basis: AssetBasis; basisNote: string; license: string;
  params?: ParamSpec; layers?: Record<string, string>; poses?: Record<string, string>;
};

const CC0 = "CC0 1.0 (MakeHuman)";
const BP3D = "CC BY-SA 2.1 JP — BodyParts3D, (c) The Database Center for Life Science. 이 모델을 쓴 그림이나 파일을 밖에 낼 때는 이 출처를 적고, 고친 모델은 같은 조건으로 공개해야 해요.";
const OWN = "달그락이 기본 도형으로 만든 것(제한 없음)";

function cardAsset(card: PartCard): AssetInfo | null {
  const d = card.dimensionsMm;
  if (!d) return null;
  const height = d[2];
  return { id: `part/${card.id}`, name: card.model, category: "part", summary: `부품 카드의 치수로 만든 상자${height == null ? " (높이는 카드에 없어 2mm로 얇게 그려요)" : ""}`, kind: "solids", sizeMm: [d[0], d[1], height ?? 2],
    basis: card.verifiedAt ? "source" : "representative", basisNote: card.verifiedAt ? `부품 카드가 출처에서 확인한 치수(${card.verifiedAt})${height == null ? ". 높이는 확인되지 않았어요" : ""}` : "부품 카드에 적힌 치수지만 출처 확인이 끝나지 않았어요. 실물을 재 주세요", license: OWN };
}

export function listAssets(): AssetInfo[] {
  const humans: AssetInfo[] = (Object.keys(HUMAN_BODIES) as HumanBodyId[]).map((id) => ({
    id, name: HUMAN_BODIES[id].name, category: "human", kind: "model", sizeMm: HUMAN_BODIES[id].sizeMm,
    summary: "겉면과 뼈대(관절 163개)가 있는 성인 몸. 키를 정해 세우고, 자세를 바꾸고, 관절 자리·마디 길이·둘레를 읽을 수 있어요",
    basis: "model", basisNote: "MakeHuman의 평균 체형(성인, 근육·체중 평균)에서 잰 값이에요. 사람을 잰 통계가 아니고, 실제 사용자의 치수와 다를 수 있어요", license: CC0,
    poses: Object.fromEntries(Object.entries(POSES).map(([k, v]) => [k, v.label]))
  }));
  const anatomy: AssetInfo = { id: ANATOMY.id, name: ANATOMY.name, category: "human", kind: "model", sizeMm: ANATOMY.sizeMm,
    summary: "실제 사람의 몸속 구조 934개 부품(뼈·근육·장기·혈관·신경·피부). 층을 골라 겹쳐 보고, 부품마다 이름·자리·크기를 읽을 수 있어요. 척추뼈 하나하나가 따로 있어요",
    basis: "model", basisNote: "BodyParts3D 3.0: 성인 남성 한 사람의 전신 모델(키 1656mm, 팔을 내리고 선 자세). 화면용으로 면 수만 줄였어요. 여성의 몸속 구조는 없어요. human/male·human/female과는 다른 사람의 몸이라 겹쳐 놓으면 딱 맞지 않아요", license: BP3D, layers: { ...ANATOMY.layers } };
  const solids: AssetInfo[] = SOLID_ASSETS.map((a) => ({ id: a.id, name: a.name, category: a.category, summary: a.summary, kind: "solids", sizeMm: a.make(defaults(a.params)).sizeMm, basis: a.basis, basisNote: a.basisNote, license: OWN, ...(a.params ? { params: a.params } : {}) }));
  const cards = PART_CARDS.map(cardAsset).filter((a): a is AssetInfo => !!a);
  return [...humans, anatomy, ...solids, ...cards];
}
const defaults = (spec?: ParamSpec) => Object.fromEntries(Object.entries(spec ?? {}).map(([k, v]) => [k, v.default]));
export const findAsset = (id: string) => listAssets().find((a) => a.id === id) ?? null;
export function searchAssets(query?: string, category?: string): AssetInfo[] {
  const q = (query ?? "").trim().toLowerCase();
  // 사람들이 사람 몸 에셋을 부르는 다른 이름들
  const body = /더미|마네킹|인체|사람\s*모형|몸\s*모형|dummy|mannequin|body/.test(q);
  return listAssets().filter((a) => (!category || a.category === category) && (!q || `${a.id} ${a.name} ${a.summary}`.toLowerCase().includes(q) || body && a.id.startsWith("human/")));
}

export type AssetUse = { asset: string; name?: string; position?: Vec3; rotation?: Vec3; heightMm?: number; layers?: string[]; opacity?: number; pose?: string; joints?: Record<string, Vec3>; highlight?: string[]; params?: Record<string, number>; color?: string };
/** 에셋의 도형과 뜻 있는 자리(로컬 좌표). params가 범위를 벗어나면 errors */
export function buildSolids(id: string, given: Record<string, number> = {}): { solids: NonNullable<PlacedAsset["solids"]>; features: AssetFeature[]; sizeMm: Vec3; errors: string[] } | null {
  const own = SOLID_ASSETS.find((a) => a.id === id);
  if (own) {
    const errors: string[] = [];
    const p = defaults(own.params);
    for (const [key, value] of Object.entries(given)) {
      const spec = own.params?.[key];
      if (!spec) errors.push(`params.${key}: 이 에셋에 없는 값이에요. 쓸 수 있는 것: ${Object.keys(own.params ?? {}).join(", ") || "없음"}`);
      else if (!(value >= spec.min && value <= spec.max)) errors.push(`params.${key}: ${spec.min}~${spec.max} 사이여야 해요(${spec.label})`);
      else p[key] = value;
    }
    return { ...own.make(p), errors };
  }
  const card = id.startsWith("part/") ? PART_CARDS.find((c) => `part/${c.id}` === id) : null;
  const info = card ? cardAsset(card) : null;
  if (!card || !info) return null;
  return { solids: [{ primitive: "box", size: info.sizeMm, base: [0, 0, 0], color: card.type === "board" ? "#2E7D5B" : card.type === "power" ? "#3D6FB4" : "#6B5B95", label: card.model }], features: [], sizeMm: info.sizeMm, errors: Object.keys(given).length ? ["이 에셋은 params를 받지 않아요."] : [] };
}

/** 스케치에 놓을 에셋 하나를 그릴 수 있는 모양으로 푼다 */
export function placeAsset(use: AssetUse): { placed?: PlacedAsset; errors: string[] } {
  const info = findAsset(use.asset);
  if (!info) return { errors: [`'${use.asset}': 그런 에셋이 없어요. list_assets로 이름을 확인해 주세요.`] };
  const base = { asset: info.id, name: use.name?.trim() || info.name, position: use.position ?? [0, 0, 0] as Vec3, rotation: use.rotation ?? [0, 0, 0] as Vec3 };
  const errors: string[] = [];
  const opacity = Math.min(1, Math.max(0.05, use.opacity ?? 1));
  if (info.id in HUMAN_BODIES) {
    const body = HUMAN_BODIES[info.id as HumanBodyId];
    const height = use.heightMm ?? body.heightMm;
    if (use.pose && !POSES[use.pose]) errors.push(`pose '${use.pose}': 없는 자세예요. 쓸 수 있는 것: ${Object.keys(POSES).join(", ")}`);
    if (use.layers?.length || use.highlight?.length) errors.push(`'${info.id}'에는 layers·highlight가 없어요(몸속 구조는 ${ANATOMY.id}).`);
    if (errors.length) return { errors };
    const k = height / body.heightMm;
    const pose = { ...(use.pose ? POSES[use.pose].joints : {}), ...(use.joints ?? {}) };
    return { errors, placed: { ...base, sizeMm: body.sizeMm.map((v) => Math.round(v * k)) as Vec3, model: { urls: [body.file], unitMm: 1000 * k, opacity, keepColors: false, color: use.color ?? "#D9DEDB", ...(Object.keys(pose).length ? { pose } : {}) } } };
  }
  if (info.id === ANATOMY.id) {
    const layers = use.layers?.length ? use.layers : ["skeleton"];
    for (const layer of layers) if (!(layer in ANATOMY.layers)) errors.push(`layers '${layer}': 없는 층이에요. 쓸 수 있는 것: ${Object.keys(ANATOMY.layers).join(", ")}`);
    if (use.pose || use.joints) errors.push(`'${ANATOMY.id}'는 자세를 바꿀 수 없어요(팔을 내리고 선 자세 하나).`);
    if (errors.length) return { errors };
    const k = (use.heightMm ?? ANATOMY.heightMm) / ANATOMY.heightMm;
    return { errors, placed: { ...base, sizeMm: ANATOMY.sizeMm.map((v) => Math.round(v * k)) as Vec3, model: { urls: (layers as AnatomyLayer[]).map(ANATOMY.file), unitMm: 1000 * k, opacity, keepColors: true, layers, ...(use.highlight?.length ? { highlight: use.highlight.slice(0, 40) } : {}) } } };
  }
  const made = buildSolids(info.id, use.params);
  if (!made) return { errors: [`'${use.asset}'를 만들지 못했어요.`] };
  if (use.heightMm || use.layers || use.pose || use.joints || use.highlight) made.errors.push(`'${info.id}'에는 heightMm·layers·pose·joints·highlight가 없어요. 크기는 params로 바꿔요.`);
  if (made.errors.length) return { errors: made.errors };
  return { errors, placed: { ...base, sizeMm: made.sizeMm, solids: use.color ? made.solids.map((s) => ({ ...s, color: use.color! })) : made.solids } };
}
