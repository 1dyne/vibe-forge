import type { CardPin, PartCard, PinRole } from "./catalog";
import { PI_COMMON_WARNINGS, piHeaderPins } from "./cards-five-projects";

// 사람들이 흔히 만드는 다섯 가지 모양에 쓰는 부품 카드 (2026-12-25 추가).
//   하늘 사진 무드등(주소지정 LED·카메라) · 재활 웨어러블(근전도·심박·굽힘·진동) · 리눅스 컨트롤러(Pi·화면·전원·식힘·키보드)
//   · 이미 만든 저울 고치기 · 움직이는 로봇(서보·스테퍼·BLDC·비상 정지·거리 센서)
//
// 규칙은 docs/부품-카드.md와 같다.
// - 숫자는 sourceUrls의 원문을 2026-12-25에 직접 열어 읽은 것만 넣었다. 못 읽은 칸은 null이고 unverified에 이름을 적었다.
// - Adafruit·SparkFun·Pololu 페이지에서 읽은 값은 warnings에 "제품 판매 페이지 기준"이라고 적었다.
// - 원문을 열지 못한 부품(MG996R, 시리얼 버스 서보, BLDC·ESC, 스테퍼 모터, 비상 정지 스위치, ESP32-CAM 보드, HDMI 모니터)은
//   verifiedAt: null이고 값이 비어 있다. 이름으로 찾을 수 있게만 해 둔 카드다.
// - 국내 판매처(디바이스마트·엘레파츠·네이버 스마트스토어)는 작업한 곳에서 열리지 않았다. 재고와 값은 확인하지 못했다.

const VERIFIED = "2026-12-25";
const RPI_DOCS = "https://raw.githubusercontent.com/raspberrypi/documentation/master/documentation/asciidoc";
const SELLER = "값은 제품 판매 페이지 기준이에요.";
const KR_UNKNOWN = "국내 판매처(디바이스마트·엘레파츠·스마트스토어)에 있는지는 확인하지 못했어요. 같은 규격인지 판매 페이지에서 확인해요.";
const KR_ADAFRUIT = "Adafruit 제품 페이지의 유통사 목록에 디바이스마트가 있어요. 재고는 확인하지 못했어요.";
const NO_ACCESS = "이 카드는 공식 문서를 열지 못해 값이 비어 있어요(2026-12-25). 사기 전에 판매 페이지의 데이터시트에서 전압·전류·핀·치수를 꼭 확인해 주세요.";

type PinExtra = Partial<Pick<CardPin, "aliases" | "physical" | "minV" | "maxV" | "reserved" | "internal">>;
const pin = (name: string, roles: PinRole[], extra: PinExtra = {}): CardPin => ({ name, roles, xMm: null, yMm: null, ...extra });
const fallback = { type: "fallback", ref: null } as const;

const emptyCard = (id: string, model: string, aliases: string[], type: PartCard["type"], compat: string, iface: string[], warnings: string[], extra: Partial<PartCard> = {}): PartCard => ({
  id, model, aliases, type, boardCompatibility: compat, voltageMin: null, voltageMax: null, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null,
  interface: iface, i2cAddresses: [], pins: [], dimensionsMm: null, renderer: fallback, warnings: [...warnings, KR_UNKNOWN, NO_ACCESS], sourceUrls: [], verifiedAt: null, ...extra
});

// ── 주소지정 LED ───────────────────────────────────────────────────────
const LED_PINS = (): CardPin[] => [pin("5V", ["power_in"], { aliases: ["+5V", "VCC", "VDD", "+"], maxV: 6 }), pin("GND", ["ground"], { aliases: ["-"] }), pin("DIN", ["gpio"], { aliases: ["DI", "DATA", "IN"] }), pin("DOUT", ["signal"], { aliases: ["DO", "OUT"] })];
const LED_COMMON = [
  "전원은 5V예요. 6V를 넘기면 안 되고, +와 −를 거꾸로 꽂으면 망가져요(역전압 보호 없음).",
  "보드의 5V 핀으로는 몇 개만 켤 수 있어요. LED 전원은 5V 어댑터에서 따로 주고, GND는 보드와 꼭 같이 묶어요.",
  "3.3V 보드의 신호는 5V LED에서 불안정할 수 있어요. 깜빡이거나 색이 틀리면 5V로 올려 주는 레벨 시프터(74AHCT125 등)를 써요.",
  "신호 타이밍(800kHz)이 빠듯해요. NeoPixel·FastLED 같은 전용 라이브러리를 써요.",
  "색을 섞어 켜면 보통 최대 전류의 1/3~1/2쯤 써요. 전원은 최대값으로 준비하고, 코드에서 밝기를 낮추면 여유가 생겨요.",
  "WS2812B나 SK6812가 들어 있어요. 핀과 색 순서, 신호 방식은 같아요."
];
const strip = (id: string, perM: number, productNo: number, maxMaPerM: number, calc: boolean, widthMm: number, segMm: number | null, connector: string | null): PartCard => ({
  id, model: `WS2812B/SK6812 주소지정 LED 스트립 ${perM}구/m (Adafruit NeoPixel, 1m 기준)`,
  aliases: [`LED 스트립 ${perM}`, `네오픽셀 스트립 ${perM}`, `NeoPixel strip ${perM}`, `WS2812B ${perM}`, `SK6812 ${perM}`, ...(perM === 60 ? ["LED 스트립", "네오픽셀 스트립", "WS2812B 스트립", "SK6812 스트립", "주소지정 LED 스트립", "LED 띠", "RGB 스트립"] : [])],
  type: "indicator", boardCompatibility: `디지털 출력 1개 · 5V 전원 따로 · 1m에 ${perM}구`,
  voltageMin: null, voltageMax: 6, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: maxMaPerM, interface: ["단선 디지털(DIN)"], i2cAddresses: [],
  pins: LED_PINS(), dimensionsMm: [1000, widthMm, 4], renderer: fallback,
  warnings: [
    `LED 하나가 흰색 최대 밝기에서 60mA예요. 1m(${perM}구)면 최대 약 ${(maxMaPerM / 1000).toFixed(1)}A예요${calc ? "(60mA × 개수로 계산한 값)" : ""}. 길이가 다르면 개수로 다시 계산해요.`,
    ...LED_COMMON,
    segMm ? `LED 사이 간격은 ${segMm}mm예요. 간격이 넓을수록 점이 따로 보여서, 덮개(확산판)를 더 멀리 둬야 고르게 번져요.` : "LED 사이 간격은 판매 페이지에서 읽지 못했어요.",
    `폭 ${widthMm}mm, 두께 4mm(방수 덮개 포함)예요.${connector ? ` 커넥터는 ${connector}예요.` : " 커넥터 종류는 판매 페이지에서 읽지 못했어요."}`,
    SELLER, KR_UNKNOWN
  ],
  unverified: ["최소 동작 전압", "신호 HIGH로 읽는 최소 전압", ...(segMm ? [] : ["LED 간격"]), ...(connector ? [] : ["커넥터 종류"])],
  sourceUrls: [`https://www.adafruit.com/product/${productNo}`], verifiedAt: VERIFIED
});

