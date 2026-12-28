import type { AssemblyStep, CircuitComponent, LocalProject } from "../project-types";
import { interfaceLabel, linuxOf } from "../unit-setup";
import { codeAboutOf, deviceCodeMade, HELPER_ACCOUNTS, HELPER_LINUX_AUTOSTART, HELPER_LINUX_INSTALL, HELPER_LINUX_STATUS, HELPER_NAME, HELPER_STEP, isLanCable, isRaspberryPi, SETUP_FILE, setupItemId, usesLan, wantsHelper } from "../linux-device";
import { unitsOf, type DesignUnit } from "../units";
import type { ComputerRole, GuideStep, HowTo } from "./types";

// 리눅스 컴퓨터(라즈베리 파이 같은 보드를 케이스에 넣는 기기)의 조립 단계.
//
// 이런 기기는 선을 잇지 않는다. 카드에 운영체제를 넣고, 보드를 케이스에 얹고, 전원을 꽂고, 노트북에서 들어가 설정한다.
// 그래서 회로용 단계(놓기·꽂기·코드 올리기)를 그대로 쓰면 틀린 안내가 된다:
//  - 전원 어댑터·케이스·메모리 카드·카드 리더기는 '자리에 놓는 부품'이 아니라 꽂거나 끼우는 딸린 물건이다.
//  - 메모리 카드를 꽂기 전에는 켜지지 않는다. 팬 선은 보드를 얹은 뒤에 꽂는다.
//  - 코드는 USB로 올리지 않는다. 설정 묶음을 기기로 옮겨 한 번 돌린다.
// 계산만 한다(화면도 읽는다).

type P = Pick<LocalProject, "build" | "assembly" | "housing"> & Partial<Pick<LocalProject, "unitSetup" | "buildPlan" | "workflow" | "id" | "name" | "idea" | "testPlan" | "codeSpace" | "workspaceFiles">>;

/** 딸린 물건의 종류. 회로의 부품 줄에 있어도 선으로 잇지 않는다 */
export type AccessoryKind = "power_adapter" | "case" | "fan" | "storage" | "card_reader" | "heatsink" | "lan" | "cable";

