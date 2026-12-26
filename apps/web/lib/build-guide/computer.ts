import type { AssemblyStep, CircuitComponent, LocalProject } from "../project-types";
import { linuxOf } from "../unit-setup";
import { bundleDir, linuxBundle } from "../units-linux";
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

type P = Pick<LocalProject, "build" | "assembly" | "housing"> & Partial<Pick<LocalProject, "unitSetup" | "buildPlan" | "workflow" | "id" | "name" | "testPlan">>;

/** 딸린 물건의 종류. 회로의 부품 줄에 있어도 선으로 잇지 않는다 */
export type AccessoryKind = "power_adapter" | "case" | "fan" | "storage" | "card_reader" | "heatsink" | "cable";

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
  if (/^(cable|케이블)$/i.test(c.type) || /hdmi\s*케이블|usb\s*케이블|랜\s*케이블|전원\s*케이블/i.test(c.valueOrModel)) return "cable";
  return null;
}
/** 케이스에 팬이 들어 있는지 (이름에 적혀 있을 때만) */
export const caseHasFan = (name: string) => /팬|fan|쿨러|cooler/i.test(name);

const ACCESSORY_NAME: Record<AccessoryKind, string> = { power_adapter: "전원 어댑터", case: "케이스", fan: "팬", storage: "메모리 카드", card_reader: "카드 리더기", heatsink: "방열판", cable: "케이블" };

/** 보드의 쉬운 이름: "Raspberry Pi 5 Model B 4GB" → "라즈베리 파이 5" */
export function boardPlainName(model: string): string {
  const m = /(?:raspberry\s*pi|라즈베리\s*파이)\s*(zero\s*2\s*w?h?|zero\s*w?h?|\d)/i.exec(model);
  if (m) return `라즈베리 파이 ${m[1].replace(/\s+/g, " ").replace(/zero/i, "제로").trim()}`;
  return "보드";
}

