// 새 프로젝트 한 벌(아이디어 → 질문 → 분석 → 설계 받기 → 코드 만들기 → 만들며 묻기)의 턴별 비용 어림.
//
// 유료 호출 없이 한다. 바깥 사람이 실제로 돌린 턴의 기록(무드등, 턴마다 걸린 시간과 빠진 금액)에 맞춰
// 턴마다 "모델 호출 수, 호출마다 다시 읽는 공용 앞부분, 내 대화를 쓰고 읽는 토큰, 출력(생각 포함), 웹 검색, 조수"를 놓고
// 실제 값 계산(lib/web-ai/pricing.ts)으로 금액을 낸다. '전'의 금액이 실제로 빠진 금액과 맞게 잡았고(줄 끝에 실제 값을 찍는다),
// '후'는 이번에 바꾼 것(공용 앞부분 읽기는 달그락 몫, 분석 턴에 상태 붙이기와 도구 묶어 부르기, 단순한 것은 조사하지 않기,
// 조수의 상한과 캐시)을 같은 모양에 적용한 어림이다. 실제 모델로 잰 값이 아니다.
// 실제 값은 운영 장부의 턴 표본(spend-guard.ts의 stats)이 쌓이면 화면의 어림이 그것으로 바뀐다.
//
// 실행: npx tsx scripts/replay-new-project.mts            (USD_KRW=1400, 값표는 아래 PRICE)
import { costUsd, type ModelPrice, type TokenUse } from "../apps/web/lib/web-ai/pricing";

const PRICE = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, cacheWrite1h: 8, webSearchPer1k: 10 } as ModelPrice;
const KRW = Number(process.env.USD_KRW ?? 1400);
const PREFIX = 118_000; // 공용 앞부분(도구 목록 + 지침)의 실제 토큰 수(운영 기록)

type Shape = {
  calls: number;            // 대장의 모델 호출 수
  ownWrite: number;         // 내 대화와 도구 결과를 캐시에 쓴 토큰(턴 전체)
  ownReadPerCall: number;   // 호출마다 다시 읽는 내 대화 토큰(평균)
  output: number;           // 출력 토큰(생각 포함)
  searches: number;         // 대장의 웹 검색 수
  tools: number;            // 도구 호출 수
  research?: { input: number; cached: boolean; output: number; searches: number; ok: boolean; paidBy: "user" | "operator" };
  sec: number;
};
type Turn = { name: string; measuredUsd?: number; before: Shape; after: Shape };

