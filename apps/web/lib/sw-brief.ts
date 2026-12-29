import { BoardError, boardOf, callCards, type CardPrompt, type WorkCard } from "./board";
import { cardKind } from "./card-owner";
import { laterCard } from "./card-rank";
import { isScreenFile } from "./code-space/types";
import type { AgentId, LocalProject } from "./project-types";
import { isComplete } from "./release";
import { withHardwareLead, workflowFor } from "./workflow";

// 앱·웹 화면을 SW 달그락에게 맡기는 두 갈래.
//
// 명세서(write_dev_spec)는 안내문에만 적혀 있어서, 실제로는 SW 카드가 명세서 없이 화면부터 만들었다. 사용자가 바라는 것과
// 디자인이 어디에도 남지 않았다. 그래서 화면을 처음 만들기 전에 한 번 묻는다:
//   내 요청대로(mine): 사용자의 말을 그대로 명세서에 싣고, 사용자가 명세서를 확인한 뒤에 화면을 만든다.
//   알아서(auto)     : 묻지 않고 짧은 명세서를 쓰고 이어서 만든다. AI가 정한 것은 명세서에 따로 적는다.
// 물음은 프로젝트에서 한 번이고 나중에 바꿀 수 있다. 이미 화면이 있는 프로젝트와 펌웨어 카드는 묻지도 막지도 않는다.
// 만들 것의 모양이나 기술은 정하지 않는다. 화면과 서버가 함께 쓴다(node 전용 기능 없음).

export const WAY_CARD = "sw-way";
export const SPEC_CARD = "sw-spec";
export const SW_CARDS: ReadonlySet<string> = new Set([WAY_CARD, SPEC_CARD]);
export type SwWay = "mine" | "auto";
export const WAY_LABEL: Record<SwWay, string> = { mine: "내 요청대로", auto: "알아서" };
export const WORDS_MAX = 4000;
export const DESIGN_MAX = 2000;
const FIXES_MAX = 12;

export type SwBrief = {
  way: SwWay;
  /** 사용자가 말한 것 그대로: 무엇에 쓰는지, 꼭 있어야 할 것 */
  words: string;
  /** 사용자가 말한 디자인·분위기·참고 */
  design: string;
  at: string;
  by: "person" | "chief";
  /** 지금 명세서를 쓴 때 */
  specAt?: string;
  /** 사용자가 확인한 때 */
  okAt?: string;
  /** 명세서를 다시 써야 하게 된 때(고침을 말했거나 갈래를 바꿨다) */
  redoAt?: string;
  /** 명세서를 보고 고쳐 달라고 한 말 */
  fixes?: Array<{ at: string; text: string }>;
};

/** write: 명세서를 쓸 차례 · redo: 다시 쓸 차례 · confirm: 사람이 확인할 차례 · ok: 만들어도 된다 */
export type SpecState = "write" | "redo" | "confirm" | "ok";

type P = LocalProject;
type CardLike = Pick<WorkCard, "id" | "title" | "detail">;

/** 화면·앱을 만드는 카드인가. 장치 폴더(units/…)의 코드는 앱이 아니라 그 장치의 프로그램이다 */
export const isAppCard = (p: Pick<P, "build">, card: CardLike): boolean => !SW_CARDS.has(card.id) && cardKind(p, { title: card.title, detail: card.detail }) === "app" && !/\bunits\//.test(`${card.title} ${card.detail}`);
const cardsOf = (p: P): WorkCard[] => boardOf(p).cards;
const cardAt = (p: P, id: string) => cardsOf(p).find((c) => c.id === id);
/** 달그락 차례로 남은 앱 카드. 나중에 하기로 한 것은 부른 것만 센다 */
const openApps = (p: P): WorkCard[] => cardsOf(p).filter((c) => c.turn === "agent" && isAppCard(p, c) && (!laterCard(c) || !!c.called));
const begun = (c: WorkCard) => c.turn === "done" || (c.dispatch?.count ?? 0) > 0 || !!c.answer || c.history.length > 1;

