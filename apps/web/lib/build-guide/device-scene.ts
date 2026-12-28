import type { LocalProject } from "../project-types";
import { unitById } from "../units";
import { solderDirect } from "./connect-way";
import { deviceProject } from "./devices";
import { buildScene, type BuildScene } from "./scene";
import type { GuideStep } from "./types";

// 장치가 여럿인 설계의 단계 그림: 지금 만드는 장치의 부품만 책상에 놓는다.
// 빵판에 꽂아 보는 단계(guide)와 납땜 단계는 책상이 다르다. 같은 것 여러 대는 모양이 같아 한 책상을 함께 쓴다.

type Unit = GuideStep["unit"];
/** 같은 책상을 쓰는 단계들의 이름표 */
export const sceneGroup = (unit: Unit): string => (unit && unit.id !== "link" ? `${unit.id}${unit.guide ? ":guide" : ""}` : "");

export function groupScene(project: LocalProject, steps: GuideStep[], unit: Unit): BuildScene | null {
  const key = sceneGroup(unit), mine = steps.filter((s) => sceneGroup(s.unit) === key);
  const found = key ? unitById(project.build?.blueprint, unit!.id) : null;
  try { return buildScene(found ? deviceProject(project, found, !!unit!.guide) : solderDirect(project) ? { ...project, assembly: undefined } : project, mine); } catch { return null; }
}
