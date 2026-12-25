import { DESIGN_WAIT_LINE } from "./instruction";
import { turnLimits } from "./loop";
import { researchCaps, researchReserveUsd, researchWanted } from "./research";

/**
 * 누르기 전에 보이는 어림: 무거운 턴 하나가 쓸 수 있는 금액의 범위(달러).
 * 위쪽은 서버가 그 턴에 허락하는 가장 큰 금액(턴 상한 + 조수 몫)이라 넘지 않는다. 아래쪽은 그 가운데 보통 드는 만큼의 어림이다
 * (WEB_AI_INSTRUCTION_TYPICAL_MIN_RATIO, 기본 0.3. 고친 흐름을 가짜 모델로 잰 값: scripts/estimate-instruction.mts ONLY=turn).
 * design = 설계 받기·이어서 설계, turn = 보통의 답 한 번(빌드 시작 뒤 조립 가이드 등).
 */
export function turnEstimate(kind: "design" | "turn"): { minUsd: number; maxUsd: number; wait: string } {
  const limits = turnLimits(kind === "design");
  const research = researchWanted() ? researchReserveUsd(researchCaps()) : 0;
  const ratio = Number(process.env.WEB_AI_INSTRUCTION_TYPICAL_MIN_RATIO);
  const low = kind === "design" ? (Number.isFinite(ratio) && ratio > 0 && ratio <= 1 ? ratio : 0.3) : 0.1;
  const round = (usd: number) => Math.round(usd * 1000) / 1000;
  return { minUsd: round(limits.maxUsd * low), maxUsd: round(limits.maxUsd + research), wait: kind === "design" ? DESIGN_WAIT_LINE : "보통 1~3분" };
}

