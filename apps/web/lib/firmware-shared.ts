import type { LocalProject } from "./project-types";
import { findCard } from "./parts/catalog";
import { hasUnits, linksOf, unitById, unitCatalogId } from "./units";

// 펌웨어 올리기에서 서버와 브라우저가 함께 쓰는 순수 함수(보드 표, 길 판단, 기대 줄 대조).
// node 전용 기능을 쓰지 않는다: 테스트 화면이 그대로 가져다 쓴다.

// ─── 보드 ─────────────────────────────────────────────────────────

export type ChipFamily = "esp32" | "esp32s3" | "esp32c3" | "avr" | "rp2040";
/** 보드 하나에 대해 알아야 할 것. 값은 arduino-esp32 boards.txt 기준이며 실물 확인 목록에 있다 */
export type BoardFlash = {
  catalogId: string;
  boardName: string;
  /** arduino-cli의 보드 이름(FQBN). 메뉴 옵션까지 포함 */
  fqbn: string;
  /** arduino-cli core install 이름과 보드 매니저 주소 */
  core: string;
  coreUrl: string | null;
  /** 설치할 코어 버전. 정해 두면 같은 소스가 같은 결과를 낸다(없으면 연결 앱이 색인의 최신을 쓴다) */
  coreVersion?: string | null;
  chip: ChipFamily;
  /** 브라우저(esptool-js)로 올릴 수 있는 보드인가 */
  browserFlash: boolean;
  /** ESP32 계열의 플래시 배치. 연결 앱이 결과 파일에 주소를 붙일 때 쓴다 */
  layout: { bootloader: number; partitions: number; bootApp0: number; app: number } | null;
  /** 어느 구멍에 꽂는지, 한 줄 */
  usbPlug: string;
  /** 업로드가 안 붙을 때 누르는 버튼. 없으면 null */
  bootButton: { name: string; how: string } | null;
  /** 시리얼 창의 기본 속도 */
  baud: number;
  /** 시리얼에 아무것도 안 나올 때 이 보드에서 먼저 볼 것 */
  silentHint: string;
};

const ESP32_URL = "https://espressif.github.io/arduino-esp32/package_esp32_index.json";
// 실물 보드에서 컴파일·업로드가 확인된 코어 버전대("3.3.x, 4.x 아님").
// XIAO ESP32S3의 USB 시리얼 메뉴는 다른 보드와 반대(CDCOnBoot.default = 켜짐)라 옵션을 붙이지 않는다 (arduino-esp32 boards.txt 3.3.8·3.3.13에서 확인).
const ESP32_CORE_VERSION = "3.3.13";
const LAYOUT_ESP32 = { bootloader: 0x1000, partitions: 0x8000, bootApp0: 0xe000, app: 0x10000 };
const LAYOUT_S3 = { bootloader: 0x0, partitions: 0x8000, bootApp0: 0xe000, app: 0x10000 };