const text = (c: Pick<CircuitComponent, "type" | "valueOrModel"> & { catalogId?: string }) => `${c.catalogId ?? ""} ${c.valueOrModel} ${c.type}`;
/** 이 부품이 딸린 물건이면 그 종류. 순서가 뜻을 정한다: "공식 케이스 내장 팬"은 케이스다(팬은 케이스 뚜껑에 달려 온다) */
export function accessoryKind(c: Pick<CircuitComponent, "type" | "valueOrModel"> & { catalogId?: string }): AccessoryKind | null {
  const t = text(c);
  if (/카드\s*리더|리더기|card\s*reader/i.test(t)) return "card_reader";
  if (/micro\s*-?sd|\bsd\s*카드|메모리\s*카드|\bsd\s*card|\bnvme\b|\bssd\b/i.test(t) || /^storage$/i.test(c.type)) return "storage";
  if (/케이스|\bcase\b|인클로저|enclosure/i.test(t)) return "case";
  if (/방열판|heat\s*sink/i.test(t) && !/팬|fan|쿨러|cooler/i.test(t)) return "heatsink";
  if (/쿨러|cooler|\bfan\b|팬(?![가-힣])/i.test(t)) return "fan";
  if (/어댑터|아답터|adapter|adaptor|power\s*supply|\bpsu\b|전원\s*공급|usb-?c\s*전원\s*\(|27w/i.test(t) && !/충전\s*모듈|tp4056|브레이크아웃|breakout|강압|승압|buck|boost/i.test(t)) return "power_adapter";
  if (isLanCable(c.valueOrModel)) return "lan";
  if (/^(cable|케이블)$/i.test(c.type) || /hdmi\s*케이블|usb\s*케이블|랜\s*케이블|전원\s*케이블/i.test(c.valueOrModel)) return "cable";
  return null;
}
/** 케이스에 팬이 들어 있는지 (이름에 적혀 있을 때만) */
export const caseHasFan = (name: string) => /팬|fan|쿨러|cooler/i.test(name);

/**
 * 라즈베리 파이 5 공식 케이스. 2026-12-26에 raspberrypi.com/products/raspberry-pi-5-case 에서 확인한 것: 네 조각을 끼워 맞추는 케이스, 팬,
 * 접착 면이 있는 방열판(12×17×4mm), 실리콘 발 네 개. 상자에 어떻게 담겨 오는지는 그 쪽에 없어 '상자에 든 것을 모두 꺼내요'라고 말한다.
 */
const OFFICIAL_CASE = /공식|official|SC1159|SC1160/i;

const ACCESSORY_NAME: Record<AccessoryKind, string> = { power_adapter: "전원 어댑터", case: "케이스", fan: "팬", storage: "microSD 카드", card_reader: "카드 리더", heatsink: "방열판", lan: "랜선", cable: "케이블" };

/** 부품목록의 이름과 같은 말로 부른다: 목록에 "microSD 카드"라고 적힌 것을 다른 이름으로 부르지 않는다 */
const accessoryName = (kind: AccessoryKind, model: string): string => kind === "case" && caseHasFan(model) ? "케이스(팬 포함)" : kind === "storage" && /nvme|ssd/i.test(model) ? "SSD" : ACCESSORY_NAME[kind];

/** 보드의 쉬운 이름: "Raspberry Pi 5 Model B 4GB" → "라즈베리 파이 5" */
export function boardPlainName(model: string): string {
  const m = /(?:raspberry\s*pi|라즈베리\s*파이)\s*(zero\s*2\s*w?h?|zero\s*w?h?|\d)/i.exec(model);
  if (m) return `라즈베리 파이 ${m[1].replace(/\s+/g, " ").replace(/zero/i, "제로").trim()}`;
  return "보드";
}

export type ComputerPart = { ref: string; name: string; kind: AccessoryKind | "board"; model: string };
export type ComputerPlan = {
  unit: DesignUnit;
  /** 사람에게 보이는 부품들: 보드, 케이스, 팬, 메모리 카드, 전원 어댑터, 카드 리더, 랜선 */
  parts: ComputerPart[];
  /** 선으로 잇는 부품(센서·모터)의 ref. 있으면 그 단계는 회로용 단계 그대로 쓴다 */
  wiredRefs: string[];
  /** 부품 번호(U1·PSU1) → 쉬운 이름 */
  nameOf: (ref: string) => string | null;
  hostname: string;
  /** 와이파이로 잇는다. 랜선이 있는 설계면 false */ wifi: boolean;
  /** 켤 통신 자리(I2C 등) */ interfaces: string[];
  /** 사람이 채울 비밀 값이 있다 */ secrets: boolean; /** 그 칸의 이름과 쓰는 곳 */ slots: Array<{ name: string; purpose: string; how: string }>;
  /** 달그락 연결 앱(터미널 도우미)을 돌리는 기기 */ helper: boolean;
  /** 바탕 화면이 있는 운영체제를 쓴다 */ desktop: boolean;
  /** 기기에서 돌릴 프로그램이 만들어졌다 */ codeMade: boolean; /** 그 프로그램이 하는 일 한 문장(코드 맨 위의 설명에서 읽은 것) */ codeAbout?: string;
  /** 설정 파일(파일 하나)의 작업대 id */ setupItem: string;
  /** 방열판과 고무 발이 함께 드는 라즈베리 파이 5 공식 케이스 */ officialCase: boolean;
  hasCase: boolean; hasFan: boolean; hasStorage: boolean; hasReader: boolean;
};

/** 리눅스 컴퓨터 설계면 그 조립에 필요한 것을 모은다. 아니면 null (회로용 단계를 그대로 쓴다) */
export function computerPlan(project: P): ComputerPlan | null {
  const blueprint = project.build?.blueprint;
  if (!blueprint?.components.length) return null;
  const unit = unitsOf(blueprint).find((u) => u.platform === "linux");
  if (!unit) return null;
  const board = blueprint.components.find((c) => c.ref === unit.boardRef) ?? blueprint.components.find((c) => c.type === "board");
  if (!board) return null;
  const parts: ComputerPart[] = [{ ref: board.ref, name: boardPlainName(board.valueOrModel), kind: "board", model: board.valueOrModel }];
  const wiredRefs: string[] = [];
  for (const c of blueprint.components) {
    if (c.ref === board.ref) continue;
    const kind = accessoryKind(c);
    if (!kind) { wiredRefs.push(c.ref); continue; }
    if (kind === "cable") continue;
    parts.push({ ref: c.ref, name: accessoryName(kind, c.valueOrModel), kind, model: c.valueOrModel });
  }
  // 회로에 없는 딸린 물건: 설계도의 살 것(케이스, 카드 리더기)과 기성품 하우징
  const has = (k: ComputerPart["kind"]) => parts.some((p) => p.kind === k);
  for (const m of [...(project.buildPlan?.modules ?? []).map((x) => x.part), ...(project.buildPlan?.setupItems ?? []).map((x) => x.item)]) {
    const kind = accessoryKind({ type: "", valueOrModel: m });
    if (!kind || kind === "cable" || has(kind)) continue;
    parts.push({ ref: `plan:${kind}`, name: accessoryName(kind, m), kind, model: m });
  }
  const shelf = (project.housing?.regions ?? []).find((r) => r.method === "off_the_shelf" && !r.prepared);
  if (shelf && !has("case")) parts.push({ ref: `region:${shelf.id}`, name: "케이스", kind: "case", model: shelf.name });
  const dupes = new Map<string, number>();
  for (const p of parts) dupes.set(p.name, (dupes.get(p.name) ?? 0) + 1);
  const seen = new Map<string, number>();
  for (const p of parts) if ((dupes.get(p.name) ?? 0) > 1) { const n = (seen.get(p.name) ?? 0) + 1; seen.set(p.name, n); p.name = `${p.name} ${n}`; }
  const byRef = new Map(parts.map((p) => [p.ref, p.name]));
  let linux = { hostname: `dalgeurak-${unit.id.replace(/_/g, "-")}`, wifi: !usesLan(project), interfaces: [] as string[], secrets: false, slots: [] as ComputerPlan["slots"] };
  try { const l = linuxOf(project as LocalProject, unit); linux = { hostname: l.hostname, wifi: l.wifi, interfaces: l.interfaces.filter((i) => i !== "camera").map((i) => interfaceLabel(i)), secrets: l.secrets.length > 0, slots: l.secrets.map(({ name, purpose, how }) => ({ name, purpose, how })) }; } catch { /* 설정을 읽을 수 없는 설계: 기본 이름만 쓴다 */ }
  const helper = wantsHelper(project);
  const screen = [...blueprint.components.map((c) => c.valueOrModel), ...(project.buildPlan?.modules ?? []).map((m) => m.part)].some((t) => /터치\s*(스크린|디스플레이|화면)|hdmi|모니터|dsi/i.test(t));
  const caseParts = parts.filter((p) => p.kind === "case");
  return {
    unit, parts, wiredRefs, nameOf: (ref) => byRef.get(ref) ?? null, ...linux, helper, desktop: helper || screen, codeMade: deviceCodeMade(project), codeAbout: codeAboutOf(project, unit.id), setupItem: setupItemId(unit.id),
    officialCase: caseParts.some((p) => OFFICIAL_CASE.test(p.model)) && /5$/.test(parts[0].name),
    hasCase: caseParts.length > 0, hasFan: has("fan") || caseParts.some((p) => caseHasFan(p.model) || /* 파이 5 공식 케이스에는 언제나 팬이 들어 있다 */ (OFFICIAL_CASE.test(p.model) && /5$/.test(parts[0].name))), hasStorage: true, hasReader: has("card_reader")
  };
}

/** 사람에게 보이는 글에서 부품 번호(U1, PSU1)를 쉬운 이름으로 바꾼다. 모르는 번호는 뺀다 */
export function scrubRefs(line: string, plan: Pick<ComputerPlan, "nameOf">, refs: string[]): string {
  let out = line;
  for (const ref of [...refs].sort((a, b) => b.length - a.length)) {
    const name = plan.nameOf(ref);
    out = out.replace(new RegExp(`(^|[^A-Za-z0-9_])${ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`, "g"), (_m, pre: string) => `${pre}${name ?? ""}`);
  }
  return out.replace(/\s{2,}/g, " ").replace(/\(\s*\)/g, "").trim();
}

const COLOR = "빨강|빨간색?|검정|검은색?|까만색?|하양|하얀색?|흰색?|회색|투명한?|파랑|파란색?|초록색?|분홍색?";
/**
 * 케이스의 색을 말하는 글자를 뺀다. 케이스는 상품마다 색이 다르고 그림은 정해진 색이라, "케이스 바닥(빨강)" 옆에 검은 그림이 나온다.
 * 보드에 붙은 것의 색(팬 선의 흰 커넥터, 초록 불)은 실물이 모두 같아서 둔다.
 */
export function dropCaseColors(line: string): string {
  return line
    .replace(new RegExp(`((?:케이스|뚜껑|덮개|바닥|윗판|커버)[^\\s(]*)\\s*\\((?:${COLOR})\\)`, "g"), "$1")
    .replace(new RegExp(`(?<![가-힣])(?:${COLOR})\\s+(?=(?:케이스|뚜껑|덮개|바닥|윗판|커버))`, "g"), "");
}

// ── 조립 가이드의 단계가 무슨 일인지 ────────────────────────────────────

const ROLE_TEXT: Array<[ComputerRole, RegExp]> = [
  ["os_image", /imager|이미저|운영\s*체제[^.]{0,14}(넣|굽|구워|쓰|설치|만들)|\bOS\b[^.]{0,10}(넣|굽|구워|쓰|설치)|이미지[^.]{0,8}(굽|구워|쓰)/i],
  ["fan_cable", /(팬|쿨러|fan)[^.]{0,16}(선|커넥터|케이블|단자)[^.]{0,24}(꽂|끼|연결|잇)|(팬|fan)\s*(선|커넥터)/i],
  ["insert_card", /(메모리\s*카드|micro\s*-?sd|sd\s*카드|카드)[^.]{0,40}(꽂|밀어|끼워|넣)/i],
  ["close_lid", /(뚜껑|덮개|윗판|상판|커버)[^.]{0,24}(닫|덮|끼워|눌러|씌)/],
  ["login", /ssh|원격[^.]{0,10}(접속|들어)|접속\s*명령|노트북에서\s*(들어|접속)|터미널[^.]{0,30}(쳐|입력|들어)/i],
  ["power", /(어댑터|아답터|전원|usb-?c)[^.]{0,24}(꽂|넣|켜|연결|잇)/i],
  ["setup", /first-boot|설정\s*(묶음|스크립트|파일)|스크립트[^.]{0,12}(돌|실행)|프로그램[^.]{0,10}(깔|설치)/i],
  ["seat_board", /(보드|파이|기판)[^.]{0,24}(얹|올려|놓|끼워|앉)|방열판[^.]{0,16}(붙|얹)/],
  ["verify", /동작\s*확인|되는지\s*(봐|확인)/]
];

/** 조립 가이드의 한 단계가 컴퓨터 조립의 어느 일인지. 닿는 부품을 먼저 보고, 없으면 글을 본다. 선을 잇는 단계면 null */
export function roleOfGuideStep(s: Pick<AssemblyStep, "title" | "action" | "place" | "wires"> & { easy?: string[] }, plan: Pick<ComputerPlan, "parts" | "wiredRefs">): ComputerRole | null {
  const kindOf = (ref: string) => plan.parts.find((p) => p.ref === ref)?.kind ?? null;
  const cross = s.wires.filter((w) => w.from.split(".")[0] !== w.to.split(".")[0]);
  const ends = cross.flatMap((w) => [w.from.split(".")[0], w.to.split(".")[0]]);
  // 센서·모터에 닿는 선이 있으면 회로용 단계다
  if (ends.some((r) => plan.wiredRefs.includes(r))) return null;
  const body = `${s.title} ${s.action} ${(s.easy ?? []).join(" ")}`;
  // 제목이 무슨 일인지 말하면 그것을 따른다: "뚜껑 닫기"의 글에 "팬 선이 끼지 않게"가 있어도 팬 선을 꽂는 단계가 아니다
  const byTitle = ROLE_TEXT.find(([, re]) => re.test(s.title))?.[0] ?? null;
  const byText = byTitle ?? ROLE_TEXT.find(([, re]) => re.test(body))?.[0] ?? null;
  if (ends.some((r) => kindOf(r) === "power_adapter")) return "power";
  if (ends.some((r) => kindOf(r) === "fan")) return "fan_cable";
  if (byText) return byText;
  const placed = s.place.map(kindOf);
  if (placed.includes("power_adapter")) return "power";
  if (placed.includes("storage")) return "insert_card";
  if (placed.includes("fan")) return "fan_cable";
  if (placed.includes("board") || placed.includes("heatsink") || placed.includes("case")) return "seat_board";
  return null;
}

// ── 순서 ────────────────────────────────────────────────────────────────

/** 컴퓨터 조립의 순서. 선을 잇는 단계(role 없음)는 뚜껑을 닫기 전, 전원을 넣기 전에 온다 */
export const ROLE_RANK: Record<ComputerRole, number> = { layout: 0, os_image: 1, insert_card: 2, seat_board: 3, fan_cable: 4, close_lid: 6, power: 7, login: 8, setup: 9, desktop: 9.2, signin: 9.4, verify: 10 };
const WIRING_RANK = 5;

export type OrderProblem = { code: "power_before_storage" | "card_before_os" | "use_before_power" | "cable_before_part" | "lid_before_inside" | "wiring_after_power"; stepId: string; message: string };

/**
 * 따라 하면 안 켜지는 순서를 찾는다.
 *  - 전원은 메모리 카드를 꽂은 뒤에(카드에는 운영체제가 먼저 들어 있어야 한다)
 *  - 들어가 보기·설정·동작 확인은 전원을 넣은 뒤에
 *  - 선을 꽂는 단계는 그 선이 꽂힐 물건(보드)을 놓은 뒤에
 *  - 뚜껑은 안쪽 일(보드 얹기·팬 선)이 끝난 뒤에
 *  - 낱선을 잇는 일은 전원을 넣기 전에
 */
export function computerOrderProblems(steps: Array<Pick<GuideStep, "id" | "role" | "kind" | "connections">>): OrderProblem[] {
  const out: OrderProblem[] = [];
  const at = (role: ComputerRole) => steps.findIndex((s) => s.role === role);
  const add = (code: OrderProblem["code"], i: number, message: string) => out.push({ code, stepId: steps[i].id, message });
  const power = at("power"), card = at("insert_card"), os = at("os_image"), seat = at("seat_board"), fan = at("fan_cable"), lid = at("close_lid");
  if (power >= 0 && card >= 0 && power < card) add("power_before_storage", power, "메모리 카드를 꽂기 전에 전원을 넣으면 켜지지 않아요.");
  if (card >= 0 && os >= 0 && card < os) add("card_before_os", card, "운영체제를 넣기 전의 카드를 보드에 꽂으면 켜지지 않아요.");
  for (const role of ["login", "setup", "desktop", "signin", "verify"] as const) { const i = at(role); if (i >= 0 && power >= 0 && i < power) add("use_before_power", i, "전원을 넣기 전에는 기기에 들어갈 수 없어요."); }
  if (fan >= 0 && seat >= 0 && fan < seat) add("cable_before_part", fan, "팬 선은 보드를 케이스에 얹은 뒤에 꽂아요.");
  if (lid >= 0 && [seat, fan].some((i) => i > lid)) add("lid_before_inside", lid, "뚜껑은 안쪽 일이 끝난 뒤에 닫아요.");
  steps.forEach((s, i) => { if (!s.role && power >= 0 && i > power && (s.kind === "wire" || s.kind === "solder" || (s.kind === "place" && s.connections.length))) add("wiring_after_power", i, "선은 전원을 넣기 전에 이어요."); });
  return out;
}

/** 순서가 틀렸을 때만 바로잡는다: 일의 차례대로 놓되, 같은 차례 안에서는 적힌 순서를 지킨다. 맞는 순서는 건드리지 않는다 */
export function fixComputerOrder<T extends Pick<GuideStep, "id" | "role" | "kind" | "connections">>(steps: T[]): { steps: T[]; fixed: OrderProblem[] } {
  const fixed = computerOrderProblems(steps);
  if (!fixed.length) return { steps, fixed };
  // 일이 정해지지 않은 단계: 선을 잇는 것은 뚜껑·전원 앞으로, 그 밖의 것(확인·기다리기)은 앞 단계를 따라간다
  let last = 0;
  const ranked = steps.map((s, i) => {
    const wiring = !s.role && (s.kind === "wire" || s.kind === "solder" || (s.kind === "place" && s.connections.length > 0) || s.id === "check:short");
    const rank = s.role ? ROLE_RANK[s.role] : wiring ? WIRING_RANK : last;
    last = rank;
    return { s, rank, i };
  });
  return { steps: ranked.sort((a, b) => a.rank - b.rank || a.i - b.i).map((x) => x.s), fixed };
}

// ── 노트북에서 하는 단계의 따라 하기 카드 ────────────────────────────────

/** Raspberry Pi Imager 공식 내려받기 (raspberrypi.com) */
export const IMAGER_URL = "https://www.raspberrypi.com/software/";
const USER = "<사용자이름>";
/** 명령 속 이름 자리를 바꾸는 말. 이름 자리가 있는 줄마다 같은 말로 한다 */
const CHANGE_USER = `${USER} 자리는 <와 >까지 지우고 카드를 만들 때 정한 사용자 이름으로 바꿔요.`;
/** 기기를 껐다 켠 뒤에는 글자 창이 끊겨 있다: 다시 들어가는 줄 */
const reconnect = (plan: Pick<ComputerPlan, "hostname">, after = "기기를 껐다 켰으면 글자 창이 끊겨 있어요."): HowTo["items"][number] => ({ text: `${after} 노트북의 글자 창에서 아래를 쳐서 다시 들어가요. ${CHANGE_USER} 비밀번호도 다시 쳐요.`, copy: `ssh ${USER}@${plan.hostname}.local` });

const boardOf = (plan: ComputerPlan) => plan.unit.board.replace(/\s*\(.*\)$/, "").replace(/\s*\d+\s*GB\b/i, "").trim();

export function osImageHowTo(plan: ComputerPlan): HowTo {
  const card = plan.parts.find((p) => p.kind === "storage")?.name ?? "microSD 카드";
  // 라즈베리 파이가 아닌 보드: 넣는 프로그램과 파일이 보드마다 달라 확인한 것만 말한다
  if (!isRaspberryPi(plan.unit.board)) return {
    intro: [`${plan.unit.board}에 운영체제를 넣는 방법은 달그락이 확인하지 않았어요. 제조사의 공식 안내를 따라 해요.`],
    items: [
      { text: `제조사 누리집에서 '${boardOf(plan)}'의 운영체제 파일과 넣는 방법을 찾아요. 데비안이나 우분투 계열을 골라요. 못 찾으면 대장에게 물어요.` },
      { text: "기기 이름(hostname)을 정하는 칸이 나오면 아래 글자를 넣어요.", copy: plan.hostname },
      { text: "사용자 이름(영문 소문자)과 비밀번호를 정해 종이에 적어 둬요. 달그락 대화에는 적지 않아요." },
      { text: `원격 접속(SSH)을 켜고, 네트워크는 ${plan.wifi ? "집 와이파이" : "랜선"}으로 이어요. 첫 부팅에는 화면과 키보드가 필요할 수 있어요.` }
    ]
  };
  return {
    intro: [`${card}가 이 컴퓨터의 저장 장치예요. 노트북에서 운영체제를 넣어 두면 화면과 키보드 없이도 켜져요.`],
    items: [
      { text: "노트북에서 Raspberry Pi Imager(공식 프로그램)를 내려받아 설치하고 열어요.", link: { url: IMAGER_URL, label: "Imager 내려받기 (공식)" } },
      { text: `${card}를 ${plan.hasReader ? "카드 리더에 끼워 노트북에 꽂아요." : "노트북에 꽂아요. 카드 구멍이 없으면 카드 리더를 써요."}` },
      { text: `기기(Device)에서 '${boardOf(plan)}'를 고르고 Next를 눌러요.`, pic: "imager_device", pick: boardOf(plan) },
      { text: plan.desktop ? "운영체제(OS)에서 'Raspberry Pi OS (64-bit)'를 고르고 Next를 눌러요. 이름에 Lite가 붙은 것은 고르지 않아요." : "운영체제(OS)에서 'Raspberry Pi OS (other)' → 'Raspberry Pi OS Lite (64-bit)'를 고르고 Next를 눌러요.", pic: "imager_os", pick: plan.desktop ? "Raspberry Pi OS (64-bit)" : "Raspberry Pi OS Lite (64-bit)" },
      { text: `저장 장치(Storage)에서 방금 꽂은 ${card}를 고르고 Next를 눌러요. 고른 것의 내용은 다 지워져요. 크기(GB)가 내 카드와 같은지 봐요.`, pic: "imager_storage", pick: card },
      { text: "기기 이름(Hostname) 칸에 아래 글자를 넣고 Next를 눌러요.", copy: plan.hostname },
      { text: "지역(Localisation)에서 Seoul을 고르고 Next를 눌러요." },
      { text: "사용자 이름(영문 소문자)과 비밀번호를 정해 넣고 Next를 눌러요. 나중에 두 번 더 쓰니 종이에 적어 둬요. 달그락 대화에는 적지 않아요." },
      { text: plan.wifi ? "와이파이(Wi-Fi) 칸에 집 와이파이 이름과 비밀번호를 넣고 Next를 눌러요." : "와이파이(Wi-Fi) 칸은 비워 두고 Next를 눌러요. 이 기기는 랜선으로 이어요." },
      { text: "원격 접속(SSH)을 켜고 '비밀번호로 접속'(Use password authentication)을 고른 뒤 Next를 눌러요. 다른 것을 더 물으면 그대로 두고 Next를 눌러요. 단추 이름이 한글로 나오면 같은 자리의 단추예요." },
      { text: "Write를 누르고, 지워도 되는지 물으면 'I understand, erase and write'를 눌러요. 다 됐다는 화면이 나오면 카드를 빼요." }
    ]
  };
}

export function loginHowTo(plan: ComputerPlan): HowTo {
  return {
    net: plan.wifi ? "wifi" : "lan",
    intro: [plan.wifi ? "화면이 없는 컴퓨터라 노트북의 글자 창(터미널)으로 들어가요. 노트북도 같은 집 와이파이에 있어야 해요." : "화면이 없는 컴퓨터라 노트북의 글자 창(터미널)으로 들어가요. 노트북은 이 기기를 꽂은 공유기의 와이파이나 랜선에 붙어 있으면 돼요."],
    items: [
      { text: "전원을 꽂고 2~3분 기다려요. 처음 켤 때는 오래 걸려요." },
      { text: "노트북에서 터미널을 열어요. 윈도우는 시작 메뉴에서 PowerShell, 맥은 터미널을 찾아요." },
      { text: "글은 복사해서 붙여 넣으면 돼요. 윈도우 PowerShell은 창 안에서 마우스 오른쪽 단추, 맥은 ⌘V를 눌러요. 붙인 뒤 Enter를 눌러요." },
      { text: "아래를 붙여 넣어 기기가 보이는지 봐요. 답이 줄줄이 오면 보이는 거예요. 계속 나오면 Ctrl+C로 멈춰요.", copy: `ping ${plan.hostname}.local` },
      { text: `아래를 쳐서 들어가요. ${CHANGE_USER}`, copy: `ssh ${USER}@${plan.hostname}.local` },
      { text: "처음에는 이 기기를 믿을지 물어요. yes를 치고 Enter를 눌러요." },
      { text: "비밀번호를 물으면 카드를 만들 때 정한 비밀번호를 치고 Enter를 눌러요. 치는 동안 글자가 안 보여도 들어가고 있어요." }
    ],
    fallback: { title: `${plan.hostname}.local을 못 찾는다고 나오면`, items: [
      { text: "3분 더 기다렸다가 한 번 더 해 봐요. 처음 켤 때는 준비가 길어요." },
      { text: `공유기 앱이나 공유기 관리 화면에서 '연결된 기기'를 열고 ${plan.hostname} 옆의 숫자를 찾아요. 192.168.0.12처럼 점으로 나뉜 숫자예요.` },
      { text: "그 숫자를 이름 대신 넣어 들어가요. 뒤의 단계에서도 .local이 붙은 이름 자리에 이 숫자를 써요.", copy: `ssh ${USER}@192.168.0.12` },
      { text: `목록에 ${plan.hostname}이 없으면 ${plan.wifi ? "카드를 만들 때 넣은 와이파이 이름과 비밀번호를 다시 봐요" : "랜선 양쪽 끝과 랜 단자 옆 불을 봐요"}.` }
    ] }
  };
}

/** 달그락 연결 앱을 까는 순서. 설치는 글자 창에서, 로그인은 이 기기의 바탕 화면을 노트북에 띄워 놓고 한다. 앱 말고 기기에 넣을 코드가 따로 있으면(드물다) 같은 카드의 맨 뒤에 잇는다 */
export function helperSetupHowTo(plan: ComputerPlan): HowTo {
  return {
    intro: ["이 단계는 앞에서 기기에 들어간 글자 창에서 해요. 로그인은 다음 두 단계에서 해요."],
    items: [
      { text: "기기에 들어간 글자 창에 아래를 붙여 넣어요. '설치만 하고 마쳤어요'가 보이면 돼요.", copy: HELPER_LINUX_INSTALL },
      { text: `켜질 때마다 ${HELPER_NAME}이 함께 켜지게 해요. 오류 없이 새 줄에 기기 이름이 다시 나오면 된 거예요.`, copy: HELPER_LINUX_AUTOSTART },
      ...(plan.codeMade ? codeItems(plan) : [])
    ]
  };
}
/** 모니터 없이 기기의 바탕 화면을 노트북 브라우저에 띄운다 */
export function desktopHowTo(plan: ComputerPlan): HowTo {
  return {
    intro: ["로그인 창은 기기의 바탕 화면에서 열려요. 모니터 없이, 노트북 브라우저에 그 바탕 화면을 띄워요."],
    needs: HELPER_ACCOUNTS.slice(0, 1),
    items: [
      { text: "기기에 들어간 글자 창에서 바탕 화면 나눠 보기를 켜요.", copy: "rpi-connect on" },
      { text: "아래를 치면 https로 시작하는 주소가 하나 나와요.", copy: "rpi-connect signin" },
      { text: "그 주소를 마우스로 끌어 고르고 복사해요. 윈도우 PowerShell은 고른 채 마우스 오른쪽 단추, 맥은 ⌘C예요. 노트북 브라우저 맨 위의 주소 칸에 붙여 넣고 Enter를 눌러요." },
      { text: "열린 화면에서 Raspberry Pi 계정으로 로그인해요. 계정이 없으면 거기서 무료로 만들어요." },
      { text: `노트북 브라우저에서 Raspberry Pi Connect를 열어요. '${plan.hostname}' 옆의 Connect via에서 Screen sharing을 누르면 기기의 바탕 화면이 보여요.`, link: { url: "https://connect.raspberrypi.com/", label: "Raspberry Pi Connect 열기 (공식)" } }
    ],
    fallback: { title: "바탕 화면이 안 보이면", items: [
      { text: "모니터와 키보드·마우스를 한 번만 이 기기에 꽂아요. 모니터 선은 기기 쪽이 micro HDMI인 것을 써요. 모니터가 없으면 HDMI 구멍이 있는 TV도 돼요." },
      { text: `그 화면에서 다음 단계의 로그인을 해요. 다음부터는 모니터 없이 켜져요.` },
      { text: "모니터에도 글자만 나오면 카드에 Lite가 들어간 거예요. '운영체제 카드 만들기'에서 이름에 Lite가 없는 것으로 다시 넣어요." }
    ] }
  };
}
/** 공식 케이스의 팬 줄: 선이 짧아 팬 틀을 어디에 두고 꽂는지, 꽂은 뒤 어디에 두는지까지 말한다 */
export function fanLines(plan: Pick<ComputerPlan, "officialCase" | "hasFan">, lines: string[]): string[] {
  if (!plan.officialCase || !plan.hasFan || !lines.length || lines.some((l) => /내려놓/.test(l))) return lines;
  const [last] = lines.slice(-1), said = last.replace(/^팬 틀의 /, "");
  return [...lines.slice(0, -1), `팬 틀을 뒤집어 케이스 바닥 바로 뒤에 내려놓아요. ${said}`, "팬 틀은 거기 둔 채로 다음 단계를 해요. 들어 올리면 선이 빠져요. 뚜껑을 닫을 때 얹어요."];
}
/** 기기의 바탕 화면에서 연결 앱에 로그인한다 */
export function signinHowTo(): HowTo {
  return {
    intro: ["노트북 브라우저에 띄운 기기의 바탕 화면 안에서 해요."],
    needs: HELPER_ACCOUNTS.slice(1),
    items: [
      { text: `그 바탕 화면에서 '${HELPER_NAME}'을 두 번 눌러요. 실행할지 물으면 실행(Execute)을 눌러요.` },
      { text: "기기의 브라우저가 열려요. 지금 이 화면에 들어올 때와 같은 방법으로 달그락에 로그인하고 허용을 눌러요." },
      { text: "이어서 ChatGPT 화면이 나와요. ChatGPT 계정으로 로그인하고 허용을 눌러요. '준비됐어요'가 보이면 돼요." }
    ],
    fallback: { title: "'연결됨'으로 안 바뀌면", items: [
      { text: `바탕 화면에서 '${HELPER_NAME}'을 다시 두 번 눌러요. 로그인을 다 못 끝냈으면 그 자리부터 이어져요.` },
      { text: "그래도 아니면 글자 창에서 아래를 쳐요. 무엇이 안 됐는지 글로 나와요. 그 글을 대장에게 그대로 말해요.", copy: HELPER_LINUX_STATUS }
    ] }
  };
}
/** 만든 코드를 파일 하나로 옮겨 돌리는 줄 */
const codeItems = (plan: ComputerPlan): HowTo["items"] => [
  { text: `대장이 만든 프로그램도 깔아요. ${plan.codeAbout ? `하는 일: ${plan.codeAbout}` : "이 기기가 스스로 할 일이 들어 있어요."} 안 깔아도 ${HELPER_NAME}은 돌아요. 노트북에 파일을 내려받아요.`, file: { itemId: plan.setupItem, name: SETUP_FILE } },
  { text: `노트북에서 글자 창을 하나 더 열고 아래를 쳐서 파일을 기기로 옮겨요. 파일은 노트북의 '다운로드' 폴더에 있어요. ${CHANGE_USER} 비밀번호를 물으면 카드를 만들 때 정한 비밀번호를 쳐요.`, os: { win: `scp "$HOME\\Downloads\\${SETUP_FILE}" ${USER}@${plan.hostname}.local:`, mac: `scp ~/Downloads/${SETUP_FILE} ${USER}@${plan.hostname}.local:` } },
  { text: "앞에서 기기에 들어간 글자 창으로 돌아가 아래를 쳐요. 몇 분 걸리고, 맨 끝에 '다 됐어요'가 보이면 돼요.", copy: `bash ${SETUP_FILE}` },
  ...(plan.slots.length ? [{ text: `비밀 값 칸을 채워요. ${plan.slots.map((x) => `${x.name}: ${x.purpose}`).join(" · ")}. 아래를 쳐서 = 뒤에 값을 넣고 Ctrl+O, Enter, Ctrl+X로 저장해요. 비워 두면 그 값을 쓰는 일은 하지 않아요.`, copy: "nano ~/dalgeurak/secrets.env" }] : [])
];

export function setupHowTo(plan: ComputerPlan): HowTo {
  if (plan.helper) return helperSetupHowTo(plan);
  if (!plan.codeMade) return {
    intro: ["이 기기에서 돌릴 프로그램이 아직 없어요."],
    items: [{ text: "아래의 '코드 만들기'를 눌러요. 다 되면 기기에 넣을 파일 하나와 넣는 순서가 여기에 나와요." }]
  };
  return {
    intro: [`만든 프로그램과 설정이 파일 하나에 들어 있어요. ${plan.codeAbout ? `하는 일: ${plan.codeAbout} ` : ""}기기로 옮겨 한 번 돌리면 끝나요.`],
    items: [
      { text: "노트북에 파일을 내려받아요.", file: { itemId: plan.setupItem, name: SETUP_FILE } },
      { text: "노트북에서 터미널을 새로 열고, 내려받은 폴더로 가요.", copy: "cd ~/Downloads" },
      { text: `아래를 쳐서 파일을 기기로 옮겨요. ${CHANGE_USER} 비밀번호를 물으면 카드를 만들 때 정한 비밀번호를 쳐요.`, copy: `scp ${SETUP_FILE} ${USER}@${plan.hostname}.local:` },
      { text: "앞에서 기기에 들어간 글자 창으로 돌아가 아래를 쳐요. 몇 분 걸리고, 맨 끝에 '다 됐어요'가 보이면 돼요.", copy: `bash ${SETUP_FILE}` },
      ...(plan.secrets ? [{ text: "아래를 쳐서 비밀 값을 채우고 Ctrl+O, Enter, Ctrl+X로 저장해요. 값은 이 기기 안에만 있어요.", copy: "nano ~/dalgeurak/secrets.env" }] : []),
      ...(plan.interfaces.length && !isRaspberryPi(plan.unit.board) ? [{ text: `${plan.interfaces.join(", ")}를 켜요. 켜는 방법은 제조사의 공식 안내에서 찾아요.` }] : plan.interfaces.length ? [{ text: `아래를 치고 3 Interface Options에서 ${plan.interfaces.join(", ")}를 켜요.`, copy: "sudo raspi-config" }] : []),
      ...(plan.secrets || plan.interfaces.length ? [{ text: "바꾼 것이 먹게 다시 켜요. 2~3분 뒤에 다시 들어갈 수 있어요.", copy: "sudo reboot" }] : [])
    ]
  };
}

/** 조립 순서 문서에 쓸 단계. 리눅스 컴퓨터는 만들기 탭의 단계가 곧 문서다. 다른 설계나 아직 가이드가 없으면 null(문서가 자기 순서를 쓴다) */
export function assemblyDocSteps(project: Parameters<typeof computerPlan>[0] & Pick<LocalProject, "buildGuide">): Array<{ id: string; title: string; action: string; doneLook: string }> | null {
  const steps = project.buildGuide?.guide.steps;
  return steps?.length && computerPlan(project) ? steps.map((s) => ({ id: s.id, title: s.title, action: s.action, doneLook: s.doneLook })) : null;
}

// ── 단계 글 ─────────────────────────────────────────────────────────────

/** 방열판을 붙이는 줄. 케이스에 든 것을 알 때는 붙이라고, 모를 때는 들어 있으면 붙이라고 한다. 방열판이 부품 줄에 따로 있으면 그것을 */
export const heatsinkLine = (plan: ComputerPlan): string[] => plan.officialCase || plan.parts.some((p) => p.kind === "heatsink") ? ["방열판 뒤의 얇은 종이를 떼고, 보드 가운데의 가장 큰 은색 칩에 눌러 붙여요."] : [];

type Text = Pick<GuideStep, "title" | "action" | "doneLook" | "mistake" | "minutes"> & { lines?: string[] };
/** 조립 가이드가 없을 때(또는 빠진 일)의 기본 글 */
export function roleText(role: ComputerRole, plan: ComputerPlan): Text {
  const board = plan.parts[0].name;
  const lan = plan.parts.some((p) => p.kind === "lan");
  const adapter = `전원 어댑터의 USB-C 선을 ${board}의 전원 단자(USB-C)에 꽂고, 어댑터를 콘센트에 꽂아요.`;
  if (!isRaspberryPi(plan.unit.board)) {
    if (role === "os_image") return { title: "운영체제 넣기", action: "제조사의 공식 안내를 따라 운영체제를 넣어요.", doneLook: "넣기가 끝났다는 글이 보여요.", mistake: "다른 보드의 운영체제 파일을 넣으면 켜지지 않아요. 보드 이름을 한 번 더 봐요.", minutes: 40 };
    if (role === "insert_card") return { title: "저장 장치 꽂기", action: "운영체제를 넣은 저장 장치를 보드에 꽂아요. 꽂는 자리는 보드 설명서에서 봐요.", doneLook: "저장 장치가 흔들리지 않아요.", mistake: "보드에 붙은 저장 장치(eMMC)를 쓰면 꽂을 것이 없어요. 다음으로 가요.", minutes: 3 };
    if (role === "power") return { title: lan ? "랜선·전원 꽂기" : "전원 꽂기", action: `${lan ? "랜선을 공유기에 꽂고, " : ""}보드 설명서에 적힌 전압의 전원을 정해진 단자에 꽂아요.`, doneLook: "보드에 불이 들어와요.", mistake: "전압이 다른 어댑터는 보드를 망가뜨려요. 꽂기 전에 어댑터에 적힌 V를 봐요.", minutes: 4 };
  }
  switch (role) {
    case "layout": return { title: "꺼내 놓기", action: "상자에 든 것을 모두 꺼내 이름표와 맞춰 봐요.", ...(plan.officialCase ? { lines: ["상자에 든 것을 모두 꺼내 이름표와 맞춰 봐요.", ...(plan.hasFan ? ["케이스는 세 조각이 끼워져 있어요. 맨 위의 뚜껑, 가운데의 팬 틀(팬이 달린 조각), 바닥이에요. 위에서부터 하나씩 떼어 놓아요."] : ["케이스는 조각 여러 개가 끼워져 있어요. 뚜껑을 바닥 틀에서 떼어 놓아요."]), "케이스 상자의 작은 방열판과 고무 발도 버리지 않고 옆에 둬요. 방열판은 보드에, 고무 발은 바닥 밑에 붙여요."] } : plan.hasCase ? { lines: ["상자에 든 것을 모두 꺼내 이름표와 맞춰 봐요.", "케이스는 조각 수가 상품마다 달라요. 이름표에 없는 조각도 버리지 않고 옆에 둬요. 작은 은색 방열판이 있으면 보드를 얹을 때 써요."] } : {}), doneLook: "빠진 것이 없어요.", mistake: "보드는 가장자리를 잡아요. 금속 핀과 칩을 손으로 누르지 않아요.", minutes: 5 };
    case "os_image": return { title: "카드에 운영체제 넣기", action: "노트북에서 microSD 카드에 운영체제를 넣어요.", doneLook: "쓰기가 끝났다는 창이 떠요.", mistake: "쓰다가 오류가 나면 카드를 뺐다가 끝까지 다시 꽂고, 다른 USB 구멍에 꽂아 봐요.", minutes: 20 };
    case "insert_card": return { title: "카드 꽂기", action: `${board}를 뒤집어, 밑면 가장자리의 카드 자리에 microSD 카드를 끝까지 밀어 넣어요.`, lines: [`${board}를 뒤집어요. 밑면 한쪽 끝에 얇은 금속 카드 자리가 있어요.`, "카드의 금색 면이 보드를 보게 해서 끝까지 밀어 넣어요."], doneLook: "카드가 보드 밖으로 조금만 나와 있어요.", mistake: "카드가 안 들어가면 뒤집혔어요. 억지로 밀지 않아요.", minutes: 2 };
    case "seat_board": return { title: "보드 얹기", action: `케이스 바닥 틀에 ${board}를 얹어요.`, lines: [...heatsinkLine(plan), `케이스 바닥 틀에 ${board}를 얹어요.`, "주황으로 표시한 단자들이 케이스의 구멍에 오게 맞춰요."], doneLook: "보드가 흔들리지 않고 단자들이 구멍에 맞아요.", mistake: "보드가 뜨면 방향이 틀렸어요. 단자가 구멍 쪽을 향하는지 봐요.", minutes: 3 };
    case "fan_cable": return { title: "팬 선 꽂기", action: "팬 선의 작은 커넥터를 보드의 FAN 단자에 끝까지 꽂아요.", lines: ["보드에서 FAN 단자를 찾아요. 핀이 두 줄로 선 곳과 USB 단자 사이의 작은 단자예요. 작은 보호 덮개가 끼워져 있으면 손톱으로 위로 뽑아요.", ...fanLines(plan, ["팬 선의 작은 커넥터를 그 단자에 끝까지 꽂아요."])], doneLook: "커넥터가 비스듬하지 않게 끝까지 들어갔어요.", mistake: "안 들어가면 커넥터를 뒤집어 봐요. 한 방향으로만 들어가요.", minutes: 2 };
    case "close_lid": return { title: "뚜껑 닫기", action: "뚜껑을 위에 맞추고 네 모서리를 눌러 끼워요.", ...(plan.officialCase && plan.hasFan ? { lines: ["팬 틀(팬이 달린 조각)을 먼저 얹어요. 팬 선이 틈에 끼지 않게 안으로 넣고, 네 모서리를 눌러 바닥에 끼워요.", "그다음 뚜껑을 팬 틀 위에 맞추고 눌러 덮어요."] } : {}), doneLook: "뚜껑이 뜨지 않아요.", mistake: "안 닫히면 팬 선이 틈에 끼었는지 봐요.", minutes: 2 };
    case "power": return { title: lan ? "랜선·전원 꽂기" : "전원 꽂기", action: lan ? "랜선을 기기의 랜 단자와 공유기의 빈 구멍에 꽂아요." : adapter, ...(lan ? { lines: ["랜선을 기기의 랜 단자와 공유기의 빈 구멍에 꽂아요.", adapter] } : {}), doneLook: "보드의 초록 불이 깜빡여요.", mistake: "빨간 불만 켜지면 전원을 뽑고 microSD 카드가 끝까지 꽂혔는지 봐요.", minutes: lan ? 4 : 2 };
    case "login": return { title: "노트북에서 들어가 보기", action: "노트북의 글자 창에서 이 기기로 들어가요.", doneLook: `글자 창의 맨 앞에 ${plan.hostname}이 보여요.`, mistake: `기기를 찾을 수 없다고 나오면 ${plan.wifi ? "노트북이 같은 집 와이파이에 붙어 있는지" : "노트북이 같은 공유기에 붙어 있는지, 랜 단자 옆 불이 켜졌는지"} 봐요.`, minutes: 10 };
    case "setup": return plan.helper
      ? { title: HELPER_STEP, action: plan.codeMade ? `${HELPER_NAME}과 대장이 만든 프로그램을 이 기기에 깔아요.` : `${HELPER_NAME}을 이 기기에 깔아요.`, doneLook: plan.codeMade ? "글자 창의 맨 끝에 '다 됐어요'가 보여요." : "글자 창에 '설치만 하고 마쳤어요'가 보여요.", mistake: "글자 창이 두 개예요. 맨 앞에 기기 이름이 보이는 것이 기기에 들어간 창이에요.", minutes: plan.codeMade ? 15 : 6 }
      : plan.codeMade ? { title: "설정 넣기", action: "달그락이 만든 파일 하나를 기기로 옮겨 한 번 돌려요.", doneLook: "글자 창의 맨 끝에 '다 됐어요'가 보여요.", mistake: "명령의 사용자 이름 자리를 내 이름으로 바꾸지 않으면 들어가지 않아요.", minutes: 15 }
      : { title: "설정 넣기", action: "기기에서 돌릴 프로그램을 먼저 만들어요.", doneLook: "이 단계에 내려받을 파일과 순서가 나와요.", mistake: "프로그램을 만들기 전에는 기기에 넣을 것이 없어요.", minutes: 15 };
    case "desktop": return { title: "기기 바탕 화면 띄우기", action: "노트북 브라우저에 이 기기의 바탕 화면을 띄워요.", doneLook: "노트북 브라우저 안에 기기의 바탕 화면이 보여요.", mistake: "주소를 열 때와 Raspberry Pi Connect를 열 때 같은 계정으로 로그인해요. 다르면 기기가 안 보여요.", minutes: 8 };
    case "signin": return { title: "달그락 연결 앱 로그인", action: "기기의 바탕 화면에서 달그락 연결 앱에 로그인해요.", doneLook: "이 단계의 연결 표시가 '연결됨'으로 바뀌어요.", mistake: "로그인 창을 노트북 브라우저의 다른 탭에서 찾지 않아요. 띄워 둔 기기의 바탕 화면 안에서 열려요.", minutes: 6 };
    case "verify": return { title: "동작 확인", action: "기기를 껐다 켜고, 저절로 다시 도는지 봐요.", doneLook: plan.helper ? "껐다 켜도 이 단계의 연결 표시가 다시 '연결됨'이 돼요." : "껐다 켜도 프로그램이 저절로 돌고 있어요.", mistake: "전원을 뽑기 전에 글자 창에서 sudo poweroff로 꺼요. 그냥 뽑으면 카드가 상할 수 있어요.", minutes: 5 };
  }
}

export function verifyHowTo(plan: ComputerPlan): HowTo {
  return { items: [
    { text: "기기에 들어간 글자 창에서 아래를 쳐서 꺼요. 비밀번호를 물으면 쳐요. 초록 불이 꺼지고 빨간 불만 남으면 전원 선을 뽑아요.", copy: "sudo poweroff" },
    ...(plan.helper ? [
      { text: "전원 선을 다시 꽂고 3분 기다려요." },
      { text: "이 단계의 연결 표시가 다시 '연결됨'이 되면 저절로 켜진 거예요. 여기서 끝이에요." }
    ] : !plan.codeMade ? [{ text: "전원 선을 다시 꽂고 2~3분 기다린 뒤, 노트북에서 다시 들어가지면 돼요.", copy: `ssh ${USER}@${plan.hostname}.local` }] : [
      { text: "전원 선을 다시 꽂고 2~3분 기다린 뒤, 노트북에서 다시 들어가요.", copy: `ssh ${USER}@${plan.hostname}.local` },
      { text: "아래를 쳐요. '돌고 있어요'가 보이면 껐다 켜도 저절로 도는 거예요.", copy: `bash ${SETUP_FILE} status` }
    ])
  ], ...(plan.helper ? { fallback: { title: "3분이 지나도 '연결됨'이 아니면", items: [
    { text: "노트북에서 다시 들어가요.", copy: `ssh ${USER}@${plan.hostname}.local` },
    { text: "켜질 때 바탕 화면에 저절로 로그인하게 해요. 아무 말 없이 끝나면 된 거예요.", copy: "sudo raspi-config nonint do_boot_behaviour B4" },
    { text: "다시 켜고 3분 기다려요.", copy: "sudo reboot" },
    { text: "그래도 아니면 다시 들어가 아래를 쳐요. 무엇이 안 됐는지 글로 나와요. 그 글을 대장에게 그대로 말해요.", copy: HELPER_LINUX_STATUS }
  ] } } : {}) };
}

/** 써 보기: 답이 이 기기를 거쳐 왔는지 아는 법. 켜져 있는 컴퓨터가 여럿이면 가장 늦게 켠 쪽이 일을 맡는다(연결 앱 README) */
export function helperTryHowTo(plan: ComputerPlan): HowTo {
  return { items: [
    { text: `노트북이나 다른 컴퓨터에서 켜 둔 ${HELPER_NAME}이 있으면 꺼요. 그래야 이 기기만 남아요.` },
    { text: "이 단계의 연결 표시가 '연결됨'인지 봐요." },
    { text: "대장에게 짧게 말을 걸어 답이 오는지 봐요. 답만 보고는 어느 기기가 했는지 알 수 없어요. 다음 줄에서 확인해요." },
    reconnect(plan),
    { text: "글자 창의 맨 앞에 기기 이름이 보이면 아래를 쳐서 기기를 꺼요. 1~2분 뒤 '연결됨'이 사라지면, 이어져 있던 것은 이 기기예요. 꺼져 있을 때 오는 답은 달그락 잔액으로 한 답이에요.", copy: "sudo poweroff" },
    { text: "전원 선을 뽑았다 다시 꽂아요. 3분쯤 뒤 '연결됨'이 돌아오면 끝이에요." }
  ] };
}

/** 이 역할의 단계에 붙이는 따라 하기 카드 */
export function howToFor(role: ComputerRole, plan: ComputerPlan): HowTo | undefined {
  return role === "os_image" ? osImageHowTo(plan) : role === "login" ? loginHowTo(plan) : role === "setup" ? setupHowTo(plan) : role === "desktop" ? desktopHowTo(plan) : role === "signin" ? signinHowTo() : role === "verify" ? verifyHowTo(plan) : undefined;
}

/** 그림에 보일 부품: 이 일이 손대는 것 */
export function partsFor(role: ComputerRole, plan: ComputerPlan): Array<{ ref: string; name: string }> {
  const pick = (...kinds: ComputerPart["kind"][]) => plan.parts.filter((p) => kinds.includes(p.kind)).map((p) => ({ ref: p.ref, name: p.name }));
  switch (role) {
    case "layout": return plan.parts.map((p) => ({ ref: p.ref, name: p.name }));
    case "os_image": return pick("storage", "card_reader");
    case "insert_card": return pick("board", "storage");
    case "seat_board": return pick("board", "case", "heatsink");
    case "fan_cable": return pick("board", "fan", "case");
    case "close_lid": return pick("case");
    case "power": return pick("board", "lan", "power_adapter");
    default: return pick("board");
  }
}
