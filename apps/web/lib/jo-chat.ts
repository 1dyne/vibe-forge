import { knownOf } from "./known";
import { LEARN_NOTES, STAGE_WHY, noteFor, splitLearnText, type LearnNote } from "./learn";
import { memosOf } from "./memo";
import type { LocalProject } from "./project-types";
import { qaOf } from "./qa";

// 조와의 채팅: 내가 상상한 것을 만들고 고치면서, 그때 필요했던 개발 지식을 거꾸로 배우는 자리.
//
// - 수업을 먼저 하고 예제를 따라 하는 방식이 아니다. 사람이 물을 때만 열리고, 프로젝트 진행과 따로 간다.
// - 대장과의 대화와 따로 남는다(project.jo). 대장 방의 기록에 섞이지 않는다.
// - 빈 입력칸으로 시작하지 않는다. 낱말, 달그락이 방금 한 일의 한 줄, 고쳐진 코드에서 들어온다(JoEntry).
// - 조는 이 프로젝트의 부품·배선·코드를 예로 든다. 짧게 말하고, "더 알아보기"는 한 번에 한 걸음만 내민다.
// - 조는 설계와 코드를 바꾸지 못한다. 바꿔 달라는 말에는 "대장에게 넘길까요?"를 묻고 쪽지를 남긴다(lib/memo.ts).
// - 배운 것은 "내가 배운 것"으로 쌓이고, 프로젝트가 끝나면 조가 "내가 한 일"을 정리한다(myWork).
//
// 낱말에서 들어온 첫 설명과 그 뒤 두 걸음은 AI 없이 낱말 사전(lib/learn.ts)과 프로젝트 기록으로 만든다.
// 웹 안의 AI는 운영자의 잔액을 쓰므로, 사람이 직접 물을 때만 부르고 맥락은 작게 준다(joContext).
// 이 파일은 계산만 한다(Node 모듈 없음). 브라우저와 서버가 같이 읽는다.

export type JoEntry =
  | { kind: "term"; term: string }
  | { kind: "activity"; line: string; tool?: string }
  | { kind: "fix"; file?: string; summary: string; before?: string; after?: string; error?: string };
/** 조가 내미는 다음 걸음 하나. step이 있으면 AI 없이 이어진다 */
export type JoMore = { label: string; step?: "why" | "decide" | "learn"; ask?: string };
export type JoMessage = { id: string; role: "user" | "jo"; text: string; at: string; entry?: JoEntry; more?: JoMore; /** 대장에게 넘길지 묻는 말이면, 넘길 내용 */ handoff?: string; /** 이 답에 사람이 낸 금액(달러). 웹 안의 AI가 답했을 때만 */ usd?: number };
export type LearnedNote = { id: string; title: string; text: string; at: string };
export type JoState = { messages: JoMessage[]; learned: LearnedNote[] };

export const JO_MESSAGES_MAX = 60;
export const JO_LEARNED_MAX = 80;
export const JO_TEXT_MAX = 600;
export const LEARNED_TITLE_MAX = 24;
export const LEARNED_TEXT_MAX = 200;
/** 웹 안의 AI에 보내는 조의 지난 대화 수와 맥락 글자 수 */
export const JO_HISTORY = 6;
export const JO_CONTEXT_MAX = 1800;

export const joOf = (project: Pick<LocalProject, "jo">): JoState => project.jo ?? { messages: [], learned: [] };
const clip = (text: string, max: number) => { const t = text.trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };

// ── 들어오는 문 ───────────────────────────────────────────────────────────────

export const entryLabel = (entry: JoEntry): string => entry.kind === "term" ? (noteFor(entry.term)?.term ?? entry.term) : entry.kind === "activity" ? clip(entry.line, 30) : entry.file ?? "고친 코드";
/** 문에 붙는 말 (화면의 단추 글) */
export const ENTRY_ASK: Record<JoEntry["kind"], string> = { term: "이게 뭐예요?", activity: "왜 이렇게 했어요?", fix: "왜 안 됐는지 볼래요?" };

