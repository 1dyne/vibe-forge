import { deriveBuildGuide } from "./build-guide";
import { costLine, costText, type CostLine } from "./forge-tabs";
import type { LocalProject } from "./project-types";

// 숫자 한 곳. 값·단계 수·시간을 화면마다 따로 셈하면 화면마다 달라진다
// (바깥 테스터: 비용 54,000 / 61,000 / 60,000~120,000원, 조립 6 / 5 / 12단계, 4.5주 / 54분).
// 상상하기·준비하기·살 것·설계 정리·문서, 그리고 설계 도구가 대장에게 돌려주는 말이 모두 여기서 읽는다.
//
// - 값: 살 부품 + 가지고 있지 않은 도구(lib/forge-tabs.ts costLine). 설계가 나오기 전에는 아이디어 정리의 어림 범위.
// - 단계 수: 만들기 화면이 실제로 보여 주는 단계의 수(책상 시험과 몸체 조립, 코드 올리기까지). 조립 가이드에 적은 줄 수나 설계도의 '배우는 순서' 수가 아니다.
// - 시간은 둘이다. 손작업 = 사람이 손으로 하는 시간의 합(분). 전체 기간 = 주문·배송·출력을 기다리는 날까지 넣은 달력의 주.

export type ProjectNumbers = {
  cost: CostLine | null;
  /** 만들기 화면의 단계 수. 아직 만들 단계가 없으면 null */
  steps: number | null;
  /** 손으로 하는 시간의 합(분) */
  handsOnMin: number | null;
  /** 주문·배송·출력을 기다리는 날까지 넣은 전체 기간(주) */
  weeks: number | null;
};

const cache = new WeakMap<LocalProject, { sig: string; steps: number | null; handsOnMin: number | null }>();
function guideNumbers(project: LocalProject): { steps: number | null; handsOnMin: number | null } {
  // 같은 프로젝트 객체가 저장 도중에 바뀔 수 있어, 바뀐 것을 알아볼 표시와 함께 기억한다
  const sig = [project.updatedAt, project.buildGuide?.guide.basis, project.build?.blueprint.components.length, project.build?.blueprint.nets.length, project.assembly?.steps.length, project.housing?.regions.length].join("|");
  const hit = cache.get(project);
  if (hit && hit.sig === sig) return hit;
  let guide = project.buildGuide?.guide.steps.length ? project.buildGuide.guide : null;
  if (!guide && (project.build?.blueprint.components.length || project.housing?.regions.length)) {
    try { guide = deriveBuildGuide(project); } catch { guide = null; }
  }
  // 손작업 시간은 만들기 화면이 자리마다 보이는 '조립 N분'의 합과 같은 값이다
  const out = guide?.steps.length ? { sig, steps: guide.steps.length, handsOnMin: guide.sessions.reduce((sum, x) => sum + x.minutes, 0) } : { sig, steps: null, handsOnMin: null };
  cache.set(project, out);
  return out;
}

export function projectNumbers(project: LocalProject): ProjectNumbers {
  const g = guideNumbers(project);
  return { cost: costLine(project), steps: g.steps, handsOnMin: g.handsOnMin, weeks: project.buildPlan?.timeline?.totalWeeks ?? null };
}

const POWER_ITEM = /어댑터|아답터|adapter|충전기|보조 ?배터리|전지|배터리|battery|li-?po|li-?ion/i;
const NOT_SUPPLY = /홀더|잭|케이블|커넥터|브레이크아웃|충전 ?(보드|모듈)|승압|강압/;
/**
 * 전원을 부르는 말 한 곳: 설계가 실제로 고른 전원 부품의 이름. 아이디어 때 고른 기술의 이름("USB-C 5V 3A")은 설계에서 바뀔 수 있다.
 * 전원 계산(set_power_budget)에 적은 것 → 부품 줄의 어댑터·전지 → 회로의 부품. 모르면 null(아이디어 때의 말을 그대로 쓴다).
 */
export function powerLabel(project: Pick<LocalProject, "power" | "buildPlan" | "build">): string | null {
  const planned = (project.buildPlan?.modules ?? []).map((m) => m.part);
  const wired = (project.build?.blueprint.components ?? []).map((c) => c.valueOrModel);
  const names = [...planned, ...wired].filter((n) => POWER_ITEM.test(n));
  return project.power?.source.part?.trim() || names.find((n) => !NOT_SUPPLY.test(n)) || names.find((n) => /잭.*\+.*어댑터|어댑터.*\+.*잭/.test(n)) || null;
}

const won = (krw: number) => `${krw.toLocaleString("ko-KR")}원`;
/** "61,000원" · "61,000원+"(값을 모르는 것이 있다). 설계 전에는 null */
export function costLabel(n: ProjectNumbers): string | null { return n.cost ? costText(n.cost).main : null; }
/** 값 옆의 작은 글: "값 모름 1종 · 도구 7,000원 포함" */
export function costNote(n: ProjectNumbers): string { return n.cost ? costText(n.cost).sub : ""; }
/** "부품 54,000원 + 도구 7,000원" (도구가 없으면 빈 글) */
export function costSplit(n: ProjectNumbers): string { return n.cost && n.cost.toolsKRW > 0 ? `부품 ${won(n.cost.partsKRW)} + 도구 ${won(n.cost.toolsKRW)}` : ""; }
/** "12단계" */
export function stepsLabel(n: ProjectNumbers): string | null { return n.steps == null ? null : `${n.steps}단계`; }
/** 손작업 시간: "약 54분" · "약 1시간 20분" */
export function handsOnLabel(n: ProjectNumbers): string | null {
  if (n.handsOnMin == null) return null;
  const m = Math.max(1, Math.round(n.handsOnMin));
  return m < 60 ? `약 ${m}분` : `약 ${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ""}`;
}
/** 전체 기간: "약 4.5주" */
export function weeksLabel(n: ProjectNumbers): string | null { return n.weeks == null ? null : `약 ${n.weeks}주`; }
/** 시간 한 줄: "손작업 약 54분 · 전체 기간 약 4.5주(배송·출력 포함)" */
export function timeLine(n: ProjectNumbers): string {
  return [handsOnLabel(n) ? `손작업 ${handsOnLabel(n)}` : "", weeksLabel(n) ? `전체 기간 ${weeksLabel(n)}(배송·기다림 포함)` : ""].filter(Boolean).join(" · ");
}
/** 설계 도구가 대장에게 돌려주는 한 줄: 사람에게 숫자를 말할 때 이것만 쓰게 한다 */
export function numbersNote(project: LocalProject): string {
  const n = projectNumbers(project);
  const parts = [costLabel(n) ? `살 것 ${costLabel(n)}${costSplit(n) ? ` (${costSplit(n)})` : ""}${costNote(n) ? ` · ${costNote(n)}` : ""}` : "", stepsLabel(n) ? `만들기 ${stepsLabel(n)}` : "", timeLine(n)].filter(Boolean);
  return parts.length ? `\n화면에 보이는 숫자(사람에게 값·단계 수·시간을 말할 때 이 숫자만 써요. 다른 숫자를 지어내거나 따로 더하지 않아요): ${parts.join(" / ")}` : "";
}
