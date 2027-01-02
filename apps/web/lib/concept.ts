import { wrapBand } from "./wear-band";
import landmarks from "./human-landmarks.json";
import type { PlacedAsset } from "./assets/types";
import { z } from "zod";
import type { AgentId } from "./project-types";
import { MAX_CONCEPT_HTML_CHARS, liveHtmlProblems } from "./live-concept";

// 아이디어 스케치: 아직 설계가 정해지지 않은 단계에서도 달그락이 "이렇게 생겼어요 / 여기에 달아요"를
// 3D 도형이나 그림 한 장으로 작업대에 바로 보여 주는 것. 설계가 아니라 이야기용 그림이라 '설계 받기' 전에도 된다.
// - 3D: 기본 도형(상자·공·원기둥·원뿔)을 mm로 놓고, 기본 제공 에셋(사람 몸·몸속 구조·로봇 부품, lib/assets)을 이름으로 불러 함께 놓는다.
// - 그림: PNG·JPEG·WEBP 한 장(dataUrl) 또는 SVG 글. SVG는 <img>로만 그리므로 스크립트가 돌지 않는다. 그래도 위험한 태그는 받지 않는다.
// 화면은 app/concept-view.tsx, 도구는 lib/tools/concept-tools.ts. 이 파일은 브라우저도 읽는다(node 모듈을 쓰지 않는다).

export const CONCEPT_ITEM_ID = "document:concept";
/** 프로젝트에 남기는 스케치 수. 오래된 것부터 지운다 */
export const MAX_CONCEPTS = 6;
/** 그림 한 장의 dataUrl 글자 수 한도(약 0.75MB짜리 파일). 프로젝트 기록에 함께 저장되므로 크게 잡지 않는다 */
export const MAX_CONCEPT_IMAGE_CHARS = 1_000_000;
export const MAX_CONCEPT_SVG_CHARS = 200_000;

export const ANCHORS = {
  head: "머리", neck_back: "목 뒤", upper_back: "위 등(위 흉추)", mid_back: "가운데 등", lower_back: "아래 등(아래 흉추)", pelvis_back: "골반 뒤(엉치)",
  chest: "가슴", belly: "배", waist_front: "허리 앞",
  left_shoulder: "왼 어깨", right_shoulder: "오른 어깨", left_upper_arm: "왼 위팔", right_upper_arm: "오른 위팔", left_forearm: "왼 아래팔", right_forearm: "오른 아래팔", left_wrist: "왼 손목", right_wrist: "오른 손목",
  left_thigh: "왼 허벅지", right_thigh: "오른 허벅지", left_knee: "왼 무릎", right_knee: "오른 무릎", left_shin: "왼 정강이", right_shin: "오른 정강이", left_ankle: "왼 발목", right_ankle: "오른 발목", left_foot_top: "왼 발등", right_foot_top: "오른 발등"
} as const;
export type AnchorKey = keyof typeof ANCHORS;
const anchorKeys = Object.keys(ANCHORS) as [AnchorKey, ...AnchorKey[]];

export type ConceptPart = {
  name: string;
  primitive: "box" | "sphere" | "cylinder" | "cone";
  /** 가로(x) · 앞뒤(y) · 높이(z), mm */
  size: [number, number, number];
  /** 바닥 중심 위치(mm, z가 위, +y가 앞). anchor가 있으면 서버가 채운다 */
  position: [number, number, number];
  /** 예전 스케치에만 있다(서버가 정해 둔 부착 자리). 새 스케치는 자리를 설계하는 쪽이 position으로 정한다 */
  anchor?: AnchorKey;
  /** 도형의 가운데를 축으로 x·y·z 차례로 돌리는 각도(도) */
  rotation?: [number, number, number];
  color?: string;
  note?: string;
};
/**
 * 상상하기의 큰 3D 자리에 먼저 보일 것: 물건의 생김새를 그린 가장 최근의 3D 스케치.
 * 설계에서 나온 3D(겉 상자와 안의 부품)는 치수를 보는 그림이라, 로봇처럼 생김새가 있는 물건은 빈 유리 상자로만 보인다.
 * 스케치의 도형 수가 설계 3D의 몸체 수보다 많으면 스케치가 물건을 더 잘 보여 준다고 보고 그것을 먼저 보인다. 설계 3D가 없으면 스케치를 보인다.
 */
export function productConcept(concepts: ConceptSketch[] | undefined, mockupBodies: number | null): ConceptSketch | null {
  const sketch = [...(concepts ?? [])].reverse().find((c) => c.kind === "3d" && (c.parts?.length ?? 0) > 0) ?? null;
  if (!sketch) return null;
  return mockupBodies == null || (sketch.parts?.length ?? 0) > mockupBodies ? sketch : null;
}