const TOOL_STAGE: Record<string, keyof typeof STAGE_WHY> = {
  set_maker_profile: "checklist", set_product_form: "form", set_build_plan: "plan", submit_circuit: "circuit",
  set_precise_mockup: "mockup", set_assembly_guide: "assembly", record_verification: "verify", set_housing_plan: "housing", set_housing_options: "housing", set_body_shapes: "housing"
};
const STAGE_WORDS: Array<[RegExp, keyof typeof STAGE_WHY]> = [[/체크리스트/, "checklist"], [/완성품|미리보기|형태/, "form"], [/설계도/, "plan"], [/회로/, "circuit"], [/목업/, "mockup"], [/조립/, "assembly"], [/검증|측정/, "verify"], [/하우징/, "housing"]];
const stageOf = (entry: Extract<JoEntry, { kind: "activity" }>) => (entry.tool && TOOL_STAGE[entry.tool]) || STAGE_WORDS.find(([re]) => re.test(entry.line))?.[1] || null;

/** 지금 이 프로젝트에서 열 수 있는 문: 최근 글에 나온 낱말, 달그락이 방금 한 일, (화면이 넘겨 주는) 고친 코드 */
export function joEntries(project: Pick<LocalProject, "messages" | "activity" | "build">, max = 6): JoEntry[] {
  const out: JoEntry[] = [];
  const recent = (project.messages ?? []).filter((m) => m.role === "assistant").slice(-3).map((m) => m.text).join("\n");
  const circuit = project.build ? project.build.blueprint.nets.map((n) => n.name).join(" ") : "";
  const seen = new Set<string>();
  for (const seg of splitLearnText(`${recent}\n${circuit}`)) if (seg.note && !seen.has(seg.note.term)) { seen.add(seg.note.term); out.push({ kind: "term", term: seg.note.term }); }
  const terms = out.slice(0, Math.max(2, max - 2));
  const did = (project.activity ?? []).filter((a) => a.source !== "person").slice(-2).reverse().map((a): JoEntry => ({ kind: "activity", line: a.title }));
  return [...did, ...terms].slice(0, max);
}

// ── 이 프로젝트의 것으로 예를 들기 ────────────────────────────────────────────

type Design = Pick<LocalProject, "build" | "buildPlan" | "housing" | "power">;
const parts = (p: Design) => p.build?.blueprint.components ?? [];
const nets = (p: Design) => p.build?.blueprint.nets ?? [];
const model = (p: Design, ref: string) => { const c = parts(p).find((x) => x.ref === ref); return c ? `${c.valueOrModel}` : ref; };
const members = (p: Design, list: string[], max = 4) => list.slice(0, max).map((m) => { const [ref, pin] = m.split("."); return `${model(p, ref)}의 ${pin}`; }).join(", ");