// ── 5V 어댑터 ──────────────────────────────────────────────────────────
const psu5v = (id: string, amps: number, productNo: number, size: [number, number, number] | null): PartCard => ({
  id, model: `5V ${amps}A 어댑터 (Adafruit ${productNo}, DC 플러그 5.5/2.1mm)`,
  aliases: [`5V ${amps}A 어댑터`, `5V ${amps}A 전원`, `5V ${amps}A`, ...(amps === 4 ? ["5V 어댑터", "5V 전원", "LED 전원", "SMPS 5V", "5V 전원 공급기"] : [])],
  type: "power", boardCompatibility: `5V 최대 ${amps}A · LED 스트립·서보 전원 · 플러그 가운데가 +`,
  voltageMin: 5, voltageMax: 5, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: amps * 1000, interface: ["전원"], i2cAddresses: [],
  pins: [pin("+", ["passive"], { aliases: ["5V", "OUT+", "V+"] }), pin("-", ["ground"], { aliases: ["GND", "OUT-"] })], dimensionsMm: size, renderer: fallback,
  warnings: [
    `5V를 최대 ${amps}A까지 줘요. 쓰는 전류 합계가 이 값의 80%를 넘지 않게 잡아요.`,
    "플러그는 바깥 5.5mm, 안 2.1mm이고 가운데가 +예요. 전선으로 받으려면 DC 잭-나사 단자 어댑터를 써요.",
    "입력은 110~220V 교류예요. 어댑터 쪽은 열지 않고, 5V 쪽만 배선해요.",
    "전류가 큰 5V 선은 굵은 전선으로 짧게 이어요. 얇은 점퍼선은 뜨거워져요.",
    "KC 인증 표시가 있는 국내 판매 어댑터를 쓰는 게 좋아요. 이 카드의 숫자는 Adafruit 제품 기준이에요.",
    SELLER, KR_UNKNOWN
  ],
  unverified: ["무부하 전압", "리플", ...(size ? [] : ["치수"])],
  sourceUrls: [`https://www.adafruit.com/product/${productNo}`], verifiedAt: VERIFIED
});

// ── 스테퍼 드라이버 (Pololu 캐리어) ─────────────────────────────────────
const STEPPER_COMMON = [
  "모터 전원이 켜진 채로 모터 선을 꽂거나 빼면 드라이버가 망가져요. 꼭 전원을 끄고 해요.",
  "전류 한도는 기판의 가변저항으로 맞춰요. 맞추지 않고 켜면 모터나 드라이버가 뜨거워져요.",
  "모터 전원 가까이에 큰 콘덴서(47µF 이상)를 달아요. 전원을 꽂을 때 튀는 전압이 드라이버를 망가뜨릴 수 있어요(Pololu 경고).",
  "드라이버가 손을 델 만큼 뜨거워질 수 있어요.",
  SELLER, KR_UNKNOWN
];

