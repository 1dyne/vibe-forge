// 로봇의 가만히 있을 때 계산 두 가지: 관절이 버티는 힘(토크)과 무게중심.
// 계산만 한다(Node 모듈 없음). 가정을 결과와 함께 돌려주고, 숫자는 넣은 값에서만 나온다.
//
// 오늘의 한계: 가만히 서 있는 자세만 본다. 움직일 때의 가속, 충격, 걷기의 균형은 계산하지 않는다.
// 그래서 바퀴 로봇, 로봇 팔, 책상 위 로봇, 상체형까지는 쓸 수 있고, 두 발로 걷는 로봇의 균형은 이 계산으로 확인되지 않는다.

export type JointInput = {
  name: string;
  /** 관절 축에서 짐(끝에 달린 것)의 무게중심까지 수평 거리 */
  armMm: number;
  /** 끝에 달린 것의 무게: 손, 집게, 든 물건, 그 뒤에 달린 관절과 서보 */
  payloadG: number;
  /** 팔(링크) 자체의 무게. 무게중심이 팔의 가운데에 있다고 본다 */
  linkG?: number;
  /** 서보의 정지 토크(쓰는 전압에서). 모르면 null */
  stallKgCm: number | null;
  /** 이 관절을 같이 돌리는 서보의 수 */
  servos?: number;
};
export type Verdict = "pass" | "warn" | "fail" | "unknown";
export type JointResult = { name: string; requiredKgCm: number; availableKgCm: number | null; ratio: number | null; verdict: Verdict; message: string };

/** 여유 기준: 필요한 토크의 2배가 정지 토크 안에 들어와야 넉넉하다고 본다(달그락이 둔 가정). 정지 토크는 멈춰 버티는 한계라서, 그 근처에서는 느리고 뜨거워진다 */
export const TORQUE_MARGIN = 2;
export const JOINT_ASSUMPTIONS = [
  "팔을 옆으로 쭉 뻗은, 가장 힘든 자세로 계산했어요.",
  "가만히 버티는 힘만 봤어요. 빨리 움직이거나 멈출 때 드는 힘, 부딪힘, 마찰은 넣지 않았어요.",
  "팔 자체의 무게는 팔 가운데에 있다고 봤어요.",
  `필요한 힘의 ${TORQUE_MARGIN}배를 서보가 낼 수 있어야 넉넉하다고 봤어요(달그락이 둔 기준).`,
  "서보의 정지 토크는 넣어 준 값을 그대로 썼어요. 전압이 낮으면 토크도 작아져요."
];

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export function jointTorque(j: JointInput): JointResult {
  // kg·cm = (g ÷ 1000) × (mm ÷ 10)
  const requiredKgCm = round((j.payloadG * j.armMm + (j.linkG ?? 0) * j.armMm / 2) / 10000);
  const availableKgCm = j.stallKgCm == null ? null : round(j.stallKgCm * (j.servos ?? 1));
  if (availableKgCm == null) return { name: j.name, requiredKgCm, availableKgCm, ratio: null, verdict: "unknown", message: `${j.name}: 버티려면 ${requiredKgCm}kg·cm가 필요해요. 서보의 정지 토크를 몰라 견주지 못했어요. 정지 토크가 ${round(requiredKgCm * TORQUE_MARGIN)}kg·cm 이상인 서보를 골라요.` };
  if (requiredKgCm === 0) return { name: j.name, requiredKgCm, availableKgCm, ratio: null, verdict: "pass", message: `${j.name}: 걸리는 무게가 없어요.` };
  const ratio = round(availableKgCm / requiredKgCm);
  const verdict: Verdict = ratio >= TORQUE_MARGIN ? "pass" : ratio >= 1 ? "warn" : "fail";
  const tail = verdict === "pass" ? "넉넉해요." : verdict === "warn" ? `버티기는 하지만 빠듯해요. 느리고 뜨거워질 수 있어요. 팔을 짧게 하거나 ${round(requiredKgCm * TORQUE_MARGIN)}kg·cm 이상인 서보로 바꿔요.` : `들지 못해요. 팔을 짧게, 짐을 가볍게 하거나 ${round(requiredKgCm * TORQUE_MARGIN)}kg·cm 이상인 서보로 바꿔요.`;
  return { name: j.name, requiredKgCm, availableKgCm, ratio, verdict, message: `${j.name}: 필요한 힘 ${requiredKgCm}kg·cm, 서보 ${availableKgCm}kg·cm(${ratio}배). ${tail}` };
}

