import { randomUUID } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import { after } from "next/server";
import { openServerJob, pushJobEvent, type HelperJob } from "../helper-relay";
import { JO_RULES, dropUnanswered, finishSentence, joContext, joHistory, joOf, saveJoAnswer, type JoEntry } from "../jo-chat";
import { mutateProject } from "../local-project-store";
import type { LocalProject } from "../project-types";
import type { PublicUser } from "../users";
import { withVault, type Vault } from "../vault";
import { chargeTurn, ensureStartCredit } from "./credit";
import { turnBudget } from "./plan";
import { settleOrphans } from "./recover";
import { emptyTurn, runToolLoop, type TurnLimits, type TurnResult } from "./loop";
import { scriptedModel } from "./model";
import { toolList } from "./prompt";
import { CREDIT_EXHAUSTED, MIN_BALANCE_USD, NO_ANSWER_FREE, USER_LIMIT_TEXT, modelAndPrice, type Denial } from "./server-turn";
import { SpendDenied, noteSpent, recordAlert, reserve, settle } from "./spend-guard";

// 조와의 채팅의 한 턴(웹 안의 AI). 대장의 턴(server-turn.ts)과 같은 잔액·상한·일 흐름을 쓰되 훨씬 작다:
// - 지침은 조의 규칙과 이 프로젝트의 작은 맥락뿐이다(대장의 안내서 6만 자를 보내지 않는다).
// - 도구는 넷뿐이다: 쪽지 적기, 배운 것 적기, 코드 읽기·찾기. 설계·코드를 바꾸는 도구는 주지 않는다.
// - 한 번의 답 길이 상한(WEB_AI_JO_MAX_OUTPUT_TOKENS)은 한글 250자 답과 "배운 것 적기" 도구 입력을 함께 담을 만큼 둔다.
//   700이던 때는 도구를 같이 부른 답이 문장 가운데서 끊겼다(2026-12 사용자 테스트).
// - 지난 대화는 조의 최근 몇 개만, 웹 검색은 없다. 한 턴의 상한도 작다.
// - 한 턴의 금액 상한(WEB_AI_JO_MAX_USD)은 0.15달러다. 0.05이던 때는 조가 "배운 것 적기"를 먼저 부르고 나면 답을 쓸 두 번째 호출의 어림이
//   상한을 넘어, 답 없이 "답을 만들다가 멈췄어요"로 끝나고 돈만 나갔다(2026-12 사용자 테스트: 5번 중 2번). 보통 턴은 0.02~0.05달러다.
// - 상한에 닿으면 도구 없이 답만 쓰는 호출을 한 번 한다(loop.ts wrapUp). 그래도 답이 없으면 사람에게 받지 않고, 답 없는 물음은 기록에서 지운다.
// 운영자의 잔액을 쓰므로 사람이 직접 물을 때만 돈다. 낱말의 첫 설명과 그 뒤 걸음은 AI 없이 만든다(lib/jo-chat.ts).

/** 조에게 한 번 물을 때 보통 드는 금액의 어림(달러). 묻기 전에 화면에 보인다. 2026-12 사용자 테스트의 실제 값(0.021~0.036) */
export const JO_TYPICAL_USD = { minUsd: 0.02, maxUsd: 0.05 };
export const JO_TOOLS = ["add_memo", "jo_note_learned", "code_read", "code_search"];
const num = (name: string, fallback: number) => { const v = Number(process.env[name]); return Number.isFinite(v) && v > 0 ? v : fallback; };
export const joLimits = (): TurnLimits => ({ maxToolCalls: num("WEB_AI_JO_MAX_TOOL_CALLS", 3), maxUsd: num("WEB_AI_JO_MAX_USD", 0.15), maxMs: num("WEB_AI_JO_MAX_SECONDS", 60) * 1000, maxTokensPerCall: num("WEB_AI_JO_MAX_OUTPUT_TOKENS", 1600), wrapTokens: 900 });

export const joSystem = (project: LocalProject, entry: JoEntry | null): Anthropic.TextBlockParam[] => [
  { type: "text", text: JO_RULES },
  { type: "text", text: `${joContext(project, entry)}\n\n프로젝트 ID: ${project.id}${joOf(project).learned.length ? `\n이미 배운 것: ${joOf(project).learned.map((n) => n.title).slice(-12).join(", ")}` : ""}` }
];
export const joTools = () => toolList().filter((t) => JO_TOOLS.includes(t.name)).map(({ cache_control: _c, ...t }) => t as Anthropic.Tool);

function background(task: () => Promise<void>) { try { after(task); } catch { void task(); } }
const running = new Map<string, Promise<void>>();
export const joTurnDone = (jobId: string) => running.get(jobId) ?? Promise.resolve();