export const BOARD_FLASH: Record<string, BoardFlash> = {
  "esp32-devkit-v1": { catalogId: "esp32-devkit-v1", boardName: "ESP32 DevKit V1", fqbn: "esp32:esp32:esp32", core: "esp32:esp32", coreUrl: ESP32_URL, coreVersion: ESP32_CORE_VERSION, chip: "esp32", browserFlash: true, layout: LAYOUT_ESP32, usbPlug: "보드 한쪽 끝의 USB 구멍(마이크로 USB) 하나에 꽂아요.", bootButton: { name: "BOOT", how: "‘연결 중…’에서 멈추면 USB 구멍 옆의 BOOT 버튼을 누른 채로 기다리다가, 진행 막대가 움직이면 손을 떼요." }, baud: 115200, silentHint: "올린 뒤 EN(리셋) 버튼을 한 번 짧게 눌러 보세요. 처음부터 다시 시작하면서 줄이 찍혀요." },
  "xiao-esp32s3-sense": { catalogId: "xiao-esp32s3-sense", boardName: "Seeed XIAO ESP32S3", fqbn: "esp32:esp32:XIAO_ESP32S3", core: "esp32:esp32", coreUrl: ESP32_URL, coreVersion: ESP32_CORE_VERSION, chip: "esp32s3", browserFlash: true, layout: LAYOUT_S3, usbPlug: "보드의 USB-C 구멍에 꽂아요. 구멍은 하나뿐이에요.", bootButton: { name: "B(BOOT)", how: "보드의 B 버튼을 누른 채로 USB를 꽂고, 꽂은 뒤 손을 떼요. 그다음 다시 ‘올리기’를 눌러요." }, baud: 115200, silentHint: "올린 뒤 R(리셋) 버튼을 한 번 짧게 눌러 보세요." },
  "m5stack-atoms3-lite": { catalogId: "m5stack-atoms3-lite", boardName: "M5Stack ATOMS3 Lite", fqbn: "esp32:esp32:m5stack_atoms3:CDCOnBoot=cdc,PartitionScheme=default_8MB", core: "esp32:esp32", coreUrl: ESP32_URL, coreVersion: ESP32_CORE_VERSION, chip: "esp32s3", browserFlash: true, layout: LAYOUT_S3, usbPlug: "작은 정육면체 아래쪽의 USB-C 구멍에 꽂아요.", bootButton: { name: "옆면 리셋", how: "옆면 버튼을 LED가 초록색이 될 때까지 2초쯤 꾹 눌렀다 떼요. 그다음 다시 ‘올리기’를 눌러요. 다 올리고 나면 같은 버튼을 짧게 한 번 눌러요." }, baud: 115200, silentHint: "다 올린 뒤 옆면 버튼을 짧게 한 번 눌러야 새 펌웨어로 시작해요." },
  // ESP32-C3 두 보드: FQBN과 USB 시리얼 기본값(CDCOnBoot 기본 = 켜짐, 옵션을 붙이지 않는다), 부트로더 주소 0x0은
  // arduino-esp32 3.3.13 boards.txt의 XIAO_ESP32C3·nologo_esp32c3_super_mini에서 읽었다. 주소 배치는 S3와 같다.
  // XIAO는 화면에서 올리기를 연다: 닫아 두었더니 사람이 프로그램(Arduino IDE)을 내려받아야 하는 줄 알고 멈췄다.
  // 실물로는 아직 확인하지 못했다(docs/FIRMWARE-FLASH.md의 실물 확인 목록). SuperMini는 만든 곳마다 달라 닫아 둔다.
  "xiao-esp32c3": { catalogId: "xiao-esp32c3", boardName: "Seeed XIAO ESP32C3", fqbn: "esp32:esp32:XIAO_ESP32C3", core: "esp32:esp32", coreUrl: ESP32_URL, coreVersion: ESP32_CORE_VERSION, chip: "esp32c3", browserFlash: true, layout: LAYOUT_S3, usbPlug: "보드의 USB-C 구멍에 꽂아요. 구멍은 하나뿐이에요.", bootButton: { name: "B(BOOT)", how: "보드의 B 버튼을 누른 채로 USB를 꽂고, 꽂은 뒤 손을 떼요. 그다음 다시 ‘올리기’를 눌러요." }, baud: 115200, silentHint: "올린 뒤 USB를 뽑았다 다시 꽂아 보세요. 시리얼 창은 그다음에 다시 열어요." },
  "esp32-c3-supermini": { catalogId: "esp32-c3-supermini", boardName: "ESP32-C3 SuperMini", fqbn: "esp32:esp32:nologo_esp32c3_super_mini", core: "esp32:esp32", coreUrl: ESP32_URL, coreVersion: ESP32_CORE_VERSION, chip: "esp32c3", browserFlash: false, layout: null, usbPlug: "보드의 USB-C 구멍에 꽂아요. 구멍은 하나뿐이에요.", bootButton: { name: "BOOT", how: "BOOT 버튼을 누른 채로 USB를 꽂고, 꽂은 뒤 손을 떼요. 그다음 다시 올려요." }, baud: 115200, silentHint: "올린 뒤 USB를 뽑았다 다시 꽂아 보세요. 시리얼 창은 그다음에 다시 열어요." },
  "arduino-uno-r3": { catalogId: "arduino-uno-r3", boardName: "Arduino UNO R3", fqbn: "arduino:avr:uno", core: "arduino:avr", coreUrl: null, chip: "avr", browserFlash: false, layout: null, usbPlug: "보드 모서리의 네모난 USB-B 구멍에 꽂아요(프린터 케이블 모양).", bootButton: null, baud: 9600, silentHint: "시리얼 창의 속도가 펌웨어의 Serial.begin 숫자와 같은지 보세요." },
  "arduino-nano": { catalogId: "arduino-nano", boardName: "Arduino Nano", fqbn: "arduino:avr:nano:cpu=atmega328", core: "arduino:avr", coreUrl: null, chip: "avr", browserFlash: false, layout: null, usbPlug: "보드 끝의 USB 구멍(미니 또는 USB-C)에 꽂아요.", bootButton: null, baud: 9600, silentHint: "시리얼 창의 속도가 펌웨어의 Serial.begin 숫자와 같은지 보세요." },
  "raspberry-pi-pico": { catalogId: "raspberry-pi-pico", boardName: "Raspberry Pi Pico", fqbn: "rp2040:rp2040:rpipico", core: "rp2040:rp2040", coreUrl: "https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json", chip: "rp2040", browserFlash: false, layout: null, usbPlug: "보드 끝의 마이크로 USB 구멍에 꽂아요.", bootButton: { name: "BOOTSEL", how: "BOOTSEL 버튼을 누른 채로 USB를 꽂고, 꽂은 뒤 손을 떼요." }, baud: 115200, silentHint: "올린 뒤 USB를 뺐다가 다시 꽂아 보세요." }
};