const TURNS: Turn[] = [
  { name: "1 아이디어 → 질문 3개", measuredUsd: 0.1668,
    before: { calls: 2, ownWrite: 6000, ownReadPerCall: 2000, output: 4400, searches: 0, tools: 1, sec: 54 },
    after: { calls: 1, ownWrite: 7000, ownReadPerCall: 0, output: 3500, searches: 0, tools: 0, sec: 40 } },
  { name: "2 질문에 답 → 분석", measuredUsd: 2.2004,
    before: { calls: 10, ownWrite: 40_000, ownReadPerCall: 25_000, output: 22_000, searches: 3, tools: 9, sec: 240,
      research: { input: 232_000, cached: false, output: 4000, searches: 8, ok: true, paidBy: "user" } },
    // 무드등은 조사하지 않는다(지침). 상태를 붙여 get_project를 부르지 않고, 저장 도구를 한 번에 부른다
    after: { calls: 4, ownWrite: 26_000, ownReadPerCall: 14_000, output: 15_000, searches: 2, tools: 5, sec: 100 } },
  { name: "3 설계 받기", measuredUsd: 2.3465,
    before: { calls: 25, ownWrite: 130_000, ownReadPerCall: 38_000, output: 33_000, searches: 6, tools: 23, sec: 510 },
    // 도구는 묶어 부른다. 가게 찾기(웹 검색)는 아직 대장의 대화 안에서 한다: 검색 결과가 대화에 남는다
    after: { calls: 14, ownWrite: 95_000, ownReadPerCall: 34_000, output: 30_000, searches: 5, tools: 21, sec: 240 } },
  { name: "4 코드 만들기",
    before: { calls: 8, ownWrite: 40_000, ownReadPerCall: 20_000, output: 16_000, searches: 0, tools: 6, sec: 180 },
    after: { calls: 5, ownWrite: 36_000, ownReadPerCall: 16_000, output: 15_000, searches: 0, tools: 5, sec: 140 } },
  { name: "5 만들며 묻기 6번",
    before: { calls: 12, ownWrite: 24_000, ownReadPerCall: 9000, output: 9000, searches: 0, tools: 6, sec: 240 },
    after: { calls: 9, ownWrite: 24_000, ownReadPerCall: 9000, output: 9000, searches: 0, tools: 3, sec: 200 } }
];
function money(shape: Shape, sharedReads: "operator" | "user", researchFree: boolean, prefix = PREFIX) {
  const chief: TokenUse = { input: 0, output: shape.output, cacheRead: shape.calls * (prefix + shape.ownReadPerCall), cacheWrite: shape.ownWrite, webSearches: shape.searches };
  const all = costUsd(PRICE, chief);
  const prefixUsd = shape.calls * prefix * PRICE.cacheRead / 1e6;
  let user = sharedReads === "operator" ? all - prefixUsd : all, operator = sharedReads === "operator" ? prefixUsd : 0;
  const r = shape.research;
  if (r) {
    const use: TokenUse = r.cached ? { input: 0, output: r.output, cacheRead: Math.round(r.input * 0.75), cacheWrite: Math.round(r.input * 0.25), webSearches: r.searches } : { input: r.input, output: r.output, cacheRead: 0, cacheWrite: 0, webSearches: r.searches };
    const usd = costUsd(PRICE, use);
    if (researchFree && (!r.ok || r.paidBy === "operator")) operator += usd; else user += usd;
  }
  return { user, operator, input: shape.calls * (prefix + shape.ownReadPerCall) + shape.ownWrite + (r?.input ?? 0), cached: shape.calls * (prefix + shape.ownReadPerCall) };
}
const won = (usd: number) => `${Math.round(usd * KRW).toLocaleString("ko-KR")}원`;
const pad = (s: string | number, n: number) => String(s).padEnd(n);
const row = (name: string, shape: Shape, m: { user: number; operator: number; input: number; cached: number }, measured?: number) =>
  `${pad(name, 22)} 호출 ${pad(shape.calls, 3)} 도구 ${pad(shape.tools, 3)} 입력 ${pad(Math.round(m.input / 1000) + "k", 7)} 캐시 ${pad(Math.round(m.cached / 1000) + "k", 7)} 출력 ${pad(Math.round(shape.output / 1000) + "k", 4)} ${pad(shape.sec + "초", 5)} 사용자 $${m.user.toFixed(3)} (${pad(won(m.user), 7)}) 달그락 $${m.operator.toFixed(3)}${measured ? `  실제 $${measured.toFixed(3)}` : ""}`;

let bu = 0, bo = 0, au = 0, ao = 0;
console.log("전 (공용 읽기 사용자 몫, 조사 사용자 몫)");
for (const t of TURNS) { const m = money(t.before, "user", false); bu += m.user; bo += m.operator; console.log(row(t.name, t.before, m, t.measuredUsd)); }
console.log(`합계 사용자 $${bu.toFixed(2)} (${won(bu)}) · 달그락 $${bo.toFixed(2)}\n`);
console.log("후 (공용 읽기 달그락 몫, 실패한 조사와 건강 분야 조사 달그락 몫)");
for (const t of TURNS) { const m = money(t.after, "operator", true); au += m.user; ao += m.operator; console.log(row(t.name, t.after, m)); }
console.log(`합계 사용자 $${au.toFixed(2)} (${won(au)}) · 달그락 $${ao.toFixed(2)} (${won(ao)})`);
console.log(`\n공용 읽기를 사용자 몫으로 두면(WEB_AI_SHARED_READS=user) '후'의 사용자 합계: $${TURNS.reduce((sum, t) => sum + money(t.after, "user", true).user, 0).toFixed(2)}`);
console.log(`호출 수가 줄지 않고 공용 읽기만 달그락 몫이 될 때의 사용자 합계: $${TURNS.reduce((sum, t) => sum + money({ ...t.before, research: undefined }, "operator", true).user, 0).toFixed(2)} (조사 없음)`);
console.log(`화면 어림의 기본값(표본이 쌓이기 전): 분석 $${money(TURNS[1].after, "operator", true).user.toFixed(2)}, 설계 $${money(TURNS[2].after, "operator", true).user.toFixed(2)}, 코드 $${money(TURNS[3].after, "operator", true).user.toFixed(2)}`);
