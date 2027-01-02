import type { LocalProject } from "../project-types";
import { codeStateOf } from "./code-state";
import { isFlashId } from "./devices";
import { placesOf, shortPlaces, type Place } from "../unit-places";
import type { StepView } from "./guide";
import type { GuideState } from "./types";

// 자리마다 어디까지 됐는지, 지금 몰아서 하는 일이 어느 자리의 것인지. 화면의 단계 모양(StepView)에서만 센다: 따로 적어 두는 기록이 없다.

/** 도구별 묶음: 먼저 하나를 끝까지 → 납땜 → 코드 → 전지 → 켜 보기 → 몸체 */
export type BatchId = "first" | "solder" | "code" | "power" | "check" | "body";
export const BATCH_NAME: Record<BatchId, string> = { first: "먼저 하나", solder: "납땜", code: "코드 올리기", power: "전지", check: "켜 보기", body: "몸체" };
export const onKey = (key: string) => `on:${key}`;

/** done: 했다 / todo: 남았다 / none: 이 자리에는 없는 일 */
export type Mark = "done" | "todo" | "none" | /** 코드가 새로 나와 다시 올린다 */ "again";
export type PlaceRow = { key: string; name: string; no?: string; solder: Mark; safety: Mark; code: Mark; on: Mark; /** 누르면 여는 단계: 남은 일 가운데 첫째, 다 했으면 마지막 */ stepId: string | null };
export type BatchItem = { key: string; name: string; no?: string; done: boolean };
export type BatchView = { id: BatchId; title: string; items: BatchItem[]; done: number; /** 바로 앞 묶음이 막 끝났다 */ ended?: { title: string; places: string; left: string } };

const tagOf = (id: string) => id.split("@")[1]?.split("~")[0] ?? "";
const mark = (list: boolean[]): Mark => (!list.length ? "none" : list.every(Boolean) ? "done" : "todo");
/** 건너뛴 것도 지나간 일이지만, 코드 올리기를 미룬 것은 남은 일이다 */
const past = (v: StepView) => v.status === "done" || (v.status === "skipped" && !isFlashId(v.id));

/** 장치가 여럿인 설계의 자리마다 한 줄. 장치를 따로 나누지 않는 설계면 비어 있다 */
export function placeRows(project: LocalProject, views: StepView[], state: Pick<GuideState, "ticks">): PlaceRow[] {
  if (!views.some((v) => v.unit)) return [];
  const cards = views.filter((v) => v.repeat), all = views.find((v) => v.turnOn);
  return placesOf(project).flatMap((p: Place): PlaceRow[] => {
    const mine = views.filter((v) => tagOf(v.id) === p.key && !v.repeat), cardOf = (battery: boolean) => cards.find((c) => c.repeat!.battery === battery && c.again!.units.some((u) => u.key === p.key)), unitIn = (c?: StepView) => c?.again!.units.find((u) => u.key === p.key);
    const card = cardOf(false), one = unitIn(card), cells = cardOf(true); if (!mine.length && !card) return [];
    const skipped = card?.status === "skipped", joins = mine.filter((v) => (v.kind === "solder" || v.kind === "wire") && !v.cell), tests = mine.filter((v) => v.safetyTest && !v.cell), flash = mine.filter((v) => isFlashId(v.id)), alone = mine.filter((v) => v.id.startsWith("check:together@"));
    const solder = one ? mark([one.sold || skipped]) : mark(joins.map(past)), safety = one ? mark([one.safe || skipped]) : mark(tests.map(past)), states = flash.map((v) => v.code ?? codeStateOf(project, v.id, v.status === "done")), code: Mark = !states.length ? "none" : states.every((x) => x === "done") ? "done" : states.includes("again") ? "again" : "todo";
    const listed = !!all?.turnOn!.some((x) => x.key === p.key), on: Mark = listed ? (all!.status === "done" || !!state.ticks?.[onKey(p.key)] ? "done" : "todo") : mark(alone.map(past));
    const open = [solder === "todo" ? card ?? joins.find((v) => !past(v)) : null, safety === "todo" ? card ?? tests.find((v) => !past(v)) : null, code === "todo" || code === "again" ? flash.find((v) => v.status !== "done" || v.code === "again") : null, cells && !past(cells) && !unitIn(cells)!.made ? cells : mine.find((v) => v.cell && !past(v)), on === "todo" ? (listed ? all : alone[0]) : null].find(Boolean);
    return [{ key: p.key, name: p.name, ...(p.no ? { no: p.no } : {}), solder, safety, code, on, stepId: (open ?? mine.at(-1) ?? card)?.id ?? null }];
  });
}

