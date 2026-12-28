import { randomUUID } from "node:crypto";
import { AUTO_DAILY_LIMIT, askCard, boardOf, callCards, upsertCards } from "./board";
import { autoImplied } from "./card-rank";
import { cardKind, ownerFor } from "./card-owner";
import { sayToCrew, type CrewRoomId } from "./crew-say";
import { callReport, dispatchForUser, helperReady, teamNow } from "./dispatcher";
import { backgroundResting, helperLanes, turnOf } from "./helper-relay";
import { DETAIL_MAX, TITLE_MAX, aboutSame } from "./known";
import { getProject, mutateProject } from "./local-project-store";
import type { AgentId, LocalProject } from "./project-types";
import { unitsOf } from "./units";
import { withHardwareLead, workflowFor } from "./workflow";

// 대장은 사람과 이야기하고, 오래 걸리는 일은 담당 달그락이 뒤에서 한다.
//
// 실제 프로젝트에서 대장이 컴파일이 안 되는 까닭을 한 턴 안에서 5분 넘게 살폈고, 그동안 사람은 아무 답도 받지 못했다.
// 지침에 "맡기라"고 적어도 대장이 도구를 부르면 그대로 붙들린다. 그래서 사람의 말에 답하는 턴에서 코드 쓰기·컴파일·작업 폴더 열기를
// 부르면, 서버가 그 일을 카드로 만들어 담당을 부르고 바로 돌아온다. 넘길 수 없으면(뒤에서 일할 연결 앱이 없음, 사람이 맡기기를 끔,
// 웹 안의 AI, 커넥터) null을 주고, 부른 쪽은 지금까지처럼 대장이 직접 한다. 할 수 있는 일은 줄지 않는다.

/** 사람의 말에 답하는 턴에서 부르면 담당에게 넘기는 도구. 읽기(code_read·code_search)는 대장이 바로 한다 */
export const HANDED_TOOLS = new Set(["code_write", "code_edit", "code_remove", "code_compile"]);

const SAID_MAX = 4000;
export type HandWork = { reason: string; title?: string; owner?: AgentId };

/** 이 턴에서 넘길 수 있는가: 사람의 말에 답하는 연결 앱의 턴이고, 뒤에서 일할 자리가 있다 */
async function canHand(userId: string, project: LocalProject, jobId?: string | null): Promise<boolean> {
  const turn = turnOf(userId, jobId), auto = boardOf(project).auto ?? {}, lanes = helperLanes(userId);
  if (!turn || turn.background || turn.server || turn.channel !== "main" || turn.projectId !== project.id || !lanes) return false;
  if (!(auto.on || autoImplied(project, lanes)) || backgroundResting(userId)) return false;
  if (auto.day === new Date().toISOString().slice(0, 10) && (auto.count ?? 0) >= AUTO_DAILY_LIMIT) return false;
  return helperReady(userId);
}

/** 카드 이름: 무슨 일인지 짧은 명사로 */
export function workTitle(project: Pick<LocalProject, "build">, reason: string): string {
  const what = /설치|라이브러리|보드 ?패키지|\bIDE\b/i.test(reason) ? "컴파일 도구 설치" : /올리|올려|업로드/.test(reason) ? "보드에 올리기" : /포트|시리얼|연결된 보드/.test(reason) ? "보드 연결 확인"
    : /컴파일/.test(reason) ? "펌웨어 컴파일" : cardKind(project, { title: reason }) === "app" ? "앱 코드 고치기" : "펌웨어 고치기";
  const unit = unitsOf(project.build?.blueprint).find((u) => reason.includes(u.name) || reason.includes(`units/${u.id}`))?.name.replace(/\s*\([^)]*\)/g, "");
  return (unit && `${unit} ${what}`.length <= TITLE_MAX ? `${unit} ${what}` : what).slice(0, TITLE_MAX);
}

