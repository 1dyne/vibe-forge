import { answerText, type Board, type CardPrompt, type WorkCard } from "./board";
import type { LocalProject } from "./project-types";

// 되묻지 않기: 사람이 이미 알려 준 것, 정한 것, 맡긴 것("어림으로 해 주세요", "알아서 정해 주세요")을 한곳에 모은다.
//
// 실제 프로젝트에서 본 일: 핀을 확인하라고 준 링크를 여러 번 다시 달라고 했고, "지금은 어림으로"라고 했는데 또 재 달라고 했다.
// 지침에 "다시 묻지 말라"고 적는 것만으로는 막히지 않아서, 여기서 세 가지를 코드로 한다.
//   1) get_project의 맨 앞에 이 기록을 준다(세 길의 AI가 모두 본다). 웹 안의 AI는 매 턴 지침에도 받는다.
//   2) 사람에게 넘기는 작업 카드(update_work_card · set_work_board)가 이 기록과 겹치면 거절한다(askGuard).
//   3) 기록이 새로 생기면, 그 기록으로 답이 되는 열린 질문 카드를 닫는다(closeAnswered).
//
// 이 파일은 계산만 한다(Node 모듈 없음). id와 시각은 부르는 쪽이 준다. 대화 원문은 저장하지 않는다:
// 사람의 말에서 읽어 내는 것은 주소(링크)와 "맡겼다"는 사실뿐이고, 맡긴 말은 정해 둔 문장으로 적는다.

export type KnownKind =
  | "told"      // 사람이 알려 준 사실 (링크, 잰 값, 가진 것)
  | "decided"   // 사람이 정한 것, 또는 맡겨서 달그락이 정하고 알린 것
  | "assume";   // 맡긴 것: 묻지 말고 어림·추천으로 진행하라고 한 것
/** 맡긴 범위. measure=치수·값은 어림으로, choice=고르는 것은 알아서, all=묻지 말고 진행 */
export type AssumeScope = "measure" | "choice" | "all";
export type KnownEntry = { id: string; kind: KnownKind; topic: string; text: string; scope?: AssumeScope; via: "talk" | "card" | "link" | "tool"; at: string };

export const KNOWN_MAX = 60;
export const TOPIC_MAX = 40;
export const TEXT_MAX = 200;
/** 사람에게 한꺼번에 열어 둘 수 있는 질문·요청 카드 수 */
export const OPEN_ASK_MAX = 3;
/** 요청 한 번에 채우게 할 칸 수 */
export const ASK_FIELDS_MAX = 3;
/** 사람에게 보이는 카드 글의 길이: 부탁(ask)과 카드 설명(detail) */
export const ASK_MAX = 240;
export const DETAIL_MAX = 240;
/** 화면에 남는 이름은 짧게: 카드 이름, 요청의 칸 이름, 보기 */
export const TITLE_MAX = 24;
export const LABEL_MAX = 40;
export const SHORT_NAME = `이름은 ${TITLE_MAX}자 이내의 짧은 명사로 적어 주세요(예: '오늘 끝나면 갖게 될 것' → '작업 목표'). 설명은 detail에 적어요`;
export const AUTO_OPTION = { id: "auto", label: "알아서 정해 주세요" } as const;

export const knownOf = (project: Pick<LocalProject, "known">): KnownEntry[] => project.known ?? [];

// ── 같은 이야기인지 ──────────────────────────────────────────────────────────

const STOP = new Set(["그", "이", "저", "것", "수", "등", "및", "좀", "더", "한", "할", "때", "중", "값", "주세요", "알려", "해주세요", "확인", "어떤", "무엇", "어디", "얼마", "있는지", "인지", "the", "a", "of", "to"]);
const PARTICLE = /(으로|에서|에게|까지|부터|이나|이랑|하고|은|는|이|가|을|를|의|에|로|도|만|과|와|요)$/;
const clean = (text: string) => text.toLowerCase().replace(/https?:\/\/\S+/g, " ").replace(/[^0-9a-z가-힣\s]/g, " ").replace(/\s+/g, " ").trim();
/** 주제의 낱말: 조사와 흔한 말을 걷어 낸다 */
export function keywords(text: string): string[] {
  const out: string[] = [];
  for (const raw of clean(text).split(" ")) {
    if (!raw || STOP.has(raw)) continue;
    const word = raw.length > 2 ? raw.replace(PARTICLE, "") : raw;
    if (word && !STOP.has(word) && !out.includes(word)) out.push(word);
  }
  return out;
}
/** 주제(topic)의 낱말이 글(text)에 얼마나 들어 있는가. 둘 이상 들어 있고 절반을 넘으면 같은 이야기로 본다 */
export function aboutSame(topic: string, text: string): boolean {
  const words = keywords(topic);
  if (!words.length) return false;
  const body = clean(text).replace(/\s/g, "");
  const hit = words.filter((w) => body.includes(w));
  if (words.length === 1) return hit.length === 1 && words[0].length >= 3;
  return hit.length >= 2 && hit.length / words.length >= 0.6;
}
const bigrams = (text: string) => { const s = clean(text).replace(/\s/g, ""); const set = new Set<string>(); for (let i = 0; i < s.length - 1; i += 1) set.add(s.slice(i, i + 2)); return set; };
/** 두 글이 거의 같은 물음인가 (글자 두 개씩 겹치는 비율) */
export function nearlySame(a: string, b: string): boolean {
  const x = bigrams(a); const y = bigrams(b);
  if (x.size < 4 || y.size < 4) return clean(a) === clean(b) && clean(a).length > 0;
  let both = 0; for (const g of x) if (y.has(g)) both += 1;
  return both / Math.min(x.size, y.size) >= 0.7;
}

