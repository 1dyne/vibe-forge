import { answerCard, boardOf, viewBoard, type WorkCard } from "../board";
import type { LocalProject } from "../project-types";
import { plainUnit } from "../unit-places";
import type { GuideStep, StepStatus } from "./types";

// 달그락이 맡긴 카드와 만들기 단계가 같은 일인가. 같은 일이면 한 곳(단계)에만 보이고, 단계를 끝내면 카드도 함께 끝난다.
// 달그락이 카드에 단계 id(step)를 적었으면 그것을 따르고, 적지 않은 예전 카드는 글로 견준다.
// 글로 견주는 것은 답이 '했어요' 하나뿐인 카드만이다: 고르거나 적어야 하는 물음은 단계를 끝낸다고 답이 되지 않는다.

type Step = Pick<GuideStep, "id" | "title" | "action" | "lines" | "kind" | "unit" | "doneLook" | "mistake"> & { status?: StepStatus };
const SOLDER = /납땜|배선|이어|잇|옮기/;
/** 글에 나온 보드의 글씨와 부품 이름: VIN, P0.12, LED. 글씨의 점과 밑줄은 같은 것으로 본다 */
const marks = (text: string) => new Set((text.match(/(?<![A-Za-z0-9])[A-Z][A-Z0-9]*(?:[._]?\d+)*(?![A-Za-z0-9])/g) ?? []).map((x) => x.replace("_", ".")).filter((x) => x.length > 1 && !/^(USB|GND|LED|OK)$/.test(x)));
const open = (s: Step) => s.status !== "done" && s.status !== "skipped";

function stepFor(card: Pick<WorkCard, "title" | "ask" | "prompt" | "step">, steps: Step[]): string | null {
  if (card.step) return !card.prompt && steps.some((s) => s.id === card.step && open(s)) ? card.step : null;
  if (card.prompt || !card.ask) return null;
  const text = `${card.title} ${card.ask}`, want = marks(text), units = [...new Set(steps.flatMap((s) => (s.unit && s.unit.id !== "link" ? [s.unit.name] : [])))], said = units.filter((u) => text.includes(plainUnit(u)));
  const fit = steps.filter((s) => open(s) && !(said.length && s.unit && s.unit.id !== "link" && !said.includes(s.unit.name))).map((s) => {
    const quoted = card.ask!.includes(`'${s.title}'`), has = marks([s.title, s.action, ...(s.lines ?? []), s.doneLook, s.mistake].join(" ")), both = [...want].filter((m) => has.has(m)).length;
    // 같은 납땜을 말하고 보드의 글씨가 둘 넘게, 절반 넘게 겹칠 때만
    return { id: s.id, n: quoted ? 99 : (s.kind === "solder" || s.kind === "wire") && SOLDER.test(text) && both >= 2 && both * 2 >= want.size ? both : 0 };
  }).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  return fit.length && (fit.length === 1 || fit[0].n > fit[1].n) ? fit[0].id : null;
}

/** 지금 사람을 기다리는 카드 가운데 단계와 같은 일인 것: 카드 id → 단계 id */
export function linkedCards(project: Pick<LocalProject, "board">, steps: Step[]): Record<string, string> {
  return Object.fromEntries(viewBoard(boardOf(project)).cards.filter((c) => c.active && c.turn === "person").flatMap((c) => { const id = stepFor(c, steps); return id ? [[c.id, id]] : []; }));
}
/** 단계를 끝냈다: 같은 일이던 카드를 달그락에게 돌려준다. links는 끝내기 전에 견준 것 */
export function closeLinked(project: Pick<LocalProject, "board">, links: Record<string, string>, step: Pick<GuideStep, "id" | "title">, now = new Date().toISOString()): string[] {
  const ids = Object.keys(links).filter((id) => links[id] === step.id);
  for (const id of ids) project.board = answerCard(boardOf(project), id, { note: `만들기에서 '${step.title}' 단계를 끝냈어요.` }, now);
  return ids;
}
