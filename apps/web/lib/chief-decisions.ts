import type { LocalProject } from "./project-types";
import { powerLabel } from "./project-numbers";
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
/** 받침에 맞는 '을/를' */
const eul = (word: string) => { const c = word.charCodeAt(word.length - 1); return c >= 0xac00 && c <= 0xd7a3 ? `${word}${(c - 0xac00) % 28 ? "을" : "를"}` : `${word}을(를)`; };
const one = (text: string, max: number) => { const first = text.replace(/\s+/g, " ").trim().split(/(?<=[.!?。])\s|(?<=요\.)\s/)[0] ?? ""; return first.length > max ? `${first.slice(0, max - 1)}…` : first; };

export function chiefDecisions(project: LocalProject, max = 3): ChiefDecision[] {
  const out: ChiefDecision[] = [];
  const blocks = [...(project.scope?.blocks ?? [])].sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
  for (const block of blocks) {
    // 사람이 화면에서 고른 것은 대장이 정한 것이 아니다. 선택지가 하나뿐이면 정할 것이 없었다.
    if (block.chosen != null || block.options.length < 2) continue;
    const option = chosenOption(block);
    if (!option) continue;
    // "생각하기 (두뇌)"는 '두뇌', "느끼기 (센서)"는 '센서'로 줄여 부른다
    const name = /\(([^)]+)\)/.exec(BLOCK_KEYS[block.key])?.[1] ?? BLOCK_KEYS[block.key];
    // 전원은 설계가 실제로 고른 부품의 이름으로 부른다: 아이디어 때의 말("USB-C 5V 3A")이 부품 줄(DC 5.5×2.1)과 다를 수 있다
    const picked = block.key === "power" ? powerLabel(project) : null;
    const label = picked ?? option.name;
    out.push({ id: `block:${block.key}`, decision: `${name}: ${one(label, picked ? 44 : 28)}`, why: one(block.why || option.good, 70), ask: `${eul(name)} '${label}' 말고 다른 것으로 바꾸고 싶어요.` });
  }
  for (const slot of project.slots ?? []) {
    if (slot.status !== "assumed" || !slot.assumption) continue;
    out.push({ id: `slot:${slot.key}`, decision: `${slot.label}: ${one(slot.assumption, 28)}`, why: "말씀이 없어서 처음 만드는 분 기준으로 정했어요.", ask: `${eul(slot.label)} 바꾸고 싶어요. ` });
  }
  (project.build?.blueprint.assumptions ?? []).forEach((text, i) => out.push({ id: `circuit:${i}`, decision: one(text, 40), why: "회로를 그리면서 가정했어요.", ask: `'${one(text, 40)}' 부분을 바꾸고 싶어요. ` }));
  return out.slice(0, max);
}