// ── 적기 ────────────────────────────────────────────────────────────────────

export type KnownInput = { kind: KnownKind; topic: string; text: string; scope?: AssumeScope; via?: KnownEntry["via"] };
const clip = (text: string, max: number) => { const t = text.replace(/\s+/g, " ").trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };

/** 기록을 더한다. 같은 종류의 같은 주제는 새 것으로 바꾼다(되풀이해 쌓이지 않게). 맡긴 것은 범위가 같으면 하나만 둔다 */
export function addKnown(list: KnownEntry[], input: KnownInput, id: string, at: string): KnownEntry[] {
  const entry: KnownEntry = { id, kind: input.kind, topic: clip(input.topic, TOPIC_MAX), text: clip(input.text, TEXT_MAX), ...(input.kind === "assume" ? { scope: input.scope ?? "all" } : {}), via: input.via ?? "tool", at };
  if (!entry.topic || !entry.text) return list;
  const same = (e: KnownEntry) => e.kind === entry.kind && (entry.kind === "assume" ? e.scope === entry.scope && (e.topic === entry.topic || isWide(e) && isWide(entry)) : e.topic === entry.topic || e.text === entry.text);
  return [...list.filter((e) => !same(e)), entry].slice(-KNOWN_MAX);
}
export const forgetKnown = (list: KnownEntry[], ids: string[]) => list.filter((e) => !ids.includes(e.id));

/** 주제 없이 통째로 맡긴 것인가("전체", "치수" 같은 넓은 말) */
const WIDE_TOPICS = new Set(["전체", "모두", "치수", "값", "선택", "진행"]);
const isWide = (e: Pick<KnownEntry, "topic">) => WIDE_TOPICS.has(e.topic);

// ── 사람의 말에서 읽기 (화면에서 대화하는 두 길: 웹 안의 AI · 연결 앱) ────────────

const URL_RE = /https?:\/\/[^\s<>"')\]]+/g;
const NOT = /(말고|하지\s?마|하지\s?말|안\s?돼|안\s?됩|싫)/;
const MEASURE = /(어림(으로|잡|값|해)|대충|대략(으로|적)|재지\s?않고|안\s?재고|추정(값|치)?으로|눈대중|임시\s?값)/;
const CHOICE = /(알아서\s?(정해|골라|해)|(네|니|당신|달그락|대장)가\s?(정해|골라)|추천(대로|으로|하는\s?(걸|것)로)|맡길게|맡겨요|맡깁니다)/;
const ALL = /(그냥\s?진행|묻지\s?말고|물어보지\s?말고|질문\s?(없이|그만)|그만\s?(묻|물어))/;
export const ASSUME_TEXT: Record<AssumeScope, string> = {
  measure: "치수와 값은 재지 않고 어림으로 진행해요",
  choice: "고르는 것은 달그락이 알아서 정해요",
  all: "묻지 않고 진행해요"
};
const ASSUME_TOPIC: Record<AssumeScope, string> = { measure: "치수", choice: "선택", all: "진행" };

/** 사람이 입력칸에 쓴 말에서 맡긴 것과 링크를 읽는다. 말의 원문은 남기지 않는다 */
export function readPersonText(text: string): KnownInput[] {
  const out: KnownInput[] = [];
  const said = (re: RegExp) => { const m = re.exec(text); return !!m && !NOT.test(text.slice(m.index + m[0].length, m.index + m[0].length + 10)); };
  const scopes: AssumeScope[] = said(ALL) ? ["all"] : [...(said(MEASURE) ? ["measure" as const] : []), ...(said(CHOICE) ? ["choice" as const] : [])];
  for (const scope of scopes) out.push({ kind: "assume", scope, topic: ASSUME_TOPIC[scope], text: ASSUME_TEXT[scope], via: "talk" });
  for (const url of [...new Set(text.match(URL_RE) ?? [])].slice(0, 5)) out.push({ kind: "told", topic: `사람이 준 링크 ${hostOf(url)}`, text: url.slice(0, TEXT_MAX), via: "link" });
  return out;
}
const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };

