import { boardOf, viewBoard } from "./board";
import { progressLines, viewBuildGuide, whereText } from "./build-guide/guide";
import type { GuideConnection } from "./build-guide/types";
import { CREW_NAME } from "./crew-rooms";
import { findCard } from "./parts/catalog";
import { knownNote } from "./known";
import type { LocalProject } from "./project-types";
import { workflowFor } from "./workflow";

// 사람의 말과 함께 넘기는 '지금 상황' 한 장.
//
// 조립하다가 "선 몇 cm로 잘라요?"라고 물으면 그 자리에서 답해야 한다. 예전에는 물음 하나에도 프로젝트 전체(십만 자가 넘는다)를
// 먼저 읽게 했고, 앞 턴에서 하다 만 코드 확인까지 이어 하느라 답이 한참 뒤에 왔다. 지금 단계와 그 단계의 부품·선·확인할 것을
// 서버가 미리 추려 주면 도구를 부르지 않고 답할 수 있다. 여기 없는 것은 도구로 읽는다(쓸 수 있는 도구를 줄이지 않는다).

export const NOW_MAX = 6000;
const COLOR: Record<string, string> = { red: "빨강", black: "검정", yellow: "노랑", green: "초록", blue: "파랑", orange: "주황", white: "흰색", purple: "보라" };
/** 선 한 가닥. 길이가 적혀 있으면(칸 이름에 cut·length가 든 숫자) 함께 적는다 */
const wire = (c: GuideConnection): string => {
  const length = Object.entries(c as unknown as Record<string, unknown>).filter(([key, value]) => /cut|length/i.test(key) && (typeof value === "number" || typeof value === "string")).map(([key, value]) => `${value}${typeof value === "number" ? (/mm/i.test(key) ? "mm" : /cm/i.test(key) ? "cm" : "") : ""}`);
  return `${c.from.partName} ${c.from.label} ↔ ${c.to.partName} ${c.to.label} (${COLOR[c.color] ?? c.color}, ${{ power: "전원", ground: "그라운드", signal: "신호" }[c.netKind]}${length.length ? `, 길이 ${length.join(" · ")}` : ""})`;
};

type Team = Array<{ name: string; card: string | null; doing: string | null; state: "working" | "queued"; minutes: number }>;