/** 프로젝트 회로에서 보드 부품의 카드 id. 장치가 여럿이면 unitId로 고른 장치의 보드(없으면 첫 장치) */
export function boardCatalogId(project: Pick<LocalProject, "build">, unitId?: string | null): string | undefined {
  const blueprint = project.build?.blueprint;
  if (hasUnits(blueprint)) { const unit = unitById(blueprint, unitId); return unitCatalogId(blueprint, unit) ?? boardIdByName(blueprint?.components?.find((c) => c.ref === unit?.boardRef)?.valueOrModel); }
  const comps = project.build?.blueprint.components ?? [];
  return comps.find((c) => findCard(c.catalogId)?.type === "board")?.catalogId
    // 부품 카드 없이 이름만 적힌 보드("XIAO ESP32S3")도 설계에 있는 보드다: 이름으로 아는 보드를 찾는다
    ?? comps.filter((c) => /board|controller|mcu/i.test(c.type)).map((c) => boardIdByName(c.valueOrModel)).find(Boolean)
    ?? boardIdByName(project.build?.blueprint.board);
}
const BOARD_NAMES: Array<[RegExp, string]> = [
  [/xiao.*esp32[- ]?s3/i, "xiao-esp32s3-sense"], [/xiao.*esp32[- ]?c3/i, "xiao-esp32c3"], [/atom\s?s3/i, "m5stack-atoms3-lite"], [/esp32[- ]?c3.*super\s?mini/i, "esp32-c3-supermini"],
  [/esp32.*(devkit|dev kit|wroom-32|doit)/i, "esp32-devkit-v1"], [/arduino.*uno|uno r3/i, "arduino-uno-r3"], [/arduino.*nano(?!.*(esp32|33|every))/i, "arduino-nano"], [/(raspberry pi|라즈베리\s?파이)\s*pico(?!\s*2)(?!\s*w)/i, "raspberry-pi-pico"]
];
/** 보드 이름에서 달그락이 컴파일할 줄 아는 보드의 카드 id. 모르는 이름이면 없다 */
export function boardIdByName(name: string | null | undefined): string | undefined {
  return name ? BOARD_NAMES.find(([re]) => re.test(name))?.[1] : undefined;
}
/** 회로에 보드는 있는데 달그락이 아직 컴파일·올리기를 모르는 보드면 그 이름. 보드가 없거나 아는 보드면 null */
export function unsupportedBoardName(project: Pick<LocalProject, "build">, unitId?: string | null): string | null {
  const id = boardCatalogId(project, unitId);
  if (!id || BOARD_FLASH[id]) return null;
  return findCard(id)?.model ?? id;
}
/** 그런 보드일 때 사람에게 할 말. 보드를 더하려면 BOARD_FLASH에 한 줄(FQBN·코어·배치)을 넣고 워커의 boards.txt에 같은 FQBN을 적는다 */
export const unsupportedBoardText = (name: string) => `‘${name}’ 보드는 아직 서버에서 컴파일해 올리지 못해요. 지금 서버가 컴파일하는 보드는 ${Object.values(BOARD_FLASH).map((b) => b.boardName).join(", ")}이고, 그 가운데 브라우저에서 바로 올릴 수 있는 것은 ESP32 계열이에요. 이 보드는 묶음을 내려받아 Arduino IDE나 그 보드의 도구로 올려 주세요.`;