/** 가장 나중에 쓴 명세서 */
export function specOf(p: Pick<P, "workspaceFiles">): { id: string; content: string; createdAt: string } | null {
  return (p.workspaceFiles ?? []).filter((f) => f.agent === "sw" && f.filename === "SPEC.md").sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1) ?? null;
}
/** 웹 화면 파일이 처음 생긴 때. 예전 요약에는 미리 볼 화면의 수만 있다 */
const screensSince = (p: P): string | null => p.codeSpace?.webAt ?? (p.codeSpace?.pages ? p.codeSpace.createdAt : null);

export function specState(p: P): SpecState | null {
  const b = p.swBrief;
  if (!b) return null;
  if (b.redoAt) return "redo";
  if (!b.specAt) return "write";
  return b.way === "auto" || b.okAt ? "ok" : "confirm";
}
/** 내 요청대로인데 명세서를 아직 확인하지 않았다 */
const unconfirmed = (p: P) => p.swBrief?.way === "mine" && specState(p) !== "ok";

/** 갈래를 물어야 하는가: 처음 시작할 앱 카드가 있고, 고른 것이 없고, 앱을 만들기 시작한 흔적도 없다 */
export function wayWanted(p: P): boolean {
  if (p.swBrief || isComplete(p) || screensSince(p)) return false;
  const apps = cardsOf(p).filter((c) => isAppCard(p, c));
  if (!apps.length || apps.some(begun)) return false;
  const done = new Set(cardsOf(p).filter((c) => c.turn === "done").map((c) => c.id)), ids = new Set(cardsOf(p).map((c) => c.id));
  const ready = openApps(p).filter((c) => c.dependsOn.every((id) => done.has(id) || !ids.has(id)));
  return ready.some((c) => !!c.called) || (ready.length > 0 && (workflowFor(p).phase === "workshop" || p.board?.auto?.on === true));
}
/** 사람이 갈래를 고를 차례인가 */
export const wayAsked = (p: P): boolean => !p.swBrief && (cardAt(p, WAY_CARD)?.turn === "person" || wayWanted(p));

/** 지금 시작하면 안 되는 앱 카드: 갈래를 고르기 전, 명세서를 확인하기 전 */
export function holdApp(p: P): (card: CardLike) => boolean {
  const asked = wayAsked(p), state = p.swBrief?.way === "mine" ? specState(p) : null, wait = state === "confirm" || state === "redo";
  return (card) => (asked || wait) && isAppCard(p, card);
}
/** 앱 카드가 시작하지 않은 까닭 */
export function holdWhy(p: P, card: CardLike): string | null {
  if (!holdApp(p)(card)) return null;
  if (wayAsked(p)) return "사람이 「앱 맡기기」에서 '내 요청대로'와 '알아서' 가운데 하나를 고를 차례예요. 고르면 저절로 시작해요. 사용자가 대화에서 이미 말했으면 set_sw_brief로 적어 주세요.";
  return specState(p) === "redo" ? "SW 달그락이 명세서를 고치는 중이에요. 사람이 확인하면 이어서 시작해요." : "사람이 명세서를 확인할 차례예요. 확인하면 이어서 시작해요.";
}

// ── 카드 여닫기 ─────────────────────────────────────────────────────────────

