import { autoImplied } from "./card-rank";
import type { teamNow } from "./dispatcher";
import { MAX_BACKGROUND, type HelperJob } from "./helper-relay";
import { nowBrief } from "./now-brief";
import type { ChatMessage, LocalProject } from "./project-types";
import { workflowFor } from "./workflow";

// 연결 앱의 한 턴에 함께 넘기는 것: 지난 대화와, 여러 일을 함께 할 때 이 턴이 무엇인지.

/**
 * 지난 대화. 지금 넘기는 말은 따로 가므로 뺀다. 맨 끝만 보면 안 된다:
 * 다시 보내기라 그 말을 새로 적지 않았다면, 끊긴 턴의 답이 그 뒤에 적혀 있을 수 있다.
 * 그 답도 이번 턴의 것이므로 같이 뺀다. 그보다 앞에 있는 같은 말은 지난 대화이니 남긴다.
 */
export function talkedHistory(messages: ChatMessage[], job: Pick<HelperJob, "channel" | "text" | "redoOf" | "askId" | "background" | "talk">, limit: number): ChatMessage[] {
  // 뒤에서 도는 일의 말은 그 방의 기록이다. 대장 자신에게 맡긴 일(대장 방)만 대화와 섞이지 않게 뺀다
  const said = messages.filter((m) => (m.channel ?? "main") === job.channel && !(m.behind && job.channel === "main" && !job.background));
  // 하위 달그락에게 직접 한 말: 하던 일의 답이 그 말보다 뒤에 적혔을 수 있다. 그것까지 알고 답하게 한다
  if (job.talk) return said.filter((m) => !job.talk!.ids.includes(m.id)).slice(-limit);
  const at = job.askId ? said.findIndex((m) => m.id === job.askId) : -1;
  // 앞의 답을 기다리는 동안 사람이 말을 더 보냈을 수 있다: 이 말보다 뒤에 적힌 것 가운데 기록(조가 적은 것)만 남긴다
  if (at >= 0) return [...said.slice(0, at), ...said.slice(at + 1).filter((m) => m.shared)].slice(-limit);
  const asked = said.findLastIndex((m) => m.role === "user" && (m.text === job.text || (job.redoOf != null && m.text === job.redoOf)));
  return (asked >= 0 && asked >= said.length - 2 ? said.slice(0, asked) : said).slice(-limit);
}

/** 여러 일을 함께 하는 연결 앱에게만 싣는 자리. 옛 연결 앱은 모르는 자리라 받지 않는다 */
export function laneFields(project: LocalProject, job: Pick<HelperJob, "channel" | "background" | "card" | "talk">, team: ReturnType<typeof teamNow>): { background?: true; card?: { id: string; title: string }; now?: string; delegate?: true; direct?: true } {
  // 사람이 기다리는 말이다. 카드 하나를 끝까지 하는 턴으로 다루지 않는다
  if (job.talk) return { direct: true };
  if (job.background) return { background: true, ...(job.card ? { card: job.card } : {}) };
  if (job.channel !== "main") return {};
  const now = nowBrief(project, team);
  // 긴 코드 일을 카드로 맡기고 바로 답할 수 있는가
  const delegate = workflowFor(project).phase === "workshop" && (autoImplied(project, MAX_BACKGROUND) || project.board?.auto?.on === true);
  return { ...(now ? { now } : {}), ...(delegate ? { delegate: true as const } : {}) };
}