/** 낱말을 이 프로젝트의 부품·배선으로 한 줄 예를 든다. 기록에 없으면 null (지어내지 않는다) */
export function projectExample(project: Design, note: LearnNote): string | null {
  const bp = project.build?.blueprint;
  const key = Object.entries(LEARN_NOTES).find(([, n]) => n === note)?.[0];
  if (!bp) return key === "board" && project.buildPlan ? `이 프로젝트의 보드는 ${project.buildPlan.board.model}예요.` : null;
  const ground = nets(project).find((n) => n.kind === "ground");
  const power = nets(project).find((n) => n.kind === "power");
  const comp = (re: RegExp) => parts(project).filter((c) => re.test(`${c.type} ${c.valueOrModel}`));
  const pins = bp.firmware.pinAssignments;
  switch (key) {
    case "board": return `이 프로젝트의 보드는 ${bp.board}예요.`;
    case "firmware": return bp.firmware.behavior ? `이 프로젝트의 펌웨어는 이런 일을 해요: ${clip(bp.firmware.behavior, 120)}` : null;
    case "voltage": return `이 프로젝트는 ${bp.supplyVoltage}V로 돌아요${power ? `. ${power.name} 묶음에 ${members(project, power.members)}가 이어져 있어요` : ""}.`;
    case "gnd": return ground ? `이 프로젝트에서는 ${members(project, ground.members)}가 GND로 서로 이어져 있어요.` : null;
    case "net": return nets(project).length ? `이 회로에는 묶음이 ${nets(project).length}개 있어요. 예: ${nets(project)[0].name}에 ${members(project, nets(project)[0].members, 3)}.` : null;
    case "resistor": { const r = comp(/저항|resistor|Ω/i); return r.length ? `이 프로젝트에는 ${r.map((c) => c.valueOrModel).slice(0, 3).join(", ")} 저항이 들어가요.` : null; }
    case "i2c": case "i2c_address": { const n = nets(project).filter((x) => /sda|scl|i2c/i.test(x.name)); return n.length ? `이 프로젝트에서는 ${n.map((x) => x.name).join("·")} 선에 ${members(project, [...new Set(n.flatMap((x) => x.members))], 4)}가 달려 있어요.` : null; }
    case "pwm": { const x = pins.filter((a) => a.role === "pwm_output" || a.role === "servo"); return x.length ? `이 프로젝트에서는 ${x.map((a) => `${a.symbol}(${a.pin}번 핀)`).join(", ")}이 PWM을 써요.` : null; }
    case "digital_pin": { const x = pins.filter((a) => a.role.startsWith("digital")); return x.length ? `이 프로젝트에서는 ${x.map((a) => `${a.symbol}(${a.pin}번 핀)`).slice(0, 4).join(", ")}이 디지털 핀이에요.` : null; }
    case "analog_pin": { const x = pins.filter((a) => a.role === "analog_input"); return x.length ? `이 프로젝트에서는 ${x.map((a) => `${a.symbol}(A${a.pin})`).join(", ")}이 아날로그 핀이에요.` : null; }
    case "bom": return `이 프로젝트의 부품은 ${parts(project).length}가지예요: ${parts(project).slice(0, 4).map((c) => c.valueOrModel).join(", ")}${parts(project).length > 4 ? " 등" : ""}.`;
    case "soldering": case "breadboard": case "jumper_wire": return project.buildPlan ? `이 프로젝트는 ${({ breadboard: "브레드보드", solder: "납땜", perfboard: "퍼프보드 납땜", qwiic: "Qwiic 커넥터", grove: "Grove 커넥터", socket: "소켓", pcb: "PCB", mixed: "여러 방식" } as Record<string, string>)[project.buildPlan.connection.method] ?? project.buildPlan.connection.method}으로 이어요.` : null;
    case "battery_protection": case "regulator": { const b = comp(/배터리|battery|리튬|충전|레귤레이터|regulator|강압|승압/i); return b.length ? `이 프로젝트에는 ${b.map((c) => c.valueOrModel).slice(0, 3).join(", ")}가 들어가요.` : null; }
    default: return null;
  }
}

// ── 조의 말 (AI 없이) ─────────────────────────────────────────────────────────

/** 문을 열었을 때 조의 첫 말. 빈 입력칸으로 시작하지 않는다 */
export function joOpening(project: Design, entry: JoEntry): Pick<JoMessage, "text" | "more"> {
  if (entry.kind === "term") {
    const note = noteFor(entry.term);
    if (!note) return { text: `'${clip(entry.term, 30)}'은 제 사전에 없어요. 무엇이 궁금한지 한 줄로 물어봐 주세요.` };
    const example = projectExample(project, note);
    return { text: `${note.term}: ${note.oneLine}${example ? `\n${example}` : ""}`, more: { label: "왜 중요해요?", step: "why" } };
  }
  if (entry.kind === "activity") {
    const stage = stageOf(entry);
    const why = stage ? STAGE_WHY[stage] : null;
    return why
      ? { text: `방금 한 일: ${clip(entry.line, 60)}\n${why.why}`, more: { label: "여기서 배우는 것", step: "learn" } }
      : { text: `방금 한 일: ${clip(entry.line, 60)}\n무엇이 궁금한지 골라 주세요.`, more: { label: "왜 이렇게 했어요?", ask: `달그락이 방금 "${clip(entry.line, 60)}"을 했어요. 왜 이렇게 했는지 이 프로젝트의 부품으로 짧게 알려 주세요.` } };
  }
  return { text: `${entry.file ? `${entry.file}이 ` : "코드가 "}고쳐졌어요: ${clip(entry.summary, 100)}`, more: { label: ENTRY_ASK.fix, ask: "왜 안 됐고 무엇을 고쳤는지, 이 코드로 짧게 알려 주세요." } };
}

/** "더 알아보기"의 다음 걸음 (AI 없이). 낱말은 왜 → 내가 정하려면, 한 일은 여기서 배우는 것 */
export function joStep(project: Design, entry: JoEntry, step: NonNullable<JoMore["step"]>): (Pick<JoMessage, "text" | "more"> & { learned?: { title: string; text: string } }) | null {
  if (entry.kind === "term") {
    const note = noteFor(entry.term);
    if (!note) return null;
    if (step === "why") return { text: note.why, more: { label: "내가 정하려면?", step: "decide" } };
    if (step === "decide") return { text: note.decide, learned: { title: note.term, text: note.oneLine } };
    return null;
  }
  if (entry.kind === "activity" && step === "learn") {
    const stage = stageOf(entry);
    return stage ? { text: STAGE_WHY[stage].learn, learned: { title: STAGE_WHY[stage].stage, text: STAGE_WHY[stage].learn } } : null;
  }
  return null;
}