/** 화면에 보이는 컴파일 상태 한 줄: "컴파일 중 · 2분째". 도구를 내려받거나 차례를 기다리는 중이면 그 말도 붙인다 */
export const runningFor = (seconds: number, status?: string | null): string => {
  const minutes = Math.floor(seconds / 60);
  return `컴파일 중${minutes >= 1 ? ` · ${minutes}분째` : ""}${status && /설치|내려받|기다|MB/.test(status) ? ` · ${status.replace(/[.。]+$/, "")}` : ""}`;
};

/** /api/helper/status의 serverCompile을 보고, 서버가 이 보드를 컴파일해 줄 수 있는지 */
export function serverCompiles(status: { available?: boolean; cores?: string[] } | null | undefined, board: Pick<BoardFlash, "core"> | null): boolean {
  return !!status?.available && !!board && Array.isArray(status.cores) && (status.cores.includes("*") || status.cores.includes(board.core));
}
export function boardFlashFor(catalogId: string | undefined): BoardFlash | null {
  return catalogId ? BOARD_FLASH[catalogId] ?? null : null;
}

// ─── 어느 길로 갈지 ────────────────────────────────────────────────

export type FlashEnv = {
  /** navigator.serial이 있는가 (크롬·엣지 PC) */
  webSerial: boolean;
  /** 휴대폰·태블릿인가 */
  mobile: boolean;
  /** 이 사람의 연결 앱이 켜져 있는가 */
  helperOnline: boolean;
  /** 연결 앱 없이도 서버가 이 보드를 컴파일해 줄 수 있는가 (/api/helper/status의 serverCompile로 정한다) */
  serverCompile?: boolean;
  /** 이 프로젝트의 보드 */
  board: BoardFlash | null;
  /** 회로에 보드는 있는데 아직 지원하지 않는 보드일 때 그 이름 (unsupportedBoardName) */
  unsupportedBoard?: string | null;
  /** 컴파일할 Arduino 펌웨어(.ino)가 있는가 */
  hasSketch: boolean;
};
/** wait = 이 화면에서 올릴 수 있는 보드인데 지금은 코드를 바꿔 줄 곳이 없다. IDE 길로 떨어뜨리지 않고 '다시 시도'로 기다린다 */
export type FlashPath = { path: "web" | "ide" | "wait"; title: string; reasons: string[]; fix: string | null };
export const FLASH_WAIT = { title: "지금은 올릴 수 없어요", reason: "달그락 서버가 잠시 쉬고 있어요. 코드 문제가 아니에요.", retry: "다시 시도" } as const;

/**
 * 화면이 스스로 고르는 길. web = 이 화면에서 컴파일·올리기·시리얼까지, ide = Arduino IDE를 따라 하는 길.
 * 막히는 이유를 모두 모아 사람이 알아들을 말로 돌려준다. 가장 먼저 풀 것 하나는 fix에 둔다.
 */
