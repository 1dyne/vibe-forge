import type { CardPin, PartCard, PinRole } from "./catalog";

// 다섯 가지 수준의 프로젝트에 쓰는 부품 카드 (2026-12-07 추가).
//   몸 착용 동작 추적기 · 펜 부착 필기 캡처 · 리눅스 캐릭터 키링 · 카메라·로컬 LLM 로봇 · 저울 다음 버전
//
// 만드는 규칙(자세한 것은 docs/부품-카드.md):
// - 숫자는 sourceUrls의 원문을 직접 열어 읽은 것만 넣는다. 못 읽은 칸은 null로 두고 unverified에 이름을 적는다.
// - verifiedAt이 있는 카드는 "원문을 읽었다"는 뜻이고, 그래도 못 읽은 칸은 unverified로 그 칸만 미검증으로 보인다.
// - verifiedAt이 null인 카드는 원문을 열지 못한 것이다(이번 작업 환경에서 해당 사이트에 접속할 수 없었다). 숫자를 기억으로 채우지 않았다.
// - 2026-12-07 두 번째 작업: 그때 막혀 있던 사이트 가운데 열린 곳(adafruit.com, shop.pimoroni.com, docs.pisugar.com, ti.com, diodes.com,
//   pololu.com, docs.sparkfun.com, wiki.seeedstudio.com)의 원문으로 빈 카드를 채우고 카드를 더했다.
//   Adafruit 모듈의 핀 이름은 Adafruit가 공개한 기판 설계 파일(github.com/adafruit/...-PCB 의 .brd)의 인쇄 글자와 신호 이름에서 읽었다.
//   제조사가 직접 파는 제품 페이지(Adafruit·Pimoroni·Pololu)에서만 읽은 값은 warnings에 "제품 판매 페이지 기준"이라고 적는다.
// - 칩 데이터시트 값과 모듈(브레이크아웃) 값이 다르면 모듈 값을 쓰고 칩 값은 warnings에 적는다.
// - 스파크펀 제품 페이지는 https://www.sparkfun.com/products/<번호> 주소로 열었다.
// - cdn.sparkfun.com의 PDF는 제조사 데이터시트의 사본이다(스파크펀이 제품 문서로 걸어 둔 것). 스파크펀 제품 페이지에서만 읽은 값은 warnings에 "판매 페이지 기준"이라고 적는다.

const VERIFIED = "2026-12-07";
const RPI_DOCS = "https://raw.githubusercontent.com/raspberrypi/documentation/master/documentation/asciidoc";
const NO_ACCESS = "이 카드는 공식 문서를 열지 못해 값이 비어 있어요(2026-12-07). 사기 전에 판매 페이지의 데이터시트에서 전압·핀·치수를 꼭 확인해 주세요.";

type PinExtra = Partial<Pick<CardPin, "aliases" | "physical" | "minV" | "maxV" | "reserved" | "internal">>;
const pin = (name: string, roles: PinRole[], extra: PinExtra = {}): CardPin => ({ name, roles, xMm: null, yMm: null, ...extra });
const fallback = { type: "fallback", ref: null } as const;

// ── Raspberry Pi 40핀 헤더 ─────────────────────────────────────────────
// 물리 번호 → 이름. 출처: raspberrypi/documentation gpio-on-raspberry-pi.adoc "Pin names, types, and typical functions" 표.
// 공식 문서는 GP17처럼 적고, 코드(gpiozero)는 같은 번호를 GPIO17(BCM 17)로 쓴다. 카드의 핀 이름은 GPIO17, 별칭은 GP17·BCM17·PIN11이다.
const PI_HEADER: Array<[number, string]> = [
  [1, "3V3"], [2, "5V"], [3, "GPIO2"], [4, "5V"], [5, "GPIO3"], [6, "GND"], [7, "GPIO4"], [8, "GPIO14"], [9, "GND"], [10, "GPIO15"],
  [11, "GPIO17"], [12, "GPIO18"], [13, "GPIO27"], [14, "GND"], [15, "GPIO22"], [16, "GPIO23"], [17, "3V3"], [18, "GPIO24"], [19, "GPIO10"], [20, "GND"],
  [21, "GPIO9"], [22, "GPIO25"], [23, "GPIO11"], [24, "GPIO8"], [25, "GND"], [26, "GPIO7"], [27, "GPIO0"], [28, "GPIO1"], [29, "GPIO5"], [30, "GND"],
  [31, "GPIO6"], [32, "GPIO12"], [33, "GPIO13"], [34, "GND"], [35, "GPIO19"], [36, "GPIO16"], [37, "GPIO26"], [38, "GPIO20"], [39, "GND"], [40, "GPIO21"]
];
// 같은 표의 "Typical function": GP2 SDA·GP3 SCL(I2C), GP14 TXD·GP15 RXD(UART), GP10 MOSI·GP9 MISO·GP11 SCLK·GP8 CE0·GP7 CE1(SPI), GP12 PWM0·GP13 PWM1.
const PI_ROLE: Record<number, PinRole[]> = { 2: ["i2c_sda"], 3: ["i2c_scl"], 14: ["uart"], 15: ["uart"], 10: ["spi"], 9: ["spi"], 11: ["spi"], 8: ["spi"], 7: ["spi"], 12: ["pwm"], 13: ["pwm"] };
export function piHeaderPins(): CardPin[] {
  const physicalOf = (name: string) => PI_HEADER.filter(([, n]) => n === name).map(([p]) => p);
  const power = (name: string, role: PinRole, more: string[] = []) => pin(name, [role], { physical: physicalOf(name), aliases: [...physicalOf(name).map((p) => `PIN${p}`), ...more] });
  const gpio = PI_HEADER.filter(([, n]) => n.startsWith("GPIO")).map(([physical, name]) => {
    const n = Number(name.slice(4));
    const reserved = n <= 1 ? "HAT 식별용 ID EEPROM 핀이에요. 다른 용도로 쓰지 않아요." : undefined;
    return pin(name, n <= 1 ? ["signal"] : ["gpio", ...(PI_ROLE[n] ?? [])], { physical: [physical], aliases: [`GP${n}`, `BCM${n}`, `PIN${physical}`], ...(reserved ? { reserved } : {}) });
  }).sort((a, b) => Number(a.name.slice(4)) - Number(b.name.slice(4)));
  return [power("3V3", "power_3v3", ["3.3V"]), power("5V", "power_5v"), power("GND", "ground"), ...gpio];
}
export const PI_COMMON_WARNINGS = [
  "핀 번호는 두 가지예요. 코드와 이 카드는 GPIO 번호(GPIO17)를 쓰고, 보드에서 세는 물리 번호(11번 핀)는 PIN11로 적어요. 숫자만 쓰면 어느 쪽인지 알 수 없어요.",
  "GPIO는 3.3V예요. 5V를 견디지 못해요. GPIO에 5V를 넣으면 칩이 영구히 망가질 수 있어요(공식 문서 경고). 5V 신호는 레벨 시프터나 분압 저항을 거쳐요.",
  "5V 핀은 전원 핀이에요. 주변 부품에 5V를 주거나 보드에 5V를 넣는 데만 쓰고, 신호선을 잇지 않아요.",
  "모터는 GPIO에 바로 잇지 않고 모터 드라이버를 써요. LED에는 저항을 달아요(공식 문서 경고).",
  "GPIO2(SDA)·GPIO3(SCL)에는 보드에 1.8kΩ 풀업 저항이 붙어 있어요. I2C에 쓰기 좋고, 버튼처럼 다른 용도로 쓰면 평소에 HIGH예요.",
  "GPIO0·GPIO1(27·28번 핀)은 HAT 식별용이라 쓰지 않아요.",
  "아날로그 입력 핀이 없어요. 압력 센서나 가변저항은 ADC 모듈을 거쳐야 해요.",
  "I2S 소리(PCM)는 GPIO18(클럭)·GPIO19(프레임)·GPIO20(입력)·GPIO21(출력)이에요."
];
const PI_SOURCES = [`${RPI_DOCS}/computers/raspberry-pi/gpio-on-raspberry-pi.adoc`, `${RPI_DOCS}/computers/raspberry-pi/gpio-pad-controls.adoc`, `${RPI_DOCS}/computers/raspberry-pi/power-supplies.adoc`];

// ── XIAO 14핀 배치 (기존 XIAO ESP32S3 카드와 같은 헤더 배치) ───────────────
function xiaoPins(roleOf: (name: string) => PinRole[]): CardPin[] {
  const left = ["D0", "D1", "D2", "D3", "D4", "D5", "D6"], right = ["5V", "GND", "3V3", "D10", "D9", "D8", "D7"];
  const base = (name: string): PinRole[] => name === "5V" ? ["power_5v"] : name === "3V3" ? ["power_3v3"] : name === "GND" ? ["ground"] : roleOf(name);
  return [
    ...left.map((name, i) => ({ name, roles: base(name), xMm: 1.3, yMm: Number((3.3 + i * 2.54).toFixed(2)) })),
    ...right.map((name, i) => ({ name, roles: base(name), xMm: 16.5, yMm: Number((3.3 + i * 2.54).toFixed(2)) })),
    // 뒷면의 전지 납땜 패드. 앞면에는 자리가 없어 여기 적지 않는다(위치는 카드의 backPads)
    pin("BAT", ["power_in"], { aliases: ["BAT+", "VBAT"] }), pin("BAT-", ["ground"], { aliases: ["BAT_GND"] })
  ];
}
/**
 * XIAO 뒷면의 전지 자리. Seeed 공식 KiCad 풋프린트(XIAO-ESP32-C3-DIP-SMD의 21·22번, XIAO-nRF52840-SMD의 19·20번)의 자리를 핀 좌표로 옮겼다.
 * 극성은 공식 뒷면 핀아웃 그림에서 확인: USB 쪽(D2 옆)이 −, 그 아래(D3 옆)가 +.
 */
const XIAO_BACK_PADS = { minus: [4.46, 8.63], plus: [4.46, 10.53], sizeMm: [2.5, 1.1] } satisfies NonNullable<PartCard["backPads"]>;
const XIAO_POS_NOTE = "핀 위치는 2.54mm 간격 헤더 기준의 대체 표시예요. 실물 핀아웃으로 확인하세요.";

const lipo = (id: string, mah: number, cell: string, size: [number, number, number], chargeMa: number, sku: string, sheet: string, extraAliases: string[]): PartCard => ({
  id, model: `리튬폴리머 1셀 3.7V ${mah}mAh (${cell}, JST-PH 2핀)`, aliases: [`LiPo ${mah}mAh`, `${mah}mAh 리튬폴리머`, `${mah}mAh 배터리`, `리튬 전지 ${mah}mAh`, cell, ...extraAliases], type: "power",
  boardCompatibility: "1셀 리튬 충전 회로와 함께 · 보호회로 내장(판매 페이지 기준)",
  voltageMin: 2.8, voltageMax: 4.2, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: mah, interface: ["전원"], i2cAddresses: [],
  pins: [pin("+", ["passive"]), pin("-", ["ground"])], dimensionsMm: size, renderer: fallback,
  warnings: [
    `충전 한도 전압 4.20V, 방전 종지 전압 2.80V, 공칭 3.70V예요. 치수는 사양서의 최대값(${size[0]}×${size[1]}×${size[2]}mm)이에요.`,
    `표준 충전 전류는 0.2C(${chargeMa}mA), 최대 충전·방전 전류는 1C(${mah}mA)예요. 충전 모듈의 충전 전류가 ${mah}mA보다 크면 이 전지를 쓰면 안 돼요.`,
    "충전은 0~45℃에서만 해요. 리튬 전용(CC/CV) 충전기로만 충전해요.",
    "JST-PH 커넥터의 +/− 방향은 제조사마다 반대일 수 있어요. 꽂기 전에 빨간 선 위치를 보드 표시와 맞춰요.",
    "보호회로(과충전·과전류·저전압) 내장은 판매 페이지에 적힌 내용이에요. 다른 판매처의 같은 크기 전지는 보호회로가 없을 수 있어요."
  ],
  sourceUrls: [sheet, `https://www.sparkfun.com/products/${sku}`], verifiedAt: VERIFIED
});

const emptyCard = (id: string, model: string, aliases: string[], type: PartCard["type"], compat: string, iface: string[], warnings: string[], sourceUrls: string[], extra: Partial<PartCard> = {}): PartCard => ({
  id, model, aliases, type, boardCompatibility: compat, voltageMin: null, voltageMax: null, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null,
  interface: iface, i2cAddresses: [], pins: [], dimensionsMm: null, renderer: fallback, warnings: [...warnings, NO_ACCESS], sourceUrls, verifiedAt: null, ...extra
});

// Pimoroni의 광학 흐름 센서 두 가지. 기판과 핀은 같고 칩과 초점 거리가 다르다. 값은 Pimoroni 제품 페이지에서 읽었다.
const opticalFlow = (id: string, model: string, aliases: string[], compat: string, size: [number, number, number], slug: string, own: string[]): PartCard => ({
  id, model, aliases, type: "sensor", boardCompatibility: compat,
  voltageMin: 3, voltageMax: 5, logicVoltage: null, typicalCurrentMa: 6, maxCurrentMa: null, interface: ["SPI"], i2cAddresses: [],
  pins: [pin("3-5V", ["power_in"], { aliases: ["VCC", "VIN", "3V3", "5V"] }), pin("CS", ["spi"]), pin("SCK", ["spi"], { aliases: ["SCLK", "CLK"] }), pin("MOSI", ["spi"]), pin("MISO", ["spi"]), pin("INT", ["signal"]), pin("GND", ["ground"])],
  dimensionsMm: size, renderer: fallback,
  warnings: [
    ...own,
    "전원은 3~5V, 신호는 3.3V와 5V 보드 모두에 쓸 수 있고 역전압 보호가 있어요. 전류는 보통 6mA예요.",
    "핀은 3-5V·CS·SCK·MOSI·MISO·INT·GND 일곱 개예요. 라즈베리파이에서는 CS를 GPIO7, SCK를 GPIO11, MOSI를 GPIO10, MISO를 GPIO9, INT를 GPIO19에 이으면 제조사 라이브러리의 기본값과 같아요.",
    "PMW3901과 PAA5100JE는 같은 라이브러리를 쓰지만 초기화가 달라요. 코드에서 칩을 맞게 골라야 해요.",
    "값은 만든 회사(Pimoroni)의 제품 판매 페이지 기준이에요. 칩 제조사(PixArt)의 데이터시트는 열지 못했어요."
  ],
  sourceUrls: [`https://shop.pimoroni.com/products/${slug}`, "https://raw.githubusercontent.com/pimoroni/pmw3901-python/main/README.md"], verifiedAt: VERIFIED
});