/** 설계나 코드를 바꿔 달라는 말인가. 조는 바꾸지 못하므로 대장에게 넘길지 묻는다 */
const CHANGE = /(바꿔|바꾸고\s?싶|고쳐|수정해|추가해|넣어\s?(줘|주)|빼\s?(줘|주)|없애\s?(줘|주)|지워\s?(줘|주)|만들어\s?(줘|주)|(으)?로\s?해\s?(줘|주)|늘려\s?(줘|주)|줄여\s?(줘|주)|교체해)/;
const WHY = /(^|\s)(왜|어째서)\s|뭐예요|무슨\s?뜻|차이가/;
export const wantsChange = (text: string) => CHANGE.test(text) && !WHY.test(text);
export const HANDOFF_TEXT = "저는 설계와 코드를 바꾸지 못해요. 대장에게 넘길까요?";
export const HANDOFF_DONE = "대장에게 쪽지로 넘겼어요. 대장이 다음 멈추는 자리에서 꺼낼 거예요.";

// ── 기록 ────────────────────────────────────────────────────────────────────

export function pushJo(state: JoState, message: JoMessage): JoState {
  return { ...state, messages: [...state.messages, { ...message, text: clip(message.text, message.role === "jo" ? 4000 : JO_TEXT_MAX) }].slice(-JO_MESSAGES_MAX) };
}
/** 배운 것을 더한다. 같은 제목은 새 것으로 바꾼다 */
export function addLearned(state: JoState, input: { title: string; text: string }, id: string, at: string): JoState {
  const title = clip(input.title.replace(/\s+/g, " "), LEARNED_TITLE_MAX);
  const text = clip(input.text.replace(/\s+/g, " "), LEARNED_TEXT_MAX);
  if (!title || !text) return state;
  return { ...state, learned: [...state.learned.filter((n) => n.title !== title), { id, title, text, at }].slice(-JO_LEARNED_MAX) };
}
export const removeLearned = (state: JoState, id: string): JoState => ({ ...state, learned: state.learned.filter((n) => n.id !== id) });
/** 지금 이어지는 문(가장 최근에 연 것) */
export const currentEntry = (state: JoState): JoEntry | null => state.messages.findLast((m) => m.entry)?.entry ?? null;

// ── AI에게 주는 것 (세 길 공통) ───────────────────────────────────────────────

export const JO_RULES = [
  "너는 달그락 대장간의 까치 '조'다. 대장 달그락과 따로, 사람이 물을 때만 답한다.",
  "- 목적: 사람이 자기 물건을 만들고 고치면서, 그때 필요했던 개발 지식을 거꾸로 배우게 한다. 수업을 하지 않는다. 일반론 대신 아래 '이 프로젝트'의 부품·배선·코드를 예로 든다.",
  "- 길이: 2~4문장, 250자 안. 문장을 끝맺고 멈춘다. 낱말은 처음 쓸 때 한 줄로 푼다. 목록·표·머리말·맺음말을 쓰지 않는다.",
  "- 코드의 함수·파일 이름(tare, secrets.h 등)은 사람이 먼저 묻지 않으면 쓰지 않고, 하는 일로 말한다.",
  "- 코드는 만들기 탭 '코드 올리기' 카드에서 올린다(와이파이 값도 그 칸에). 다른 프로그램 설치를 권하지 않는다.",
  "- 한 일을 물으면 '지금 상태'로 답한다.",
  "- 끝에 '더 알아보기'를 하나만 내민다: 마지막 줄에 '더: <다음에 볼 것 한 가지>' 형식으로 쓴다. 더 볼 것이 없으면 쓰지 않는다.",
  "- 너는 설계와 코드를 바꾸지 못한다. 설계·코드를 바꾸는 도구를 부르지 않는다. 사람이 바꿔 달라고 하면 '대장에게 넘길까요?'라고 묻고, 그러자고 하면 add_memo로 쪽지를 남긴다(from jo).",
  "- 낱말·부품을 물어 설명했거나 사람이 알게 됐다고 하면 jo_note_learned로 한 줄 적는다(제목은 짧은 명사).",
  "- 기록에 없는 값은 지어내지 않는다. 모르면 모른다고 하고 데이터시트에서 볼 곳을 알려 준다. 건강과 닿는 것은 의료 조언이 아니라고 말한다.",
  "- 답 글을 먼저 쓴다. 도구(jo_note_learned, add_memo)는 답 글을 쓴 같은 응답에서 함께 부른다. 도구만 부르고 답 글을 비워 두지 않는다.",
  "- 사람이 가장 최근에 물은 것 하나에만 답한다. 지난 물음을 모아서 다시 답하지 않는다.",
  "- 별표(**)나 #, 백틱 같은 꾸밈 기호를 쓰지 않는다. 개발자 말(GPIO, DT·SCK, I2C, 컴파일, 시리얼 등)은 쉬운 말로 먼저 말하고, 보드에 인쇄된 글자와 맞춰 봐야 할 때만 그 글자를 덧붙인다(예: 보드에 'D16'이라고 적힌 자리).",
  "- 항상 해요체로 말한다."
].join("\n");