export function decideFlashPath(env: FlashEnv): FlashPath {
  const reasons: string[] = [];
  let fix: string | null = null;
  const add = (reason: string, how: string | null) => { reasons.push(reason); if (!fix && how) fix = how; };
  if (env.mobile) add("휴대폰이나 태블릿에서는 보드에 펌웨어를 올릴 수 없어요.", "보드를 꽂을 컴퓨터(윈도·맥)에서 이 화면을 열어 주세요.");
  else if (!env.webSerial) add("이 브라우저는 USB로 보드와 이야기하는 기능(Web Serial)이 없어요. 사파리·파이어폭스가 그래요.", "크롬이나 엣지로 이 화면을 열면 여기서 바로 올릴 수 있어요.");
  if (!env.board && env.unsupportedBoard) add(unsupportedBoardText(env.unsupportedBoard), null);
  else if (!env.board) add("이 프로젝트의 보드를 아직 몰라요.", "회로에 보드를 넣으면 알맞은 길을 알려 드려요.");
  else if (!env.board.browserFlash) add(`${env.board.boardName}는 아직 브라우저에서 올리기를 지원하지 않아요. 지금은 ESP32 계열 보드만 돼요.`, null);
  if (!env.hasSketch) add("올릴 Arduino 펌웨어(.ino)가 아직 없어요.", "달그락에게 펌웨어를 만들어 달라고 말해 주세요.");
  // 컴파일은 연결 앱이 켜져 있으면 연결 앱이, 아니면 서버가 한다. 둘 다 안 될 때만 막힌다
  // 올릴 수 있는 보드·브라우저·코드가 다 있는데 바꿔 줄 곳만 없으면: 기다렸다 다시 시도한다(Arduino IDE 12단계를 내밀지 않는다)
  if (!reasons.length && !env.helperOnline && !env.serverCompile) return { path: "wait", title: FLASH_WAIT.title, reasons: [FLASH_WAIT.reason], fix: null };
  if (env.board && !env.helperOnline && !env.serverCompile) add("지금은 서버에서 이 보드의 펌웨어를 만들 수 없는데, 컴퓨터의 달그락 연결 앱이 꺼져 있어요. 코드를 보드가 알아듣는 형태로 바꾸는 일(컴파일)을 맡을 곳이 없어요.", "연결 앱을 켜면 이 화면이 알아서 바뀌어요.");
  if (!reasons.length) return { path: "web", title: "이 화면에서 바로 올릴 수 있어요", reasons: [], fix: null };
  return { path: "ide", title: "지금은 Arduino IDE로 올리는 길을 안내할게요", reasons, fix };
}


/** 컴파일할 .ino가 있는가 (화면용. 실제 파일 고르기는 서버의 sketchFor) */
/**
 * 지금 있는 코드가 설계를 저장할 때 서버가 함께 만든 '기본 골격'뿐인가. 골격은 핀 하나를 읽어 서보 하나를 움직이는 정도라,
 * 화면·거리 센서·서보 여럿이 든 설계에서는 올려도 물건이 하기로 한 일을 하지 않는다 → 만들기 화면이 '코드 만들기'를 먼저 보인다.
 */
