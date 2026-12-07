import { effortOf, type Effort } from "./model";

// 턴의 무게에 따라 모델의 깊이(effort)를 달리 줄 수 있는 자리.
// 기본은 전부 WEB_AI_EFFORT 그대로다. WEB_AI_EFFORT_HEAVY·WEB_AI_EFFORT_LIGHT를 넣었을 때만 달라진다.
//
// - 무거운 턴: 조립 설명서를 만드는 턴, 그리고 설계를 정하는 단계(아이디어·회로·목업)의 작업 턴.
//   부품을 고르고 회로와 하우징을 만드는 때라 깊이 생각하는 편이 낫다.
// - 가벼운 턴: 평가 모드, 그리고 설계가 끝난 뒤(넘겨주기·대장간)의 턴. 조립·측정 문답이 많다.
//
// 대화 중간에 깊이가 바뀌면 그 대화의 메시지 캐시는 한 번 새로 쓰인다(지침과 도구의 캐시는 남는다).

export type TurnWeight = "heavy" | "light";

export function turnWeight(input: { instruction?: boolean; mode: "work" | "evaluate"; phase?: string | null }): TurnWeight {
  if (input.instruction) return "heavy";
  if (input.mode === "evaluate") return "light";
  return input.phase === "handoff" || input.phase === "workshop" ? "light" : "heavy";
}

/** 이 무게의 턴에 쓸 깊이. 따로 정하지 않았으면 undefined(모델 자리가 WEB_AI_EFFORT를 쓴다) */
export function effortForTurn(weight: TurnWeight): Effort | undefined {
  return effortOf(weight === "heavy" ? process.env.WEB_AI_EFFORT_HEAVY : process.env.WEB_AI_EFFORT_LIGHT);
}