export type MassPoint = { name: string; g: number; xMm: number; yMm: number; /** 바닥에서의 높이. 없으면 넘어지는 각도를 계산하지 않는다 */ zMm?: number };
/** 바닥에 닿는 점들(바퀴, 발, 받침 모서리)을 감싼 네모 */
export type Support = { xMinMm: number; xMaxMm: number; yMinMm: number; yMaxMm: number };
export type BalanceResult = { totalG: number; comMm: { x: number; y: number; z: number | null }; inside: boolean; marginMm: number; tipAngleDeg: number | null; verdict: Verdict; message: string };

export const BALANCE_ASSUMPTIONS = [
  "평평한 바닥에 가만히 서 있을 때만 봤어요. 출발·정지·회전할 때 쏠리는 힘은 넣지 않았어요.",
  "바닥에 닿는 점들을 감싼 네모 안에 무게중심이 있으면 서 있다고 봤어요.",
  "넣어 준 자세 하나만 계산했어요. 팔을 가장 멀리 뻗은 자세로도 한 번 더 계산해요.",
  "가장자리까지 여유가 받침 짧은 변의 10%보다 작거나, 10°보다 덜 기울어도 넘어가면 아슬아슬하다고 봤어요(달그락이 둔 기준)."
];

export function balance(masses: MassPoint[], support: Support): BalanceResult {
  const totalG = masses.reduce((sum, m) => sum + m.g, 0);
  if (totalG <= 0) return { totalG: 0, comMm: { x: 0, y: 0, z: null }, inside: false, marginMm: 0, tipAngleDeg: null, verdict: "unknown", message: "무게가 없어 계산하지 못했어요." };
  const avg = (pick: (m: MassPoint) => number) => masses.reduce((sum, m) => sum + m.g * pick(m), 0) / totalG;
  const x = round(avg((m) => m.xMm), 1);
  const y = round(avg((m) => m.yMm), 1);
  const z = masses.every((m) => m.zMm != null) ? round(avg((m) => m.zMm!), 1) : null;
  const marginMm = round(Math.min(x - support.xMinMm, support.xMaxMm - x, y - support.yMinMm, support.yMaxMm - y), 1);
  const inside = marginMm >= 0;
  const tipAngleDeg = inside && z != null && z > 0 ? round(Math.atan2(marginMm, z) * 180 / Math.PI, 1) : null;
  const shortSide = Math.min(support.xMaxMm - support.xMinMm, support.yMaxMm - support.yMinMm);
  const thin = marginMm < shortSide * 0.1 || (tipAngleDeg != null && tipAngleDeg < 10);
  const verdict: Verdict = !inside ? "fail" : thin ? "warn" : "pass";
  const where = `무게중심은 (${x}, ${y})mm${z != null ? `, 높이 ${z}mm` : ""}예요.`;
  const message = !inside ? `${where} 받침 밖으로 ${Math.abs(marginMm)}mm 나가 있어서 넘어져요. 무거운 것(전지)을 반대쪽 아래로 옮기거나 받침을 넓혀요.`
    : thin ? `${where} 받침 안이지만 가장자리까지 ${marginMm}mm${tipAngleDeg != null ? `, ${tipAngleDeg}°만 기울어도 넘어가요` : ""}. 전지를 아래로 내리거나 받침을 넓혀요.`
    : `${where} 받침 가장자리까지 ${marginMm}mm 여유가 있어요${tipAngleDeg != null ? `(${tipAngleDeg}° 기울 때까지 서 있어요)` : ""}.`;
  return { totalG: round(totalG, 1), comMm: { x, y, z }, inside, marginMm, tipAngleDeg, verdict, message };
}

/** 달그락이 사람에게 솔직하게 말할, 오늘 계산이 닿는 곳 */
export const ROBOT_LIMIT = "달그락의 로봇 계산은 가만히 있을 때의 관절 힘과 무게중심까지예요. 바퀴 로봇, 로봇 팔, 책상 위 로봇, 상체형은 여기서 확인할 수 있어요. 두 발로 걷는 로봇의 균형과 걸음은 아직 확인해 주지 못해요.";
