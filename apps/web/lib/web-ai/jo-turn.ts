import { randomUUID } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import { after } from "next/server";
import { openServerJob, pushJobEvent, type HelperJob } from "../helper-relay";
import { JO_RULES, finishSentence, joContext, joHistory, joOf, saveJoAnswer, type JoEntry } from "../jo-chat";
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
import { CREDIT_EXHAUSTED, MIN_BALANCE_USD, USER_LIMIT_TEXT, modelAndPrice, type Denial } from "./server-turn";
import { SpendDenied, noteSpent, reserve, settle } from "./spend-guard";

// 조와의 채팅의 한 턴(웹 안의 AI). 대장의 턴(server-turn.ts)과 같은 잔액·상한·일 흐름을 쓰되 훨씬 작다:
// - 지침은 조의 규칙과 이 프로젝트의 작은 맥락뿐이다(대장의 안내서 6만 자를 보내지 않는다).
// - 도구는 넷뿐이다: 쪽지 적기, 배운 것 적기, 코드 읽기·찾기. 설계·코드를 바꾸는 도구는 주지 않는다.
// - 한 번의 답 길이 상한(WEB_AI_JO_MAX_OUTPUT_TOKENS)은 한글 250자 답과 "배운 것 적기" 도구 입력을 함께 담을 만큼 둔다.
//   700이던 때는 도구를 같이 부른 답이 문장 가운데서 끊겼다(2026-12 사용자 테스트).
// - 지난 대화는 조의 최근 몇 개만, 웹 검색은 없다. 한 턴의 상한도 작다.
// 운영자의 잔액을 쓰므로 사람이 직접 물을 때만 돈다. 낱말의 첫 설명과 그 뒤 걸음은 AI 없이 만든다(lib/jo-chat.ts).

export const JO_TOOLS = ["add_memo", "jo_note_learned", "code_read", "code_search"];
const num = (name: string, fallback: number) => { const v = Number(process.env[name]); return Number.isFinite(v) && v > 0 ? v : fallback; };
export const joLimits = (): TurnLimits => ({ maxToolCalls: num("WEB_AI_JO_MAX_TOOL_CALLS", 3), maxUsd: num("WEB_AI_JO_MAX_USD", 0.05), maxMs: num("WEB_AI_JO_MAX_SECONDS", 60) * 1000, maxTokensPerCall: num("WEB_AI_JO_MAX_OUTPUT_TOKENS", 1600) });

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
    let balanceUsd = credit.balanceUsd;
    try {
      if (result.usd > 0) balanceUsd = (await chargeTurn(input.user.id, result.usd, "웹 안의 AI · 조와의 채팅", result.use, { model: priceModel, projectId: input.project.id }))?.balanceUsd ?? balanceUsd;
    } finally { await settle(ticket, result.usd).catch(() => {}); }
    // 길이 상한에 걸린 답은 문장 가운데서 끊긴다: 끝맺은 문장까지만 보이고 남긴다
    const text = result.stopped === "max_tokens" ? finishSentence(result.text) : result.text.trim();
    if (text && !result.error) await mutateProject(input.project.id, (p) => { if (p.ownerId === input.user.id) p.jo = saveJoAnswer(joOf(p), text, randomUUID(), new Date().toISOString()); }).catch(() => {});
    pushJobEvent(job.id, input.user.id, { type: "usage", usd: result.usd, balanceUsd, stopped: result.stopped });
    if (!text) pushJobEvent(job.id, input.user.id, { type: "error", code: "web_ai_failed", message: "답을 만들다가 멈췄어요. 잠시 후 다시 물어봐 주세요." });
    else pushJobEvent(job.id, input.user.id, { type: "done", text });
  });
  const tracked = run.finally(() => running.delete(job.id));
  running.set(job.id, tracked);
  background(() => tracked);
  return { job };
}
