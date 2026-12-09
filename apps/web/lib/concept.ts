import { z } from "zod";
import type { AgentId } from "./project-types";

// 아이디어 스케치: 아직 설계가 정해지지 않은 단계에서도 달그락이 "이렇게 생겼어요 / 여기에 달아요"를
// 3D 도형이나 그림 한 장으로 작업대에 바로 보여 주는 것. 설계가 아니라 이야기용 그림이라 '빌드 시작' 전에도 된다.
// - 3D: 기본 도형(상자·공·원기둥·원뿔)을 mm로 놓는다. 몸에 차는 물건은 사람 모형(mannequin)을 세우고 부위 이름(anchor)으로 놓는다.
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
  anchor?: AnchorKey;
  color?: string;
  note?: string;
};
export type ConceptSketch = {
  id: string;
  title: string;
  note: string;
  kind: "3d" | "image";
  parts?: ConceptPart[];
  /** 사람 모형을 세울 때의 키(mm) */
  mannequinMm?: number;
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
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  note: z.string().trim().max(120).optional()
}).strict();

export const ConceptInput = z.object({
  title: z.string().trim().min(1).max(60),
  note: z.string().trim().max(400).default(""),
  parts: z.array(PartInput).min(1).max(60).optional(),
  mannequin: z.object({ heightMm: mm.min(500).max(2300).default(1700) }).strict().optional(),
  image: z.object({ name: z.string().trim().max(120).default("스케치"), dataUrl: z.string().max(MAX_CONCEPT_IMAGE_CHARS) }).strict().optional(),
  svg: z.string().max(MAX_CONCEPT_SVG_CHARS).optional()
}).strict();
export type ConceptInputT = z.infer<typeof ConceptInput>;

/** 사람 모형 위의 자리. 키 H에 대한 비율로 잡은 겉면의 점 [x, y, z](mm). 왼쪽은 -x, 앞은 +y */
export function anchorPoint(anchor: AnchorKey, heightMm: number): [number, number, number] {
  const H = heightMm;
  const side = anchor.startsWith("left_") ? -1 : anchor.startsWith("right_") ? 1 : 0;
  const key = anchor.replace(/^(left|right)_/, "");
  const back = -0.058; const front = 0.058;
  const table: Record<string, [number, number, number]> = {
    head: [0, 0, 0.935], neck_back: [0, -0.03, 0.85], upper_back: [0, back, 0.77], mid_back: [0, back, 0.69], lower_back: [0, back, 0.61], pelvis_back: [0, back, 0.5],
    chest: [0, front, 0.74], belly: [0, front, 0.62], waist_front: [0, front, 0.56],
    shoulder: [0.125, 0, 0.815], upper_arm: [0.165, 0, 0.72], forearm: [0.165, 0, 0.58], wrist: [0.165, 0, 0.5],
    thigh: [0.103, 0, 0.36], knee: [0.058, 0.045, 0.27], shin: [0.058, 0.036, 0.16], ankle: [0.092, 0, 0.055], foot_top: [0.058, 0.07, 0.032]
  };
  const [fx, fy, fz] = table[key] ?? [0, 0, 0.5];
  return [Math.round(side * fx * H), Math.round(fy * H), Math.round(fz * H)];
}

/** 받은 값을 저장할 모양으로. 못 받는 것은 이유(사람 말)를 errors에 담는다 */
export function buildConcept(input: ConceptInputT, by: AgentId, id: string, now: string): { concept?: ConceptSketch; errors: string[] } {
  const errors: string[] = [];
  const base = { id, title: input.title, note: input.note, by, createdAt: now };
  const given = [input.parts ? 1 : 0, input.image ? 1 : 0, input.svg ? 1 : 0].reduce((a, b) => a + b, 0);
  if (given !== 1) return { errors: ["parts(3D 도형), image(그림 dataUrl), svg(SVG 글) 가운데 하나만 넣어 주세요."] };
  if (input.parts) {
    const H = input.mannequin?.heightMm;
    const parts: ConceptPart[] = [];
    for (const p of input.parts) {
      if (p.anchor && !H) { errors.push(`'${p.name}': anchor(${p.anchor})를 쓰려면 mannequin을 함께 넣어 주세요.`); continue; }
      if (!p.anchor && !p.position) { errors.push(`'${p.name}': position이나 anchor 가운데 하나가 있어야 해요.`); continue; }
      let position = p.position as [number, number, number] | undefined;
      if (p.anchor && H) {
        // 겉면의 점이 도형의 가운데가 되게 놓는다(바닥 높이 = 점의 높이 - 도형 높이의 반)
        const [x, y, z] = anchorPoint(p.anchor, H);
        const out = y < 0 ? -p.size[1] / 2 : y > 0 ? p.size[1] / 2 : 0;
        const sideOut = /shoulder|upper_arm|forearm|wrist|thigh|ankle/.test(p.anchor) ? Math.sign(x) * p.size[0] / 2 : 0;
        position = [x + sideOut, y + out, Math.max(0, z - p.size[2] / 2)];
      }
      parts.push({ name: p.name, primitive: p.primitive, size: p.size, position: position!, ...(p.anchor ? { anchor: p.anchor } : {}), ...(p.color ? { color: p.color } : {}), ...(p.note ? { note: p.note } : {}) });
    }
    if (errors.length) return { errors };
    return { concept: { ...base, kind: "3d", parts, ...(H ? { mannequinMm: H } : {}) }, errors };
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
export type ConceptSolid = { primitive: ConceptPart["primitive"]; size: [number, number, number]; base: [number, number, number]; color: string; role: "shell" | "feature" | "internal"; label: string };

const BODY = "#D9DEDB";
/** 키 H의 사람 모형(로우폴리). 선 자세, 앞이 +y */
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
export function conceptSolids(concept: ConceptSketch): ConceptSolid[] {
  if (concept.kind !== "3d") return [];
  const parts = (concept.parts ?? []).map((p, i): ConceptSolid => ({ primitive: p.primitive, size: p.size, base: p.position, color: p.color ?? PALETTE[i % PALETTE.length], role: "feature", label: p.name }));
  return [...(concept.mannequinMm ? mannequinSolids(concept.mannequinMm) : []), ...parts];
}
/** 범례에 쓰는 색(도형과 같은 순서) */
export const conceptColor = (part: ConceptPart, index: number) => part.color ?? PALETTE[index % PALETTE.length];

/** 내려받기·파일 원문에 쓰는 글 */
export function conceptMarkdown(projectName: string, concepts: ConceptSketch[]): string {
  const lines = [`# ${projectName} · 스케치`, "", "아이디어를 이야기하려고 그린 그림이에요. 치수와 자리는 어림이고, 확정된 설계가 아니에요.", ""];
  for (const c of [...concepts].reverse()) {
    lines.push(`## ${c.title}`, "", c.note || "", "");
    if (c.kind === "3d") for (const p of c.parts ?? []) lines.push(`- ${p.name}${p.anchor ? ` · ${ANCHORS[p.anchor]}` : ""} · ${p.size.join("×")}mm${p.note ? ` · ${p.note}` : ""}`);
    else lines.push(`- 그림: ${c.image?.name ?? ""}`);
    lines.push("");
  }
  return lines.join("\n");
}