/** 회로가 정해진 뒤의 프로젝트에만 있다. 그 전에는 물음마다 설계가 통째로 움직이므로 지금까지처럼 get_project로 읽는다 */
export function nowBrief(project: LocalProject, team: Team = [], options: { known?: boolean } = {}): string | null {
  if (!project.build) return null;
  const lines: string[] = [`프로젝트: ${project.name}${project.oneLiner ? ` · ${project.oneLiner}` : ""} · 단계 ${workflowFor(project).phase}`];
  try {
    const view = viewBuildGuide(project);
    if (view.state === "ready" && view.current) {
      const { step, total, next, stuck } = view.current;
      lines.push(`사람이 지금 하는 단계: ${step.number}/${total}${whereText(step)} 「${step.title}」 · ${step.action}`);
      if (step.lines?.length) lines.push(...step.lines.slice(0, 12).map((l, i) => `  ${i + 1}) ${l}`));
      if (step.parts.length) lines.push(`이 단계의 부품: ${step.parts.map((p) => { const c = project.build!.blueprint.components.find((x) => x.ref === p.ref), size = findCard(c?.catalogId)?.dimensionsMm; return `${p.name}(${p.ref}${size?.length ? `, ${size.join("×")}mm` : ""})`; }).join(", ")}`);
      if (step.connections.length) lines.push("이 단계의 선:", ...step.connections.slice(0, 24).map((c) => `- ${wire(c)}`));
      if (step.tools.length) lines.push(`도구: ${step.tools.join(", ")}`);
      if (step.doneLook) lines.push(`다 됐을 때: ${step.doneLook}`);
      if (step.check) lines.push(`확인: ${step.check.expect} / 다르면: ${step.check.ifNot}`);
      if (step.mistake) lines.push(`흔한 실수: ${step.mistake}`);
      if (step.safety.length) lines.push(`안전: ${step.safety.map((s) => s.line).join(" ")}`);
      if (stuck) lines.push("이 단계에서 막혔다고 알렸어요.");
      if (next) lines.push(`다음 단계: ${next.title}`);
      lines.push(...progressLines(view));
    } else if (view.state === "ready" && view.finished) lines.push("조립 단계를 모두 마쳤어요.");
    else if (view.state === "blocked") lines.push(`조립 순서: ${view.personLine}`);
  } catch { /* 가이드를 읽지 못하면 나머지만 넘긴다 */ }
  const board = viewBoard(boardOf(project));
  if (board.real.now) lines.push(`사람이 하고 있다고 말한 일: ${board.real.now.text}`);
  const mine = board.cards.filter((c) => c.active && c.turn === "person");
  if (mine.length) lines.push(`사람 차례인 카드: ${mine.slice(0, 5).map((c) => `「${c.title}」 ${c.ask ?? ""}`).join(" / ")}`);
  if (team.length) lines.push("지금 뒤에서 일하는 달그락:", ...team.map((t) => `- ${t.name}: 「${t.card ?? "맡은 일"}」 ${t.state === "working" ? `${t.minutes}분째${t.doing ? ` · ${t.doing}` : ""}` : "곧 시작"}`));
  // 대장이 마지막으로 답한 뒤에 끝난 일: 대장이 읽고 사람에게 이어 말한다
  const last = project.messages.findLastIndex((m) => m.role === "assistant" && !m.auto && !m.shared && !m.behind && (m.channel ?? "main") === "main");
  const ended = project.messages.slice(last + 1).filter((m) => m.outcome).slice(-3);
  if (ended.length) lines.push("방금 끝난 맡긴 일:", ...ended.map((m) => `- ${m.outcome}${m.cut ? ` (까닭: ${m.cut})` : ""}: ${m.text.replace(/\s+/g, " ").slice(0, 500)}`));
  // 사람이 하위 달그락에게 직접 한 말. 대장이 모르면 엇갈린 일을 시킨다
  const told = project.messages.slice(last + 1).filter((m) => m.direct && m.role === "user").slice(-3);
  if (told.length) lines.push("사용자가 하위 달그락에게 직접 한 말 (너에게 한 말이 아니다):", ...told.map((m) => `- ${CREW_NAME[m.channel as keyof typeof CREW_NAME] ?? "달그락"}에게: ${m.text.replace(/\s+/g, " ").slice(0, 300)}`));
  // 웹 안의 AI에는 이미 지침의 다른 자리에서 붙는다(prompt.ts known)
  const known = options.known === false ? "" : knownNote(project, 700);
  if (known) lines.push(known);
  const text = lines.join("\n");
  return text.length > NOW_MAX ? `${text.slice(0, NOW_MAX - 1)}…` : text;
}

/** 물음에 먼저 답하게 하는 규칙. 웹 안의 AI는 이 글을 지침의 바뀌는 부분에서 받고, 연결 앱은 같은 뜻의 글을 스스로 넣는다 */
export const ANSWER_FIRST = "사용자의 이번 말에 먼저 답한다. 아래 '지금 상황'과 지난 대화로 답할 수 있으면 도구를 부르지 않고 바로 답한다. 확인해야 정확해지면 지금 아는 쓸모 있는 부분을 먼저 말하고 무엇을 확인하는지 한 줄로 알린 뒤 확인한다. 앞 턴에서 남은 일(컴파일 확인, 코드, 검사)은 이번 말에서 시키지 않았으면 이어 하지 않는다. 설계를 바꾸거나 여기 없는 값이 필요하면 도구를 쓴다. get_project는 only로 필요한 자리만 읽는다.";