export const STARTER = /^(\/\/|#) Generated by 달그락 대장간/;
const STARTER_DRIVES = /button|switch|버튼|스위치|\bled\b|resistor|저항|capacitor|콘덴서|diode|1n\d|servo|서보|sg90|mg90|jack|잭|adapter|어댑터|battery|전지|배터리|fsr|압력|potentiometer|가변|breadboard|브레드보드|connector|커넥터/i;
export function starterCodeOnly(project: Pick<LocalProject, "workspaceFiles" | "build" | "codeSpace">): boolean {
  if (project.codeSpace || (project.workspaceFiles ?? []).some((f) => /\.(ino|py)$/i.test(f.filename))) return false;
  const code = (project.build?.artifacts ?? []).filter((a) => a.kind === "firmware" && /\.(ino|py)$/i.test(a.filename));
  if (!code.length || !code.every((a) => STARTER.test(a.content ?? ""))) return false;
  const parts = (project.build?.blueprint.components ?? []).filter((c) => c.type !== "board" && findCard(c.catalogId)?.type !== "board"), name = (c: (typeof parts)[number]) => `${c.type} ${c.valueOrModel}`;
  return parts.some((c) => !STARTER_DRIVES.test(name(c))) || parts.filter((c) => /servo|서보|sg90|mg90/i.test(name(c))).length > 1;
}
/** 이 장치에 올릴 코드가 다 됐는가. 설계에서 저절로 만든 첫 뼈대는 아직 다 된 코드가 아니다(센서를 읽지도, 무선으로 보내지도 않는다) */
export function unitCodeReady(project: Pick<LocalProject, "workspaceFiles" | "build" | "codeSpace">, unitId?: string | null): boolean {
  if (!unitId) return false;
  const made = project.codeSpace?.units?.[unitId];
  // 예전 요약에는 뼈대인지가 적혀 있지 않다: 버전이 적힌 코드만 다 된 것으로 본다(코드를 한 번 열면 요약이 새로 적힌다)
  if (made?.main && (made.starter === false || (made.starter === undefined && !!made.version))) return true;
  return (project.workspaceFiles ?? []).some((f) => f.filename.startsWith(`units/${unitId}/`) && /\.(ino|py)$/i.test(f.filename) && !STARTER.test(f.content ?? ""));
}
export function hasSketch(project: Pick<LocalProject, "workspaceFiles" | "build">, unitId?: string | null): boolean {
  if (hasUnits(project.build?.blueprint)) {
    const unit = unitById(project.build?.blueprint, unitId);
    if (!unit) return false;
    return (project.workspaceFiles ?? []).some((f) => /\.ino$/i.test(f.filename) && f.filename.startsWith(`units/${unit.id}/`)) || (project.build?.artifacts ?? []).some((a) => a.kind === "firmware" && a.unitId === unit.id && /\.ino$/i.test(a.filename));
  }
  return (project.workspaceFiles ?? []).some((f) => /\.ino$/i.test(f.filename)) || (project.build?.artifacts ?? []).some((a) => a.kind === "firmware" && /\.ino$/i.test(a.filename));
}

// ─── 시리얼 기대 줄 대조 ────────────────────────────────────────────

export type SerialMatch = { expected: string; seen: boolean; line: string | null; index: number | null };

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * 기대 줄 하나를 정규식으로. <무엇>·*·…·... 는 아무 글자, 기대 줄 안의 숫자는 아무 숫자로 본다
 * (센서 값은 매번 다르니까). 대소문자와 공백 수는 따지지 않는다.
 */
export function expectPattern(expected: string): RegExp {
  const parts = norm(expected).split(/(<[^>]*>|\*|…|\.\.\.|-?\d+(?:\.\d+)?)/);
  const body = parts.map((p, i) => i % 2 === 1 ? (/^-?\d/.test(p) ? "-?\\d+(?:\\.\\d+)?" : ".*?") : escape(p)).join("");
  return new RegExp(body);
}

/**
 * 받은 줄들에서 기대 줄마다 처음 맞는 줄을 찾는다. 맞았다고 통과가 되지는 않는다:
 * 화면은 "이 줄이 나왔어요"까지만 보여 주고, 판단은 사람이 버튼으로 한다.
 */
export function matchSerial(expected: string[], lines: string[]): SerialMatch[] {
  const normalized = lines.map(norm);
  return expected.map((e) => {
    const plain = norm(e);
    const re = expectPattern(e);
    const index = normalized.findIndex((line) => line.includes(plain) || re.test(line));
    return { expected: e, seen: index >= 0, line: index >= 0 ? lines[index] : null, index: index >= 0 ? index : null };
  });
}

/** 테스트 결과로 보낼 근거 글. 사람이 보낼지 고른다 */
export function serialEvidence(matches: SerialMatch[], lines: string[], limit = 12): string {
  const head = matches.map((m) => `${m.seen ? "✓" : "✗"} 기대 “${m.expected}”${m.line ? ` → 받은 줄 “${m.line.slice(0, 120)}”` : " → 아직 안 나옴"}`).join("\n");
  const tail = lines.slice(-limit).map((l) => l.slice(0, 160)).join("\n");
  return `${head}\n\n[시리얼 창 마지막 ${Math.min(limit, lines.length)}줄]\n${tail}`.slice(0, 1000);
}


/**
 * 와이파이를 쓰는 기기인가. 올리기 카드가 와이파이 이름·비밀번호 칸을 보일지 정한다.
 * 보드가 와이파이를 할 수 있고(ESP32 계열), 설계가 데이터를 보내거나 와이파이·알림을 말할 때.
 */
export function usesWifi(project: Pick<LocalProject, "build" | "dataContract">, unitId?: string | null): boolean {
  const board = boardFlashFor(boardCatalogId(project, unitId));
  if (!board || !board.chip.startsWith("esp32")) return false;
  // 장치끼리만 무선으로 말하는 장치(ESP-NOW·블루투스·USB)에는 공유기 이름과 비밀번호를 묻지 않는다
  const mine = unitId ? linksOf(project.build?.blueprint).filter((l) => l.from === unitId || l.to === unitId) : [];
  if (mine.length) return mine.some((l) => ["wifi", "wireless"].includes(l.kind) || l.to === "cloud" || l.from === "cloud");
  if (project.dataContract) return true;
  const bp = project.build?.blueprint;
  if (!bp) return false;
  return /wi-?fi|와이파이|무선|알림|휴대폰|스마트폰|인터넷|mqtt|https?|서버로|보내/i.test([bp.title, JSON.stringify(bp.firmware ?? {}), ...bp.components.map((c) => c.reason ?? "")].join(" "));
}