const ownerOf = (p: P): AgentId => (withHardwareLead(workflowFor(p).activeAgents).includes("sw") ? "sw" : "chief");
const put = (p: P, card: WorkCard, now: string) => { const board = boardOf(p); p.board = { ...board, cards: board.cards.some((c) => c.id === card.id) ? board.cards.map((c) => (c.id === card.id ? card : c)) : [...board.cards, card], updatedAt: now }; };
type Turned = { turn: "agent" | "person" | "done"; note: string; by: AgentId | "person"; ask?: string; prompt?: CardPrompt; answer?: WorkCard["answer"]; called?: boolean };
/** 카드를 만들거나 차례를 옮긴다. 옛 물음과 답은 남기지 않는다(기록에는 남는다) */
function turnCard(p: P, id: string, title: string, detail: string, to: Turned, now: string) {
  const before = cardAt(p, id);
  const card: WorkCard = {
    id, title, detail, owner: before?.owner ?? ownerOf(p), turn: to.turn, dependsOn: [], order: -1, createdAt: before?.createdAt ?? now, updatedAt: now,
    history: [...(before?.history ?? []), { at: now, by: to.by, turn: to.turn, note: to.note.slice(0, 300) }].slice(-30),
    ...(to.ask ? { ask: to.ask } : {}), ...(to.prompt ? { prompt: to.prompt } : {}), ...(to.answer ? { answer: to.answer } : {}), ...(to.called ? { called: now } : {})
  };
  put(p, card, now);
}
const WAY_PROMPT: CardPrompt = { kind: "proposal", options: [
  { id: "mine", label: WAY_LABEL.mine, effect: "바라는 것을 적으면 명세서에 담아요. 확인한 뒤에 만들어요." },
  { id: "auto", label: WAY_LABEL.auto, effect: "묻지 않고 바로 만들어요. 정한 것은 명세서에 적어 둬요." }
] };
const wayCard = (p: P, to: Turned, now: string) => turnCard(p, WAY_CARD, "앱 맡기기", "화면과 앱을 어떻게 맡길지 정한다", to, now);
const specCard = (p: P, to: Turned, now: string) => turnCard(p, SPEC_CARD, "명세서 확인", "만들기 전에 명세서를 읽고 확인한다", to, now);
const askSpec = (p: P, now: string) => specCard(p, { turn: "person", by: "sw", note: "명세서를 썼어요", ask: "명세서를 읽고 확인해 주세요.", prompt: { kind: "proposal", options: [{ id: "ok", label: "확인", effect: "이대로 만들기 시작해요." }, { id: "fix", label: "고침 말하기", effect: "고친 명세서를 다시 보여 드려요." }] } }, now);

/** 저장할 때마다 부른다(lib/local-project-store.ts). 물을 것이 있으면 카드를 열고, 물을 까닭이 없어졌으면 닫는다. 바꾼 것이 있으면 true */
export function ensureSwCard(p: P, now = new Date().toISOString()): boolean {
  let changed = false;
  const way = cardAt(p, WAY_CARD), spec = cardAt(p, SPEC_CARD);
  if (p.swBrief ? !!way && way.turn !== "done" : way?.turn === "person" && (isComplete(p) || !cardsOf(p).some((c) => c.turn !== "done" && isAppCard(p, c)))) {
    wayCard(p, { turn: "done", by: "sw", note: p.swBrief ? "맡기는 법이 정해졌어요" : "만들 앱이 없어졌어요" }, now); changed = true;
  } else if (way?.turn !== "person" && wayWanted(p)) {
    wayCard(p, { turn: "person", by: "sw", note: "맡기는 법을 물었어요", ask: "앱을 어떻게 만들까요?", prompt: WAY_PROMPT }, now); changed = true;
  }
  if (p.swBrief?.way === "mine" && specState(p) === "confirm" && !isComplete(p)) { if (spec?.turn !== "person") { askSpec(p, now); changed = true; } }
  else if (spec?.turn === "person") { specCard(p, { turn: "done", by: "sw", note: "확인할 것이 없어졌어요" }, now); changed = true; }
  return changed;
}

// ── 고르기 · 확인 · 고침 ─────────────────────────────────────────────────────

const clean = (text: string | undefined, max: number) => (text ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);
const SHUT = "완성한 프로젝트예요. 다음 버전을 시작한 뒤에 바꿀 수 있어요.";
const callApps = (p: P, now: string) => { p.board = callCards(boardOf(p), openApps(p).map((c) => c.id), now); };

