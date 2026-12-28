import { solderDirect } from "./connect-way";
import { madeByShape } from "../body/plan";
import { shapeSteps } from "./shape-steps";
import { findCard, type PartCard } from "../parts/catalog";
import { backPadOf, resolvePin } from "../parts/rules";
import { fixTypos } from "../typos";
import { josa } from "../josa";
import { polite, rename } from "../polite";
import { isLoadCell, mountLines } from "../parts/loadcell";
import { carryDiff, type CarryDiff } from "../carry-over";
import { sameSoldering, type RepeatStage, type RepeatUnit, type StepRepeat } from "./repeat";
import { labelSafety } from "./safety-test";
import { gaugeIn, hasTail, planSolder, renameJoin, type SolderPlan } from "./solder-plan";
import type { CircuitComponent, CircuitNet, HousingRegion, JoinMethod, KnownJoin, LocalProject } from "../project-types";
import { joinLabel, knownJoin } from "../housing-words";
import { isWearable } from "../scope";
import { minutesText, pieceCount } from "./print-estimate";
import { computerPlan, dropCaseColors, fanLines, fixComputerOrder, helperTryHowTo, heatsinkLine, howToFor, partsFor, roleOfGuideStep, roleText, scrubRefs, type ComputerPlan } from "./computer";
import { powerWord, screenWord, usbPort, benchTry, bodyMistake, bodyJoint, wornTry, COMPUTER, DATA_CABLE, finishSteps, uploadsHere, WORKING_SYMPTOM } from "./finish";
import { HELPER_NAME } from "../linux-device";
import { breadboardOf, breadPlan, holeText, type BreadPlan } from "./breadboard";
import { joinTargets } from "./join-targets";
import { pinPlace, partKind, printedPin, servoPlugs, jackPlug, usbName, voltsOf } from "./wiring-words";
import { settle } from "./settle";
import { baseId, deviceProject, guideOwners, perDevice } from "./devices";
import { EXTERNAL_LABEL, isWireless, type DesignUnit } from "../units";
import { placesOf, plainUnit, type Place } from "../unit-places";
import { isRadio } from "../contract-kinds";
import { bodyLayout, frontSign, HALF_WORD, holeName, type BodyLayout, type BodyPart } from "./body-layout";
import { bodyOrderProblems, leavesLoose, poweredWork, type BodyOrderCode } from "./body-order";
import { leftoverMounts, movingParts, piecesOf, type Inner } from "./mounts";
import { troubleLine, tryLine, whenIt } from "./say";
import { fastenersOf, jumperKinds } from "./fasteners";
import { bodyShape, halvesOf, madeHere, printPieces, usbOpening } from "../housing-body";
import { hasGroup } from "./wire-stage";
import { switchNotes } from "./switch-notes";
import type { BodyView, LooseLead, BreadWire, ComputerRole, GuideConnection, GuidePin, GuideStep, OwnStep, PrintJob, SafetyDomain, StepCheck, WireColor } from "./types";

// 회로 기록과 하우징 계획에서 '처음 하는 사람이 따라 할 수 있는 단계'를 만든다.
//
// 규칙:
// - 한 단계에 동작 하나. 선 한 가닥, 꽂기 한 번, 확인 한 번.
// - 핀은 보드에 인쇄된 이름 그대로(부품 카드의 핀 이름). 회로 기록에 없는 연결은 만들지 않는다.
// - 위험한 단계 바로 뒤에 중간 테스트를 끼운다(전원선 납땜 뒤 통전, 전원 넣기 전 합선, 전지 잇기 전 극성).
//   끝에 몰아 두면 어디서 틀렸는지 알 수 없다.
// - 안전 한 줄은 그 일이 일어나는 단계에만 붙인다.
// - 글은 짧게. 제목은 두세 낱말, 할 일은 한 문장.
// 숫자(정상 전압 범위 등)는 부품 카드에 있을 때만 쓴다. 없으면 숫자 없이 말한다.

type P = Pick<LocalProject, "build" | "assembly" | "housing" | "power" | "scope" | "workflow" | "testPlan" | "productForm" | "release"> & Partial<Pick<LocalProject, "bodyDesign" | "buildPlan" | "swInterface" | "unitSetup" | "id" | "name" | "concepts">>;

const COLOR_KO: Record<WireColor, string> = { red: "빨간", black: "검은", yellow: "노란", green: "초록", blue: "파란", orange: "주황", white: "흰", purple: "보라" };
export const colorName = (c: WireColor) => COLOR_KO[c];
const SIGNAL_COLORS: WireColor[] = ["yellow", "green", "blue", "orange", "white", "purple"];
const LEAD_COLOR: Array<[RegExp, WireColor]> = [[/^(RED|빨강)$/i, "red"], [/^(BLK|BLACK|검정)$/i, "black"], [/^(WHT|WHITE|흰색)$/i, "white"], [/^(GRN|GREEN|초록)$/i, "green"], [/^(YEL|YELLOW|노랑)$/i, "yellow"], [/^(BLU|BLUE|파랑)$/i, "blue"]];
const leadColor = (pin: string): WireColor | null => LEAD_COLOR.find(([re]) => re.test(pin))?.[1] ?? null;
const BATTERY = /lipo|li-po|18650|리튬|전지|배터리|battery/i;
const isBattery = (c: CircuitComponent) => BATTERY.test(`${c.catalogId ?? ""} ${c.valueOrModel} ${c.type}`) && !/충전|charger|pisugar/i.test(`${c.catalogId ?? ""} ${c.valueOrModel}`);

export { josa };

export const SAFETY_LINE = {
  solder: "인두는 쓰지 않을 때 받침대에 꽂아요.",
  heatJoin: "식을 때까지 만지지 않아요.",
  nozzle: "도는 동안 손을 넣지 않아요.",
  printCollect: "판이 식은 뒤에 떼요.",
  lithiumWire: "전지의 두 선이 서로 닿으면 안 돼요.",
  lithiumCharge: "충전 중에는 자리를 지켜요. 뜨거우면 바로 뽑아요.",
  mains: "220V 쪽은 건드리지 않아요.",
  wearable: "가렵거나 저리면 바로 풀어요."
} as const;

export type StepContext = {
  hasMeter: boolean;
  hasIron: boolean;
  /** 납땜 한 자리에 드는 시간(분) */
  perJoint: number;
  domains: Set<SafetyDomain>;
  /** 이미 만든 기기를 고치는 중: 실물의 선 색을 모르므로 색을 지어내지 않는다("선 하나") */
  updating?: boolean;
  /** 조립 가이드가 빵판에 꽂아 보는 연습이다 */
  practice?: boolean;
};

export function contextOf(project: P): StepContext {
  const profile = project.workflow?.profile;
  const tools = profile?.tools ?? [];
  const confirmed = !!profile?.toolsConfirmed;
  const components = project.build?.blueprint.components ?? [];
  const domains = new Set<SafetyDomain>(["heat"]);
  const scoped: string[] = project.scope?.domains ?? [];
  if (scoped.includes("lithium") || components.some(isBattery) || (project.power?.source.kind === "battery" && /li|리튬|리포/i.test(project.power.source.part ?? ""))) domains.add("lithium");
  if (scoped.includes("mains") || project.power?.source.kind === "adapter") domains.add("mains");
  if (isWearable(project)) domains.add("wearable");
  return {
    // 도구를 아직 확인하지 않았으면 있다고 보고 안내한다(없으면 막혔어요에서 눈으로 하는 방법으로 바꾼다)
    hasMeter: !confirmed || (project.buildPlan?.setupItems ?? []).some((t) => /멀티미터|테스터|multimeter/i.test(t.item)) || tools.some((t) => /멀티미터|테스터|multimeter/i.test(t)),
    hasIron: !confirmed || tools.some((t) => /납땜|인두|solder/i.test(t)),
    perJoint: profile?.solderingSkill === "comfortable" ? 2 : profile?.solderingSkill === "none" ? 4 : 3,
    domains
  };
}

const slug = (s: string) => s.replace(/[^A-Za-z0-9가-힣+_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "x";

/** 짧은 이름에서 빼는 만든 곳 이름. 보드에는 모델 이름이 인쇄돼 있다 */
const BRANDS = new Set(["Seeed", "Studio", "M5Stack", "Adafruit", "SparkFun", "TowerPro", "Interlink", "NUCODE"]);
const TWO_WORD = new Set(["Arduino", "Pi"]);
/** 모델을 가르는 뒷말: "M5StickC Plus2"를 "M5StickC"라고 부르면 다른 물건이다 */
const MODEL_TAIL = /^(Plus\d?|Pro|Mini|Max|Lite)$/i;

/** 무슨 부품인지 쉬운 말. 단계 제목은 핀·갈래 이름(BAT-, VDD, 2)이 아니라 이 이름으로 쓴다 */
const PLAIN: Array<[RegExp, string]> = [
  [/drv2605|da7280|haptic|햅틱|진동 ?드라이버/i, "진동 드라이버"], [/진동|vibrat|\bERM\b|\bLRA\b/i, "진동 모터"],
  [/충전|charger|tp4056|mcp73831/i, "충전 모듈"], [/lipo|li-?po|li-?ion|18650|리튬|전지|배터리|battery/i, "전지"],
  [/hx711|nau7802|로드셀 앰프/i, "저울 증폭기"], [/load ?cell|로드셀/i, "로드셀"],
  [/\bimu\b|mpu-?6050|bno0\d|icm-?20948|lsm6|자이로|가속도/i, "움직임 센서"], [/pca9685|서보 ?(드라이버|컨트롤러)|servo ?(driver|controller)/i, "서보 드라이버"], [/servo|서보|\b[SM]G90S?\b/i, "서보"], [/stepper|스텝/i, "스텝 모터"],
  [/tb6612|drv8833|l298|l9110|모터 ?드라이버/i, "모터 드라이버"], [/motor|모터/i, "모터"], [/pump|펌프/i, "펌프"],
  [/oled|lcd|tft|display|디스플레이|화면/i, "화면"], [/ws2812|sk6812|neopixel|네오픽셀/i, "LED 줄"], [/\bled\b|엘이디/i, "LED"],
  [/buzzer|부저|버저|피에조/i, "부저"], [/speaker|스피커/i, "스피커"], [/\bmic\b|microphone|\bi2s mic|마이크/i, "마이크"],
  [/diode|다이오드|\b1n\d{4}|schottky|쇼트키/i, "다이오드"], [/dc ?jack|dc ?잭|배럴|barrel/i, "전원 잭"], [/어댑터|아답터|adapter/i, "전원 어댑터"], [/vl53|\btof\b|거리 ?센서|초음파|hc-?sr04/i, "거리 센서"], [/ttp223|touch|터치/i, "터치 센서"],
  [/\d+\s?[uµnp]f\b|전해/i, "콘덴서"],
  [/button|버튼|택트|스위치|switch/i, "버튼"], [/resistor|저항/i, "저항"], [/capacitor|콘덴서|커패시터/i, "콘덴서"],
  [/camera|카메라/i, "카메라"], [/buck|boost|강압|승압|regulator|레귤레이터/i, "전압 모듈"], [/relay|릴레이/i, "릴레이"],
  [/sensor|센서/i, "센서"]
];
export function plainPartName(c: Pick<CircuitComponent, "type" | "valueOrModel" | "catalogId"> | undefined, card: PartCard | null): string | null {
  if (!c) return null;
  if (card?.type === "board" || c.type === "board" || /^(mcu|보드|board)$/i.test(c.type)) return "보드";
  const text = `${c.catalogId ?? ""} ${card?.model ?? ""} ${c.valueOrModel} ${c.type}`;
  return PLAIN.find(([re]) => re.test(text))?.[1] ?? null;
}
/** 헤더로 나오지 않은 납땜 자리인가: 부품 카드에 자리가 없는 전지 패드(BAT, BAT-)처럼 납땜으로만 닿는 곳 */
const PAD_NAME = /^(V?BAT[+-]?|BAT_GND|PAD.*|.*패드)$/i;
const isPad = (card: PartCard | null, pin: string) => card?.type === "board" && PAD_NAME.test(resolvePin(card, pin)?.name ?? pin) && resolvePin(card, pin)?.xMm == null;

/** 영어 낱말이지만 부품의 이름이 되지 못하는 것("DC 잭 …"의 DC) */
const NOT_A_NAME = new Set(["DC", "AC", "USB", "MINI", "Mini"]);
/** 커넥터의 암수와 모양을 말하는 낱말은 부품의 이름이 아니다("DC잭 터미널 암" → "암") */
const NOT_A_KO_NAME = /^(암|수|암수|수암|암컷|수컷|핀|단자|터미널|모듈|세트|홀|구멍|타입|형)$/;
/** 같은 부품이 여럿일 때 부르는 이름: 완성품 형태의 이름표("고개 좌우 서보 MG90S")에서 모델 이름을 뗀 것 */
export function aliasesOf(project: Pick<LocalProject, "build" | "productForm">): Map<string, string> {
  const out = new Map<string, string>();
  for (const n of project.productForm?.internals ?? []) {
    const c = project.build?.blueprint.components.find((x) => x.ref === n.ref); if (!c) continue;
    const name = n.label.replace(/\s*\(.*?\)/g, "").split(/\s+/).filter((w) => !/^[A-Za-z0-9-]+$/.test(w)).join(" ").trim();
    if (name.length >= 2 && name.length <= 12 && /[가-힣]/.test(name)) out.set(n.ref, name);
  }
  return out;
}
function namer(components: CircuitComponent[], aliases?: Map<string, string>) {
  const byRef = new Map(components.map((c) => [c.ref, c]));
  const cardOf = (ref: string): PartCard | null => findCard(byRef.get(ref)?.catalogId);
  const isBoard = (ref: string) => cardOf(ref)?.type === "board" || byRef.get(ref)?.type === "board";
  /** 화면에 쓸 짧은 이름: 모델 이름의 첫 영문 낱말(HX711), 없으면 마지막 한글 낱말(로드셀). 같은 이름이 둘이면 ref를 붙인다 */
  const rawName = (ref: string) => { const c = byRef.get(ref); return (cardOf(ref)?.model ?? c?.valueOrModel ?? ref).replace(/\s*\(.*?\)/g, "").trim(); };
  const shortOf = (ref: string) => {
    const words = rawName(ref).replace(/^Raspberry Pi/, "Pi").split(/\s+/).filter((w) => w && !BRANDS.has(w));
    const i = words.findIndex((w) => /^[A-Za-z][A-Za-z0-9-]+$/.test(w));
    // 모델 번호가 아닌 영어 낱말뿐인 이름("Vibration Motor Unit")은 하는 일의 한글 이름으로 부른다("진동 모터")
    if (i >= 0 && !isBoard(ref) && !words.some((w) => /\d/.test(w) || /^[A-Z]{2,}[a-z]*$/.test(w)) && !words.some((w) => /[가-힣]/.test(w))) { const plain = plainPartName(byRef.get(ref), cardOf(ref)); if (plain) return plain; }
    if (i >= 0 && NOT_A_NAME.has(words[i])) { const plain = plainPartName(byRef.get(ref), cardOf(ref)); if (plain) return plain; }
    if (i >= 0) return TWO_WORD.has(words[i]) && words[i + 1] ? `${words[i]} ${words[i + 1]}` : words[i + 1] && MODEL_TAIL.test(words[i + 1]) ? `${words[i]} ${words[i + 1]}` : words[i];
    const plug = plainPartName(byRef.get(ref), cardOf(ref)); if (plug === "전원 잭" || plug === "전원 어댑터") return plug;
    return [...words].reverse().find((w) => /^[가-힣]+$/.test(w) && !NOT_A_KO_NAME.test(w)) ?? plug ?? words[0] ?? ref;
  };
  const counts = new Map<string, number>();
  for (const c of components) counts.set(shortOf(c.ref), (counts.get(shortOf(c.ref)) ?? 0) + 1);
  // 같은 이름이 둘이면 차례 번호를 붙인다. 부품 번호(U1·S2)는 사람에게 보이지 않는다
  const partName = (ref: string) => { const name = shortOf(ref); if ((counts.get(name) ?? 0) <= 1) return name; const same = components.filter((c) => shortOf(c.ref) === name); const own = same.map((c) => aliases?.get(c.ref)); if (own.every(Boolean) && new Set(own).size === own.length) return aliases!.get(ref)!; return `${name} ${same.findIndex((c) => c.ref === ref) + 1}`; };
  /** 보드에 인쇄된 이름. 번호가 있는 커넥터면 물리 핀 번호를 붙인다 */
  const pinOf = (end: string): GuidePin => {
    const [ref, ...rest] = end.split(".");
    const pin = rest.join(".");
    const cp = resolvePin(cardOf(ref), pin);
    // 사람이 부른 글자가 먼저다: "D16"이라고 적혔으면 카드의 다른 이름(RX2)으로 바꿔 부르지 않는다. 숫자만 적힌 것(32)은 카드의 인쇄 이름(D32)을 쓴다
    const own = !!cp && /^(D|G|GPIO|IO|A)\d+$/i.test(pin) && cp.name.toUpperCase() !== pin.toUpperCase();
    // 4핀 화면에는 카드의 DATA·CLK·VIN이 아니라 SDA·SCL·VCC라고 적혀 있다
    const screen = /oled|ssd1306|sh1106|화면|lcd/i.test(byRef.get(ref)?.valueOrModel ?? "") && /4 ?핀|4-?pin|i2c/i.test(byRef.get(ref)?.valueOrModel ?? "") ? ({ DATA: "SDA", CLK: "SCL", VIN: "VCC" } as Record<string, string>)[pin.toUpperCase()] : undefined;
    const printed = screen ?? (own ? pin : cp?.name ?? pin);
    // 같은 이름이 여럿인 핀의 구분 번호(GND.1, GND.2)는 보드에 적힌 글자가 아니다
    const marking = printed.replace(/^(GND|VCC|VIN|3V3|5V)\.\d+$/i, "$1").replace(/^(\d)\.[lr]$/i, "$1번 다리");
    const label = printed === "+" || printed === "-" ? `${printed}극` : cp?.physical?.length ? `${marking}(${cp.physical[0]}번)` : marking;
    const plain = plainPartName(byRef.get(ref), cardOf(ref));
    return { ref, pin, label, partName: partName(ref), ...(leadColor(printed) ? { lead: true } : {}), ...(plain ? { plain } : {}), ...(isPad(cardOf(ref), pin) ? { pad: true } : {}) };
  };
  return { byRef, cardOf, isBoard, partName, pinOf };
}

// 보드의 글자는 사람이 실물과 맞춰 볼 때만 필요하다: "HX711의 'E+' 자리"처럼 인쇄된 글자임을 밝혀 쓴다
const pinText = (p: GuidePin) => (p.lead ? `${p.partName} ${colorName(leadColor(p.label)!)} 선` : /극$/.test(p.label) ? `${p.partName} ${p.label}` : `${p.partName}의 '${p.label}' 자리`);
const part = (ref: string, name: string) => ({ ref, name });

type Method = "solder" | "socket" | "cable" | "breadboard" | "jumper";
/** 28BYJ-48 모터의 선 다섯 가닥은 흰 플러그 하나로 묶여 있고, ULN2003 보드에 그 짝이 있다. 한 가닥씩 잇지 않는다 */
const stepperPlug = (a: CircuitComponent | undefined, b: CircuitComponent | undefined): boolean => [[a, b], [b, a]].some(([m, d]) => /28BYJ/i.test(m?.valueOrModel ?? "") && /ULN2003/i.test(d?.valueOrModel ?? ""));
function methodOf(a: CircuitComponent | undefined, b: CircuitComponent | undefined): Method {
  if (stepperPlug(a, b)) return "socket";
  if (a?.connection === "solder" || b?.connection === "solder") return "solder";
  // 보드는 소켓(헤더)이어도 상대가 브레드보드·점퍼면 상대 쪽 방식을 따른다
  const other = b?.connection ?? a?.connection;
  if (other === "socket") return "socket";
  if (other === "qwiic" || other === "grove") return "cable";
  if (other === "breadboard") return "breadboard";
  return "jumper";
}

type Link = { connection: GuideConnection; owner: string; hub: string; method: Method };

/** net마다 중심(보드 핀이 있으면 그 핀)에서 나머지로 가는 연결을 만든다. 회로 기록에 없는 연결은 생기지 않는다 */
function linksOf(components: CircuitComponent[], nets: CircuitNet[], aliases?: Map<string, string>): Link[] {
  const { byRef, isBoard, pinOf } = namer(components, aliases);
  let signalIndex = 0;
  const links: Link[] = [];
  for (const net of nets) {
    const members = net.members.filter((m) => byRef.has(m.split(".")[0]));
    if (members.length < 2) continue;
    const hub = members.find((m) => isBoard(m.split(".")[0])) ?? members[0];
    const base: WireColor = net.kind === "power" ? "red" : net.kind === "ground" ? "black" : SIGNAL_COLORS[signalIndex++ % SIGNAL_COLORS.length];
    for (const member of members) {
      if (member === hub) continue;
      // 전지는 보드의 전지 자리(패드)가 같은 갈래에 있으면 거기에 잇는다(GND 헤더 핀이 아니라 BAT-)
      const padEnd = isBattery(byRef.get(member.split(".")[0])!) ? members.find((m) => m !== hub && m.split(".")[0] === hub.split(".")[0] && pinOf(m).pad) : undefined;
      const from = pinOf(padEnd ?? hub), to = pinOf(member);
      if (byRef.get(from.ref)?.connection === "builtin" && byRef.get(to.ref)?.connection === "builtin") continue;
      const color = leadColor(to.label) ?? leadColor(from.label) ?? base;
      const link = reachable({ connection: { from, to, net: net.name, netKind: net.kind, color }, owner: to.ref, hub: from.ref, method: methodOf(byRef.get(from.ref), byRef.get(to.ref)) });
      if (link) links.push(link);
    }
  }
  return links;
}

/**
 * 사람이 실제로 할 수 있는 연결만 남긴다.
 * - 같은 부품의 두 핀을 잇는 연결은 뺀다: 한 부품 안에서 이미 이어져 있다(보드의 BAT-와 GND처럼). 선으로 이을 일이 아니다.
 * - 납땜 자리(패드)가 낀 연결은 꽂거나 점퍼선으로는 닿지 않으므로 납땜 단계로 바꾼다.
 */
export function reachable(link: Link): Link | null {
  const { from, to } = link.connection;
  if (from.ref === to.ref) return null;
  if ((from.pad || to.pad) && link.method !== "solder") return { ...link, method: "solder" };
  return link;
}

/** 단계 제목: 핀 이름이 아니라 "무엇을(어느 선을) 어떻게"로 쓴다. 예: 진동 드라이버 빨간선 잇기, 전지 빨간선 납땜 */
function wireTitle(c: GuideConnection, verb: "잇기" | "납땜", plainWire = false): string {
  const lead = c.to.lead ? c.to : c.from.lead ? c.from : null;
  const who = lead ?? (c.to.plain === "보드" && c.from.plain !== "보드" ? c.from : c.to);
  const name = who.plain ?? who.partName.split(" ")[0].slice(0, 8);
  // 고치는 중이고 부품에서 나온 선이 아니면 색을 모른다: 어느 자리의 선인지로 부른다
  if (!lead && plainWire) return `${name} ${who.label} 선 ${verb}`;
  return `${name} ${colorName(lead ? leadColor(lead.label)! : c.color)}선 ${verb}`;
}

/** 제목이 핀·갈래 이름 그대로인가(BAT- 잇기, 2 잇기, A 납땜, VDD 연결). 사람이 읽는 제목이 아니다 */
export const rawPinTitle = (title: string) => /^[A-Za-z0-9+\-_.#/()]{1,12}(극)?(\s*(↔|-|→)\s*[A-Za-z0-9+\-_.#/()]{1,12})?\s*(잇기|납땜|꽂기|연결|연결하기|배선)?$/.test(title.trim());

/** 만든 단계에 남아 있으면 안 되는 것. 가이드를 내기 전에 서버가 한 번 더 본다(tests/build-guide-plain.test.ts) */
export function stepProblems(steps: GuideStep[]): Array<{ id: string; problem: "same_part" | "pad_unreachable" | "raw_title" }> {
  const out: Array<{ id: string; problem: "same_part" | "pad_unreachable" | "raw_title" }> = [];
  for (const s of steps) {
    const wiring = s.kind === "wire" || s.kind === "solder" || (s.kind === "place" && s.connections.length > 0);
    if (wiring && s.connections.some((c) => c.from.ref === c.to.ref)) out.push({ id: s.id, problem: "same_part" });
    if (s.kind !== "solder" && s.kind !== "check" && s.connections.some((c) => c.from.pad || c.to.pad)) out.push({ id: s.id, problem: "pad_unreachable" });
    if (wiring && rawPinTitle(s.title)) out.push({ id: s.id, problem: "raw_title" });
  }
  return out;
}

const step = (s: Partial<GuideStep> & Pick<GuideStep, "id" | "kind" | "title" | "action" | "doneLook" | "mistake" | "minutes" | "origin">): GuideStep => ({ track: "hands", parts: [], connections: [], tools: [], safety: [], where: "any", joints: 0, ...s });

const partOfOwn = (project: P) => namer(project.build?.blueprint.components ?? [], aliasesOf(project));
/** 달그락이 쓴 단계(OwnStep)를 화면의 단계로. 회로에 없는 부품·핀도 적은 그대로 보인다(찾은 것은 own-steps.ts가 알린다) */
export function ownStep(project: P, id: string, o: OwnStep): GuideStep {
  const wires = ownWires(project, o.wires ?? []), refs = [...new Set([...(o.parts ?? []), ...(o.wires ?? []).flatMap((w) => [w.from.split(".")[0], w.to.split(".")[0]])])], kind = o.kind ?? (wires.length ? "wire" : "place"), text = [o.title, o.action, ...(o.lines ?? [])].join(" ");
  return step({
    id, kind, origin: "assembly", keep: true, title: o.title, action: o.action, ...(o.lines?.length ? { lines: o.lines } : {}), doneLook: o.doneLook ?? "", mistake: o.mistake ?? "",
    parts: ownParts(project, refs), connections: wires, tools: o.tools ?? [], minutes: o.minutes ?? Math.max(3, (o.lines?.length ?? 1) * 2), joints: kind === "solder" ? wires.length : 0,
    ...(o.waitMinutes != null ? { waitMinutes: o.waitMinutes } : {}), ...(o.where ? { where: o.where } : {}), ...(o.phase ? { phase: o.phase } : {}), ...(o.needsCode ? { needsCode: true } : {}), safety: ownSafety(project, refs, kind, text)
  });
}
export const ownParts = (project: P, refs: string[]): GuideStep["parts"] => { const n = partOfOwn(project); return refs.map((r) => part(r, n.byRef.has(r) ? n.partName(r) : project.assembly?.parts.find((p) => p.ref === r)?.label ?? r)); };
export function ownWires(project: P, wires: Array<{ from: string; to: string }>): GuideConnection[] {
  const n = partOfOwn(project), nets = project.build?.blueprint.nets ?? []; let i = 0;
  return wires.map((w) => {
    const from = n.pinOf(w.from), to = n.pinOf(w.to), net = nets.find((x) => x.members.includes(w.from) && x.members.includes(w.to)), kind = net?.kind ?? "signal";
    return { from, to, net: net?.name ?? "", netKind: kind, color: leadColor(to.label) ?? leadColor(from.label) ?? (kind === "power" ? "red" : kind === "ground" ? "black" : SIGNAL_COLORS[i++ % SIGNAL_COLORS.length]) };
  });
}
/** 달그락이 쓴 단계에도 안전 한 줄은 서버가 붙인다: 인두를 쓰면 뜨거움, 전지를 다루면 합선 */
export const ownSafety = (project: P, refs: string[], kind: string, text: string): GuideStep["safety"] => {
  const cells = (project.build?.blueprint.components ?? []).filter((c) => refs.includes(c.ref) && isBattery(c));
  return [...(kind === "solder" || /인두|납땜/.test(text) ? [{ domain: "heat" as const, line: SAFETY_LINE.solder }] : []), ...(cells.length ? [{ domain: "lithium" as const, line: SAFETY_LINE.lithiumWire }] : [])];
};

function connectionStep(link: Link, ctx: StepContext): GuideStep {
  const { from, to, color, netKind } = link.connection;
  const solder = link.method === "solder";
  const id = `${solder ? "solder" : "wire"}:${slug(from.ref)}.${slug(from.pin)}-${slug(to.ref)}.${slug(to.pin)}`;
  const parts = [part(from.ref, from.partName), part(to.ref, to.partName)];
  const lead = to.lead ? to : from.lead ? from : null;
  const other = lead === to ? from : to;
  const wire = ctx.updating ? "선 하나로" : `${colorName(color)} 선으로`;
  if (solder) {
    const joints = lead ? 1 : 2;
    return step({
      id, kind: "solder", origin: "circuit", title: wireTitle(link.connection, "납땜", ctx.updating),
      action: lead ? `${josa(pinText(lead), "을를")} ${pinText(other)}에 납땜해요.` : `${wire} ${josa(pinText(to), "과와")} ${josa(pinText(from), "을를")} 납땜해요.`,
      parts, connections: [link.connection], tools: ["인두", "실납"], joints, minutes: joints * ctx.perJoint + 1,
      where: ctx.hasIron ? "any" : "makerspace",
      doneLook: "납이 반짝이고, 당겨도 안 빠져요.",
      mistake: netKind === "signal" ? "옆 핀과 납이 붙기 쉬워요." : `${[...new Set([from.label, to.label])].join(", ")} 글자를 한 번 더 읽어요.`,
      safety: [{ domain: "heat", line: SAFETY_LINE.solder }]
    });
  }
  return step({
    id, kind: "wire", origin: "circuit", title: wireTitle(link.connection, "잇기", ctx.updating),
    action: lead ? `${josa(pinText(lead), "을를")} ${pinText(other)}에 꽂아요.` : `${wire} ${josa(pinText(to), "과와")} ${josa(pinText(from), "을를")} 이어요.`,
    parts, connections: [link.connection], tools: link.method === "breadboard" ? ["브레드보드", "점퍼선"] : ["점퍼선"], minutes: 2,
    doneLook: "끝까지 들어가고, 흔들어도 안 빠져요.",
    mistake: "옆 칸에 꽂기 쉬워요."
  });
}

const wireId = ({ from, to }: GuideConnection) => `solder:${slug(from.ref)}.${slug(from.pin)}-${slug(to.ref)}.${slug(to.pin)}`;
/** 선 하나에 한 단계씩이던 납땜을 '전선 준비 → 기판 한쪽씩'으로 묶은 단계들 (solder-plan.ts) */
function gatheredSteps(plan: SolderPlan, ctx: StepContext): GuideStep[] {
  const heat = [{ domain: "heat" as const, line: SAFETY_LINE.solder }], where = ctx.hasIron ? "any" as const : "makerspace" as const, cut = plan.prep.holes.filter((h) => h.wires.some((w) => !w.lead)).length;
  const base = { origin: "circuit" as const, kind: "solder" as const, where, safety: heat }, partsOf = (list: GuideConnection[]) => [...new Map(list.flatMap((c) => [c.from, c.to]).map((p) => [p.ref, part(p.ref, p.partName)])).values()];
  const all = plan.wires.map((w) => w.c);
  return [step({
    ...base, id: "solder:wires", title: "전선 준비", action: `${cut ? "선을 모두 자르고, 양 끝을 벗겨" : "부품에 달린 선 끝에"} 납을 얇게 묻혀요.`,
    parts: partsOf(all), connections: all, join: plan.prep, was: plan.wires.map((w) => w.id), tools: ["인두", "실납", "와이어 스트리퍼"], optionalTools: ["와이어 스트리퍼"], minutes: Math.max(4, Math.round(plan.prep.holes.length * 1.5)),
    doneLook: "벗긴 끝이 납으로 얇게 덮여 은색이에요.", mistake: plan.prep.ties ? "꼬지 않고 하나씩 넣으면 구멍이 막혀 둘째 선이 안 들어가요." : "너무 길게 벗기면 옆 구멍에 닿아요."
  }), ...plan.sides.map((side) => {
    // 이 기판의 구멍만 짚는다. 표의 차례가 connections의 차례다
    const wires = side.wires, at = new Map(wires.map((w, i) => [plan.wires.indexOf(w), i])), list = wires.map((w) => w.c), pin = side.holes.map((h) => list[at.get(h.wires[0].c!)!]).map((c) => (side.refs.includes(c.from.ref) ? c.from : c.to));
    const names = [...new Set(pin.map((p) => (p.plain && p.plain !== "보드" ? p.plain : p.partName)))], name = names.length > 2 ? `${names[0]} 등 작은 부품` : names.join("·"), n = side.holes.length;
    return step({
      ...base, id: `solder:side:${slug(side.refs[0])}${side.refs.length > 1 ? `+${side.refs.length - 1}` : ""}${side.row ? (side.row === "왼쪽 줄" ? ":l" : ":r") : ""}`, title: `${name}${side.row ? ` ${side.row}` : ""} 납땜`,
      action: `${name}${side.row ? `의 ${side.row}` : ""} 구멍 ${n}곳을 표의 차례대로 납땜해요.`,
      parts: partsOf(list), connections: list, join: { stage: "side", holes: side.holes.map((h) => ({ ...h, wires: h.wires.map((w) => (w.c == null ? w : { ...w, c: at.get(w.c)! })) })) }, was: wires.map((w) => w.id),
      tools: ["인두", "실납"], joints: n, minutes: n * ctx.perJoint + 1, doneLook: "납이 반짝이고, 당겨도 안 빠져요.", mistake: "옆 핀과 납이 붙기 쉬워요."
    });
  })];
}

function plugStep(owner: string, hub: string, links: Link[], method: "socket" | "cable", stepper = false): GuideStep {
  const a = links[0].connection.to, b = links[0].connection.from;
  if (stepper) return step({
    id: `plug:${slug(owner)}-${slug(hub)}`, kind: "place", origin: "circuit", title: "모터 플러그 꽂기", action: "모터 선 끝의 흰 플러그를 드라이버 보드의 흰 소켓에 꽂아요. 선 다섯 가닥이 한 번에 이어져요.",
    parts: [part(b.ref, b.partName), part(a.ref, a.partName)], connections: links.map((l) => l.connection), minutes: 2, doneLook: "플러그가 소켓 끝까지 들어가요.", mistake: "홈이 맞는 쪽으로만 들어가요. 안 들어가면 돌려 꽂아요."
  });
  // 선 색은 우리말로, 보드 글자는 따옴표로: "빨간 선을 'E+' 자리"
  const side = (p: GuidePin) => (leadColor(p.label) ? `${colorName(leadColor(p.label)!)} 선` : `'${p.label}'`);
  const first = leadColor(a.label) || leadColor(b.label) ? `${josa(side(leadColor(a.label) ? a : b), "을를")} ${side(leadColor(a.label) ? b : a)} 자리` : `${a.label}↔${b.label}`;
  return step({
    id: `plug:${slug(owner)}-${slug(hub)}`, kind: "place", origin: "circuit", title: method === "cable" ? `${a.plain ?? a.partName} 케이블 잇기` : `${a.plain ?? a.partName} 꽂기`,
    action: method === "cable" ? `${josa(a.partName, "과와")} ${josa(b.partName, "을를")} 연결 케이블로 이어요. 두 쪽 모두 구멍이 네 칸인 네모난 단자에 꽂아요.` : `${josa(a.partName, "을를")} ${b.partName}에 꽂아요.`,
    parts: [part(b.ref, b.partName), part(a.ref, a.partName)], connections: links.map((l) => l.connection), minutes: 2,
    doneLook: method === "cable" ? "딸깍 하고 끝까지 들어가요." : "핀이 다 들어가고, 두 부품이 나란해요.",
    mistake: method === "cable" ? "안 들어가면 뒤집어 꽂아요." : `한 칸 밀리기 쉬워요. ${first}부터 맞춰요.`
  });
}

const idsOf = (steps: GuideStep[]) => steps.map((s) => s.id);
const uniqueParts = (steps: GuideStep[]) => [...new Map(steps.flatMap((s) => s.parts).map((p) => [p.ref, p])).values()];

/** 전원선·접지선을 납땜한 바로 뒤: 방금 한 자리가 이어졌는지 통전으로 본다 */
function jointCheck(owner: string, risky: GuideStep[], ctx: StepContext): GuideStep {
  const probes = risky.flatMap((s) => s.connections.map((c) => ({ a: c.from, b: c.to })));
  const check: StepCheck = ctx.hasMeter
    ? { how: "continuity", meter: "통전(삐 소리)", probes, expect: probes.length > 1 ? `${probes.length}곳 모두 삐 소리가 나요.` : "삐 소리가 나요.", ifNot: "소리가 없는 자리를 다시 녹여 붙여요.", guards: idsOf(risky) }
    : { how: "look", meter: null, probes, expect: "납이 핀과 선을 함께 감싸요.", ifNot: "뭉쳐 있거나 흔들리면 다시 녹여 붙여요.", guards: idsOf(risky) };
  return step({
    id: `check:joint:${slug(owner)}`, kind: "check", origin: "tests", title: "전원선 확인",
    action: ctx.hasMeter ? "멀티미터 삐 소리 모드로, 방금 납땜한 전원선 양 끝을 짚어요." : "방금 납땜한 전원선 자리를 가까이 봐요.",
    parts: uniqueParts(risky), connections: risky.flatMap((s) => s.connections),
    tools: ctx.hasMeter ? ["멀티미터"] : [], minutes: 2, check, doneLook: check.expect,
    mistake: ctx.hasMeter ? "납 위 말고 핀의 쇠에 대요." : "뿌옇고 거칠면 덜 붙은 거예요."
  });
}

/** 전원을 처음 넣기 전: 전원과 GND가 붙지 않았는지 */
function shortCheck(nets: CircuitNet[], components: CircuitComponent[], guards: string[], ctx: StepContext, soldered = true): GuideStep | null {
  const { pinOf, isBoard } = namer(components);
  const pick = (kind: "power" | "ground") => nets.filter((n) => n.kind === kind).map((n) => n.members.find((m) => isBoard(m.split(".")[0])) ?? n.members[0]).filter(Boolean);
  const powers = pick("power"), grounds = pick("ground");
  if (!powers.length || !grounds.length) return null;
  const probes = powers.map((p) => ({ a: pinOf(p), b: pinOf(grounds[0]) }));
  const check: StepCheck = ctx.hasMeter
    ? { how: "continuity", meter: "통전(삐 소리)", probes, expect: "삐 소리가 안 나요.", ifNot: soldered ? "소리가 나면 전원을 넣지 말고, 납이 번진 곳을 떼요." : "소리가 나면 전원을 넣지 말고, 선이 옆 칸에 꽂혔는지 봐요.", guards }
    // 납땜이 없는 설계에는 납 이야기를 하지 않는다: 선이 옆 자리에 꽂혔는지를 본다
    : soldered ? { how: "look", meter: null, probes, expect: "두 핀 사이에 걸친 납이 없어요.", ifNot: "걸친 것이 보이면 먼저 떼요.", guards }
      : { how: "look", meter: null, probes, expect: "빨간 선과 검은 선이 서로 다른 자리에 꽂혀 있어요.", ifNot: "같은 자리에 닿아 있으면 먼저 빼요.", guards };
  return step({
    id: "check:short", kind: "check", origin: "tests", title: "합선 확인",
    action: ctx.hasMeter ? `전원을 다 빼고, 삐 소리 모드로 ${josa(probes[0].a.label, "과와")} ${josa(probes[0].b.label, "을를")} 짚어요.` : "전원을 다 빼고, 전원 핀과 GND 핀 둘레를 가까이 봐요.",
    // 전원 줄이 여럿이면 한 줄에 한 쌍씩 짚는다
    ...(ctx.hasMeter && probes.length > 1 ? { lines: probes.map((x, i) => (i === 0 ? `전원을 다 빼고, 삐 소리 모드로 ${josa(x.a.label, "과와")} ${josa(x.b.label, "을를")} 짚어요.` : `${josa(x.a.label, "과와")} ${x.b.label}도 짚어요.`)) } : {}),
    parts: [part(probes[0].a.ref, probes[0].a.partName)], tools: ctx.hasMeter ? ["멀티미터"] : [], minutes: 3, check, doneLook: check.expect,
    mistake: "전원을 꽂은 채로 재면 안 돼요."
  });
}

function powerOnCheck(project: P, components: CircuitComponent[], guards: string[], ctx: StepContext): GuideStep {
  const { partName, isBoard } = namer(components);
  const board = components.find((c) => isBoard(c.ref));
  const jack = components.find((c) => plainPartName(c, null) === "전원 잭");
  const source = project.power?.source.kind === "battery" ? "전지" : project.power?.source.kind === "adapter" ? "어댑터" : project.power && project.power.source.kind !== "usb" ? "전원" : "USB";
  // 화면이 든 보드는 켜져도 따로 켜지는 불이 없고, 코드를 넣기 전의 화면은 받은 그대로라 무엇이 보일지 모른다
  const screened = !!board && /m5stick|m5stack core/i.test(board.valueOrModel);
  const expect = screened ? "뜨거운 부품이 없어요. 코드를 넣기 전이라 화면에 무엇이 떠도, 아무것도 안 떠도 괜찮아요." : "보드 불이 켜지고, 뜨거운 부품이 없어요.";
  return step({
    id: "check:power-on", kind: "check", origin: "tests", title: "전원 넣기",
    action: jack && source !== "전지" ? "어댑터를 DC 전원 잭에 꽂고 5초 지켜봐요." : source === "USB" && board ? `${partName(board.ref)}의 ${usbPort(project)?.startsWith("USB-C") ? "USB-C" : "USB"} 단자를 USB 충전기에 케이블로 잇고 5초 지켜봐요.` : `${josa(source, "을를")} 꽂고 5초 지켜봐요.`,
    parts: board ? [part(board.ref, partName(board.ref))] : [], tools: source === "USB" ? ["USB 충전기", DATA_CABLE] : [], minutes: 2,
    check: { how: "power_on", meter: null, probes: [], expect, ifNot: screened ? "뜨겁거나 냄새가 나면 바로 뽑아요." : "안 켜지거나 뜨거우면 바로 뽑아요.", guards },
    doneLook: expect, mistake: "뜨겁거나 냄새가 나면 먼저 뽑아요.",
    safety: ctx.domains.has("mains") ? [{ domain: "mains", line: SAFETY_LINE.mains }] : []
  });
}

/** 전지를 잇기 전: 선의 +와 -가 맞는지 전압으로 본다 */
function polarityCheck(battery: CircuitComponent, components: CircuitComponent[], ctx: StepContext): GuideStep {
  const { partName, cardOf } = namer(components);
  const card = cardOf(battery.ref);
  const range = card && card.voltageMin != null && card.voltageMax != null ? `${card.voltageMin}~${card.voltageMax}V` : "양수(+)";
  const expect = ctx.hasMeter ? `${range}로 나와요.` : "빨간 선이 + 쪽이에요.";
  return step({
    id: `check:polarity:${slug(battery.ref)}`, kind: "check", origin: "tests", title: "극성 확인",
    action: ctx.hasMeter ? "DC 전압 모드로, 빨간 리드는 전지 빨간 선에, 검은 리드는 검은 선에 대요." : "전지 빨간 선이 + 표시로 가는지 봐요.",
    parts: [part(battery.ref, partName(battery.ref))], tools: ctx.hasMeter ? ["멀티미터"] : [], minutes: 2,
    check: { how: ctx.hasMeter ? "voltage" : "look", meter: ctx.hasMeter ? "DC 전압" : null, probes: [], expect, ifNot: "음수(-)면 선이 거꾸로예요. 꽂지 마요.", guards: [] },
    doneLook: expect, mistake: "커넥터가 같아도 +와 -가 반대일 수 있어요.",
    safety: [{ domain: "lithium", line: SAFETY_LINE.lithiumWire }]
  });
}

function electronicsFromCircuit(project: P, ctx: StepContext): GuideStep[] {
  const { components, nets } = project.build!.blueprint;
  // 설계도가 "브레드보드로 먼저"라고 정했으면 납땜으로 적힌 연결도 꽂아서 잇는다. 납땜 자리(패드)와 부품에서 나온 선은 납땜 그대로다.
  const breadboardFirst = project.buildPlan?.connection.method === "breadboard", direct = solderDirect(project);
  // 바로 납땜: 꽂아서 잇는다고 적힌 선도 납땜한다. 플러그와 전용 케이블은 그대로 꽂는다
  const links = linksOf(components, nets, aliasesOf(project)).map((l) => direct && (l.method === "breadboard" || l.method === "jumper") ? { ...l, method: "solder" as const } : breadboardFirst && l.method === "solder" && !l.connection.from.pad && !l.connection.to.pad && !l.connection.from.lead && !l.connection.to.lead ? { ...l, method: "breadboard" as const } : l);
  const out: GuideStep[] = [];
  const order = [...components.filter((c) => !isBattery(c)), ...components.filter(isBattery)];
  const beforePower: string[] = [];
  let shortDone = false;
  const closeElectronics = () => {
    // 한 방향으로만 들어가는 케이블만 꽂았으면 합선이 날 일이 없다
    if (shortDone || !out.some((s) => s.connections.length) || !(out.some(looseWork) || links.some((l) => l.method === "socket"))) return;
    shortDone = true;
    // 전원선이 모두 이어졌는지, 전원을 넣기 전에 한 번에 짚는다
    const power = plan ? out.filter((s) => s.join?.stage === "side") : [], live = plan ? plan.wires.map((w) => w.c).filter((c) => c.netKind !== "signal") : [];
    if (power.length && live.length) out.push({ ...jointCheck("all", [{ ...power[0], connections: live, parts: uniqueParts(power) }], ctx), was: [...new Set(gathered)].filter((l) => l.connection.netKind !== "signal").map((l) => `check:joint:${slug(l.owner)}`).filter((x, i, a) => a.indexOf(x) === i) });
    const joined = out.at(-1); if (joined?.id === "check:joint:all") joined.check!.guards = idsOf(power);
    const check = shortCheck(nets, components, [...beforePower], ctx, out.some((s) => s.kind === "solder"));
    if (check) out.push(check);
  };
  let batteryWired = false, poweredFirst = false;
  // 납땜할 선이 셋 이상이면 몰아서 한다. 전지는 따로, 마지막이다. 이미 만든 것을 고칠 때는 바뀐 선만, 설계도(buildPlan)를 쓰기 전의 옛 기록은 예전처럼 하나씩 한다
  const { cardOf, pinOf, isBoard, byRef } = namer(components, aliasesOf(project)), cellOf = (r: string) => { const c = byRef.get(r); return !!c && isBattery(c); }, touchesCell = (l: Link) => cellOf(l.connection.from.ref) || cellOf(l.connection.to.ref);
  const pool = ctx.updating || !project.buildPlan ? [] : links.filter((l) => l.method === "solder" && !touchesCell(l));
  const plan = pool.length < 3 ? null : planSolder(pool.map((l) => ({ id: wireId(l.connection), c: l.connection })), { cardOf, pinOf, isBoard, taken: nets.flatMap((n) => n.members).filter((m) => byRef.has(m.split(".")[0])), later: links.filter((l) => l.method === "solder" && touchesCell(l)).map((l) => (cellOf(l.connection.from.ref) ? l.connection.to : l.connection.from)), awg: gaugeIn([...(project.buildPlan?.modules ?? []).map((m) => m.part), ...components.map((c) => c.valueOrModel)].join(" ")) });
  const gathered = new Set(plan ? pool : []);
  if (plan) { const made = gatheredSteps(plan, ctx); out.push(...made); beforePower.push(...idsOf(made)); }
  for (const component of order) {
    const mine = links.filter((l) => l.owner === component.ref && !gathered.has(l));
    if (!mine.length) continue;
    const battery = isBattery(component);
    if (battery) {
      closeElectronics();
      // 바로 납땜: 전지를 잇기 전에 USB로 먼저 켜 본다. 전지는 마지막이다
      if ((direct || plan) && !batteryWired && out.length) { out.push(powerOnCheck({ ...project, power: undefined }, components, idsOf(out.filter((s) => s.kind !== "check")), ctx)); poweredFirst = true; }
      const polarity = polarityCheck(component, components, ctx);
      if (poweredFirst && !batteryWired) { polarity.lines = ["먼저 USB를 뽑아요.", ...(polarity.lines ?? [polarity.action])]; polarity.action = polarity.lines[0]; }
      out.push(polarity); batteryWired = true;
    }
    const made: GuideStep[] = [];
    // 소켓·전용 케이블은 상대마다 한 번에 꽂는다
    for (const hub of [...new Set(mine.map((l) => l.hub))]) {
      const group = mine.filter((l) => l.hub === hub);
      const plug = group.filter((l) => l.method === "socket" || l.method === "cable");
      if (plug.length) made.push(plugStep(component.ref, hub, plug, plug[0].method as "socket" | "cable", stepperPlug(component, components.find((c) => c.ref === hub))));
      // 전원·접지를 먼저 해서 확인을 일찍 한다
      const rest = group.filter((l) => l.method !== "socket" && l.method !== "cable").sort((a, b) => Number(a.connection.netKind === "signal") - Number(b.connection.netKind === "signal"));
      for (const link of rest) made.push(connectionStep(link, ctx));
    }
    // 이미 납땜한 구멍으로 돌아가지 않는다: 미리 달아 둔 짧은 선에 잇는다
    if (battery && plan) for (const s of made) { const c = s.connections[0], hub = c && (c.from.ref === component.ref ? c.to : c.from), cell = c && (hub === c.to ? c.from : c.to); if (s.kind === "solder" && hub && hasTail(plan, hub, cardOf)) { s.action = `${cell.lead ? josa(pinText(cell), "을를") : `전지의 ${colorName(c.color)} 선을`} ${pinText(hub)}에 미리 달아 둔 짧은 선과 꼬아 납땜하고, 수축 튜브나 테이프로 감싸요.`; s.mistake = "달아 둔 짧은 선이 없으면 구멍 말고, 이미 붙인 선의 벗긴 자리에 이어요."; } }
    if (battery) for (const s of made) s.safety.push({ domain: "lithium", line: SAFETY_LINE.lithiumWire });
    out.push(...made);
    beforePower.push(...idsOf(made));
    const risky = made.filter((s) => s.kind === "solder" && s.connections.some((c) => c.netKind !== "signal"));
    if (risky.length && !battery) out.push(jointCheck(component.ref, risky, ctx));
  }
  closeElectronics();
  if (out.length && !poweredFirst) out.push(powerOnCheck(project, components, idsOf(out.filter((s) => s.kind !== "check")), ctx));
  if (batteryWired) out.push(step({
    id: "wait:charge", kind: "wait", track: "machine", origin: "tests", title: "전지 충전",
    action: "충전기에 꽂아 둬요.", minutes: 2, waitMinutes: null,
    doneLook: "충전 불의 색이 바뀌어요.", mistake: "자리를 비우면 안 돼요.",
    safety: [{ domain: "lithium", line: SAFETY_LINE.lithiumCharge }]
  }));
  return out;
}

const clean = (s: string) => fixTypos(s).replace(/\*\*/g, "").trim();
const sentences = (s: string) => clean(s).split(/(?<=[.!?])\s+(?=\S)/).map((x) => x.trim()).filter(Boolean);
/** 달그락이 쓴 제목은 그대로 두되, 길면 낱말 경계에서 자른다(다듬기는 refine_build_step) */
const short = (s: string, max = 14) => {
  const text = clean(s).replace(/^\d+\s*(단계\s*[.:)]?|[.:)])\s*/, "");
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1).replace(/\s+\S*$/, "");
  return `${cut || text.slice(0, max)}…`;
};
/** 몸체를 다루는 말: 선을 잇는 단계가 아닐 때만 본다 */
const BODY_WORDS = /갓|몸체|몸통|케이스|하우징|덮개|뚜껑|후드|전개도|도안|시트|씌우|덮어|접어|접는|오려|자르|잘라|창에|창문|벽에|밴드에|스트랩|끈으로|조립해 넣|상자에 넣|안에 넣어/;
const TRYING = /코드를 올리|해 봐요|시험|차례로|반응|단추/;
const POWERING = /(USB|전원|전지|배터리|어댑터)[^.]{0,12}(꽂|넣|켜|연결|잇)/;

