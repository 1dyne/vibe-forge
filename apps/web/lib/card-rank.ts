import type { WorkCard } from "./board";
import { viewBuildGuide } from "./build-guide/guide";
import { deviceOf } from "./build-guide/devices";
import { hasSketch, starterCodeOnly, unitCodeReady } from "./firmware-shared";
import { deviceCodeMade, spaceHasCode } from "./linux-device";
import type { LocalProject } from "./project-types";
import { isComplete } from "./release";
import { unitsOf } from "./units";
import { workflowFor } from "./workflow";

// 달그락 차례인 카드가 여러 장일 때 무엇부터 맡기는가. 화면과 서버가 같은 답을 쓴다.
//
// 카드가 스무 장 쌓여 있어도 한꺼번에 시작하지 않는다. 사람이 지금 조립하고 있는 것에 필요한 일
// (그 장치에 올릴 펌웨어)이 먼저고, '나중에'라고 적어 둔 일은 저절로 시작하지 않는다(대장이 부르면 한다).

/** 0 지금 조립하는 장치의 펌웨어 · 1 다른 장치의 펌웨어 · 2 그 밖의 일 · 3 나중에 하기로 한 일 */
export type CardRank = 0 | 1 | 2 | 3;
const FIRMWARE = /펌웨어|스케치|보드 코드|올릴 코드|firmware/i;
const LATER = /나중에|추후|다음 버전|2차/;

type Card = Pick<WorkCard, "title" | "detail" | "owner">;
export const laterCard = (card: Pick<Card, "title" | "detail">) => LATER.test(card.title) || /^\s*\(?나중에/.test(card.detail);

/** 아직 올릴 코드가 없는 장치들. 지금 조립하는 장치가 맨 앞이다. 장치가 하나면 이름 없이 하나 */
function codeMissing(project: LocalProject): Array<{ name: string | null; now: boolean }> {
  if (workflowFor(project).phase !== "workshop" || !project.build || isComplete(project)) return [];
  const units = unitsOf(project.build.blueprint);
  const linux = units.some((u) => u.platform === "linux");
  if (linux) return deviceCodeMade(project) ? [] : [{ name: null, now: true }];
  if (units.length < 2) return (hasSketch(project) && !starterCodeOnly(project)) || spaceHasCode(project) ? [] : [{ name: null, now: true }];
  const view = viewBuildGuide(project), step = view.state === "ready" ? view.current?.step : null;
  const at = step ? deviceOf(step.id).unitId ?? units.find((u) => step.parts.some((p) => u.refs.includes(p.ref)))?.id ?? null : null;
  const left = units.filter((u) => !unitCodeReady(project, u.id));
  return left.map((u) => ({ name: u.name, now: u.id === (at ?? left[0].id) }));
}

export function cardRanker(project: LocalProject): (card: Card) => CardRank {
  let missing: ReturnType<typeof codeMissing> = [];
  try { missing = codeMissing(project); } catch { /* 가이드를 아직 못 읽으면 적힌 순서대로 한다 */ }
  return (card) => {
    if (laterCard(card)) return 3;
    if (missing.length && (card.owner === "hw" || card.owner === "sw") && FIRMWARE.test(`${card.title} ${card.detail}`)) {
      const about = missing.filter((u) => u.name && `${card.title} ${card.detail}`.includes(u.name));
      if (about.some((u) => u.now)) return 0;
      // 어느 장치인지 적혀 있지 않으면: 장치가 하나일 때만 지금 것으로 본다
      if (missing.length === 1 && (!missing[0].name || !unitsOf(project.build?.blueprint).some((u) => u.name !== missing[0].name && card.title.includes(u.name)))) return 0;
      return 1;
    }
    return 2;
  };
}

/**
 * 사람이 자동 진행을 켜지도 끄지도 않은 만들기 단계의 프로젝트. 여러 일을 함께 하는 연결 앱이 있으면
 * 대장이 맡긴 카드와 지금 조립에 필요한 펌웨어는 단추 없이 시작한다. 사람이 껐으면(on === false) 하지 않는다.
 */
export function autoImplied(project: LocalProject, lanes: number): boolean {
  return lanes > 0 && project.board?.auto?.on === undefined && workflowFor(project).phase === "workshop" && !isComplete(project);
}