/** 대장이 새로 들은 말은 앞의 말에 잇고, 사람이 칸에서 고친 말은 그대로 바꾼다. 비어 있으면 앞의 말을 둔다('알아서'로 바꿔도 적어 둔 말은 남는다) */
function joined(old = "", now: string, add: boolean, max: number): string {
  if (!now || old.includes(now)) return add || !now ? old : now;
  const text = !add || !old || now.includes(old) ? now : `${old}\n\n${now}`;
  if (text.length > max) throw new BoardError("적어 둔 요청이 너무 길어요. 명세서 화면의 「앱 맡기기」에서 줄여 주세요.");
  return text;
}
/** 갈래를 정하거나 바꾼다. 이미 쓴 명세서가 새 요청과 다르면 다시 쓰게 한다 */
export function chooseWay(p: P, input: { way: SwWay; words?: string; design?: string; by: SwBrief["by"] }, now = new Date().toISOString()): SwBrief {
  if (isComplete(p)) throw new BoardError(SHUT);
  const old = p.swBrief, chief = input.by === "chief";
  const words = joined(old?.words, clean(input.words, WORDS_MAX), chief, WORDS_MAX), 
    // 사람이 디자인 칸을 비웠으면 지운 것이다
    design = !chief && input.way === "mine" && input.design !== undefined ? clean(input.design, DESIGN_MAX) : joined(old?.design, clean(input.design, DESIGN_MAX), chief, DESIGN_MAX);
  if (input.way === "mine" && !words && !design) throw new BoardError("바라는 것을 한 줄이라도 적어 주세요.");
  const same = !!old && old.words === words && old.design === design;
  if (old && same && old.way === input.way) return old;
  const spec = specOf(p), specAt = old?.specAt ?? spec?.createdAt;
  // 내 요청대로: 전에 쓴 명세서에는 이 요청이 없으니 다시 쓴다. 이미 내 요청으로 쓴 것이면 그대로 확인만 받는다
  const redo = !!specAt && (!!old?.redoAt || (!same && (input.way === "mine" || !!old)));
  const next: SwBrief = { way: input.way, words, design, at: now, by: input.by, ...(specAt ? { specAt } : {}), ...(same && old?.okAt ? { okAt: old.okAt } : {}), ...(redo ? { redoAt: now } : {}), ...(old?.fixes ? { fixes: old.fixes } : {}) };
  p.swBrief = next;
  const note = [words, design].filter(Boolean).join(" / ").slice(0, 300);
  if (cardAt(p, WAY_CARD) || input.by === "person") wayCard(p, { turn: "done", by: input.by, note: `${WAY_LABEL[input.way]}${note ? `: ${note}` : ""}`, prompt: WAY_PROMPT, answer: { at: now, choice: input.way, ...(note ? { note } : {}), ...(input.by === "chief" ? { auto: true } : {}) } }, now);
  if (redo) specCard(p, { turn: "agent", by: input.by, note: "요청에 맞춰 명세서를 다시 써요", called: true }, now);
  else if (input.way === "auto" && cardAt(p, SPEC_CARD) && cardAt(p, SPEC_CARD)!.turn !== "done") specCard(p, { turn: "done", by: input.by, note: "알아서 만들기로 했어요" }, now);
  callApps(p, now);
  return next;
}

/** 사람이 명세서를 확인했다. seen은 사람이 보던 명세서의 때: 그 사이 새로 쓴 것을 보지 않고 확인하지 않게 한다 */
export function confirmSpec(p: P, seen?: string, now = new Date().toISOString()): void {
  const b = p.swBrief;
  if (!b || specState(p) !== "confirm") throw new BoardError("지금은 확인할 명세서가 없어요.");
  if (seen && seen !== b.specAt) throw new BoardError("명세서가 새로 바뀌었어요. 다시 읽고 확인해 주세요.");
  p.swBrief = { ...b, okAt: now };
  // 이어서 할 앱 카드가 없으면(이미 만든 앱을 고치는 중) 이 카드로 이어서 한다
  const left = openApps(p).length > 0;
  specCard(p, { turn: left ? "done" : "agent", by: "person", note: "명세서를 확인했어요", called: !left }, now);
  callApps(p, now);
}

/** 사람이 명세서를 보고 고칠 것을 말했다 */
export function fixSpec(p: P, text: string, now = new Date().toISOString()): void {
  const said = clean(text, WORDS_MAX);
  if (!said) throw new BoardError("고칠 것을 적어 주세요.");
  if (isComplete(p)) throw new BoardError(SHUT);
  const spec = specOf(p);
  if (!spec) throw new BoardError("아직 명세서가 없어요.");
  // 갈래를 묻고 있는데 고칠 것을 말했으면, 그 말이 곧 바라는 것이다
  if (wayAsked(p)) { chooseWay(p, { way: "mine", words: said, by: "person" }, now); return; }
  // 갈래를 고르기 전에 쓴 명세서를 고치는 것은 갈래를 고른 것이 아니라, 만들기를 멈추지 않는다
  const b: SwBrief = p.swBrief ?? { way: "auto", words: "", design: "", at: now, by: "person", specAt: spec.createdAt };
  p.swBrief = { ...b, redoAt: now, fixes: [...(b.fixes ?? []), { at: now, text: said }].slice(-FIXES_MAX) };
  specCard(p, { turn: "agent", by: "person", note: `고침: ${said}`, called: true }, now);
}