// ── 읽기: 저장된 것 + 이미 다른 자리에 있는 것(카드의 답, 참고 링크) ──────────────

/** 기록 전체. 카드에 사람이 준 답과 참고 링크는 따로 저장하지 않고 읽을 때 함께 본다 */
export function knownAll(project: Pick<LocalProject, "known" | "board" | "references">): KnownEntry[] {
  const fromCards: KnownEntry[] = (project.board?.cards ?? []).filter((c) => c.answer && !c.answer.auto && c.answer.choice !== AUTO_OPTION.id).map((c) => ({
    id: `card:${c.id}`, kind: c.prompt && c.prompt.kind !== "request" ? "decided" as const : "told" as const,
    topic: clip(c.title, TOPIC_MAX), text: clip(answerText(c) || "확인했어요", TEXT_MAX), via: "card" as const, at: c.answer!.at
  }));
  const fromLinks: KnownEntry[] = (project.references ?? []).map((r) => ({ id: `ref:${r.id}`, kind: "told" as const, topic: clip(`참고 링크 ${r.title ?? ""}`.trim(), TOPIC_MAX), text: r.url.slice(0, TEXT_MAX), via: "link" as const, at: r.addedAt ?? "" }));
  const stored = knownOf(project);
  const seen = new Set(stored.map((e) => e.text));
  return [...fromLinks.filter((e) => !seen.has(e.text)), ...fromCards, ...stored];
}

export const KNOWN_RULE = "여기 적힌 것은 사람이 이미 알려 줬거나 정했거나 맡긴 것이에요. 다시 묻지 않아요. 맡긴 것(assume)이 있으면 묻지 않고 어림·추천으로 진행하고, 가정한 것을 한 줄로만 알려요.";

/** get_project의 앞머리에 주는 모양. 짧게: 맡긴 것 전부, 정한 것·알려 준 것은 최근 것부터 */
export function knownDigest(project: Pick<LocalProject, "known" | "board" | "references">, max = 12) {
  const all = knownAll(project);
  const line = (e: KnownEntry) => `${e.topic}: ${e.text}`;
  const recent = (kind: KnownKind) => all.filter((e) => e.kind === kind).slice(-max).reverse();
  return {
    rule: KNOWN_RULE,
    assume: all.filter((e) => e.kind === "assume").map((e) => ({ id: e.id, scope: e.scope ?? "all", text: isWide(e) ? e.text : line(e), since: e.at.slice(0, 10) })),
    decided: recent("decided").map(line),
    told: recent("told").map(line),
    ids: Object.fromEntries(knownOf(project).filter((e) => e.kind !== "assume").slice(-max).map((e) => [e.id, e.topic]))
  };
}
/** 웹 안의 AI의 매 턴 지침에 넣는 글(작게). 없으면 빈 글 */
export function knownNote(project: Pick<LocalProject, "known" | "board" | "references">, maxChars = 900): string {
  const d = knownDigest(project, 8);
  const lines = [...d.assume.map((a) => `- 맡김: ${a.text}`), ...d.decided.map((t) => `- 정함: ${t}`), ...d.told.map((t) => `- 알려 줌: ${t}`)];
  if (!lines.length) return "";
  let body = "";
  for (const l of lines) { if (body.length + l.length + 1 > maxChars) break; body += `${l}\n`; }
  return `# 사람이 이미 알려 준 것·정한 것·맡긴 것 (다시 묻지 않는다)\n${body.trimEnd()}`;
}

// ── 사람에게 넘기는 카드의 문지기 ─────────────────────────────────────────────