/** 일을 카드로 만들어 담당을 부르고 바로 돌아온다. 넘기지 못하면 null */
export async function handOff(userId: string, projectId: string, jobId: string | null | undefined, work: HandWork): Promise<{ cardId: string; owner: AgentId; text: string } | null> {
  const project = await getProject(projectId).catch(() => null);
  if (!project || project.ownerId !== userId || !await canHand(userId, project, jobId)) return null;
  const turn = turnOf(userId, jobId)!, team = withHardwareLead(workflowFor(project).activeAgents);
  // 무엇을 바라는지 적지 않았으면 사용자의 말을 그대로 붙인다
  const asked = work.reason.replace(/\s+/g, " ").trim(), reason = asked.includes(":") || asked.length > 40 ? asked : `${asked || "코드 일"} (사용자의 말: ${turn.text.split(/\n+— 달그락이 붙인 맥락 —/)[0].replace(/\s+/g, " ").trim().slice(0, 160)})`, title = (work.title?.trim() || workTitle(project, asked || turn.text)).slice(0, TITLE_MAX);
  const named = work.owner && work.owner !== "chief" ? work.owner : undefined;
  let owner = ownerFor(project, { title, detail: reason, owner: named }, team).owner;
  if (owner === "chief") owner = (["hw", "sw"] as AgentId[]).find((a) => team.includes(a)) ?? "chief";
  if (owner === "chief" || !team.includes(owner)) return null;
  // 사람이 한 말은 줄이지 않고 그대로 넘긴다: 카드 설명(짧게 자른 글)만 보고 일하면 부탁한 것이 빠진다
  const said = turn.text.split(/\n+— 달그락이 붙인 맥락 —/)[0].trim().slice(0, SAID_MAX), words = asked && !said.includes(asked) ? `${said}\n(대장이 덧붙인 말: ${asked})` : said;
  // 한 턴에서 같은 담당을 여러 번 부르면 카드는 한 장이다. 열려 있는 카드에는 정말 같은 일일 때만 얹는다: 장치 이름이 같다고
  // 회로 카드에 펌웨어 일을 얹으면, 담당은 그 회로 카드만 하고 부탁은 사라진다
  const board = boardOf(project), inHand = new Set(teamNow(userId, projectId).map((t) => t.cardId)), kind = cardKind(project, { title, detail: reason });
  const mine = board.cards.find((c) => c.id === turn.handed?.[owner] && c.turn === "agent"), open = board.cards.filter((c) => c.turn === "agent" && c.owner === owner);
  let same = mine ?? open.find((c) => c.id.startsWith("do-") && c.title === title) ?? open.find((c) => kind && cardKind(project, c) === kind && aboutSame(c.title, `${title} ${reason}`));
  // 이미 하고 있는 일이면 새로 한 말을 그 자리에 전한다. 전하지 못하면 카드를 따로 만든다
  if (same && !mine && inHand.has(same.id)) await sayToCrew({ userId, project, agent: owner as CrewRoomId, text: `대장에게 한 말이에요: ${words}`, images: [] }).catch(() => { same = undefined; });
  const cardId = same?.id ?? `do-${randomUUID().slice(0, 8)}`;
  if (!same || !inHand.has(cardId)) {
    await mutateProject(projectId, (p) => {
      if (!same) p.board = upsertCards(boardOf(p), [{ id: cardId, title, detail: reason.slice(0, DETAIL_MAX), owner }], team, "chief");
      p.board = callCards(askCard(boardOf(p), cardId, words), [cardId]);
    });
    await dispatchForUser(userId).catch((error) => console.error("hand off failed", error instanceof Error ? error.message : "unknown"));
  }
  turn.handed = { ...turn.handed, [owner]: cardId };
  const now = (await getProject(projectId)) ?? project;
  return { cardId, owner, text: `이 일은 이 턴에서 하지 않고 넘겼어요. ${await callReport(userId, now, cardId)} 아직 끝난 것이 아니에요. 사용자에게는 누가 맡았는지 한 줄로 알리고, 이번 말에 답한 뒤 지금 할 수 있는 일을 이어서 안내하세요.` };
}

/** 도구 호출을 넘길 일로 바꾼다 */
export function workOf(tool: string, input: unknown): HandWork {
  const args = (input ?? {}) as Record<string, unknown>, path = typeof args.path === "string" ? args.path : "", text = typeof args.note === "string" ? args.note.trim() : "";
  if (tool === "code_compile") return { reason: `펌웨어를 컴파일해 되는지 확인하고, 안 되면 고친다${typeof args.unitId === "string" ? ` (units/${args.unitId})` : ""}` };
  // 코드 원문은 카드에 옮기지 않는다: 화면에 보이는 글이고, 와이파이 비밀번호가 들어 있을 수 있다
  return { reason: `${path || "코드"} ${tool === "code_remove" ? "지우기" : tool === "code_write" ? "쓰기" : "고치기"}${text ? `: ${text}` : ""}` };
}