/** write_dev_spec이 명세서를 저장한 뒤 부른다. same: 확인한 명세서와 글이 같다 */
export function specWritten(p: P, now: string, same = false): SpecState | null {
  const b = p.swBrief;
  if (!b) return null;
  const keep = same && specState(p) === "ok", { redoAt: _redo, okAt, ...rest } = b;
  p.swBrief = { ...rest, specAt: now, ...(keep && okAt ? { okAt } : {}) };
  const state = specState(p)!;
  if (state === "confirm") askSpec(p, now);
  return state;
}

// ── 달그락에게 하는 말 ───────────────────────────────────────────────────────

const said = (b: SwBrief) => [b.words && `사용자가 말한 것:\n${b.words}`, b.design && `디자인:\n${b.design}`, b.fixes?.length && `고쳐 달라고 한 것:\n${b.fixes.map((f) => `- ${f.text}`).join("\n")}`].filter(Boolean).join("\n");
const WRITE_MINE = "먼저 write_dev_spec으로 명세서를 써 주세요. 사용자의 말은 서버가 그대로 실으니, 거기서 빠진 것이 없게 기능과 완료 기준을 적어 주세요. 명세서를 저장하면 카드의 차례는 그대로 두고 이 턴을 마쳐 주세요. 사용자가 확인하면 이어서 불러요. 그 전에는 화면 코드를 쓰지 않아요.";
const WRITE_AUTO = "사용자에게 묻지 말고 write_dev_spec으로 짧은 명세서를 먼저 쓴 다음(네가 정한 것은 decisions에), 멈추지 말고 이어서 만들어 주세요.";

/** 앱 카드와 명세서 카드를 넘길 때 붙이는 말. 이 카드에 해당하지 않으면 빈 글 */
export function swOrder(p: P, cardId: string | undefined): string {
  const b = p.swBrief, card = cardId ? cardAt(p, cardId) : undefined;
  if (!b || !card || !isAppCard(p, card)) return "";
  const state = specState(p), words = said(b);
  return `\n[앱 맡기기: ${WAY_LABEL[b.way]}]${words ? `\n${words}` : ""}\n${state === "ok" ? `${b.way === "mine" ? "사용자가 명세서를 확인했어요. " : ""}SPEC.md를 먼저 읽고 그대로 만들어 주세요.` : b.way === "mine" ? WRITE_MINE : WRITE_AUTO}`;
}
/** 명세서 카드의 지시는 통째로 바꾼다 */
export function specOrder(p: P): string {
  const b = p.swBrief;
  if (!b) return "";
  const head = `[대장의 작업 지시] 「명세서 확인」 카드(cardId: ${SPEC_CARD}). [앱 맡기기: ${WAY_LABEL[b.way]}]\n${said(b)}\n`;
  if (specState(p) === "ok") return `${head}${b.way === "mine" ? "사용자가 명세서를 확인했어요. " : ""}SPEC.md를 읽고 앱을 거기에 맞춰 만들거나 고쳐 주세요. 끝나면 update_work_card로 이 카드를 done으로 바꿔 주세요.`;
  return `${head}지금 SPEC.md를 읽고, 바뀐 것을 넣어 write_dev_spec을 다시 불러 주세요. ${b.way === "mine" ? "저장하면 사용자가 다시 확인해요. 이 턴은 거기서 마쳐 주세요." : "그다음 이미 만든 화면도 거기에 맞춰 고치고, 끝나면 update_work_card로 이 카드를 done으로 바꿔 주세요."}`;
}

