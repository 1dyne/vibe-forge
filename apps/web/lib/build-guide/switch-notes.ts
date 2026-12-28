import { batteryLines, powerState, switchRating } from "../power-switch";
import type { LocalProject } from "../project-types";
import type { GuideStep } from "./types";

// 전지와 전원 스위치를 다루는 단계에 붙이는 한 줄들. 단계를 만드는 길이 여럿이라(회로에서 만든 것, 달그락이 쓴 것, 장치마다 만든 것)
// 다 만들어진 목록에 마지막으로 붙인다. 줄(lines)에는 손대지 않는다: 줄마다 그림이 짝지어져 있다.

export const CUT_ONE = "전지의 두 선은 한 가닥씩만 자르고, 서로 닿지 않게 감싸요.";
export const SWITCH_OFF = "스위치는 끔에 두고 이어요";
export const CHARGE_ON = "보드로 충전할 때는 스위치를 켜 둬요.";
export const DECIDE_FIRST = "위의 '전원 끄는 법'을 먼저 골라요.";
const ADD_FIRST = "전원 스위치를 넣은 수정안을 확인한 뒤에 이어요.";
/** 단계에 원래 붙는 전지 줄. 위의 CUT_ONE이 같은 뜻을 담는다 */
const TOUCH = /전지의 두 선이 서로 닿으면 안 돼요\.?/;

export function switchNotes<T extends { steps: GuideStep[] }>(project: Parameters<typeof batteryLines>[0], made: T): T {
  const lines = batteryLines(project);
  if (!lines.length) return made;
  const now = powerState(project), cells = new Set(lines.flatMap((l) => l.cell ?? [])), switches = new Map(lines.flatMap((l) => (l.switchRef && l.switchRef !== l.cell ? [[l.switchRef, l] as const] : [])));
  const wantsSwitch = now.state === "decided" && now.decision.choice === "switch";
  return { ...made, steps: made.steps.map((s) => {
    const refs = new Set(s.connections.flatMap((c) => [c.from.ref, c.to.ref])), cell = [...refs].some((r) => cells.has(r)), sw = [...refs].find((r) => switches.has(r));
    const rating = switchRating(project as LocalProject, sw ?? [...switches.keys()][0] ?? null);
    // 안전은 종류마다 한 줄, 두 문장까지다. 지금 가장 먼저 알아야 할 것 하나만 이어 적는다
    const more = cell && now.state === "ask" ? DECIDE_FIRST : cell && wantsSwitch ? ADD_FIRST : switches.size && (cell || sw) ? (rating.over ? `${rating.line}.` : `${SWITCH_OFF}(${rating.line}).`)
      : /^wait:charge/.test(s.id) && [...switches.values()].some((l) => !l.chargesWhenOff) ? CHARGE_ON : "";
    const had = (s.safety.find((x) => x.domain === "lithium")?.line ?? "").replace(cell ? TOUCH : /$^/, "").trim();
    const line = [cell && !had.includes(CUT_ONE) ? CUT_ONE : "", had, more && !had.includes(more) ? more : ""].filter(Boolean).slice(0, 2).join(" ");
    return line === (s.safety.find((x) => x.domain === "lithium")?.line ?? "") ? s : { ...s, safety: [...s.safety.filter((x) => x.domain !== "lithium"), { domain: "lithium" as const, line }] };
  }) };
}