export const FIVE_PROJECT_CARDS: PartCard[] = [
  // ───────────────────────── 보드 ─────────────────────────
  {
    id: "raspberry-pi-zero-2-w", model: "Raspberry Pi Zero 2 W", aliases: ["Pi Zero 2 W", "Zero 2 W", "Zero 2 WH", "RPi Zero 2 W", "라즈베리파이 제로 2 W", "라즈베리 파이 제로 2", "라즈베리파이 제로", "파이 제로 2", "리눅스 보드", "리눅스 미니컴퓨터"], type: "board",
    boardCompatibility: "리눅스 컴퓨터(Raspberry Pi OS) · Python(gpiozero) · Wi-Fi 2.4GHz·블루투스 4.2 · 40핀 헤더(핀이 안 달린 판도 있음)",
    voltageMin: 5, voltageMax: 5.1, logicVoltage: 3.3, typicalCurrentMa: 350, maxCurrentMa: null, interface: ["GPIO", "I2C", "SPI", "UART", "PWM", "I2S(PCM)", "Wi-Fi", "Bluetooth", "micro USB(전원)", "micro USB(OTG)", "mini HDMI", "CSI 카메라(22핀)", "microSD"], i2cAddresses: [],
    pins: [...piHeaderPins(), pin("CSI", ["signal"], { aliases: ["CAM", "CAMERA"] }), pin("USB", ["signal"], { aliases: ["USB_OTG"] })], dimensionsMm: [65, 30, null], renderer: fallback,
    warnings: [
      ...PI_COMMON_WARNINGS,
      "GPIO 한 핀에서 뽑을 수 있는 전류는 최대 16mA, 모든 GPIO를 합쳐 최대 50mA예요.",
      "전원은 micro USB로 5V(공식 문서 5.1V)를 넣어요. 권장 전원은 2A 이상(제품 문서 2.5A)이고, 보드만 켰을 때 약 350mA를 써요.",
      "카메라 커넥터는 22핀 0.5mm 간격의 작은 것이에요. 15핀 카메라는 전용 케이블(Standard-Mini)이 필요해요.",
      "RAM이 512MB예요. 큰 언어 모델을 이 보드 안에서 돌리기는 어려워요.",
      "3V3 핀에서 뽑을 수 있는 전류 한도는 공식 문서에서 찾지 못했어요. 작은 센서·화면 정도만 물리고, 큰 부하는 따로 전원을 써요."
    ],
    // ramMb 512: 같은 카드의 출처(제품 문서)에 적힌 메모리. 기기에서 AI를 돌릴 수 있는지 견줄 때 쓴다(lib/unit-setup.ts)
    board: { platform: "linux", ioRecommendedMa: null, ioAbsoluteMaxMa: 16, rail3v3MaxMa: null, rail5vMaxMa: null, ioTolerates5V: false, ioTotalMaxMa: 50, ramMb: 512 },
    unverified: ["3V3 핀 전류 한도", "5V 핀 전류 한도", "보드 높이"],
    sourceUrls: [...PI_SOURCES, `${RPI_DOCS}/computers/zero/zero-models.adoc`, "https://cdn.sparkfun.com/assets/f/8/d/a/c/Raspberry_Pi_Zero_2_W_Product_Brief.pdf"], verifiedAt: VERIFIED
  },
  {
    id: "raspberry-pi-5", model: "Raspberry Pi 5", aliases: ["Pi 5", "RPi 5", "Raspberry Pi 5 8GB", "라즈베리파이 5", "라즈베리 파이 5", "파이 5", "리눅스 컴퓨터 보드"], type: "board",
    boardCompatibility: "리눅스 컴퓨터(Raspberry Pi OS) · Python(gpiozero) · 카메라·디스플레이 커넥터 2개 · USB 4개 · 40핀 헤더",
    voltageMin: 5, voltageMax: 5.1, logicVoltage: 3.3, typicalCurrentMa: 800, maxCurrentMa: 5000, interface: ["GPIO", "I2C", "SPI", "UART", "PWM", "I2S(PCM)", "Wi-Fi", "Bluetooth", "USB-C(전원, PD)", "USB 3.0 ×2", "USB 2.0 ×2", "이더넷", "CSI/DSI(22핀) ×2", "PCIe", "microSD"], i2cAddresses: [],
    pins: [...piHeaderPins(), pin("CAM0", ["signal"], { aliases: ["CAM/DISP0", "CSI0"] }), pin("CAM1", ["signal"], { aliases: ["CAM/DISP1", "CSI1"] }), pin("USB_5V", ["power_5v"], { aliases: ["USB", "USB_A"] })], dimensionsMm: [85, 56, null], renderer: fallback,
    warnings: [
      ...PI_COMMON_WARNINGS,
      "전원은 USB-C로 5V 5A(25W)를 권장해요. 5V 3A(15W)로도 켜지지만, 그러면 USB에 꽂은 장치 전체가 600mA까지만 쓸 수 있어요. 5A 전원이면 1.6A까지예요.",
      "전지로 켤 때도 같아요. 강압 모듈이 5V 3A밖에 못 주면 USB 카메라·마이크·저장장치가 전류 부족으로 끊길 수 있어요. USB 전류는 팬 헤더와 나눠 써요.",
      "GPIO 핀 하나의 전류 한도는 공식 문서에 '정해지지 않음'이에요. 모든 GPIO 합계는 50mA예요. 구동 세기 12mA 설정에서도 최대 40.5mA까지 흘러 들어올 수 있으니, LED에는 저항을 꼭 달아요.",
      "카메라 커넥터(CAM/DISP0·1)는 22핀 작은 것이에요. 15핀 카메라는 전용 케이블(Standard-Mini)이 필요해요.",
      "보드만 켰을 때 약 800mA를 써요. 일을 시키면 훨씬 더 써서, 방열판이나 팬이 필요할 수 있어요.",
      "3V3 핀에서 뽑을 수 있는 전류 한도는 공식 문서에서 찾지 못했어요."
    ],
    // ramMb는 비워 둔다: 라즈베리 파이 5는 메모리가 판마다 달라서(2·4·8·16GB) 카드 하나로 값을 정할 수 없다
    board: { platform: "linux", ioRecommendedMa: null, ioAbsoluteMaxMa: null, rail3v3MaxMa: null, rail5vMaxMa: null, ioTolerates5V: false, ioTotalMaxMa: 50, ramMb: null },
    unverified: ["GPIO 핀당 전류 한도(공식 문서에 '정해지지 않음')", "3V3 핀 전류 한도", "5V 핀 전류 한도", "보드 높이"],
    sourceUrls: [...PI_SOURCES, `${RPI_DOCS}/computers/raspberry-pi/usb-bus-on-raspberry-pi.adoc`, `${RPI_DOCS}/computers/sbcs/sbc-models.adoc`, "https://cdn.sparkfun.com/assets/9/9/0/d/e/raspberry-pi-5-product-brief.pdf"], verifiedAt: VERIFIED
  },
  {
    id: "xiao-esp32c3", model: "Seeed Studio XIAO ESP32C3", aliases: ["XIAO ESP32C3", "XIAO ESP32-C3", "XIAO C3", "샤오 ESP32C3", "시아오 ESP32C3", "ESP32C3 소형 보드"], type: "board",
    boardCompatibility: "Arduino IDE(ESP32 보드 패키지) · Wi-Fi 2.4GHz·BLE 5 · 리튬 전지 충전 회로 내장",
    voltageMin: 5, voltageMax: 5, logicVoltage: 3.3, typicalCurrentMa: 75, maxCurrentMa: null, interface: ["GPIO", "I2C", "SPI", "UART", "Wi-Fi", "BLE", "USB-C", "전지 패드(BAT)"], i2cAddresses: [],
    // 공식 보드 정의(arduino-esp32 variants/XIAO_ESP32C3/pins_arduino.h): A0~A2 = D0~D2, SDA = D4, SCL = D5, TX = D6, RX = D7, SCK·MISO·MOSI = D8·D9·D10.
    pins: xiaoPins((name) => [
      "gpio", ...(/^D[0-2]$/.test(name) ? ["analog" as const] : []), ...(name === "D4" ? ["i2c_sda" as const] : []), ...(name === "D5" ? ["i2c_scl" as const] : []),
      ...(name === "D6" || name === "D7" ? ["uart" as const] : []), ...(/^D(8|9|10)$/.test(name) ? ["spi" as const] : [])
    ]), dimensionsMm: [21, 17.8, null], renderer: fallback, backPads: { ...XIAO_BACK_PADS, near: [[7.63, 2.28], [10.17, 2.28], [7.63, 4.82], [10.17, 4.82], [7.63, 7.36], [10.17, 7.36]] },
    warnings: [
      "GPIO는 3.3V예요. 5V 신호를 직접 넣으면 안 돼요(칩 입력 상한 VDD+0.3V).",
      "아날로그 입력은 D0·D1·D2만 써요. D3도 ADC지만 ADC2라서 값이 틀릴 수 있다고 공식 위키가 알려요.",
      "D0(GPIO2)·D8(GPIO8)·D9(GPIO9)는 부팅 모드를 정하는 핀이에요. 켜질 때 이 핀을 당기는 회로를 달면 업로드나 부팅이 안 될 수 있어요.",
      "전지는 뒷면 BAT 패드에 3.7V 리튬 전지를 납땜해요. 충전 전류가 380mA(빠른 충전)라서, 최대 충전 전류가 그보다 작은 전지(예: 110mAh는 110mA)는 이 보드로 충전하면 안 돼요.",
      "전지 전압을 읽는 핀이 따로 없어요. 재려면 분압 저항(200kΩ 두 개)을 A0에 달아야 해요.",
      "3V3 핀 출력은 최대 500mA예요(위키의 다른 줄에는 700mA라고도 적혀 있어 낮은 쪽을 썼어요). Wi-Fi를 쓸 때 보드가 약 75mA를 써요. 깊은 잠에서는 약 44µA예요.",
      "5V 핀에 밖에서 전원을 넣을 때는 다이오드를 거쳐야 해요(위키 안내).",
      XIAO_POS_NOTE
    ],
    board: { platform: "arduino", ioRecommendedMa: null, ioAbsoluteMaxMa: null, rail3v3MaxMa: 500, rail5vMaxMa: null, ioTolerates5V: false },
    unverified: ["보드 높이", "GPIO 핀당 전류 한도"],
    sourceUrls: ["https://raw.githubusercontent.com/Seeed-Studio/wiki-documents/docusaurus-version/sites/en/docs/Sensor/SeeedStudio_XIAO/SeeedStudio_XIAO_ESP32C3/XIAO_ESP32C3_Getting_Started.md", "https://raw.githubusercontent.com/espressif/arduino-esp32/master/variants/XIAO_ESP32C3/pins_arduino.h", "https://www.espressif.com/sites/default/files/documentation/esp32-c3_datasheet_en.pdf"], verifiedAt: VERIFIED
  },
  {
    id: "xiao-nrf52840-sense", model: "Seeed Studio XIAO nRF52840 Sense", aliases: ["XIAO nRF52840", "XIAO nRF52840 Sense", "XIAO BLE", "XIAO BLE Sense", "샤오 nRF52840", "시아오 nRF52840", "nRF52840 소형 보드"], type: "board",
    boardCompatibility: "Arduino IDE(Seeed nRF52 보드 패키지) · BLE 5 · 6축 IMU(LSM6DS3TR-C)와 마이크 내장(Sense) · 리튬 전지 충전 회로 내장 · Wi-Fi 없음",
    voltageMin: 5, voltageMax: 5, logicVoltage: 3.3, typicalCurrentMa: null, maxCurrentMa: null, interface: ["GPIO", "I2C", "SPI", "UART", "BLE", "NFC", "USB-C", "전지 패드(BAT)", "내장 IMU", "내장 PDM 마이크"], i2cAddresses: [],
    // 공식 보드 정의(Seeed-Studio/Adafruit_nRF52_Arduino variants/Seeed_XIAO_nRF52840_Sense): A0~A5 = D0~D5, SDA = D4, SCL = D5, TX = D6, RX = D7, SCK·MISO·MOSI = D8·D9·D10.
    pins: xiaoPins((name) => [
      "gpio", ...(/^D[0-5]$/.test(name) ? ["analog" as const] : []), ...(name === "D4" ? ["i2c_sda" as const] : []), ...(name === "D5" ? ["i2c_scl" as const] : []),
      ...(name === "D6" || name === "D7" ? ["uart" as const] : []), ...(/^D(8|9|10)$/.test(name) ? ["spi" as const] : [])
    ]), dimensionsMm: [21, 17.8, null], renderer: fallback, backPads: XIAO_BACK_PADS,
    warnings: [
      "GPIO는 3.3V예요. 5V 신호를 직접 넣으면 안 돼요(nRF52840 입력 상한 VDD+0.3V).",
      "Wi-Fi가 없어요. 무선은 블루투스(BLE)만 돼요. 여러 노드를 컴퓨터에 바로 붙이려면 BLE로 설계해야 해요.",
      "Sense 판에는 6축 IMU(LSM6DS3TR-C)와 PDM 마이크가 들어 있어요. 보드 안의 I2C로 이어져 있어 따로 배선하지 않아요. 지자기 센서는 없어서 방향(북쪽)은 알 수 없어요.",
      "전지 충전 전류는 약 50mA(기본) 또는 100mA로 고를 수 있어요(P0.13). 작은 전지에 맞아요. 충전 칩은 BQ25101이에요.",
      "전지 전압은 P0.14를 LOW로 둔 채 P0.31로 읽어요. 충전 중에 P0.14를 HIGH로 두면 P0.31이 3.6V 한도를 넘을 수 있다고 위키가 경고해요.",
      XIAO_POS_NOTE
    ],
    board: { platform: "arduino", ioRecommendedMa: null, ioAbsoluteMaxMa: null, rail3v3MaxMa: null, rail5vMaxMa: null, ioTolerates5V: false },
    unverified: ["3V3 핀 전류 한도", "보드 높이", "보드가 쓰는 전류", "GPIO 핀당 전류 한도"],
    sourceUrls: ["https://raw.githubusercontent.com/Seeed-Studio/wiki-documents/docusaurus-version/sites/en/docs/Sensor/SeeedStudio_XIAO/SeeedStudio_XIAO_nRF52840-Sense/XIAO_BLE.md", "https://raw.githubusercontent.com/Seeed-Studio/Adafruit_nRF52_Arduino/master/variants/Seeed_XIAO_nRF52840_Sense/variant.h", "https://raw.githubusercontent.com/Seeed-Studio/Adafruit_nRF52_Arduino/master/variants/Seeed_XIAO_nRF52840_Sense/variant.cpp", "https://cdn.sparkfun.com/assets/e/c/3/1/7/Nano_BLE_MCU-nRF52840_PS_v1.1.pdf"], verifiedAt: VERIFIED
  },
  {
    id: "esp32-c3-supermini", model: "ESP32-C3 SuperMini (여러 제조사)", aliases: ["ESP32-C3 SuperMini", "ESP32C3 Super Mini", "C3 슈퍼미니", "ESP32-C3 슈퍼미니", "슈퍼미니", "nologo esp32c3 super mini"], type: "board",
    boardCompatibility: "Arduino IDE(ESP32 보드 패키지, 보드 'Nologo ESP32C3 SuperMini') · Wi-Fi 2.4GHz·BLE 5 · 제조사마다 조금씩 다름",
    voltageMin: null, voltageMax: null, logicVoltage: 3.3, typicalCurrentMa: null, maxCurrentMa: null, interface: ["GPIO", "I2C", "SPI", "UART", "Wi-Fi", "BLE", "USB-C"], i2cAddresses: [],
    // 공식 보드 정의(arduino-esp32 variants/nologo_esp32c3_super_mini/pins_arduino.h): LED 8, TX 21, RX 20, SDA 8, SCL 9, SS 7, MOSI 6, MISO 5, SCK 4, A0~A5 = GPIO0~5.
    pins: [
      ...[0, 1, 2, 3].map((n) => pin(`GPIO${n}`, ["gpio", "analog"], { aliases: [`A${n}`, `IO${n}`, `${n}`] })),
      pin("GPIO4", ["gpio", "analog", "spi"], { aliases: ["A4", "SCK", "IO4", "4"] }), pin("GPIO5", ["gpio", "analog", "spi"], { aliases: ["A5", "MISO", "IO5", "5"] }),
      pin("GPIO6", ["gpio", "spi"], { aliases: ["MOSI", "IO6", "6"] }), pin("GPIO7", ["gpio", "spi"], { aliases: ["SS", "IO7", "7"] }),
      pin("GPIO8", ["gpio", "i2c_sda"], { aliases: ["SDA", "IO8", "8"] }), pin("GPIO9", ["gpio", "i2c_scl"], { aliases: ["SCL", "IO9", "9"] }), pin("GPIO10", ["gpio"], { aliases: ["IO10", "10"] }),
      pin("GPIO20", ["gpio", "uart"], { aliases: ["RX", "IO20", "20"] }), pin("GPIO21", ["gpio", "uart"], { aliases: ["TX", "IO21", "21"] }),
      pin("5V", ["power_5v"]), pin("3V3", ["power_3v3"], { aliases: ["3.3V"] }), pin("GND", ["ground"], { aliases: ["G"] })
    ], dimensionsMm: null, renderer: fallback,
    warnings: [
      "이름이 같아도 제조사마다 보드가 조금씩 달라요. 핀 번호와 기능은 아두이노 ESP32 패키지의 공식 보드 정의를 따랐고, 내 보드의 인쇄와 맞는지 꼭 확인해요.",
      "GPIO는 3.3V예요. 5V 신호를 직접 넣으면 안 돼요.",
      "GPIO8은 내장 LED이자 기본 SDA이고, GPIO2·GPIO8·GPIO9는 부팅 모드를 정하는 핀이에요. 이 핀들에 외부 회로를 달 때 조심해요.",
      "전지 충전 회로가 없어요. 전지로 쓰려면 충전·보호 모듈과 3.3V를 만드는 회로를 따로 달아야 해요.",
      "입력 전압, 3V3 핀 전류 한도, 치수, 헤더에 실제로 나온 핀은 공식 문서가 없어 확인하지 못했어요. 판매 페이지의 핀 그림으로 확인해 주세요."
    ],
    board: { platform: "arduino", ioRecommendedMa: null, ioAbsoluteMaxMa: null, rail3v3MaxMa: null, rail5vMaxMa: null, ioTolerates5V: false },
    unverified: ["헤더에 실제로 나온 핀", "3V3 핀 전류 한도", "5V·3V3 핀 표기"],
    sourceUrls: ["https://raw.githubusercontent.com/espressif/arduino-esp32/master/variants/nologo_esp32c3_super_mini/pins_arduino.h", "https://raw.githubusercontent.com/zephyrproject-rtos/zephyr/main/boards/others/esp32c3_supermini/doc/index.rst", "https://www.espressif.com/sites/default/files/documentation/esp32-c3_datasheet_en.pdf"], verifiedAt: VERIFIED
  },

  // ───────────────────────── 움직임 센서 ─────────────────────────
  {
    id: "bno08x-imu", model: "BNO085/BNO086 9축 융합 IMU 모듈 (SparkFun VR IMU, Qwiic)", aliases: ["BNO085", "BNO086", "BNO080", "BNO08x", "BNO 085", "9축 IMU", "9축 융합 센서", "방향 센서", "VR IMU", "회전 벡터 센서"], type: "sensor",
    boardCompatibility: "I2C(주소 0x4B 또는 0x4A) · 3.3V 전용 · 센서 안에서 방향(쿼터니언)을 계산해 줌",
    voltageMin: 2.4, voltageMax: 3.6, logicVoltage: 3.3, typicalCurrentMa: 11, maxCurrentMa: null, interface: ["I2C", "SPI", "UART"], i2cAddresses: ["0x4B", "0x4A"],
    pins: [pin("3V3", ["power_3v3"], { aliases: ["VIN", "VCC", "3.3V"] }), pin("GND", ["ground"]), pin("SDA", ["i2c_sda"]), pin("SCL", ["i2c_scl"]), pin("INT", ["signal"], { aliases: ["H_INTN"] }), pin("RST", ["signal"], { aliases: ["NRST"] }), pin("WAK", ["signal"], { aliases: ["WAKE"] }), pin("BOOT", ["signal"], { aliases: ["BT"] })],
    dimensionsMm: [25.4, 30.48, null], renderer: fallback,
    warnings: [
      "3.3V 전용이에요(동작 2.4~3.6V). 5V를 넣으면 망가져요. 5V 보드에는 레벨 시프터가 필요해요.",
      "주소는 기본 0x4B, 점퍼로 0x4A예요. 한 버스에 두 개까지만 달 수 있어요. 노드마다 보드가 따로 있으면 문제없어요.",
      "전류 11mA는 9축 융합을 초당 100번 낼 때의 칩 기준(VDDIO 3.5mA + VDD 7.5mA, BNO080 데이터시트)이에요.",
      "칩 숫자는 BNO080 데이터시트 v1.3에서 읽었어요. BNO085·BNO086 전용 데이터시트(v1.16)는 열지 못했어요. 스파크펀 문서는 셋을 같은 계열로 다뤄요.",
      "모듈에는 RST(LOW로 당기면 리셋), INT(준비되면 LOW), WAK, BOOT 핀이 따로 나와 있어요(스파크펀 하드웨어 문서). BOOT를 LOW로 둔 채 켜면 펌웨어 올리기 모드로 들어가니 평소에는 잇지 않아요.",
      "스파크펀 문서는 한 버스에 BNO086을 두 개 다는 것과 Qwiic 멀티플렉서를 거치는 것을 권하지 않아요. I2C 선에는 2.2kΩ 풀업이 달려 있어요.",
      "이 치수는 스파크펀 모듈(25.4×30.48mm)이에요. Adafruit BNO085 모듈은 전압·기본 주소·핀 순서가 달라서 카드가 따로 있어요(bno085-adafruit)."
    ],
    unverified: ["BNO085·BNO086 전용 데이터시트의 전류 값"],
    sourceUrls: ["https://www.sparkfun.com/products/22857", "https://cdn.sparkfun.com/assets/1/3/4/5/9/BNO080_Datasheet_v1.3.pdf", "https://docs.sparkfun.com/SparkFun_VR_IMU_Breakout_BNO086_QWIIC/hardware_overview/"], verifiedAt: VERIFIED
  },
  {
    id: "bno085-adafruit", model: "BNO085 9축 융합 IMU 모듈 (Adafruit 4754, STEMMA QT)", aliases: ["Adafruit BNO085", "BNO085 Adafruit", "Adafruit 4754", "BNO085 STEMMA QT", "9축 융합 센서(Adafruit)", "방향 센서 BNO085"], type: "sensor",
    boardCompatibility: "I2C(기본 주소 0x4A) · 전원과 신호 3~5V(레귤레이터·레벨 시프터 내장) · 센서 안에서 방향(쿼터니언)을 계산해 줌",
    voltageMin: 3, voltageMax: 5, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["I2C", "SPI", "UART"], i2cAddresses: ["0x4A", "0x4B"],
    pins: [
      pin("VIN", ["power_in"], { aliases: ["VCC", "Vin"] }), pin("3Vo", ["passive"], { aliases: ["3V3", "3VO"] }), pin("GND", ["ground"]), pin("SCL", ["i2c_scl"], { aliases: ["SCK", "RX"] }), pin("SDA", ["i2c_sda"], { aliases: ["MISO", "TX"] }), pin("INT", ["signal"]),
      pin("BT", ["signal"], { aliases: ["BOOT"] }), pin("P0", ["signal"], { aliases: ["PS0"] }), pin("P1", ["signal"], { aliases: ["PS1"] }), pin("RST", ["signal"]), pin("DI", ["signal"], { aliases: ["MOSI"] }), pin("CS", ["signal"])
    ], dimensionsMm: [25.6, 22.7, 4.6], renderer: fallback,
    warnings: [
      "이 카드는 Adafruit 모듈(제품 4754) 기준이에요. 기판 인쇄는 한쪽 줄이 VIN·3Vo·GND·SCL·SDA·INT, 다른 줄이 BT·P0·P1·RST·DI·CS예요(Adafruit 설계 파일).",
      "전원과 신호 모두 3~5V로 쓸 수 있어요(기판 인쇄 'VLogic/Vcc: 3-5VDC', 레귤레이터와 레벨 시프터 내장). 3Vo는 3.3V가 나오는 핀이에요.",
      "기본 주소가 0x4A예요(Adafruit 회로도). 스파크펀 모듈은 기본이 0x4B라서, 코드의 주소가 모듈과 맞는지 확인해요.",
      "I2C로 쓸 때는 VIN·GND·SCL·SDA 네 선이면 돼요. STEMMA QT(Qwiic) 커넥터가 두 개 있어 납땜 없이도 이을 수 있어요.",
      "기판 25.6×22.7×4.6mm, 무게 2.5g이에요(제품 판매 페이지 기준).",
      "쓰는 전류는 판매 페이지에 없어요. 칩 기준 값은 bno08x-imu 카드의 경고를 봐요."
    ],
    unverified: ["쓰는 전류"],
    sourceUrls: ["https://www.adafruit.com/product/4754", "https://github.com/adafruit/Adafruit-BNO085-PCB"], verifiedAt: VERIFIED
  },
  {
    id: "bno055-adafruit", model: "BNO055 9축 융합 IMU 모듈 (Adafruit 2472 / STEMMA QT판 4646)", aliases: ["BNO055", "BNO-055", "BNO 055", "Adafruit BNO055", "Adafruit 2472", "Adafruit 4646", "절대 방향 센서", "9축 방향 센서 BNO055"], type: "sensor",
    boardCompatibility: "I2C(주소 0x28, 바꾸면 0x29) · 전원 3~5V(레귤레이터 내장) · 센서 안에서 방향(쿼터니언·오일러 각)을 계산해 줌",
    voltageMin: 3, voltageMax: 5, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["I2C"], i2cAddresses: ["0x28", "0x29"],
    pins: [
      pin("VIN", ["power_in"], { aliases: ["Vin", "VCC"] }), pin("3Vo", ["passive"], { aliases: ["3V", "3V3", "3VO"] }), pin("GND", ["ground"]), pin("SDA", ["i2c_sda"]), pin("SCL", ["i2c_scl"]), pin("RST", ["signal"]),
      pin("PS0", ["signal"]), pin("PS1", ["signal"]), pin("INT", ["signal"]), pin("ADR", ["signal"])
    ], dimensionsMm: [20, 27, 4], renderer: fallback,
    warnings: [
      "이 카드는 Adafruit 모듈 기준이에요. 기판 인쇄는 Vin·3Vo·GND·SDA·SCL·RST 여섯 핀과 PS0·PS1·INT·ADR 네 핀이에요(Adafruit 설계 파일). 두 판(2472, 4646)은 SDA·SCL의 순서가 서로 달라요. 실물 인쇄를 보고 이어요.",
      "Vin은 3~5V예요. SDA·SCL·RST는 5V 신호를 받아도 돼요(기판 인쇄 'Vin: 3-5V DC', 'SDA/SCL/RST: 5V ok'). PS0·PS1·INT·ADR 쪽은 3V 신호만 돼요. 5V 보드의 핀을 이쪽에 바로 잇지 않아요.",
      "주소는 기본 0x28이에요. ADR 핀(STEMMA QT판은 뒷면 점퍼도 있음)으로 0x29로 바꿔요. 한 버스에 두 개까지 달 수 있어요.",
      "3Vo는 3.3V가 나오는 핀이에요. 전원을 넣는 곳이 아니에요.",
      "치수 20×27×4mm와 무게 3g은 제품 2472의 판매 페이지 기준이에요. STEMMA QT판(4646)의 치수는 판매 페이지에 없어 확인하지 못했어요.",
      "칩 제조사(Bosch)의 데이터시트는 이 작업 환경에서 열리지 않아, 쓰는 전류와 칩의 전압 한도는 넣지 않았어요.",
      "BNO085(bno08x-imu, bno085-adafruit)와는 칩도 라이브러리도 달라요. 코드가 서로 바꿔 쓰이지 않아요."
    ],
    unverified: ["쓰는 전류", "STEMMA QT판(4646)의 치수"],
    sourceUrls: ["https://www.adafruit.com/product/2472", "https://www.adafruit.com/product/4646", "https://github.com/adafruit/Adafruit-BNO055-Breakout-PCB"], verifiedAt: VERIFIED
  },
  {
    id: "icm20948-qwiic", model: "ICM-20948 9축 IMU 모듈 (SparkFun 9DoF, Qwiic)", aliases: ["ICM-20948", "ICM20948", "ICM 20948", "9DoF IMU", "9축 센서", "가속도 자이로 지자기"], type: "sensor",
    boardCompatibility: "I2C(주소 0x69, 점퍼로 0x68) · 3.3V · 가속도·자이로·지자기 원시값(방향 계산은 보드가 함)",
    voltageMin: 1.95, voltageMax: 3.6, logicVoltage: 3.3, typicalCurrentMa: 3.11, maxCurrentMa: null, interface: ["I2C", "SPI"], i2cAddresses: ["0x69", "0x68"],
    pins: [pin("3V3", ["power_3v3"], { aliases: ["VIN", "VCC", "3.3V"] }), pin("GND", ["ground"]), pin("SDA", ["i2c_sda"], { aliases: ["DA"] }), pin("SCL", ["i2c_scl"], { aliases: ["CL"] }), pin("INT", ["signal"]), pin("AD0", ["signal"], { aliases: ["ADR"] })],
    dimensionsMm: null, renderer: fallback,
    warnings: [
      "칩 자체의 신호 전압(VDDIO)은 1.71~1.95V예요. 이 모듈은 레귤레이터와 레벨 변환 회로가 있어서 3.3V로 쓸 수 있어요. 칩만 있는 판을 3.3V에 바로 이으면 안 돼요.",
      "주소는 기본 0x69, 점퍼를 바꾸면 0x68이에요. MPU-6050(0x68/0x69)과 한 버스에 달면 겹칠 수 있어요.",
      "전류 3.11mA는 9축을 모두 켰을 때(DMP 끔, 1.8V)의 칩 기준이에요. 모듈의 레귤레이터 몫은 들어 있지 않아요.",
      "방향(쿼터니언)을 센서가 직접 주지 않아요. 보드에서 융합 계산을 하거나 칩의 DMP 펌웨어를 올려야 해요.",
      "동작 전압 1.95~3.6V와 주소는 스파크펀 모듈 제품 페이지 기준이에요. 모듈 치수와 핀 순서는 확인하지 못했어요."
    ],
    unverified: ["핀 표기와 순서"],
    sourceUrls: ["https://www.sparkfun.com/products/15335", "https://cdn.sparkfun.com/assets/8/4/6/4/2/ds-000189-icm-20948-datasheet-2024.pdf"], verifiedAt: VERIFIED
  },
  {
    id: "lsm6dso-qwiic", model: "LSM6DSO 6축 IMU 모듈 (SparkFun 6DoF, Qwiic)", aliases: ["LSM6DSO", "LSM6DS3", "LSM6DS", "LSM6DSOX", "6축 IMU", "6DoF", "소형 IMU", "가속도 자이로 센서"], type: "sensor",
    boardCompatibility: "I2C(주소 0x6B, 바꾸면 0x6A) · 3.3V 전용 · 전류가 아주 작음",
    voltageMin: 1.71, voltageMax: 3.6, logicVoltage: 3.3, typicalCurrentMa: 0.55, maxCurrentMa: null, interface: ["I2C", "SPI"], i2cAddresses: ["0x6B", "0x6A"],
    pins: [pin("3V3", ["power_3v3"], { aliases: ["VIN", "VCC", "VDD", "3.3V"] }), pin("GND", ["ground"]), pin("SDA", ["i2c_sda"]), pin("SCL", ["i2c_scl"]), pin("INT1", ["signal"]), pin("INT2", ["signal"])],
    dimensionsMm: null, renderer: fallback,
    warnings: [
      "3.3V 전용이에요. 약 3.6V보다 높은 전압을 주면 칩이 영구히 망가질 수 있어요(절대 최대 4.8V). 5V 보드에는 레벨 시프터가 필요해요.",
      "주소는 기본 0x6B예요. SDO/SA0를 GND에 두면 0x6A가 돼요.",
      "전류 0.55mA는 가속도와 자이로를 모두 고성능 모드로 켰을 때(1.8V)의 칩 기준이에요.",
      "지자기 센서가 없어요. 수평 방향(요)은 시간이 지나면 틀어져요. 방향 계산은 보드에서 해요.",
      "같은 계열의 LSM6DS3·LSM6DS3TR-C·LSM6DSOX는 칩이 달라요. 이 카드의 숫자는 LSM6DSO 데이터시트 값이에요.",
      "모듈 치수와 핀 순서는 확인하지 못했어요."
    ],
    unverified: ["핀 표기와 순서"],
    sourceUrls: ["https://www.sparkfun.com/products/18020", "https://cdn.sparkfun.com/assets/c/f/9/d/1/lsm6dso_datasheet.pdf"], verifiedAt: VERIFIED
  },

  // ───────────────────────── 압력·여러 센서 읽기 ─────────────────────────
  {
    id: "fsr-400", model: "Interlink FSR 400 소형 압력 센서", aliases: ["FSR 400", "FSR400", "소형 FSR", "작은 압력 센서", "박막 압력 센서", "소형 압력 센서", "필압 센서"], type: "sensor",
    boardCompatibility: "아날로그 핀 · 고정 저항과 분압 회로 · 아주 작고 얇음",
    voltageMin: null, voltageMax: null, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["아날로그 입력(분압)"], i2cAddresses: [],
    pins: [pin("1", ["passive"]), pin("2", ["passive"])], dimensionsMm: [7.62, 7.62, 0.35], renderer: fallback,
    warnings: [
      "센서 머리 지름 7.62mm, 누르는 곳(활성 영역) 지름은 약 4mm예요(활성 영역은 판매 페이지 기준). 두께는 0.35mm예요.",
      "0.1N(약 10g)부터 반응하고 10N(약 1kg)까지 재요. 누르지 않으면 저항이 10MΩ보다 커요.",
      "힘과 저항의 관계가 곧은 선이 아니고 부품마다 조금씩 달라요. 정확한 무게를 재는 데는 맞지 않고, 눌렀는지·얼마나 세게 눌렀는지를 보는 데 써요.",
      "단자에 직접 납땜하면 열로 망가질 수 있어요. 커넥터나 클립을 써요.",
      "꼬리(단자까지) 길이는 확인하지 못했어요."
    ],
    unverified: ["꼬리 길이"],
    sourceUrls: ["http://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/2010-10-26-DataSheet-FSR400-Layout2.pdf", "https://www.sparkfun.com/products/9673"], verifiedAt: VERIFIED
  },
  {
    id: "cd74hc4067-mux", model: "CD74HC4067 16채널 아날로그 멀티플렉서 모듈", aliases: ["CD74HC4067", "74HC4067", "HC4067", "아날로그 멀티플렉서", "멀티플렉서", "먹스", "MUX", "16채널 먹스"], type: "sensor",
    boardCompatibility: "아날로그 핀 1개 + 디지털 핀 4개로 센서 16개까지 · 2~6V",
    voltageMin: 2, voltageMax: 6, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["공통 신호 1선(SIG)", "채널 선택 디지털 4개(S0~S3)"], i2cAddresses: [],
    pins: [
      pin("VCC", ["power_in"]), pin("GND", ["ground"]), pin("SIG", ["analog"], { aliases: ["COM", "Z"] }), pin("EN", ["gpio"], { aliases: ["E"] }),
      ...[0, 1, 2, 3].map((n) => pin(`S${n}`, ["gpio"])), ...Array.from({ length: 16 }, (_, n) => pin(`C${n}`, ["passive"], { aliases: [`CHAN${n}`, `CH${n}`, `Y${n}`, `I${n}`] }))
    ], dimensionsMm: null, renderer: fallback,
    warnings: [
      "지나가는 신호 전압은 0V와 VCC 사이여야 해요. 3.3V 보드에서는 VCC를 3.3V에 이어요. 그래야 보드의 3.3V 신호로 채널 선택(S0~S3)도 확실히 돼요.",
      "켜진 채널의 저항이 약 70Ω(4.5V에서, 최대 160Ω)이에요. FSR 분압처럼 kΩ 단위 회로에서는 무시해도 돼요.",
      "EN을 HIGH로 두면 모든 채널이 끊겨요. 평소에는 GND에 이어요.",
      "스위치로 흐를 수 있는 전류는 ±25mA까지예요. 전원을 나르는 데 쓰지 않아요.",
      "FSR 여러 개를 읽을 때는 SIG 쪽에 분압 저항 하나만 달고, 채널을 바꾼 뒤 잠깐 기다렸다 읽어요.",
      "채널 핀 이름(C0~C15)과 모듈 치수는 모듈마다 달라요. 실물 인쇄로 확인해요."
    ],
    unverified: ["채널 핀 표기"],
    sourceUrls: ["https://cdn.sparkfun.com/assets/5/9/a/d/2/cd74hc4067.pdf", "https://www.sparkfun.com/products/9056"], verifiedAt: VERIFIED
  },

  // ───────────────────────── 진동과 구동 ─────────────────────────
  {
    id: "vibration-motor-coin-10mm", model: "코인형 진동 모터 10mm (3V)", aliases: ["진동 모터", "코인 진동 모터", "코인형 진동 모터", "동전 진동 모터", "Vibration Motor", "ERM 모터", "햅틱 모터"], type: "actuator",
    boardCompatibility: "보드 핀에 바로 못 이음 · 트랜지스터나 햅틱 드라이버 필요",
    voltageMin: 2.3, voltageMax: 3.6, logicVoltage: null, typicalCurrentMa: 60, maxCurrentMa: 60, interface: ["전원 켜고 끄기(트랜지스터 경유)"], i2cAddresses: [],
    pins: [pin("+", ["power_in"], { aliases: ["RED", "1"] }), pin("-", ["passive"], { aliases: ["BLUE", "BLK", "2"] })], dimensionsMm: [10, 10, 3.4], renderer: fallback, isMotor: true,
    warnings: [
      "정격 3.0V, 동작 2.3~3.6V, 전류 최대 60mA예요. 보드 GPIO 한 핀이 줄 수 있는 전류보다 커서 핀에 바로 이으면 안 돼요.",
      "구동 방법 ①: NPN 트랜지스터(BC337 등)로 GND 쪽을 끊고, 모터 양끝에 다이오드(1N4148 등)를 거꾸로 달아요. 베이스에는 약 1kΩ 저항을 달아요.",
      "구동 방법 ②: DRV2605L 햅틱 드라이버를 I2C로 써요. 떨림 세기와 무늬를 고를 수 있어요.",
      "완충한 리튬 전지(4.2V)는 이 모터의 최대 3.6V를 넘어요. 3.3V 줄에서 전원을 받아요.",
      "몸에 닿는 물건에서는 모터가 케이스 안에서 구르지 않게 붙여야 떨림이 잘 전해져요."
    ],
    sourceUrls: ["https://cdn.sparkfun.com/datasheets/Robotics/B1034.FL45-00-015.pdf", "https://www.sparkfun.com/products/8449"], verifiedAt: VERIFIED
  },
  {
    id: "drv2605l-haptic", model: "DRV2605L 햅틱 모터 드라이버 모듈", aliases: ["DRV2605L", "DRV2605", "햅틱 드라이버", "진동 모터 드라이버", "햅틱 모터 드라이버"], type: "actuator",
    boardCompatibility: "I2C(주소 0x5A 고정) · 2~5.2V · 코인형(ERM)·LRA 진동 모터 구동",
    voltageMin: 2, voltageMax: 5.2, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["I2C"], i2cAddresses: ["0x5A"],
    pins: [pin("VDD", ["power_in"], { aliases: ["VCC", "VIN"] }), pin("GND", ["ground"]), pin("SDA", ["i2c_sda"]), pin("SCL", ["i2c_scl"]), pin("IN", ["signal"], { aliases: ["IN/TRIG", "TRIG"] }), pin("EN", ["gpio"]), pin("OUT+", ["signal"], { aliases: ["O+", "MOTOR+"] }), pin("OUT-", ["signal"], { aliases: ["O-", "MOTOR-"] })],
    dimensionsMm: null, renderer: fallback,
    warnings: [
      "주소가 0x5A로 고정이라 한 버스에 하나만 달 수 있어요.",
      "모터는 OUT+와 OUT− 사이에 이어요. 둘 중 어느 쪽도 GND에 잇지 않아요.",
      "핀 이름은 칩 핀 기준이에요. 모듈 인쇄와 치수는 확인하지 못했어요."
    ],
    unverified: ["모듈 핀 표기", "동작 전류"],
    sourceUrls: ["https://cdn.sparkfun.com/datasheets/Robotics/drv2605l.pdf", "https://www.sparkfun.com/products/14538"], verifiedAt: VERIFIED
  },
  {
    id: "npn-bc337", model: "NPN 트랜지스터 BC337 (800mA)", aliases: ["BC337", "NPN 트랜지스터", "트랜지스터", "2N2222", "P2N2222A", "스위칭 트랜지스터"], type: "passive",
    boardCompatibility: "보드 핀으로 작은 모터·부저·LED 여러 개를 켜고 끌 때 · 베이스 저항 필요",
    voltageMin: null, voltageMax: 45, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 800, interface: ["스위치(베이스 전류로 제어)"], i2cAddresses: [],
    pins: [pin("C", ["passive"], { aliases: ["1", "COLLECTOR"] }), pin("B", ["passive"], { aliases: ["2", "BASE"] }), pin("E", ["passive"], { aliases: ["3", "EMITTER"] })], dimensionsMm: null, renderer: fallback,
    warnings: [
      "다리 순서는 1 컬렉터, 2 베이스, 3 이미터예요(데이터시트 그림 기준, 납작한 면을 보고 왼쪽부터인지는 실물 데이터시트로 확인해요).",
      "컬렉터 전류 최대 800mA, 컬렉터-이미터 전압 최대 45V예요.",
      "베이스에는 저항(약 1kΩ)을 꼭 달아요. 이미터는 GND, 부하는 전원과 컬렉터 사이에 둬요.",
      "모터·릴레이 같은 코일 부하에는 다이오드를 부하 양끝에 거꾸로 달아요.",
      "판매 페이지에는 P2N2222A를 그대로 바꿔 끼울 수 있다고 적혀 있어요. 2N2222 계열은 다리 순서가 다른 것도 있으니 확인해요."
    ],
    unverified: ["다리 방향(어느 면에서 본 순서인지)"],
    sourceUrls: ["https://cdn.sparkfun.com/datasheets/Components/General/BC337.pdf", "https://www.sparkfun.com/products/13689"], verifiedAt: VERIFIED
  },
  {
    id: "npn-2n3904", model: "NPN 트랜지스터 2N3904 (200mA)", aliases: ["2N3904", "소신호 트랜지스터"], type: "passive",
    boardCompatibility: "작은 부하(200mA 이하)를 켜고 끌 때 · 베이스 저항 필요",
    voltageMin: null, voltageMax: 40, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 200, interface: ["스위치(베이스 전류로 제어)"], i2cAddresses: [],
    pins: [pin("C", ["passive"], { aliases: ["COLLECTOR"] }), pin("B", ["passive"], { aliases: ["BASE"] }), pin("E", ["passive"], { aliases: ["EMITTER"] })], dimensionsMm: null, renderer: fallback,
    warnings: ["컬렉터 전류 최대 200mA, 컬렉터-이미터 전압 최대 40V예요. 코인형 진동 모터(60mA) 정도는 돼요.", "다리 순서는 이 카드에서 확인하지 못했어요. 데이터시트 그림으로 확인해요.", "베이스에는 저항(약 1kΩ)을 꼭 달아요."],
    unverified: ["다리 순서"],
    sourceUrls: ["https://cdn.sparkfun.com/assets/7/9/2/7/6/2N3904.pdf"], verifiedAt: VERIFIED
  },
  {
    id: "diode-1n4148", model: "다이오드 1N4148 (소신호, DO-35)", aliases: ["1N4148", "다이오드", "플라이백 다이오드", "환류 다이오드", "보호 다이오드"], type: "passive",
    boardCompatibility: "작은 모터·릴레이 코일 양끝에 거꾸로 달아 보드를 보호 · 역전압 75V · 연속 300mA",
    voltageMin: null, voltageMax: 75, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 300, interface: [], i2cAddresses: [],
    pins: [pin("A", ["passive"], { aliases: ["ANODE", "+"] }), pin("K", ["passive"], { aliases: ["C", "CATHODE", "-"] })], dimensionsMm: null, renderer: fallback,
    warnings: [
      "띠가 있는 쪽이 K(캐소드)예요. 모터에 달 때는 띠 쪽을 + 전원 쪽으로 향하게 해요.",
      "거꾸로 걸리는 전압은 75V까지, 흐르는 전류는 연속 300mA(평균 정류 전류 150mA)까지예요. 1초 동안은 1A까지 견뎌요(Diodes Inc. 데이터시트 DS12019).",
      "전류가 흐를 때 전압이 최대 1.0V(10mA에서) 떨어져요. 코인형 진동 모터(60mA) 보호에는 충분해요.",
      "큰 모터(수백 mA 이상)에는 더 큰 다이오드(쇼트키 등)를 써요.",
      "유리 몸통(DO-35)의 길이와 다리 간격은 데이터시트 그림에서 읽지 못했어요."
    ],
    sourceUrls: ["https://www.diodes.com/assets/Datasheets/ds12019.pdf", "https://www.sparkfun.com/products/8588"], verifiedAt: VERIFIED
  },

  // ───────────────────────── 종이 위 움직임(광학) ─────────────────────────
  {
    id: "paa5160e1-otos", model: "PAA5160E1 광학 추적 센서 모듈 (SparkFun Optical Tracking Odometry, Qwiic)", aliases: ["PAA5160E1", "PAA5160", "OTOS", "광학 추적 센서", "광학 오도메트리", "광학 흐름 센서", "바닥 추적 센서"], type: "sensor",
    boardCompatibility: "I2C(주소 0x17 고정) · Qwiic 3.3V · 바닥에서 10~27mm 띄워 달기 · 로봇 주행 거리 추적용",
    voltageMin: null, voltageMax: null, logicVoltage: 3.3, typicalCurrentMa: 16.5, maxCurrentMa: null, interface: ["I2C"], i2cAddresses: ["0x17"],
    pins: [pin("3V3", ["power_3v3"], { aliases: ["VIN", "VCC", "3.3V"] }), pin("GND", ["ground"]), pin("SDA", ["i2c_sda"]), pin("SCL", ["i2c_scl"])], dimensionsMm: [25.4, 25.4, null], renderer: fallback,
    warnings: [
      "바닥(추적할 면)에서 10~27mm 떨어져 있어야 해요. 펜 끝처럼 종이에 거의 붙는 자리에는 맞지 않아요. 로봇 바닥에 다는 용도예요.",
      "최대 2.5m/s까지 따라가요. 모듈 안에 6축 IMU(LSM6DSO)와 계산용 칩이 함께 들어 있어 위치(x, y, 방향)를 바로 줘요.",
      "전류 16.5mA는 광학 칩만의 대표값이에요. 모듈 전체 전류와 동작 전압 범위는 확인하지 못했어요. Qwiic 선(3.3V)으로 쓰는 것을 기준으로 해요.",
      "주소가 0x17로 고정이라 한 버스에 하나만 달 수 있어요.",
      "칩 자체(PAA5160E1)는 SPI와 여러 전원(1.8~2.1V, 2.8~3.3V)이 필요해요. 칩만 사면 이 카드와 달라요."
    ],
    unverified: ["동작 전압", "모듈 전체 전류"],
    sourceUrls: ["https://www.sparkfun.com/products/24904", "https://cdn.sparkfun.com/assets/c/6/8/0/5/PAA5160_Datasheet_General.pdf"], verifiedAt: VERIFIED
  },
  opticalFlow("optical-flow-pmw3901", "PMW3901 광학 흐름 센서 모듈 (Pimoroni PMW3901 Breakout)", ["PMW3901", "광학 흐름 센서 모듈", "옵티컬 플로우", "optical flow", "움직임 센서(광학)", "드론 광학 흐름 센서"],
    "SPI · 3~5V · 면에서 약 80mm 이상 띄워 쓰는 센서(드론·로봇용)", [24, 24, 5], "pmw3901-optical-flow-sensor-breakout", [
      "면에서 약 80mm부터 멀리까지 봐요. 펜 끝처럼 종이에 가까운 자리에는 맞지 않아요. 가까운 면은 PAA5100JE 카드(optical-flow-paa5100je)를 봐요.",
      "초당 121장을 찍고, 보는 각도는 42°예요. 기판에 흰색 LED 두 개가 달려 있어 면을 비춰요."
    ]),
  opticalFlow("optical-flow-paa5100je", "PAA5100JE 근거리 광학 흐름 센서 모듈 (Pimoroni PAA5100JE Breakout)", ["PAA5100JE", "PAA5100", "근거리 광학 흐름 센서", "광학 추적 센서(근거리)", "near optical flow", "펜용 광학 센서"],
    "SPI · 3~5V · 면에서 15~35mm 띄워 쓰는 센서(로봇 청소기용 칩)", [24, 24.5, 5], "paa5100je-optical-tracking-spi-breakout", [
      "면에서 15~35mm 떨어져 있어야 해요. 펜에 달 때는 센서와 종이 사이가 이 거리가 되도록 자리를 잡아야 하고, 종이에 붙이면 읽지 못해요.",
      "초당 242장을 찍고, 보는 각도는 42°예요. 25mm 띄웠을 때 초속 1.14m까지 따라가요.",
      "치수 24×24.5×5mm는 판매 페이지에 '약'이라고 적힌 값이에요(부품 높이 포함)."
    ]),
  emptyCard("mouse-sensor-pmw3360", "PMW3360 마우스 센서 모듈", ["PMW3360", "PMW3360DM", "마우스 센서", "광학 마우스 센서", "게이밍 마우스 센서"], "sensor", "SPI · 렌즈와 함께 면에 바짝 붙여 쓰는 마우스용 센서(미확인)", ["SPI"],
    ["마우스용 센서라 전용 렌즈와 정해진 높이가 필요해요. 펜에 달려면 렌즈까지 포함한 높이와 폭을 먼저 재야 해요.", "제조사(PixArt) 사이트와 모듈 판매처가 이 작업 환경에서 열리지 않았어요(2026-12-07 다시 시도). 값을 확인한 근거리 센서는 PAA5100JE 카드(optical-flow-paa5100je)예요."], []),

  // ───────────────────────── 전지와 충전 ─────────────────────────
  lipo("lipo-110mah-401525", 110, "401525", [25, 15, 4], 22, "13853", "http://cdn.sparkfun.com/datasheets/Prototyping/spe-00-DTP401525-110mah-en-1.0ver.pdf", ["초소형 전지", "초소형 리튬 전지", "작은 LiPo", "펜용 전지"]),
  lipo("lipo-400mah-502535", 400, "502535", [35, 25, 5], 80, "13851", "https://cdn.sparkfun.com/datasheets/Prototyping/spe-00-502535-400mah-en-1.0ver.pdf", ["소형 LiPo", "웨어러블 전지"]),
  lipo("lipo-850mah-603443", 850, "603443", [43, 34, 6], 170, "13854", "http://cdn.sparkfun.com/datasheets/Prototyping/850mah-en-1.0ver.pdf", ["중형 LiPo"]),
  {
    id: "lipo-2s-7v4-pack", model: "2셀 리튬 전지 팩 7.4V (1000mAh급)", aliases: ["2셀 리튬 팩", "2S LiPo", "2S 리튬", "7.4V 배터리", "7.4V 리튬 팩", "2셀 리튬폴리머", "로봇 배터리"], type: "power",
    boardCompatibility: "2셀 전용 충전기로만 충전 · 5V가 필요한 보드에는 강압 모듈을 거쳐 연결",
    voltageMin: null, voltageMax: null, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["전원"], i2cAddresses: [],
    pins: [pin("+", ["passive"]), pin("-", ["ground"])], dimensionsMm: [70, 35, 18], renderer: fallback,
    warnings: [
      "공칭 전압은 7.4V예요(2셀). 1셀 사양서의 한도(충전 4.20V, 방전 종지 2.80V)를 두 배 하면 5.6~8.4V인데, 이 팩의 사양서로 확인한 값은 아니에요. 팩 라벨과 사양서로 확인해요.",
      "1셀용 충전기(TP4056, MCP73831 등)로는 충전할 수 없어요. 2셀 전용(밸런스) 충전기를 써요.",
      "보호회로(과충전·과방전·단락)가 들어 있는지는 팩마다 달라요. 없는 팩은 2셀 보호 기판을 달거나, 전압이 낮아지면 스스로 꺼지게 해요.",
      "전선을 납땜할 때 +와 −가 닿으면 큰 전류가 흘러요. 한 선씩 작업하고, 전원 스위치와 퓨즈를 전지 가까이에 둬요.",
      "최대 방전 전류(C 값)는 팩마다 달라요. 라즈베리파이 5와 모터를 함께 쓰면 3A 넘게 뽑을 수 있으니 팩 라벨로 확인해요.",
      "치수와 용량은 스파크펀 판매 페이지(7.4V 1000mAh, 70×35×18mm) 기준이에요."
    ],
    unverified: ["완충 전압·방전 종지 전압", "보호회로 유무", "최대 방전 전류", "커넥터 종류"],
    sourceUrls: ["https://www.sparkfun.com/products/11855", "https://cdn.sparkfun.com/datasheets/Prototyping/spe-00-502535-400mah-en-1.0ver.pdf"], verifiedAt: VERIFIED
  },
  {
    id: "mcp73831-charger", model: "MCP73831 1셀 리튬 충전 모듈 (SparkFun LiPo Charger Basic)", aliases: ["MCP73831", "MCP73832", "LiPo 충전기", "소형 전지 충전 모듈", "리튬 충전 모듈(소형 전지용)", "LiPo Charger Basic"], type: "power",
    boardCompatibility: "USB 5V 입력 · 1셀(3.7V) 리튬 전지 · 충전 전류를 저항으로 15~500mA 사이로 정함",
    voltageMin: 3.75, voltageMax: 6, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 500, interface: ["전원"], i2cAddresses: [],
    pins: [pin("VDD", ["power_in"], { aliases: ["VIN", "5V", "IN+"] }), pin("VSS", ["ground"], { aliases: ["GND", "IN-", "B-"] }), pin("VBAT", ["passive"], { aliases: ["BAT", "BAT+", "B+"] }), pin("PROG", ["signal"]), pin("STAT", ["signal"])],
    dimensionsMm: null, renderer: fallback,
    warnings: [
      "스파크펀 모듈은 충전 전류가 500mA로 맞춰져 있어요. 최대 충전 전류가 그보다 작은 전지(110mAh는 110mA, 400mAh는 400mA)는 PROG 저항을 바꿔 전류를 낮추기 전에는 이 모듈로 충전하면 안 돼요.",
      "칩은 충전 전류를 15mA에서 500mA까지 PROG 저항으로 정할 수 있어요. 작은 전지에는 이 칩이 든, 전류가 낮게 맞춰진 모듈을 골라요.",
      "이 칩은 충전만 해요. 과방전 보호는 전지의 보호회로가 맡아요. 보호회로가 없는 전지에는 쓰지 않아요.",
      "핀 이름은 칩 핀 기준이에요. 모듈 인쇄와 치수는 확인하지 못했어요."
    ],
    unverified: ["모듈 핀 표기"],
    sourceUrls: ["http://cdn.sparkfun.com/datasheets/Components/General%20IC/33244_SPCN.pdf", "https://www.sparkfun.com/products/10217"], verifiedAt: VERIFIED
  },
  {
    id: "pisugar-3", model: "PiSugar 3 (라즈베리파이 제로용 전지·전원 보드, 1200mAh)", aliases: ["PiSugar", "PiSugar 3", "PiSugar3", "파이슈가", "파이 슈가", "라즈베리파이 UPS", "UPS 보드", "제로용 배터리 보드"], type: "power",
    boardCompatibility: "라즈베리파이 제로·제로 2 W 뒷면에 붙임(납땜 없음) · 5V 최대 2.5A 출력 · I2C(0x57, RTC 0x68) · USB-C 충전",
    voltageMin: 5, voltageMax: 5, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 2500, interface: ["I2C", "전원", "USB-C(충전)"], i2cAddresses: ["0x57", "0x68"],
    pins: [pin("5V", ["passive"], { aliases: ["5V_OUT", "VOUT"] }), pin("GND", ["ground"]), pin("SDA", ["i2c_sda"]), pin("SCL", ["i2c_scl"])], dimensionsMm: [65, 30, null], renderer: fallback,
    warnings: [
      "보드 뒷면의 스프링 핀(포고 핀)이 라즈베리파이 헤더의 납땜 자리에 닿아 5V와 I2C를 이어요. 납땜하지 않고 나사 네 개로 고정해요. 헤더 구멍은 그대로 비어 있어 다른 부품을 달 수 있어요.",
      "출력은 5V 최대 2.5A, 충전 입력은 USB-C 5V 최대 3A예요. 전지는 1200mAh(10×28.5×58mm)이고 기판은 65×30mm예요.",
      "I2C 주소 0x57(전지 관리)과 0x68(시계, DS3231과 같은 방식)을 써요. 0x68은 MPU-6050·ICM-20948(점퍼 바꾼 것)과 겹쳐요. 같은 버스에 달 센서의 주소를 먼저 확인해요. PiSugar 쪽 주소는 바꿀 수 있다고 문서에 적혀 있어요.",
      "충전하면서 쓸 수 있고, 밖의 전원이 끊겨도 꺼지지 않아요. 전지를 빼면 시계(RTC)가 멈춰요.",
      "충전할 때 충전 칩이 뜨거워져요(2A에서 약 50~60℃, 3A에서 최대 80℃). 케이스 안에 넣을 때 그 자리에 틈을 두고, 손으로 만지지 않아요.",
      "켜는 법이 독특해요. 짧게 한 번 누른 뒤 길게 눌러요(잘못 눌림 방지가 기본으로 켜져 있어요). 끌 때는 길게 눌러요.",
      "라즈베리파이 3·4·5에는 큰 판(PiSugar 3 Plus, 5000mAh, 5V 3A, 기판 65×56mm)을 써요. 이 카드는 제로용 판이에요.",
      "포고 핀이 헤더의 몇 번 핀에 닿는지는 문서에 그림으로만 있어 글로 확인하지 못했어요. 전지를 붙인 전체 두께도 확인하지 못했어요."
    ],
    unverified: ["포고 핀이 닿는 헤더 핀 번호", "전지를 붙인 전체 두께"],
    sourceUrls: ["https://docs.pisugar.com/docs/product-wiki/battery/pisugar3/pisugar-3-series", "https://docs.pisugar.com/docs/product-wiki/battery/pisugar3/pisugar-3-i2c", "https://docs.pisugar.com/docs/product-wiki/battery/pisugar3/pisugar-3-rtc"], verifiedAt: VERIFIED
  },

  // ───────────────────────── 화면·표시 ─────────────────────────
  {
    id: "st7789-2in-240x320", model: "ST7789 2.0\" IPS TFT 240×320 (SPI, 8핀 모듈)", aliases: ["ST7789", "ST7789 2.0", "2인치 TFT", "2.0인치 LCD", "IPS LCD 240x320", "컬러 LCD", "TFT LCD"], type: "display",
    boardCompatibility: "SPI(4선) · 3.3V 전용 · 컬러 화면",
    voltageMin: 2.5, voltageMax: 3.3, logicVoltage: 3.3, typicalCurrentMa: 88, maxCurrentMa: 130, interface: ["SPI"], i2cAddresses: [],
    pins: [pin("GND", ["ground"]), pin("VCC", ["power_3v3"], { aliases: ["VIN", "3V3"] }), pin("SCL", ["spi"], { aliases: ["SCK", "CLK"] }), pin("SDA", ["spi"], { aliases: ["MOSI", "DIN"] }), pin("RES", ["gpio"], { aliases: ["RST", "RESET"] }), pin("DC", ["gpio"], { aliases: ["D/C", "RS"] }), pin("CS", ["spi"]), pin("BLK", ["gpio"], { aliases: ["BL", "LED"] })],
    dimensionsMm: [35.7, 51.2, 2.2], renderer: fallback,
    warnings: [
      "핀 이름이 SCL·SDA지만 I2C가 아니라 SPI예요. SCL은 SPI 클럭(SCK), SDA는 SPI 데이터(MOSI)에 이어요.",
      "3.3V 전용이에요(동작 2.5~3.3V, 절대 최대 4.6V). 5V에 이으면 망가져요.",
      "화면이 약 8~10mA, 백라이트가 약 80mA(최대 120mA)를 써요. 합쳐서 약 88mA를 잡아요. BLK를 LOW로 두면 백라이트가 꺼져요.",
      "치수는 화면 모듈(유리) 기준 35.7×51.2×2.2mm이고 보이는 곳은 30.6×40.8mm예요. 기판이 붙은 모듈은 더 커요.",
      "같은 ST7789라도 1.3\"·1.54\"(240×240) 모듈은 핀 수와 크기가 달라요. 그쪽은 별도 카드예요."
    ],
    unverified: ["기판 포함 치수"],
    sourceUrls: ["https://cdn.sparkfun.com/assets/0/2/3/0/c/ZJY200S0800TG01.pdf", "https://www.sparkfun.com/tft-lcd-display-module-screen-2-0in-240x320-spi-interface.html"], verifiedAt: VERIFIED
  },
  {
    id: "st7789-240x240", model: "ST7789 1.3\" IPS LCD 240×240 모듈 (Adafruit 4313, microSD 달림)", aliases: ["ST7789 1.3", "ST7789 1.54", "1.3인치 LCD", "1.54인치 LCD", "240x240 LCD", "정사각 LCD", "소형 컬러 LCD", "Adafruit 4313", "Adafruit 3787"], type: "display",
    boardCompatibility: "SPI(4선) · 전원과 신호 모두 3.3V 또는 5V(레귤레이터·레벨 시프터 내장) · 11핀",
    voltageMin: 3.3, voltageMax: 5, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["SPI"], i2cAddresses: [],
    pins: [
      pin("VIN", ["power_in"], { aliases: ["Vin", "VCC"] }), pin("3Vo", ["passive"], { aliases: ["3V3", "3VO"] }), pin("GND", ["ground"], { aliases: ["Gnd"] }),
      pin("SCK", ["spi"], { aliases: ["SCL", "CLK"] }), pin("SO", ["spi"], { aliases: ["MISO"] }), pin("SI", ["spi"], { aliases: ["MOSI", "SDA", "DIN"] }), pin("TCS", ["spi"], { aliases: ["CS", "TFTCS"] }),
      pin("RST", ["gpio"], { aliases: ["RES", "RESET"] }), pin("DC", ["gpio"], { aliases: ["D/C", "TFTDC"] }), pin("CCS", ["gpio"], { aliases: ["CARDCS", "SDCS"] }), pin("Lite", ["gpio"], { aliases: ["LITE", "BL", "BLK", "BACKLIGHT"] })
    ], dimensionsMm: [35.8, 35.8, 5.3], renderer: fallback,
    warnings: [
      "이 카드는 Adafruit 1.3인치 모듈(제품 4313) 기준이에요. 핀 순서는 기판 인쇄대로 Vin·3Vo·Gnd·SCK·SO·SI·TCS·RST·D/C·CCS·Lite예요.",
      "3.3V 레귤레이터와 3/5V 레벨 시프터가 들어 있어 전원과 신호 모두 3.3V나 5V로 쓸 수 있어요(제품 판매 페이지 기준). 3Vo는 3.3V가 나오는 핀이에요. 전원을 넣는 곳이 아니에요.",
      "CCS는 microSD 카드의 선택 핀, TCS는 화면의 선택 핀이에요(설계 파일의 신호 이름 CARDCS·TFTCS). 화면만 쓸 때는 Vin·Gnd·SCK·SI·TCS·D/C·RST를 이어요.",
      "기판 35.8×35.8×5.3mm, 화면 유리 26×26mm, 고정 구멍 간격 33×30mm예요.",
      "같은 회사 1.54인치 모듈(제품 3787)은 기판 43.7×41.8×5.5mm, 화면 32×31mm예요. 판매 페이지에는 핀 배치가 같다고 적혀 있지만 설계 파일로 확인한 것은 1.3인치예요.",
      "다른 회사의 7핀·8핀 모듈은 3.3V 전용이고 CS 핀이 없는 것도 있어요. 그런 모듈은 이 카드와 달라요. 2.0인치는 st7789-2in-240x320 카드를 써요.",
      "쓰는 전류는 판매 페이지에 없어 확인하지 못했어요."
    ],
    unverified: ["쓰는 전류", "1.54인치 모듈(3787)의 핀 순서"],
    sourceUrls: ["https://www.adafruit.com/product/4313", "https://www.adafruit.com/product/3787", "https://github.com/adafruit/Adafruit-1.3-Inch-240x240-TFT-PCB"], verifiedAt: VERIFIED
  },
  {
    id: "gc9a01-round-1in28", model: "GC9A01A 1.28\" 원형 LCD 240×240 모듈 (Adafruit 6178, microSD 달림)", aliases: ["GC9A01", "GC9A01A", "원형 LCD", "원형 화면", "1.28인치 원형", "둥근 LCD", "라운드 LCD", "Adafruit 6178"], type: "display",
    boardCompatibility: "SPI(4선) · 전원과 신호 모두 3.3V 또는 5V(레귤레이터·레벨 시프터 내장) · 11핀 또는 EYESPI 18핀 케이블",
    voltageMin: 3.3, voltageMax: 5, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["SPI"], i2cAddresses: [],
    pins: [
      pin("VIN", ["power_in"], { aliases: ["Vin", "VCC"] }), pin("3V3", ["passive"], { aliases: ["3Vo", "3VO"] }), pin("GND", ["ground"]),
      pin("SCK", ["spi"], { aliases: ["SCL", "CLK"] }), pin("MISO", ["spi"], { aliases: ["SO"] }), pin("MOSI", ["spi"], { aliases: ["SI", "SDA", "DIN"] }), pin("CS", ["spi"], { aliases: ["TFTCS", "TCS"] }),
      pin("RST", ["gpio"], { aliases: ["TFTRST", "RES", "RESET"] }), pin("DC", ["gpio"], { aliases: ["TFTDC", "D/C"] }), pin("SDCS", ["gpio"], { aliases: ["CARDCS", "CCS"] }), pin("LITE", ["gpio"], { aliases: ["Lite", "BL", "BLK", "BACKLIGHT"] })
    ], dimensionsMm: [42.4, 36.2, 5.4], renderer: fallback,
    warnings: [
      "이 카드는 Adafruit 1.28인치 원형 모듈(제품 6178) 기준이에요. 헤더는 11핀이고 순서는 설계 파일에서 VIN·3V3·GND·SCK·MISO·MOSI·화면 CS·RST·DC·카드 CS·백라이트예요.",
      "핀 이름은 설계 파일의 신호 이름으로 적었어요. 기판에 인쇄된 글자는 확인하지 못했으니 실물 인쇄와 맞춰 봐요.",
      "3.3V 레귤레이터와 3/5V 레벨 시프터가 들어 있어 전원과 신호 모두 3.3V나 5V로 쓸 수 있어요(제품 판매 페이지 기준). 3V3 핀은 3.3V가 나오는 핀이에요.",
      "기판 42.4×36.2×5.4mm, 화면 부분 38.1×35.6mm, 고정 구멍 두 개의 간격은 22.8mm예요. 원형이라 케이스 구멍과 화면 중심을 맞추는 것이 중요해요. 화면 중심 위치는 실물을 재요.",
      "드라이버 GC9A01A는 ST7789와 비슷하지만 라이브러리는 따로예요(Adafruit_GC9A01A).",
      "다른 회사(Waveshare 등)의 1.28인치 원형 모듈은 핀 수와 순서, 허용 전압이 달라요. 그 회사 문서는 이 작업 환경에서 열리지 않아 확인하지 못했어요.",
      "쓰는 전류는 판매 페이지에 없어 확인하지 못했어요."
    ],
    unverified: ["쓰는 전류", "기판 인쇄 표기"],
    sourceUrls: ["https://www.adafruit.com/product/6178", "https://github.com/adafruit/Adafruit-1.28-240x240-Round-TFT-PCB"], verifiedAt: VERIFIED
  },
  {
    id: "rgb-led-5mm-cc", model: "RGB LED 5mm (공통 캐소드)", aliases: ["RGB LED", "삼색 LED", "3색 LED", "공통 캐소드 RGB", "풀컬러 LED"], type: "indicator",
    boardCompatibility: "디지털(PWM) 핀 3개 · 색마다 직렬 저항 필요",
    voltageMin: null, voltageMax: null, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 20, interface: ["디지털 출력 3개"], i2cAddresses: [],
    pins: [pin("R", ["passive"], { aliases: ["RED", "1"] }), pin("K", ["passive"], { aliases: ["GND", "CATHODE", "C", "-", "2"] }), pin("G", ["passive"], { aliases: ["GREEN", "3"] }), pin("B", ["passive"], { aliases: ["BLUE", "4"] })],
    dimensionsMm: null, renderer: fallback, needsSeriesResistor: true,
    warnings: [
      "가장 긴 다리가 공통 캐소드(K, −)예요. GND에 이어요. 3번 다리가 초록, 4번이 파랑이에요.",
      "색마다 저항을 하나씩, 모두 세 개 달아요. 순방향 전압이 빨강 약 2.0V, 초록·파랑 약 3.2V라서 색마다 저항값이 달라요.",
      "색마다 20mA를 넘기지 않아요. 3.3V 보드에서 초록·파랑은 전압 여유가 0.1V뿐이라 어둡게 켜져요.",
      "라즈베리파이는 GPIO 합계가 50mA라서, 세 색을 모두 최대로 켜면 한도에 가까워요. 저항을 크게 해서 색마다 5mA쯤으로 써요."
    ],
    unverified: ["치수"],
    sourceUrls: ["https://www.sparkfun.com/datasheets/Components/YSL-R596CR3G4B5C-C10.pdf", "https://www.sparkfun.com/products/105"], verifiedAt: VERIFIED
  },
  {
    id: "ws2812b-single", model: "WS2812B 주소지정 RGB LED 1개 (브레이크아웃)", aliases: ["WS2812B 1구", "네오픽셀 1개", "NeoPixel 단품", "주소지정 LED", "RGB LED 모듈"], type: "indicator",
    boardCompatibility: "디지털 출력 1개 · 3.5~5.3V",
    voltageMin: 3.5, voltageMax: 5.3, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["단선 디지털(DIN)"], i2cAddresses: [],
    pins: [pin("VDD", ["power_in"], { aliases: ["VCC", "5V", "VIN"] }), pin("GND", ["ground"], { aliases: ["VSS"] }), pin("DIN", ["gpio"], { aliases: ["DI", "IN"] }), pin("DOUT", ["signal"], { aliases: ["DO", "OUT"] })],
    dimensionsMm: null, renderer: fallback,
    warnings: [
      "신호를 HIGH로 읽으려면 DIN이 전원 전압의 0.7배 이상이어야 해요. 5V로 켜면 3.5V가 필요해서 3.3V 보드 신호로는 모자라요. 전원을 낮추거나(3.5V 이상) 레벨 시프터를 써요.",
      "전원 전압은 3.5~5.3V예요(절대 최대). 3.3V 줄로는 켜지지 않을 수 있어요.",
      "LED가 쓰는 전류는 이 데이터시트에서 확인하지 못했어요. 링 카드(ws2812b-ring-12)의 LED당 최대 약 60mA를 참고하되 확인된 값은 아니에요."
    ],
    unverified: ["LED 전류"],
    sourceUrls: ["http://cdn.sparkfun.com/datasheets/BreakoutBoards/WS2812B.pdf", "https://www.sparkfun.com/products/13282"], verifiedAt: VERIFIED
  },

  // ───────────────────────── 카메라·소리·USB ─────────────────────────
  {
    id: "rpi-camera-module-3", model: "Raspberry Pi Camera Module 3", aliases: ["Camera Module 3", "카메라 모듈 3", "라즈베리파이 카메라", "라즈베리파이 카메라 모듈 3", "파이 카메라", "IMX708", "CSI 카메라"], type: "sensor",
    boardCompatibility: "라즈베리파이 CSI 커넥터 전용 · 12MP 자동 초점 · 납땜 없음(리본 케이블)",
    voltageMin: null, voltageMax: null, logicVoltage: null, typicalCurrentMa: 250, maxCurrentMa: null, interface: ["CSI-2(리본 케이블)"], i2cAddresses: [],
    pins: [pin("CSI", ["signal"], { aliases: ["CAM", "FPC"] })], dimensionsMm: [25, 24, 11.5], renderer: fallback, poweredByConnector: true,
    warnings: [
      "카메라 쪽 커넥터는 15핀(1mm 간격)이에요. 라즈베리파이 5와 제로 계열은 22핀 작은 커넥터라서 전용 케이블(Standard-Mini)을 따로 사야 해요. 함께 오는 케이블(200mm)은 15핀끼리예요.",
      "크기는 25×24×11.5mm(광각판은 높이 12.4mm), 무게 4g이에요. 초점은 약 10cm부터 맞아요(광각판 약 5cm).",
      "전류 250mA는 라즈베리파이 전원 문서가 카메라 모듈에 잡는 대표값이에요.",
      "케이블을 꽂고 뺄 때는 반드시 전원을 꺼요. 리본을 접거나 당기지 않아요.",
      "얼굴이나 집 안이 찍히는 물건이면, 찍히는 사람이 알 수 있게 하고 영상이 어디에 남는지 정해 둬요."
    ],
    sourceUrls: [`${RPI_DOCS}/accessories/camera/hardware-specification.adoc`, `${RPI_DOCS}/accessories/camera/install.adoc`, `${RPI_DOCS}/computers/raspberry-pi/power-supplies.adoc`, "https://cdn.sparkfun.com/assets/c/b/3/a/1/Camera_Module_3_Product_Brief.pdf"], verifiedAt: VERIFIED
  },
  {
    id: "max98357a-i2s-amp", model: "MAX98357A I2S 앰프 모듈 (모노 3W)", aliases: ["MAX98357A", "MAX98357", "I2S 앰프", "I2S 오디오 앰프", "스피커 앰프", "D급 앰프"], type: "audio",
    boardCompatibility: "I2S 출력이 있는 보드(라즈베리파이·ESP32) · 2.5~5.5V · 스피커 4~8Ω",
    voltageMin: 2.5, voltageMax: 5.5, logicVoltage: null, typicalCurrentMa: 2.4, maxCurrentMa: null, interface: ["I2S"], i2cAddresses: [],
    pins: [pin("VDD", ["power_in"], { aliases: ["VIN", "VCC"] }), pin("GND", ["ground"]), pin("BCLK", ["signal"], { aliases: ["BCK", "SCK"] }), pin("LRCLK", ["signal"], { aliases: ["LRC", "WS", "LRCK"] }), pin("DIN", ["signal"], { aliases: ["DATA", "SD_IN"] }), pin("GAIN", ["signal"], { aliases: ["GAIN_SLOT"] }), pin("SD", ["signal"], { aliases: ["SD_MODE", "SHDN"] }), pin("OUT+", ["signal"], { aliases: ["OUTP", "SPK+", "+"] }), pin("OUT-", ["signal"], { aliases: ["OUTN", "SPK-", "-"] })],
    dimensionsMm: [19.4, 17.8, 3], renderer: fallback,
    warnings: [
      "라즈베리파이에서는 BCLK를 GPIO18, LRCLK를 GPIO19, DIN을 GPIO21에 이어요(공식 핀 표의 PCM 클럭·프레임·출력).",
      "스피커는 OUT+와 OUT− 사이에 이어요. 둘 중 어느 쪽도 GND에 잇지 않아요.",
      "5V에서 4Ω 스피커에 최대 3.2W를 내요. 그만큼 전류를 쓰니, 크게 틀 거면 보드의 3V3 핀이 아니라 5V 전원에서 따로 받아요. 2.4mA는 소리를 안 낼 때의 전류예요.",
      "스피커 정격(예: 0.5W)보다 크게 틀면 스피커가 망가져요. GAIN 설정과 음량을 낮게 시작해요.",
      "핀 순서와 치수는 Adafruit 모듈(제품 3006) 기준이에요. 기판 인쇄는 Vin·GND·SD·GAIN·DIN·BCLK·LRC 순서이고 스피커는 나사 단자에 이어요(Adafruit 설계 파일). 기판은 19.4×17.8×3.0mm예요(제품 판매 페이지 기준).",
      "스파크펀 모듈(제품 14809)은 칩은 같지만 핀 순서와 크기가 달라요. 실물 인쇄를 보고 이어요.",
      "GAIN을 비워 두면 9dB예요. SD를 비워 두면 왼쪽·오른쪽을 섞은 소리가 나와요(Adafruit 기판 인쇄와 제품 페이지)."
    ],
    unverified: ["소리를 낼 때의 최대 전류"],
    sourceUrls: ["https://cdn.sparkfun.com/assets/3/5/4/d/5/MAX98357A-MAX98357B.pdf", "https://www.sparkfun.com/products/14809", "https://www.adafruit.com/product/3006", "https://github.com/adafruit/Adafruit-MAX98357-I2S-Amp-Breakout"], verifiedAt: VERIFIED
  },
  {
    id: "speaker-8ohm-0w5-40mm", model: "스피커 8Ω 0.5W (지름 40mm, 얇은형)", aliases: ["스피커", "소형 스피커", "8옴 스피커", "0.5W 스피커", "Thin Speaker", "얇은 스피커"], type: "audio",
    boardCompatibility: "앰프 모듈(MAX98357A 등)에 연결 · 보드 핀에 바로 못 이음",
    voltageMin: null, voltageMax: null, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["스피커 선 2개"], i2cAddresses: [],
    pins: [pin("+", ["passive"]), pin("-", ["passive"])], dimensionsMm: [40, 40, null], renderer: fallback,
    warnings: [
      "임피던스 8Ω(±20%), 정격 0.5W예요. MAX98357A는 5V에서 3W까지 낼 수 있어서, 음량을 낮게 두지 않으면 스피커가 망가져요.",
      "지름 40mm예요. 두께는 판매 페이지에 '4mm 남짓'이라고만 적혀 있어 카드에 넣지 않았어요. 실물을 재요.",
      "소리가 나오는 앞면에 구멍을 내고, 뒤쪽은 막힌 공간을 두면 소리가 커져요."
    ],
    unverified: ["두께"],
    sourceUrls: ["https://cdn.sparkfun.com/assets/f/e/4/7/d/5W_speaker_data_sheet.pdf", "https://www.sparkfun.com/products/15350"], verifiedAt: VERIFIED
  },
  {
    id: "usb-device-generic", model: "USB 장치 (마이크·웹캠·저장장치 등, 일반)", aliases: ["USB 마이크", "USB 장치", "USB 웹캠", "USB 카메라", "USB 스피커", "USB 사운드카드", "USB 동글"], type: "input",
    boardCompatibility: "리눅스 보드의 USB 포트에 꽂음 · 배선 없음 · 리눅스에서 인식되는지는 장치마다 다름",
    voltageMin: null, voltageMax: null, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["USB"], i2cAddresses: [],
    pins: [pin("USB", ["signal"], { aliases: ["USB_5V", "VBUS", "PLUG"] })], dimensionsMm: null, renderer: fallback, poweredByConnector: true,
    warnings: [
      "이 카드는 특정 제품이 아니에요. 장치가 쓰는 전류와 크기는 그 제품의 문서로 확인해요.",
      "라즈베리파이 5는 USB 장치 전체에 5A 전원일 때 1.6A, 그 밖의 전원(3A 등)일 때 600mA까지만 줘요. 넘으면 장치가 끊겨요.",
      "라즈베리파이 제로 2 W는 USB 포트가 micro USB(OTG) 하나라서 변환 젠더가 필요해요.",
      "공식 문서의 대표값으로 키보드·마우스는 100~1000mA를 써요. 전류가 큰 장치는 전원이 따로 있는 USB 허브를 써요.",
      "마이크는 소리가 들어오는 구멍을 케이스 밖으로 내야 해요. 모터 가까이에 두면 모터 소리가 같이 들어가요."
    ],
    unverified: ["장치 전류", "치수"],
    sourceUrls: [`${RPI_DOCS}/computers/raspberry-pi/power-supplies.adoc`, `${RPI_DOCS}/computers/raspberry-pi/usb-bus-on-raspberry-pi.adoc`], verifiedAt: VERIFIED
  },

  // ───────────────────────── 모터·드라이버·전원 변환 ─────────────────────────
  {
    id: "tb6612fng-driver", model: "TB6612FNG 2채널 모터 드라이버 모듈", aliases: ["TB6612FNG", "TB6612", "모터 드라이버 TB6612", "듀얼 모터 드라이버", "DC 모터 드라이버"], type: "actuator",
    boardCompatibility: "작은 DC 모터 2개 · 모터 전원 권장 4.5~13.5V(최대 15V) · 로직 2.7~5.5V",
    voltageMin: 2.5, voltageMax: 15, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 1200, interface: ["PWM", "디지털 출력"], i2cAddresses: [],
    pins: [
      pin("VM", ["power_in"], { aliases: ["VMOT"] }), pin("VCC", ["power_in"], { minV: 2.7, maxV: 5.5 }), pin("GND", ["ground"]),
      pin("PWMA", ["pwm"]), pin("AIN1", ["gpio"]), pin("AIN2", ["gpio"]), pin("STBY", ["gpio"]), pin("BIN1", ["gpio"]), pin("BIN2", ["gpio"]), pin("PWMB", ["pwm"]),
      pin("AO1", ["signal"], { aliases: ["A01", "AOUT1"] }), pin("AO2", ["signal"], { aliases: ["A02", "AOUT2"] }), pin("BO1", ["signal"], { aliases: ["B01", "BOUT1"] }), pin("BO2", ["signal"], { aliases: ["B02", "BOUT2"] })
    ], dimensionsMm: null, renderer: fallback,
    warnings: [
      "전원 핀이 둘이에요. VM은 모터 전원(최대 15V), VCC는 로직 전원(2.7~5.5V)이에요. VCC에 전지 전압(7.4V)을 넣으면 망가져요. VCC는 보드의 3.3V에 이어요.",
      "채널당 평균 1.2A, 순간 최대 3.2A예요. 모터의 정지 전류가 1.2A를 넘지 않는지 확인해요.",
      "STBY를 HIGH로 둬야 움직여요. LOW면 대기 상태예요.",
      "속도는 PWMA·PWMB에 PWM(최대 100kHz)을 주고, 방향은 IN1·IN2로 정해요.",
      "모터 전원(VM, Pololu 표기 VMOT)은 4.5~13.5V를 권장해요. 2.5V까지 내려가도 움직이지만 힘이 떨어져요(Pololu TB6612FNG 캐리어 문서). 1셀 리튬 전지(3.7V)로는 제 힘이 안 나와요.",
      "출력 핀은 AO1·AO2가 한 채널, BO1·BO2가 다른 채널이에요. Pololu 모듈은 계속 낼 수 있는 전류를 채널당 1A로 안내해요. 식히는 정도에 따라 달라요.",
      "Pololu 모듈은 모터 전원에 역전압 보호가 있어요. 스파크펀 모듈은 확인하지 못했어요. 입력 핀 이름은 두 회사가 같아요.",
      "모듈 치수는 두 회사 문서에서 글로 읽지 못했어요. 실물을 재요."
    ],
    sourceUrls: ["https://www.sparkfun.com/datasheets/Robotics/TB6612FNG.pdf", "https://www.sparkfun.com/products/14451", "https://raw.githubusercontent.com/sparkfun/SparkFun_TB6612FNG_Arduino_Library/master/examples/MotorTestRun/MotorTestRun.ino", "https://www.pololu.com/product/713"], verifiedAt: VERIFIED
  },
  {
    id: "n20-gearmotor-encoder", model: "N20 기어 모터 (엔코더 달린 것, 12V 1000RPM급)", aliases: ["N20 엔코더 모터", "N20 모터 엔코더", "엔코더 모터", "N20 encoder", "기어 모터 엔코더", "마이크로 기어 모터 엔코더"], type: "actuator",
    boardCompatibility: "모터 드라이버 필요 · 엔코더는 3.3V 또는 5V · 선 6가닥",
    voltageMin: 3.7, voltageMax: 12, logicVoltage: null, typicalCurrentMa: 300, maxCurrentMa: 700, interface: ["모터 선 2개(드라이버 경유)", "엔코더 A·B(디지털 입력)"], i2cAddresses: [],
    pins: [
      pin("M+", ["signal"], { aliases: ["RED", "MOTOR+", "6", "1"] }), pin("M-", ["signal"], { aliases: ["BLACK", "BLK", "MOTOR-", "5", "2"] }), pin("GND", ["ground"], { aliases: ["BLUE"] }),
      pin("ENC_A", ["gpio"], { aliases: ["GREEN", "A", "C1"] }), pin("ENC_B", ["gpio"], { aliases: ["WHITE", "B", "C2"] }), pin("ENC_VCC", ["power_in"], { aliases: ["YELLOW", "3V3", "VCC"], minV: 3.3, maxV: 5 })
    ], dimensionsMm: [10, 12, 41.5], renderer: fallback, isMotor: true,
    warnings: [
      "선 색: 빨강 모터+, 검정 모터−, 파랑 GND, 초록 엔코더 A, 흰색 엔코더 B, 노랑 엔코더 전원(3.3V). 판매처마다 색이 다를 수 있으니 문서로 확인해요.",
      "모터 선(M+·M−)은 보드가 아니라 모터 드라이버 출력에 이어요.",
      "3.3V 보드에는 엔코더 전원을 3.3V로 줘요. 5V로 주면 엔코더 신호도 5V가 돼서 3.3V 보드 핀이 망가질 수 있어요.",
      "12V에서 무부하 1000RPM·0.06A, 정격 부하 0.3A, 정지(멈춰 세웠을 때) 0.7A예요. 6V에서는 약 500RPM, 정지 0.45A예요(6V 값은 판매 페이지 기준).",
      "엔코더는 모터 축 한 바퀴에 기본 펄스 7개예요. 감속비는 데이터시트에 1:30, 판매 페이지에 31.5:1로 달리 적혀 있어요. 정확한 거리 계산이 필요하면 실제로 한 바퀴 돌려 세어 봐요.",
      "크기 10×12×41.5mm, 축은 지름 3mm D컷이에요."
    ],
    unverified: ["감속비(자료마다 다름)"],
    sourceUrls: ["https://cdn.sparkfun.com/assets/a/3/9/9/9/28633_datasheet_N20_Motor_With_Encoder_and_Cable_pair.pdf", "https://www.sparkfun.com/n20-motor-with-encoder-and-cable-pair.html"], verifiedAt: VERIFIED
  },
  {
    id: "n20-gearmotor", model: "N20 기어 모터 (엔코더 없음, 6~12V)", aliases: ["N20", "N20 모터", "N20 기어 모터", "마이크로 기어 모터", "Micro Gearmotor", "작은 기어 모터", "기어드 모터"], type: "actuator",
    boardCompatibility: "모터 드라이버 필요 · 선 2가닥",
    voltageMin: 6, voltageMax: 12, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 1600, interface: ["모터 선 2개(드라이버 경유)"], i2cAddresses: [],
    pins: [pin("1", ["signal"], { aliases: ["M+", "+"] }), pin("2", ["signal"], { aliases: ["M-", "-"] })], dimensionsMm: [26, 12, 10], renderer: fallback, isMotor: true,
    warnings: [
      "이 값은 감속비 298:1짜리(스파크펀 ROB-12285)예요. 6V에서 45RPM·무부하 30mA·정지 360mA, 12V에서 90RPM·무부하 70mA·정지 1600mA예요.",
      "N20은 감속비에 따라 속도와 힘이 크게 달라요. 사려는 모터의 감속비·전압·정지 전류를 판매 페이지에서 확인해요.",
      "12V에서 정지 전류 1.6A는 DRV8833·TB6612FNG의 연속 1.2A를 넘어요. 7.4V 이하로 쓰거나 바퀴가 끼지 않게 해요.",
      "치수 26×12×10mm는 모터와 기어 상자예요. 축(지름 3mm, 길이 10mm)은 따로 더해요.",
      "엔코더가 없어서 바퀴가 얼마나 돌았는지 알 수 없어요. 똑바로 가거나 거리를 재려면 엔코더 달린 모터를 써요."
    ],
    sourceUrls: ["https://www.sparkfun.com/products/12285"], verifiedAt: VERIFIED
  },
  {
    id: "pca9685-servo-driver", model: "PCA9685 16채널 PWM·서보 드라이버 모듈 (Adafruit 815)", aliases: ["PCA9685", "서보 드라이버", "16채널 서보 드라이버", "PWM 드라이버", "서보 컨트롤러", "Adafruit 815"], type: "actuator",
    boardCompatibility: "I2C(기본 주소 0x40) · 로직 2.3~5.5V · 서보 16개까지 · 서보 전원은 따로",
    voltageMin: 2.3, voltageMax: 5.5, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["I2C", "PWM 출력 16개"], i2cAddresses: ["0x40"],
    pins: [
      pin("VCC", ["power_in"], { aliases: ["VDD"] }), pin("GND", ["ground"], { aliases: ["VSS"] }), pin("SDA", ["i2c_sda"]), pin("SCL", ["i2c_scl"]), pin("OE", ["gpio"]),
      pin("V+", ["power_in"], { aliases: ["VSERVO", "SERVO_V", "PWRIN"], maxV: 6 }),
      ...Array.from({ length: 16 }, (_, n) => pin(`LED${n}`, ["signal"], { aliases: [`PWM${n}`, `CH${n}`, `${n}`] }))
    ], pinOrder: ["GND", "OE", "SCL", "SDA", "VCC", "V+"], dimensionsMm: [62.5, 25.4, 3], renderer: fallback,
    warnings: [
      "칩 전원(VCC)과 서보 전원(V+)은 다른 줄이에요. 서보 전원은 라즈베리파이의 5V 핀이 아니라 따로 준비한 5V에서 받고, GND만 함께 이어요.",
      "주소는 A0~A5 납땜 점퍼로 정해요. 모두 열려 있으면 0x40이에요. 한 버스에 62개까지 달 수 있어요.",
      "출력 핀 하나는 5V에서 25mA를 받아들이고 10mA를 내보내요. 서보의 신호선에는 충분하지만, 서보 전원은 이 칩이 주지 않아요.",
      "OE는 LOW여야 출력이 나와요. 쓰지 않으면 GND에 이어요.",
      "입력과 출력은 5.5V까지 견뎌요. 3.3V 보드(라즈베리파이)에는 VCC를 3.3V에 이어 I2C 풀업이 3.3V가 되게 해요.",
      "핀 이름과 치수는 Adafruit 모듈(제품 815) 기준이에요. 옆 헤더는 GND·OE·SCL·SDA·VCC·V+ 여섯 핀이고, 기판에 'VCC: 3-5V', 'V+: 6V Max'라고 인쇄돼 있어요(Adafruit 설계 파일). V+ 6V 한도는 이 기판의 값이에요.",
      "서보 전원은 나사 단자로 넣어요. 나사 단자에는 역전압 보호가 있고 옆 헤더의 V+ 핀에는 없어요(기판 인쇄). 서보의 허용 전압(SG90은 4.8~6V)에 맞춰요.",
      "출력 줄마다 220Ω 저항이 들어 있어요. 서보 3핀 커넥터를 한 번에 16개 꽂을 수 있어요. 기판은 62.5×25.4×3mm(헤더·단자 빼고)예요(제품 판매 페이지 기준)."
    ],
    unverified: ["칩이 쓰는 전류"],
    sourceUrls: ["https://cdn.sparkfun.com/assets/e/4/0/5/9/PCA9685.pdf", "https://www.adafruit.com/product/815", "https://github.com/adafruit/Adafruit-16-Channel-PWM-Servo-Driver-PCB"], verifiedAt: VERIFIED
  },
  {
    id: "power-switch-pololu-mosfet-mp", model: "큰 전류용 전원 스위치 (Pololu Big MOSFET Slide Switch, MP, 역전압 보호)", aliases: ["큰 전류 전원 스위치", "로봇 전원 스위치", "전지 전원 스위치", "MOSFET 전원 스위치", "MOSFET Slide Switch", "Pololu 2814", "Pololu 전원 스위치", "배터리 스위치"], type: "power",
    boardCompatibility: "전지와 회로 사이에 넣는 전원 스위치 · 4.5~32V · 계속 4A(더 뜨거워져도 되면 8A) · 2셀 리튬 팩과 모터 전류용",
    voltageMin: 4.5, voltageMax: 32, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 4000, interface: ["전원"], i2cAddresses: [],
    pins: [pin("VIN", ["power_in"], { aliases: ["IN", "IN+"] }), pin("VOUT", ["passive"], { aliases: ["OUT", "OUT+"] }), pin("GND", ["ground"]), pin("ON", ["signal"]), pin("SW", ["signal"])],
    dimensionsMm: [20.3, 25.4, 4.1], renderer: fallback,
    warnings: [
      "전지의 +를 VIN에, 회로 쪽을 VOUT에 이어요. 기판의 작은 슬라이드 스위치가 MOSFET을 켜고 꺼서, 큰 전류는 스위치가 아니라 MOSFET으로 흘러요.",
      "권장 전압은 4.5~32V(절대 최대 40V)예요. 2셀 리튬 팩(약 6~8.4V)에 맞아요. 1셀(3.7V)에는 낮은 전압용(LV, 1.8~16V)을 써요.",
      "계속 흘릴 수 있는 전류는 기판이 55℃ 더 뜨거워지는 조건에서 4A, 150℃까지 올라가도 되는 조건에서 8A예요(12V, 주위 22℃, 바람 없음). 케이스 안에서는 4A로 봐요.",
      "거꾸로 꽂아도 망가지지 않게 막아 줘요(역전압 보호). 켜져 있으면 표시 LED가 켜져요.",
      "ON 핀에 약 1V 넘는 신호를 주면 켜져요(최대 30V). 이때 기판 스위치는 꺼짐 쪽에 둬요. 바깥에 다른 스위치를 달려면 스위치 제어 단자와 GND 사이에 이어요. 이 카드는 그 단자를 SW로 적었는데, 기판의 인쇄 글자는 그림으로만 있어 확인하지 못했어요.",
      "제조사는 이 스위치를 비상 정지나 안전 차단용으로 쓰지 말라고 적어요. 사람이 다칠 수 있는 기계에는 따로 차단 장치를 둬요.",
      "큰 전류를 끊을 때 선이 길면 전압이 순간 튀어요. 전지 선을 짧게 하고 스위치 가까이에 콘덴서를 둬요(제조사 안내).",
      "치수 20.3×25.4×4.1mm는 문서의 인치 값(0.8×1.0×0.16)을 바꾼 것이에요. 값은 만든 회사(Pololu)의 제품 판매 페이지 기준이에요."
    ],
    unverified: ["스위치 제어 단자의 인쇄 표기"],
    sourceUrls: ["https://www.pololu.com/product/2814"], verifiedAt: VERIFIED
  },
  {
    id: "buck-ap63357-5v", model: "5V 강압(벅) 모듈 AP63357 (SparkFun Buck Regulator 5V, 3A급)", aliases: ["AP63357", "5V 강압 모듈", "벅 컨버터 5V", "강압 모듈", "벅 모듈", "DC-DC 강압", "5V 3A 레귤레이터", "Buck Regulator"], type: "power",
    boardCompatibility: "6~32V 입력 → 5V 출력 · 2셀 리튬 팩(7.4V)에서 5V 만들기",
    voltageMin: 6, voltageMax: 32, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 3000, interface: ["전원"], i2cAddresses: [],
    pins: [pin("VIN", ["power_in"], { aliases: ["IN+", "IN", "VIN+"] }), pin("GND", ["ground"], { aliases: ["IN-", "OUT-", "VIN-", "VOUT-"] }), pin("5V", ["passive"], { aliases: ["VOUT", "OUT+", "OUT", "VOUT+"] }), pin("EN", ["signal"])],
    dimensionsMm: [25.4, 25.4, null], renderer: fallback,
    warnings: [
      "입력은 6V 이상이어야 5V가 안정적으로 나와요(칩 자체는 3.8~32V). 2셀 리튬 팩이 많이 방전돼 6V 아래로 내려가면 출력이 흔들려요.",
      "칩은 3.5A까지지만 이 모듈은 열 때문에 3A를 최대로 봐요. 3.5A를 뽑으려면 방열판과 바람이 필요해요.",
      "라즈베리파이 5는 5V 5A를 권장해요. 이 모듈(3A)로도 켜지지만 USB 장치가 600mA까지만 쓸 수 있고, 일이 몰리면 전압이 떨어질 수 있어요. 전압 부족 경고가 뜨는지 확인해요.",
      "출력을 보드에 잇기 전에 멀티미터로 5V가 맞는지 먼저 재요.",
      "출력 핀 표기(5V)와 EN 핀 동작 전압은 확인하지 못했어요. 치수는 25.4×25.4mm(1인치)예요."
    ],
    unverified: ["출력 핀 표기", "EN 핀 문턱 전압"],
    sourceUrls: ["https://www.sparkfun.com/sparkfun-buck-regulator-breakout-5v-ap63357.html"], verifiedAt: VERIFIED
  },
  {
    id: "buck-module-lm2596", model: "LM2596 가변 강압(벅) 모듈 (칩 데이터시트 기준, 3A급)", aliases: ["LM2596", "LM2596S", "가변 강압 모듈", "DC-DC 벅 모듈", "스텝다운 모듈", "가변 벅 컨버터"], type: "power",
    boardCompatibility: "4.5~40V 입력 → 1.2~37V 가변 출력 · 최대 3A(방열 필요) · 전지 전압을 5V 등으로 내리기",
    voltageMin: 4.5, voltageMax: 40, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 3000, interface: ["전원"], i2cAddresses: [],
    pins: [pin("IN+", ["power_in"], { aliases: ["VIN", "IN", "VIN+"] }), pin("GND", ["ground"], { aliases: ["IN-", "OUT-", "VIN-", "VOUT-"] }), pin("OUT+", ["passive"], { aliases: ["VOUT", "OUT", "VOUT+"] })],
    dimensionsMm: null, renderer: fallback,
    warnings: [
      "숫자는 TI의 LM2596 칩 데이터시트(SNVS124G)에서 읽었어요. 입력 4.5~40V(절대 최대 45V), 출력 3A, 가변형 출력 1.2~37V예요.",
      "가변형은 부하를 잇기 전에 멀티미터를 보며 출력 전압을 먼저 맞춰야 해요. 처음 출력이 높게 나올 수 있어요.",
      "3A는 방열이 될 때의 값이에요. 데이터시트는 대부분의 조건에서 방열판이 필요하다고 적어요. 방열판 없는 작은 모듈로 라즈베리파이 5처럼 3A 가까이 쓰는 보드를 켜면 뜨거워져 꺼질 수 있어요.",
      "스위칭 주파수는 150kHz예요. 저울·마이크처럼 잡음에 민감한 회로와는 떨어뜨려 놓아요.",
      "모듈의 단자 표기(IN+·IN−·OUT+·OUT−)와 치수는 만드는 곳마다 달라요. 이 카드의 핀 이름은 흔한 표기이고 원문으로 확인한 것이 아니에요.",
      "MP1584·XL4015 모듈은 칩이 달라 이 카드와 값이 달라요. 두 칩의 제조사 사이트가 열리지 않아 카드를 만들지 못했어요.",
      "값을 확인한 5V 고정 강압 모듈 카드(buck-ap63357-5v)가 있어요."
    ],
    unverified: ["모듈 단자 표기", "모듈이 방열 없이 낼 수 있는 전류"],
    sourceUrls: ["https://www.ti.com/lit/ds/symlink/lm2596.pdf"], verifiedAt: VERIFIED
  },

  // ───────────────────────── 무게·온도 (저울 다음 버전) ─────────────────────────
  {
    id: "nau7802-qwiic-scale", model: "NAU7802 24비트 로드셀 ADC 모듈 (SparkFun Qwiic Scale)", aliases: ["NAU7802", "Qwiic Scale", "로드셀 ADC", "24비트 ADC", "저울 ADC", "HX711 대안", "I2C 로드셀 앰프"], type: "sensor",
    boardCompatibility: "I2C(주소 0x2A 고정) · 3.3V · 로드셀 4선 연결 · HX711보다 배선이 표준적",
    voltageMin: 2.7, voltageMax: 5.5, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["I2C"], i2cAddresses: ["0x2A"],
    pins: [
      pin("3V3", ["power_in"], { aliases: ["VCC", "VIN", "3.3V"] }), pin("GND", ["ground"]), pin("SDA", ["i2c_sda"]), pin("SCL", ["i2c_scl"]), pin("INT", ["signal"], { aliases: ["DRDY"] }), pin("AVDD", ["signal"]),
      pin("E+", ["passive"], { aliases: ["RED", "REFP"] }), pin("E-", ["passive"], { aliases: ["BLK", "BLACK"] }), pin("A-", ["passive"], { aliases: ["WHT", "WHITE", "VIN1N"] }), pin("A+", ["passive"], { aliases: ["GRN", "GREEN", "VIN1P"] })
    ], dimensionsMm: null, renderer: fallback,
    warnings: [
      "칩은 2.7~5.5V지만 Qwiic 선으로 쓸 때는 3.3V로 써요. 회로도에 'Qwiic 버스에 3.3V보다 높은 전압을 올리지 않게 조심'이라고 적혀 있어요.",
      "주소가 0x2A로 고정이에요. 로드셀 앰프를 여러 개 쓰려면 I2C 멀티플렉서가 필요해요.",
      "HX711과 달리 I2C라서 다른 I2C 센서(온도 센서 등)와 선 두 개를 같이 써요. 보드 핀을 아낄 수 있어요.",
      "로드셀 단자의 인쇄(색 또는 E+·A+ 등)는 확인하지 못했어요. 이 카드는 E+·E−·A−·A+로 적었어요. 값이 거꾸로 움직이면 신호선 두 개를 바꿔요.",
      "두 번째 채널(B+·B−)도 있어요. 모듈 치수와 동작 전류는 확인하지 못했어요."
    ],
    unverified: ["로드셀 단자 표기", "동작 전류"],
    sourceUrls: ["https://cdn.sparkfun.com/assets/e/c/8/7/6/NAU7802_Data_Sheet_V1.7.pdf", "https://www.sparkfun.com/products/15242", "https://cdn.sparkfun.com/assets/6/a/5/9/d/Qwiic_Scale.pdf"], verifiedAt: VERIFIED
  },
  {
    id: "tmp117-qwiic", model: "TMP117 고정밀 온도 센서 모듈 (SparkFun, Qwiic)", aliases: ["TMP117", "고정밀 온도 센서", "온도 보정 센서", "I2C 온도 센서", "온도 센서(정밀)"], type: "sensor",
    boardCompatibility: "I2C(주소 0x48, 바꾸면 0x49·0x4A·0x4B) · 1.8~5.5V · ±0.1℃",
    voltageMin: 1.8, voltageMax: 5.5, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["I2C"], i2cAddresses: ["0x48", "0x49", "0x4A", "0x4B"],
    pins: [pin("3V3", ["power_in"], { aliases: ["VCC", "VIN", "V+", "3.3V"] }), pin("GND", ["ground"]), pin("SDA", ["i2c_sda"]), pin("SCL", ["i2c_scl"]), pin("INT", ["signal"], { aliases: ["ALERT"] }), pin("ADD0", ["signal"], { aliases: ["ADR"] })],
    dimensionsMm: null, renderer: fallback,
    warnings: [
      "−20~50℃에서 보정 없이 ±0.1℃예요. 저울의 온도에 따른 값 변화를 보정하는 데 충분해요.",
      "센서는 로드셀 가까이에 둬요. 보드나 레귤레이터처럼 따뜻해지는 부품 옆에 두면 로드셀 온도와 달라져요.",
      "주소는 ADD0를 GND(0x48)·V+·SDA·SCL 중 어디에 잇느냐로 정해요. 기본은 0x48이에요.",
      "쓰는 전류가 아주 작지만(대기 150nA) 동작 전류 값은 카드에 넣지 않았어요. 모듈 치수도 확인하지 못했어요."
    ],
    unverified: ["동작 전류", "모듈 핀 표기"],
    sourceUrls: ["https://cdn.sparkfun.com/assets/9/e/5/1/8/tmp117.pdf", "https://www.sparkfun.com/products/15805"], verifiedAt: VERIFIED
  },
  {
    id: "ds18b20-waterproof", model: "DS18B20 방수 온도 센서 (선 달린 탐침)", aliases: ["DS18B20", "방수 온도 센서", "온도 탐침", "1-Wire 온도 센서", "원와이어 온도 센서"], type: "sensor",
    boardCompatibility: "디지털 핀 1개(1-Wire) · 3.0~5.5V · 데이터선에 풀업 저항 필요",
    voltageMin: 3, voltageMax: 5.5, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 1.5, interface: ["1-Wire"], i2cAddresses: [],
    pins: [pin("VCC", ["power_in"], { aliases: ["VDD", "RED"] }), pin("GND", ["ground"], { aliases: ["BLACK", "BLK"] }), pin("DQ", ["gpio"], { aliases: ["DATA", "SIG", "WHITE", "WHT"] })],
    dimensionsMm: null, renderer: fallback,
    warnings: [
      "선 색: 빨강 VCC, 검정 GND, 흰색 데이터(스파크펀 제품 기준). 노란 선이 데이터인 제품도 있어요.",
      "데이터선(DQ)과 VCC 사이에 풀업 저항(약 4.7kΩ)이 꼭 있어야 해요.",
      "정확도는 −10~85℃에서 ±0.5℃예요. 저울 온도 보정에는 쓸 수 있지만 TMP117(±0.1℃)보다 거칠어요.",
      "신호 전압은 VCC를 따라가요. 3.3V 보드에는 VCC를 3.3V에 이어요.",
      "탐침은 지름 7mm, 길이 약 26mm의 스테인리스 관이고 선 길이는 1.8m예요."
    ],
    unverified: ["탐침 전체 치수"],
    sourceUrls: ["http://cdn.sparkfun.com/datasheets/Sensors/Temp/DS18B20.pdf", "https://www.sparkfun.com/products/11050"], verifiedAt: VERIFIED
  },

  // ───────────────────────── 공통: 레벨 변환·커넥터·USB-C ─────────────────────────
  {
    id: "level-shifter-bss138-4ch", model: "양방향 레벨 시프터 4채널 (BSS138)", aliases: ["레벨 시프터", "레벨 컨버터", "로직 레벨 컨버터", "Logic Level Converter", "BSS138", "3.3V 5V 변환", "레벨 변환 모듈"], type: "passive",
    boardCompatibility: "3.3V 보드와 5V 부품 사이의 신호 4개 · I2C에도 쓸 수 있음",
    voltageMin: null, voltageMax: null, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: null, interface: ["신호 4채널(양방향)"], i2cAddresses: [],
    pins: [
      pin("HV", ["power_in"], { aliases: ["5V"] }), pin("LV", ["power_in"], { aliases: ["3V3"] }), pin("GND", ["ground"]),
      ...[1, 2, 3, 4].flatMap((n) => [pin(`HV${n}`, ["signal"], { aliases: [`H${n}`, `B${n}`] }), pin(`LV${n}`, ["signal"], { aliases: [`L${n}`, `A${n}`] })])
    ], dimensionsMm: [16.05, 13.33, null], renderer: fallback,
    warnings: [
      "HV에는 높은 쪽 전원(예: 5V), LV에는 낮은 쪽 전원(예: 3.3V), GND는 두 쪽 모두와 이어요. 전원 세 선을 다 이어야 동작해요.",
      "신호는 같은 번호끼리 짝이에요. 5V 부품의 신호를 HV1에, 3.3V 보드 핀을 LV1에 이어요.",
      "2.8V·1.8V 부품에도 쓸 수 있어요.",
      "빠른 신호(SPI 수 MHz, WS2812B)는 모서리가 뭉개질 수 있어요. 그런 신호에는 전용 버퍼 칩을 써요.",
      "채널 핀 표기(HV1·LV1)는 흔한 모듈 기준이에요. 실물 인쇄로 확인해요."
    ],
    unverified: ["채널 핀 표기"],
    sourceUrls: ["https://www.sparkfun.com/products/12009", "http://cdn.sparkfun.com/datasheets/BreakoutBoards/BSS138.pdf"], verifiedAt: VERIFIED
  },
  {
    id: "jst-ph-2pin", model: "JST-PH 2핀 커넥터 (2.0mm, 전지용)", aliases: ["JST-PH", "JST PH", "JST 2핀", "전지 커넥터", "배터리 커넥터", "PH 2.0", "PH2.0"], type: "passive",
    boardCompatibility: "1셀 리튬 전지를 꽂고 빼는 커넥터 · 핀 간격 2.0mm",
    voltageMin: null, voltageMax: 100, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 2000, interface: ["전원 2선"], i2cAddresses: [],
    pins: [pin("+", ["passive"], { aliases: ["1"] }), pin("-", ["passive"], { aliases: ["2", "GND"] })], dimensionsMm: null, renderer: fallback,
    warnings: [
      "핀 간격 2.0mm, 정격 2A(AWG24 선), 100V예요. 2A를 넘는 전류(로봇 모터 전원)에는 더 큰 커넥터를 써요.",
      "어느 핀이 +인지는 정해진 표준이 없어요. 전지와 보드의 +/− 표시를 꼭 맞춰 보고 꽂아요. 반대면 보드가 망가져요.",
      "브레드보드(2.54mm)에는 맞지 않아요.",
      "2핀 하우징의 치수는 확인하지 못했어요."
    ],
    sourceUrls: ["http://www.sparkfun.com/datasheets/Prototyping/Connectors/ePH.pdf", "https://www.sparkfun.com/products/9749"], verifiedAt: VERIFIED
  },
  {
    id: "qwiic-cable-jst-sh-4pin", model: "Qwiic / STEMMA QT 케이블 (JST-SH 4핀 1.0mm)", aliases: ["Qwiic", "Qwiic 케이블", "STEMMA QT", "JST-SH", "JST SH 4핀", "I2C 케이블", "퀵 케이블"], type: "passive",
    boardCompatibility: "납땜 없이 I2C 모듈을 잇는 4선 케이블 · 3.3V 전용",
    voltageMin: null, voltageMax: 3.3, logicVoltage: 3.3, typicalCurrentMa: null, maxCurrentMa: null, interface: ["I2C", "전원"], i2cAddresses: [],
    pins: [pin("GND", ["passive"], { aliases: ["BLACK"] }), pin("3V3", ["passive"], { aliases: ["RED", "3.3V"] }), pin("SDA", ["passive"], { aliases: ["BLUE"] }), pin("SCL", ["passive"], { aliases: ["YELLOW"] })], dimensionsMm: null, renderer: fallback,
    warnings: [
      "핀 간격 1.0mm의 4핀 커넥터예요. 방향이 정해져 있어 거꾸로 꽂히지 않아요.",
      "Qwiic 버스에는 3.3V만 올려요. 5V를 올리면 다른 Qwiic 모듈이 망가질 수 있어요.",
      "선 색과 핀 순서, 허용 전류는 이 카드에서 확인하지 못했어요."
    ],
    unverified: ["선 색·핀 순서", "허용 전류"],
    sourceUrls: ["https://www.sparkfun.com/products/14495", "https://cdn.sparkfun.com/assets/6/a/5/9/d/Qwiic_Scale.pdf"], verifiedAt: VERIFIED
  },
  {
    id: "usb-c-breakout", model: "USB-C 전원 브레이크아웃 (SparkFun USB-C Breakout)", aliases: ["USB-C 브레이크아웃", "USB-C 전원 모듈", "USB C 커넥터 모듈", "USB-C Breakout", "타입C 전원", "USB-C 단자"], type: "power",
    boardCompatibility: "USB-C로 5V 받기 · 납땜 핀 6개",
    voltageMin: null, voltageMax: null, logicVoltage: null, typicalCurrentMa: null, maxCurrentMa: 1500, interface: ["전원", "USB 2.0 데이터"], i2cAddresses: [],
    pins: [pin("VBUS", ["power_5v"], { aliases: ["5V", "VCC"] }), pin("GND", ["ground"]), pin("CC1", ["signal"]), pin("CC2", ["signal"]), pin("D+", ["signal"], { aliases: ["DP"] }), pin("D-", ["signal"], { aliases: ["DM"] })],
    dimensionsMm: [22.1, 14, 4.9], renderer: fallback, poweredByConnector: true,
    warnings: [
      "기본 1.5A, 전원을 주는 쪽에 따라 3A까지예요. 그보다 큰 전류(라즈베리파이 5의 5A)는 이 모듈로 받지 않아요.",
      "USB-C 충전기는 CC 핀에 저항(5.1kΩ, GND로)이 있어야 5V를 내주는 것이 많아요. 이 모듈에 그 저항이 달려 있는지는 확인하지 못했어요. C-to-C 케이블로 전원이 안 들어오면 이 저항을 확인해요.",
      "VBUS는 5V예요. 3.3V 부품에 바로 잇지 않아요."
    ],
    unverified: ["CC 저항 유무"],
    sourceUrls: ["https://www.sparkfun.com/products/15100", "https://cdn.sparkfun.com/assets/6/1/7/9/8/USB-C-Breakout_Schematic.pdf"], verifiedAt: VERIFIED
  }
];