/** get_project의 다음 할 일에 붙이는 한 줄 */
export function swNext(p: P): string {
  if (isComplete(p)) return "";
  if (wayAsked(p)) return "앱을 어떻게 맡길지 사람이 고를 「앱 맡기기」 카드를 열어 두었어요. 사용자가 대화에서 바라는 것이나 '알아서 해'를 이미 말했으면 묻지 말고 set_sw_brief로 적으세요. 아니면 화면에서 골라 달라고 한 줄만 알려 주세요. 고르기 전에는 화면 코드를 쓰지 않아요.";
  const b = p.swBrief, state = specState(p);
  if (!b || state === "ok") return "";
  if (state === "confirm") return "SW 명세서를 사람이 확인할 차례예요. '명세서를 확인해 주세요'라고 한 줄만 알려 주세요. 확인하기 전에는 화면 코드를 쓰지 않아요.";
  if (state === "write" && !openApps(p).length) return "";
  return `앱은 '${WAY_LABEL[b.way]}'로 맡았어요. ${state === "redo" ? "명세서를 swBrief에 맞춰 write_dev_spec으로 다시 쓰세요." : b.way === "mine" ? "write_dev_spec으로 명세서를 쓰고 사람의 확인을 받으세요." : "write_dev_spec으로 짧은 명세서를 쓰고 이어서 만드세요."}`;
}
/** get_project에 싣는 모양. 맡긴 것도 물을 것도 없으면 싣지 않는다 */
export function swView(p: P) {
  const b = p.swBrief;
  if (!b) return wayAsked(p) ? { state: "ask" as const, note: "사람이 「앱 맡기기」에서 고를 차례예요. 사용자가 대화에서 말했으면 set_sw_brief로 적으세요." } : null;
  return { way: b.way, label: WAY_LABEL[b.way], state: specState(p), words: b.words, design: b.design, ...(b.fixes?.length ? { fixes: b.fixes.map((f) => f.text) } : {}) };
}

// ── 문지기 ──────────────────────────────────────────────────────────────────

const ASK_FIRST = "사람이 「앱 맡기기」에서 '내 요청대로'와 '알아서' 가운데 하나를 고를 차례예요. 사용자가 대화에서 이미 말했으면 set_sw_brief로 적고, 아니면 화면에서 골라 달라고 한 줄로 알려 주세요.";

/** 앱 카드를 끝내거나 사람에게 넘기려는데 명세서가 없으면 돌려줄 말. 되면 null */
export function doneGate(p: P, cardId: string, turn: string): string | null {
  const card = cardAt(p, cardId);
  if (!card || (turn !== "done" && turn !== "person") || !isAppCard(p, card)) return null;
  if (!p.swBrief) {
    // 이 카드보다 먼저 만든 앱이 있으면 그 앱을 고치는 일이다: 명세서 없이도 그대로 끝낼 수 있다
    const since = screensSince(p);
    if ((since && since < card.createdAt) || cardsOf(p).some((c) => c.id !== card.id && c.turn === "done" && isAppCard(p, c))) return null;
    if (wayAsked(p)) return ASK_FIRST;
  }
  if (!specOf(p)) return `「${card.title}」에 명세서(SPEC.md)가 아직 없어요. write_dev_spec으로 무엇을 만들었는지 짧게 적은 다음 차례를 넘겨 주세요. learningSteps처럼 이 앱에 필요 없는 칸은 비워도 돼요.`;
  if (unconfirmed(p)) return specState(p) === "confirm" ? "사람이 명세서를 확인할 차례예요. 확인하면 이어서 불러요. 카드의 차례는 그대로 두고 이 턴을 마쳐 주세요." : "명세서에 사용자의 요청이 아직 다 들어 있지 않아요. swBrief를 읽고 write_dev_spec을 다시 불러 주세요.";
  return null;
}
/** 새 화면 파일을 쓰려는데 갈래나 명세서 확인이 남았으면 돌려줄 말. 이미 있는 파일과 화면이 아닌 파일은 막지 않는다 */
export function writeGate(p: P, path: string, exists: boolean): string | null {
  if (exists || !isScreenFile(path)) return null;
  if (wayAsked(p)) return `아직 새 화면 파일을 만들 수 없어요. ${ASK_FIRST}`;
  if (!unconfirmed(p)) return null;
  return specState(p) === "confirm" ? "아직 새 화면 파일을 만들 수 없어요. 사용자가 명세서를 확인할 차례예요. '명세서를 확인해 주세요'라고 한 줄로 알리고 이 턴을 마쳐 주세요." : "아직 새 화면 파일을 만들 수 없어요. '내 요청대로' 맡긴 앱이에요. write_dev_spec으로 명세서를 쓰고 사용자의 확인을 받은 뒤에 만들어 주세요.";
}