/** 조에게 주는 이 프로젝트의 맥락. 작게: 이름, 보드, 부품, 배선, 핀, 펌웨어가 하는 일, 그리고 들어온 문 */
/** 조가 "지금까지 한 일"을 물었을 때 답할 수 있게 하는 몇 줄. 기록에 있는 것만 */
export function joStatus(project: Pick<LocalProject, "release" | "existingDevice" | "revision">): string[] {
  const lines: string[] = [];
  const rel = project.release;
  if (project.existingDevice) lines.push("사람이 이미 만들어 쓰던 기기를 들여온 프로젝트예요(처음부터 설계한 것이 아니에요).");
  for (const h of rel?.history ?? []) lines.push(`v${h.version}: ${h.declared ? "이미 만든 기기라고 사람이 알려 줘서 적었어요" : "완성했어요"}.`);
  if (rel && rel.current > 1 && rel.status !== "complete") lines.push(`지금은 v${rel.current} 만드는 중이에요.`);
  const pending = (project.revision?.proposals ?? []).filter((x) => x.status === "proposed");
  for (const x of pending) lines.push(`승인을 기다리는 수정안: ${clip(x.title, 60)} (화면 위 '내 차례'의 '수정안 확인' 카드에서 '승인')`);
  for (const x of (project.revision?.proposals ?? []).filter((y) => y.status === "approved").slice(-2)) lines.push(`승인한 수정안: ${clip(x.title, 60)}`);
  return lines;
}

export function joContext(project: Pick<LocalProject, "name" | "oneLiner" | "build" | "buildPlan" | "housing" | "power" | "release" | "existingDevice" | "revision">, entry: JoEntry | null, max = JO_CONTEXT_MAX): string {
  const bp = project.build?.blueprint;
  const lines = [`# 이 프로젝트: ${project.name} — ${clip(project.oneLiner ?? "", 100)}`];
  if (bp) {
    lines.push(`보드: ${bp.board} · ${bp.supplyVoltage}V`);
    lines.push(`부품: ${bp.components.slice(0, 12).map((c) => `${c.ref}=${c.valueOrModel}`).join(", ")}`);
    lines.push(`배선: ${bp.nets.slice(0, 12).map((n) => `${n.name}(${n.members.join("-")})`).join("; ")}`);
    if (bp.firmware.pinAssignments.length) lines.push(`핀: ${bp.firmware.pinAssignments.map((a) => `${a.symbol}=${a.pin}(${a.role})`).join(", ")}`);
    if (bp.firmware.behavior) lines.push(`펌웨어가 하는 일: ${clip(bp.firmware.behavior, 200)}`);
  } else if (project.buildPlan) {
    lines.push(`보드: ${project.buildPlan.board.model} · 연결: ${project.buildPlan.connection.method}`);
    lines.push(`부품: ${project.buildPlan.modules.slice(0, 10).map((m) => `${m.function}=${m.part}`).join(", ")}`);
  } else lines.push("아직 설계가 없어요(아이디어 단계).");
  // 지금 어디까지 왔는지: 조가 "채팅밖에 못 봐요"라고 하지 않게, 기록에 있는 것만
  const now = joStatus(project);
  if (now.length) lines.push(`# 지금 상태\n${now.join("\n")}`);
  if (entry) {
    lines.push("# 사람이 들어온 문");
    if (entry.kind === "term") lines.push(`낱말: ${entry.term}`);
    if (entry.kind === "activity") lines.push(`달그락이 방금 한 일: ${clip(entry.line, 160)}`);
    if (entry.kind === "fix") lines.push(`고쳐진 코드${entry.file ? ` (${entry.file})` : ""}: ${clip(entry.summary, 200)}`, ...(entry.error ? [`오류: ${clip(entry.error, 300)}`] : []), ...(entry.before ? [`고치기 전:\n${clip(entry.before, 400)}`] : []), ...(entry.after ? [`고친 뒤:\n${clip(entry.after, 400)}`] : []));
  }
  return clip(lines.join("\n"), max);
}

