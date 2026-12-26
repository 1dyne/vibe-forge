// 웹 안의 AI 잔액의 계산부. 계정 기록(users.ts)을 직접 바꾸는 순수 함수만 둔다.
// 저장(직렬화된 쓰기)은 credit.ts가 맡는다. users.ts가 이 파일을 가져다 쓰므로
// 여기서는 users.ts를 가져오지 않는다(서로 물리면 순서 문제가 난다).

export type CreditLine = {
  at: string;
  /** start: 가입 시작 한도, turn: 웹 안의 AI가 답한 한 턴, topup: 더하기(운영자·결제), adjust: 바로잡기,
   *  grant: 요금제의 이번 달 제공분, expire: 지난달 제공분 가운데 남아서 사라진 몫 (plan-core.ts) */
  kind: "start" | "turn" | "topup" | "adjust" | "grant" | "expire";
  /** 무엇에 — 사람이 읽는 짧은 말. 대화 내용·프로젝트 이름은 넣지 않는다(계정 기록은 봉인되지 않는다) */
  what: string;
  /** 바뀐 금액(달러). 쓰면 음수 */
  usd: number;
  /** 이 줄 뒤에 남은 잔액 */
  balanceUsd: number;
  tokens?: { input: number; output: number; cacheRead: number; cacheWrite: number; /** 캐시 쓰기 가운데 1시간 캐시로 쓴 몫(없으면 전부 5분 캐시) */ cacheWrite1h?: number; /** 캐시 쓰기 가운데 모든 사용자에게 같은 앞부분을 쓴 몫과 그 가운데 1시간 몫. 이 몫의 쓰기 값은 운영자가 냈고 이 줄의 금액에는 읽기 값만 들어 있다(pricing.ts sharedUsd) */ sharedWrite?: number; sharedWrite1h?: number; /** 캐시 읽기 가운데 공용 앞부분을 읽은 몫. 이 칸이 있으면 공용 앞부분의 값(읽기·쓰기 전부)은 운영자가 냈다 */ sharedRead?: number; /** 값을 낸 웹 검색 횟수 */ webSearches?: number; /** 읽은 링크 수 */ webFetches?: number };
  /** 이 턴을 답한 모델 이름. 쓴 돈을 나눠 볼 때 값표를 찾는 데 쓴다(예전 줄에는 없다) */
  model?: string;
  /** 이 턴에 조수가 한 사전 조사의 몫. usd와 tokens에 이미 들어 있는 것 가운데 조수가 쓴 만큼이다(조수는 모델이 다를 수 있다) */
  research?: { usd: number; tokens: NonNullable<CreditLine["tokens"]> };
  /** 누가 더했는지 (topup·grant): operator | payment | plan */
  by?: string;
  /** 결제 번호처럼 같은 일을 두 번 넣지 않게 하는 표시(있을 때만) */
  ref?: string;
};

export type AiCredit = { balanceUsd: number; spentUsd: number; startGrantedAt?: string; /** 탈퇴했다가 다시 가입한 계정: 시작 한도를 다시 주지 않았다 */ returning?: boolean; lines: CreditLine[] };

const MAX_LINES = 200;
const round = (usd: number) => Math.round(usd * 1_000_000) / 1_000_000;

export function startCreditUsd(): number {
  const raw = process.env.QA_START_CREDIT_USD ?? process.env.WEB_AI_START_CREDIT_USD;
  const value = raw === undefined || raw.trim() === "" ? 1 : Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : 1;
}

export const creditOf = (record: { credit?: AiCredit }): AiCredit => record.credit ?? { balanceUsd: 0, spentUsd: 0, lines: [] };

function push(record: { credit?: AiCredit }, line: Omit<CreditLine, "at" | "balanceUsd">, at = new Date().toISOString()): CreditLine {
  const credit = creditOf(record);
  // 쓴 돈이 잔액보다 조금 클 수 있다(한 번의 모델 호출이 끝나야 값을 안다). 잔액은 0 아래로 내리지 않고, 넘친 만큼은 줄에 그대로 남긴다.
  const balanceUsd = round(Math.max(0, credit.balanceUsd + line.usd));
  const full: CreditLine = { at, ...line, usd: round(line.usd), balanceUsd };
  record.credit = { ...credit, balanceUsd, spentUsd: round(credit.spentUsd + (line.kind === "turn" ? -line.usd : 0)), lines: [...credit.lines, full].slice(-MAX_LINES) };
  return full;
}

/** 시작 한도를 한 번만 넣는다. 이미 넣었으면 아무것도 하지 않는다 */
export function grantStartCredit(record: { credit?: AiCredit }): CreditLine | null {
  if (record.credit?.startGrantedAt) return null;
  const amount = startCreditUsd();
  const line = push(record, { kind: "start", what: "가입 시작 한도", usd: amount });
  record.credit = { ...creditOf(record), startGrantedAt: line.at };
  return line;
}

/**
 * 다시 가입한 사람: 시작 한도를 넣지 않고 "이미 받음"으로만 적는다. startGrantedAt이 이번 달이라
 * 가입한 달의 무료 제공분도 들어가지 않는다(plan-core.ts의 rollMonth). 다음 달부터는 다른 계정과 같다.
 */
export function denyStartCredit(record: { credit?: AiCredit }, at = new Date().toISOString()): void {
  if (record.credit?.startGrantedAt) return;
  record.credit = { ...creditOf(record), startGrantedAt: at, returning: true };
}

export type SpendExtra = Pick<CreditLine, "model" | "research">;
export const spendLine = (record: { credit?: AiCredit }, usd: number, what: string, tokens?: CreditLine["tokens"], extra?: SpendExtra) => push(record, { kind: "turn", what, usd: -Math.abs(usd), ...(tokens ? { tokens } : {}), ...(extra?.model ? { model: extra.model } : {}), ...(extra?.research ? { research: extra.research } : {}) });
export const topupLine = (record: { credit?: AiCredit }, usd: number, what: string, by: string, ref?: string) => push(record, { kind: usd >= 0 ? "topup" : "adjust", what, usd, by, ...(ref ? { ref } : {}) });
/** 요금제가 넣고 빼는 줄: 이번 달 제공분(grant)과 남아서 사라진 몫(expire). 잔액이 바뀌는 곳은 이 파일의 push 하나다 */
export const planLine = (record: { credit?: AiCredit }, kind: "grant" | "expire", usd: number, what: string, at?: string) => push(record, { kind, what, usd: kind === "grant" ? Math.abs(usd) : -Math.abs(usd), by: "plan" }, at);
