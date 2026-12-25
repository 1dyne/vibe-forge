import type { PartCard } from "./catalog";

// 부품이 "무슨 일을 하는 부품인지". 검증 사다리가 카드 id가 아니라 이 종류로 확인 칸을 고른다.
// 새 카드를 더해도 이름·별칭·type·interface만 맞으면 확인 칸이 저절로 붙는다.
// 카드에 kind를 따로 적지 않고 카드에 이미 있는 글자에서 읽는다(카드 수십 장을 다시 손대지 않기 위해서다).

export type PartKind =
  | "loadcell-adc" | "loadcell" | "imu" | "haptic-driver" | "vibration-motor" | "motor-driver" | "stepper-driver" | "servo-driver" | "servo" | "esc"
  | "buck" | "multi-cell-pack" | "mains-supply" | "led-strip" | "camera" | "display" | "tof" | "emg" | "heart" | "flex" | "e-stop";

const RULES: Array<[PartKind, (text: string, card: PartCard) => boolean]> = [
  ["loadcell-adc", (t) => /hx711|nau7802|ads1232|로드셀 앰프|저울 adc/.test(t)],
  ["loadcell", (t) => /load ?cell|로드셀/.test(t) && !/hx711|nau7802|ads1232/.test(t)],
  ["imu", (t, c) => c.type === "sensor" && /\bimu\b|mpu-?6050|bno0\d|icm-?20948|lsm6|자이로|가속도/.test(t)],
  ["haptic-driver", (t) => /drv2605|da7280|햅틱 드라이버/.test(t)],
  ["vibration-motor", (t) => /진동 ?모터|vibration|진동자/.test(t) && !/drv2605|da7280/.test(t)],
  ["stepper-driver", (t) => /a4988|drv8825|tmc2\d|스테퍼 (모터 )?드라이버/.test(t)],
  ["motor-driver", (t) => /tb6612|drv8833|l298|l9110|모터 드라이버/.test(t) && !/a4988|drv8825|스테퍼|스텝/.test(t)],
  ["servo-driver", (t) => /pca9685|서보 드라이버/.test(t)],
  ["servo", (t, c) => c.type === "actuator" && /servo|서보/.test(t) && !/pca9685|서보 드라이버/.test(t)],
  ["esc", (t) => /\besc\b|변속기/.test(t)],
  ["buck", (t, c) => c.type === "power" && /buck|강압|lm2596|ap63\d|mp1584|xl4015/.test(t)],
  ["multi-cell-pack", (t, c) => c.type === "power" && /\b[2-6]s\b|[2-6]셀|7\.4v|11\.1v/.test(t) && !/buck|강압|충전/.test(t)],
  ["mains-supply", (t, c) => c.type === "power" && /어댑터|adapter|27w|smps/.test(t)],
  ["led-strip", (t, c) => c.type === "indicator" && /ws2812|sk6812|neopixel|네오픽셀|led 스트립|매트릭스/.test(t)],
  ["camera", (t) => /camera|카메라|ov2640|ov5640|esp32-cam/.test(t) && !/usb 장치/.test(t)],
  ["display", (_t, c) => c.type === "display"],
  ["tof", (t) => /vl53l|\btof\b/.test(t)],
  ["emg", (t) => /\bemg\b|근전도|myoware/.test(t)],
  ["heart", (t) => /max3010\d|심박|맥박/.test(t)],
  ["flex", (t, c) => c.type === "sensor" && /flex|굽힘/.test(t)],
  ["e-stop", (t) => /비상 ?정지|e-stop|emergency/.test(t)]
];

/** 카드의 이름·별칭·type에서 읽은 부품 종류. 해당이 없으면 빈 배열 */
export function partKinds(card: PartCard | null | undefined): PartKind[] {
  if (!card) return [];
  const text = [card.id, card.model, ...card.aliases].join(" ").toLowerCase();
  return RULES.filter(([, test]) => test(text, card)).map(([kind]) => kind);
}