/** 달그락이 쓴 조립 가이드가 있으면 그 순서를 따르되, 선은 한 가닥씩으로 나누고 서버의 중간 테스트를 끼운다 */
/** 합선이 날 수 있는 일을 했는가: 낱선을 꽂았거나 납땜했다. 한 방향으로만 들어가는 케이블·소켓만 꽂았다면 합선 확인을 하지 않는다 */
const looseWork = (s: GuideStep) => s.kind === "solder" || s.kind === "wire";

function electronicsFromAssembly(project: P, ctx: StepContext): GuideStep[] {
  const guide = project.assembly!;
  const components = project.build?.blueprint.components ?? [];
  const nets = project.build?.blueprint.nets ?? [];
  const { pinOf, byRef, partName } = namer(components.length ? components : guide.parts.map((p) => ({ ref: p.ref, type: "part", valueOrModel: p.label, reason: "", catalogId: p.catalogId })), aliasesOf(project));
  const netOf = (a: string, b: string) => nets.find((n) => n.members.includes(a) && n.members.includes(b));
  const out: GuideStep[] = [];
  const beforePower: string[] = [];
  let signalIndex = 0;
  let powered = false;
  const regions = project.housing?.regions ?? [];
  const regionIds = new Set(regions.map((r) => r.id));
  // 빵판에 꽂아 보는 가이드에서는 납땜이라고 적지 않은 선을 꽂아서 잇는다(납땜은 되는 것을 본 뒤에 따로 한다)
  const onBread = !!ctx.practice;
  const joinOf = (a: string, b: string): Method => { const m = methodOf(byRef.get(a), byRef.get(b)); return onBread && m === "solder" ? "breadboard" : m; };
  /** 몸체를 다루는 단계인가: 대 보기·자르기·고정·덮기 동작이 있거나, 선 없이 하우징 부위를 다룬다 */
  const isBody = (s: (typeof guide.steps)[number]) => {
    if (s.wires.some((w) => w.from.split(".")[0] !== w.to.split(".")[0])) return false;
    const acts = s.actions ?? [];
    if (acts.some((a) => a.kind === "wire" || a.kind === "solder" || a.kind === "flash" || a.kind === "measure")) return false;
    if (acts.some((a) => a.kind === "dry_fit" || a.kind === "cut" || a.kind === "join" || a.kind === "close" || regionIds.has(a.target) || (a.onto != null && (regionIds.has(a.onto) || (a.onto === "base" && guide.base.kind !== "breadboard" && guide.base.kind !== "desk"))))) return true;
    const text = `${s.title} ${s.action} ${(s.easy ?? []).join(" ")}`;
    // 놓는 것도 잇는 것도 없이 코드를 올리고 시켜 보는 단계는 몸체 조립이 아니다("모두 함께 반응: 머리를 쓰다듬고 …"에 부위 이름이 나와도)
    if (!s.place.length && !acts.length && TRYING.test(text) && !BODY_WORDS.test(text.replace(/몸통|몸체/g, ""))) return false;
    return regions.some((r) => r.name.length >= 2 && text.includes(r.name)) || BODY_WORDS.test(text);
  };
  guide.steps.forEach((s, i) => {
    const n = i + 1;
    const body = !s.prepared && isBody(s);
    // 뒤에 이을 선이 남아 있는데 보드만 꽂고 코드를 올리라는 단계는 '전원 넣기'가 아니다: 꽂기만 하고, 코드는 다 이은 뒤 한 번 올린다
    const early = s.place.length > 0 && !CODE_TITLE.test(clean(s.title)) && /코드|펌웨어/.test(`${s.title} ${s.action}`) && guide.steps.slice(i + 1).some((x) => x.wires.length > 0);
    const powering = !body && !s.prepared && !early && (POWERING.test(`${s.title} ${s.action}`) || (s.ops ?? []).some((o) => o.op === "check" && o.how === "power_on"));
    // 처음 전원을 넣는 단계 바로 앞에 합선 확인을 끼운다
    if (powering && !powered) {
      powered = true;
      const check = components.length && out.some(looseWork) ? shortCheck(nets, components, [...beforePower], ctx, out.some((x) => x.kind === "solder")) : null;
      if (check) out.push(check);
    }
    const card = s.cards[0];
    // 카드가 말하는 증상이 켜서 써 봐야 아는 것("안 떨려요")이면, 코드를 올리기 전의 꽂는 단계에는 쓰지 않는다
    const wires = s.wires.some((w) => w.from.split(".")[0] !== w.to.split(".")[0]);
    const early0 = !!card && wires && WORKING_SYMPTOM.test(card.symptom);
    const mistake = early0 ? "" : card ? troubleLine(clean(card.symptom), sentences(card.check)[0] ?? "") : isBody(s) && !s.prepared ? bodyMistake(`${s.title} ${s.action} ${(s.easy ?? []).join(" ")}`) : "자리를 한 칸 틀리기 쉬워요.";
    const soldered = new Set([...(s.actions ?? []).filter((a) => a.kind === "solder").map((a) => a.target), ...(s.ops ?? []).flatMap((o) => (o.op === "solder" ? o.joints.map((j) => j.split(".")[0]) : []))]);
    // 같은 부품의 두 핀을 잇는 선은 뺀다(한 부품 안에서 이미 이어져 있다)
    const connections: GuideConnection[] = s.wires.filter((w) => w.from.split(".")[0] !== w.to.split(".")[0]).map((w) => {
      const net = netOf(w.from, w.to);
      const kind = net?.kind ?? "signal";
      const to = pinOf(w.to), from = pinOf(w.from);
      const color = leadColor(to.label) ?? leadColor(from.label) ?? (kind === "power" ? "red" : kind === "ground" ? "black" : SIGNAL_COLORS[signalIndex++ % SIGNAL_COLORS.length]);
      return { from, to, net: net?.name ?? w.label ?? "", netKind: kind, color };
    });
    const made: GuideStep[] = [];
    const base = { origin: "assembly" as const, ...(s.prepared ? { prepared: true } : {}), ...(s.keep ? { keep: true as const } : {}) };
    const placed = s.place.map((r) => part(r, partName(r)));
    if (early && !connections.length && !s.keep) { made.push(step({ ...base, id: `asm:${n}`, kind: "place", phase: "bench", title: `${placed.map((p) => p.name).slice(-1)[0]} 놓기`, action: `${josa(placed.map((p) => p.name).join(", "), "을를")} 책상 가운데에 놓아요. 코드는 다 이은 뒤에 올려요.`, parts: placed, minutes: 3, doneLook: "USB 단자가 바깥쪽을 봐요.", mistake: "아직 USB를 꽂지 않아요." })); beforePower.push(...idsOf(made)); out.push(...made); return; }
    const lines = s.easy?.length ? s.easy.map(clean) : sentences(s.action).length > 1 ? sentences(s.action) : undefined;
    const whole = () => step({
      ...base, id: `asm:${n}`, kind: body ? "housing" : powering ? "check" : connections.length ? (connections.some((c) => c.from.pad || c.to.pad) || (s.keep && soldered.size > 0) ? "solder" : "wire") : "place", title: s.keep ? clean(s.title) : rawPinTitle(clean(s.title)) && connections.length ? wireTitle(connections[0], connections.some((c) => c.from.pad || c.to.pad) ? "납땜" : "잇기") : short(s.title), action: sentences(s.action)[0] ?? clean(s.action), ...(lines ? { lines } : {}),
      parts: placed, connections, minutes: Math.max(3, (lines?.length ?? 1) * 2), doneLook: clean(s.check) || "기울지 않고 앉아 있어요.", mistake,
      ...(!powering && connections.some((c) => c.from.pad || c.to.pad) ? { tools: ["인두", "실납"], joints: connections.length, where: ctx.hasIron ? "any" as const : "makerspace" as const, safety: [{ domain: "heat" as const, line: SAFETY_LINE.solder }] } : {}),
      ...(s.keep ? { safety: ownSafety(project, [...s.place, ...connections.flatMap((c) => [c.from.ref, c.to.ref])], soldered.size ? "solder" : "", `${s.title} ${s.action} ${(s.easy ?? []).join(" ")}`) } : {}),
      ...(powering ? { check: { how: "power_on" as const, meter: null, probes: [], expect: clean(s.check), ifNot: card ? sentences(card.ifNot)[0] ?? "바로 뽑아요." : "바로 뽑아요.", guards: [...beforePower] } } : {})
    });
    // 쉬운 순서가 있거나 선이 없으면 달그락이 쓴 단계를 한 장으로 둔다. 선이 있으면 한 가닥씩 나눈다
    if (s.keep || s.easy?.length || !connections.length) made.push(whole());
    else {
      // 케이블 하나로 꽂는 모듈(그로브·Qwiic·소켓)은 '놓기' 단계가 없다: 놓을 자리가 따로 없고, 바로 케이블을 잇는다
      const plugOnly = (ref: string) => { const mine = connections.filter((c) => c.from.ref === ref || c.to.ref === ref); return mine.length > 0 && mine.every((c) => { const m = soldered.has(c.to.ref) || soldered.has(c.from.ref) || c.from.pad || c.to.pad ? "solder" : joinOf(c.from.ref, c.to.ref); return m === "cable" || m === "socket"; }); };
      placed.filter((p) => !plugOnly(p.ref)).forEach((p) => made.push(step({ ...base, id: `asm:${n}:place:${slug(p.ref)}`, kind: "place", title: `${p.name} 놓기`, action: `${josa(p.name, "을를")} 자리에 놓아요.`, parts: [p], minutes: 2, doneLook: "기울지 않고 앉아 있어요.", mistake: "방향을 거꾸로 놓기 쉬워요." })));
      // 케이블(그로브·Qwiic)이나 소켓으로 잇는 두 부품은 선을 한 가닥씩 나누지 않는다: 케이블 하나를 꽂는 단계 하나다(부품의 연결 방식에서 읽는다)
      const plugged = new Set<string>();
      connections.forEach((c) => {
        const method: Method = soldered.has(c.to.ref) || soldered.has(c.from.ref) || c.from.pad || c.to.pad ? "solder" : joinOf(c.from.ref, c.to.ref);
        if (method === "cable" || method === "socket") {
          const pair = [c.from.ref, c.to.ref].sort().join("|");
          if (plugged.has(pair)) return;
          plugged.add(pair);
          const same = connections.filter((x) => [x.from.ref, x.to.ref].sort().join("|") === pair);
          const plug = plugStep(c.to.ref, c.from.ref, same.map((x) => ({ connection: x, owner: c.to.ref, hub: c.from.ref, method })), method, stepperPlug(byRef.get(c.to.ref), byRef.get(c.from.ref)));
          made.push({ ...plug, ...base, id: `asm:${n}:${plug.id}` });
          return;
        }
        const made1 = connectionStep({ connection: c, owner: c.to.ref, hub: c.from.ref, method }, ctx);
        made.push({ ...made1, ...base, id: `asm:${n}:${made1.id}` });
      });
      if (clean(s.check)) made[made.length - 1].doneLook = clean(s.check);
      if (mistake) made[made.length - 1].mistake = mistake;
    }
    const tools = [...(s.actions ?? []).flatMap((a) => a.tools ?? [])].map((t) => clean(t)).filter(Boolean);
    if (tools.length && made.length) { const m = made[made.length - 1]; m.tools = [...new Set([...m.tools, ...tools])]; }
    for (const m of made) m.phase = body ? "body" : "bench";
    out.push(...made);
    if (!powered && !body) beforePower.push(...idsOf(made));
    const risky = made.filter((m) => m.kind === "solder" && m.connections.some((c) => c.netKind !== "signal"));
    if (risky.length && !s.prepared) out.push(jointCheck(`asm${n}`, risky, ctx));
  });
  if (components.length && !powered) {
    const check = shortCheck(nets, components, beforePower, ctx, out.some((x) => x.kind === "solder"));
    if (check && out.some(looseWork)) out.push(check);
    out.push(powerOnCheck(project, components, beforePower, ctx));
  }
  return out;
}