/** 이 스케치가 보여 주는 것. product = 완성품의 전체 모습과 디자인, placement = 자리·크기·착용 위치, diagram = 연결도·원리·순서 */
export const CONCEPT_SHOWS = ["product", "placement", "diagram"] as const;
export type ConceptShows = (typeof CONCEPT_SHOWS)[number];
/** 완성품의 전체 모습을 보여 주는 스케치인가. 기본 도형(3d)은 자리와 크기만 보이므로 모습으로 세지 않는다. 적지 않은 작동 목업은 모습으로 본다 */
export const isWholeLook = (c: Pick<ConceptSketch, "kind" | "shows">) => (c.kind === "live" && (c.shows ?? "product") === "product") || (c.kind === "image" && c.shows === "product");
/** 상상하기의 큰 자리에 맨 먼저 보일 완성품의 모습(가장 최근 것). 나중에 온 도형·연결도가 이것을 밀어내지 않는다 */
export const wholeLook = (concepts: ConceptSketch[] | undefined): ConceptSketch | null => [...(concepts ?? [])].reverse().find(isWholeLook) ?? null;
/** 스케치를 더한다. 같은 이름은 바꾸고, 수가 넘치면 오래된 것부터 지우되 지금의 완성품 모습은 남긴다 */
export function withConcept(concepts: ConceptSketch[] | undefined, next: ConceptSketch): ConceptSketch[] {
  const all = [...(concepts ?? []).filter((c) => c.title !== next.title), next], look = wholeLook(all);
  while (all.length > MAX_CONCEPTS) all.splice(all.findIndex((c) => c !== look), 1);
  return all;
}
/** 화면에서 스케치를 부르는 짧은 이름 */
export const conceptTag = (c: Pick<ConceptSketch, "kind" | "shows">) => isWholeLook(c) ? "완성 모습" : c.kind === "live" ? "작동 목업" : c.shows === "diagram" ? "설명 그림" : "스케치 · 어림 그림";
/** 완성품의 모습이 아직 없을 때 도구가 대장에게 돌려주는 말. 저장을 막지 않는다 */
export const LOOK_MISSING = "아직 완성품의 전체 모습이 없어요. 지금 사용자에게는 기본 도형이나 설명 그림만 보여요. 이번 턴에 show_concept의 html(shows: product)로 완성품의 전체 모습과 디자인을 띄워 주세요.";

export type ConceptSketch = {
  /** 비어 있으면 예전 스케치 */
  shows?: ConceptShows;
  id: string;
  title: string;
  note: string;
  /** live = 작동 목업: 달그락이 짠 HTML·JS를 격리된 틀에서 돌린다 (lib/live-concept.ts) */
  kind: "3d" | "image" | "live";
  html?: string;
  /** 이 목업에 담긴, 사용자가 정한 설계 의도(여는 방식, 재료, 만드는 방법 등). 뒤의 설계 단계가 바꾸지 않고 지킨다 */
  keeps?: string[];
  parts?: ConceptPart[];
  /** 예전 스케치: 사람 모형을 세울 때의 키(mm) */
  mannequinMm?: number;
  /** 이름으로 불러 놓은 기본 제공 에셋(사람 몸, 몸속 구조, 로봇 부품 등). lib/assets */
  assets?: PlacedAsset[];
  image?: { name: string; dataUrl: string };
  by: AgentId;
  createdAt: string;
};

const mm = z.number().finite();
const PartInput = z.object({
  name: z.string().trim().min(1).max(40),
  primitive: z.enum(["box", "sphere", "cylinder", "cone"]),
  size: z.tuple([mm.positive().max(5000), mm.positive().max(5000), mm.positive().max(5000)]),
  position: z.tuple([mm.min(-5000).max(5000), mm.min(-5000).max(5000), mm.min(-5000).max(5000)]).optional(),
  anchor: z.enum(anchorKeys).optional(),
  rotation: z.tuple([mm.min(-360).max(360), mm.min(-360).max(360), mm.min(-360).max(360)]).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  note: z.string().trim().max(120).optional()
}).strict();