export type ComputerPart = { ref: string; name: string; kind: AccessoryKind | "board"; model: string };
export type ComputerPlan = {
  unit: DesignUnit;
  /** 사람에게 보이는 부품들: 보드, 케이스, 팬, 메모리 카드, 전원 어댑터, 카드 리더기 */
  parts: ComputerPart[];
  /** 선으로 잇는 부품(센서·모터)의 ref. 있으면 그 단계는 회로용 단계 그대로 쓴다 */
  wiredRefs: string[];
  /** 부품 번호(U1·PSU1) → 쉬운 이름 */
  nameOf: (ref: string) => string | null;
  hostname: string;
  sshAuth: "public_key" | "password";
  folder: string;
  files: Array<{ itemId: string; name: string; label: string }>;
  service: string;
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
    parts.push({ ref: c.ref, name: kind === "case" && caseHasFan(c.valueOrModel) ? "케이스(팬 포함)" : ACCESSORY_NAME[kind], kind, model: c.valueOrModel });
  }
  // 회로에 없는 딸린 물건: 설계도의 살 것(케이스, 카드 리더기)과 기성품 하우징
  const has = (k: ComputerPart["kind"]) => parts.some((p) => p.kind === k);
  for (const m of project.buildPlan?.modules ?? []) {
    const kind = accessoryKind({ type: "", valueOrModel: m.part });
    if (!kind || kind === "cable" || has(kind)) continue;
    parts.push({ ref: `plan:${kind}`, name: kind === "case" && caseHasFan(m.part) ? "케이스(팬 포함)" : ACCESSORY_NAME[kind], kind, model: m.part });
  }
  const shelf = (project.housing?.regions ?? []).find((r) => r.method === "off_the_shelf" && !r.prepared);
  if (shelf && !has("case")) parts.push({ ref: `region:${shelf.id}`, name: "케이스", kind: "case", model: shelf.name });
  const dupes = new Map<string, number>();
  for (const p of parts) dupes.set(p.name, (dupes.get(p.name) ?? 0) + 1);
  const seen = new Map<string, number>();
  for (const p of parts) if ((dupes.get(p.name) ?? 0) > 1) { const n = (seen.get(p.name) ?? 0) + 1; seen.set(p.name, n); p.name = `${p.name} ${n}`; }
  const byRef = new Map(parts.map((p) => [p.ref, p.name]));
  let linux = { hostname: `dalgeurak-${unit.id.replace(/_/g, "-")}`, sshAuth: "public_key" as "public_key" | "password" };
  let files: ComputerPlan["files"] = [];
  let folder = "";
  try {
    const full = project as LocalProject;
    const l = linuxOf(full, unit); linux = { hostname: l.hostname, sshAuth: l.sshAuth };
    folder = bundleDir(blueprint, unit);
    files = linuxBundle(full, unit).map((f) => ({ itemId: `unit:${unit.id}:${f.name}`, name: f.name, label: f.label }));
  } catch { /* 설정 묶음을 만들 수 없는 설계: 이름만 쓴다 */ }
  const caseParts = parts.filter((p) => p.kind === "case");
  return {
    unit, parts, wiredRefs, nameOf: (ref) => byRef.get(ref) ?? null, hostname: linux.hostname, sshAuth: linux.sshAuth, folder, files,
    service: `dalgeurak-${unit.id.replace(/_/g, "-")}.service`,
    hasCase: caseParts.length > 0, hasFan: has("fan") || caseParts.some((p) => caseHasFan(p.model)), hasStorage: true, hasReader: has("card_reader")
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

// ── 조립 가이드의 단계가 무슨 일인지 ────────────────────────────────────

const ROLE_TEXT: Array<[ComputerRole, RegExp]> = [
  ["os_image", /imager|이미저|운영\s*체제[^.]{0,14}(넣|굽|구워|쓰|설치)|\bOS\b[^.]{0,10}(넣|굽|구워|쓰|설치)|이미지[^.]{0,8}(굽|구워|쓰)/i],
  ["fan_cable", /(팬|쿨러|fan)[^.]{0,16}(선|커넥터|케이블|단자)[^.]{0,24}(꽂|끼|연결|잇)|(팬|fan)\s*(선|커넥터)/i],
  ["insert_card", /(메모리\s*카드|micro\s*-?sd|sd\s*카드|카드)[^.]{0,40}(꽂|밀어|끼워|넣)/i],
  ["close_lid", /(뚜껑|덮개|윗판|상판|커버)[^.]{0,24}(닫|덮|끼워|눌러|씌)/],
  ["login", /ssh|원격[^.]{0,10}(접속|들어)|접속\s*명령|노트북에서\s*들어|터미널[^.]{0,30}(쳐|입력|들어)/i],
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
  const byText = ROLE_TEXT.find(([, re]) => re.test(body))?.[0] ?? null;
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
export const ROLE_RANK: Record<ComputerRole, number> = { layout: 0, os_image: 1, insert_card: 2, seat_board: 3, fan_cable: 4, close_lid: 6, power: 7, login: 8, setup: 9, verify: 10 };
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
  for (const role of ["login", "setup", "verify"] as const) { const i = at(role); if (i >= 0 && power >= 0 && i < power) add("use_before_power", i, "전원을 넣기 전에는 기기에 들어갈 수 없어요."); }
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

export function osImageHowTo(plan: ComputerPlan): HowTo {
  const keyOnly = plan.sshAuth === "public_key";
  return {
    intro: ["메모리 카드가 이 컴퓨터의 저장 장치예요.", "노트북에서 카드에 운영체제를 미리 넣어 두면, 화면과 키보드 없이도 처음부터 켜져요."],
    items: [
      { text: "노트북에서 공식 프로그램 Raspberry Pi Imager를 내려받아 설치해요.", link: { url: IMAGER_URL, label: "Imager 내려받기 (공식)" } },
      { text: plan.hasReader ? "메모리 카드를 카드 리더기에 끼워 노트북에 꽂아요." : "메모리 카드를 노트북에 꽂아요. 카드 구멍이 없으면 카드 리더기를 써요." },
      { text: `Imager를 열고 차례로 골라요. 기기: ${plan.unit.board} → 운영체제: Raspberry Pi OS (64-bit), 화면을 달지 않으면 Lite → 저장 장치: 꽂은 카드.` },
      { text: "설정 화면이 열리면 기기 이름(Hostname)에 아래 글자를 넣어요.", copy: plan.hostname },
      { text: "사용자 이름과 비밀번호를 직접 정해요. 집 와이파이 이름과 비밀번호도 여기에 넣어요. 이 값들은 달그락 대화에는 적지 않아요." },
      keyOnly
        ? { text: "원격 접속(SSH)을 켜고 '공개 열쇠로만'을 골라요. 열쇠 파일은 비밀번호 대신 쓰는 파일이에요. 없으면 노트북의 터미널(글자 창)에서 아래를 치고 Enter만 눌러 만들어요. 생긴 파일 가운데 이름이 .pub로 끝나는 것의 내용을 붙여 넣어요.", copy: "ssh-keygen" }
        : { text: "원격 접속(SSH)을 켜고 '비밀번호로'를 골라요." },
      { text: "쓰기를 눌러요. 다 됐다는 창이 뜨면 카드를 빼요." }
    ]
  };
}

export function loginHowTo(plan: ComputerPlan): HowTo {
  const check = plan.files.find((f) => /점검표/.test(f.name));
  return {
    intro: ["화면이 없는 컴퓨터라 노트북의 글자 창으로 들어가요.", "노트북과 이 기기가 같은 집 와이파이에 있어야 해요."],
    items: [
      { text: "전원을 꽂고 2~3분 기다려요. 처음 켤 때는 오래 걸려요." },
      { text: "노트북에서 터미널(글자 창)을 열어요. 윈도우는 시작 메뉴에서 PowerShell, 맥은 터미널을 찾아요." },
      { text: "아래를 쳐서 기기가 보이는지 봐요. 답이 줄줄이 오면 보이는 거예요. Ctrl+C로 멈춰요.", copy: `ping ${plan.hostname}.local` },
      { text: `아래를 쳐서 들어가요. ${USER} 자리는 Imager에서 정한 사용자 이름으로 바꿔요.`, copy: `ssh ${USER}@${plan.hostname}.local` },
      { text: "처음에는 이 기기를 믿을지 물어요. yes를 치고 Enter를 눌러요." },
      ...(check ? [{ text: "더 자세한 순서는 점검표에 있어요.", file: { itemId: check.itemId, name: check.name } }] : [])
    ]
  };
}

export function setupHowTo(plan: ComputerPlan): HowTo {
  const copy = plan.files.filter((f) => !/\.md$/.test(f.name));
  const script = copy.find((f) => /setup\.sh$/.test(f.name));
  return {
    intro: ["설정 묶음은 달그락이 이 기기에 맞춰 만든 파일들이에요.", "기기로 옮겨 한 번 돌리면 필요한 프로그램을 깔고, 켜질 때마다 저절로 돌게 해 줘요.", "비밀번호는 들어 있지 않아요. 필요한 값은 돌리는 도중에 직접 넣어요."],
    items: [
      { text: `아래 파일 ${copy.length}개를 노트북의 한 폴더에 내려받아요.` },
      ...copy.map((f) => ({ text: f.label, file: { itemId: f.itemId, name: f.name } })),
      { text: `그 폴더에서 터미널을 열고 아래를 쳐서 파일을 기기로 옮겨요. ${USER} 자리는 내 사용자 이름으로 바꿔요.`, copy: `scp ${copy.map((f) => f.name).join(" ")} ${USER}@${plan.hostname}.local:` },
      { text: "기기에 들어간 글자 창에서 아래를 쳐요. 멈춰서 물어보는 것은 화면의 말대로 해요.", copy: `bash ${script?.name ?? "first-boot-setup.sh"}` },
      { text: "아래를 쳐서 프로그램이 도는지 봐요. active (running)이 보이면 돼요.", copy: `sudo systemctl status ${plan.service}` }
    ]
  };
}

// ── 단계 글 ─────────────────────────────────────────────────────────────

type Text = Pick<GuideStep, "title" | "action" | "doneLook" | "mistake" | "minutes"> & { lines?: string[] };
/** 조립 가이드가 없을 때(또는 빠진 일)의 기본 글 */
export function roleText(role: ComputerRole, plan: ComputerPlan): Text {
  const board = plan.parts[0].name;
  switch (role) {
    case "layout": return { title: "꺼내 놓기", action: "상자에서 꺼내 이름표와 맞춰 봐요.", doneLook: "빠진 것이 없어요.", mistake: "보드는 가장자리를 잡아요. 금속 핀과 칩을 손으로 누르지 않아요.", minutes: 5 };
    case "os_image": return { title: "카드에 운영체제 넣기", action: "노트북에서 메모리 카드에 운영체제를 넣어요.", doneLook: "쓰기가 끝났다는 창이 떠요.", mistake: "쓰다가 오류가 나면 카드를 뺐다가 끝까지 다시 꽂고, 다른 USB 구멍에 꽂아 봐요.", minutes: 20 };
    case "insert_card": return { title: "카드 꽂기", action: `${board}를 뒤집어, 밑면 가장자리의 카드 자리에 메모리 카드를 끝까지 밀어 넣어요.`, lines: [`${board}를 뒤집어요. 밑면 한쪽 끝에 얇은 금속 카드 자리가 있어요.`, "카드의 금색 접점이 보드 쪽을 보게 해서 끝까지 밀어 넣어요."], doneLook: "카드가 보드 밖으로 조금만 나와 있어요.", mistake: "카드가 안 들어가면 뒤집혔어요. 억지로 밀지 않아요.", minutes: 2 };
    case "seat_board": return { title: "보드 얹기", action: `케이스 바닥 틀에 ${board}를 얹어요.`, lines: [`케이스 바닥 틀에 ${board}를 얹어요.`, "USB·랜 단자와 전원 단자가 케이스의 구멍 쪽으로 가게 맞춰요."], doneLook: "보드가 흔들리지 않고 단자들이 구멍에 맞아요.", mistake: "보드가 뜨면 방향이 틀렸어요. 단자가 구멍 쪽을 향하는지 봐요.", minutes: 3 };
    case "fan_cable": return { title: "팬 선 꽂기", action: "팬에서 나온 작은 흰 커넥터를 보드의 'FAN' 단자에 끝까지 꽂아요.", doneLook: "커넥터가 비스듬하지 않게 끝까지 들어갔어요.", mistake: "안 들어가면 커넥터를 뒤집어 봐요. 한 방향으로만 들어가요.", minutes: 2 };
    case "close_lid": return { title: "뚜껑 닫기", action: "뚜껑을 위에 맞추고 네 모서리를 눌러 끼워요.", doneLook: "뚜껑이 뜨지 않아요.", mistake: "안 닫히면 팬 선이 틈에 끼었는지 봐요.", minutes: 2 };
    case "power": return { title: "전원 꽂기", action: `전원 어댑터의 USB-C 선을 ${board}의 전원 단자(USB-C)에 꽂고, 어댑터를 콘센트에 꽂아요.`, doneLook: "보드의 초록 불이 깜빡여요.", mistake: "빨간 불만 켜지면 전원을 뽑고 메모리 카드가 끝까지 꽂혔는지 봐요.", minutes: 2 };
    case "login": return { title: "노트북에서 들어가 보기", action: "노트북의 글자 창에서 이 기기로 들어가요.", doneLook: `글자 창의 맨 앞에 ${plan.hostname}이 보여요.`, mistake: "기기를 찾을 수 없다고 나오면 노트북이 같은 집 와이파이에 붙어 있는지 봐요.", minutes: 10 };
    case "setup": return { title: "설정 넣기", action: "달그락이 만든 설정 묶음을 기기로 옮겨 한 번 돌려요.", doneLook: "active (running)이 보여요.", mistake: "명령의 사용자 이름 자리를 내 이름으로 바꾸지 않으면 들어가지 않아요.", minutes: 15 };
    case "verify": return { title: "동작 확인", action: "전원을 뺐다가 다시 꽂고, 2~3분 뒤에 다시 들어가 봐요.", doneLook: "껐다 켜도 프로그램이 저절로 돌고 있어요.", mistake: "전원을 뽑기 전에 글자 창에서 sudo poweroff로 꺼요. 그냥 뽑으면 카드가 상할 수 있어요.", minutes: 5 };
  }
}

export function verifyHowTo(plan: ComputerPlan): HowTo {
  return { items: [
    { text: "기기에 들어간 글자 창에서 아래를 쳐서 꺼요. 초록 불이 꺼지면 전원 선을 뽑아요.", copy: "sudo poweroff" },
    { text: "전원 선을 다시 꽂고 2~3분 기다린 뒤, 노트북에서 다시 들어가요.", copy: `ssh ${USER}@${plan.hostname}.local` },
    { text: "아래를 쳐요. active (running)이 보이면 껐다 켜도 저절로 도는 거예요.", copy: `sudo systemctl status ${plan.service}` }
  ] };
}

/** 이 역할의 단계에 붙이는 따라 하기 카드 */
export function howToFor(role: ComputerRole, plan: ComputerPlan): HowTo | undefined {
  return role === "os_image" ? osImageHowTo(plan) : role === "login" ? loginHowTo(plan) : role === "setup" ? setupHowTo(plan) : role === "verify" ? verifyHowTo(plan) : undefined;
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
    case "power": return pick("board", "power_adapter");
    default: return pick("board");
  }
}