/** 코드 올리기와 함께 돌려 보기. 테스트 계획이 있으면 그 테스트를 한 단계씩 쓴다 */
/** 동작 설명에서 괄호 안의 핀·주소 메모를 뗀다 */
export const plainBehavior = (text: string) => text.replace(/\s*\([^()]*(?:GPIO|=|0x[0-9a-f]+|\b(?:DT|SCK|SDA|SCL|I2C|SPI|UART)\b)[^()]*\)/gi, "").replace(/\s{2,}/g, " ").trim();
/** 코드 올리기의 글: 화면에 있는 카드 이름으로 말한다. 이 화면에서 바로 올리지 못하는 보드면 그렇다고 적고 다른 길을 말한다 */
function flashText(project: P, board: string): Pick<GuideStep, "action" | "lines" | "doneLook"> {
  if (uploadsHere(project)) return { action: `${josa(board, "을를")} ${DATA_CABLE}로 컴퓨터에 잇고, 아래 카드에서 코드를 올려요.`, lines: ["아래 카드에서 '코드 만들기'를 눌러요.", `${josa(board, "을를")} ${DATA_CABLE}로 컴퓨터에 잇고, 같은 카드에서 '올리기'를 눌러요.`], doneLook: "카드에 '잘 움직이나요?'가 떠요." };
  return { action: `${josa(board, "은는")} 아직 여기서 바로 올리지 못해요. 컴퓨터의 다른 프로그램으로 올려요.`, lines: [`아래 카드에서 '코드 만들기'를 눌러요.`, `${josa(board, "은는")} 아직 달그락 화면에서 바로 올리지 못해요. 컴퓨터의 Arduino IDE(무료 프로그램)로 올려요. 순서는 카드의 '직접 올리는 법'에 있어요.`], doneLook: "Arduino IDE 아래쪽에 업로드가 끝났다는 글이 나와요." };
}
function softwareSteps(project: P): GuideStep[] {
  const blueprint = project.build?.blueprint;
  if (!blueprint) return [];
  const { isBoard, partName } = namer(blueprint.components);
  const board = blueprint.components.find((c) => isBoard(c.ref));
  const boardPart = board ? [part(board.ref, partName(board.ref))] : [];
  const out: GuideStep[] = [step({
    id: "flash", kind: "flash", origin: "tests", title: "코드 올리기",
    ...flashText(project, board ? partName(board.ref) : "보드"), parts: boardPart, tools: [COMPUTER, DATA_CABLE], minutes: 10,
    mistake: "충전만 되는 케이블이면 컴퓨터가 보드를 못 찾아요."
  })];
  const cases = [...(project.testPlan?.cases ?? [])].filter((c) => !c.id.startsWith("bg-")).sort((a, b) => a.stage - b.stage);
  if (cases.length) {
    for (const c of cases) {
      const expect = c.expect.observe ?? (c.expect.serial?.length ? `화면에 "${c.expect.serial[0]}" 줄이 찍혀요.` : c.expect.measure ? `${c.expect.measure.what} ${c.expect.measure.min}~${c.expect.measure.max}${c.expect.measure.unit}` : "기대한 대로 움직여요.");
      out.push(step({
        id: `test:${c.id}`, kind: "check", origin: "tests", title: short(c.title), action: sentences(c.do)[0] ?? clean(c.do), lines: [clean(c.setup), clean(c.do)], parts: boardPart, minutes: 3,
        check: { how: c.expect.serial?.length ? "serial" : c.expect.measure ? "voltage" : "behavior", meter: c.expect.measure ? "DC 전압" : null, probes: [], expect, ifNot: "본 것을 그대로 적어 주세요.", guards: ["flash"] },
        doneLook: expect, mistake: "준비를 빼먹기 쉬워요."
      }));
    }
  } else {
    // 테스트 계획이 없어도, 설계에 카메라나 무선이 있으면 그것부터 따로 확인한다(전체 동작에서 한꺼번에 안 되면 어디가 문제인지 모른다)
    const camera = blueprint.components.find((c) => /카메라|camera|OV\d{4}|ESP32-?S3 Sense/i.test(`${c.type} ${c.valueOrModel}`));
    if (camera) out.push(step({
      id: "check:camera", kind: "check", origin: "tests", title: "카메라 첫 사진", action: "카메라를 밝은 곳으로 향하게 하고, 첫 사진이 찍히는지 봐요.", parts: [part(camera.ref, partName(camera.ref))], minutes: 5,
      check: { how: "behavior", meter: null, probes: [], expect: "사진이 한 장 찍혀요.", ifNot: "본 것을 그대로 적어 주세요.", guards: ["flash"] },
      doneLook: "사진이 한 장 찍혀요.", mistake: "렌즈의 보호 필름을 떼지 않으면 뿌옇게 찍혀요."
    }));
    const links = (blueprint.links ?? []).filter((l) => isWireless(l.kind));
    const radio = links.length > 0 || isRadio(project.swInterface?.transport);
    if (radio) out.push(step({
      id: "check:wireless", kind: "check", origin: "tests", title: "무선 잇기", action: "두 장치를 한 뼘 거리에 두고 전원을 넣어, 서로 이어지는지 봐요.", parts: boardPart, minutes: 5,
      check: { how: "behavior", meter: null, probes: [], expect: "이어졌다는 표시(불빛이나 화면 글)가 나와요.", ifNot: "본 것을 그대로 적어 주세요.", guards: ["flash"] },
      doneLook: "이어졌다는 표시가 나와요.", mistake: "멀리 두거나 금속 위에 두면 잘 안 이어져요."
    }));
    // 동작 설명에 섞인 개발 메모(핀 번호, 주소)는 뗀다: "HX711(DT=GPIO16, SCK=GPIO4)로 …" → "HX711로 …"
    const tried = benchTry(project, partName), acts = behaviorsOf(project);
    const behavior = tried?.expect ?? ((acts.join(" ").length <= 90 ? acts.join(" ") : acts[0]) || "하기로 한 대로 움직여요."), lines = tried?.lines ?? (acts.length ? ["전원을 넣고 켜지는지 봐요.", ...acts.map(tryLine)] : null);
    out.push(step({
      id: "check:together", kind: "check", origin: "tests", title: "동작 확인",
      action: lines?.[0] ?? "전원을 넣고 켜지는지 봐요.", ...(lines ? { lines } : {}), parts: boardPart, minutes: 5,
      check: { how: "behavior", meter: null, probes: [], expect: behavior, ifNot: "본 것을 그대로 적어 주세요.", guards: ["flash"] },
      doneLook: behavior, mistake: tried ? "화면이 까맣거나 숫자가 안 나오면 코드가 덜 올라간 거예요. '코드 올리기'를 다시 해요." : "두 가지를 한꺼번에 하지 않아요. 하나가 되는 것을 보고 다음을 해 봐요."
    }));
  }
  return out;
}

// ── 브레드보드 (lib/build-guide/breadboard.ts) ─────────────────────────────

const LEG_WORD = (plain: string | null | undefined, pin: string): string => {
  const minus = /^(-|−|K|C$|CATH|NEG|GND)/i.test(pin);
  return plain === "콘덴서" ? (minus ? "− 다리(띠 쪽)" : "+ 다리(긴 쪽)") : plain === "다이오드" ? (minus ? "은색 띠가 있는 쪽" : "띠가 없는 쪽") : plain === "LED" ? (minus ? "짧은 다리" : "긴 다리") : "다리";
};
/**
 * 빵판이 설계에 있으면 책상 단계를 '실제로 꽂는 자리'로 바꾼다.
 *  - 보드는 가운데 홈을 가로질러 1번 줄부터. 빵판 옆에 두는 모듈의 '놓기' 단계는 없앤다(놓을 자리가 따로 없다).
 *  - 한 줄의 구멍보다 많이 모이는 전원·접지는 선을 잇기 전에 모음 줄부터 만든다.
 *  - 선은 부품의 핀에서 빵판의 줄로 간다. 다리가 이미 같은 줄에 꽂혀 이어진 연결은 단계가 없다.
 */
const UNPLUG = "먼저 어댑터를 콘센트에서 뽑아요.";
const SIGNAL_CYCLE: WireColor[] = ["yellow", "green", "blue", "white", "purple"];
const METERED = /멀티미터|\d\s?V|볼트|전압|리드/;
/** 플러그째 꽂는 연결을 한 단계로 모은다: 서보 → 드라이버의 번호 자리, 어댑터 → 전원 잭. 선 한 가닥씩의 단계는 없앤다 */
export function plugSteps(project: P, list: GuideStep[]): GuideStep[] {
  const servos = servoPlugs(project), dc = jackPlug(project);
  if (!project.build || (!servos.size && !dc)) return list;
  const { partName, pinOf } = namer(project.build.blueprint.components, aliasesOf(project));
  const nets = project.build.blueprint.nets, netOf = (m: string) => nets.find((n) => n.members.includes(m));
  const done = new Set<string>(), out: GuideStep[] = [];
  const many = servos.size > 0 && new Set([...servos.values()].map((p) => p.driver)).size > 1;
  const isDc = (c: GuideConnection) => !!dc && [c.from.ref, c.to.ref].includes(dc.adapter);
  const live = () => out.some((s) => (s.plug?.kind === "dc" && !s.plug.measure) || s.id.startsWith("check:power-on"));
  const servoStep = (ref: string, s: GuideStep): GuideStep => {
    const p = servos.get(ref)!, name = partName(ref), driver = many ? partName(p.driver) : "서보 드라이버", at = `${driver} ${p.channel}번 자리`; done.add(ref);
    const conn = (["sig", "plus", "gnd"] as const).flatMap((k): GuideConnection[] => { const a = p.pins[k], b = p.to[k]; if (!a || !b) return []; const net = netOf(a)!; return [{ from: pinOf(b), to: pinOf(a), net: net.name, netKind: net.kind, color: k === "sig" ? "orange" : k === "plus" ? "red" : "black" }]; });
    const first = done.size === 1;
    return step({ origin: s.origin, id: `plug:servo:${slug(ref)}`, kind: "place", phase: "bench", title: `${short(name, 10)} 꽂기`,
      action: `${name}의 플러그를 ${at}에 꽂아요.`,
      lines: [...(first && live() ? [UNPLUG] : []), `${name}의 플러그를 ${at}에 꽂아요.${first ? " 번호는 핀 옆에 작게 적혀 있어요." : ""} 갈색 선이 기판 가장자리 쪽, 주황 선이 'PWM' 글자 쪽이에요.`],
      parts: [part(p.driver, driver), part(ref, name)], connections: conn, minutes: 2, plug: { kind: "servo", servo: ref, driver: p.driver, channel: p.channel },
      doneLook: `세 핀이 다 ${p.channel}번 자리에 들어가 있어요.`, mistake: "거꾸로 꽂으면 서보가 안 움직여요. 갈색 선이 가장자리 쪽인지 봐요." });
  };
  // 어댑터의 두 선(+·−)이 나뉘어 적혀 있어도 꽂는 일은 한 번이다. 재는 값은 그 가운데 멀티미터를 말한 단계의 것을 쓴다
  const dcAll = list.filter((x) => x.connections.some(isDc)), dcSay = dcAll.find((x) => /멀티미터|\dV/.test(`${x.doneLook} ${x.mistake}`)) ?? dcAll[dcAll.length - 1];
  const dcStep = (from: GuideStep): GuideStep => { const s = dcSay ?? from; return step({ ...s, id: "plug:dc", kind: "check", title: "전원 꽂기", action: "어댑터의 둥근 플러그를 전원 잭에 끝까지 꽂고, 어댑터를 콘센트에 꽂아요.",
    parts: [part(dc!.jack, "전원 잭"), part(dc!.adapter, "전원 어댑터")], connections: [], tools: [], minutes: 3, plug: { kind: "dc", jack: dc!.jack, adapter: dc!.adapter },
    doneLook: /[가-힣]/.test(s.doneLook) && !METERED.test(s.doneLook) && !/핀이 다 들어가고|딸깍|흔들어도/.test(s.doneLook) ? s.doneLook : "플러그가 끝까지 들어가고, 보드 불이 켜져요.", mistake: !METERED.test(s.mistake) && (s.check || !/한 칸|옆 칸|뒤집어/.test(s.mistake)) ? s.mistake : "뜨겁거나 냄새가 나면 바로 뽑아요.", check: { how: "power_on", meter: null, probes: [], expect: METERED.test(s.check?.expect || s.doneLook) ? "보드 불이 켜지고, 뜨거운 부품이 없어요." : s.check?.expect || s.doneLook, ifNot: s.check?.ifNot ?? "안 켜지거나 뜨거우면 바로 뽑아요.", guards: s.check?.guards ?? [] } }); };
  /** 회로에 잇기 전에 어댑터만 재 본다: 다 이은 뒤에 틀린 전압을 넣으면 보드가 상한다 */
  const measureStep = (): GuideStep => {
    const own = project.build!.blueprint.components.find((c) => c.ref === dc!.adapter), net = nets.find((n) => n.kind === "power" && n.members.some((m) => m.startsWith(`${dc!.adapter}.`))), volts = /(\d+(?:\.\d+)?)\s?V/i.exec(own?.valueOrModel ?? "")?.[1] ?? (net && voltsOf(net)?.replace(/V$/, "")), range = /[\d.]+\s?~\s?[\d.]+\s?V/.exec(`${dcSay?.doneLook ?? ""}`)?.[0];
    const expect = `${range ?? (volts ? `${volts}V` : "어댑터에 적힌 전압")}${range ? " 사이가" : volts ? "가" : "이"} 나와요.`;
    return step({ origin: dcSay?.origin ?? "circuit", id: "check:adapter", kind: "check", phase: "bench", title: "어댑터 전압 재기", action: "어댑터의 둥근 플러그를 전원 잭에 꽂고, 어댑터를 콘센트에 꽂아요. 전원 잭에는 아직 선이 없어요.",
      lines: ["어댑터의 둥근 플러그를 전원 잭에 꽂고, 어댑터를 콘센트에 꽂아요. 전원 잭에는 아직 선이 없어요.", `멀티미터를 직류(V⎓) 20에 맞추고, 빨간 리드는 + 나사, 검은 리드는 − 나사에 대요. ${expect}`, `멀티미터가 없으면 어댑터에 적힌 글자를 봐요. ${volts ? `출력이 ${volts}V이고, ` : "전압이 설계와 같고, "}동그라미 그림의 가운데가 +면 돼요.`, "다 봤으면 어댑터를 콘센트에서 뽑고, 둥근 플러그도 빼요."],
      parts: [part(dc!.jack, "전원 잭"), part(dc!.adapter, "전원 어댑터")], tools: ["멀티미터"], optionalTools: ["멀티미터"], minutes: 4, plug: { kind: "dc", jack: dc!.jack, adapter: dc!.adapter, measure: true },
      check: { how: "voltage", meter: "DC 전압", probes: [], expect, ifNot: "값이 다르거나 음수면 잇지 말고 '막혔어요'를 눌러요.", guards: [] }, doneLook: expect, mistake: "숫자 앞에 −가 붙으면 리드 두 개를 바꿔 대 봐요." });
  };
  let dcDone = false;
  for (const s of list) {
    // 그대로 두기: 달그락이 쓴 단계를 서버의 꽂기 단계로 바꾸지 않는다. 거기서 꽂은 것은 꽂은 것으로 친다
    if (s.keep) { for (const r of s.connections.flatMap((c) => [c.from.ref, c.to.ref])) if (servos.has(r)) done.add(r); if (s.connections.some(isDc)) dcDone = true; out.push(s); continue; }
    if (s.kind === "check" && !(s.connections.length && s.connections.every(isDc))) { out.push(s); continue; }
    // 놓기만 하는 단계: 꽂을 때 바로 손에 드는 것이라 따로 놓지 않는다
    const left = s.parts.filter((p) => !servos.has(p.ref) && p.ref !== dc?.adapter);
    if (s.kind === "place" && !s.connections.length && s.parts.length && !left.length) continue;
    const mine = [...new Set(s.connections.flatMap((c) => [c.from.ref, c.to.ref]).filter((r) => servos.has(r)))], dcs = s.connections.filter(isDc);
    if (!mine.length && !dcs.length) { out.push(s); continue; }
    for (const ref of mine) if (!done.has(ref)) out.push(servoStep(ref, s));
    if (dcs.length && !dcDone) { dcDone = true; out.push(dcStep(s)); }
    const rest = s.connections.filter((c) => !isDc(c) && !servos.has(c.from.ref) && !servos.has(c.to.ref));
    if (rest.length) out.push({ ...s, connections: rest, parts: left });
  }
  if (dc && dcDone) { const at = out.findIndex((s) => s.connections.some((c) => [c.from.ref, c.to.ref].includes(dc.jack))), power = out.findIndex((s) => s.plug?.kind === "dc"); if (at >= 0 && at < power) out.splice(at, 0, measureStep()); }
  // 가이드가 빠뜨린 서보도 제자리에 꽂는다
  const last = out.reduce((at, s, i) => (s.connections.length ? i : at), -1);
  if (last >= 0) out.splice(last + 1, 0, ...[...servos.keys()].filter((r) => !done.has(r)).map((r) => servoStep(r, out[last])));
  return out;
}

/** 코드를 올릴 때 USB의 전기가 서보·모터 줄까지 가는데 그 말을 하지 않는 단계. 선을 빼라는 단계는 다음에 다시 꽂으라는 단계가 있어야 한다 */
export function usbProblems(project: P, steps: GuideStep[]): Array<{ id: string; problem: "usb_backfeed" | "usb_not_rejoined"; pin: string }> {
  const feed = usbBackfeed(project), at = steps.findIndex((s) => s.id === "flash" && !s.role); if (!feed || at < 0) return [];
  const flash = steps[at], text = (s: GuideStep) => (s.lines ?? [s.action]).join(" ");
  if (!flash.usbFeed || !(flash.usbFeed.way === "apart" ? FEED_LINE : /다 올라가면 바로 USB를 뽑아요/).test(text(flash))) return [{ id: flash.id, problem: "usb_backfeed", pin: feed.pin }];
  return flash.usbFeed.way === "apart" && !steps.slice(at + 1).some((s) => /빼 둔 빨간 선을 .*다시 꽂아요/.test(text(s))) ? [{ id: flash.id, problem: "usb_not_rejoined", pin: feed.pin }] : [];
}

/** 이 단계들이 실제로 잇는 핀을 따라가, 서로 다른 전원(또는 전원과 접지)이 한 덩어리가 되는 단계를 찾는다. 글이 부르는 줄도 같은 줄이라 글과 그림을 함께 본다 */
export function supplyProblems(project: P, steps: GuideStep[]): Array<{ id: string; problem: "supply_joined"; nets: [string, string] }> {
  const nets = (project.build?.blueprint.nets ?? []).filter((n) => n.kind !== "signal"), out: Array<{ id: string; problem: "supply_joined"; nets: [string, string] }> = [];
  const parent = new Map<string, string>(), find = (x: string): string => { const p = parent.get(x) ?? x; return p === x ? x : find(p); };
  const supply = new Map<string, string>();
  for (const n of nets) for (const m of n.members) supply.set(m, n.name);
  const tie = (id: string, a: string, b: string) => { const x = find(a), y = find(b); if (x === y) return; const sx = supply.get(x), sy = supply.get(y); if (sx && sy && sx !== sy) { out.push({ id, problem: "supply_joined", nets: [sx, sy] }); return; } parent.set(x, y); if (sx) supply.set(y, sx); };
  const at = (e: BreadWire["from"]) => e.pin ?? (e.hole!.rail ? `#${e.hole!.rail}` : `#${e.hole!.side}${e.hole!.row}`);
  for (const s of steps) {
    for (const seat of s.bread?.seats ?? []) for (const l of seat.legs) tie(s.id, `${seat.ref}.${l.pin}`, at({ hole: l.hole }));
    if (s.bread?.wires) for (const w of s.bread.wires) tie(s.id, at(w.from), at(w.to));
    else if (s.kind !== "check") for (const c of s.connections) tie(s.id, `${c.from.ref}.${c.from.pin}`, `${c.to.ref}.${c.to.pin}`);
  }
  return out;
}