type AskCheck = { cardId: string; ask: string; prompt?: CardPrompt; reaskReason?: string };
const promptText = (prompt?: CardPrompt) => !prompt ? "" : prompt.kind === "request" ? prompt.fields.map((f) => `${f.label} ${f.hint ?? ""}`).join(" ") : prompt.options.map((o) => o.label).join(" ");
const isLink = (e: Pick<KnownEntry, "text">) => /^https?:\/\//.test(e.text);
/** 링크나 링크로 확인할 수 있는 것(데이터시트·핀 배치)을 달라는 말 */
const ASKS_LINK = /(링크|주소|url|데이터시트|datasheet|핀\s?배치|핀아웃|pinout|판매\s?페이지)[^.?!\n]{0,24}(알려|보내|붙여|주세요|주실|줄래|올려|있나요|있으세요|있을까요)/i;
const MEASURE_ASK = /(재서|재\s?주|재어|측정|실측|치수|길이|너비|폭|높이|두께|지름|무게|몇\s?(mm|cm|g|v|ma)|\bmm\b|캘리퍼스)/i;
/** 사람의 뜻이나 사실을 묻는 카드인가(조립·주문처럼 손으로 하는 일을 맡기는 카드는 아니다) */
export const isQuestionCard = (card: Pick<WorkCard, "turn" | "ask" | "prompt">) => card.turn === "person" && (card.prompt ? card.prompt.kind !== "proposal" : /[?？]|알려\s?주세요|골라\s?주세요|정해\s?주세요|말씀해\s?주세요/.test(card.ask ?? ""));
const measures = (ask: string, prompt?: CardPrompt) => prompt?.kind === "request" ? prompt.fields.some((f) => f.kind === "number") || MEASURE_ASK.test(`${ask} ${promptText(prompt)}`) : !prompt && MEASURE_ASK.test(ask);

/**
 * 사람에게 넘기려는 카드를 받아도 되는지 본다. 안 되면 달그락에게 돌려줄 말(해요체)을, 되면 null을 준다.
 * 제안(proposal: 비용·일정이 걸린 갈림길)은 맡긴 것이 있어도 막지 않는다. reaskReason을 적으면 겹침 검사는 지나간다(한도는 지나가지 않는다).
 */
export function askGuard(project: Pick<LocalProject, "known" | "board" | "references">, check: AskCheck): string | null {
  const cards = project.board?.cards ?? [];
  const own = cards.find((c) => c.id === check.cardId);
  const text = `${check.ask} ${promptText(check.prompt)}`;
  const proposal = check.prompt?.kind === "proposal";
  const why = check.reaskReason?.trim() ?? "";
  // 4) 한꺼번에 묻는 수: 사람은 한 번에 하나를 한다. 열린 질문이 셋이면 더 열지 않는다.
  const open = cards.filter((c) => c.id !== check.cardId && isQuestionCard(c));
  if (!proposal && open.length >= OPEN_ASK_MAX) return `사람에게 물어 둔 것이 이미 ${open.length}개예요(${open.slice(0, 3).map((c) => `「${c.title}」`).join(", ")}). 한 번에 ${OPEN_ASK_MAX}개까지만 물어요. 답을 기다리거나, 추천값으로 정해 진행하고 가정한 것을 한 줄로 알려 주세요.`;
  if (check.prompt?.kind === "request" && check.prompt.fields.length > ASK_FIELDS_MAX) return `한 번에 채우게 하는 칸은 ${ASK_FIELDS_MAX}개까지예요. 설계를 바꾸는 칸만 남기고, 나머지는 어림으로 정해 가정으로 적어 주세요.`;
  if (why.length >= 8) return null;
  const again = " 기록과 다른 것을 물어야 하면 무엇이 다른지 reaskReason에 적어 다시 보내 주세요.";
  // 1) 이미 기록에 있는 것
  const all = knownAll(project);
  const had = all.filter((e) => e.kind !== "assume" && !isLink(e) && e.id !== `card:${check.cardId}`).reverse().find((e) => aboutSame(e.topic, text));
  if (had) return `이미 기록에 있어요 — ${had.topic}: ${had.text}. 다시 묻지 말고 이 값으로 진행해 주세요.${again}`;
  const link = all.filter(isLink).at(-1);
  if (link && ASKS_LINK.test(text)) return `사람이 준 링크가 기록에 있어요 — ${link.text}. 링크나 그 안의 내용을 사람에게 다시 달라고 하지 않아요. 직접 읽고, 읽지 못했으면 다른 공식 자료를 찾고, 그래도 없으면 가정으로 적고 진행해 주세요.${again}`;
  // 2) 맡긴 것
  if (!proposal) {
    const handed = all.filter((e) => e.kind === "assume").reverse().find((e) => isWide(e)
      ? e.scope === "all" ? true : e.scope === "measure" ? measures(check.ask, check.prompt) : check.prompt?.kind === "question" || !check.prompt && !measures(check.ask) && isQuestionCard({ turn: "person", ask: check.ask })
      : aboutSame(e.topic, text));
    if (handed) return `사람이 맡겼어요 — "${isWide(handed) ? handed.text : `${handed.topic}: ${handed.text}`}". 묻지 말고 어림값·추천값으로 진행하고, 무엇을 가정했는지 한 줄로만 알려 주세요(record_known의 decided). 안전이나 돈이 걸려 꼭 사람이 골라야 하면 보기마다 달라지는 것을 적은 제안(proposal)으로 보내 주세요.`;
  }
  // 3) 같은 것을 두 번 묻기
  const asked = own?.answer ? own.history.filter((h) => h.turn === "person" && h.by !== "person").map((h) => h.note) : [];
  if (asked.some((old) => nearlySame(old, check.ask.slice(0, 300)))) return `「${own!.title}」에서 같은 것을 이미 물었고 답을 받았어요: ${clip(answerText(own!) || "확인했어요", 120)}. 한 주제는 한 번만 물어요.${again}`;
  const twin = cards.find((c) => c.id !== check.cardId && c.turn === "person" && c.ask && nearlySame(c.ask, check.ask));
  if (twin) return `같은 것을 「${twin.title}」 카드에서 이미 묻고 있어요. 카드를 하나로 합쳐 주세요.${again}`;
  return null;
}