export async function startJoTurn(input: { user: PublicUser; vault: Vault; project: LocalProject; entry: JoEntry | null; text: string; dashboardUrl: string }): Promise<{ job: HelperJob } | Denial> {
  let chosen = modelAndPrice({ projectId: input.project.id, projectName: input.project.name, channel: "main", mode: "work" }, "");
  if ("status" in chosen) return chosen;
  // 연습 모드: 대장의 가짜 모델 대신 조의 한 줄 답
  if (chosen.price.source === "mock" && chosen.priceModel === "mock") chosen = { ...chosen, model: scriptedModel([{ text: "[연습 모드] 실제 AI 없이 화면만 보여 드려요.\n더: 이 프로젝트의 핀 보기" }], "mock") };
  await settleOrphans().catch(() => {});
  if (!input.user.credit?.startGrantedAt) await ensureStartCredit(input.user.id);
  // 대장의 턴과 같은 잔액·한도를 본다: 사람이 스스로 정한 이번 달 한도와 프로젝트 한도에 닿았으면 조에게 묻는 것도 멈춘다
  const budget = await turnBudget(input.user.id, input.project.id);
  const credit = budget.credit;
  const denied = (b: typeof budget): Denial | null =>
    b.credit.balanceUsd < MIN_BALANCE_USD() ? { status: 402, code: "credit_exhausted", error: CREDIT_EXHAUSTED, balanceUsd: b.credit.balanceUsd }
      : b.room.leftUsd !== null && b.room.leftUsd < MIN_BALANCE_USD() ? { status: 402, code: "user_limit", error: USER_LIMIT_TEXT[b.room.hit ?? "month"], balanceUsd: b.credit.balanceUsd }
        : null;
  const blocked = denied(budget);
  if (blocked) return blocked;
  const limits = joLimits();
  limits.maxUsd = Math.min(limits.maxUsd, credit.balanceUsd, budget.room.leftUsd ?? Infinity);
  let ticket: string;
  try { ticket = await reserve(input.user.id, chosen.price.source === "mock" ? 0 : limits.maxUsd, new Date(), { maxMs: limits.maxMs, what: "웹 안의 AI · 조와의 채팅", model: chosen.priceModel, projectId: input.project.id }); }
  catch (error) {
    if (error instanceof SpendDenied) return { status: error.code === "spend_cap" ? 503 : 429, code: error.code, error: error.message };
    throw error;
  }
  // 자리를 잡은 뒤 한 번 더 본다(거의 동시에 온 요청이 같은 잔액·한도로 둘 다 지나가지 않게)
  const fresh = await turnBudget(input.user.id, input.project.id);
  const late = denied(fresh);
  if (late) { await settle(ticket, 0).catch(() => {}); return late; }
  limits.maxUsd = Math.min(limits.maxUsd, fresh.credit.balanceUsd, fresh.room.leftUsd ?? Infinity);
  const job = openServerJob({ userId: input.user.id, projectId: input.project.id, channel: "jo", text: input.text });
  const context = { user: input.user, dashboardUrl: input.dashboardUrl, turnProjectId: input.project.id };
  const model = chosen.model; const price = chosen.price; const priceModel = chosen.priceModel;
  // 방금 적은 사람의 말은 user로 따로 가므로 지난 대화에서 뺀다
  const past = joHistory({ ...joOf(input.project), messages: joOf(input.project).messages.slice(0, -1) });
  const history: Anthropic.MessageParam[] = past.map((m) => ({ role: m.role, content: m.text }));
  if (history[0]?.role === "assistant") history.unshift({ role: "user", content: "(조와의 채팅을 열었어요)" });
  const run = withVault(input.vault, async () => {
    let result: TurnResult;
    try {
      result = await runToolLoop({ model, price, context, limits, system: joSystem(input.project, input.entry), tools: joTools(), history, user: input.text,
        onDelta: (text) => pushJobEvent(job.id, input.user.id, { type: "delta", text }),
        onStatus: (text, step) => pushJobEvent(job.id, input.user.id, { type: "status", text, ...(step ? { step } : {}) }),
        onSpend: (usd) => { void noteSpent(ticket, usd).catch(() => {}); } });
    } catch (error) { result = emptyTurn(error); }
    // 길이 상한에 걸린 답은 문장 가운데서 끊긴다: 끝맺은 문장까지만 보이고 남긴다
    const answer = result.finalText || (result.error || result.stopped ? "" : result.text);
    const text = result.error ? "" : result.stopped === "max_tokens" ? finishSentence(answer) : answer.trim();
    // 답이 없는 턴은 사람에게 받지 않는다(운영자가 내고 운영 화면에 남는다)
    const chargeUsd = !text ? 0 : result.wrapped ? Math.min(result.usd, limits.maxUsd) : result.usd;
    const absorbedUsd = Math.max(0, Math.round((result.usd - chargeUsd) * 1_000_000) / 1_000_000);
    let balanceUsd = credit.balanceUsd;
    try {
      if (chargeUsd > 0) balanceUsd = (await chargeTurn(input.user.id, chargeUsd, "웹 안의 AI · 조와의 채팅", result.use, { model: priceModel, projectId: input.project.id }))?.balanceUsd ?? balanceUsd;
    } finally { await settle(ticket, chargeUsd, new Date(), 0, absorbedUsd).catch(() => {}); }
    if (!text && absorbedUsd > 0) void recordAlert("no_answer", `조와의 채팅 · 답 없이 끝난 턴 $${absorbedUsd.toFixed(3)}을 운영자가 냈어요 (${result.error ? "모델 호출 실패" : result.stopped ? `상한: ${result.stopped}` : "빈 답"} · 사용자 ${input.user.id.slice(0, 8)})`).catch(() => {});
    await mutateProject(input.project.id, (p) => {
      if (p.ownerId !== input.user.id) return;
      // 답이 없으면 방금 적은 물음을 기록에서 지운다: 다음 물음에 밀린 답이 한꺼번에 오지 않게 한다(화면에는 다시 묻기로 남는다)
      p.jo = text ? saveJoAnswer(joOf(p), text, randomUUID(), new Date().toISOString(), chargeUsd) : dropUnanswered(joOf(p));
    }).catch(() => {});
    pushJobEvent(job.id, input.user.id, { type: "usage", usd: chargeUsd, balanceUsd, stopped: result.stopped });
    if (!text) pushJobEvent(job.id, input.user.id, { type: "error", code: "web_ai_failed", message: `답을 만들다가 멈췄어요. ${NO_ANSWER_FREE}` });
    else pushJobEvent(job.id, input.user.id, { type: "done", text });
  });
  const tracked = run.finally(() => running.delete(job.id));
  running.set(job.id, tracked);
  background(() => tracked);
  return { job };
}