const vec = z.tuple([mm.min(-10000).max(10000), mm.min(-10000).max(10000), mm.min(-10000).max(10000)]);
const deg = z.tuple([mm.min(-360).max(360), mm.min(-360).max(360), mm.min(-360).max(360)]);
const AssetUseInput = z.object({
  asset: z.string().trim().min(1).max(80),
  name: z.string().trim().max(40).optional(),
  position: vec.optional(), rotation: deg.optional(),
  heightMm: mm.min(300).max(2500).optional(),
  layers: z.array(z.string().trim().min(1).max(20)).max(6).optional(),
  opacity: z.number().min(0.05).max(1).optional(),
  pose: z.string().trim().max(20).optional(),
  joints: z.record(z.string().max(30), deg).optional(),
  highlight: z.array(z.string().trim().min(1).max(80)).max(40).optional(),
  params: z.record(z.string().max(30), z.number().finite()).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()
}).strict();
export type AssetUseInputT = z.infer<typeof AssetUseInput>;

export const ConceptInput = z.object({
  title: z.string().trim().min(1).max(60),
  shows: z.enum(CONCEPT_SHOWS).optional(),
  note: z.string().trim().max(400).default(""),
  parts: z.array(PartInput).min(1).max(80).optional(),
  assets: z.array(AssetUseInput).min(1).max(12).optional(),
  mannequin: z.object({ heightMm: mm.min(500).max(2300).default(1700) }).strict().optional(),
  image: z.object({ name: z.string().trim().max(120).default("스케치"), dataUrl: z.string().max(MAX_CONCEPT_IMAGE_CHARS) }).strict().optional(),
  svg: z.string().max(MAX_CONCEPT_SVG_CHARS).optional(),
  html: z.string().max(MAX_CONCEPT_HTML_CHARS).optional(),
  keeps: z.array(z.string().trim().min(1).max(240)).max(16).optional()
}).strict();
export type ConceptInputT = z.infer<typeof ConceptInput>;

/** 사람 몸 에셋(public/assets/human/body.glb)의 주소와 그 모델의 키(m). scripts/build-human-asset.py가 만든다 */
export const BODY_MODEL = { url: "/assets/human/body.glb", heightM: landmarks.modelHeightM };
const POINTS = landmarks.anchors as Record<AnchorKey, number[]>;

/** 사람 몸 겉면의 자리 [x, y, z](mm). 몸 에셋에서 잰 점이다(키에 대한 비율 × 키). +x가 모형의 왼쪽, +y가 앞, z가 위 */
export function anchorPoint(anchor: AnchorKey, heightMm: number): [number, number, number] {
  const [fx, fy, fz] = POINTS[anchor] ?? [0, 0, 0.5];
  return [Math.round(fx * heightMm), Math.round(fy * heightMm), Math.round(fz * heightMm)];
}

/** 그 자리에 도형을 얹었을 때 도형의 바닥 중심. 도형은 몸 겉면에서 바깥쪽으로 붙는다(등은 뒤로, 가슴·무릎·정강이는 앞으로, 팔·발등은 위로, 허벅지·발목은 옆으로) */
export function placeOnAnchor(anchor: AnchorKey, size: [number, number, number], heightMm: number): [number, number, number] {
  const [x, y, z] = anchorPoint(anchor, heightMm);
  const [sx, sy, sz] = size;
  if (/back$/.test(anchor)) return [x, y - sy / 2, Math.max(0, z - sz / 2)];
  if (/shoulder|upper_arm|forearm|wrist|foot_top/.test(anchor)) return [x, y, z];
  if (/thigh|ankle/.test(anchor)) return [x + Math.sign(x) * sx / 2, y, Math.max(0, z - sz / 2)];
  return [x, y + sy / 2, Math.max(0, z - sz / 2)];
}

