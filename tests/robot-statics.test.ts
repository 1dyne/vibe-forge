import { describe, expect, it } from "vitest";
import { BALANCE_ASSUMPTIONS, JOINT_ASSUMPTIONS, ROBOT_LIMIT, TORQUE_MARGIN, balance, jointTorque } from "../apps/web/lib/robot-statics";
import { tools as robotTools, GUIDE_SECTION } from "../apps/web/lib/tools/robot-tools";

// 로봇의 가만히 있을 때 계산: 관절이 버티는 힘과 무게중심. 숫자는 손으로 계산한 값과 견준다.

describe("관절 힘", () => {
  it("짐 × 거리 + 팔 무게 × 거리의 절반", () => {
    // 200g을 150mm 끝에, 팔 60g: (200×150 + 60×75) ÷ 10000 = 3.45 kg·cm
    const r = jointTorque({ name: "어깨", armMm: 150, payloadG: 200, linkG: 60, stallKgCm: 8.5 });
    expect(r.requiredKgCm).toBe(3.45);
    expect(r.availableKgCm).toBe(8.5);
    expect(r.ratio).toBe(2.46);
    expect(r.verdict).toBe("pass");
  });
  it("여유가 2배보다 작으면 빠듯, 1배보다 작으면 못 든다", () => {
    expect(jointTorque({ name: "a", armMm: 200, payloadG: 300, stallKgCm: 8.5 })).toMatchObject({ requiredKgCm: 6, verdict: "warn" });
    const fail = jointTorque({ name: "a", armMm: 300, payloadG: 400, stallKgCm: 8.5 });
    expect(fail).toMatchObject({ requiredKgCm: 12, verdict: "fail" });
    expect(fail.message).toContain(`${12 * TORQUE_MARGIN}kg·cm 이상`);
  });
  it("서보 둘이 같이 돌리면 토크를 더한다", () => {
    expect(jointTorque({ name: "a", armMm: 300, payloadG: 400, stallKgCm: 8.5, servos: 2 })).toMatchObject({ availableKgCm: 17, verdict: "warn" });
  });
  it("정지 토크를 모르면 지어내지 않고 필요한 값만 말한다", () => {
    const r = jointTorque({ name: "목", armMm: 50, payloadG: 100, stallKgCm: null });
    expect(r).toMatchObject({ verdict: "unknown", availableKgCm: null, requiredKgCm: 0.5 });
    expect(r.message).toContain("1kg·cm 이상");
  });
});

describe("무게중심", () => {
  const support = { xMinMm: -60, xMaxMm: 60, yMinMm: -50, yMaxMm: 50 };
  it("무게로 평균한 자리", () => {
    const r = balance([{ name: "전지", g: 300, xMm: 0, yMm: 0, zMm: 20 }, { name: "팔", g: 100, xMm: 80, yMm: 0, zMm: 100 }], support);
    expect(r.comMm).toEqual({ x: 20, y: 0, z: 40 });
    expect(r.totalG).toBe(400);
    expect(r.marginMm).toBe(40);
    expect(r.inside).toBe(true);
    // atan(40 ÷ 40) = 45°
    expect(r.tipAngleDeg).toBe(45);
    expect(r.verdict).toBe("pass");
  });
  it("받침 밖이면 넘어진다", () => {
    const r = balance([{ name: "전지", g: 100, xMm: 0, yMm: 0 }, { name: "팔 끝", g: 300, xMm: 120, yMm: 0 }], support);
    expect(r).toMatchObject({ inside: false, verdict: "fail", tipAngleDeg: null });
    expect(r.comMm.x).toBe(90);
    expect(r.message).toContain("30mm 나가");
  });
  it("안쪽이어도 높고 가장자리에 가까우면 아슬아슬하다", () => {
    const r = balance([{ name: "몸", g: 500, xMm: 50, yMm: 0, zMm: 200 }], support);
    expect(r).toMatchObject({ inside: true, marginMm: 10, verdict: "warn" });
    expect(r.tipAngleDeg).toBeLessThan(10);
  });
  it("높이를 안 넣으면 각도는 계산하지 않는다", () => {
    expect(balance([{ name: "몸", g: 500, xMm: 0, yMm: 0 }], support).tipAngleDeg).toBeNull();
  });
});

describe("가정과 한계를 말한다", () => {
  it("가정이 결과와 함께 나간다", () => {
    expect(JOINT_ASSUMPTIONS.join(" ")).toMatch(/가장 힘든 자세/);
    expect(JOINT_ASSUMPTIONS.join(" ")).toMatch(/가만히 버티는 힘만/);
    expect(BALANCE_ASSUMPTIONS.join(" ")).toMatch(/평평한 바닥/);
  });
  it("오늘의 한계: 바퀴·팔·책상 위·상체형까지, 걷는 로봇은 아직", () => {
    for (const word of ["바퀴 로봇", "로봇 팔", "책상 위 로봇", "상체형", "두 발로 걷는"]) expect(ROBOT_LIMIT).toContain(word);
    expect(GUIDE_SECTION).toContain(ROBOT_LIMIT);
    expect(GUIDE_SECTION).toContain("막지 않는다");
    expect(robotTools.map((t) => t.name)).toEqual(["check_robot_statics"]);
  });
});