/** 질문(question)에는 늘 "알아서 정해 주세요"를 붙인다 */
export function withAutoOption(prompt: CardPrompt | undefined): CardPrompt | undefined {
  if (!prompt || prompt.kind !== "question") return prompt;
  if (prompt.options.some((o) => o.id === AUTO_OPTION.id || /알아서|잘 모르겠/.test(o.label))) return prompt;
  return { ...prompt, options: [...prompt.options, { ...AUTO_OPTION }] };
}

// ── 뒤에 생긴 기록으로 답이 된 질문 닫기 ───────────────────────────────────────

/** 새 기록(entry)으로 답이 되는 열린 질문 카드를 달그락 차례로 돌려놓는다. 제안은 닫지 않는다. 닫은 카드의 이름을 함께 준다 */
export function closeAnswered(board: Board, entries: KnownEntry[], now: string): { board: Board; closed: string[] } {
  const closed: string[] = [];
  const cards = board.cards.map((card) => {
    if (card.turn !== "person" || card.prompt?.kind === "proposal" || !isQuestionCard(card)) return card;
    const text = `${card.ask ?? ""} ${promptText(card.prompt)}`;
    const by = entries.find((e) => e.kind === "assume"
      ? isWide(e) ? e.scope === "all" || (e.scope === "measure" ? measures(card.ask ?? "", card.prompt) : card.prompt?.kind === "question" || !measures(card.ask ?? "", card.prompt)) : aboutSame(e.topic, text)
      : aboutSame(e.topic, text));
    if (!by) return card;
    closed.push(card.title);
    const note = by.kind === "assume" ? `맡기셨어요: ${by.text}` : `기록에서 답을 찾았어요 — ${by.topic}: ${by.text}`;
    const next: WorkCard = { ...card, turn: "agent", updatedAt: now, answer: { at: now, note: clip(note, 300), auto: true }, history: [...card.history, { at: now, by: "person" as const, turn: "agent" as const, note: clip(`답: ${note}`, 300) }].slice(-30) };
    delete next.ask; delete next.dispatch;
    return next;
  });
  return closed.length ? { board: { ...board, cards, updatedAt: now }, closed } : { board, closed };
}

/** 사람의 말을 프로젝트에 반영한다: 맡긴 것·링크를 적고, 그걸로 답이 된 질문을 닫는다. 바뀐 것이 없으면 false */
export function notePersonText(p: LocalProject, text: string, newId: () => string, now: string): { added: KnownEntry[]; closed: string[] } {
  const inputs = readPersonText(text);
  if (!inputs.length) return { added: [], closed: [] };
  return applyKnown(p, inputs, newId, now);
}
/** 기록을 더하고 답이 된 질문을 닫는다(도구와 화면이 함께 쓴다) */
export function applyKnown(p: LocalProject, inputs: KnownInput[], newId: () => string, now: string): { added: KnownEntry[]; closed: string[] } {
  let list = knownOf(p);
  const before = new Set(list.map((e) => e.id));
  for (const input of inputs) list = addKnown(list, input, newId(), now);
  const added = list.filter((e) => !before.has(e.id));
  p.known = list;
  if (!p.board || !added.length) return { added, closed: [] };
  const done = closeAnswered(p.board, added, now);
  p.board = done.board;
  return { added, closed: done.closed };
}
