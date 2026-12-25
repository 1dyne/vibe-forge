import type { ConceptSketch } from "./concept";
import type { LocalProject } from "./project-types";
import { isWearable } from "./scope";

// 몸에 차는 물건의 3D: 기기는 사람 몸 에셋의 차는 자리에 얹혀 있어야 한다.
// 몸 옆 바닥에 따로 놓인 상자는 "어디에 차는지"를 보여 주지 못한다. 순수 계산만 둔다(저장하는 쪽은 lib/tools/concept-tools.ts).

type Vec3 = [number, number, number];
/** 몸 겉에서 이만큼까지는 '몸에 얹혔다'고 본다(밴드·클립의 두께, 평균 체형과의 차이) */
const REACH_MM = 60;

const human = (c: Pick<ConceptSketch, "assets">) => (c.assets ?? []).filter((a) => a.asset.startsWith("human/") || a.asset.startsWith("upload/"));

/** 사람 몸이 차지하는 상자(바닥 가운데가 position, 위가 +z). 돌려 세웠을 수 있어 가로·앞뒤는 긴 쪽으로 잡는다 */
function nearBody(point: Vec3, body: { position: Vec3; rotation: Vec3; sizeMm: Vec3 }): boolean {
  const turned = body.rotation.some((r) => Math.abs(r) > 1);
  const hx = (turned ? Math.max(body.sizeMm[0], body.sizeMm[1]) : body.sizeMm[0]) / 2 + REACH_MM;
  const hy = (turned ? Math.max(body.sizeMm[0], body.sizeMm[1]) : body.sizeMm[1]) / 2 + REACH_MM;
  // 바닥에 놓인 것은 몸에 찬 것이 아니다: 발목보다 낮은 자리(키의 3%)는 몸 상자 안이어도 치지 않는다
  const floor = body.position[2] + body.sizeMm[2] * 0.03;
  return Math.abs(point[0] - body.position[0]) <= hx && Math.abs(point[1] - body.position[1]) <= hy && point[2] >= floor && point[2] <= body.position[2] + body.sizeMm[2] + REACH_MM;
}

/**
 * 몸에 차는 물건의 3D 스케치가 몸에 얹혀 있지 않으면 그 이유(도구가 그대로 돌려준다). 문제가 없으면 null.
 * 사람 몸을 세우지 않은 스케치(기기만 크게 보는 그림)는 여기서 막지 않는다.
 */
export function offBodyProblem(project: Pick<LocalProject, "scope" | "housing">, concept: Pick<ConceptSketch, "kind" | "parts" | "assets">): string | null {
  if (!isWearable(project) || concept.kind !== "3d") return null;
  const bodies = human(concept).filter((a) => a.asset.startsWith("human/"));
  const parts = concept.parts ?? [];
  if (!bodies.length || !parts.length) return null;
  const on = parts.filter((p) => bodies.some((b) => nearBody(p.position as Vec3, b)));
  if (on.length) return null;
  return `몸에 차는 물건인데 도형이 모두 몸에서 떨어져 있어요(몸 옆이나 바닥). get_asset으로 차는 자리의 관절 위치와 겉면까지의 거리(toSurfaceMm)를 읽어, 기기의 position을 그 자리(예: 손목이면 아래팔 끝의 겉면 위)에 맞춰 다시 보내 주세요. 크기는 완성품 모양에 적은 값 그대로 써요.`;
}

/** 찬 모습을 보여 주는 스케치: 사람 몸 위에 기기가 얹힌 가장 최근의 3D 스케치 */
export function wornConcept(project: Pick<LocalProject, "scope" | "housing" | "concepts">): ConceptSketch | null {
  if (!isWearable(project)) return null;
  return [...(project.concepts ?? [])].reverse().find((c) => c.kind === "3d" && (c.parts?.length ?? 0) > 0 && human(c).length > 0 && (c.assets ?? []).some((a) => a.asset.startsWith("upload/") || nearBodyAny(c, a))) ?? null;
}
function nearBodyAny(c: ConceptSketch, body: { asset: string; position: Vec3; rotation: Vec3; sizeMm: Vec3 }): boolean {
  return body.asset.startsWith("human/") && (c.parts ?? []).some((p) => nearBody(p.position as Vec3, body));
}