const textOf = (s: GuideStep) => [s.title, s.action, ...(s.lines ?? [])].join(" ");
/** 빵판의 구멍 자리를 글이 스스로 말하는가 ("12번 줄", "e7") */
const SAYS_HOLE = /\d+\s*번\s*줄|(?<![A-Za-z0-9])[a-j]\d{1,2}(?![A-Za-z0-9])/;
export function applyBread(project: P, given: GuideStep[]): { steps: GuideStep[]; plan: BreadPlan | null; note?: string } {
  const list = plugSteps(project, given);
  const spec = breadboardOf(project), plan = spec ? breadPlan(project) : null;
  if (!spec || !plan || !list.some((s) => s.connections.length)) return { steps: list, plan: null };
  // 빵판에 다 꽂을 수 없으면 줄을 지어내지 않는다: 부품의 핀에서 부품의 핀으로 바로 잇는 단계로 바꾼다
  if (list.some((s) => s.kind === "solder")) return { steps: directSteps(project, list, plan), plan: null };
  if (plan.short) return { steps: directSteps(project, list, plan), plan: null, note: plan.short };
  const { partName, byRef, cardOf, isBoard, pinOf } = namer(project.build!.blueprint.components, aliasesOf(project));
  const plain = (ref: string) => plainPartName(byRef.get(ref), cardOf(ref));
  const call = (ref: string) => { const p = plain(ref), n = partName(ref); return p && p !== "보드" && !/[가-힣]/.test(n) ? p : n; };
  const seatOf = new Map(plan.seats.map((s) => [s.ref, s]));
  const seated = new Set<string>(), out: GuideStep[] = [];
  const bb = spec.ref ? [part(spec.ref, "브레드보드")] : [];
  const base = { origin: list.some((s) => s.origin === "assembly") ? "assembly" as const : "circuit" as const, phase: "bench" as const };
  const boardSeat = plan.seats.find((s) => s.board);
  const nets = project.build!.blueprint.nets;
  // 같은 갈래의 신호선은 같은 색이다(가닥마다 색이 다르면 어느 것끼리 이어지는지 볼 수 없다)
  const signals = nets.filter((n) => n.kind === "signal" && plan.buses.some((b) => b.net === n.name)), colorOf = (net: string): WireColor | null => { const i = signals.findIndex((n) => n.name === net); return i < 0 ? null : SIGNAL_CYCLE[i % SIGNAL_CYCLE.length]; };
  const isBread = (ref: string) => ref === spec.ref || partKind(project, ref) === "breadboard";
  const countFrom = plan.beside ? "'1'이라고 적은 끝부터" : "USB 쪽 끝부터";
  const seatStep = (ref: string, id?: string): GuideStep => {
    const seat = seatOf.get(ref)!; seated.add(ref);
    if (seat.board) return step({ ...base, id: id ?? `seat:${slug(ref)}`, kind: "place", title: `${partName(ref)} 꽂기`, action: `${josa(partName(ref), "을를")} 가운데 홈을 가로질러 1~${seat.rows}번 줄에 꽂아요.`,
      lines: [`${josa(partName(ref), "을를")} 가운데 홈을 가로질러 1~${seat.rows}번 줄에 꽂아요. USB 단자가 브레드보드 바깥을 봐요.`, "줄 번호는 USB 단자 쪽 끝부터 세요. 가운데 홈의 왼쪽과 오른쪽은 서로 이어져 있지 않아요."],
      parts: [...bb, part(ref, partName(ref))], minutes: 4, doneLook: "다리가 양쪽 줄에 끝까지 들어가고, USB 단자가 바깥을 봐요.", mistake: "아직 USB를 꽂지 않아요. 코드는 다 이은 뒤에 올려요.", bread: { seats: [seat] } });
    const p = plain(ref), legs = [...seat.legs].sort((a, b) => Number(/^(-|−|K|GND)/i.test(a.pin)) - Number(/^(-|−|K|GND)/i.test(b.pin))).map((l) => `${LEG_WORD(p, l.pin)}${josa(LEG_WORD(p, l.pin).replace(/\s*\(.*\)$/, ""), "은는").slice(-1)} ${holeText(l.hole)}`);
    // 극이 있는 콘덴서: 거꾸로 꽂고 전원을 넣으면 터질 수 있다. 띠를 먼저 찾고, 띠 쪽 다리부터 꽂는다
    const minus = p === "콘덴서" ? seat.legs.find((l) => /^(-|−|K|NEG|GND)/i.test(l.pin)) : undefined, plus = minus && seat.legs.find((l) => l !== minus);
    if (minus && plus) { const homeOf = (l: typeof minus) => { const h = plan.homeOf(`${ref}.${l.pin}`); return h && !h.startsWith("보드") ? `('${h}')` : ""; }, lines = [`${call(ref)} 통에서 흰 띠를 찾아요. 띠 쪽 다리가 −, 더 긴 다리가 +예요.`, `띠 쪽 다리는 ${holeText(minus.hole)}${homeOf(minus)}에, 긴 다리는 ${holeText(plus.hole)}${homeOf(plus)}에 꽂아요.`];
      return step({ ...base, id: id ?? `seat:${slug(ref)}`, kind: "place", title: `${call(ref)} 꽂기`, action: lines[0], lines, parts: [part(ref, call(ref))], minutes: 3, doneLook: `띠 쪽 다리가 ${minus.hole.row ? `${minus.hole.row}번 줄` : holeText(minus.hole)}에 있어요.`, mistake: `거꾸로 꽂고 전원을 넣으면 ${josa(call(ref), "이가")} 터질 수 있어요. 띠 쪽이 − 줄인지 한 번 더 봐요.`, bread: { seats: [seat] } }); }
    return step({ ...base, id: id ?? `seat:${slug(ref)}`, kind: "place", title: `${call(ref)} 꽂기`, action: `${partName(ref)}${p && !partName(ref).includes(p) ? ` ${p}` : ""}의 ${legs.join(", ")}에 꽂아요.`,
      parts: [part(ref, call(ref))], minutes: 3, doneLook: "두 다리가 적힌 줄에 하나씩 들어가 있어요.", mistake: p === "콘덴서" || p === "다이오드" || p === "LED" ? "방향이 거꾸로면 부품이 상해요. 띠를 먼저 봐요." : "두 다리를 같은 줄에 꽂으면 안 돼요.", bread: { seats: [seat] } });
  };
  /** 보드가 빵판에 꽂히지 않는다: 판을 놓고 1번 줄을 정한 뒤 보드를 옆에 둔다 */
  const besideStep = (ref: string, id?: string): GuideStep => step({ ...base, id: id ?? `beside:${slug(ref)}`, kind: "place", title: "브레드보드 놓기", action: `브레드보드를 세로로 놓고, 위쪽 끝에 펜으로 '1'이라고 적어요.`,
    lines: ["브레드보드를 세로로 놓고, 위쪽 끝에 펜으로 '1'이라고 적어요. 여기가 1번 줄이고, 아래로 2번, 3번 세요.", `${josa(call(ref), "은는")} 폭이 넓어 꽂지 않아요. 브레드보드 왼쪽에, 글자가 보이고 USB 단자가 위로 가게 놓아요. 핀은 아래를 봐요.`, "가로로 난 구멍 다섯 개가 안에서 이어진 한 줄이에요. 가운데 홈의 왼쪽과 오른쪽은 이어져 있지 않아요."],
    parts: [...bb, part(ref, call(ref))], minutes: 4, tools: ["펜"], doneLook: "'1'이 위쪽에 있고, 보드의 USB 단자도 위를 봐요.", mistake: "아직 USB를 꽂지 않아요. 코드는 다 이은 뒤에 올려요.", bread: { beside: ref } });
  let busDone = false;
  const start = (id?: string) => {
    if (boardSeat && !seated.has(boardSeat.ref)) out.push(seatStep(boardSeat.ref));
    if (busDone) return; busDone = true;
    if (plan.beside) out.push(besideStep(plan.beside, id));
    for (const bus of plan.buses) {
      if (!bus.links.length) continue;
      const link = bus.links.filter((l) => l.from.hole && l.to.hole), chain = link.filter((l) => bus.rows.includes(l.from.hole!.row ?? -1) && l.from.hole!.side === bus.side && !bus.rail), feed = link.filter((l) => !chain.includes(l));
      const side = bus.side === "L" ? "왼쪽" : "오른쪽", color = colorName(link[0].color), own = boardSeat ? byRef.get(boardSeat.ref) && nets.find((n) => n.name === bus.net)?.members.find((m) => m.startsWith(`${boardSeat.ref}.`))?.split(".")[1] : undefined;
      const lines = [...(chain.length ? [`${color} 점퍼선(양 끝이 뾰족한 선)으로 ${side} ${bus.rows.join("·")}번 줄을 이어요. 이 줄들이 '${bus.name}'이에요.`] : []), ...feed.map((l) => `${color} 선으로 ${holeText(l.from.hole!)}(보드 '${own ?? ""}')과 ${bus.rail ? holeText(l.to.hole!) : `'${bus.name}'(${holeText(l.to.hole!)})`}을 이어요.`)];
      out.push(step({ ...base, id: `bus:${slug(bus.net)}`, kind: "place", title: bus.rail ? `${bus.name} 잇기` : `${bus.name} 만들기`, action: lines[0], ...(lines.length > 1 ? { lines } : {}), parts: bb.length ? bb : boardSeat ? [part(boardSeat.ref, partName(boardSeat.ref))] : [], minutes: 4,
        doneLook: bus.rail ? "선이 색 줄이 그어진 긴 칸에 꽂혀 있어요." : `${bus.rows.length}개 줄이 선으로 이어져 있어요.`, mistake: "한 줄에는 구멍이 다섯 개뿐이라, 모자란 만큼 줄을 이어서 써요.", bread: { wires: link, bus: { name: bus.name, rows: bus.rows, side: bus.side, ...(bus.rail ? { rail: bus.rail } : {}) } } }));
    }
  };
  /** 부품의 핀에는 암 끝을, 브레드보드에는 수 끝을: 핀이 달린 부품을 판에 잇는 설계에서 한 번만 말한다 */
  const maleFemale = !!plan.beside || (project.buildPlan?.modules ?? []).some((m) => /점퍼/.test(m.part) && /암/.test(m.part));
  let saidEnds = false, lastEnds = "", saidHold = false; const screwUsed = new Set<string>();
  const generic = (s: GuideStep) => ({ doneLook: "두 끝이 끝까지 들어가고, 흔들어도 안 빠져요.", mistake: s.mistake && !POWERED_SIGN.test(s.mistake) && !/옆 칸|한 칸|USB|멀티미터|불이|켜지|켜져|콘덴서|다이오드/.test(s.mistake) ? s.mistake : `줄을 하나 밀려 꽂기 쉬워요. ${countFrom} 다시 세어 봐요.` });
  /** 핀을 부르는 말. 선의 색이 아니라 인쇄된 이름이다. 서보의 세 가닥만 색으로 부른다(글자가 없다) */
  const end = (e: BreadWire["from"]) => {
    if (e.hole) return holeText(e.hole);
    const [ref, ...rest] = e.pin!.split("."), pin = rest.join("."), kind = partKind(project, ref), word = printedPin(project, ref, pin);
    if (kind === "servo") return `${partName(ref)}의 ${/gnd|^-/i.test(pin) ? "갈색" : /v|\+/i.test(pin) ? "빨간" : "주황"} 선`;
    if (kind === "jack") return `전원 잭의 ${/\+|vcc|5v/i.test(pin) ? "+" : "−"} 나사 단자`;
    return `${call(ref)}의 '${word}'`;
  };
  const screwed = (m: string) => partKind(project, m.split(".")[0]) === "jack" || (partKind(project, m.split(".")[0]) === "driver" && printedPin(project, m.split(".")[0], m.slice(m.indexOf(".") + 1)) === "V+");
  const titles = new Set<string>();
  const wireSteps = (s: GuideStep, c: GuideConnection, w: BreadWire[]): GuideStep[] => w.map((x, i) => {
    const pins = [x.from.pin, x.to.pin].filter((v): v is string => !!v), who = pins.find((v) => !isBoard(v.split(".")[0])) ?? pins[0], ref = who?.split(".")[0] ?? (isBoard(c.to.ref) || isBread(c.to.ref) ? c.from.ref : c.to.ref);
    const net = nets.find((n) => n.name === (plan.netOf(`${c.from.ref}.${c.from.pin}`) ?? c.net)), home = plan.homeName(net?.name ?? c.net), color = colorName(x.color), row = !!x.to.hole;
    const direct = pins.length === 2, tail = home && row ? `(${home.startsWith("보드") ? home : `'${home}'`})` : "";
    const [ta, tb] = direct ? pins : [], terminal = direct && screwed(ta) && partKind(project, tb.split(".")[0]) !== "board";
    const to = direct && terminal && partKind(project, tb.split(".")[0]) === "driver" ? `${call(tb.split(".")[0])}의 '${printedPin(project, tb.split(".")[0], tb.slice(tb.indexOf(".") + 1))}' 나사 단자` : end(x.to);
    const from = direct && partKind(project, ta.split(".")[0]) === "driver" && screwed(ta) ? `${end(x.from)} 나사 단자` : end(x.from);
    const board = pins.find((v) => isBoard(v.split(".")[0])), place = board && plan.beside ? pinPlace(cardOf(board.split(".")[0])?.id ?? null, board.slice(board.indexOf(".") + 1)) : null;
    const isPlus = pins.some((v) => partKind(project, v.split(".")[0]) === "driver" && /^(VCC|V\+)$/.test(printedPin(project, v.split(".")[0], v.slice(v.indexOf(".") + 1))));
    const action = `${color} 선으로 ${josa(from, "과와")} ${josa(`${to}${tail}`, "을를").replace(/\)(을|를)$/, ")을")} 이어요.`;
    const shared = pins.filter(screwed).some((v) => screwUsed.has(v)); pins.filter(screwed).forEach((v) => screwUsed.add(v));
    const hint = shared ? "이 나사에는 선 두 가닥이 함께 들어가요. 나사를 풀어 아까 넣은 선 옆에 새 선을 나란히 넣고, 둘을 함께 조여요." : place ? `보드에 적힌 '${printedPin(project, board!.split(".")[0], board!.slice(board!.indexOf(".") + 1))}' 글자를 찾아요. ${place}예요.` : screwed(pins[0] ?? "") ? "나사를 풀어 선 끝을 넣고, 다시 조여요." : "";
    const goal = direct ? end({ pin: pins.find((v) => v.split(".")[0] !== ref) ?? pins[1] }).replace(/의 /, " ").replace(/'/g, "").replace(/ 나사 단자$/, "") : home && row ? (home.startsWith("보드") ? holeText(x.to.hole!) : home) : row ? holeText(x.to.hole!) : "";
    const own = pins.find((v) => v.split(".")[0] === ref), pinWord = own ? printedPin(project, ref, own.slice(own.indexOf(".") + 1)) : "";
    let title = `${call(ref)} ${color}선${goal ? ` → ${goal}` : " 잇기"}`; if (titles.has(title) && pinWord) title = `${call(ref)} ${pinWord} ${color}선${goal ? ` → ${goal}` : " 잇기"}`; titles.add(title);
    const ends = maleFemale && !saidEnds && row && pins.length === 1 && !screwed(pins[0]) ? "수-암 점퍼선을 써요. 구멍이 있는 끝은 부품의 핀에, 뾰족한 끝은 브레드보드 구멍에 꽂아요. 다음 선도 같아요." : ""; if (ends) saidEnds = true;
    // 선의 끝 모양이 앞의 선과 달라지면 어느 점퍼선인지 말한다
    const tips = !maleFemale ? "" : terminal ? "뾰뾰" : [x.from, x.to].map((e) => (e.hole || screwed(e.pin!) ? "뾰" : "구")).sort().join(""), which = tips && tips !== lastEnds && !ends ? (tips === "뾰뾰" ? "양 끝이 뾰족한 점퍼선이에요. " : tips === "구구" ? "양 끝에 구멍이 있는 점퍼선이에요. " : "한쪽만 뾰족한 점퍼선이에요. ") : ""; if (tips) lastEnds = tips;
    // 보드에 처음 선을 끼울 때: 어느 쪽이 위인지. 뒤집으면 3.3V와 5V 자리가 바뀐다
    const hold = place && !saidHold ? `${josa(call(board!.split(".")[0]), "을를")} USB 단자가 위로, 글자가 보이게 들어요. 선은 핀 아래쪽에서 끼워요. 뒤집으면 왼쪽과 오른쪽이 바뀌어요.` : ""; if (hold) saidHold = true;
    const swap = board && plan.beside && /^(3V3|VIN|5V)$/i.test(printedPin(project, board.split(".")[0], board.slice(board.indexOf(".") + 1))) ? { mistake: "'3V3'과 'VIN'을 바꾸면 부품이 상해요. 자리보다 글자를 먼저 봐요." } : {};
    const chip = row && pins.length === 1 && ["display", "distance", "touch", "sensor", "module"].includes(partKind(project, ref));
    // 핀 머리가 있는 모듈: 자리가 아니라 인쇄된 글자로 찾는다. 파는 곳마다 핀의 차례가 다르다
    const header = row && pins.length === 1 && pinWord && (chip || partKind(project, ref) === "driver"), letter = header ? `${call(ref)}에 적힌 글자 '${pinWord}'${josa(pinWord, "을를").slice(-1)} 찾아요. 그림과 순서가 다를 수 있어요.` : "";
    return { ...s, id: i ? `${s.id}:${i + 1}` : s.id, kind: "wire" as const, title, parts: [...new Set(pins.map((v) => v.split(".")[0]))].map((v) => part(v, call(v))).concat(pins.length ? [] : [part(ref, call(ref))]), tools: pins.some(screwed) ? ["드라이버"] : [], ...generic(s), ...(chip ? { mistake: /^(VCC|VIN|3V3|5V|GND)$/.test(pinWord) ? "'GND'와 전원 핀을 바꾸면 부품이 상해요. 글자를 한 번 더 읽어요." : "'SDA'와 'SCL'을 바꾸면 움직이지 않아요. 글자를 한 번 더 읽어요." } : {}), ...(isPlus ? { mistake: "'VCC'와 'V+'는 다른 자리예요. 글자를 한 번 더 읽어요." } : {}), ...(terminal ? { doneLook: "선을 살짝 당겨도 안 빠져요.", ...(isPlus ? {} : { mistake: "'+'와 '−'를 바꿔 넣으면 부품이 상해요. 글자를 먼저 봐요." }) } : {}), ...swap, ...(pins.some(screwed) && !terminal ? { doneLook: "나사 쪽 선을 살짝 당겨도 안 빠져요.", mistake: "나사 단자에는 구리 끝만 넣어요. 옆 나사에 닿지 않게 봐요." } : {}), connections: [c], bread: { wires: [x] }, action: `${which}${action}`, lines: ends || hold || letter ? [...(letter ? [letter] : []), ...(ends ? [ends] : []), ...(hold ? [hold] : []), `${which}${action}${hint ? ` ${hint}` : ""}`] : hint ? [`${which}${action} ${hint}`] : undefined };
  });
  for (const s of list) {
    if (s.plug) { out.push(s); continue; }
    // 그대로 두기: 글은 달그락의 것, 그림의 자리만 서버가 찾는다. 글이 구멍 자리까지 말하면 다른 자리를 그리지 않는다
    if (s.keep && s.kind !== "check") {
      if (!s.connections.length) {
        const mine = s.parts.map((p) => p.ref).filter((r) => seatOf.has(r) && !seated.has(r)), board = !!boardSeat && mine.includes(boardSeat.ref);
        if (mine.length && !board) start();
        const seats = mine.map((r) => seatStep(r).bread!.seats![0]);
        out.push(seats.length && !SAYS_HOLE.test(textOf(s)) ? { ...s, bread: { seats } } : s);
        if (board) start();
        continue;
      }
      start();
      for (const r of s.connections.flatMap((c) => [c.from.ref, c.to.ref])) if (seatOf.has(r) && !seated.has(r)) out.push(seatStep(r));
      const wires = s.connections.flatMap((c) => plan.wire(c.from, c.to, c.color));
      out.push(wires.length && !SAYS_HOLE.test(textOf(s)) ? { ...s, bread: { wires } } : s);
      continue;
    }
    if (s.kind === "place" && !s.connections.length && s.parts.length) {
      const refs = s.parts.map((p) => p.ref);
      if (boardSeat && refs.includes(boardSeat.ref) && !seated.has(boardSeat.ref)) { out.push(seatStep(boardSeat.ref, s.id)); start(); }
      if (plan.beside && refs.includes(plan.beside)) start(s.id);
      for (const r of refs) if (seatOf.has(r) && !seated.has(r)) { start(); out.push(seatStep(r, refs.length === 1 ? s.id : undefined)); }
      continue;
    }
    if (!s.connections.length || s.kind === "check") { out.push(s); continue; }
    start();
    for (const c of s.connections) for (const r of [c.from.ref, c.to.ref]) if (seatOf.has(r) && !seated.has(r)) out.push(seatStep(r));
    const wires = s.connections.map((c) => ({ c, w: plan.wire(c.from, c.to, (c.netKind === "signal" && colorOf(plan.netOf(`${c.from.ref}.${c.from.pin}`) ?? "")) || c.color) }));
    const flat: BreadWire[] = wires.flatMap((x) => x.w);
    if (!flat.length) continue;
    if (s.connections.length > 1 && s.lines?.length) { out.push({ ...s, bread: { wires: flat } }); continue; }
    for (const { c, w } of wires) out.push(...wireSteps(s, c, w));
  }
  // 가이드가 빠뜨린 다리·선: 회로에 있는 연결은 다 잇는다(합선 확인 앞에)
  const missing: GuideStep[] = [];
  const holdSeats = plan.seats.filter((s) => !s.board && !seated.has(s.ref)).map((s) => seatStep(s.ref));
  if (out.some((s) => s.bread)) for (const { net, pin } of plan.loose()) {
    const n = nets.find((x) => x.name === net)!, hub = n.members.find((m) => m !== pin && !isBread(m.split(".")[0]) && m.split(".")[0] !== pin.split(".")[0]) ?? pin, c: GuideConnection = { from: pinOf(hub), to: pinOf(pin), net, netKind: n.kind, color: n.kind === "power" ? "red" : n.kind === "ground" ? "black" : colorOf(net) ?? "yellow" };
    const w = plan.wire(c.from, c.to, c.color); if (!w.length) continue;
    missing.push(...wireSteps(step({ ...base, id: `wire:rest:${slug(pin)}`, kind: "wire", title: "", action: "", minutes: 2, doneLook: "", mistake: "" }), c, w));
  }
  const lastWire = out.reduce((at, s, i) => (s.bread?.wires || s.bread?.seats ? i : at), -1), power = out.findIndex((s) => s.id === "check:short" || s.plug || s.id.startsWith("check:power-on"));
  out.splice(power >= 0 ? power : lastWire + 1, 0, ...holdSeats, ...missing);
  const bad = supplyProblems(project, out), still = plan.loose();
  if (bad.length || (still.length && out.some((s) => s.bread))) return { steps: directSteps(project, list, plan), plan: null, note: bad.length ? `두 전원(${bad[0].nets.join("·")})이 이어지는 선이 있어 뺐어요.` : `${still.length}곳을 꽂을 줄이 모자라요.` };
  const ids = new Set(out.map((s) => s.id));
  return { plan, steps: out.map((s) => (s.check ? { ...s, check: { ...s.check, guards: s.check.guards.filter((g) => ids.has(g)) }, ...(s.id === "check:short" ? shortRows(project, { ...s, check: { ...s.check, guards: s.check.guards.filter((g) => ids.has(g)) } }, plan) : {}) } : s)) };
}
/** 빵판의 줄을 정할 수 없을 때: 빵판의 이름표("BB1.3V3")로 가는 선을 부품의 핀끼리 바로 잇는 선으로 바꾼다. 서로 다른 전원을 잇는 선은 뺀다 */
function directSteps(project: P, list: GuideStep[], plan: BreadPlan): GuideStep[] {
  const nets = project.build!.blueprint.nets, { pinOf, isBoard } = namer(project.build!.blueprint.components, aliasesOf(project));
  const isBread = (ref: string) => ref === plan.spec.ref || partKind(project, ref) === "breadboard", key = (p: GuidePin) => `${p.ref}.${p.pin}`;
  const done = new Set<string>(), out: GuideStep[] = [];
  for (const s of list) {
    if (s.keep) { for (const c of s.connections) for (const p of [c.from, c.to]) if (!isBoard(p.ref) && partKind(project, p.ref) !== "jack") done.add(key(p)); out.push(s); continue; }
    if (!s.connections.length || s.plug || s.kind === "check") { if (!(s.kind === "place" && s.parts.length && s.parts.every((p) => isBread(p.ref)))) out.push(s); continue; }
    // 전원 잭이 있는 갈래인데 잭을 거치지 않고 보드의 핀에서 나눠 쓰는 연결은 다시 잇는다
    const viaBoard = (c: GuideStep["connections"][number]) => { const n = plan.netOf(key(c.from)), of = nets.find((x) => x.name === n); return !!of && of.kind === "power" && [c.from, c.to].every((e) => partKind(project, e.ref) !== "jack") && of.members.some((m) => partKind(project, m.split(".")[0]) === "jack"); };
    if (!s.connections.some((c) => isBread(c.from.ref) || isBread(c.to.ref) || viaBoard(c))) { if (s.connections.every((c) => { const a = plan.netOf(key(c.from)), b = plan.netOf(key(c.to)); return !a || !b || a === b; })) out.push(s); continue; }
    for (const c of s.connections) {
      const net = nets.find((n) => n.name === (plan.netOf(key(isBread(c.from.ref) ? c.to : c.from)) ?? c.net)), real = (net?.members ?? []).filter((m) => !isBread(m.split(".")[0])), mine = isBread(c.from.ref) || (isBoard(c.from.ref) && !isBread(c.to.ref)) ? c.to : c.from;
      // 서보·콘덴서·드라이버로 가는 큰 전류는 보드의 핀을 지나지 않게 전원 잭에서 바로 가져온다. 접지는 보드로 모으되 큰 전류를 쓰는 것만 잭으로 간다
      const jack = real.find((m) => partKind(project, m.split(".")[0]) === "jack"), heavy = ["driver", "servo", "cap", "motor"].includes(partKind(project, mine.ref));
      const hub = jack && jack !== key(mine) && (net?.kind === "power" || heavy) ? jack : real.find((m) => isBoard(m.split(".")[0])) ?? real[0];
      if (!net || !hub || isBread(mine.ref) || hub.split(".")[0] === mine.ref || done.has(key(mine))) continue;
      done.add(key(mine));
      const link = reachable({ connection: { from: pinOf(hub), to: mine, net: net.name, netKind: net.kind, color: c.color }, owner: mine.ref, hub: hub.split(".")[0], method: "jumper" }); if (!link) continue;
      const made = connectionStep(link, contextOf(project)); out.push({ ...made, id: `${s.id}~${slug(mine.pin)}`, origin: s.origin, ...(s.phase ? { phase: s.phase } : {}) });
    }
  }
  return out;
}
/** 합선 확인의 글: 핀 이름이 아니라 리드를 댈 줄로 말한다 */
function shortRows(project: P, s: GuideStep, plan: BreadPlan): Partial<GuideStep> {
  const at = (p: GuidePin) => { const h = plan.spot(`${p.ref}.${p.pin}`), n = plan.homeOf(`${p.ref}.${p.pin}`); const net = plan.netOf(`${p.ref}.${p.pin}`), rows = (net && plan.rowsText(net)) ?? (h ? holeText(h) : ""); return h ? `${n ? `${n.startsWith("보드") ? n : `'${n}'`}(${rows})` : rows}` : `${p.partName}의 '${printedPin(project, p.ref, p.pin)}'`; };
  const look = s.check!.probes.map((x) => at(x.a)), base = s.check!.probes[0] && at(s.check!.probes[0].b);
  // 전원이 둘이면 둘끼리도 떨어져 있어야 한다
  if (s.check!.how !== "continuity" && look.length > 1) { const lines = [`전원을 다 빼고, ${[...look, base].map((x) => x.replace(/\)$/, ")")).join(", ")}을 가까이 봐요.`, "세 줄이 서로 다른 번호인지, 옆 줄에 잘못 꽂힌 선이 없는지 봐요."]; lines[1] = lines[1].replace("세 줄", `${["두", "두", "세", "네", "다섯"][look.length] ?? "여러"} 곳`); return { action: lines[0], lines }; }
  if (s.check!.how !== "continuity") return { action: `전원을 다 빼고, ${s.check!.probes[0] ? `${at(s.check!.probes[0].a)}과 ${at(s.check!.probes[0].b)}` : "전원 줄과 GND 줄"} 둘레를 가까이 봐요.` };
  const probes = s.check!.probes, volts = [...new Map(probes.map((x) => [plan.netOf(`${x.a.ref}.${x.a.pin}`), x.a])).values()];
  // 리드를 댈 줄은 하나로 말한다(모음 줄의 두 줄은 이어져 있다): 글과 그림이 같은 줄을 짚는다
  const one = (p: GuidePin) => { const h = plan.spot(`${p.ref}.${p.pin}`), n = plan.homeOf(`${p.ref}.${p.pin}`); return h ? (n && !n.startsWith("보드") ? `'${n}'(${holeText(h)})` : holeText(h)) : `${p.partName}의 '${printedPin(project, p.ref, p.pin)}'`; };
  // 전원이 둘이면 둘끼리도 닿으면 안 된다
  const all = [...probes, ...(volts.length > 1 ? volts.slice(1).map((v) => ({ a: volts[0], b: v })) : [])], cap = (project.build?.blueprint.components ?? []).some((c) => partKind(project, c.ref) === "cap");
  const lines = ["전원을 다 빼요. 멀티미터를 삐 소리 모드(소리 물결 그림)에 맞춰요. 두 리드가 이어지면 소리가 나는 모드예요. 리드 끝이 구멍에 안 들어가면 남는 점퍼선을 꽂고 그 끝에 대요.", ...all.map((x, i) => `빨간 리드는 ${one(x.a)}, 검은 리드는 ${one(x.b)}에 대요. ${i || !cap ? "소리가 안 나야 해요." : "소리가 이어지면 안 돼요. 잠깐 '삐' 하고 멈추는 것은 괜찮아요."}`), `멀티미터가 없으면 눈으로 봐요. ${all.length > 1 ? "빨간 선 줄과 검은 선 줄이" : "두 줄이"} 서로 다른 번호이고, 옆 줄에 걸치거나 맞닿은 선 끝이 없으면 돼요.`];
  return { action: lines[0], lines, optionalTools: ["멀티미터"], mistake: "소리가 이어지면 전원을 꽂지 않아요. 그 두 줄의 선을 하나씩 빼면서 다시 대 봐요. 소리가 멈추면 방금 뺀 선이 잘못 꽂힌 거예요.", doneLook: "어느 쪽도 삐 소리가 이어지지 않아요.", check: { ...s.check!, probes: all, ifNot: "소리가 이어지면 전원을 꽂지 않아요. 그 두 줄에 꽂힌 선을 하나씩 빼면서 다시 대 봐요. 소리가 멈추면 방금 뺀 선이 잘못 꽂힌 선이에요.", expect: "어느 쪽도 삐 소리가 이어지지 않아요." } };
}

const toward = (w: string) => (w === "위" || w === "아래" || w === "뒤" ? `${w}로` : /쪽$|앞$/.test(w) ? `${w}으로` : `${w}로`);
const JOIN_WORDS: Record<KnownJoin, string> = { screw: "나사로 고정해요", heat_insert: "열 인서트로 고정해요", snap: "딸깍 끼워요", magnet: "자석으로 붙여요", tape: "양면테이프로 붙여요", glue: "접착제로 붙여요", slot: "홈에 끼워요", sew: "바느질해요", velcro: "벨크로로 붙여요" };
/** 모르는 결합(경첩, 케이블 타이 …)은 적힌 이름 그대로 말한다 */
const joinKo = (m: JoinMethod) => (knownJoin(m) ? JOIN_WORDS[m] : `${joinLabel(m)} 방식으로 고정해요`);
const CLOSE_KO: Partial<Record<string, string>> = { screw: "나사로 닫아요", heat_insert: "나사로 닫아요", glue: "접착제로 붙여요", tape: "양면테이프로 붙여요", snap: "딸깍 소리가 날 때까지 눌러요", magnet: "자석으로 붙여요" };
const JOIN_TOOLS: Partial<Record<string, string[]>> = { screw: ["드라이버"], heat_insert: ["인두"], glue: ["접착제"], tape: ["양면테이프"], sew: ["바늘", "실"] };
const JOIN_MINUTES: Record<string, number> = { screw: 4, heat_insert: 6, snap: 2, magnet: 3, tape: 3, glue: 5, slot: 2, sew: 15, velcro: 3 };
const IRREVERSIBLE = new Set<JoinMethod>(["tape", "glue", "heat_insert"]);

/** 출력을 거는 단계(기계 줄)와 첫 층 확인 */
function printSteps(jobs: PrintJob[], where: GuideStep["where"]): GuideStep[] {
  if (!jobs.length) return [];
  const total = jobs.every((j) => j.minutes != null) ? jobs.reduce((sum, j) => sum + j.minutes!, 0) : null;
  // 하우징 계획에 적힌 시간이 아니면 계산으로 낸 값이다. 실제 프린터와 다를 수 있어 어림이라고 적는다
  const rough = jobs.some((j) => j.basis === "rough" || j.basis === "estimator");
  const big = jobs.filter((j) => j.fitsBed === false).map((j) => j.name);
  const parts = jobs.map((j) => part(j.regionId, j.name));
  return [
    step({
      id: "print:start", kind: "print_start", track: "machine", origin: "housing", where, title: "출력 걸기",
      action: `프린터에 파일 ${pieceCount(jobs)}개를 올리고 출력을 눌러요.`, parts, tools: ["3D 프린터", "필라멘트"], minutes: 10, waitMinutes: total,
      doneLook: total != null ? `남은 시간이 떠요. ${rough ? "어림 " : ""}${minutesText(total)}.` : "프린터 화면에 남은 시간이 떠요.",
      mistake: big.length ? `${josa(big.join(", "), "은는")} 판보다 커요. 나눠 뽑아야 해요.` : "판을 먼저 닦아요."
    }),
    step({
      id: "print:watch", kind: "print_watch", origin: "housing", where, title: "첫 층 보기",
      action: "첫 층이 판에 붙는지 5분 지켜봐요.", parts, minutes: 5,
      doneLook: "선이 납작하게 붙고, 모서리가 안 들떠요.", mistake: "실이 엉키면 바로 멈춰요.",
      safety: [{ domain: "heat", line: SAFETY_LINE.nozzle }]
    })
  ];
}

/** 이음의 글("…고정", "…닫기", "나사 4개")을 해요체 한 문장으로. 사람에게 할 말이 아닌 메모("(… 확인 필요)")는 뗀다 */
export function detailLine(detail: string): string {
  const t = clean(detail).replace(/\s*\([^()]*(확인|미정|필요)[^()]*\)/g, "").trim();
  if (!t || /[.!?요]$/.test(t)) return t;
  const verb: Array<[RegExp, string]> = [[/붙이기$/, "붙여요"], [/끼우기$/, "끼워요"], [/조이기$/, "조여요"], [/맞추기$/, "맞춰요"], [/누르기$/, "눌러요"], [/잠그기$/, "잠가요"], [/(닫|박)기$/, "$1아요"], [/(걸|넣)기$/, "$1어요"], [/하기$/, "해요"]];
  for (const [re, to] of verb) if (re.test(t)) return `${t.replace(re, to)}.`;
  const act = /^(.*\S)\s+(고정|연결|부착|조립|체결|결합)$/.exec(t);
  if (act) return `${/(을|를|에|로|서|고|게)$/.test(act[1]) || !/[가-힣]$/.test(act[1]) ? act[1] : josa(act[1], "을를")} ${act[2]}해요.`;
  if (/로$/.test(t)) return `${t} 고정해요.`;
  return /[가-힣]$/.test(t) && !/(에|서|고|게)$/.test(t) ? `${josa(t, "을를")} 써요.` : `${t} 고정해요.`;
}
/** 책상 회로를 몸 안으로: 떼기 전에 사진과 이름표를 남긴다 */
function moveOut(m: NonNullable<ReturnType<typeof movingParts>>): GuideStep {
  const loose = m.loose.map((n) => n.name), n = m.servos.length;
  return step({ id: "move:out", kind: "place", phase: "body", origin: "housing", title: "책상 회로를 몸 안으로 옮기기", move: "out",
    action: "어댑터와 USB를 뽑고, 다 이은 모습을 사진으로 찍어요.",
    lines: ["어댑터와 USB를 뽑고, 다 이은 모습을 사진으로 찍어요.", ...(n ? [`서보 플러그에 번호를 적은 종이테이프를 붙여요. ${m.servos.map((s) => `${s.name}는 ${s.channel}번`).join(", ")}이에요.`, `서보 플러그 ${n}개를 서보 드라이버에서 빼요.`] : []), ...(loose.length ? [`${loose.join(", ")}에 꽂은 선만 빼요. 브레드보드 쪽 끝은 그대로 둬요.`] : [])],
    parts: [...m.servos, ...m.loose].map((x) => part(x.ref, x.name)), minutes: 5, tools: ["휴대전화", ...(n ? ["종이테이프", "펜"] : [])], doneLook: "보드와 브레드보드를 이은 선은 그대로 있어요.", mistake: "사진이 없으면 어느 줄이었는지 다시 찾아야 해요." });
}
export function looseLeads(project: P, bench: GuideStep[]): Map<string, LooseLead[]> {
  const out = new Map<string, LooseLead[]>();
  for (const s of bench) for (const w of s.bread?.wires ?? []) for (const e of [w.from, w.to]) if (e.pin) { const ref = e.pin.split(".")[0], pin = printedPin(project, ref, e.pin.slice(ref.length + 1)), list = out.get(ref) ?? []; if (!list.some((x) => x.pin === pin)) out.set(ref, [...list, { pin, color: w.color }]); }
  return out;
}
const COUNT_KO = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟"];
/** 선이 지나는 구멍을 지나는 차례대로 */
const holesText = (way: Array<{ name: string; roof?: string }>, inward: boolean) => { const all = way.flatMap((o) => (o.roof ? [o.name, o.roof] : [o.name])); if (inward) all.reverse(); const list = all.filter((n, i) => all.indexOf(n) === i); return list.length > 2 ? `${list.join(", ")} 차례로` : list.length ? `${list.map((n, i) => (i < list.length - 1 ? josa(n, "과와") : n)).join(" ")}으로` : ""; };
/** 다 고정한 뒤 한 번에 다시 꽂는다. 줄마다 부품 하나: 어느 구멍으로 빼서 어디에 꽂는지 */
function moveIn(m: NonNullable<ReturnType<typeof movingParts>>, seen: string, layout: BodyLayout | null, leads: Map<string, LooseLead[]>, names?: (id: string) => string): GuideStep {
  const through = (ref: string) => { const p = layout?.parts.get(ref), way = p ? layout!.way(p.region, p).filter((o) => o.in.length) : []; return holesText(way, false); };
  const inward = (ref: string) => { const p = layout?.parts.get(ref), way = p ? layout!.way(p.region, p).filter((o) => o.in.length) : []; return holesText(way, true); };
  const hops = (ref: string) => { const p = layout?.parts.get(ref); return p ? layout!.way(p.region, p).length : 0; };
  const lines: string[] = [], views: BodyView[] = [];
  for (const s of [...m.servos].sort((a, b) => hops(a.ref) - hops(b.ref) || a.channel - b.channel)) { const w = through(s.ref), done = m.servos.filter((x) => views.some((v) => v.do === "plug" && v.refs?.[0] === x.ref)).map((x) => x.ref);
    // 선이 지나는 길과 꽂을 자리는 다른 그림이다: 길은 몸체 전체로, 자리는 번호가 읽히게 크게
    lines.push(`${s.name}의 선을 ${w ? `${w} 빼요` : "서보 드라이버 쪽으로 가져와요"}.`, `${s.name}의 플러그를 서보 드라이버 ${s.channel}번 자리에 꽂아요. 갈색 선이 기판 가장자리 쪽이에요.`); views.push({ do: "wire", refs: [s.ref], channel: s.channel }, { do: "plug", refs: [s.ref], channel: s.channel, seen: done }); }
  const isServoRef = (ref: string) => m.servos.some((x) => x.ref === ref), regionOf = (ref: string) => names?.(layout!.parts.get(ref)!.region) ?? "그 부위";
  for (const n of [...m.loose].sort((a, b) => hops(a.ref) - hops(b.ref))) {
    const w = inward(n.ref), aside = (layout?.parts.get(n.ref) && hops(n.ref) > 1 && !isServoRef(n.ref)) ? ` ${josa(regionOf(n.ref), "은는")} 아직 옆에 둬요.` : "", list = leads.get(n.ref) ?? [];
    const say = list.length ? list.map((x, i) => `${colorName(x.color)} 선은 ${i === list.length - 1 ? `'${x.pin}'에` : `'${x.pin}'`}`).join(", ") : "핀 이름대로";
    if (n.kind === "jack" && list.length) { lines.push(`${n.name}의 선 ${COUNT_KO[list.length] ?? list.length} 가닥을 ${w ? `${w} 넣어 ` : ""}나사 단자에 넣고 조여요. ${list.map((x) => `${colorName(x.color)} 선은 '${x.pin.replace("-", "−")}'`).join(", ")}예요.`); views.push({ do: "wire", refs: [n.ref], leads: list }); continue; }
    if (n.kind === "servo" && list.length) { lines.push(`${n.name}의 플러그에 선 ${COUNT_KO[list.length] ?? list.length} 가닥을 ${w ? `${w} 넣어 ` : ""}다시 꽂아요. ${list.map((x) => `${colorName(x.color)} 선은 서보의 ${/gnd|^-$/i.test(x.pin) ? "갈색" : /v\+|vcc|5v|^\+$/i.test(x.pin) ? "빨간" : "주황"} 선`).join(", ")}에 이어요.`); views.push({ do: "wire", refs: [n.ref], leads: list }); continue; }
    if (!list.length) { lines.push(`${n.name}에 꽂을 선을 ${w ? `${w} 넣어 ` : ""}다시 꽂아요. ${say} 꽂아요.${aside}`); views.push({ do: "wire", refs: [n.ref], leads: list }); continue; }
    lines.push(`${n.name}에 꽂을 선 ${COUNT_KO[list.length] ?? list.length} 가닥을 ${w ? `${w} 넣어요` : `${n.name} 쪽으로 가져와요`}.${aside}`, `${n.name}에 적힌 글자를 보고 꽂아요. ${say} 꽂아요.`); views.push({ do: "wire", refs: [n.ref], leads: list }, { do: "plug", refs: [n.ref], leads: list });
  }
  // 다시 꽂은 뒤 바로 전원을 넣지 않는다: 바뀐 자리와 맞닿은 끝을 먼저 본다
  const numbers = [...m.servos].sort((a, b) => a.channel - b.channel);
  lines.push(`전원을 넣기 전에 봐요. ${numbers.length ? "서보마다 제 번호에 있고, 갈색 선이 모두 가장자리 쪽이에요. " : ""}빠지거나 서로 닿은 선 끝도 없어야 해요.`); views.push({ do: "recheck", refs: numbers.map((x) => x.ref) });
  lines.push(`어댑터를 꽂아 아까처럼 켜지는지 봐요.${m.servos.length ? " 서보가 움직일 수 있으니 손을 떼요." : ""}`, "다 봤으면 어댑터를 뽑아요. 다시 꽂으라고 할 때까지 전원 없이 해요."); views.push({ do: "power" }, { do: "power", off: true });
  return step({ id: "move:in", kind: "place", phase: "body", origin: "housing", title: "선 다시 꽂기", move: "in",
    action: lines[0], lines, views, parts: [...m.servos, ...m.loose].map((x) => part(x.ref, x.name)), minutes: 8, doneLook: seen, ...(/화면/.test(seen) ? { later: { doneLook: "보드의 작은 불이 켜져요. 화면은 코드를 올린 뒤에 켜져요." } } : {}), mistake: "선을 잡아당기지 말고 플러그를 잡고 밀어 넣어요." });
}
/** 이 몸체에서 날개에 무언가를 다는 서보들 */
function hornedServos(project: P, layout = bodyLayout(project)): BodyPart[] { return layout ? [...layout.parts.values()].filter((p) => p.shaft && layout.carries.has(p.ref)) : []; }
const servoParts = (list: BodyPart[]) => list.map((p) => part(p.ref, p.name));
/** 서보 봉지의 날개 가운데 무엇을 쓰는지. 책상에서 서보를 꽂기 전에 한 번 한다 */
function hornPick(project: P): GuideStep | null {
  const list = hornedServos(project); if (!list.length) return null;
  const made = bodyShape(project as LocalProject), slotted = list.filter((p) => [...(made?.regions.values() ?? [])].some((r) => r.horns.has(p.ref))), long = Math.min(...slotted.map((p) => Math.min(16, p.box.max[p.lead!.axis] - p.box.min[p.lead!.axis] + 4)));
  const lines = [`서보 봉지에서 양쪽으로 곧게 뻗은 흰 날개를 서보마다 하나씩 골라요.${list.length > 1 ? ` 모두 ${list.length}개예요.` : ""}`, ...(slotted.length ? [`날개의 길이를 자로 재요. ${Math.floor(long)}mm보다 길면 양 끝을 니퍼로 똑같이 잘라요. 출력물의 홈에 들어가는 길이예요.`] : []), "날개를 서보의 금색 축에 눌러 끼워요. 나사는 아직 조이지 않아요."];
  return step({ id: "servo:horn", kind: "place", phase: "bench", origin: "housing", horn: "fit", title: "서보 날개 끼우기", action: lines[0], lines, parts: servoParts(list), tools: slotted.length ? ["자", "니퍼"] : [], minutes: 4, doneLook: "서보마다 흰 날개가 하나씩 끼워져 있어요.", mistake: "자른 조각이 튈 수 있어요. 날개를 손으로 감싸고 잘라요." });
}
/** 몸체에 넣기 전에 서보의 가운데를 맞춘다. 코드를 올렸으면 서보가 스스로 선 자리를 쓰고, 미뤘으면 손으로 찾는다 */
function centerStep(project: P, layout: BodyLayout | null): GuideStep | null {
  const list = hornedServos(project, layout); if (!list.length) return null;
  const again = `날개를 위로 뽑아, 서보의 긴 변과 나란하게 다시 끼워요.${list.length > 1 ? ` 서보 ${list.length}개를 모두 똑같이 해요.` : ""}`;
  return step({ id: "servo:center", kind: "place", origin: "housing", horn: "center", title: "서보 가운데 맞추기", action: "전원을 꽂고 서보가 가만히 설 때까지 기다린 뒤, 전원을 뽑아요. 그 자리가 쉬는 자리예요.",
    lines: ["전원을 꽂고 서보가 가만히 설 때까지 기다린 뒤, 전원을 뽑아요. 그 자리가 쉬는 자리예요.", again], parts: servoParts(list), minutes: 4, doneLook: "모든 날개가 서보의 긴 변과 나란해요.", mistake: "맞춘 뒤에는 날개를 손으로 돌리지 않아요.",
    later: { lines: ["전원을 뺀 채, 날개를 손으로 살살 돌려 양쪽 끝을 찾아요. 그 가운데에서 멈춰요. 걸리면 더 밀지 않아요.", again], mistake: "맞춘 뒤에는 날개를 손으로 돌리지 않아요. 각도는 코드를 올린 뒤에 한 번 더 봐요." } });
}
/** 각도 맞추기의 자리: 날개 나사가 든 조각은 나사를 끝까지 조인 뒤에 닫는다. 코드를 미뤘으면 그 닫기도 함께 기다린다(각도 맞추기 → 나사 다 조이기 → 닫기) */
function closeAfterAlign(housing: GuideStep[], align: GuideStep): void {
  const loose = new Set(housing.filter(leavesLoose).map((s) => s.regionId)), from = housing.findIndex((s) => loose.has(s.regionId) && s.views?.some((v) => v.do === "close"));
  const wait = housing.filter((s, i) => { const holds = (x: GuideStep | undefined, k: number) => !!x && k >= from && loose.has(x.regionId) && !!x.views?.some((v) => v.do === "close" || v.do === "join"); return from >= 0 && (holds(s, i) || (s.id === "check:before-close" && holds(housing[i + 1], i + 1))); });
  for (const s of wait) { housing.splice(housing.indexOf(s), 1); s.needsCode = true; }
  const open = wait.filter((s) => s.views?.some((v) => v.do === "close")).map((s) => s.regionId!); if (open.length) align.views = align.views!.map((v) => ({ ...v, open }));
  housing.push(align, ...wait);
}
/** 다 만든 뒤 움직이는 조각의 각도를 본다. 코드를 미뤘다면 이때 나사를 끝까지 조인다 */
function alignStep(project: P): GuideStep | null {
  const list = hornedServos(project); if (!list.length) return null;
  const l = bodyLayout(project)!, names = [...new Set(list.map((p) => project.housing!.regions.find((r) => r.id === l.carries.get(p.ref)!.region)?.name ?? "움직이는 조각"))].join("·");
  const lines = [`전원을 꽂고 서보가 가만히 설 때까지 기다려요. ${josa(names, "이가")} 곧은지 앞에서 봐요.`, "비뚤어진 곳이 있으면 전원을 뽑아요. 그 날개의 나사를 풀어 빼고, 곧게 다시 끼워요.", "전원을 뽑은 채로 날개 나사를 모두 끝까지 조여요."];
  return step({ id: "servo:align", kind: "check", phase: "body", origin: "housing", horn: "align", needsCode: true, views: [{ do: "whole", plug: true }, { do: "whole", horns: true }, { do: "whole", horns: true, screws: 1 }], title: "각도 맞추기", action: lines[0], lines, parts: servoParts(list), tools: ["드라이버"], minutes: 5, doneLook: "쉬는 동안 비뚤어진 곳이 없어요.", mistake: "전원이 꽂힌 채로 손으로 돌리지 않아요." });
}
function housingSteps(project: P, jobs: PrintJob[], hasElectronics: boolean, printWhere: GuideStep["where"], guideBody: GuideStep[] = [], leads: Map<string, LooseLead[]> = new Map()): GuideStep[] {
  // 대장이 직접 만든 모양: 조립 단계도 그 조각에서 낸다. 직접 만들지 않은 부위(천·기성품)의 단계는 그 뒤에 잇는다
  const own = project.bodyDesign;
  if (own) {
    const all = project.housing?.regions ?? [], rest = all.filter((r) => !madeByShape(project, r) && !r.prepared && r.method !== "none"), after = rest.length ? housingSteps({ ...project, bodyDesign: undefined, housing: { ...project.housing!, regions: rest } }, [], hasElectronics, printWhere, guideBody, leads) : [];
    const collect = jobs.length ? [step({ id: "print:collect", kind: "print_collect", origin: "housing", needs: "print", where: printWhere, title: "출력물 떼기", action: "출력물을 떼고, 거친 끝을 니퍼로 다듬어요.", parts: jobs.map((j) => part(j.regionId, j.name)), tools: ["니퍼"], minutes: 10, doneLook: `${pieceCount(jobs)}조각이 다 있어요.`, mistake: "뜨거울 때 떼면 휘어요.", safety: [{ domain: "heat", line: SAFETY_LINE.printCollect }] })] : [];
    const labels = new Map((project.assembly?.parts ?? []).map((p) => [p.ref, p.label] as const));
    return [...collect, ...shapeSteps(own, (ref) => labels.get(ref)).steps.map((s) => step({ ...s, phase: "body", ...(jobs.length ? { needs: "print" as const } : {}) })), ...after];
  }
  const plan = project.housing;
  if (!plan?.regions.length) return [];
  const out: GuideStep[] = [];
  const printed = new Set(jobs.map((j) => j.regionId));
  const order = [...plan.assemblyOrder.map((id) => plan.regions.find((r) => r.id === id)).filter((r): r is HousingRegion => !!r), ...plan.regions.filter((r) => !plan.assemblyOrder.includes(r.id))];
  const todo = order.filter((r) => !r.prepared && r.method !== "none");
  if (!todo.length) return [];
  // 부위 id나 "base" 같은 안쪽 이름은 사람에게 보이지 않는다
  const nameOf = (id: string) => (id === "internal" ? "안쪽 부품" : plan.regions.find((r) => r.id === id)?.name ?? (id === "base" ? (plan.regions.find((r) => /바닥|밑판|받침/.test(r.name))?.name ?? "바닥") : /^[\x00-\x7f]+$/.test(id) ? "몸체" : id));
  if (jobs.length) out.push(step({
    id: "print:collect", kind: "print_collect", origin: "housing", needs: "print", where: printWhere, title: "출력물 떼기",
    action: "출력물을 떼고, 거친 끝을 니퍼로 다듬어요.", parts: jobs.map((j) => part(j.regionId, j.name)), tools: ["니퍼"], minutes: 10,
    doneLook: `${pieceCount(jobs)}조각이 다 있어요.`, mistake: "뜨거울 때 떼면 휘어요.",
    safety: [{ domain: "heat", line: SAFETY_LINE.printCollect }]
  }));
  const last = todo[todo.length - 1];
  const byGuide = coveredRegions(project, guideBody), mounts = hasElectronics ? leftoverMounts(project, todo.filter((x) => !x.easy?.length && !byGuide.has(x.id))) : new Map<string, Inner[]>();
  const moving = hasElectronics && !guideBody.length && todo.every((x) => !x.easy?.length) ? movingParts(project, todo) : null; let back = !moving;
  const rewire = () => { if (back) return; back = true; out.push(moveIn(moving!, moving!.loose.some((n) => n.kind === "display") ? "화면이 아까처럼 켜져요." : "보드 불이 아까처럼 켜져요.", layout, leads, nameOf)); };
  /** 설명이 첫 문장과 같은 일을 되풀이할 뿐이면 한 번만 말한다 */
  const sameWork = (detail: string, inner: ReturnType<typeof joinTargets> | null) => (inner?.names.length ?? 0) > 1 && !inner!.horn && /테이프/.test(detail) && !/\d/.test(detail);
  /** 한 부위의 두 쪽을 맞대어 닫는 이음 */
  const halves = (detail: string) => (/앞\s?뒤|앞판|뒤판|뒷판/.test(detail) ? "앞쪽과 뒤쪽을" : /위\s?아래|윗|아랫/.test(detail) ? "위쪽과 아래쪽을" : "두 쪽을");
  /** 맞대어 닫는 일은 첫 문장이 말했다: 설명에서는 나사의 크기와 수만 덧붙인다 */
  const screwCount = (join: HousingRegion["join"][number]) => { const m = join.method === "screw" && join.to !== "internal" ? /(M\d\S*\s+)?(태핑\s+)?나사\s*\d+개/.exec(join.detail ?? "") : null; return m ? `${josa(m[0].trim(), "을를")} 써요.` : null; };
  const joinLine = (region: HousingRegion, join: HousingRegion["join"][number], inner: ReturnType<typeof joinTargets> | null) => (join.to === region.id ? `${region.name}의 ${halves(join.detail ?? "")} 맞대고 ${CLOSE_KO[join.method] ?? (knownJoin(join.method) ? "닫아요" : joinKo(join.method))}.` : inner?.horn ? `${josa(region.name, "을를")} ${inner.names.join(", ")}의 흰 날개에 ${joinKo(join.method)}.` : inner?.names.length ? `${josa(inner.names.join(", "), "을를")} ${region.name} 안쪽 제자리에 ${joinKo(join.method)}.` : join.to === "internal" ? `${josa(region.name, "을를")} 안쪽 부품에 ${joinKo(join.method)}.` : `${josa(region.name, "을를")} ${nameOf(join.to)}에 ${joinKo(join.method)}.`);
  const layout = bodyLayout(project), made = bodyShape(project as LocalProject), whole = project as LocalProject;
  // 한 덩어리로 나오는 부위에서는 앞쪽·뒤쪽 조각을 말하지 않는다
  for (const p of layout?.parts.values() ?? []) { const r = plan.regions.find((x) => x.id === p.region)!; if (!halvesOf(whole, layout, r)) delete p.half; }
  if (layout) settle(project, layout, made);
  if (moving) { const c = centerStep(project, layout); if (c) out.push(c); out.push(moveOut(moving)); }
  /** 파일에 낸 나사 구멍이 없는 이음은 나사라고 하지 않는다: 양면테이프로 붙인다 */
  const taped = { tools: ["양면테이프"], mistake: "붙이기 전에 먼저 대 봐요." };
  // 옮겨 꽂을 선이 있으면 모든 부위의 부품을 먼저 고정하고(1), 선을 다시 꽂은 뒤(2), 닫고 잇는다(3). 닫은 뒤에는 손이 안 들어가고, 고정하지 않은 부품에는 선을 꽂을 수 없다
  for (const pass of moving ? (["inside", "outside"] as const) : (["all"] as const)) {
  if (pass === "outside") rewire();
  todo.forEach((region) => {
    const common = { origin: "housing" as const, regionId: region.id, parts: [part(region.id, region.name)], ...(printed.has(region.id) ? { needs: "print" as const } : {}) };
    if (region.easy?.length) {
      const lines = region.easy.map(clean);
      out.push(step({ ...common, id: `housing:${slug(region.id)}`, kind: region === last && todo.length > 1 ? "close" : "housing", title: `${region.name} 달기`, action: lines[0], lines, tools: [...new Set(region.join.flatMap((j) => JOIN_TOOLS[j.method] ?? []))], minutes: lines.length * 2, doneLook: lines[lines.length - 1], mistake: region.join.some((j) => IRREVERSIBLE.has(j.method)) ? "붙이기 전에 먼저 대 봐요." : "힘으로 누르지 마요." }));
      return;
    }
    const sticky = region.join.some((j) => IRREVERSIBLE.has(j.method)), rankOf = (j: HousingRegion["join"][number]) => (j.to === "internal" ? (joinTargets(project, region, j).horn ? 1 : 0) : j.to === region.id ? 2 : 3);
    const fits = region.join.filter((j) => j.to === "internal").map((j) => joinTargets(project, region, j)).filter((f) => !f.horn), fitNames = [...new Set(fits.flatMap((f) => f.names))];
    /** 손에 든 부품 하나를 어디에 어느 쪽으로: 대 보기와 붙이기가 같은 말을 쓴다 */
    const spot = (p: BodyPart, covered = true): { at: string; look: string } => {
      const port = (project.productForm?.features ?? []).find((f) => f.linkedRef === p.ref && f.kind === "port"), sign = frontSign(project, region), front = sign && !sign.startsWith("'") ? `(${sign} 쪽)` : "", board = ["board", "stick"].includes(p.kind);
      const usb = board ? (port ? `USB 단자가 ${josa(holeName(port.name), "을를")} 봐요.` : `USB 단자가 앞${front}을 봐요.`) : "";
      const at = p.pose === "wall" ? `${region.name}의 ${layout!.placeWord(p).replace(/ (앞|뒤)$/, "")} 벽` : p.window ? `${region.name} 안쪽` : p.over ? `${region.name}의 ${layout!.placeWord(p)}, ${covered ? "덮은 " : ""}무게추 위` : `${region.name}의 ${layout!.placeWord(p)} 바닥`;
      return { at, look: p.pose === "wall" ? `쇠 뚜껑이 있는 면이 벽을, 선이 꽂힌 핀이 안쪽을 봐요. ${usb}` : p.pose === "up" ? `핀이 위로 오게 뒤집어요. ${usb}` : board ? usb : p.kind === "jack" && port ? `둥근 구멍이 ${josa(holeName(port.name), "을를")} 봐요.` : p.kind === "driver" ? "나사 단자가 앞, 서보 꽂는 핀이 뒤로 가요." : p.kind === "breadboard" ? "구멍이 위를 봐요." : p.window ? `앞면이 '${p.window.name}' 구멍으로 보이게 맞춰요.` : "" };
    };
    const byFloor = (list: BodyPart[]) => [...list].sort((a, b) => Number(b.kind === "breadboard") - Number(a.kind === "breadboard") || b.box.max[0] - a.box.max[0]);
    if (pass !== "outside" && (sticky || region === todo[0])) {
      const list = byFloor([...new Set(fits.flatMap((f) => f.refs.map((x) => x.ref)))].map((r) => layout?.parts.get(r)).filter((p): p is BodyPart => !!p && p.region === region.id && !p.shaft)), heavy = fitNames.includes("무게추"), each = list.length === fits.flatMap((f) => f.refs).length && list.length + Number(heavy) > 1;
      const lines = each ? [...(heavy ? [`${moving ? "선을 이은 채로 회로를 옆에 둬요. " : ""}먼저 무게추를 ${region.name} 바닥 가운데에 그냥 놓아 봐요.`] : []), ...list.map((p, i) => { const w = spot(p, false); return `${!heavy && !i && moving ? "선을 이은 채로 옮겨요. " : ""}${josa(p.name, "을를")} ${w.at}에 대 봐요. ${w.look}`.trim(); })] : null;
      out.push(step({
        ...common, id: `housing:${slug(region.id)}:fit`, kind: "housing", title: fitNames.length ? `${region.name} 안에 부품 대 보기` : `${region.name} 대 보기`,
        action: lines?.[0] ?? (fitNames.length ? `${josa(fitNames.join(", "), "을를")} ${region.name} 안에 붙이지 말고 대 봐요.` : region === todo[0] && hasElectronics ? `회로를 ${region.name} 안에 그냥 올려 봐요.` : `${josa(region.name, "을를")} 자리에 그냥 대 봐요.`), minutes: 3, ...(lines ? { lines } : {}),
        ...(fitNames.length ? { parts: [...common.parts, ...fits.flatMap((f) => f.refs)] } : {}), views: each ? [...(heavy ? [{ do: "fit" as const, weight: true as const }] : []), ...list.map((p, i): BodyView => ({ do: "fit", refs: [p.ref], seen: list.slice(0, i).map((x) => x.ref), ...(heavy ? { weight: true } : {}) }))] : [{ do: "fit", refs: fits.flatMap((f) => f.refs.map((x) => x.ref)), ...(heavy ? { weight: true as const } : {}) }],
        doneLook: "누르지 않아도 다 들어가요.", mistake: each ? "아직 붙이지 않아요. 안 맞으면 힘주지 마요." : "안 맞으면 힘주지 마요."
      }));
    }
    // 안에 넣는 것을 먼저 고정하고, 그다음 다른 부위와 붙인다. 두 부위가 서로를 적은 같은 이음은 나중에 오는 부위에서 한 번만 한다
    const joins = region.join.map((join, k) => ({ join, k })).filter(({ join }) => { const other = todo.find((r) => r.id === join.to); return !(other && other !== region && todo.indexOf(other) > todo.indexOf(region) && other.join.some((j) => j.to === region.id && j.method === join.method)); }).sort((a, b) => rankOf(a.join) - rankOf(b.join));
    const extra = mounts.get(region.id) ?? [], pieces = piecesOf(project, region), split = pieces.length > 1 && pieces.every((p) => p.horn), halves2 = halvesOf(whole, layout, region), file = made?.regions.get(region.id), ours = madeHere(whole, region);
    /** 이 서보의 귀를 고정할 나사 구멍이 파일에 있는가. 파일을 달그락이 만들지 않았으면 계획의 말을 따른다 */
    const eared = (ref: string) => !ours || !!file?.ears.has(ref);
    /** 부품이 들어가는 조각의 이름: "몸통 뒤쪽 조각", "오른팔 위쪽" */
    const windowed = !!halves2 && halves2[0] === "back" && (project.productForm?.features ?? []).some((f) => f.facing === "front" && f.linkedRef && layout?.parts.get(f.linkedRef)?.region === region.id); let told = false;
    const intoOf = (p: BodyPart) => pieces.find((x) => x.joint?.servo.ref === p.ref)?.joint?.stay ?? (p.half ? `${region.name} ${HALF_WORD[p.half]}${!told && windowed && p.half === "back" && (told = true) ? "(창 구멍이 없는 쪽)" : ""}` : region.name);
    const known = (ref: string) => layout?.parts.get(ref);
    /** 서보를 넣는 줄: 흰 날개와 선이 어느 쪽을 보는지까지 */
    const servoLine = (p: BodyPart, name: string) => `${josa(name, "을를")} ${file?.kind === "blocks" ? `${layout!.sideWord(p.shaft!, p).replace(/ 쪽$/, "쪽")}에서 ` : ""}${intoOf(p)}에 넣어요. 흰 날개는 ${layout!.sideWord(p.shaft!, p)}, ${p.drop ? `선은 ${toward(layout!.sideWord({ axis: p.shaft!.axis, sign: -p.shaft!.sign as 1 | -1 }, p))} 빼요` : `선이 나오는 쪽은 ${toward(layout!.sideWord(p.lead!, p))} 가요`}.`;
    /** 서보를 넣기 전에: 조각을 어떻게 놓고, 서보가 들어갈 자리가 어디인지 */
    const seatsFirst = (list: BodyPart[], lines: string[], views: BodyView[]) => {
      const seen = list.filter((p) => file?.kind === "halves" && file.ears.has(p.ref) && p.half); if (!seen.length || !seen.every((p) => p.half === seen[0].half)) return;
      lines.push(`${intoOf(seen[0])}을 열린 쪽이 나를 보게 놓아요. 네모 구멍 옆에 작은 기둥이 두 개씩 선 곳이 서보 자리예요.`); views.push({ do: "seats", refs: seen.map((p) => p.ref) });
    };
    const intoSeat = (p: BodyPart) => (file?.kind === "halves" && file.ears.has(p.ref) ? " 양쪽 귀가 기둥에 닿을 때까지 밀어요." : "");
    const earLine = (n: number) => `${n > 1 ? "서보마다 " : ""}양쪽 귀의 구멍에 작은 나사를 하나씩, 모두 ${n * 2}개 조여요.`;
    /** 서보를 고정하는 줄: 귀의 나사 구멍이 있는 것은 나사로, 없는 것은 양면테이프로 */
    const fasten = (list: Array<{ ref: string; name: string }>, lines: string[], views: BodyView[]) => {
      const yes = list.filter((n) => eared(n.ref)), no = list.filter((n) => !eared(n.ref));
      if (yes.length) { lines.push(yes.length < list.length ? `${josa(yes.map((n) => n.name).join(", "), "은는")} ${earLine(yes.length)}` : earLine(yes.length)); views.push({ do: "screw", refs: yes.map((n) => n.ref), screws: yes.length * 2 }); }
      for (const n of no) { lines.push(file?.kind === "blocks" ? `${josa(n.name, "을를")} 끝까지 밀어 넣어요. 헐거우면 옆면에 양면테이프를 한 겹 붙여요.` : `${josa(n.name, "을를")} 제자리에 두고, 닿는 면을 양면테이프로 붙여요.`); views.push({ do: "tape", refs: [n.ref] }); }
      return { tools: [...(yes.length ? ["드라이버"] : []), ...(no.length ? ["양면테이프"] : [])], mistake: yes.length ? "서보 봉지에 든 작은 나사를 써요. 너무 세게 조이면 갈라져요." : "축이 눌리지 않게 몸통을 잡아요." };
    };
    const mount = () => {
      for (const servo of [true, false]) {
        const list = extra.filter((n) => (n.kind === "servo") === servo); if (!list.length) continue;
        const names = list.map((n) => n.name), placed = list.map((n) => known(n.ref)), window = (project.productForm?.features ?? []).filter((f) => f.facing !== "back" && f.kind !== "port" && list.some((n) => n.ref === f.linkedRef));
        const where = split ? pieces.find((p) => p.joint?.servo.ref === list[0].ref)?.joint?.stay ?? region.name : region.name;
        const lines: string[] = [], views: BodyView[] = [];
        if (placed.every((p) => !!p)) {
          if (servo) seatsFirst(placed as BodyPart[], lines, views);
          for (const [i, p] of placed.entries()) {
            const win = p!.window;
            lines.push(servo ? servoLine(p!, names[i]) + intoSeat(p!) : win ? `${josa(names[i], "을를")} ${intoOf(p!)} 안쪽에 대요. 앞면이 '${win.name}' 구멍으로 보이${p!.pins ? `고, 핀은 ${toward(layout!.sideWord(p!.pins))} 가요` : "게 맞춰요"}.` : `${josa(names[i], "을를")} ${intoOf(p!)}의 ${layout!.placeWord(p!)}에 대요.`); views.push({ do: "mount", refs: [p!.ref] });
            if (!servo) { lines.push(`양면테이프로 붙여요.${win ? " 앞면을 가리지 않게 가장자리에만 붙여요." : ""}`); views.push({ do: "tape", refs: [p!.ref] }); }
          }
          if (servo) fasten(list, lines, views);
        } else if (window.length) lines.push(`${josa(names.join(", "), "을를")} ${where} 안쪽 제자리에 양면테이프로 붙여요.`, `${window.map((f) => `'${f.name}'`).join(", ")} 구멍으로 앞면이 보이게 맞춰요.`);
        out.push(step({ ...common, id: `housing:${slug(region.id)}:mount:${servo ? "servo" : "part"}`, kind: "housing", title: `${where}에 ${names.length > 1 ? (servo ? `서보 ${names.length}개` : "부품") : names[0]} 고정`, parts: [...common.parts, ...list.map((n) => part(n.ref, n.name))],
          action: lines[0] ?? `${josa(names.join(", "), "을를")} ${where === region.name ? `${where} 안쪽 제자리에` : `${where} 안에`} ${servo && list.every((n) => eared(n.ref)) ? "나사로 고정해요" : "양면테이프로 붙여요"}.`,
          ...(lines.length > 1 ? { lines } : {}), ...(views.length ? { views } : {}),
          ...(servo ? fasten(list, [], []) : taped), minutes: 4, doneLook: "흔들어도 안 움직여요." }));
      }
    };
    /** 날개에 다는 줄: 어느 쪽에서 끼우고 어떤 모습으로 맞추는지 */
    const hornLines = (name: string, ref: string, servoName: string, detail: string): { lines: string[]; views: BodyView[] } | null => {
      const p = known(ref); if (!p?.shaft) return null;
      const from = p.shaft.axis === 2 ? (p.shaft.sign > 0 ? "위에서" : "아래에서") : p.shaft.axis === 0 ? "바깥쪽에서" : `${layout!.sideWord(p.shaft)}에서`, sign = frontSign(project, region), home = todo.find((r) => r.id === p.region), other = home ? frontSign(project, home) : null;
      const what = halves2 && !split ? `${region.name} ${HALF_WORD[halves2[0]]}` : name;
      const pose = split ? (p.shaft.axis === 2 ? "위쪽과 한 줄로 곧게 맞춰요." : "팔을 아래로 곧게 내린 모습으로 맞춰요.".replace(/^팔/, /팔/.test(name) ? "팔" : "끝")) : halves2?.[0] === "back" ? `열린 쪽이 앞${other ? `(${other} 쪽)` : ""}이에요.` : sign ? `${josa(sign, "이가")} 앞을 보게 맞춰요.` : "앞쪽끼리 맞춰요.";
      const own = /\d+\s*개/.test(detail) ? detailLine(detail) : `서보 봉지의 가장 작은 나사 1개를 ${p.shaft.axis === 0 ? "바깥에서" : split ? (file ? "아래쪽 끝의 구멍으로" : "아래쪽 조각 안쪽에서") : `${region.name} 안쪽에서`} 날개 가운데에 조여요.`;
      // 날개를 끼우는 홈과 나사 구멍은 파일에 있을 때만 말한다
      if (ours && !file?.horns.has(ref)) return { lines: [`${servoName}의 흰 날개 윗면에 양면테이프를 붙여요.`, `${josa(what, "을를")} ${from} 흰 날개에 대고 눌러요. ${pose}`], views: [{ do: "attach", refs: [ref] }, { do: "fix", refs: [ref], tape: true }] };
      return { lines: [`${josa(what, "을를")} ${from} ${servoName}의 흰 날개에 끼워요. ${pose}`, own], views: [{ do: "attach", refs: [ref] }, { do: "fix", refs: [ref], ...(/\d+\s*개/.test(detail) ? {} : { screws: 1 }) }] };
    };
    const HORN_SLIP = "조립한 뒤에는 손으로 돌리지 않아요. 맞춰 둔 각도가 틀어져요.", HORN_DONE = "살짝 당겨도 안 빠져요.";
    /** 코드를 아직 올리지 않았으면 나사를 반만 조인다: 올린 뒤에 각도를 보고 조인다 */
    const half = (h: { action?: string; lines?: string[] }): Pick<GuideStep, "later"> => (h.lines && h.lines.length > 1 ? { later: { lines: h.lines.map((l, i) => (i === h.lines!.length - 1 && /조여요/.test(l) ? l.replace(/조여요\.?$/, "반쯤만 조여요. 코드를 올린 뒤 각도를 맞추고 끝까지 조여요.") : l)) } } : {});
    const hornTools = (ref: string) => (ours && !file?.horns.has(ref) && known(ref)?.shaft ? ["양면테이프"] : ["드라이버"]);
    const hornStep = (name: string, servo: { ref: string; name: string }, detail = "") => { const h = hornLines(name, servo.ref, servo.name, detail); return h ? { action: h.lines[0], ...h } : {}; };
    let mountedExtra = false;
    joins.forEach(({ join, k }, at) => {
      if (join.to === region.id && layout?.split(region) && !halves2) return;
      const inner = join.to === "internal" ? joinTargets(project, region, join) : null, inside = join.to === "internal" && !inner?.horn;
      if (pass === "inside" && !inside) return;
      if (pass === "outside" && inside) { return; }
      const closing = region === last && at === joins.length - 1 && todo.length > 1, self = join.to === region.id;
      if (pass === "all" && !mountedExtra && !inside) { mountedExtra = true; mount(); }
      if (closing && hasElectronics) out.push(step({
        id: "check:before-close", kind: "check", origin: "tests", title: "덮기 전 확인", action: "덮기 전에 전원을 한 번 더 넣어 봐요.", minutes: 2, ...(layout && moving ? { lines: ["덮기 전에 전원을 한 번 더 넣어 봐요.", "다 봤으면 전원을 다시 빼요."], regionId: region.id, views: [{ do: "power" as const }, { do: "power" as const, off: true as const }] } : {}),
        check: { how: "power_on", meter: null, probes: [], expect: "아까처럼 켜져요.", ifNot: "빠진 선을 찾아요. 덮지 마요.", guards: [] },
        doneLook: "아까처럼 켜져요.", later: { doneLook: "보드의 작은 불이 켜져요. 화면은 코드를 올린 뒤에 켜져요." }, mistake: "덮은 뒤에는 안쪽에 손이 안 닿아요.", ...(common.needs ? { needs: common.needs } : {})
      }));
      if (inner?.horn && split && join.method === "screw") {
        // 떨어진 조각마다 다는 서보가 다르다: 왼팔은 왼 어깨 서보에, 오른팔은 오른 어깨 서보에
        for (const p of pieces) if (p.joint) out.push(step({ ...common, id: `housing:${slug(region.id)}:joint:${p.shapes[0]}`, kind: "housing", title: `${p.joint.name} 달기`, action: `${josa(p.joint.name, "을를")} ${p.joint.servo.name}의 흰 날개에 나사로 고정해요.`, ...hornStep(p.joint.name, p.joint.servo, join.detail), ...half(hornStep(p.joint.name, p.joint.servo, join.detail)), parts: [...common.parts, part(p.joint.servo.ref, p.joint.servo.name)], shapes: [p.joint.shape], tools: hornTools(p.joint.servo.ref), minutes: 4, doneLook: HORN_DONE, mistake: HORN_SLIP }));
        pieces.forEach((p, i) => out.push(step({ ...common, id: `housing:${slug(region.id)}:join:${k + 1}${i ? `:${i + 1}` : ""}`, kind: closing && i === pieces.length - 1 ? "close" : "housing", title: `${p.name} 달기`, action: `${josa(p.name, "을를")} ${p.horn!.name}의 흰 날개에 나사로 고정해요.`, ...hornStep(p.name, p.horn!, join.detail), ...half(hornStep(p.name, p.horn!, join.detail)), parts: [...common.parts, part(p.horn!.ref, p.horn!.name)], shapes: p.shapes, tools: hornTools(p.horn!.ref), minutes: 4, doneLook: HORN_DONE, mistake: HORN_SLIP })));
        return;
      }
      const rich = ((): { lines: string[]; views: BodyView[]; mistake?: string; tools?: string[] } | null => {
        if (!layout) return null;
        const n = /나사\s*(\d+)개/.exec(join.detail ?? "")?.[1], bolt = join.method === "screw" ? `${screwCount(join)?.replace(/ 써요\.$/, "") ?? "나사를"} ${ours ? "출력물에 난 구멍에" : "제 구멍에"} 넣고 조여요.` : "";
        if (inner?.horn) { const h = inner.refs.length === 1 ? hornLines(region.name, inner.refs[0].ref, inner.refs[0].name, join.detail ?? "") : null; return h ? { ...h, mistake: HORN_SLIP, tools: hornTools(inner.refs[0].ref) } : null; }
        if (inner) {
          const list = inner.refs.map((x) => known(x.ref)).filter((p): p is BodyPart => !!p && p.region === region.id), weight = inner.names.includes("무게추");
          if (list.length !== inner.refs.length || !list.length) return null;
          const lines: string[] = [], views: BodyView[] = [];
          if (join.method === "screw" && list.every((p) => p.kind === "servo")) { seatsFirst(list, lines, views); for (const p of list) { lines.push(servoLine(p, p.name) + intoSeat(p)); views.push({ do: "mount", refs: [p.ref] }); } const how = fasten(list, lines, views); return { lines, views, ...how }; }
          if (join.method !== "tape") return null;
          if (weight) { lines.push(`무게추를 ${region.name} 바닥 가운데에 폼 양면테이프로 붙여요.`, "무게추 윗면을 폼 양면테이프로 빈틈없이 덮어요. 쇠가 보드 뒷면에 닿지 않게 하는 덮개예요."); views.push({ do: "mount", weight: true }, { do: "tape", weight: true }); }
          for (const p of byFloor(list)) { const w = spot(p); lines.push(`${josa(p.name, "을를")} ${w.at}에 붙여요.${w.look ? ` ${w.look}` : ""}${p.pose ? " 양면테이프는 쇠 뚜껑 위에만 붙이고, 단추는 덮지 않아요." : ""}`); views.push({ do: "mount", refs: [p.ref] }); }
          const hang = moving && region.id === layout.hub ? moving.loose.filter((n) => leads.get(n.ref)?.length) : [];
          if (hang.length) { lines.push(`${hang.map((n) => n.name).join("과 ").replace(/([가-힣])과 /g, (_x, c: string) => `${josa(c, "과와")} `)}에 꽂을 선 ${hang.reduce((n, x) => n + leads.get(x.ref)!.length, 0)}가닥은 통 밖으로 걸쳐 둬요. 다음에 쓸 거예요.`); views.push({ do: "loose", leads: hang.flatMap((n) => leads.get(n.ref)!) }); }
          return { lines, views, mistake: weight ? "덮개 테이프에 빈틈이 있으면 쇠가 보드에 닿아 합선이 나요." : "한 번 붙이면 떼기 어려워요. 대 본 자리에 그대로 붙여요." };
        }
        if (self && halves2) { const way = layout.way(region.id).filter((o) => o.in.length)[0]?.name, noScrew = !!bolt && ours && !file?.seamScrews.length; return { lines: [`${region.name}의 ${HALF_WORD[halves2[1]]}을 ${HALF_WORD[halves2[0]]}에 맞대요. ${way ? `선은 ${way}으로 빼고, ` : ""}사이에 선이 끼지 않게 봐요.`, ...(noScrew ? ["맞닿는 줄을 따라 양면테이프로 붙여요."] : bolt ? [bolt] : [`맞댄 뒤 ${CLOSE_KO[join.method] ?? (knownJoin(join.method) ? "닫아요" : joinKo(join.method))}.`])], views: [{ do: "close" }, { do: "bolt", ...(noScrew ? { tape: true as const } : n ? { screws: Number(n) } : {}) }], ...(noScrew ? taped : {}) }; }
        const other = todo.find((r) => r.id === join.to);
        if (other && other !== region && layout.box(region.id) && layout.box(other.id)) {
          const noScrew = !!bolt && ours && madeHere(whole, other) && !file?.joins.has(other.id), a = layout.box(region.id)!, b = layout.box(other.id)!, dz = a.min[2] + a.max[2] > b.min[2] + b.max[2], stacked = a.min[2] >= b.max[2] - 2 || b.min[2] >= a.max[2] - 2, mine = frontSign(project, region), theirs = frontSign(project, other);
          const face = mine ? ` ${josa(mine, "이가")} 앞${theirs ? `(${theirs} 쪽)` : ""}을 봐요.` : "";
          return { lines: [`${josa(region.name, "을를")} ${other.name}${stacked ? (dz ? " 위에 올려요" : " 아래에 대요") : "에 맞춰 대요"}.${face}`, noScrew ? "맞닿는 면에 양면테이프를 붙여 눌러요." : bolt || `${joinKo(join.method)}.`], views: [{ do: "join" }, { do: "bolt", ...(noScrew ? { tape: true as const } : n ? { screws: Number(n) } : {}) }], ...(noScrew ? taped : {}) };
        }
        return null;
      })();
      out.push(step({
        ...common, id: `housing:${slug(region.id)}:join:${k + 1}`, kind: closing ? "close" : "housing", title: inner?.horn ? `${region.name} 달기` : inner?.names.length ? `${region.name}에 ${inner.names.length > 1 && !/^서보 \d/.test(inner.title) ? "부품" : inner.title} 고정` : self ? `${region.name} 닫기` : closing ? `${region.name} 덮기` : `${region.name} 고정`,
        ...(inner?.names.length ? { parts: [...common.parts, ...inner.refs] } : {}),
        action: joinLine(region, join, inner), ...(join.detail && detailLine(join.detail) && !sameWork(join.detail, inner) ? { lines: [joinLine(region, join, inner), screwCount(join) ?? detailLine(join.detail)] } : {}),
        ...(rich ? { action: rich.lines[0], lines: rich.lines, views: rich.views } : {}),
        tools: rich?.tools ?? JOIN_TOOLS[join.method] ?? [], minutes: (JOIN_MINUTES[join.method] ?? 5),
        doneLook: inner?.horn && rich ? HORN_DONE : "흔들어도 안 움직여요.", ...(inner?.horn && rich ? half(rich) : {}),
        mistake: rich?.mistake ? rich.mistake : join.method === "screw" && /함께 오는|동봉/.test(join.detail ?? "") ? "서보 봉지에 작은 나사가 있는지 먼저 봐요. 너무 세게 조이면 갈라져요." : join.method === "screw" ? "너무 세게 조이면 갈라져요." : IRREVERSIBLE.has(join.method) ? "한 번 붙이면 못 옮겨요." : "똑바로 눌러요.",
        safety: join.method === "heat_insert" ? [{ domain: "heat", line: SAFETY_LINE.heatJoin }] : []
      }));
      if (join.method === "glue") out.push(step({
        ...common, id: `housing:${slug(region.id)}:dry:${k + 1}`, kind: "wait", track: "machine", title: "굳히기", action: "포장에 적힌 시간만큼 그대로 둬요.", minutes: 1, waitMinutes: null,
        doneLook: "밀어도 안 움직여요.", mistake: "덜 굳었을 때 만지면 틀어져요."
      }));
    });
    if (pass === "inside" || (pass === "all" && !mountedExtra)) mount();
    if (pass !== "inside" && !region.join.length && region !== todo[0]) out.push(step({ ...common, id: `housing:${slug(region.id)}:put`, kind: region === last ? "close" : "housing", title: `${region.name} 씌우기`, action: `${josa(region.name, "을를")} 제자리에 씌워요.`, minutes: 3, doneLook: "들뜨는 곳이 없어요.", mistake: "구멍 자리를 먼저 맞춰요." }));
  });
  }
  return out;
}

function tryoutStep(project: P, ctx: StepContext, needsPrint: boolean): GuideStep {
  const worn = ctx.domains.has("wearable") ? wornTry(project) : null;
  if (worn) return step({
    id: "tryout", kind: "tryout", origin: "tests", title: "써 보기", action: worn.lines[0], lines: worn.lines, minutes: 5,
    doneLook: worn.doneLook, mistake: "너무 꽉 조이면 저려요. 손가락 하나가 들어갈 만큼 느슨하게 차요.",
    safety: [{ domain: "wearable", line: SAFETY_LINE.wearable }], ...(needsPrint ? { needs: "print" as const } : {})
  });
  return step({
    id: "tryout", kind: "tryout", origin: "tests", title: "써 보기",
    // 손에 드는 물건인지는 모른다. 몸에 차는 것만 따로 말하고, 나머지는 쓰는 자리에서 써 본다(저울을 손에 들라고 하지 않는다)
    action: ctx.domains.has("wearable") ? "몸에 차고 5분 써 봐요." : "쓸 자리에 두고 5분 써 봐요.", minutes: 5,
    doneLook: "좋은 점 하나, 불편한 점 하나를 말할 수 있어요.", mistake: ctx.domains.has("wearable") ? "너무 꽉 조이면 저려요. 손가락 하나가 들어갈 만큼 느슨하게 차요." : "이상한 소리나 냄새가 나면 바로 꺼요.",
    safety: ctx.domains.has("wearable") ? [{ domain: "wearable", line: SAFETY_LINE.wearable }] : [], ...(needsPrint ? { needs: "print" as const } : {})
  });
}

/** 다음 버전: 바뀐 부품·바뀐 핀에 닿는 단계와 그것을 지키는 확인만 남긴다. 빠지는 예전 부품은 떼는 단계를 앞에 둔다 */
function changedOnly(electronics: GuideStep[], carry: CarryDiff): GuideStep[] {
  const pinOf = (p: GuidePin) => `${p.ref}.${p.pin}`;
  const touched = (s: GuideStep) => s.parts.some((p) => carry.changedRefs.has(p.ref)) || s.connections.some((c) => carry.changedPins.has(pinOf(c.from)) || carry.changedPins.has(pinOf(c.to)) || carry.changedRefs.has(c.from.ref) || carry.changedRefs.has(c.to.ref));
  const work = electronics.filter((s) => s.kind !== "check" && s.kind !== "wait" && touched(s));
  const ids = new Set(work.map((s) => s.id));
  const out: GuideStep[] = carry.removed.map((c) => step({
    id: `swap:off:${slug(c.ref)}`, kind: "place", origin: "circuit", title: `${c.valueOrModel.replace(/\s*\(.*$/, "").slice(0, 16)} 떼기`, action: `전원을 빼고 ${josa(c.valueOrModel, "을를")} 떼요.`, minutes: 5,
    doneLook: "예전 부품이 빠져 있어요.", mistake: "떼기 전에 선 자리를 사진으로 찍어 두세요."
  }));
  if (!work.length) return out;
  for (const s of electronics) {
    // 부품은 그대로이고 선만 바뀐 단계는 '꽂기'가 아니라 '선 다시 잇기'다
    if (ids.has(s.id)) { out.push(s.parts.length && !s.parts.some((p) => carry.changedRefs.has(p.ref)) ? { ...s, title: s.title.replace(/ 꽂기$/, " 선 다시 잇기") } : s); continue; }
    if (s.kind !== "check" || !s.check) continue;
    const guards = s.check.guards.filter((g) => ids.has(g));
    // 합선 확인과 전원 넣기는 무엇을 고쳤든 한 번 한다. 그 밖의 확인은 지키는 단계가 남아 있을 때만
    if (guards.length || s.id === "check:short" || s.id === "check:power-on") out.push({ ...s, check: { ...s.check, guards } });
  }
  return out;
}
/** 로드셀을 새로 달 때: 방향과 고정하는 곳, 넘기면 안 되는 무게 (lib/parts/loadcell.ts) */
function mountLoadCell(project: P, carry: CarryDiff): GuideStep[] {
  const cells = (project.build?.blueprint.components ?? []).filter((c) => carry.changedRefs.has(c.ref) && isLoadCell(c));
  return cells.map((c) => step({
    id: `mount:${slug(c.ref)}`, kind: "place", origin: "circuit", title: "로드셀 달기", action: "새 로드셀을 화살표가 아래를 보게, 양 끝만 고정해요.", minutes: 10,
    lines: mountLines(c), parts: [part(c.ref, c.valueOrModel.replace(/\s*\(.*$/, ""))], tools: ["드라이버"],
    doneLook: "가운데가 떠 있고, 눌렀다 놓으면 제자리로 와요.", mistake: "가운데가 바닥에 닿으면 무게가 틀려요."
  }));
}
const MEASURING = /로드셀|load ?cell|hx711|nau7802|저울/i;
/** 재는 부품이 바뀌었으면 코드를 올린 뒤에 다시 보정한다 */
function recalibrate(project: P, carry: CarryDiff): GuideStep[] {
  const components = project.build?.blueprint.components ?? [];
  const hit = [...components.filter((c) => carry.changedRefs.has(c.ref)), ...carry.removed].filter((c) => MEASURING.test(`${c.catalogId ?? ""} ${c.valueOrModel}`));
  if (!hit.length) return [];
  return [step({
    id: "check:recalibrate", kind: "check", origin: "tests", title: "다시 보정하기", action: "아래 '보정' 카드에서 [영점]을 누르고, 아는 무게를 올려 [맞추기]를 눌러요.", minutes: 10,
    lines: ["저울을 USB로 꽂고 아래 '보정' 카드에서 [저울 연결]을 눌러요.", "아무것도 올리지 않고 [영점]을 눌러요.", "무게를 아는 물건(예: 500ml 생수 약 500g)을 올리고, 그 무게를 적어 [맞추기]를 눌러요."],
    check: { how: "behavior", meter: null, probes: [], expect: "아는 무게를 올리면 그 값이 나와요.", ifNot: "값이 계속 흔들리면 선이 헐거운지 봐요.", guards: ["flash"] },
    doneLook: "아는 무게를 올리면 그 값이 나와요.", mistake: "예전 보정값은 맞지 않아요."
  })];
}

/** 달그락이 쓴 몸체 단계가 이미 다룬 하우징 부위(id). 동작의 대상·자리이거나, 단계 글에 부위 이름이 나온다 */
function coveredRegions(project: P, body: GuideStep[]): Set<string> {
  const out = new Set<string>();
  if (!body.length) return out;
  const regions = project.housing?.regions ?? [];
  const acts = (project.assembly?.steps ?? []).flatMap((s) => s.actions ?? []);
  const text = body.map((s) => `${s.title} ${s.action} ${(s.lines ?? []).join(" ")}`).join(" ");
  for (const r of regions) if (acts.some((a) => a.target === r.id || a.onto === r.id) || (r.name.length >= 2 && text.includes(r.name))) out.add(r.id);
  return out;
}

// ── 리눅스 컴퓨터 (lib/build-guide/computer.ts) ─────────────────────────────

const ROLE_KIND: Record<ComputerRole, GuideStep["kind"]> = { layout: "prepare", os_image: "flash", insert_card: "place", seat_board: "place", fan_cable: "place", close_lid: "close", power: "check", login: "check", setup: "flash", desktop: "check", signin: "check", verify: "check" };

/** 컴퓨터 조립의 한 단계. 글은 조립 가이드에 있으면 그것을, 없으면 기본 글을 쓴다 */
function computerStep(role: ComputerRole, plan: ComputerPlan, from: { title?: string; lines?: string[]; doneLook?: string; mistake?: string; ifNot?: string } = {}): GuideStep {
  const base = roleText(role, plan);
  const howto = howToFor(role, plan);
  // 따라 하기 카드가 있는 단계는 카드의 순서 하나만 보인다: 가이드의 글을 함께 두면 "비밀번호"와 "열쇠", 두 가지 순서가 나란히 나온다
  const own = role === "setup" || role === "desktop" || role === "signin" || role === "verify";
  if (howto) from = { ...from, lines: undefined, ...(own ? { doneLook: undefined, mistake: undefined } : {}), ...(role === "setup" && plan.helper ? { title: undefined } : {}) };
  // 랜선으로 잇는 설계인데 가이드가 와이파이를 보라고 하면 기본 글을 쓴다
  if (!plan.wifi) { const wrong = (t?: string) => !!t && /와이파이|wi-?fi/i.test(t); from = { ...from, ...(from.lines?.some(wrong) ? { lines: undefined } : {}), ...(wrong(from.doneLook) ? { doneLook: undefined } : {}), ...(wrong(from.mistake) ? { mistake: undefined } : {}), ...(wrong(from.ifNot) ? { ifNot: undefined } : {}) }; }
  let lines = from.lines?.length ? from.lines : base.lines;
  // 조립 가이드가 방열판을 빠뜨렸으면 보드를 얹기 전에 붙이는 줄을 넣는다(케이스에 막힌 뒤에는 붙이기 어렵다)
  if (role === "seat_board" && !lines?.some((l) => /방열판/.test(l))) lines = [...heatsinkLine(plan), ...(lines ?? [base.action])];
  const doneLook = from.doneLook || base.doneLook;
  const how: StepCheck["how"] | null = role === "power" ? "power_on" : role === "login" || role === "verify" ? "behavior" : null;
  return step({
    id: `pc:${role}`, kind: ROLE_KIND[role], origin: from.title ? "assembly" : own ? "tests" : "circuit", role,
    title: from.title || base.title, action: lines?.[0] ?? base.action, ...(lines && lines.length > 1 ? { lines } : {}),
    parts: partsFor(role, plan), minutes: Math.max(base.minutes, (lines?.length ?? 1) * 2), doneLook, mistake: from.mistake || base.mistake,
    ...(plan.helper && (role === "signin" || role === "verify") ? { live: "helper" as const } : {}),
    ...(howto ? { howto } : {}),
    ...(how ? { check: { how, meter: null, probes: [], expect: doneLook, ifNot: from.ifNot || (role === "power" ? "바로 뽑아요." : "본 것을 그대로 적어 주세요."), guards: [] } } : {})
  });
}

/**
 * 리눅스 컴퓨터의 단계. 조립 가이드가 있으면 그 순서를 따르고(책상 시험·몸체 조립으로 다시 섞지 않는다),
 * 빠진 일(운영체제 넣기·카드 꽂기·전원·들어가 보기·설정 넣기·동작 확인)을 제자리에 끼운다. 따라 하면 안 켜지는 순서만 바로잡는다.
 */
/** 방향 낱말. 그림은 보는 쪽에 따라 뒤·앞·왼쪽이 달라서, 글은 그림에 주황으로 짚은 자리로 말한다 */
const SIDE_WORD = /(?:뒤|앞|왼|오른)쪽|왼편|오른편|\((?:위|아래)\)/;
function matchPicture(role: ComputerRole, plan: ComputerPlan, lines: string[], seated: boolean): string[] {
  if (role === "insert_card") return seated && plan.hasCase
    ? ["케이스 옆의 홈으로 보드 밑면의 카드 자리를 찾아요. 그림에 주황으로 표시한 자리예요.", "카드의 금색 면이 위(보드 쪽)를 보게 해서 끝까지 밀어 넣어요."]
    : roleText("insert_card", plan).lines!;
  if (role === "seat_board" && lines.some((l) => SIDE_WORD.test(l))) return roleText("seat_board", plan).lines!;
  if (role === "fan_cable") { const base = roleText("fan_cable", plan).lines!; return lines.some((l) => SIDE_WORD.test(l)) ? base : lines.some((l) => /마개|보호 ?(덮개|캡)/.test(l)) ? fanLines(plan, lines) : [base[0], ...(plan.officialCase ? fanLines(plan, lines.map((l) => l.replace(/(?:케이스\s*)?뚜껑\s*(?:안쪽\s*)?(?:에 달린\s*)?팬/g, "팬 틀의 팬"))) : lines)]; }
  // 랜선·어댑터·콘센트를 한 문장에 몰아 적은 글은 한 줄에 하나씩으로 바꾼다
  // 세 조각 케이스: 팬 틀과 뚜껑 가운데 무엇을 먼저 끼우는지 그림과 같은 말로 한다
  if (role === "close_lid" && plan.officialCase && plan.hasFan) return roleText("close_lid", plan).lines!;
  if (role === "power" && lines[0] && /랜선/.test(lines[0]) && /어댑터/.test(lines[0])) return [...(roleText("power", plan).lines ?? [roleText("power", plan).action]), ...lines.slice(1)];
  if (role === "power") return lines.map((l) => l.replace(/(?:뒤|앞|왼|오른)쪽(?:의)?\s*(?=USB-?C|전원)/gi, "").replace(/USB-?C 단자/gi, "전원 단자(USB-C)"));
  return lines;
}

function computerSteps(project: P, ctx: StepContext, plan: ComputerPlan, notes: string[]): GuideStep[] {
  const blueprint = project.build!.blueprint;
  const refs = blueprint.components.map((c) => c.ref);
  const cardName = plan.parts.find((p) => p.kind === "storage")?.name;
  const named = (t: string) => plan.helper ? rename(t, /(?:달그락\s*)?터미널\s*도우미|달그락\s*도우미/g, HELPER_NAME) : t;
  const say = (t: string) => { const out = dropCaseColors(scrubRefs(polite(named(clean(t))), plan, refs)); return cardName ? out.replace(/(?:메모리|SD|마이크로\s*SD)\s*카드(?!\s*리더)/g, (m, at: number) => (/micro$/i.test(out.slice(0, at)) ? m : cardName)) : out; };
  // 선으로 잇는 부품(센서·모터)만 남긴 회로: 딸린 물건은 선 단계·합선 확인에 넣지 않는다
  const wiredSet = new Set([plan.unit.boardRef, ...plan.wiredRefs]);
  const wiredNets = blueprint.nets.map((n) => ({ ...n, members: n.members.filter((m) => wiredSet.has(m.split(".")[0])) })).filter((n) => new Set(n.members.map((m) => m.split(".")[0])).size > 1);
  const wiredProject = { ...project, build: { ...project.build!, blueprint: { ...blueprint, components: blueprint.components.filter((c) => wiredSet.has(c.ref)), nets: wiredNets } } } as P;
  const dropPower = (list: GuideStep[]) => list.filter((s) => s.id !== "check:power-on").map((s) => { const { phase: _p, ...rest } = s; return rest as GuideStep; });
  let out: GuideStep[] = [];
  const guide = project.assembly?.steps.length ? project.assembly : null;
  if (guide) {
    const todo = guide.steps.filter((s) => !s.prepared);
    const roles = todo.map((s) => roleOfGuideStep(s, plan));
    const isWiring = (s: (typeof todo)[number]) => s.wires.some((w) => w.from.split(".")[0] !== w.to.split(".")[0] && [w.from, w.to].some((e) => plan.wiredRefs.includes(e.split(".")[0]))) || s.place.some((r) => plan.wiredRefs.includes(r));
    const wiring = todo.filter((s, i) => !roles[i] && isWiring(s));
    const wiringSteps = wiring.length ? dropPower(electronicsFromAssembly({ ...wiredProject, assembly: { ...guide, parts: guide.parts.filter((p) => wiredSet.has(p.ref)), steps: wiring.map((s) => ({ ...s, place: s.place.filter((r) => wiredSet.has(r)) })) } } as P, ctx)) : [];
    let wiringPut = false;
    todo.forEach((s, i) => {
      const role = roles[i];
      if (!role && wiring.includes(s)) { if (!wiringPut) { out.push(...wiringSteps); wiringPut = true; } return; }
      const card = s.cards[0];
      const lines = (s.easy?.length ? s.easy : sentences(s.action)).map(say).filter(Boolean);
      const mistake = card ? say(troubleLine(clean(card.symptom), sentences(card.check)[0] ?? "")) : "";
      if (!role) {
        if (s.keep) { out.push(step({ id: `asm:${i + 1}`, kind: "place", origin: "assembly", keep: true, title: clean(s.title), action: clean(s.action), ...(s.easy?.length ? { lines: s.easy.map(clean) } : {}), minutes: Math.max(3, (s.easy?.length ?? 1) * 2), doneLook: clean(s.check), mistake })); return; }
        // 어느 일인지 모르는 단계는 달그락이 쓴 글 그대로 한 장으로 둔다
        out.push(step({ id: `asm:${i + 1}`, kind: "place", origin: "assembly", title: short(say(s.title)), action: lines[0] ?? say(s.action), ...(lines.length > 1 ? { lines } : {}), minutes: Math.max(3, lines.length * 2), doneLook: say(s.check) || "적힌 대로 됐어요.", mistake }));
        return;
      }
      if (s.keep) { out.push({ ...computerStep(role, plan), title: clean(s.title), action: clean(s.action), lines: s.easy?.length ? s.easy.map(clean) : undefined, doneLook: clean(s.check), mistake, keep: true }); return; }
      // 전원을 꽂는 단계의 제목이 "보드 꽂기"처럼 무엇을 꽂는지 말하지 않으면 바로 쓴다
      const title = role === "power" && !/전원|어댑터|아답터/.test(s.title) ? "" : short(say(s.title));
      const own = role === "power" && !/어댑터|아답터|전원|USB-?C/i.test(s.action) ? undefined : matchPicture(role, plan, lines, out.some((x) => x.role === "seat_board"));
      out.push(computerStep(role, plan, { title: title || undefined, lines: own, doneLook: say(s.check), mistake, ifNot: card ? sentences(say(card.ifNot))[0] : undefined }));
    });
  } else if (plan.wiredRefs.length) {
    out.push(...dropPower(electronicsFromCircuit(wiredProject, ctx)));
  }
  // 빠진 일을 제자리에 끼운다: 그 일보다 뒤에 올 첫 단계 앞
  const RANK: Record<ComputerRole, number> = { layout: 0, os_image: 1, insert_card: 2, seat_board: 3, fan_cable: 4, close_lid: 6, power: 7, login: 8, setup: 9, desktop: 9.2, signin: 9.4, verify: 10 };
  const need: ComputerRole[] = ["os_image", "insert_card", ...(!guide && plan.hasCase ? (["seat_board", ...(plan.hasFan ? ["fan_cable" as const] : []), "close_lid"] as ComputerRole[]) : []), "power", "login", "setup", ...(plan.helper ? (["desktop", "signin"] as ComputerRole[]) : [])];
  for (const role of need) {
    if (out.some((s) => s.role === role)) continue;
    const made = computerStep(role, plan);
    const at = out.findIndex((s) => (s.role ? RANK[s.role] : -1) > RANK[role]);
    if (at < 0) out.push(made); else out.splice(at, 0, made);
  }
  // 동작 확인: 달그락이 쓴 테스트 계획이 있으면 그것을, 없으면 껐다 켜 보기
  if (!out.some((s) => s.role === "verify")) {
    const tests = softwareSteps(project).filter((s) => s.id.startsWith("test:") || s.id === "check:camera").map((s) => ({ ...s, role: "verify" as const, title: say(s.title), action: say(s.action), ...(s.lines ? { lines: s.lines.map(say) } : {}) }));
    out.push(...(tests.length ? tests : [computerStep("verify", plan)]));
  }
  const fixed = fixComputerOrder(out);
  if (fixed.fixed.length) notes.push(`조립 가이드의 순서를 바로잡았어요: ${fixed.fixed.map((f) => f.message).join(" ")}`);
  out = fixed.steps;
  for (const s of out) if (s.role) delete s.phase;
  return [computerStep("layout", plan), ...out];
}

export type GeneratedSteps = { steps: GuideStep[]; source: "circuit" | "assembly" | "housing_only"; notes: string[] };

/** 켜 봐야 보이는 증상: 전원을 넣기 전의 배선 단계에서는 말하지 않는다 */
const POWERED_SIGN = /깜깜|까매|숫자|안 켜|켜져|꺼져|움직|안 바뀌|소리가|반응|떨려|떨어요/;
/** 설계에 적힌 동작들 (개발 메모는 뗀다) */
const behaviorsOf = (project: P) => sentences(plainBehavior(project.build?.blueprint.firmware?.behavior ?? "")).filter((b) => b.length > 4 && b.length <= 90).slice(0, 4);
/** 어댑터를 꽂은 채 USB를 꽂아도 되는가. 잭이 없거나 보드에 닿지 않으면 null */
export function usbWithAdapter(project: P): "ok" | "unplug" | null {
  const dc = jackPlug(project), b = project.build?.blueprint; if (!dc || !b) return null;
  const { isBoard } = namer(b.components), refOf = (m: string) => m.split(".")[0];
  const net = b.nets.find((n) => n.kind === "power" && n.members.some((m) => refOf(m) === dc.jack)); if (!net) return null;
  if (net.members.some((m) => isBoard(refOf(m)))) return "unplug";
  const viaDiode = net.members.filter((m) => partKind(project, refOf(m)) === "diode").some((m) => b.nets.some((n) => n !== net && n.members.some((x) => refOf(x) === refOf(m)) && n.members.some((x) => isBoard(refOf(x)))));
  return viaDiode ? "ok" : null;
}
/**
 * USB만 꽂았을 때 USB의 5V가 보드의 전원 핀(VIN·5V)을 거꾸로 지나 서보·모터의 줄까지 가는가. 가면 보드의 그 핀.
 * 보드의 USB 5V와 전원 핀은 보드 안에서 이어져 있다(보통 다이오드 하나를 거쳐). 컴퓨터 USB는 0.5A쯤이고 서보 하나가 힘을 쓰면 그것을 넘는다.
 * 잭의 +와 보드 사이에 다이오드가 있으면 거꾸로 가지 못한다.
 */
export function usbBackfeed(project: P): { pin: string; net: string } | null {
  if (usbWithAdapter(project) !== "unplug") return null;
  const b = project.build!.blueprint, { isBoard } = namer(b.components), refOf = (m: string) => m.split(".")[0], jack = jackPlug(project)!.jack;
  const net = b.nets.find((n) => n.kind === "power" && n.members.some((m) => refOf(m) === jack))!, pin = net.members.find((m) => isBoard(refOf(m)))!;
  const heavy = (m: string) => { const c = b.components.find((x) => x.ref === refOf(m)); return !!c && (["servo", "driver"].includes(partKind(project, c.ref)) || /서보|모터|펌프|히터|솔레노이드|네오픽셀|ws2812|servo|motor/i.test(`${c.type} ${c.valueOrModel}`)); };
  return net.members.some((m) => m !== pin && heavy(m)) ? { pin, net: net.name } : null;
}
const FEED_BRIEF = "움직이는 부품에서 손을 떼고, 다 올라가면 바로 USB를 뽑아요.";
const FEED_LINE = /'[^']+'에 꽂은 빨간 선을 빼 둬요/;
/** 단계 전부를 순서대로 만든다. 자리(session) 나누기는 sessions.ts가 한다 */
const WEAR = /차고|차요|찬 채|착용|팔에|팔을|팔뚝|손목|위팔|몸통에|몸에|머리에|허리에|발목/;
const CODE_TITLE = /^(첫 )?(코드|펌웨어) ?(올리기|업로드)$/;
/**
 * 써 보는 단계의 자리를 바로잡는다 (바깥 사람의 착용 기기: 전원·코드·밴드보다 먼저 "팔에 차고 시험해요"가 나왔고, '코드 올리기'가 두 번 있었다).
 *  - 선을 다 이은 뒤에 오는, 잇는 것도 놓는 것도 없는 단계는 써 보는 단계다: 전원을 넣고 코드를 올린 뒤로 보낸다.
 *  - 몸에 차는 물건에서 몸에 차고 하는 단계는 몸체(밴드)를 다 만든 뒤로 보낸다.
 *  - 달그락이 쓴 가이드에 '코드 올리기' 단계가 있으면 그것이 코드 단계다: 서버가 붙이는 '코드 올리기'를 또 붙이지 않는다.
 */
/** 코드는 '코드 올리기'에서 한 번 올린다: 그 뒤의 써 보는 단계가 "코드를 올리고, …"로 시작하면 그 말을 뗀다 */
const uploaded = (s: GuideStep): GuideStep => { const cut = (t: string) => t.replace(/^[^,.]*(코드|펌웨어)를 올리고,\s*/, ""); return { ...s, action: cut(s.action), ...(s.lines ? { lines: s.lines.map(cut) } : {}) }; };
export function orderUse(bench: GuideStep[], software: GuideStep[], wearable: boolean): { bench: GuideStep[]; software: GuideStep[]; afterSoftware: GuideStep[]; afterBody: GuideStep[] } {
  const own = bench.find((s) => s.origin === "assembly" && !s.keep && s.kind !== "flash" && CODE_TITLE.test(s.title.trim()));
  // 그 단계를 서버의 '코드 올리기' 자리(전원을 넣어 본 뒤)로 옮긴다. 할 일의 글은 서버 것을 쓴다(화면에 있는 단추의 이름은 서버가 안다): 올리기는 한 번, 선을 다 잇고 켜 본 다음이다
  if (own && software.some((s) => s.id === "flash")) { bench = bench.filter((s) => s !== own); software = software.map((s) => (s.id === "flash" ? { ...s, mistake: own.mistake || s.mistake } : s)); }
  const lastWork = bench.reduce((at, s, i) => (s.connections.length || (s.kind !== "check" && s.kind !== "flash" && s.parts.length) ? i : at), -1);
  const text = (s: GuideStep) => `${s.title} ${s.action} ${(s.lines ?? []).join(" ")}`;
  const isUse = (s: GuideStep, i: number) => s.origin === "assembly" && !s.keep && s.kind === "place" && !s.connections.length && !s.parts.length && i > lastWork && software.length > 0;
  const use = bench.filter(isUse);
  const afterBody = wearable ? use.filter((s) => WEAR.test(text(s))) : [];
  return { bench: bench.filter((s) => !use.includes(s)), software, afterSoftware: use.filter((s) => !afterBody.includes(s)).map(uploaded), afterBody };
}

/** 만들기 순서에 남은 문제: 전원·코드보다 먼저 써 보는 단계, 몸체보다 먼저 몸에 차는 단계, 두 번 나온 코드 올리기. 없으면 빈 목록 */
export function useOrderProblems(steps: GuideStep[], wearable: boolean): Array<{ code: "use_before_power" | "wear_before_body" | "duplicate_flash"; stepId: string }> {
  const out: Array<{ code: "use_before_power" | "wear_before_body" | "duplicate_flash"; stepId: string }> = [];
  const flashes = steps.filter((s) => s.kind === "flash" || CODE_TITLE.test(s.title.trim()));
  if (flashes.length > 1) out.push({ code: "duplicate_flash", stepId: flashes[1].id });
  const power = steps.findIndex((s) => s.id.startsWith("check:power-on")), lastBody = steps.reduce((at, s, i) => (s.phase === "body" ? i : at), -1);
  const lastWork = steps.reduce((at, s, i) => (s.connections.length ? i : at), -1);
  steps.forEach((s, i) => {
    if (s.origin !== "assembly" || s.kind !== "place" || s.connections.length || s.parts.length || i < lastWork) return;
    if (power >= 0 && i < power) out.push({ code: "use_before_power", stepId: s.id });
    else if (wearable && lastBody >= 0 && i < lastBody && s.phase !== "body" && WEAR.test(`${s.title} ${s.action} ${(s.lines ?? []).join(" ")}`)) out.push({ code: "wear_before_body", stepId: s.id });
  });
  return out;
}

export function generateSteps(project: P, jobs: PrintJob[], printWhere: "makerspace" | "home" | "service" | "none", practice = false): GeneratedSteps {
  return switchNotes(project as LocalProject, batteryPads(project, stepsOf(project, jobs, printWhere, practice)));
}
/** 전지 자리가 보드 뒷면에 있는 보드(부품 카드의 backPads): 앞면에서 찾지 않게 글에 뒷면이라고 적고, 극성을 BAT+ · BAT−로 부른다. 장치가 여럿이면 두 번 지나가도 한 번만 적힌다 */
function batteryPads(project: P, made: GeneratedSteps): GeneratedSteps {
  const cards = new Map((project.build?.blueprint.components ?? []).map((c) => [c.ref, findCard(c.catalogId)]));
  if (![...cards.values()].some((c) => c?.backPads)) return made;
  const name = (sign: string) => (sign === "-" ? "BAT−" : "BAT+");
  const say = (text: string) => text.replace(/(?<!뒷면)의 'BAT([+-]?)'/g, (_, x: string) => ` 뒷면의 '${name(x)}'`).replace(/→ BAT(?![+−])(-?)/g, (_, x: string) => `→ 뒷면 ${name(x)}`)
    .replace(/^BAT(?![+−])(-?)(?=, [+-]극)/, (_, x: string) => name(x)).replace(/(?<!뒷면 )BAT와 GND/g, "뒷면 BAT+와 GND");
  const onPad = (p: GuidePin) => !!backPadOf(cards.get(p.ref), p.pin);
  return { ...made, steps: made.steps.map((s) => (!s.keep && (s.connections.some((c) => onPad(c.from) || onPad(c.to)) || s.check?.probes.some((x) => onPad(x.a) || onPad(x.b))) ? { ...s, action: say(s.action), mistake: say(s.mistake), ...(s.lines ? { lines: s.lines.map(say) } : {}) } : s)) };
}
function stepsOf(project: P, jobs: PrintJob[], printWhere: "makerspace" | "home" | "service" | "none", practice: boolean): GeneratedSteps {
  const devices = perDevice(project);
  if (devices) return deviceSteps(project, devices, jobs, printWhere);
  const ctx = contextOf(project);
  if (practice) ctx.practice = true;
  const notes: string[] = [];
  const blueprint = project.build?.blueprint;
  // 리눅스 컴퓨터: 선을 잇는 회로가 아니라 카드·케이스·전원·설정의 순서다
  const plan = computerPlan(project);
  if (plan) {
    const inSession = printWhere === "makerspace" || printWhere === "home";
    const main = computerSteps(project, ctx, plan, notes);
    // 케이스를 다루는 단계가 있으면 기성 케이스의 '대 보기·고정'을 서버가 또 붙이지 않는다
    const cased = main.some((s) => s.role === "seat_board" || s.role === "close_lid");
    const covered = coveredRegions(project, main.filter((s) => s.origin === "assembly"));
    const housing = housingSteps(project, inSession ? jobs : [], true, inSession ? printWhere : "any").filter((s) => {
      const region = project.housing?.regions.find((r) => r.id === s.regionId);
      if (region) return !covered.has(region.id) && !(cased && region.method === "off_the_shelf");
      return s.id !== "check:before-close";
    });
    if (!housing.some((s) => s.regionId)) housing.length = 0;
    for (const s of housing) s.phase = "body";
    const prints = inSession && housing.length ? printSteps(jobs, printWhere) : [];
    const [layout, ...rest] = main;
    const steps = [layout, ...prints, ...rest, ...housing, { ...tryoutStep(project, ctx, housing.some((s) => s.needs === "print")), ...(plan.helper ? { action: "대장에게 말을 걸고, 이 기기를 껐다 켜며 연결 표시가 따라 바뀌는지 봐요.", doneLook: "기기를 끄면 '연결됨'이 사라지고, 켜면 돌아와요.", mistake: "다른 컴퓨터의 연결 앱이 켜져 있으면 그쪽이 답할 수 있어요.", live: "helper" as const, howto: helperTryHowTo(plan) } : {}) }];
    const seen = new Map<string, number>();
    for (const s of steps) { const n = (seen.get(s.id) ?? 0) + 1; seen.set(s.id, n); if (n > 1) s.id = `${s.id}~${n}`; }
    return { steps: finishSteps(project, steps, {}, true), source: project.assembly?.steps.length ? "assembly" : "circuit", notes };
  }
  const hasCircuit = !!blueprint?.components.length;
  // 바로 납땜: 브레드보드에 꽂는 가이드 대신 회로 기록의 납땜 단계를 쓴다. 가이드가 쓴 몸체 단계는 그대로 살린다
  const direct = solderDirect(project), fromAssembly = !!project.assembly?.steps.length && !direct;
  const source = fromAssembly ? "assembly" : hasCircuit ? "circuit" : "housing_only";
  // 다음 버전(앞 버전의 실물을 고친다)이면 실물의 선 색을 모른다
  if (!fromAssembly && !direct && carryDiff(project)) ctx.updating = true;
  const electronics = fromAssembly ? electronicsFromAssembly(project, ctx) : hasCircuit ? electronicsFromCircuit(project, ctx) : [];
  if (direct && project.assembly?.steps.length) electronics.push(...electronicsFromAssembly(project, { ...ctx, practice: true }).filter((s) => s.phase === "body" && !s.connections.length));
  if (hasCircuit && !fromAssembly && !blueprint!.nets.length) notes.push("회로에 연결(nets)이 없어 배선 단계를 만들지 못했어요.");
  const software = hasCircuit ? softwareSteps(project) : [];
  const inSession = printWhere === "makerspace" || printWhere === "home";
  const prints = inSession ? printSteps(jobs, printWhere) : [];
  const breaded = applyBread(project, electronics.filter((s) => s.phase !== "body"));
  const housing = housingSteps(project, inSession ? jobs : [], electronics.length > 0, inSession ? printWhere : "any", electronics.filter((s) => s.phase === "body"), looseLeads(project, breaded.steps));
  if (printWhere === "service" && jobs.length) {
    notes.push("출력은 출력 서비스에 맡겨요. 도착한 뒤에 하우징 단계를 해요.");
    for (const s of housing) if (jobs.some((j) => j.regionId === s.regionId)) s.needs = "print";
  }
  // 책상 회로는 출력물이 온 뒤에 푼다
  if (housing.some((s) => s.needs === "print")) for (const s of housing) if (s.move) s.needs = "print";
  // 조립은 두 걸음이다: ① 책상 시험(잇고, 켜 보고, 코드를 올려 움직이는지 본다) ② 몸체 조립(몸체를 만들고 그 안에 넣는다).
  // 달그락이 쓴 조립 가이드가 몸체 단계까지 담고 있으면 그것을 ②에 한 번만 쓴다. 서버가 하우징 계획에서 만드는 단계는 가이드가 다루지 않은 부위에만 붙인다(같은 것을 두 번 붙이지 않는다).
  const bench = breaded.steps;
  // 서보의 날개: 서보를 처음 꽂기 전에 골라 끼운다
  const pick = housing.some((s) => s.horn) ? hornPick(project) : null;
  if (pick) { const at = bench.findIndex((s) => s.plug?.kind === "servo"); const first = at < 0 ? null : bench[at];
    // 전원을 켜 본 바로 뒤라 어댑터가 꽂혀 있다: 뽑는 줄은 먼저 하는 이 단계가 갖는다(자르기 전에)
    if (first?.lines && first.lines.length > 1 && first.lines[0] === UNPLUG) { pick.lines = [UNPLUG, ...pick.lines!]; pick.action = UNPLUG; first.lines = first.lines.slice(1); first.action = first.lines[0]; }
    bench.splice(at < 0 ? bench.length : at, 0, pick); const align = alignStep(project); if (align) closeAfterAlign(housing, align); }
  if (breaded.note) notes.push(`브레드보드에 다 꽂을 수 없어요: ${breaded.note}`);
  // 부품마다 따로 확인하던 것은 코드를 올린 뒤 '동작 확인'에서 차례로 본다(코드를 올리기 전에는 볼 수 없다)
  const together = software.find((s) => s.id === "check:together"), dc = jackPlug(project);
  if (breaded.plan && together) {
    // 설계의 동작을 하나씩 '해 볼 일과 나와야 할 반응'으로 바꾼다. 동작 설명이 없으면 가이드의 확인 글을 쓴다
    const acts = behaviorsOf(project), looks = fromAssembly && !acts.length ? project.assembly!.steps.filter((s) => s.wires.length).map((s) => clean(s.check)).filter((c) => c.length > 6 && !/예제|깜빡|멀티미터|재요|끝까지|안 빠져|꽂|빠지|단자|나사|띠|선[이을 ]|줄/.test(c)).slice(0, 5) : [];
    const lines = [dc ? "USB를 뽑고, 어댑터를 콘센트에 꽂아요." : together.action, ...acts.map(tryLine), ...looks.map((c) => (/[.!?]$/.test(c) ? c : `${c}.`))];
    if (lines.length > 1 || dc) { together.action = lines[0]; together.lines = lines; }
    // 배선 단계에서는 아직 켜지 않아 볼 수 없던 증상: 켜 보는 이 단계에서 막혔을 때 말한다
    const help = fromAssembly ? project.assembly!.steps.flatMap((s) => s.cards.slice(0, 1)).filter((c) => POWERED_SIGN.test(c.symptom)).map((c) => troubleLine(clean(c.symptom), sentences(c.check)[0] ?? "")) : [];
    if (help.length && together.check) together.check = { ...together.check, ifNot: help.slice(0, 3).join(" ") };
  }
  // 어댑터와 USB를 함께 꽂아도 되는지는 회로가 정한다: 잭의 +가 보드의 전원 핀에 바로 닿아 있으면 둘이 부딪힌다
  const flash = software.find((s) => s.id === "flash"), both = usbWithAdapter(project);
  if (flash && dc && both && bench.some((s) => s.plug?.kind === "dc")) flash.lines = [both === "ok" ? "어댑터는 꽂은 채로 두어도 돼요. 다이오드가 두 전원을 갈라 줘요." : "어댑터를 콘센트에서 뽑아요. USB와 어댑터는 함께 꽂지 않아요.", ...(flash.lines ?? [flash.action])];
  // USB의 전기가 서보까지 가는 회로: 꽂아 쓰는 책상 회로면 보드의 전원 선을 잠깐 빼고, 땜해서 뺄 수 없으면 손을 떼고 짧게 한다
  const feed = usbBackfeed(project);
  if (flash && feed) {
    const ref = feed.pin.split(".")[0], word = printedPin(project, ref, feed.pin.split(".").slice(1).join(".")), name = flash.parts[0]?.name ?? "보드", apart = !!breaded.plan && !!flash.lines && !!together?.lines;
    flash.usbFeed = { pin: feed.pin, way: apart ? "apart" : "brief" };
    if (apart) {
      flash.lines = [flash.lines![0], `${name}의 '${word}'에 꽂은 빨간 선을 빼 둬요. 안 빼면 컴퓨터 USB가 서보까지 움직이느라 버거워요.`, ...flash.lines!.slice(1)];
      together!.lines = [`USB를 뽑고, 빼 둔 빨간 선을 ${name}의 '${word}'에 다시 꽂아요.`, "어댑터를 콘센트에 꽂아요.", ...together!.lines!.slice(1)]; together!.action = together!.lines[0];
    } else if (flash.lines) flash.lines = flash.lines.map((l, i, all) => (i === all.length - 1 ? `${l} ${FEED_BRIEF}` : l));
  }
  // 직접 만든 몸체가 조립 가이드보다 나중 것이면 몸체를 다루는 단계는 새 모양의 것을 쓴다(선을 잇는 단계는 그대로 둔다). 가이드가 나중 것이면 가이드가 새 모양을 보고 쓴 것이다
  const own = project.bodyDesign, guideNewer = !!own && !!project.assembly?.steps.length && project.assembly!.updatedAt > own.updatedAt && electronics.some((s) => s.phase === "body");
  if (own) notes.push(...shapeSteps(own, () => undefined).notes);
  if (guideNewer) for (let i = housing.length - 1; i >= 0; i--) if (housing[i].shape) housing.splice(i, 1);
  const bodyFromGuide = electronics.filter((s) => s.phase === "body" && (!own || guideNewer || s.connections.length > 0 || WEAR.test(`${s.title} ${s.action}`)));
  const covered = coveredRegions(project, bodyFromGuide);
  const housingLeft = housing.filter((s) => (s.shape || (own && s.id === "print:collect") ? true : s.regionId ? !covered.has(s.regionId) : s.id === "print:collect" ? housing.some((x) => x.regionId && !covered.has(x.regionId) && x.needs === "print") : !bodyFromGuide.length || housing.some((x) => x.regionId && !covered.has(x.regionId))));
  for (const s of [...bench, ...software]) s.phase = "bench";
  for (const s of [...bodyFromGuide, ...housingLeft]) s.phase = "body";
  // 출력물을 떼는 일은 몸체 조립의 맨 앞이다(달그락이 쓴 몸체 단계도 뽑은 조각을 쓴다)
  const collect = housingLeft.filter((s) => s.kind === "print_collect");
  // 몸에 차는 물건: 몸에 차고 해 보는 단계(어느 부위도 만들지 않는 단계)는 몸체를 다 만든 뒤에 온다
  const wornUse = isWearable(project) ? bodyFromGuide.filter((s) => !/붙[이여]|고정|달기|끼우|감기/.test(s.title) && !s.connections.length && !s.parts.length && WEAR.test(`${s.title} ${s.action} ${(s.lines ?? []).join(" ")}`) && !(project.housing?.regions ?? []).some((r) => r.name.length >= 2 && `${s.title} ${s.action} ${(s.lines ?? []).join(" ")}`.includes(r.name))) : [];
  const body = [...collect, ...bodyFromGuide.filter((s) => !wornUse.includes(s)), ...housingLeft.filter((s) => s.kind !== "print_collect"), ...wornUse];
  const all = [...bench, ...software, ...body];
  if (!all.length) return { steps: [], source, notes };
  const prepare = step({
    id: "prepare", kind: "prepare", origin: fromAssembly ? "assembly" : hasCircuit ? "circuit" : "housing", title: "꺼내 놓기",
    action: "부품과 도구를 이름표가 보이게 늘어놓아요.", parts: uniqueParts(all), tools: [...new Set([...prints, ...all].flatMap((s) => s.tools))], minutes: 5,
    doneLook: "빠진 것이 없어요.", mistake: uniqueParts(all).length >= 5 ? "비슷한 부품이 섞이기 쉬워요." : ""
  });
  // 없어도 할 수 있는 도구는 '있으면 좋은 것'으로 적는다
  const need = [...prints, ...all], spare = prepare.tools.filter((t) => need.filter((s) => s.tools.includes(t)).every((s) => s.optionalTools?.includes(t)));
  if (spare.length) { prepare.optionalTools = spare; prepare.lines = [prepare.action, `${josa(spare.join(", "), "은는")} 있으면 좋아요. 없으면 ${spare.every((t) => t === "와이어 스트리퍼") ? "칼로 겉을 살짝 돌려 그어 벗겨요" : "대신하는 방법을 그 단계에서 알려 줘요"}.`]; }
  // 다음 버전: 앞 버전의 실물을 고치는 것이라, 바뀐 곳의 단계만 남긴다 (lib/carry-over.ts)
  const carry = fromAssembly || direct ? null : carryDiff(project);
  const kept = carry ? changedOnly(bench, carry) : bench;
  if (carry) { const refs = new Set(kept.flatMap((s) => s.parts.map((p) => p.ref))); prepare.parts = prepare.parts.filter((p) => refs.has(p.ref)); prepare.tools = [...new Set([...prints, ...kept, ...software, ...bodyFromGuide, ...housingLeft].flatMap((s) => s.tools))]; if (!prepare.parts.length) prepare.action = "도구를 꺼내 놓고, 기기의 전원을 빼요."; notes.push(`v${carry.version}에서 바뀐 곳만 담았어요.`); }
  // 로드셀 달기는 선을 이은 바로 뒤, 전원을 넣는 확인 앞에 둔다
  if (carry) { const mount = mountLoadCell(project, carry); const at = kept.findIndex((s) => s.kind === "check"); kept.splice(at < 0 ? kept.length : at, 0, ...mount); }
  const order = orderUse(kept, software, isWearable(project));
  // 다 만든 것을 몸에 차고 해 보는 단계와 써 보기는 '써 보기' 걸음이다: 목록에 '책상 시험'이 두 번 나오지 않는다
  for (const s of [...order.afterBody, ...wornUse]) { s.phase = "try"; s.needsCode = software.length > 0; }
  for (const s of order.afterSoftware) s.needsCode = true;
  const steps = [prepare, ...prints, ...order.bench, ...order.software, ...order.afterSoftware, ...(carry ? recalibrate(project, carry) : []), ...body, ...order.afterBody, tryoutStep(project, ctx, housingLeft.some((s) => s.needs === "print"))];
  if (order.afterBody.length || wornUse.length) steps[steps.length - 1].phase = "try";
  // 같은 id가 둘이면 뒤의 것에 번호를 붙인다
  const seen = new Map<string, number>();
  for (const s of steps) { const n = (seen.get(s.id) ?? 0) + 1; seen.set(s.id, n); if (n > 1) s.id = `${s.id}~${n}`; }
  const main = blueprint?.components.find((c) => findCard(c.catalogId)?.type === "board" || c.type === "board");
  const finished = finishSteps(project, steps, { board: main ? namer(blueprint!.components).partName(main.ref) : undefined }, false);
  if (!carry) groupLayout(project, finished);
  closeLate(project, finished);
  nameJoint(project, finished);
  // 손에 든 것만으로 할 수 있는 차례인가: 전원이 들어온 채로 손대는 단계에는 빼는 줄을 넣고, 남은 문제는 알아 둘 것으로 남긴다
  unplugFirst(finished, !!dc);
  for (const p of bodyOrderProblems(project, finished)) notes.push(`${finished.find((s) => s.id === p.stepId)?.title ?? p.stepId}: ${ORDER_NOTE[p.code]}`);
  return { steps: finished, source, notes };
}
// ── 장치가 여럿인 설계 ──────────────────────────────────────────────────────

/** 단계 id와, 그 id를 가리키는 것(확인이 지키는 단계)에 장치 표시를 붙인다 */
const tagStep = (s: GuideStep, tag: string, unit: NonNullable<GuideStep["unit"]>, needsCode = s.needsCode): GuideStep => ({
  ...s, ...renameJoin(s, (id) => `${id}@${tag}`), id: `${s.id}@${tag}`, unit, ...(needsCode ? { needsCode: true } : {}), ...(s.check ? { check: { ...s.check, guards: s.check.guards.map((g) => `${g}@${tag}`) } } : {})
});
const wiredRefs = (s: GuideStep) => new Set([...s.connections.flatMap((c) => [c.from.ref, c.to.ref]), ...s.parts.map((p) => p.ref)]);
/** 첫 대의 단계들에서 되풀이하는 차례를 뽑는다. 안전 테스트와 전원 넣기는 한 대마다 한다 */
function repeatStages(work: GuideStep[], cells: GuideStep[], checks: GuideStep[], plain: string[]): { solder: RepeatStage[]; power: RepeatStage[] } {
  const of = (s: GuideStep): RepeatStage => { const x = labelSafety(s); return { title: x.title, lines: s.lines?.length ? s.lines : [s.action], done: s.doneLook, ...(x.safetyTest ? { safety: true as const } : {}) }; };
  const wiring = work.filter((s) => s.connections.length && s.kind !== "check"), grouped = wiring.filter((s) => s.join), solders = wiring.some((s) => s.kind === "solder");
  // 몰아서 하는 납땜은 그 차례 그대로, 선 하나씩인 가이드는 어디와 어디를 잇는지를 한 줄로 모은다
  const first: RepeatStage[] = grouped.length ? wiring.map(of) : [{ title: solders ? "납땜" : "선 잇기", lines: plain, done: wiring.at(-1)?.doneLook ?? "" }];
  const power = [...checks.map(of), ...(cells.length ? [{ title: "전지 잇기", lines: cells.flatMap((s) => (s.lines?.length ? s.lines : [s.action])), done: "USB 없이도 켜져요." }] : [])];
  // 앞의 '전원 넣기'에서 꽂은 USB가 남아 있다: 전지를 만지기 전에 뽑는다
  if (power.length && !/USB를 뽑아요/.test(power[0].lines[0])) power[0] = { ...power[0], lines: ["먼저 USB를 뽑아요.", ...power[0].lines] };
  return { solder: [...first, ...work.filter((s) => s.kind === "check").map(of)], power };
}
/** 한 부품으로 가는 선을 한 줄로: "움직임 센서: VCC → 3V3, GND → GND" */
function wireLines(steps: GuideStep[], boardRef: string): string[] {
  const by = new Map<string, string[]>();
  for (const c of steps.flatMap((s) => s.connections)) {
    const [there, here] = c.from.ref === boardRef ? [c.to, c.from] : [c.from, c.to];
    const name = there.plain && there.plain !== there.partName && !/\d$/.test(there.partName) ? there.plain : there.partName;
    by.set(name, [...(by.get(name) ?? []), `${/^\d+$/.test(there.label) ? `${there.label}번` : there.label} → ${here.ref === boardRef ? here.label : `${here.partName} ${here.label}`}`]);
  }
  return [...by].map(([name, pins]) => `${name}: ${pins.join(", ")}`);
}

/**
 * 도구를 바꿔 드는 일이 적게 만든다: 여러 대인 것은 먼저 하나를 끝까지(납땜 → 안전 테스트 → 코드 → 확인 → 전지) 만들어 되는 것을 본다.
 * 그다음은 납땜을 모두(나머지, 다른 장치) → 코드를 모두 → 전지를 모두 → 서로 잇기 → 모두 켜 보기 → 몸체 → 써 보기.
 * 브레드보드에서 먼저 꽂아 보는 가이드는 장치 하나씩 [꺼내 놓기 → 꽂아 보기 → 코드 → 혼자 확인 → 납땜 → 전원 → 전지]를 다 하고 다음 장치로 간다.
 * 장치 하나의 단계는 보드 하나짜리 설계와 같은 길(generateSteps)로 만든다. 그래서 부품 이름에 다른 장치의 번호가 섞이지 않는다.
 */
function deviceSteps(project: P, devices: DesignUnit[], jobs: PrintJob[], printWhere: "makerspace" | "home" | "service" | "none"): GeneratedSteps {
  const notes: string[] = [], ctx = contextOf(project), guide = project.assembly?.steps.length ? project.assembly : undefined;
  const owners = guide ? guideOwners(project) : [], practice = guide?.base.kind === "breadboard", direct = solderDirect(project);
  const rank = (u: DesignUnit) => { const at = owners.indexOf(u.id); return at < 0 ? owners.length + devices.indexOf(u) : at; };
  const order = [...devices].sort((a, b) => rank(a) - rank(b));
  // 몰아서 하는 묶음. main은 먼저 하나를 끝까지
  const main: GuideStep[] = [], joinsAll: GuideStep[] = [], codes: GuideStep[] = [], powers: GuideStep[] = [], body: GuideStep[] = [], loose: GuideStep[] = [];
  // 부품과 배선이 앞 장치와 같으면 납땜은 그 장치의 나머지와 함께 한다. 가이드가 장치마다 따로 꽂아 보게 하면 묶지 않는다
  const leads = new Map<string, DesignUnit>(), batched = direct || !guide;
  const places = new Map(placesOf(project).map((p) => [p.key, p])), called = (key: string, or: string) => { const p = places.get(key); return !p ? or : p.no ? `${p.name} · ${p.no}` : p.name; }, noOf = (key: string) => { const no = places.get(key)?.no; return no ? { no } : {}; };
  if (batched) order.forEach((u, i) => { const lead = order.slice(0, i).find((x) => !leads.has(x.id) && sameSoldering(project, x, u)); if (lead) leads.set(u.id, lead); });
  const repeats = new Map<string, StepRepeat[]>();
  /** 나머지 대의 코드 올리기: 한 대마다 번호가 다르다 */
  const restFlash = (flash: GuideStep, unit: DesignUnit, name: string): GuideStep[] => Array.from({ length: unit.count - 1 }, (_, k) => {
    const i = k + 1, id = unit.instances[i]?.id ?? String(i + 1), key = `${unit.id}#${id}`, f = tagStep(structuredClone(flash), key, { id: unit.id, name, label: called(key, `${name} ${i + 1}번`), instance: id, ...noOf(key) });
    numberFlash(f, unit, i, places.get(key)); f.minutes = 4; f.phase = "bench"; return f;
  });
  const isPower = (refs: Set<string>, all: CircuitComponent[]) => [...refs].some((r) => { const c = all.find((x) => x.ref === r); return !!c && isBattery(c); });
  for (const unit of order) {
    const twins = order.filter((u) => leads.get(u.id) === unit), whole = unit.count + twins.reduce((n, u) => n + u.count, 0), many = unit.count > 1, first = many ? unit.instances[0]?.id ?? "1" : undefined, tag = first ? `${unit.id}#${first}` : unit.id;
    const name = plainUnit(unit.name);
    const mine: NonNullable<GuideStep["unit"]> = { id: unit.id, name, label: many ? `${called(tag, `${name} 1번`)} · 모두 ${unit.count}대` : name, ...(first ? { instance: first } : {}), ...noOf(tag), ...(twins.length ? { all: whole } : {}) };
    const own = deviceProject(project, unit, true), bare = { ...own, assembly: undefined, ...(direct && own.buildPlan && !own.buildPlan.connection.before ? { buildPlan: { ...own.buildPlan, connection: { ...own.buildPlan.connection, before: { method: "breadboard" as const, why: "" } } } } : {}) };
    const written = own.assembly?.steps.length ? generateSteps({ ...own, buildPlan: direct ? undefined : own.buildPlan }, [], "none", practice) : null;
    // 바로 납땜: 가이드의 꽂아 보는 단계는 빼고 몸체 단계만 쓴다
    const guided = direct ? null : written;
    const drawn = generateSteps(bare, [], "none");
    for (const g of [drawn, guided]) for (const s of g?.steps ?? []) if (s.id === "wait:charge" && own.build!.blueprint.components.every((c) => !/충전|charger|tp4056/i.test(c.valueOrModel))) s.action = `${namer(own.build!.blueprint.components).partName(unit.boardRef)}의 ${usbName(own.build!.blueprint.components.find((c) => c.ref === unit.boardRef)?.catalogId)} 단자를 USB 충전기에 꽂아 둬요.`;
    const all = own.build!.blueprint.components, skip = (s: GuideStep) => s.kind === "prepare" || s.kind === "tryout";
    const soft = (s: GuideStep) => s.kind === "flash" || !!s.needsCode;
    const from = guided ?? drawn;
    // 가이드가 다룬 부품. 빵판 연습이면 납땜은 아직 하나도 하지 않은 것이다
    const covered = new Set(guided && !practice ? guided.steps.filter((s) => !skip(s) && !soft(s)).flatMap((s) => [...wiredRefs(s)]) : []);
    const wiring = drawn.steps.filter((s) => !skip(s) && !soft(s) && s.phase !== "body");
    const lipo = (s: GuideStep) => isPower(wiredRefs(s), all) || s.id === "wait:charge";
    const battery = wiring.filter((s) => lipo(s) && s.kind !== "check").concat().length ? wiring.filter((s) => lipo(s) && baseId(s.id) !== "check:short" && baseId(s.id) !== "check:power-on") : [];
    const solder = wiring.filter((s) => !battery.includes(s));
    const left = !guided ? [] : practice ? (solder.some((s) => s.connections.length) ? solder : []) : solder.filter((s) => s.connections.length && [...wiredRefs(s)].some((r) => !covered.has(r) && r !== unit.boardRef));
    const batteryLeft = battery.filter((s) => !guided || practice || ![...wiredRefs(s)].some((r) => r !== unit.boardRef && covered.has(r)));
    // 다른 장치와 납땜이 같다: 코드 올리기와 그 확인만 이 장치의 것으로 남긴다
    const lead = leads.get(unit.id), past = { solder: solder.map((s) => [s.id, ...(s.was ?? [])].map((id) => `${id}@${tag}`)), battery: battery.filter((s) => s.kind !== "wait").map((s) => [s.id, ...(s.was ?? [])].map((id) => `${id}@${tag}`)) };
    if (lead) {
      for (const card of repeats.get(lead.id) ?? []) { const mate = card.units.find((u) => u.key === tag); if (mate) mate.past = card.battery ? { solder: [], battery: past.battery } : { solder: past.solder, battery: [] }; }
      if (written) body.push(...written.steps.filter((s) => s.phase === "body" && !s.connections.length).map((s) => ({ ...tagStep(s, tag, mine), phase: "body" as const })));
      for (const s of drawn.steps.filter((x) => !skip(x) && soft(x))) { const x = tagStep(s, tag, mine); if (x.kind === "flash" && many) numberFlash(x, unit, 0, places.get(tag)); x.phase = "bench"; codes.push(x); }
      const flash = drawn.steps.find((s) => s.kind === "flash");
      if (flash) codes.push(...restFlash(flash, unit, name));
      continue;
    }
    const at = (s: GuideStep, extra: Partial<NonNullable<GuideStep["unit"]>> = {}) => tagStep(s, tag, { ...mine, ...extra });
    const prepare = structuredClone(drawn.steps.find((s) => s.kind === "prepare") ?? from.steps.find((s) => s.kind === "prepare"));
    const bench = (guided ? guided.steps.filter((s) => !skip(s) && s.phase !== "body") : [...solder, ...drawn.steps.filter((s) => !skip(s) && soft(s))]).map((s) => at(s, guided ? { guide: true } : {}));
    if (written) body.push(...written.steps.filter((s) => s.phase === "body" && (guided || !s.connections.length)).map((s) => ({ ...at(s), phase: "body" as const })));
    // 전원·땜 단계의 이름은 연습과 겹치지 않게 앞에 표시를 붙인다
    const joined = left.map((s) => { const x = at(s); Object.assign(x, renameJoin(x, (id) => `real:${id}`)); x.id = `real:${x.id}`; if (x.check) x.check = { ...x.check, guards: x.check.guards.map((g) => (left.some((l) => `${l.id}@${tag}` === g) ? `real:${g}` : g)) }; return x; });
    if (joined.length && practice) { const head = joined[0]; head.lines = ["USB를 뽑고, 빵판에서 부품과 선을 빼요. 이제 같은 자리를 납땜해요.", ...(head.lines ?? [head.action])]; head.action = head.lines[0]; }
    const cells = batteryLeft.map((s) => at(s));
    if (cells.length && !cells[0].action.startsWith("먼저 USB를 뽑아요")) { const head = cells[0]; head.lines = ["먼저 USB를 뽑아요.", ...(head.lines ?? [head.action])]; head.action = head.lines[0]; }
    // 코드 올리기: 같은 것이 여러 대면 한 대마다 번호가 다르다
    for (const s of bench) if (s.kind === "flash" && many) numberFlash(s, unit, 0, places.get(tag));
    for (const s of cells) s.cell = true;
    const work = [...bench, ...joined, ...cells];
    if (prepare) {
      const kit = at(prepare); kit.parts = uniqueParts(work).length ? uniqueParts([...work, { ...prepare, parts: all.map((c) => part(c.ref, prepare.parts.find((p) => p.ref === c.ref)?.name ?? work.flatMap((s) => s.parts).find((p) => p.ref === c.ref)?.name ?? namer(all).partName(c.ref))) }]) : prepare.parts;
      kit.title = "꺼내 놓기"; kit.phase = "bench"; kit.tools = [...new Set(work.flatMap((s) => s.tools))]; kit.minutes = 3; delete kit.groups;
      kit.optionalTools = kit.tools.filter((t) => work.filter((s) => s.tools.includes(t)).every((s) => s.optionalTools?.includes(t)));
      kit.lines = [`${places.get(tag)?.named ? places.get(tag)!.name : name}에 들어갈 부품을 한곳에 모아요. ${whole > 1 ? `${twins.length ? `${twins.map((u) => plainUnit(u.name)).join(", ")}까지 ` : ""}모두 ${whole}대를 만들어요. 지금은 한 대 것만 꺼내요.` : ""}`.trim()]; kit.action = kit.lines[0]; delete kit.lines; kit.mistake = whole > 1 ? "여러 대 것을 섞어 두면 하나가 빠져도 몰라요." : "다른 장치의 부품과 섞이기 쉬워요.";
      if (!batched || whole > 1) main.push(kit); else (solder.length ? joinsAll : codes).push(kit);
    }
    // 한 대뿐인 장치는 도구별 묶음에 나눠 넣는다: 인두를 켠 김에 납땜을, 컴퓨터를 켠 김에 코드를
    if (!batched || whole > 1) main.push(...work);
    else { joinsAll.push(...[...bench, ...joined].filter((s) => !soft(s))); codes.push(...bench.filter(soft)); powers.push(...cells); }
    // 같은 것의 나머지: 한 대를 다 만들어 되는 것을 본 뒤, 카드 한 장으로 되풀이한다. 코드 올리기는 한 대씩이다
    const work1 = practice || !guided ? solder : wiring.filter((s) => !battery.includes(s)), joints = work1.filter((s) => s.connections.length && s.kind !== "check"), cellWork = battery.filter((s) => s.connections.length && s.kind !== "check");
    const mates = [unit, ...twins].flatMap((u) => Array.from({ length: u.count }, (_, k): RepeatUnit | null => {
      if (u === unit && k === 0) return null;
      const one = u.count > 1 ? u.instances[k] ?? { id: String(k + 1), label: `${k + 1}번` } : null, key = one ? `${u.id}#${one.id}` : u.id, who = plainUnit(u.name), place = places.get(key);
      return { key, label: !one ? who : place?.named ? place.name : twins.length ? `${who} ${one.label}` : one.label, ...noOf(key), past: { solder: [[`again@${key}`]], battery: [[`battery@${key}`]] } };
    }).filter((x): x is RepeatUnit => !!x));
    if (joints.length && mates.length) {
      const wiresOf = (list: GuideStep[]) => [...new Map(list.flatMap((s) => (s.join?.stage === "side" ? [] : s.connections)).map((c) => [`${c.from.ref}.${c.from.pin}-${c.to.ref}.${c.to.pin}`, c])).values()], solders = joints.some((s) => s.kind === "solder"), prep = joints.find((s) => s.join?.stage === "prep");
      const lithium = cellWork.some((s) => s.safety.some((x) => x.domain === "lithium")), hands = battery.filter((s) => s.kind !== "wait"), checks = battery.filter((s) => s.kind === "check");
      const stages = repeatStages(work1, cellWork, checks, [`앞에서 만든 것을 옆에 두고, 선 ${wiresOf(joints).length}개를 같은 자리에 이어요.`, ...wireLines(joints, unit.boardRef)]);
      const unitOf: NonNullable<GuideStep["unit"]> = { id: unit.id, name, label: `${name} 나머지` };
      /** 되풀이 카드 한 장: 그 일에 드는 단계들에서 부품·선·도구·시간을 모은다 */
      const card = (tail: "rest" | "power", from: GuideStep[], jobs: GuideStep[], more: Pick<GuideStep, "title" | "action" | "doneLook" | "mistake" | "safety"> & { repeat: StepRepeat }): GuideStep => {
        const tools = [...new Set(from.flatMap((s) => s.tools))], { repeat, ...text } = more;
        const s = tagStep(step({ id: "repeat", kind: jobs.some((x) => x.kind === "solder") ? "solder" : "wire", phase: "bench", origin: "circuit", parts: uniqueParts(jobs), connections: wiresOf(jobs), tools, optionalTools: tools.filter((t) => from.filter((x) => x.tools.includes(t)).every((x) => x.optionalTools?.includes(t))),
          joints: jobs.reduce((n, x) => n + x.joints, 0) * mates.length, minutes: Math.max(5, Math.round(from.reduce((n, x) => n + x.minutes, 0) * mates.length * 0.7)), where: jobs.find((x) => x.where !== "any")?.where ?? "any", ...text }), `${unit.id}#${tail}`, unitOf);
        s.repeat = repeat; return s;
      };
      const rest: StepRepeat = { units: mates.map((m) => ({ ...m, past: { ...m.past, battery: [] } })), battery: false, stages: stages.solder, ...(prep?.join ? { prep: prep.join } : {}) }, made = [rest];
      const heat = { domain: "heat" as const, line: SAFETY_LINE.solder };
      joinsAll.push(card("rest", work1, joints, { repeat: rest, title: `같은 작업 ${mates.length}개 더`, action: "첫 대와 똑같이 만들어요. 한 가지 일을 모두 하고 다음 일로 넘어가면 빨라요.", doneLook: `${mates.length}개 모두 안전 테스트를 했어요.`, mistake: "겉모습이 같아 섞이기 쉬워요. 만들자마자 번호를 붙여요.", safety: solders ? [heat] : [] }));
      if (cellWork.length) {
        const power: StepRepeat = { units: mates.map((m) => ({ ...m, past: { ...m.past, solder: [] } })), battery: true, stages: stages.power }; made.push(power);
        powers.push({ ...card("power", hands, cellWork, { repeat: power, title: `전지 ${mates.length}개 더`, action: "코드를 올린 것에 전지를 이어요. 한 대마다 극성을 먼저 재요.", doneLook: `${mates.length}개 모두 전지로 켜져요.`, mistake: "빨간 선과 검은 선이 바뀌면 보드가 망가져요.", safety: [...(cellWork.some((s) => s.kind === "solder") ? [heat] : []), ...(lithium ? [{ domain: "lithium" as const, line: SAFETY_LINE.lithiumWire }] : [])] }), cell: true });
      }
      repeats.set(unit.id, made);
    }
    const flash = drawn.steps.find((s) => s.kind === "flash");
    if (flash) codes.push(...restFlash(flash, unit, name));
  }
  // 서로 잇기: 가이드가 쓴 단계가 먼저, 가이드가 말하지 않은 연결은 서버가 붙인다
  const linking: NonNullable<GuideStep["unit"]> = { id: "link", name: "서로 잇기", label: "서로 잇기" }, unitName = (id: string) => plainUnit(devices.find((u) => u.id === id)?.name ?? "");
  // 나머지와 함께 만드는 장치는 그 뒤에야 이을 수 있다
  const late = new Set<GuideStep>(), waitsFor = (test: (u: DesignUnit) => boolean) => devices.some((u) => leads.has(u.id) && test(u));
  const said = guide ? guide.steps.flatMap((s, i) => (owners[i] === "link" ? [{ s, n: i + 1 }] : [])) : [];
  for (const { s, n } of said) { const lines = s.easy?.length ? s.easy.map(clean) : sentences(s.action), card = s.cards[0]; loose.push(step({ id: `asm:${n}@link`, kind: "check", origin: "assembly", title: short(s.title), action: lines[0], ...(lines.length > 1 ? { lines } : {}), minutes: Math.max(5, lines.length * 2), needsCode: true, check: { how: "behavior", meter: null, probes: [], expect: clean(s.check) || "서로 이어졌다는 표시가 나와요.", ifNot: card ? sentences(card.check)[0] ?? "" : "본 것을 그대로 적어 주세요.", guards: [] }, doneLook: clean(s.check) || "서로 이어졌다는 표시가 나와요.", mistake: card ? troubleLine(clean(card.symptom), sentences(card.check)[0] ?? "") : "", unit: linking })); if (waitsFor((u) => s.title.includes(plainUnit(u.name)))) late.add(loose.at(-1)!); }
  const tail = (id: string) => unitName(id).split(" ").pop()!, told = new Set<string>();
  for (const l of project.build!.blueprint.links ?? []) {
    const outside = EXTERNAL_LABEL[l.to] ?? (devices.some((u) => u.id === l.to) ? undefined : l.to), a = unitName(l.from), b = outside ?? unitName(l.to);
    const hit = outside ? undefined : said.find(({ s, n }) => !told.has(String(n)) && s.title.includes(tail(l.from)) && s.title.includes(tail(l.to)));
    if (hit) { told.add(String(hit.n)); continue; }
    const wired = l.kind === "usb", one = devices.find((u) => u.id === l.from)!, two = devices.find((u) => u.id === l.to);
    loose.push(step({ id: `link:${l.id}@link`, kind: "check", origin: "tests", title: `${short(a, 7)} ↔ ${short(b, 6)}`, minutes: 5, needsCode: true, unit: linking,
      action: wired ? `${josa(a, "을를")} ${b}에 USB로 꽂고, ${b} 화면에 값이 뜨는지 봐요.` : outside ? `${josa(a, "을를")} 켜고, ${b} 화면에 값이 뜨는지 봐요.` : `${josa(a, "과와")} ${josa(b, "을를")} 한 뼘 거리에 두고 켜요. 서로 이어지는지 봐요.`,
      check: { how: "behavior", meter: null, probes: [], expect: outside ? `${b} 화면의 값이 움직여요.` : "이어졌다는 표시(불빛이나 화면 글)가 나와요.", ifNot: "두 장치가 혼자서는 되는지 먼저 다시 봐요.", guards: [] },
      parts: [one, two].flatMap((u) => (u ? [part(u.boardRef, plainUnit(u.name))] : [])),
      doneLook: outside ? `${b} 화면의 값이 움직여요.` : "이어졌다는 표시가 나와요.", mistake: wired ? "충전만 되는 케이블이면 값이 안 와요." : "두 쪽의 코드가 같은 날 만든 것이어야 말이 통해요." }));
    if (waitsFor((u) => u.id === l.from || u.id === l.to)) late.add(loose.at(-1)!);
  }
  const total = devices.reduce((n, u) => n + u.count, 0), again = devices.filter((u) => u.count > 1);
  // 한 대씩 켜졌는지 자리마다 표시한다. 서로 잇는 것이 없으면 처음 만든 것과 견준다
  const linked = loose.length > 0, turnOn = [...places.values()].map((p) => ({ key: p.key, label: p.name, ...(p.no ? { no: p.no } : {}) }));
  const allGood = linked ? `${again.map((u) => `${plainUnit(u.name)} ${u.count}대`).join(", ")}의 값이 모두 들어와요.` : `${total}대가 모두 똑같이 움직여요.`;
  const allOn = again.length && (linked || batched) ? [step({ id: "check:all@link", kind: "check", phase: "bench", origin: "tests", title: "모두 켜 보기", action: linked ? `${total}대를 모두 켜고, 번호가 빠짐없이 들어오는지 봐요.` : `${total}대를 하나씩 켜고, 처음 만든 것처럼 움직이는지 봐요.`, turnOn, minutes: 10, needsCode: true, unit: { ...linking, label: "모두 함께" }, parts: devices.map((u) => part(u.boardRef, plainUnit(u.name))),
    check: { how: "behavior", meter: null, probes: [], expect: allGood, ifNot: linked ? "빠진 번호 하나만 켜서 그 한 대부터 봐요." : "안 되는 한 대의 전지와 코드부터 봐요.", guards: [] }, doneLook: allGood, mistake: "번호가 같은 두 대는 한 대로 보여요." })] : [];
  // 장치를 정하지 않은 테스트는 다 이은 뒤에 한다
  const cases = (project.testPlan?.cases ?? []).filter((c) => !c.id.startsWith("bg-") && !devices.some((u) => u.id === c.unit));
  const tests = cases.length ? softwareSteps({ ...project, testPlan: { ...project.testPlan!, cases } }).filter((s) => s.kind !== "flash").map((s) => ({ ...s, id: `${s.id}@link`, needsCode: true, unit: linking, check: s.check ? { ...s.check, guards: [] } : undefined })) : [];
  // 몸체는 다 되는 것을 본 뒤에 한 번: 하우징 계획의 부위 순서 그대로
  const inSession = printWhere === "makerspace" || printWhere === "home", prints = inSession ? printSteps(jobs, printWhere) : [];
  const covered = coveredRegions(project, body), housing = housingSteps(project, inSession ? jobs : [], true, inSession ? printWhere : "any", body).filter((s) => !s.regionId || !covered.has(s.regionId));
  if (printWhere === "service" && jobs.length) { notes.push("출력은 출력 서비스에 맡겨요. 도착한 뒤에 하우징 단계를 해요."); for (const s of housing) if (jobs.some((j) => j.regionId === s.regionId)) s.needs = "print"; }
  const collect = housing.filter((s) => s.kind === "print_collect");
  const shells = [...collect, ...body, ...housing.filter((s) => s.kind !== "print_collect")].map((s) => ({ ...s, phase: "body" as const }));
  if (again.length && shells.length) notes.push(`몸체는 부위 하나씩만 적었어요. ${again.map((u) => `${plainUnit(u.name)}는 ${u.count}대`).join(", ")}라 같은 것을 대수만큼 만들어요.`);
  for (const s of [...loose, ...allOn, ...tests]) s.phase = "bench";
  const rest = finishSteps({ ...project, assembly: undefined }, [step({ id: "flash", kind: "flash", title: "", action: "", doneLook: "", mistake: "", minutes: 0, origin: "tests" }), ...loose, ...tests, ...allOn, ...shells, tryoutStep(project, ctx, housing.some((s) => s.needs === "print"))], {}, false).slice(1);
  const count = loose.length + tests.length, isLate = (_s: GuideStep, i: number) => (i < loose.length ? late.has(loose[i]) : leads.size > 0), [links, after] = [rest.slice(0, count), rest.slice(count)];
  const groups: Array<[NonNullable<GuideStep["batch"]>, GuideStep[]]> = [["first", main], ["solder", joinsAll], ["code", codes], ["power", powers], ["check", [...links, ...after.filter((s) => s.phase === "bench")]], ["body", after.filter((s) => s.phase === "body")]];
  if (batched) for (const [batch, list] of groups) for (const s of list) s.batch = batch;
  const more = [...joinsAll, ...codes, ...powers];
  const steps = batched ? [...prints, ...main, ...more, ...links, ...after] : [...prints, ...main, ...links.filter((s, i) => !isLate(s, i)), ...more, ...links.filter(isLate), ...after], seen = new Map<string, number>();
  for (const s of steps) { const n = (seen.get(s.id) ?? 0) + 1; seen.set(s.id, n); if (n > 1) s.id = `${s.id}~${n}`; }
  return { steps, source: guide ? "assembly" : "circuit", notes };
}
/** 같은 장치 여러 대 가운데 i번째 것의 코드 올리기: 올리기 전에 번호부터 맞춘다 */
function numberFlash(s: GuideStep, unit: DesignUnit, i: number, place?: Place): void {
  const named = !!place?.named && !!place.no, label = named ? place!.name : unit.instances[i]?.label ?? `${i + 1}번`, lines = s.lines ?? [s.action];
  s.title = "코드 올리기"; s.lines = unit.platform === "arduino" ? [...lines.slice(0, -1), `${lines.at(-1)!} ${named ? `'${label}'의 번호 ${place!.no}은` : `'${label}' 번호는`} 저절로 들어가요.`] : [...lines.slice(0, -1), `코드의 번호를 '${label}'에 맞춰요. 파일 'unit_config.h'의 UNIT_INDEX를 ${i}으로 적어요.`.replace(/(\d)으로 적어요/, (_m, d: string) => `${josaNumber(d)} 적어요`), lines.at(-1)!]; s.action = s.lines[0];
  s.mistake = "번호가 같으면 두 대가 한 대로 보여요.";
}
const josaNumber = (d: string) => `${d}${/[036]/.test(d) ? "으로" : "로"}`;
export const ORDER_NOTE: Record<BodyOrderCode, string> = {
  wire_before_mount: "고정하지 않은 부품에 선을 꽂아요.", mount_after_close: "닫은 뒤에 안쪽에 고정해요.", join_before_close: "두 쪽을 닫기 전에 다른 부위에 고정해요.", attach_before_mount: "아직 없는 서보에 달아요.",
  close_before_wire: "선을 꽂기 전에 닫아요.", adapter_after_wire: "회로에 이은 뒤에 어댑터 전압을 재요.", close_over_loose_screw: "덜 조인 나사가 안에 있는데 닫아요.", work_while_powered: "전원이 들어온 채로 손을 대요."
};
/** 자르기·잇기·꽂기 앞에 전원을 빼는 줄을 넣는다 */
function unplugFirst(steps: GuideStep[], adapter: boolean): void {
  for (const at of poweredWork(steps)) {
    const s = steps.find((x) => x.id === at.stepId)!; if (s.keep) continue;
    const line = adapter ? UNPLUG : "먼저 전원을 빼요.", put = <T,>(list: T[], x: T) => [...list.slice(0, at.line), x, ...list.slice(at.line)];
    s.lines = put(s.lines?.length ? s.lines : [s.action], line); s.action = s.lines[0];
    if (s.views) s.views = put<BodyView>(s.views, { do: "power", off: true });
    if (s.later?.lines) s.later = { ...s.later, lines: put(s.later.lines, line) };
  }
}
/** 꺼내 놓기를 무리마다 한 줄로: 한 번에 스무 가지를 늘어놓으면 이름표가 겹치고, 도구가 부품처럼 보인다 */
/** 꺼내 놓을 전원(어댑터·전지·전원 단자)이 부품 줄에 있는가. 없으면 '전원'을 꺼내라고 하지 않는다 */
const hasPower = (project: P): boolean => (project.build?.blueprint.components ?? []).some((c) => /^(power|battery)$/i.test(c.type) || /어댑터|전지|배터리|건전지|전원/.test(c.valueOrModel));
function groupLayout(project: P, steps: GuideStep[]): void {
  const first = steps.find((s) => s.id === "prepare"); if (!first || !steps.some((s) => s.bread || s.kind === "place") || steps.some((s) => s.kind === "solder")) return;
  const pieces = printPieces(project as LocalProject), names = [...pieces.reduce((m, p) => m.set(p.name, (m.get(p.name) ?? 0) + 1), new Map<string, number>())].map(([n, k]) => (k > 1 ? `${n} ${k}개` : n)), spare = first.optionalTools ?? [], small = fastenersOf(project).map((x) => x.label), bag = steps.some((s) => s.lines?.some((l) => /서보 봉지의 가장 작은 나사/.test(l)));
  const port = first.tools.includes(DATA_CABLE) ? usbPort(project) : null, cable = port ? ` ${DATA_CABLE}은 보드에 꽂는 끝이 ${port}인 것이에요.` : "";
  const say: Record<NonNullable<GuideStep["groups"]>[number], string> = {
    parts: "회로에 들어갈 부품을 꺼내요. 그림의 이름과 하나씩 맞춰 봐요.", power: `${hasPower(project) ? "전원과 선을" : "선을"} 꺼내요.${jumperKinds(project).length > 1 ? " 점퍼선은 두 가지예요. 수-암은 한쪽 끝에 구멍이 있고, 수-수는 양 끝이 뾰족해요." : ""}`,
    body: pieces.length ? `출력물 조각을 세어 봐요. ${names.join(", ")}, 모두 ${pieces.length}개예요. 아직 안 왔으면 책상 시험부터 해도 돼요.` : "몸체에 쓸 것을 꺼내요.",
    small: `몸체를 붙일 것을 꺼내요. ${small.length ? `${small.join(", ")}예요.` : ""}${bag ? " 서보 봉지에 든 작은 나사와 흰 날개도 버리지 않아요." : ""}`.trim(),
    tools: `도구를 꺼내요.${spare.length ? ` ${josa(spare.join(", "), "은는")} 없어도 돼요. 눈으로 보는 방법을 그 단계에서 알려 줘요.` : ""}${cable}`
  };
  const groups = (["parts", "power", "body", "small", "tools"] as const).filter((g) => (g === "body" && pieces.length > 1) || hasGroup(project as LocalProject, steps, g)); if (groups.length < 2) return;
  first.groups = groups; first.lines = groups.map((g) => say[g]); first.action = first.lines[0];
}
/** 팔에 감는 밴드에서 보드와 딸린 부품이 팔 둘레를 따라 나란한가(손–팔꿈치 방향이 아니라). 밴드의 좁은 쪽이 팔 방향이다. 모르면 false */
export function besideAround(project: P): boolean {
  const band = project.productForm?.shape.find((s) => /밴드|스트랩/.test(s.name ?? "")), inner = project.productForm?.internals ?? [], { isBoard } = namer(project.build?.blueprint.components ?? []);
  const a = inner.find((i) => isBoard(i.ref)), b = inner.find((i) => !isBoard(i.ref)); if (!band || !a || !b || band.size[0] === band.size[1]) return false;
  const round = band.size[0] > band.size[1] ? 0 : 1; return Math.abs(b.position[round] - a.position[round]) > 2 * Math.abs(b.position[1 - round] - a.position[1 - round]);
}
/** 몸에 차는 물건의 시험: 어느 관절을 굽히는지, 숫자가 거꾸로일 때 손으로 무엇을 하는지 설계에 적힌 것으로 채운다 */
function nameJoint(project: P, steps: GuideStep[]): void {
  if (!isWearable(project)) return;
  const joint = bodyJoint(project), said = (project.assembly?.steps ?? []).map((s) => s.action).join(" "), way = /(충전 단자|USB(?:-C)?(?: 단자)?|화면|단추)[이가]\s*([가-힣]+ 쪽)으로/.exec(said);
  const bend = (t: string) => (joint && /굽혔다|굽혀|펴기/.test(t) && !/팔꿈치|손목|무릎|발목|어깨|손가락|허리/.test(t) ? t.replace(/(\d+번\s*)?굽/, (_m, n: string | undefined) => `${josa(joint, "을를")} ${n ?? ""}굽`) : t);
  const turn = (t: string) => (/숫자가 거꾸로/.test(t) && /방향을 봐요/.test(t) ? `${josa(joint ?? "몸", "을를")} 굽힐 때 숫자가 내려가면 보드가 거꾸로예요. ${way ? `${way[1].replace(/충전 단자|USB(-C)?( 단자)?/, "USB-C 단자")}가 ${way[2]}으로 가게 ` : "반 바퀴 돌려 "}떼어서 다시 붙이고, 0°도 다시 맞춰요.` : t);
  // 코드를 미루고 밴드에 붙인 뒤에 돌아오면 손에 들고 기울이지 않는다: 붙인 채로 올리고, 찬 채로 본다
  const flash = steps.find((s) => s.id === "flash" && !s.role), together = steps.find((s) => s.id === "check:together" && s.needsCode);
  if (flash?.lines) flash.closed = { lines: flash.lines };
  if (together?.lines && joint) { const buzz = /떨/.test(together.lines.join(" ")); together.closed = { lines: [`이미 붙였으니 밴드를 찬 채로 해요. ${powerWord(project) ?? "전원을 켜요."}`, `팔을 천천히 들었다 내려요. ${screenWord(project)}가 따라 바뀌는지 봐요.${buzz ? " 더 많이 기울이면 진동 모터가 떨려요." : ""}`] }; }
  // '바로 옆'이 손 쪽인지 팔꿈치 쪽인지: 설계에서 두 부품이 팔 둘레로 나란하면 그렇게 말한다(그림과 같은 쪽)
  const around = besideAround(project), beside = (t: string) => (around ? t.replace(/(진동 모터[은는]?) (?:보드 )?바로 옆에 붙여요/, "$1 보드 옆, 새끼손가락 쪽에 나란히 붙여요. 손 쪽도 팔꿈치 쪽도 아니에요") : t);
  for (const s of steps) if (!s.keep) { s.action = beside(s.action); if (s.lines) s.lines = s.lines.map(beside); }
  for (const s of steps) if (!s.keep) { s.action = bend(s.action); if (s.lines) s.lines = s.lines.map(bend); s.mistake = turn(s.mistake); }
}
/** 코드 올리기를 미루고 몸체를 닫은 뒤에 돌아왔을 때: USB 구멍이 있으면 그리로, 없으면 어디를 여는지 말한다 */
function closeLate(project: P, steps: GuideStep[]): void {
  const flash = steps.find((s) => s.id === "flash" && !s.role), layout = bodyLayout(project), board = flash?.parts[0], at = board && layout?.parts.get(board.ref); if (!flash?.lines || !layout || !at || !steps.some((s) => s.views?.some((v) => v.do === "join" || v.do === "close"))) return;
  const port = usbOpening(project as LocalProject, at.ref), regions = project.housing!.regions, nameOf = (id: string) => regions.find((r) => r.id === id)!.name;
  // 보드가 든 부위 위에 얹은 부위: 그것을 들어 올리면 보드에 닿는다
  const lid = port ? null : regions.find((r) => r.id !== at.region && r.join.some((j) => j.to === at.region)), screws = lid ? steps.find((s) => s.regionId === lid.id && s.views?.some((v) => v.do === "join"))?.lines?.map((l) => /나사 (\d+)개/.exec(l)?.[1]).find(Boolean) : null;
  if (!port && !lid) return;
  // 몸 안에서는 보드의 선을 뺄 수 없다: 손을 떼고 짧게 올린다
  const early = flash.lines.slice(0, -1).filter((l) => !FEED_LINE.test(l)), brief = flash.usbFeed ? ` ${FEED_BRIEF}` : "";
  const reach = port ? `${holeName(port.name)}에 ${DATA_CABLE}을 꽂아 컴퓨터에 이어요.` : `${screws ? `나사 ${screws}개를 풀고 ` : ""}${josa(nameOf(lid!.id), "을를")} ${nameOf(at.region)}에서 떼요. 선이 이어진 채로 조금만 들어 올려요. ${board!.name}의 USB 단자에 ${DATA_CABLE}을 꽂아 컴퓨터에 이어요.`;
  const tail = /같은 카드에서|카드의 '직접/.exec(flash.lines.at(-1)!) ? "같은 카드에서 '올리기'를 눌러요." : "";
  // 각도를 맞춘 뒤에 닫는 부위는 이때 아직 열려 있다
  const open = steps.filter((s) => s.needsCode && s.regionId && s.views?.some((v) => v.do === "close")).map((s) => s.regionId!), still = open.length ? { open } : {};
  const watch = (l: string) => (project.productForm?.features ?? []).map((f) => f.name).filter((n) => l.includes(n) || (/화면/.test(n) && /화면|눈[을이]/.test(l)) || (/거리|센서/.test(n) && /다가|가까이/.test(l)));
  // 몸 안에 든 뒤에 하는 책상 시험은 책상 위의 회로가 아니라 다 만든 몸으로 본다
  for (const s of steps) if (!s.keep && s.phase === "bench" && s.needsCode && !s.closed && s.id !== "flash") { const lines = (s.lines ?? [s.action]).filter((l) => !/빼 둔 빨간 선/.test(l)).map((l) => (flash.usbFeed && l === "어댑터를 콘센트에 꽂아요." ? "USB를 뽑고, 어댑터를 콘센트에 꽂아요." : l)); s.closed = { lines, views: lines.map((l) => ({ do: "whole", ...still, ...(/어댑터를 콘센트에 꽂아요/.test(l) ? { plug: true as const } : {}), ...(watch(l).length ? { spots: watch(l) } : {}) })) }; }
  const usb: BodyView = { do: "usb", refs: [at.ref], ...still, ...(lid ? { lift: lid.id } : {}) };
  flash.closed = { lines: [...early, `${reach}${tail ? ` ${tail}` : ""}${brief}${lid ? " 다 올리면 다시 얹고 나사를 조여요." : ""}`], view: usb, views: [...early.map((l): BodyView => (/어댑터/.test(l) && /뽑아요|빼요/.test(l) ? { do: "whole", plug: true, off: true, ...still } : usb)), usb] };
}