/** 받은 값을 저장할 모양으로. 못 받는 것은 이유(사람 말)를 errors에 담는다 */
export function buildConcept(input: ConceptInputT, by: AgentId, id: string, now: string, place?: (use: AssetUseInputT) => { placed?: PlacedAsset; errors: string[] }): { concept?: ConceptSketch; errors: string[] } {
  const errors: string[] = [];
  const base = { id, title: input.title, note: input.note, by, createdAt: now, ...(input.shows ? { shows: input.shows } : {}) };
  const given = [input.parts || input.assets ? 1 : 0, input.image ? 1 : 0, input.svg ? 1 : 0, input.html ? 1 : 0].reduce((a, b) => a + b, 0);
  if (given !== 1) return { errors: ["3D(parts·assets), image(그림 dataUrl), svg(SVG 글), html(작동 목업) 가운데 하나만 넣어 주세요."] };
  if (input.html) {
    const problems = liveHtmlProblems(input.html);
    if (problems.length) return { errors: problems };
    return { concept: { ...base, kind: "live", html: input.html, ...(input.keeps?.length ? { keeps: input.keeps } : {}) }, errors };
  }
  if (input.parts || input.assets) {
    const assets: PlacedAsset[] = [];
    for (const use of input.assets ?? []) {
      const r = place ? place(use) : { errors: ["이 경로에서는 에셋을 쓸 수 없어요."] };
      if (r.placed) assets.push(r.placed); else errors.push(...r.errors);
    }
    // 사람 모형과 부착 자리는 서버가 정해 주지 않는다: 사람 몸은 에셋(human/male·human/female)으로 세우고, 자리는 get_asset의 관절·치수를 읽어 설계하는 쪽이 position으로 정한다
    if (input.mannequin) errors.push("mannequin은 없어졌어요. assets에 { asset: \"human/male\" } 또는 \"human/female\"을 넣어 주세요(heightMm로 키를 정해요).");
    const parts: ConceptPart[] = [];
    for (const p of input.parts ?? []) {
      if (p.anchor) { errors.push(`'${p.name}': anchor는 없어졌어요. get_asset으로 그 몸의 관절 자리와 겉면까지의 거리를 읽고, 붙일 자리를 position으로 정해 주세요.`); continue; }
      if (!p.position) { errors.push(`'${p.name}': position이 있어야 해요.`); continue; }
      parts.push({ name: p.name, primitive: p.primitive, size: p.size, position: p.position, ...(p.rotation ? { rotation: p.rotation } : {}), ...(p.color ? { color: p.color } : {}), ...(p.note ? { note: p.note } : {}) });
    }
    if (errors.length) return { errors };
    return { concept: { ...base, kind: "3d", parts, ...(assets.length ? { assets } : {}) }, errors };
  }
  if (input.image) {
    if (!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(input.image.dataUrl)) return { errors: ["image.dataUrl은 data:image/png;base64,… 꼴의 PNG·JPEG·WEBP·GIF여야 해요."] };
    return { concept: { ...base, kind: "image", image: { name: input.image.name || "스케치", dataUrl: input.image.dataUrl } }, errors };
  }
  const svg = (input.svg ?? "").trim();
  if (!/^<svg[\s>]/i.test(svg) || !/<\/svg>\s*$/i.test(svg)) return { errors: ["svg는 <svg …>로 시작해 </svg>로 끝나는 글이어야 해요."] };
  if (/<script|<foreignObject|<iframe|<object|<embed|\son[a-z]+\s*=|javascript:|(href|src)\s*=\s*["']\s*(https?:|\/\/)/i.test(svg)) return { errors: ["SVG 안에 스크립트·이벤트 속성·바깥 주소(http)를 넣을 수 없어요. 도형과 글자만으로 그려 주세요."] };
  const withNs = /xmlns=/.test(svg) ? svg : svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return { concept: { ...base, kind: "image", image: { name: `${input.title}.svg`, dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(withNs)}` } }, errors };
}

/** 3D 화면(app/mockup-3d.tsx)이 그리는 도형 */
export type ConceptSolid = { primitive: ConceptPart["primitive"]; size: [number, number, number]; base: [number, number, number]; color: string; role: "shell" | "feature" | "internal"; label: string;
  rotation?: [number, number, number];
  /** 묶음(에셋)에 든 도형: 묶음의 원점과 돌림 */
  group?: { origin: [number, number, number]; rotation: [number, number, number] } };

const BODY = "#D9DEDB";
/** 키 H의 사람 모형(상자와 원기둥). 몸 에셋을 불러오지 못했을 때만 대신 그린다 */
export function mannequinSolids(heightMm: number): ConceptSolid[] {
  const H = heightMm;
  const s = (primitive: ConceptPart["primitive"], size: [number, number, number], base: [number, number, number]): ConceptSolid => ({ primitive, size: size.map((v) => v * H) as [number, number, number], base: base.map((v) => v * H) as [number, number, number], color: BODY, role: "shell", label: "사람 모형" });
  const out: ConceptSolid[] = [
    s("sphere", [0.13, 0.13, 0.13], [0, 0, 0.87]),
    s("cylinder", [0.06, 0.06, 0.04], [0, 0, 0.835]),
    s("box", [0.21, 0.115, 0.3], [0, 0, 0.535]),
    s("box", [0.2, 0.115, 0.085], [0, 0, 0.45])
  ];
  for (const side of [-1, 1]) {
    out.push(
      s("cylinder", [0.09, 0.09, 0.21], [side * 0.058, 0, 0.245]),
      s("cylinder", [0.07, 0.07, 0.2], [side * 0.058, 0, 0.045]),
      s("box", [0.065, 0.15, 0.04], [side * 0.058, 0.035, 0]),
      s("cylinder", [0.055, 0.055, 0.17], [side * 0.135, 0, 0.655]),
      s("cylinder", [0.048, 0.048, 0.17], [side * 0.135, 0, 0.485])
    );
  }
  return out;
}

const PALETTE = ["#2BB7A3", "#E86A5C", "#4C8DF6", "#E8B93B", "#9B6BD6", "#5DBB63", "#F28C38", "#D85C9E"];
/** 화면에 그릴 도형. 부위에 붙인 도형은 지금의 몸 에셋에 맞춰 다시 놓는다(예전 스케치도 새 몸에 맞는다). 사람 몸은 여기 없다: bodyHeight로 따로 그린다 */
export function conceptSolids(concept: ConceptSketch, /** 설계에서 그려 넣는 케이블 */ cables: ConceptPart[] = []): ConceptSolid[] {
  if (concept.kind !== "3d") return [];
  const H = concept.mannequinMm;
  const parts = [...wrapBand(concept), ...cables].map((p, i): ConceptSolid => ({ primitive: p.primitive, size: p.size, base: p.anchor && H ? placeOnAnchor(p.anchor, p.size, H) : p.position, color: p.color ?? PALETTE[i % PALETTE.length], role: "feature", label: p.name, ...(p.rotation ? { rotation: p.rotation } : {}) }));
  // 기본 도형으로 된 에셋(로봇 부품 등)은 묶음째 옮기고 돌린다
  const fromAssets = (concept.assets ?? []).flatMap((a) => (a.solids ?? []).map((s): ConceptSolid => ({ primitive: s.primitive, size: s.size, base: s.base, color: s.color, role: "feature", label: `${a.name} · ${s.label}`, ...(s.rotation ? { rotation: s.rotation } : {}), group: { origin: a.position, rotation: a.rotation } })));
  return [...fromAssets, ...parts];
}
/** 범례에 쓰는 색(도형과 같은 순서) */
export const conceptColor = (part: ConceptPart, index: number) => part.color ?? PALETTE[index % PALETTE.length];

/** 내려받기·파일 원문에 쓰는 글 */
export function conceptMarkdown(projectName: string, concepts: ConceptSketch[]): string {
  const lines = [`# ${projectName} · 스케치`, "", "아이디어를 이야기하려고 그린 그림이에요. 치수와 자리는 어림이고, 확정된 설계가 아니에요.", ""];
  for (const c of [...concepts].reverse()) {
    lines.push(`## ${c.title}`, "", c.note || "", "");
    if (c.kind === "3d") for (const a of c.assets ?? []) lines.push(`- [에셋] ${a.name} (${a.asset}) · 자리 ${a.position.join(", ")}mm · 크기 ${a.sizeMm.join("×")}mm${a.model?.layers ? ` · 층 ${a.model.layers.join(", ")}` : ""}`);
    if (c.kind === "3d") for (const p of c.parts ?? []) lines.push(`- ${p.name}${p.anchor ? ` · ${ANCHORS[p.anchor]}` : ""} · ${p.size.join("×")}mm${p.note ? ` · ${p.note}` : ""}`);
    else if (c.kind === "live") lines.push("- 작동 목업 (작업대에서 움직여 봐요)", ...(c.keeps ?? []).map((k) => `- 지킬 것: ${k}`));
    else lines.push(`- 그림: ${c.image?.name ?? ""}`);
    lines.push("");
  }
  return lines.join("\n");
}

/** 스케치가 대화의 어느 말 아래에 보이는가: 스케치를 띄운 뒤에 나온 대장의 첫 답(그 답이 "작업대에 띄웠어요"라고 말하는 답이다).
 *  작업대가 닫혀 있거나(휴대폰), 나중에 다시 들어와도 그 답 아래에서 그림을 바로 본다. 아직 답이 없는 스케치는 ""(대화 맨 아래)에 둔다. */
export function conceptAnchors<C extends { id: string; createdAt: string }>(messages: { id: string; role: string; channel?: string | null; auto?: boolean; by?: string; shared?: boolean; createdAt: string }[], concepts: C[]): Map<string, C[]> {
  const out = new Map<string, C[]>();
  const answers = messages.filter((m) => m.role === "assistant" && !m.auto && m.by !== "jo" && !m.shared && ["main", "chief"].includes(m.channel ?? "main"));
  for (const c of concepts) {
    const key = answers.find((m) => m.createdAt >= c.createdAt)?.id ?? "";
    out.set(key, [...(out.get(key) ?? []), c]);
  }
  return out;
}