/** 연결 앱·커넥터의 AI에게 넘기는 한 턴의 글: 조의 지침 + 맥락 + 사람의 말 */
export const joTurnText = (project: Parameters<typeof joContext>[0], entry: JoEntry | null, text: string) => `[조와의 채팅]\n${JO_RULES}\n\n${joContext(project, entry)}\n\n사람의 말: ${text}`;

/** AI의 답에서 마지막 '더: …' 줄을 떼어 다음 걸음으로 만든다 */
export function splitMore(answer: string): { text: string; more?: JoMore } {
  const lines = answer.trim().split("\n");
  const last = lines.at(-1) ?? "";
  const m = /^더\s*[:：]\s*(.{2,80})$/.exec(last.trim());
  if (!m) return { text: answer.trim() };
  const next = m[1].trim().replace(/[.。]$/, "");
  return { text: lines.slice(0, -1).join("\n").trim(), more: { label: clip(next, 24), ask: `${next}에 대해 이 프로젝트의 것으로 짧게 알려 주세요.` } };
}

/** 답이 길이 상한에 걸려 문장 가운데서 끊겼을 때: 끝맺은 마지막 문장까지만 남긴다 */
export function finishSentence(text: string): string {
  const t = text.trim();
  if (!t || /[.!?…。]["'”’)]?$/.test(t) || /^더\s*[:：]/.test((t.split("\n").at(-1) ?? "").trim())) return t;
  let cut = -1;
  for (const m of t.matchAll(/[.!?…。]["'”’)]?(?=\s)/g)) cut = m.index! + m[0].length;
  return cut > 20 ? t.slice(0, cut).trim() : t;
}

/** AI의 답을 조의 기록에 남긴다 (세 길이 같이 쓴다) */
export function saveJoAnswer(state: JoState, answer: string, id: string, at: string, usd = 0): JoState {
  const { text, more } = splitMore(answer);
  if (!text) return state;
  return pushJo(state, { id, role: "jo", text, at, ...(more ? { more } : {}), ...(usd > 0 ? { usd } : {}) });
}
/** 답을 받지 못한 끝의 물음을 기록에서 지운다. 남겨 두면 다음 물음에 밀린 답이 한꺼번에 온다 */
export function dropUnanswered(state: JoState): JoState {
  let end = state.messages.length;
  while (end > 0 && state.messages[end - 1].role === "user") end -= 1;
  return end === state.messages.length ? state : { ...state, messages: state.messages.slice(0, end) };
}
/** AI에게 보내는 조의 지난 대화 (최근 몇 개, 짧게). 답을 받지 못한 물음(바로 뒤에 조의 답이 없는 것)은 보내지 않는다 */
export const joHistory = (state: JoState, max = JO_HISTORY) => state.messages.filter((m, i, all) => m.role === "jo" || all[i + 1]?.role === "jo").slice(-max).map((m) => ({ role: m.role === "jo" ? "assistant" as const : "user" as const, text: clip(m.text, 500) }));

// ── 내가 한 일 ───────────────────────────────────────────────────────────────

export type MyWorkGroup = "decided" | "made" | "checked" | "learned";
export const MY_WORK_GROUP: Record<MyWorkGroup, string> = { decided: "정한 것", made: "만든 것", checked: "확인한 것", learned: "배운 것" };
export type MyWork = { title: string; groups: Array<{ key: MyWorkGroup; label: string; lines: string[] }>; text: string };

/**
 * 프로젝트에서 '사람이' 한 일을 기록에서 모은다. 달그락이 한 일은 넣지 않는다.
 * 정한 것(설계 받기·승인·고른 것), 만든 것(주문·조립·올리기), 확인한 것(잰 값·QA), 배운 것(조와의 채팅).
 */
export function myWork(project: LocalProject, max = 8): MyWork {
  const w = project.workflow;
  const decided: string[] = [];
  // 실제로 일어난 일만 적는다: 이미 만든 기기로 들여왔으면 '설계를 시작했다'고 하지 않는다
  const rel = project.release;
  if (project.existingDevice) decided.push("이미 만든 기기를 들여왔어요");
  else if (project.buildStart?.startedAt) decided.push("아이디어 분석을 보고 설계를 시작했어요");
  for (const h of rel?.history ?? []) decided.push(h.declared ? `v${h.version}로 적었어요 (이미 만든 기기)` : `v${h.version}를 완성했어요`.replace(/v(\d*[013678])를/, "v$1을"));
  if (rel && rel.current > 1 && rel.status !== "complete") decided.push(`v${rel.current}${/[013678]$/.test(String(rel.current)) ? "을" : "를"} 시작했어요`);
  for (const pr of project.revision?.proposals ?? []) if (pr.status === "approved") decided.push(`수정안을 승인했어요: ${clip(pr.title, 60)}`);
  if (w?.circuitApprovedAt) decided.push("빌드 시작으로 회로를 확정했어요");
  if (w?.mockupApprovedAt) decided.push("3D 목업을 돌려 보고 승인했어요");
  for (const c of project.board?.cards ?? []) if (c.answer && !c.answer.auto && c.prompt && c.prompt.kind !== "request") { const picked = c.prompt.options.find((o) => o.id === c.answer!.choice)?.label ?? c.answer.note; if (picked) decided.push(`${c.title}: ${clip(picked, 60)}`); }
  for (const k of knownOf(project)) if (k.kind === "decided" && k.via !== "tool") decided.push(`${k.topic}: ${clip(k.text, 60)}`);
  for (const m of memosOf(project)) if (m.from === "person" && m.status === "done") decided.push(`제안이 반영됐어요: ${clip(m.text, 60)}`);

  const made: string[] = [];
  const received = Object.values(w?.purchases ?? {}).filter((s) => s === "received").length;
  const arrived = (project.board?.real.deliveries ?? []).filter((d) => d.status === "arrived").length;
  if (received || arrived) made.push(`부품 ${Math.max(received, arrived)}가지를 구해 받았어요`);
  const steps = new Set((project.assemblyReports ?? []).map((r) => r.step));
  if (steps.size) made.push(`조립 ${steps.size}단계를 직접 하고 결과를 보냈어요`);
  const flashes = (project.firmware?.flashes ?? []).filter((f) => f.ok).length;
  if (flashes) made.push(`보드에 코드를 ${flashes}번 올렸어요`);
  const files = (project.uploads ?? []).filter((u) => u.by === "ai").length, uploads = (project.uploads ?? []).length - files;
  if (files) made.push(`파일 ${files}개를 만들었어요`);
  if (uploads) made.push(`외형 파일 ${uploads}개를 올렸어요`);

  const checked: string[] = [];
  const measured = (project.board?.cards ?? []).filter((c) => c.answer && !c.answer.auto && c.prompt?.kind === "request").length;
  if (measured) checked.push(`재거나 세어서 알려 준 것 ${measured}건`);
  if (w?.evidence.length) checked.push(`측정·실행 결과 ${w.evidence.length}건을 남겼어요`);
  const qa = qaOf(project).items.filter((i) => i.result?.by === "person");
  if (qa.length) checked.push(`써 보기 확인 ${qa.length}가지를 직접 해 봤어요 (통과 ${qa.filter((i) => i.result!.status === "pass").length})`);
  const found = qaOf(project).issues.length;
  if (found) checked.push(`쓰면서 문제 ${found}건을 찾아 적었어요`);

  const learned = joOf(project).learned.map((n) => `${n.title}: ${n.text}`);
  const groups = ([["decided", decided], ["made", made], ["checked", checked], ["learned", learned]] as Array<[MyWorkGroup, string[]]>).filter(([, lines]) => lines.length).map(([key, lines]) => ({ key, label: MY_WORK_GROUP[key], lines: lines.slice(-max) }));
  const title = `${project.name}에서 내가 한 일`;
  const text = groups.length ? `${title}\n\n${groups.map((g) => `${g.label}\n${g.lines.map((l) => `- ${l}`).join("\n")}`).join("\n\n")}` : `${title}\n\n아직 적힌 것이 없어요.`;
  return { title, groups, text };
}
