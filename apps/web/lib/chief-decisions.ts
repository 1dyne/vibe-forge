import type { LocalProject } from "./project-types";
import { BLOCK_KEYS, chosenOption, type BlockKey } from "./scope";

// 대장이 정한 것: 사람이 묻지 않았는데 대장이 정해 둔 것 가운데 설계를 가장 크게 가르는 세 가지.
// 긴 문서를 읽지 않아도 무엇이 정해졌는지 알고, 마음에 안 들면 바로 바꾸자고 말할 수 있게 상상하기에 짧은 카드로 보인다.
// 순수 계산만 둔다. 재료는 이미 프로젝트에 있다: 기능 블록의 권고(사람이 고르지 않은 것), 가정으로 채운 설계 칸, 회로의 가정.

export type ChiefDecision = {
  id: string;
  /** 무엇을 정했나 (짧게) */
  decision: string;
  /** 왜 그렇게 정했나 (한 줄) */
  why: string;
  /** '바꾸기'를 누르면 입력창에 채워 둘 말 (보내는 것은 사람이 한다) */
  ask: string;
};

/** 설계를 크게 가르는 순서: 두뇌 → 전원 → 연결 → 보기·듣기·움직이기 … */
const ORDER: BlockKey[] = ["brain", "power", "connect", "see", "sense", "move", "show", "hear", "speak", "body"];
const one = (text: string, max: number) => { const first = text.replace(/\s+/g, " ").trim().split(/(?<=[.!?。])\s|(?<=요\.)\s/)[0] ?? ""; return first.length > max ? `${first.slice(0, max - 1)}…` : first; };

export function chiefDecisions(project: LocalProject, max = 3): ChiefDecision[] {
  const out: ChiefDecision[] = [];
  const blocks = [...(project.scope?.blocks ?? [])].sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
  for (const block of blocks) {
    // 사람이 화면에서 고른 것은 대장이 정한 것이 아니다. 선택지가 하나뿐이면 정할 것이 없었다.
    if (block.chosen != null || block.options.length < 2) continue;
    const option = chosenOption(block);
    if (!option) continue;
    const name = BLOCK_KEYS[block.key].replace(/\s*\(.*\)$/, "");
    out.push({ id: `block:${block.key}`, decision: `${name}: ${one(option.name, 28)}`, why: one(block.why || option.good, 70), ask: `${name}을(를) '${option.name}' 말고 다른 것으로 바꾸고 싶어요.` });
  }
  for (const slot of project.slots ?? []) {
    if (slot.status !== "assumed" || !slot.assumption) continue;
    out.push({ id: `slot:${slot.key}`, decision: `${slot.label}: ${one(slot.assumption, 28)}`, why: "말씀이 없어서 처음 만드는 분 기준으로 정했어요.", ask: `${slot.label}을(를) 바꾸고 싶어요. ` });
  }
  (project.build?.blueprint.assumptions ?? []).forEach((text, i) => out.push({ id: `circuit:${i}`, decision: one(text, 40), why: "회로를 그리면서 가정했어요.", ask: `'${one(text, 40)}'을(를) 바꾸고 싶어요. ` }));
  return out.slice(0, max);
}