export const BASIC_SHAPE_CARDS: PartCard[] = [
  // ── 하늘 사진 무드등 ──────────────────────────────────────────────────
  strip("neopixel-strip-30", 30, 1376, 1800, true, 12.5, 33, null),
  strip("neopixel-strip-60", 60, 1138, 3500, false, 12.5, 16.7, "JST SM"),
  strip("neopixel-strip-144", 144, 1506, 7000, false, 15, null, "JST SM 3핀"),
  {
    id: "sk6812-rgbw-strip-60", model: "SK6812 RGBW 주소지정 LED 스트립 60구/m (Adafruit 2842, 1m 기준)",
    aliases: ["RGBW 스트립", "SK6812 RGBW", "네오픽셀 RGBW", "NeoPixel RGBW", "흰색 포함 LED 스트립", "RGBW LED 띠"], type: "indicator",
    boardCompatibility: "디지털 출력 1개 · 5V 전원 따로 · 흰색 LED가 따로 있어 조명 색이 자연스러움",
    voltageMin: null, voltageMax: 6, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 4800, interface: ["단선 디지털(DIN)"], i2cAddresses: [],
    pins: LED_PINS(), dimensionsMm: [1000, 12.6, 4.2], renderer: fallback,
    warnings: [
      "LED 하나가 네 색을 다 켜면 최대 80mA예요. 1m(60구)면 최대 약 4.8A예요(80mA × 60으로 계산한 값).",
      "빨강·초록·파랑에 흰색이 하나 더 있어요. 코드에서 RGBW 방식으로 설정해야 색이 맞아요(RGB 설정으로는 색이 밀려요).",
      ...LED_COMMON.slice(0, 5),
      "1.7cm마다 자를 수 있어요. 폭 약 12.6mm, 두께 약 4.2mm예요.",
      SELLER, KR_UNKNOWN
    ],
    unverified: ["최소 동작 전압", "신호 HIGH로 읽는 최소 전압"],
    sourceUrls: ["https://www.adafruit.com/product/2842"], verifiedAt: VERIFIED
  },
  {
    id: "neopixel-matrix-8x8", model: "WS2812B/SK6812 LED 매트릭스 8×8 (Adafruit NeoMatrix 1487)",
    aliases: ["LED 매트릭스", "LED 매트릭스 8x8", "네오픽셀 매트릭스", "NeoMatrix", "WS2812B 매트릭스", "8x8 매트릭스", "LED 패널 8x8"], type: "indicator",
    boardCompatibility: "디지털 출력 1개 · 5V 전원 따로 · 64구",
    voltageMin: 5, voltageMax: 5, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 3500, interface: ["단선 디지털(DIN)"], i2cAddresses: [],
    pins: LED_PINS().map((p) => p.name === "5V" ? pin("5V", ["power_in"], { aliases: ["+5V", "VCC", "+"] }) : p), dimensionsMm: [71.17, 71.17, 3.28], renderer: fallback,
    warnings: [
      "64구가 모두 흰색 최대 밝기면 약 3.5A예요(하나에 최대 60mA). 보통은 1~2A쯤 써요.",
      ...LED_COMMON.slice(1),
      "DOUT으로 다음 판을 이어 붙일 수 있어요. 판마다 전원을 따로 넣어 줘요.",
      "71.17 × 71.17 × 3.28mm, 24.21g이에요.",
      SELLER, KR_ADAFRUIT
    ],
    unverified: ["견디는 최대 전압(5V로 쓰는 것만 확인)", "신호 HIGH로 읽는 최소 전압"],
    sourceUrls: ["https://www.adafruit.com/product/1487"], verifiedAt: VERIFIED
  },
  {
    id: "neopixel-matrix-16x16-flex", model: "WS2812B/SK6812 휘는 LED 매트릭스 16×16 (Adafruit 2547)",
    aliases: ["LED 매트릭스 16x16", "휘는 LED 매트릭스", "플렉시블 매트릭스", "16x16 매트릭스", "LED 패널 16x16", "256 LED 패널"], type: "indicator",
    boardCompatibility: "디지털 출력 1개 · 5V 큰 전원 따로 · 256구 · 자를 수 없음",
    voltageMin: 5, voltageMax: 5, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 15360, interface: ["단선 디지털(DIN)"], i2cAddresses: [],
    pins: LED_PINS().map((p) => p.name === "5V" ? pin("5V", ["power_in"], { aliases: ["+5V", "VCC", "+"] }) : p), dimensionsMm: [160, 160, 2], renderer: fallback,
    warnings: [
      "256구가 모두 흰색 최대 밝기면 15A를 넘어요(60mA × 256). 판매 페이지는 5A 아래로 쓰라고 해요. 코드에서 밝기를 꼭 낮춰요.",
      ...LED_COMMON.slice(1),
      "이 판은 자를 수 없어요. 160 × 160 × 2mm예요.",
      SELLER, KR_UNKNOWN
    ],
    unverified: ["견디는 최대 전압(5V로 쓰는 것만 확인)", "신호 HIGH로 읽는 최소 전압"],
    sourceUrls: ["https://www.adafruit.com/product/2547"], verifiedAt: VERIFIED
  },
  psu5v("psu-5v-2a", 2, 276, null),
  psu5v("psu-5v-4a", 4, 1466, [91.5, 45.5, 30.2]),
  psu5v("psu-5v-10a", 10, 658, [140, 60, 33]),
  {
    id: "dc-jack-screw-terminal", model: "DC 잭-나사 단자 어댑터 2.1mm (Adafruit 368)", aliases: ["DC 잭 어댑터", "DC 잭 나사 단자", "DC 잭 터미널", "배럴 잭 어댑터", "DC 전원 잭"], type: "passive",
    boardCompatibility: "2.1mm DC 플러그를 전선 두 가닥으로 바꿈", voltageMin: null, voltageMax: null, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["전원"], i2cAddresses: [],
    pins: [pin("+", ["passive"]), pin("-", ["passive"], { aliases: ["GND"] })], dimensionsMm: null, renderer: fallback,
    warnings: ["+/− 표시는 플러그 가운데가 +인 어댑터 기준이에요. 처음 쓸 때 멀티미터로 극성을 확인해요.", "견디는 전류는 판매 페이지에서 읽지 못했어요. 5A를 넘기는 LED 전원은 굵은 전선을 직접 이어요.", SELLER, KR_ADAFRUIT],
    unverified: ["허용 전류", "허용 전압", "치수"],
    sourceUrls: ["https://www.adafruit.com/product/368"], verifiedAt: VERIFIED
  },
  emptyCard("esp32-cam-ai-thinker", "ESP32-CAM (AI-Thinker형, OV2640 카메라)", ["ESP32-CAM", "ESP32 CAM", "ESP32 카메라", "AI Thinker ESP32-CAM", "OV2640 보드", "카메라 보드"], "board",
    "카메라가 붙은 ESP32 보드 · USB 단자가 없어 USB-시리얼 변환기로 올림 · 남는 핀이 적음", ["Wi-Fi", "Bluetooth", "카메라(DVP)", "microSD", "UART"],
    [
      "카메라가 쓰는 핀은 GPIO 0·5·18·19·21·22·23·25·26·27·32·34·35·36·39예요. GPIO4는 플래시 LED, GPIO33은 기판 LED예요(공식 카메라 예제의 핀 정의).",
      "USB 단자가 없는 판이 많아요. 프로그램을 올리려면 USB-시리얼 변환기나 전용 받침 보드가 필요해요.",
      "카메라와 Wi-Fi를 같이 쓰면 전류가 순간적으로 커요. 5V 전원이 약하면 저절로 꺼졌다 켜져요.",
      "처음이면 USB로 바로 올리는 XIAO ESP32S3 Sense가 더 쉬워요."
    ],
    { sourceUrls: ["https://raw.githubusercontent.com/espressif/arduino-esp32/master/libraries/ESP32/examples/Camera/CameraWebServer/camera_pins.h"], unverified: ["동작 전압", "로직 전압", "쓰는 전류", "헤더 핀 배치", "치수", "쓸 수 있는 남는 핀"] }),

  // ── 재활 웨어러블 ────────────────────────────────────────────────────
  {
    id: "myoware-2-emg", model: "MyoWare 2.0 근전도 센서 (Advancer Technologies, SparkFun 21265)", aliases: ["근전도 센서", "EMG 센서", "EMG", "MyoWare", "MyoWare 2.0", "근육 센서", "근육 신호 센서"], type: "sensor",
    boardCompatibility: "아날로그 입력 1개 · 2.27~5.47V(보통 3.3~5V) · 피부에 전극 3개",
    voltageMin: 2.27, voltageMax: 5.47, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["아날로그"], i2cAddresses: [],
    pins: [pin("VIN", ["power_in"], { aliases: ["VCC", "+", "3V3", "5V"], minV: 2.27, maxV: 5.47 }), pin("GND", ["ground"], { aliases: ["-"] }), pin("ENV", ["analog"], { aliases: ["SIG", "OUT", "ENVELOPE"] }), pin("RAW", ["analog"]), pin("RECT", ["analog"], { aliases: ["RECTIFIED"] })],
    dimensionsMm: [37.57, 35.9, null], renderer: fallback,
    warnings: [
      "출력이 세 가지예요. 처음엔 ENV(힘 크기를 따라가는 부드러운 신호)를 아날로그 핀으로 읽어요. RAW는 빠르게(1000Hz쯤) 읽어야 뜻이 있어요.",
      "몸에 붙인 채로는 전지로만 켜요. 콘센트에 꽂힌 충전기나 컴퓨터 USB에 이어진 채로 쓰지 않아요.",
      "3.3V 보드에서는 VIN을 3.3V에 이어요. 5V로 켜면 출력이 3.3V를 넘어 보드 핀을 망가뜨릴 수 있어요.",
      "전극 위치와 땀, 선이 흔들리는 것에 따라 값이 크게 달라져요. 쓸 때마다 힘을 뺀 값과 힘을 준 값을 다시 재서 기준을 잡아요.",
      "의료 기기가 아니에요. 진단이나 치료 판단에 쓰지 않아요.",
      "RAW·RECT 핀 이름과 쓰는 전류는 판매 페이지에서 읽지 못했어요. 기판의 글자로 확인해요.",
      SELLER, KR_UNKNOWN
    ],
    unverified: ["쓰는 전류", "RAW·RECT 핀 이름과 위치", "출력 전압 범위", "두께"],
    sourceUrls: ["https://www.sparkfun.com/products/21265"], verifiedAt: VERIFIED
  },
  {
    id: "max30101-qwiic", model: "MAX30101 심박·산소포화도 광센서 모듈 (SparkFun 16474, Qwiic)", aliases: ["심박 센서", "심박수 센서", "맥박 센서", "MAX30101", "MAX30102", "MAX30105", "산소포화도 센서", "PPG 센서", "SpO2 센서"], type: "sensor",
    boardCompatibility: "I2C(주소 0x57) · Qwiic 커넥터 · 손가락이나 손목에 밀착",
    voltageMin: null, voltageMax: null, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["I2C"], i2cAddresses: ["0x57"],
    pins: [pin("3V3", ["power_in"], { aliases: ["VCC", "VIN", "3.3V"] }), pin("GND", ["ground"]), pin("SDA", ["i2c_sda"]), pin("SCL", ["i2c_scl"]), pin("INT", ["signal"])],
    dimensionsMm: [25.4, 25.4, null], renderer: fallback,
    warnings: [
      "빛으로 맥박을 읽어요. 센서가 피부에서 뜨거나 움직이면 값이 틀어져요. 밴드로 가볍게 눌러 고정해요.",
      "움직이는 동안의 심박은 잘 틀려요. 가만히 있을 때 값부터 확인해요.",
      "의료 기기가 아니에요. 심박·산소포화도 값을 건강 판단에 쓰지 않아요.",
      "기판에 1.8V 조정기와 5V 승압 회로가 있어요. 전원은 Qwiic의 3.3V로 줘요(동작 전압 범위는 판매 페이지에서 읽지 못했어요).",
      "MAX30102·MAX30105 모듈은 핀과 치수가 달라요. 이 카드는 SparkFun 16474 기준이에요.",
      SELLER, KR_UNKNOWN
    ],
    unverified: ["동작 전압", "쓰는 전류(LED 켤 때)", "핀 순서", "두께"],
    sourceUrls: ["https://www.sparkfun.com/products/16474"], verifiedAt: VERIFIED
  },
  {
    id: "flex-sensor-short", model: "굽힘 센서 짧은 것 (Spectra Symbol, Adafruit 1070)", aliases: ["굽힘 센서", "플렉스 센서", "flex sensor", "휨 센서", "구부림 센서", "손가락 굽힘 센서"], type: "sensor",
    boardCompatibility: "아날로그 입력 1개 · 저항과 짝지어 분압 · 펴면 약 25kΩ, 다 굽히면 약 100kΩ",
    voltageMin: null, voltageMax: null, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["아날로그(저항 변화)"], i2cAddresses: [],
    pins: [pin("1", ["passive"]), pin("2", ["passive"])], dimensionsMm: [77.57, 6.41, 0.48], renderer: fallback,
    warnings: [
      "굽히면 저항이 커져요(펴면 약 25kΩ, 다 굽히면 약 100kΩ). 한쪽은 3.3V, 다른 쪽은 아날로그 핀과 저항(약 47kΩ)을 거쳐 GND에 이어 분압으로 읽어요.",
      "단자 쪽 뿌리가 약해요. 그 부분이 꺾이지 않게 테이프나 수축 튜브로 받쳐요.",
      "센서마다 값이 달라요. 편 값과 굽힌 값을 직접 재서 코드에 넣어요.",
      SELLER, KR_ADAFRUIT
    ],
    unverified: ["저항 오차", "수명(굽힘 횟수)"],
    sourceUrls: ["https://www.adafruit.com/product/1070"], verifiedAt: VERIFIED
  },
  {
    id: "lra-da7280-qwiic", model: "LRA 진동자 + DA7280 햅틱 드라이버 모듈 (SparkFun 17590, Qwiic)", aliases: ["LRA", "LRA 진동자", "선형 진동자", "DA7280", "햅틱 드라이버 DA7280", "LRA 드라이버", "햅틱 모듈"], type: "actuator",
    boardCompatibility: "I2C · Qwiic 커넥터 · LRA 진동자가 기판에 붙어 있음",
    voltageMin: null, voltageMax: null, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["I2C", "PWM"], i2cAddresses: [],
    pins: [pin("3V3", ["power_in"], { aliases: ["VCC", "VDD", "3.3V"] }), pin("GND", ["ground"]), pin("SDA", ["i2c_sda"]), pin("SCL", ["i2c_scl"])],
    dimensionsMm: null, renderer: fallback, isMotor: true,
    warnings: [
      "LRA는 정해진 떨림수에서만 잘 떨려요. 동전 모터(ERM)처럼 전압만 주면 안 되고 드라이버가 꼭 있어야 해요. 이 모듈은 둘이 같이 붙어 있어요.",
      "LRA만 따로 사면 DRV2605L 카드(drv2605l-haptic)를 LRA 방식으로 설정해 써요.",
      "I2C 주소, 동작 전압, 쓰는 전류는 판매 페이지에서 읽지 못했어요. 스캔으로 주소를 확인해요.",
      SELLER, KR_UNKNOWN
    ],
    unverified: ["I2C 주소", "동작 전압", "쓰는 전류", "LRA 공진 주파수", "핀 순서", "치수"],
    sourceUrls: ["https://www.sparkfun.com/products/17590"], verifiedAt: VERIFIED
  },

  // ── 리눅스 컨트롤러 ──────────────────────────────────────────────────
  {
    id: "raspberry-pi-4b", model: "Raspberry Pi 4 Model B", aliases: ["Pi 4", "RPi 4", "Raspberry Pi 4", "라즈베리파이 4", "라즈베리 파이 4", "파이 4", "Pi 4B"], type: "board",
    boardCompatibility: "리눅스 컴퓨터(Raspberry Pi OS) · Python(gpiozero) · 40핀 헤더 · USB-C 전원 5.1V 3A",
    voltageMin: 5, voltageMax: 5.1, logicVoltage: 3.3, typicalCurrentMa: 600, maxCurrentMa: 3000, interface: ["GPIO", "I2C", "SPI", "UART", "PWM", "Wi-Fi", "Bluetooth", "USB-C(전원)", "USB", "이더넷", "HDMI", "CSI/DSI", "microSD"], i2cAddresses: [],
    pins: [...piHeaderPins(), pin("USB_5V", ["power_5v"], { aliases: ["USB", "USB_A"] })], dimensionsMm: null, renderer: fallback,
    warnings: [
      ...PI_COMMON_WARNINGS,
      "전원은 USB-C로 5.1V 3A를 권장해요. 보드만 켰을 때 약 600mA를 쓰고, USB에 꽂은 장치 전체가 1.2A까지 쓸 수 있어요.",
      "일을 많이 시키면 뜨거워져요. 칩이 80℃를 넘으면 스스로 느려지고 85℃에서 더 느려져요. 상자에 넣으면 방열판이나 팬을 달아요.",
      "공식 케이스 팬은 40핀 헤더의 5V로 켜고 보통 60mA(정격 0.18A)를 써요.",
      "GPIO 핀 하나는 16mA까지, 모든 GPIO 합계는 50mA까지예요.",
      "꺼질 때는 리눅스에서 종료한 뒤 전원을 빼요. 그냥 빼면 microSD가 망가질 수 있어요."
    ],
    board: { platform: "linux", ioRecommendedMa: null, ioAbsoluteMaxMa: 16, rail3v3MaxMa: null, rail5vMaxMa: null, ioTolerates5V: false, ioTotalMaxMa: 50, ramMb: null },
    unverified: ["3V3 핀 전류 한도", "5V 핀 전류 한도", "치수", "HDMI·USB 단자 개수와 종류"],
    sourceUrls: [`${RPI_DOCS}/computers/raspberry-pi/gpio-on-raspberry-pi.adoc`, `${RPI_DOCS}/computers/raspberry-pi/power-supplies.adoc`, `${RPI_DOCS}/computers/raspberry-pi/frequency-management.adoc`], verifiedAt: VERIFIED
  },
  {
    id: "rpi-touch-display-2", model: "Raspberry Pi Touch Display 2 (5인치·7인치, DSI)", aliases: ["터치 디스플레이 2", "Touch Display 2", "라즈베리파이 터치 화면", "DSI 화면", "DSI 디스플레이", "7인치 터치 화면", "5인치 터치 화면", "라즈베리파이 디스플레이"], type: "display",
    boardCompatibility: "Raspberry Pi B+ 이후(Zero 계열은 안 됨) · DSI 납작 케이블 + 40핀 헤더의 5V 전원선 · 720×1280 · 터치",
    voltageMin: 5, voltageMax: 5, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["DSI", "터치"], i2cAddresses: [],
    pins: [pin("5V", ["power_in"], { aliases: ["J1", "VCC"] }), pin("GND", ["ground"]), pin("DSI", ["signal"], { aliases: ["FFC", "DISPLAY"] })],
    dimensionsMm: null, renderer: fallback,
    warnings: [
      "바깥 치수는 5인치가 91.5 × 143.5mm(깊이 16mm), 7인치가 120 × 189.5mm(깊이 15mm)예요. 어느 크기인지 정한 뒤 상자를 그려요.",
      "전원은 Pi의 40핀 헤더에서 전원선으로 받아요. 전원선을 거꾸로 꽂으면 화면이 망가져요(공식 문서 경고). 빨간 선이 5V예요.",
      "Pi 5는 22핀-15핀 케이블을 쓰고, Pi 4 이전은 15핀-15핀 케이블을 써요. 둘 다 상자에 들어 있어요.",
      "화면에 뜨는 키보드가 있어서 키보드 없이도 쓸 수 있어요. 손가락 다섯 개까지 터치를 읽어요.",
      "기본 방향은 세로(720×1280)예요. 가로로 쓰려면 설정에서 돌려요.",
      "쓰는 전류는 공식 문서에서 찾지 못했어요. Pi 전원에 여유를 둬요.",
      KR_UNKNOWN
    ],
    unverified: ["쓰는 전류", "치수(크기를 고른 뒤 넣기)"],
    sourceUrls: [`${RPI_DOCS}/accessories/touch-display-2/about.adoc`], verifiedAt: VERIFIED
  },
  emptyCard("hdmi-monitor-generic", "HDMI 모니터·작은 HDMI 화면 (일반)", ["HDMI 모니터", "HDMI 화면", "HDMI 디스플레이", "모니터", "HDMI LCD", "5인치 HDMI", "7인치 HDMI"], "display",
    "리눅스 보드의 HDMI 단자에 꽂음 · 배선 없음 · 전원은 화면마다 다름", ["HDMI"],
    ["Pi 4·5와 Zero 2 W는 단자가 작은 HDMI(micro·mini)예요. 맞는 케이블이나 젠더가 필요해요.", "작은 HDMI 화면은 USB로 전원을 받는 것이 많아요. Pi의 USB에서 받으면 USB 전류 한도를 같이 써요.", "터치가 되는 화면은 USB 선이 하나 더 필요해요."],
    { pins: [pin("HDMI", ["signal"], { aliases: ["PLUG"] })], poweredByConnector: true }),
  {
    id: "rpi-27w-usb-c-psu", model: "Raspberry Pi 27W USB-C 전원 (5.1V 5A)", aliases: ["27W 전원", "27W 어댑터", "Pi 5 전원", "라즈베리파이 5 전원", "5V 5A 전원", "USB-C 전원 27W", "라즈베리파이 정품 전원"], type: "power",
    boardCompatibility: "Raspberry Pi 5 권장 전원 · USB-C · 5.1V 5A", voltageMin: 5.1, voltageMax: 5.1, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 5000, interface: ["USB-C(전원, PD)"], i2cAddresses: [],
    pins: [pin("USB-C", ["passive"], { aliases: ["5V", "PLUG", "OUT"] })], dimensionsMm: null, renderer: fallback, poweredByConnector: true,
    warnings: [
      "Pi 5에 이 전원(5A)을 쓰면 USB 장치 전체가 1.6A까지 쓸 수 있어요. 3A 전원이면 600mA까지만 돼요.",
      "Pi 4는 3A USB-C 전원이면 돼요.",
      "휴대폰 충전기는 5V에서 5A를 못 주는 것이 많아요. 전압이 떨어지면 Pi가 느려지거나 꺼져요.",
      KR_UNKNOWN
    ],
    unverified: ["치수", "케이블 길이", "5V 밖의 출력 전압"],
    sourceUrls: [`${RPI_DOCS}/computers/raspberry-pi/power-supplies.adoc`], verifiedAt: VERIFIED
  },
  {
    id: "rpi-active-cooler", model: "Raspberry Pi 5 액티브 쿨러 (방열판 + 팬)", aliases: ["액티브 쿨러", "Active Cooler", "Pi 5 쿨러", "라즈베리파이 쿨러", "라즈베리파이 팬", "방열 팬", "쿨러"], type: "actuator",
    boardCompatibility: "Raspberry Pi 5의 4핀 팬 단자(JST-SH 1mm)에 꽂음 · 배선 없음", voltageMin: null, voltageMax: null, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["팬 단자(PWM)"], i2cAddresses: [],
    pins: [pin("FAN", ["signal"], { aliases: ["PLUG", "JST"] })], dimensionsMm: null, renderer: fallback, poweredByConnector: true,
    warnings: [
      "팬은 칩 온도에 따라 저절로 돌아요. 50℃에서 켜지고(30%), 60℃ 50%, 67.5℃ 70%, 75℃에서 최대예요.",
      "팬 단자는 USB 장치와 전류 한도를 같이 써요.",
      "상자에 넣을 때는 팬 위로 바람이 드나들 구멍을 내요. 막힌 상자에서는 팬이 돌아도 식지 않아요.",
      "쿨러가 쓰는 전류와 높이는 공식 문서에서 찾지 못했어요(공식 케이스 팬은 5V에서 약 60mA).",
      KR_UNKNOWN
    ],
    unverified: ["쓰는 전류", "치수(쿨러를 단 높이)"],
    sourceUrls: [`${RPI_DOCS}/computers/raspberry-pi/frequency-management.adoc`], verifiedAt: VERIFIED
  },
  {
    id: "usb-keyboard-generic", model: "USB 키보드 (일반, 작은 키보드 포함)", aliases: ["키보드", "USB 키보드", "미니 키보드", "무선 키보드 동글", "블루투스 키보드", "숫자 키패드"], type: "input",
    boardCompatibility: "리눅스 보드의 USB 포트에 꽂음 · 배선 없음", voltageMin: null, voltageMax: null, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["USB"], i2cAddresses: [],
    pins: [pin("USB", ["signal"], { aliases: ["USB_5V", "VBUS", "PLUG"] })], dimensionsMm: null, renderer: fallback, poweredByConnector: true,
    warnings: [
      "USB에 꽂은 장치 전체가 쓸 수 있는 전류는 Pi 4가 1.2A, Pi 5가 600mA(5A 전원이면 1.6A)예요.",
      "Zero 2 W는 USB 단자가 micro 하나뿐이에요. OTG 젠더나 허브가 필요해요.",
      "블루투스 키보드는 처음 한 번 화면이나 SSH로 짝을 지어 줘야 해요.",
      "터미널 앱만 쓸 거면 키보드 없이 다른 컴퓨터에서 SSH로 들어가는 방법도 있어요.",
      KR_UNKNOWN
    ],
    unverified: ["쓰는 전류", "치수"],
    sourceUrls: [`${RPI_DOCS}/computers/raspberry-pi/power-supplies.adoc`], verifiedAt: VERIFIED
  },

  // ── 움직이는 로봇 ────────────────────────────────────────────────────
  {
    id: "servo-mg995-standard", model: "표준 크기 금속 기어 서보 (TowerPro MG-995, Adafruit 1142)", aliases: ["MG995", "MG-995", "표준 서보", "금속 기어 서보", "고토크 서보", "표준 크기 서보"], type: "actuator",
    boardCompatibility: "PWM 핀 · 4.8~6V 별도 전원 · 토크 8.5kg·cm(4.8V)·10kg·cm(6V)",
    voltageMin: 4.8, voltageMax: 6, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["PWM"], i2cAddresses: [],
    pins: [pin("V+", ["power_in"], { aliases: ["VCC", "5V", "+", "RED"] }), pin("GND", ["ground"], { aliases: ["-", "BROWN"] }), pin("SIG", ["pwm"], { aliases: ["PWM", "SIGNAL", "ORANGE"] })],
    dimensionsMm: [40.7, 19.7, 42.9], renderer: fallback, isMotor: true,
    warnings: [
      "토크는 4.8V에서 8.5kg·cm, 6V에서 10kg·cm예요. 속도는 60°에 0.20초(4.8V)·0.16초(6V)예요.",
      "움직이는 범위는 약 120~170°예요. 180°를 다 쓰는 설계는 피해요.",
      "보드의 5V 핀으로 켜지 않아요. 서보 전원을 따로 주고 GND를 보드와 묶어요. 막혔을 때 전류는 이 카드에서 확인하지 못했어요. 넉넉한 전원(서보 하나에 1A 이상 여유)을 준비해요.",
      "무게 62.41g, 축 톱니는 25개예요.",
      "선 색과 핀 순서는 판매 페이지에서 읽지 못했어요. 서보의 표시로 확인해요.",
      SELLER, KR_UNKNOWN
    ],
    unverified: ["정지(막힘) 전류", "움직일 때 전류", "선 색과 핀 순서", "신호 펄스 범위"],
    sourceUrls: ["https://www.adafruit.com/product/1142"], verifiedAt: VERIFIED
  },
  emptyCard("mg996r-servo", "TowerPro MG996R 금속 기어 서보", ["MG996R", "MG-996R", "MG996", "로봇 팔 서보", "고토크 서보 MG996R"], "actuator",
    "PWM 핀 · 별도 전원 필수(전압·토크 미확인)", ["PWM"],
    ["MG-995와 겉모습이 같지만 값이 같다고 확인하지 못했어요. 토크와 전압을 MG-995 카드 값으로 대신 쓰지 않아요.", "보드의 5V 핀으로 켜지 않아요. 서보 전원을 따로 주고 GND를 보드와 묶어요.", "가짜와 비슷한 제품이 많아요. 판매 페이지의 토크·전압·전류 표를 보고 그 값으로 계산해요."],
    { isMotor: true, pins: [pin("V+", ["power_in"], { aliases: ["VCC", "5V", "+"] }), pin("GND", ["ground"], { aliases: ["-"] }), pin("SIG", ["pwm"], { aliases: ["PWM", "SIGNAL"] })], unverified: ["동작 전압", "토크", "정지 전류", "치수", "무게"] }),
  emptyCard("serial-bus-servo", "시리얼 버스 서보 (Feetech STS·SCS, Dynamixel 계열)", ["시리얼 버스 서보", "버스 서보", "STS3215", "SCS15", "Feetech 서보", "다이나믹셀", "Dynamixel", "스마트 서보", "로봇 관절 서보"], "actuator",
    "반이중 UART 한 줄에 여러 개를 줄줄이 연결 · 각도·부하·온도를 읽을 수 있음(값 미확인)", ["UART(반이중)"],
    ["서보마다 ID가 달라야 해요. 새 서보는 ID가 같으니 하나씩 이어서 ID를 먼저 바꿔요.", "보드의 UART를 바로 잇지 못하는 것이 많아요. 전용 변환 보드(USB 또는 UART 어댑터)를 써요.", "전압이 6~8.4V인 것과 12V인 것이 섞여 있어요. 한 줄에는 같은 전압의 서보만 이어요.", "관절이 많으면 전류가 커요. 전원선은 굵게 하고 비상 정지 스위치를 전원에 넣어요."],
    { isMotor: true, unverified: ["동작 전압", "토크", "정지 전류", "통신 속도", "핀 순서", "치수"] }),
  emptyCard("bldc-esc-generic", "BLDC 모터용 ESC (전자 속도 조절기, 일반)", ["ESC", "변속기", "BLDC 드라이버", "브러시리스 변속기", "BLDC ESC", "드론 변속기"], "actuator",
    "서보 신호(PWM) 1개 · 전지 전압과 전류는 ESC마다 다름(미확인)", ["PWM(서보 신호)"],
    ["ESC는 큰 전류를 다뤄요. 전지에서 ESC까지는 굵은 전선과 맞는 커넥터로 이어요.", "BEC(5V 출력)가 있는 ESC는 그 5V를 보드 전원과 동시에 잇지 않아요. 둘 중 하나만 써요.", "처음 켤 때 스로틀 범위를 맞추는 절차가 있어요. 프로펠러나 바퀴를 뗀 채로 해요.", "빠르게 도는 것은 다칠 수 있어요. 전원에 비상 정지 스위치를 넣고, 날개가 달린 것은 손이 닿지 않게 해요."],
    { isMotor: true, unverified: ["입력 전압", "연속 전류", "BEC 유무와 전류", "신호 펄스 범위", "치수"] }),
  emptyCard("bldc-motor-generic", "BLDC(브러시리스) 모터 (일반)", ["BLDC", "BLDC 모터", "브러시리스 모터", "아웃러너 모터", "짐벌 모터", "드론 모터"], "actuator",
    "선 3가닥을 ESC나 BLDC 드라이버에 연결 · 보드에 바로 잇지 않음", ["3상"],
    ["모터 선 3가닥은 ESC에만 이어요. 도는 방향이 반대면 세 가닥 중 두 가닥을 바꿔요.", "KV 값과 전지 전압으로 속도가 정해져요. 값은 모터마다 달라서 판매 페이지에서 읽어야 해요.", "정밀하게 각도를 잡으려면 인코더와 전용 드라이버(SimpleFOC 등)가 필요해요. 처음이면 서보가 쉬워요."],
    { isMotor: true, unverified: ["정격 전압", "최대 전류", "KV", "토크", "치수"] }),
  {
    id: "a4988-stepper-driver", model: "A4988 스테퍼 모터 드라이버 (Pololu 1182 캐리어)", aliases: ["A4988", "스테퍼 드라이버", "스텝 모터 드라이버", "스테퍼 모터 드라이버", "A4988 드라이버"], type: "actuator",
    boardCompatibility: "양극 스테퍼 1개 · 모터 전원 8~35V · 로직 3~5.5V · STEP·DIR 두 핀",
    voltageMin: 8, voltageMax: 35, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 1000, interface: ["디지털 출력(STEP·DIR)"], i2cAddresses: [],
    pins: [
      pin("VMOT", ["power_in"], { aliases: ["VM"], minV: 8, maxV: 35 }), pin("VDD", ["power_in"], { aliases: ["VCC", "3V3", "5V"], minV: 3, maxV: 5.5 }), pin("GND", ["ground"]),
      pin("STEP", ["gpio"]), pin("DIR", ["gpio"]), pin("EN", ["gpio"], { aliases: ["ENABLE"] }), pin("RST", ["gpio"], { aliases: ["RESET"] }), pin("SLP", ["gpio"], { aliases: ["SLEEP"] }),
      pin("MS1", ["gpio"]), pin("MS2", ["gpio"]), pin("MS3", ["gpio"])
    ],
    dimensionsMm: null, renderer: fallback, isMotor: true,
    warnings: [
      "방열판이나 바람 없이 한 상에 약 1A까지예요(식히면 2A). 모터 전원은 순간 4A까지 낼 수 있는 것으로 준비해요.",
      "STEP과 DIR은 안에서 당겨 주지 않아요. 두 핀을 꼭 이어요. 떠 있으면 제멋대로 움직여요.",
      "RST와 SLP를 서로 이어 두면 드라이버가 켜져 있어요. MS1~MS3을 비우면 풀스텝이에요(1/16까지).",
      "VDD는 보드의 로직 전압(3.3V 또는 5V)에 이어요. 전류 한도는 VDD에 따라 달라지니 VDD를 바꾸면 다시 맞춰요.",
      "모터 선 4가닥을 잇는 핀 이름과 기판 치수는 판매 페이지에서 읽지 못했어요.",
      ...STEPPER_COMMON
    ],
    unverified: ["모터 출력 핀 이름", "치수", "로직 쪽 전류"],
    sourceUrls: ["https://www.pololu.com/product/1182"], verifiedAt: VERIFIED
  },
  {
    id: "drv8825-stepper-driver", model: "DRV8825 스테퍼 모터 드라이버 (Pololu 2133 캐리어)", aliases: ["DRV8825", "스테퍼 드라이버 DRV8825", "고전류 스테퍼 드라이버", "DRV8825 드라이버"], type: "actuator",
    boardCompatibility: "양극 스테퍼 1개 · 모터 전원 8.2~45V · 로직 전원 따로 필요 없음 · 3.3V·5V 신호 모두 됨",
    voltageMin: 8.2, voltageMax: 45, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 1500, interface: ["디지털 출력(STEP·DIR)"], i2cAddresses: [],
    pins: [
      pin("VMOT", ["power_in"], { aliases: ["VM"], minV: 8.2, maxV: 45 }), pin("GND", ["ground"]),
      pin("STEP", ["gpio"]), pin("DIR", ["gpio"]), pin("ENBL", ["gpio"], { aliases: ["EN", "ENABLE"] }), pin("RESET", ["gpio"], { aliases: ["RST"] }), pin("SLEEP", ["gpio"], { aliases: ["SLP"] }), pin("FAULT", ["signal"])
    ],
    dimensionsMm: null, renderer: fallback, isMotor: true,
    warnings: [
      "방열판이나 바람 없이 한 상에 약 1.5A까지예요(식히면 2.2A). 1/32 스텝까지 돼요.",
      "A4988 캐리어와 핀 자리가 거의 같아요. 로직 전원(VDD) 핀이 없고 그 자리에 FAULT가 있어요.",
      "SLEEP과 RESET은 안에서 LOW로 당겨져 있어요. 둘 다 HIGH(3.3V나 5V)로 올려야 움직여요.",
      "스텝 설정 핀과 모터 선 핀 이름, 기판 치수는 판매 페이지에서 읽지 못했어요.",
      ...STEPPER_COMMON
    ],
    unverified: ["스텝 설정 핀 이름", "모터 출력 핀 이름", "치수"],
    sourceUrls: ["https://www.pololu.com/product/2133"], verifiedAt: VERIFIED
  },
  emptyCard("stepper-nema17", "NEMA 17 스테퍼 모터 (일반)", ["NEMA17", "NEMA 17", "스테퍼 모터", "스텝 모터", "스테핑 모터", "42 스테퍼"], "actuator",
    "선 4가닥을 스테퍼 드라이버에 연결 · 보드에 바로 잇지 않음", ["2상 양극"],
    ["정격 전류는 모터마다 달라요. 그 값으로 드라이버의 전류 한도를 맞춰요.", "어느 두 가닥이 한 코일인지 멀티미터로 확인해요(저항이 재지는 두 가닥이 한 쌍).", "서 있을 때도 전류가 흘러 따뜻해져요. 전지로 쓰면 안 움직일 때 드라이버를 꺼요.", "힘이 모자라면 걸음을 놓쳐요. 위치를 꼭 알아야 하면 끝점 스위치를 달아요."],
    { isMotor: true, unverified: ["정격 전류", "코일 저항", "유지 토크", "선 색", "길이"] }),
  emptyCard("emergency-stop-switch", "비상 정지 스위치 (버섯 머리, 눌러 잠김)", ["비상 정지", "비상정지 스위치", "E-stop", "비상 스위치", "버섯 스위치", "긴급 정지"], "input",
    "모터 전원선 중간에 넣음 · 누르면 끊기고 돌려야 풀림(정격 미확인)", ["스위치(NC)"],
    ["모터·서보 전원의 + 선을 이 스위치의 평소 닫힌 접점(NC)으로 지나가게 해요. 누르면 모터 전원만 끊겨요.", "코드로 멈추는 것에 기대지 않아요. 보드가 멈춰도 스위치는 전원을 끊어요.", "스위치의 정격 전류가 모터 전원의 최대 전류보다 커야 해요. 모자라면 스위치로 릴레이를 끊게 해요.", "손이 바로 닿는 곳에 달아요."],
    { pins: [pin("NC1", ["passive"], { aliases: ["1", "COM"] }), pin("NC2", ["passive"], { aliases: ["2"] })], unverified: ["정격 전압", "정격 전류", "접점 구성", "패널 구멍 지름", "치수"] }),
  {
    id: "vl53l0x-pololu", model: "VL53L0X ToF 거리 센서 모듈 (Pololu 2490, 최대 2m)", aliases: ["VL53L0X", "ToF 센서", "ToF 거리 센서", "레이저 거리 센서", "비행시간 센서", "거리 센서(ToF)"], type: "sensor",
    boardCompatibility: "I2C(주소 0x29) · 2.6~5.5V · 약 3cm~2m",
    voltageMin: 2.6, voltageMax: 5.5, logicVoltage: null, typicalCurrentMa: 20, maxCurrentMa: 40, interface: ["I2C"], i2cAddresses: ["0x29"],
    pins: [pin("VIN", ["power_in"], { aliases: ["VCC", "3V3", "5V"], minV: 2.6, maxV: 5.5 }), pin("GND", ["ground"]), pin("SDA", ["i2c_sda"]), pin("SCL", ["i2c_scl"]), pin("XSHUT", ["gpio"], { maxV: 3.3 }), pin("GPIO1", ["signal"], { aliases: ["INT"] }), pin("VDD", ["signal"], { aliases: ["2V8"] })],
    dimensionsMm: [13, 18, 2], renderer: fallback,
    warnings: [
      "SDA·SCL은 VIN 전압에 맞춰져서 3.3V와 5V 보드 모두 돼요. XSHUT과 GPIO1은 2.8V 신호라 5V를 넣으면 안 돼요.",
      "주소가 0x29 하나예요. 두 개 이상 쓰려면 XSHUT으로 하나씩 켜면서 주소를 바꿔요(전원을 끄면 되돌아가요).",
      "최대 2m지만 밝은 햇빛, 검은 물체, 유리에서는 훨씬 짧아져요. 3cm보다 가까우면 못 재요.",
      "VDD는 2.8V 출력이에요(약 100mA). 전원을 넣는 핀이 아니에요.",
      "센서 앞을 덮개로 가리면 값이 틀어져요. 창을 내거나 전용 덮개 유리를 써요.",
      SELLER, KR_UNKNOWN
    ],
    sourceUrls: ["https://www.pololu.com/product/2490"], verifiedAt: VERIFIED
  },
  {
    id: "vl53l1x-pololu", model: "VL53L1X ToF 거리 센서 모듈 (Pololu 3415, 최대 4m)", aliases: ["VL53L1X", "ToF 센서 4m", "장거리 ToF", "VL53L1X 거리 센서", "레이저 거리 센서 4m"], type: "sensor",
    boardCompatibility: "I2C(주소 0x29) · 2.6~5.5V · 4cm~4m",
    voltageMin: 2.6, voltageMax: 5.5, logicVoltage: null, typicalCurrentMa: 20, maxCurrentMa: 40, interface: ["I2C"], i2cAddresses: ["0x29"],
    pins: [pin("VIN", ["power_in"], { aliases: ["VCC", "3V3", "5V"], minV: 2.6, maxV: 5.5 }), pin("GND", ["ground"]), pin("SDA", ["i2c_sda"]), pin("SCL", ["i2c_scl"]), pin("XSHUT", ["gpio"], { maxV: 3.3 }), pin("GPIO1", ["signal"], { aliases: ["INT"] }), pin("VDD", ["signal"], { aliases: ["2V8"] })],
    dimensionsMm: [13, 18, 2], renderer: fallback,
    warnings: [
      "거리 방식이 세 가지예요. 짧게(약 1.3m, 초당 50번, 밝은 곳에 강함), 중간(어두운 곳 약 3m), 길게(어두운 곳 4m, 초당 30번).",
      "SDA·SCL은 VIN 전압에 맞춰져서 3.3V와 5V 보드 모두 돼요. XSHUT과 GPIO1은 2.8V 신호라 5V를 넣으면 안 돼요.",
      "주소가 0x29 하나예요. 두 개 이상 쓰려면 XSHUT으로 하나씩 켜면서 주소를 바꿔요.",
      "4cm보다 가까우면 값이 정확하지 않아요.",
      "같은 페이지 안에 VIN을 2.8~5.5V로 적은 곳도 있어요. 3.3V나 5V로 쓰면 문제없어요.",
      SELLER, KR_UNKNOWN
    ],
    sourceUrls: ["https://www.pololu.com/product/3415"], verifiedAt: VERIFIED
  }
];
