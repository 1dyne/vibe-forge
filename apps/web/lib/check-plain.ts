import type { RuleCheck } from "./project-types";

// 회로 검사 결과를 사람이 읽는 한 줄로 바꾼다.
// 검사 이름(SUPPLY_RANGE, PIN_COLLISION …)은 달그락과 개발자가 쓰는 것이라 화면에는 '자세히' 안에만 둔다.

const PLAIN: Record<string, { title: string; fail: string }> = {
  SUPPLY_RANGE: { title: "전원 전압", fail: "전원 전압이 쓸 수 있는 범위(3.3~12V)를 벗어났어요." },
  POWER_NET: { title: "전원 선", fail: "전원 선이 아직 없어요." },
  GROUND_NET: { title: "접지(GND) 선", fail: "접지(GND) 선이 아직 없어요." },
  PIN_COLLISION: { title: "핀 겹침", fail: "한 핀을 두 곳에서 쓰고 있어요." },
  ENCLOSURE_WALL: { title: "케이스 벽 두께", fail: "케이스 벽이 너무 얇아요." },
  COMPONENT_REF_UNIQUE: { title: "부품 번호", fail: "같은 번호의 부품이 둘 있어요." },
  SIGNAL_TARGET: { title: "신호선 연결", fail: "없는 부품으로 가는 신호선이 있어요." },
  CAMERA_VOLTAGE_DOMAIN: { title: "카메라 전압", fail: "카메라에 들어가는 전압을 확인해야 해요." },
  FIRMWARE_STRUCTURE: { title: "코드 뼈대", fail: "코드의 뼈대가 완성되지 않았어요." },
  ANALOG_PIN_LABEL: { title: "아날로그 핀 이름", fail: "아날로그 핀 이름이 맞지 않아요." },
  CAMERA_PULSE_STATE: { title: "카메라 셔터 신호", fail: "카메라 셔터 신호의 길이를 맞추지 못했어요." },
  SERVO_PAIR_DIRECTION: { title: "모터 방향", fail: "마주 보는 모터의 도는 방향을 확인해야 해요." },
  SCAD_STRUCTURE: { title: "케이스 도면", fail: "케이스 도면이 완성되지 않았어요." },
  SCAD_DIMENSIONS: { title: "케이스 안쪽 공간", fail: "케이스 치수로는 안쪽 공간이 나오지 않아요." },
  SOLDER_SKILL: { title: "납땜", fail: "납땜이 필요한 부품이 있어요." },
  FIRMWARE_PLATFORM: { title: "코드 종류", fail: "코드 종류를 확인해야 해요." }
};
/** 저울에 카메라 검사가 보이지 않게: 그 부품이 없으면 통과한 검사는 세지 않는다 */
const ONLY_IF: Record<string, RegExp> = { CAMERA_VOLTAGE_DOMAIN: /camera|카메라|ov\d{4}/i, CAMERA_PULSE_STATE: /camera|카메라|ov\d{4}/i, SERVO_PAIR_DIRECTION: /servo|서보/i };

export type PlainCheck = { id: string; verdict: RuleCheck["verdict"]; /** 한 줄 */ line: string; /** '자세히'에만 보이는 원래 글 */ raw: string };

/** 부품 번호(LC1, U1)를 뗀다: "LC1(20kg 로드셀)" → "20kg 로드셀", "HX711 모듈 [AMP1]" → "HX711 모듈" */
const tidy = (text: string) => text.replace(/\s*\[[A-Z]+\d*\]/g, "").replace(/\b[A-Z]{1,5}\d{1,2}\(((?:[^()]|\([^()]*\))*)\)/g, "$1").replace(/\s+/g, " ").trim();
export function plainCheck(check: Pick<RuleCheck, "id" | "verdict" | "message">): PlainCheck {
  const known = PLAIN[check.id.split(":")[0]];
  const first = tidy(check.message).split(/(?<=[.요])\s+/)[0];
  const own = check.id === "SOLDER_SKILL" || (check.verdict === "unknown" && /요\.?$/.test(first));
  const line = !known ? first : check.verdict === "pass" ? `${known.title} 확인` : own ? first : known.fail;
  return { id: check.id, verdict: check.verdict, line: line.replace(/부품 카드에 없어요/, "달그락이 아직 모르는 부품이에요"), raw: check.message };
}
/** 화면에 보일 회로 검사: 고칠 것·확인할 것은 한 줄씩, 통과한 것은 수만 */
export function plainChecks(checks: Array<Pick<RuleCheck, "id" | "verdict" | "message">>, partsText = ""): { open: PlainCheck[]; passed: PlainCheck[] } {
  const all = checks.filter((c) => !c.id.startsWith("wiring:")).filter((c) => { const need = ONLY_IF[c.id]; return !(need && c.verdict === "pass" && !need.test(partsText)); }).map(plainCheck);
  return { open: all.filter((c) => c.verdict !== "pass"), passed: all.filter((c) => c.verdict === "pass") };
}