/** 한 묶음에 드는 자리들과, 그 자리에서 이 일이 끝났는지 */
function itemsOf(id: BatchId, views: StepView[], places: Place[], state: Pick<GuideState, "ticks">): BatchItem[] {
  if (id === "body") return [];
  const mine = views.filter((v) => v.batch === id), all = mine.find((v) => v.turnOn);
  return places.flatMap((p): BatchItem[] => {
    const base = { key: p.key, name: p.name, ...(p.no ? { no: p.no } : {}) };
    if (id === "check") return all?.turnOn!.some((x) => x.key === p.key) ? [{ ...base, done: all.status === "done" || !!state.ticks?.[onKey(p.key)] }] : [];
    const card = mine.find((v) => v.again?.units.some((u) => u.key === p.key));
    if (card) return [{ ...base, done: card.status === "skipped" || card.again!.units.find((u) => u.key === p.key)!.made }];
    const steps = mine.filter((v) => tagOf(v.id) === p.key); return steps.length ? [{ ...base, done: steps.every(past) }] : [];
  });
}

/** 지금 단계가 든 묶음: 무엇을 만드는지, 앞 묶음에서 무엇이 끝났는지 */
export function batchView(project: LocalProject, views: StepView[], state: Pick<GuideState, "ticks">, current: StepView | null): BatchView | null {
  const id = current?.batch; if (!id) return null;
  const places = placesOf(project), items = itemsOf(id, views, places, state), order = [...new Set(views.map((v) => v.batch).filter((b): b is BatchId => !!b))];
  // 막 넘어왔을 때만: 이 묶음에서 아직 아무것도 하지 않았다. 앞 묶음에서 된 것만 말한다(쉬는 것은 끝난 것이 아니다)
  const prev = order[order.indexOf(id) - 1], begun = views.some((v) => v.batch === id && (v.status === "done" || v.again?.units.some((u) => (v.repeat!.battery ? u.made : u.sold)))) || items.some((x) => x.done);
  const title = (b: BatchId) => BATCH_NAME[b], finished = (b: BatchId) => views.every((v) => v.batch !== b || past(v)), was = prev && !begun ? itemsOf(prev, views, places, state).filter((x) => x.done) : [], rest = order.filter((b) => !finished(b));
  // 막 끝냈다고 말한 일은 남은 것에 다시 적지 않는다. 몇 개를 남기고 넘어왔으면 그 수를 적는다
  const some = was.length && !finished(prev!) ? itemsOf(prev!, views, places, state).filter((x) => !x.done).length : 0;
  return { id, title: BATCH_NAME[id], items, done: items.filter((x) => x.done).length, ...(was.length ? { ended: { title: prev === "first" ? "하나 완성" : some ? `${title(prev!)} ${was.length}개 끝` : `${title(prev!)} 끝`, places: shortPlaces(was.map((x) => places.find((p) => p.key === x.key)!)), left: rest.flatMap((b) => (b === prev ? (some ? [`${title(b)} ${some}개`] : []) : [title(b)])).join(" · ") } } : {}) };
}
/** 달그락이 읽는 한 줄씩 */
export function placeLines(rows: PlaceRow[]): string[] {
  const word: Array<["solder" | "safety" | "code" | "on", string]> = [["solder", "납땜"], ["safety", "안전 테스트"], ["code", "코드"], ["on", "켜 보기"]];
  return rows.map((r) => { const of = (m: Mark) => word.filter(([k]) => r[k] === m).map(([, w]) => w).join("·"), did = of("done"), left = [of("todo"), of("again") && "코드 다시 올리기"].filter(Boolean).join("·"); return `${r.name}${r.no ? `(${r.no})` : ""}: ${[did && `끝 ${did}`, left && `남음 ${left}`].filter(Boolean).join(" / ")}`; });
}
