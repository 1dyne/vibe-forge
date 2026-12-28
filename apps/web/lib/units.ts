import { looksLinuxBoard } from "./linux-device";
import { z } from "zod";
import { MAX_LINKS, MAX_LOOP_STEPS, MAX_NETS, MAX_UNIT_COUNT, MAX_UNIT_PARTS, MAX_UNIT_PINS, MAX_UNITS } from "./limits";
import { codeFilename, codeLang, knownRole, pinRole, platformId } from "./firmware-kinds";
import type { BuildBlueprint, CircuitComponent, CircuitNet, DataContract, FirmwarePlatform, LocalProject, PinAssignment, RuleCheck } from "./project-types";
import { boardCardByName, findCard } from "./parts/catalog";
import { ToolError } from "./tool-kit";
import { isRadio, knownTransport, transportLabel, transportOf } from "./contract-kinds";

// 코드가 올라가는 장치(unit).
//
// 프로젝트 하나에 보드가 여럿이면(모터 보드 + 리눅스 컴퓨터) 장치마다 보드·역할·핀 배치·코드·올리는 방법이 따로 있다.
// 같은 장치를 여러 대 만들면(센서 노드 6개) 코드는 한 벌이고, 대수와 한 대마다 다른 값(노드 번호·몸의 위치)만 따로 둔다.
// 장치 사이의 연결(선·USB·무선, 전원과 공통 접지)은 links에 둔다.
//
// 회로(blueprint)에 units가 없으면 예전 그대로 보드 하나 = 장치 하나로 읽는다(unitsOf).
// node 전용 기능을 쓰지 않는다: 화면이 그대로 가져다 쓴다.

/** 올리는 방법. 아는 방법(UPLOAD_LABEL)이면 순서를 안내하고, 그 밖의 방법(OTA, 굽기 도구)은 적힌 그대로 보인다 */
export type UnitUpload = string;
import { uploadLabel } from "./firmware-kinds";
export { UPLOAD_LABEL, uploadLabel } from "./firmware-kinds";

/** 같은 장치 여러 대 가운데 한 대. settings는 그 한 대에만 다른 값(노드 번호, 몸의 위치 등) */
export type UnitInstance = { id: string; label: string; settings: Record<string, string> };

export type DesignUnit = {
  id: string;
  name: string;
  role: string;
  /** 회로에서 이 장치의 보드 부품 */
  boardRef: string;
  /** 사람이 읽는 보드 이름 */
  board: string;
  platform: FirmwarePlatform;
  /** 같은 장치를 몇 대 만드는지 */
  count: number;
  instances: UnitInstance[];
  /** 이 장치에 속한 부품(보드 포함). 전지처럼 여러 장치가 함께 쓰는 부품은 어디에도 넣지 않는다 */
  refs: string[];
  firmware: { behavior: string; pinAssignments: PinAssignment[]; loopSteps: string[] };
  upload: { method: UnitUpload; note: string };
};

/** 연결 방식. 아는 이름(LINK_LABEL)이면 검사가 붙고, 그 밖의 방식(LoRa, CAN, I2S, 적외선)도 적은 그대로 둔다 */
export type LinkKind = string;
export const WIRED: LinkKind[] = ["uart", "i2c", "spi", "gpio"];
export const LINK_LABEL: Record<string, string> = { uart: "시리얼 선(UART)", i2c: "I2C 선", spi: "SPI 선", gpio: "신호선", usb: "USB 선", wifi: "와이파이", ble: "블루투스", espnow: "ESP-NOW 무선", wireless: "무선" };
export const linkLabel = (kind: LinkKind): string => LINK_LABEL[kind] ?? transportLabel(kind);
const LINK_ALIAS: Record<string, string> = { espnow: "espnow", serial: "uart", uart: "uart", bluetooth: "ble", ble: "ble", wifi: "wifi", usb: "usb", i2c: "i2c", spi: "spi", gpio: "gpio", wireless: "wireless" };
const linkKind = (raw: string): string => LINK_ALIAS[raw.toLowerCase().replace(/[^a-z0-9]/g, "")] ?? raw.trim();
/** 선 없이 잇는 연결인가 */
export const isWireless = (kind: LinkKind): boolean => ["wifi", "ble", "espnow", "wireless"].includes(kind) || (!LINK_LABEL[kind] && isRadio(kind));
/** 장치가 아닌 상대(이미 가진 컴퓨터·휴대폰·인터넷 서비스) */
export const EXTERNAL = ["pc", "phone", "cloud"] as const;
export const EXTERNAL_LABEL: Record<string, string> = { pc: "컴퓨터", phone: "휴대폰", cloud: "인터넷 서비스" };

export type UnitLink = {
  id: string;
  from: string;
  /** 장치 id, 또는 pc·phone·cloud */
  to: string;
  kind: LinkKind;
  /** 회로에서 이 연결에 해당하는 신호선. driver는 그 선을 구동하는 장치(양쪽이 다 구동하면 비운다) */
  signals: Array<{ net: string; driver?: string }>;
  /** 두 장치의 전압 레벨이 다를 때 사이에 넣은 레벨 변환 부품 */
  levelShifter?: string;
  /** 한 장치가 다른 장치에 전원을 줄 때: 주는 장치, 회로의 전원선, 전압 */
  power?: { from: string; net: string; voltage: number };
  note: string;
};

const ID = z.string().regex(/^[a-z][a-z0-9_]{0,23}$/, "영문 소문자로 시작하는 id (예: motor, pi, node)");
const REF = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,15}$/);
const PinSchema = z.object({ symbol: z.string().min(1).max(40), pin: z.number().int().min(0).max(255), role: z.string().trim().min(1).max(60) }).strict();
const InstanceSchema = z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,23}$/), label: z.string().min(1).max(60), settings: z.record(z.string().regex(/^[A-Z][A-Z0-9_]{0,31}$/, "설정 이름은 영문 대문자와 밑줄 (예: NODE_ID)"), z.string().max(80)) }).strict();
export const InstancesSchema = z.array(InstanceSchema).max(MAX_UNIT_COUNT);

export const UnitInputSchema = z.object({
  id: ID,
  name: z.string().min(1).max(60),
  role: z.string().min(1).max(300),
  boardRef: REF,
  platform: z.string().trim().min(1).max(60).optional(),
  count: z.number().int().min(1).max(MAX_UNIT_COUNT).optional(),
  instances: InstancesSchema.optional(),
  refs: z.array(REF).max(MAX_UNIT_PARTS).optional(),
  behavior: z.string().min(1).max(1200),
  pinAssignments: z.array(PinSchema).max(MAX_UNIT_PINS),
  loopSteps: z.array(z.string().min(1).max(200)).min(1).max(MAX_LOOP_STEPS),
  upload: z.object({ method: z.string().trim().min(1).max(120), note: z.string().max(600).optional() }).strict().optional()
}).strict();
export const LinkInputSchema = z.object({
  id: ID.optional(),
  from: ID,
  to: z.string().regex(/^[a-z][a-z0-9_]{0,23}$/),
  kind: z.string().trim().min(1).max(60),
  signals: z.array(z.object({ net: z.string().min(1).max(40), driver: ID.optional() }).strict()).max(MAX_NETS).optional(),
  levelShifter: REF.optional(),
  power: z.object({ from: ID, net: z.string().min(1).max(40), voltage: z.number().min(1).max(24) }).strict().optional(),
  note: z.string().max(200).optional()
}).strict();
export type UnitInput = z.infer<typeof UnitInputSchema>;
export type LinkInput = z.infer<typeof LinkInputSchema>;

/** 도구가 사용자(모델)에게 그대로 보여 줄 거절 */
export class UnitError extends ToolError {}

export const unitJsonSchema = {
  type: "array", maxItems: MAX_UNITS,
  description: "코드가 올라가는 장치들. 보드가 둘 이상이거나 같은 장치를 여러 대 만들면 꼭 쓴다. 쓰면 맨 위의 board·behavior·pinAssignments·loopSteps는 첫 장치의 것으로 갈음된다.",
  items: { type: "object", additionalProperties: false, required: ["id", "name", "role", "boardRef", "behavior", "pinAssignments", "loopSteps"], properties: {
    id: { type: "string", description: "영문 소문자 id (예: motor, pi, node)" }, name: { type: "string", description: "사람이 읽는 이름 (예: 모터 보드)" }, role: { type: "string" },
    boardRef: { type: "string", description: "components에서 이 장치의 보드 부품 ref" },
    platform: { type: "string", description: "arduino, micropython, linux. 다른 방식도 그대로 적는다(예: ESP-IDF, CircuitPython). 비우면 보드 이름으로 정한다" },
    count: { type: "integer", description: "같은 장치를 몇 대 만드는지 (기본 1). 코드는 한 벌이다" },
    instances: { type: "array", description: "한 대마다 다른 값. 비우면 서버가 1번부터 번호(UNIT_ID)를 매긴다", items: { type: "object", additionalProperties: false, required: ["id", "label", "settings"], properties: { id: { type: "string" }, label: { type: "string", description: "예: 왼쪽 손목" }, settings: { type: "object", description: "예: {\"UNIT_ID\":\"1\",\"BODY_PART\":\"left_wrist\"}", additionalProperties: { type: "string" } } } } },
    refs: { type: "array", items: { type: "string" }, description: "이 장치에 속한 부품 ref (보드 포함). 여러 장치가 함께 쓰는 전지는 넣지 않는다" },
    behavior: { type: "string" },
    pinAssignments: { type: "array", items: { type: "object", additionalProperties: false, required: ["symbol", "pin", "role"], properties: { symbol: { type: "string" }, pin: { type: "integer" }, role: { type: "string", description: "digital_input, analog_input, digital_output, pwm_output, servo. 다른 쓰임도 그대로 적는다(예: i2c_sda, i2s_bck, touch)" } } } },
    loopSteps: { type: "array", items: { type: "string" } },
    upload: { type: "object", additionalProperties: false, required: ["method"], properties: { method: { type: "string", description: "usb_web, usb_ide, usb_drive, ssh_copy. 다른 방법도 그대로 적는다(예: OTA 무선, ST-LINK)" }, note: { type: "string" } } }
  } }
} as const;
export const linkJsonSchema = {
  type: "array", maxItems: MAX_LINKS,
  description: "장치 사이의 연결. 같은 장치 여러 대끼리 서로 말하면 from과 to에 같은 id를 적는다. 선으로 이으면(uart·i2c·spi·gpio) signals에 회로의 신호선 이름을 적는다. 서버가 공통 접지와 전압 레벨을 검사한다.",
  items: { type: "object", additionalProperties: false, required: ["from", "to", "kind"], properties: {
    id: { type: "string" }, from: { type: "string", description: "장치 id" }, to: { type: "string", description: "장치 id, 또는 pc·phone·cloud. 그 밖의 바깥 기기도 영문 소문자 이름으로 적는다(예: tablet, game_console)" },
    kind: { type: "string", description: "uart, i2c, spi, gpio, usb, wifi, ble, espnow, wireless. 다른 방식도 그대로 적는다(예: LoRa, CAN, I2S). 모르는 방식은 검사하지 않았다고 알려 준다" },
    signals: { type: "array", items: { type: "object", additionalProperties: false, required: ["net"], properties: { net: { type: "string", description: "nets의 이름" }, driver: { type: "string", description: "이 선에 신호를 내보내는 장치 id. 양쪽이 다 내보내면 비운다" } } } },
    levelShifter: { type: "string", description: "전압 레벨이 다를 때 사이에 넣은 레벨 변환 부품의 ref" },
    power: { type: "object", additionalProperties: false, required: ["from", "net", "voltage"], properties: { from: { type: "string", description: "전원을 주는 장치 id" }, net: { type: "string" }, voltage: { type: "number" } } },
    note: { type: "string" }
  } }
} as const;

// Raspberry Pi boards run Linux and Python, the Pico runs MicroPython unless
// Arduino is asked for; everything else here is an Arduino-framework board.
export function platformFor(board: string, requested?: FirmwarePlatform): FirmwarePlatform {
  if (requested) return platformId(requested);
  if (/pico|피코/i.test(board)) return "micropython";
  if (/raspberry\s*pi|라즈베리\s*파이|pi\s*zero|pi\s*[345]/i.test(board) || looksLinuxBoard(board)) return "linux";
  // 이름만으로 모르면 부품 카드에 적힌 플랫폼을 따른다 (예: "Zero 2 WH" → linux)
  const fromCard = boardCardByName(board)?.board?.platform;
  if (fromCard) return fromCard;
  return "arduino";
}

/** 브라우저에서 올릴 수 있는 보드(ESP32 계열). firmware-shared의 BOARD_FLASH와 같은 목록이어야 한다 */
const WEB_FLASH = new Set(["esp32-devkit-v1", "xiao-esp32s3-sense", "m5stack-atoms3-lite"]);
function defaultUpload(platform: FirmwarePlatform, catalogId: string | undefined): UnitUpload {
  if (platform === "linux") return "ssh_copy";
  if (platform === "micropython") return "usb_drive";
  if (platform !== "arduino") return codeLang(platform) === "python" ? "usb_drive" : `${platform}의 방법으로 올려요`;
  return catalogId && WEB_FLASH.has(catalogId) ? "usb_web" : "usb_ide";
}

const numbered = (count: number): UnitInstance[] => Array.from({ length: count }, (_, i) => ({ id: String(i + 1), label: `${i + 1}번`, settings: { UNIT_ID: String(i + 1) } }));

/** 제출된 장치·연결을 회로와 맞춰 보고 저장할 모양으로 만든다. 맞지 않으면 UnitError(이유와 고칠 방법) */
export function normalizeUnits(components: CircuitComponent[], nets: CircuitNet[], unitsIn: UnitInput[], linksIn: LinkInput[]): { units: DesignUnit[]; links: UnitLink[] } {
  const byRef = new Map(components.map((c) => [c.ref, c]));
  const ids = unitsIn.map((u) => u.id);
  if (new Set(ids).size !== ids.length) throw new UnitError("장치 id가 겹쳐요. 장치마다 다른 id를 주세요.");
  for (const x of EXTERNAL) if (ids.includes(x)) throw new UnitError(`'${x}'는 이미 가진 ${EXTERNAL_LABEL[x]}를 뜻하는 이름이라 장치 id로 쓸 수 없어요.`);
  const owner = new Map<string, string>();
  const units = unitsIn.map((u): DesignUnit => {
    const board = byRef.get(u.boardRef);
    if (!board) throw new UnitError(`장치 '${u.name}'의 보드 ${u.boardRef}가 회로의 부품(components)에 없어요.`);
    const refs = [...new Set([u.boardRef, ...(u.refs ?? [])])];
    for (const r of refs) {
      if (!byRef.has(r)) throw new UnitError(`장치 '${u.name}'의 부품 ${r}가 회로의 부품(components)에 없어요.`);
      if (owner.has(r)) throw new UnitError(`부품 ${r}가 장치 '${owner.get(r)}'와 '${u.id}' 둘 다에 들어 있어요. 한 부품은 한 장치에만 넣고, 함께 쓰는 전지는 어디에도 넣지 마세요.`);
      owner.set(r, u.id);
    }
    const count = u.count ?? 1;
    const given = u.instances ?? [];
    if (given.length && given.length !== count) throw new UnitError(`장치 '${u.name}'는 ${count}대인데 한 대마다의 값(instances)은 ${given.length}개예요. 대수만큼 적거나 비워 주세요(비우면 1번부터 번호를 매겨요).`);
    if (new Set(given.map((i) => i.id)).size !== given.length) throw new UnitError(`장치 '${u.name}'의 instances id가 겹쳐요.`);
    // 아는 쓰임끼리 겹치면 코드가 틀린 것이다. 모르는 쓰임(I2C·SPI처럼 여러 부품이 함께 쓰는 선)은 같은 핀이 여러 번 나올 수 있다
    const pins = u.pinAssignments.filter((p) => knownRole(pinRole(p.role))).map((p) => `${pinRole(p.role) === "analog_input" ? "A" : ""}${p.pin}`);
    if (new Set(pins).size !== pins.length) throw new UnitError(`장치 '${u.name}'의 코드가 같은 핀 번호를 두 번 써요. 한 핀에는 한 가지 일만 주세요.`);
    const platform = platformFor(board.valueOrModel, u.platform);
    return {
      id: u.id, name: u.name, role: u.role, boardRef: u.boardRef, board: board.valueOrModel, platform, count,
      instances: given.length ? given.map((i) => ({ id: i.id, label: i.label, settings: { ...i.settings } })) : count > 1 ? numbered(count) : [],
      refs,
      firmware: { behavior: u.behavior, pinAssignments: u.pinAssignments.map((p) => ({ ...p, role: pinRole(p.role) })), loopSteps: u.loopSteps },
      upload: { method: u.upload?.method ?? defaultUpload(platform, board.catalogId), note: u.upload?.note ?? "" }
    };
  });
  const netNames = new Set(nets.map((n) => n.name));
  // 바깥 기기에서 장치로 적은 연결은 장치가 앞에 오게 돌린다(검사와 코드는 from을 장치로 읽는다)
  const links = linksIn.map((l) => (!ids.includes(l.from) && ids.includes(l.to) ? { ...l, from: l.to, to: l.from } : l)).map((l, i): UnitLink => {
    if (!ids.includes(l.from)) throw new UnitError(`연결의 from '${l.from}'은 장치 id가 아니에요. 장치: ${ids.join(", ")}`);
    for (const s of l.signals ?? []) {
      if (!netNames.has(s.net)) throw new UnitError(`연결 ${l.from} ↔ ${l.to}의 신호선 '${s.net}'이 회로의 nets에 없어요.`);
      if (s.driver && s.driver !== l.from && s.driver !== l.to) throw new UnitError(`신호선 '${s.net}'의 driver '${s.driver}'는 이 연결의 두 장치 가운데 하나여야 해요.`);
    }
    if (l.levelShifter && !byRef.has(l.levelShifter)) throw new UnitError(`레벨 변환 부품 ${l.levelShifter}가 회로의 부품(components)에 없어요.`);
    if (l.power && !netNames.has(l.power.net)) throw new UnitError(`연결 ${l.from} ↔ ${l.to}의 전원선 '${l.power.net}'이 회로의 nets에 없어요.`);
    if (l.power && l.power.from !== l.from && l.power.from !== l.to) throw new UnitError("전원을 주는 장치(power.from)는 이 연결의 두 장치 가운데 하나여야 해요.");
    return { id: l.id ?? `${l.from}_${l.to}${linksIn.filter((x, k) => k < i && x.from === l.from && x.to === l.to).length ? `_${i + 1}` : ""}`, from: l.from, to: l.to, kind: linkKind(l.kind), signals: (l.signals ?? []).map((s) => ({ net: s.net, ...(s.driver ? { driver: s.driver } : {}) })), ...(l.levelShifter ? { levelShifter: l.levelShifter } : {}), ...(l.power ? { power: l.power } : {}), note: l.note ?? "" };
  });
  if (new Set(links.map((l) => l.id)).size !== links.length) throw new UnitError("연결 id가 겹쳐요.");
  return { units, links };
}

const norm = (t: string | null | undefined) => (t ?? "").toLowerCase().replace(/[^a-z0-9가-힣]/g, "");

/** 회로에 적힌 보드 이름과 가장 잘 맞는 보드 부품 (장치를 따로 적지 않은 예전 회로용) */
export function legacyBoardRef(blueprint: Pick<BuildBlueprint, "board" | "components">): string | null {
  const boards = (blueprint.components ?? []).filter((c) => findCard(c.catalogId)?.type === "board" || /^(board|controller|computer)$/i.test(c.type));
  const named = norm(blueprint.board);
  const hit = boards.find((c) => { const v = norm(c.valueOrModel); const m = norm(findCard(c.catalogId)?.model ?? ""); return named.length > 2 && ((v.length > 2 && (named.includes(v) || v.includes(named))) || (m.length > 2 && (named.includes(m) || m.includes(named)))); });
  return (hit ?? boards[0])?.ref ?? null;
}

export const LEGACY_UNIT_ID = "main";

/** 이 회로의 장치들. units가 없는 예전 회로는 보드 하나짜리 장치 하나로 읽는다 */
export function unitsOf(blueprint: BuildBlueprint | null | undefined): DesignUnit[] {
  if (!blueprint) return [];
  if (blueprint.units?.length) return blueprint.units;
  // 예전에 저장된 회로는 빠진 칸이 있을 수 있다. 없는 칸은 빈 값으로 읽는다
  const components = blueprint.components ?? [];
  const boardRef = legacyBoardRef(blueprint);
  const catalogId = components.find((c) => c.ref === boardRef)?.catalogId;
  const fw = blueprint.firmware as BuildBlueprint["firmware"] | undefined;
  const platform = fw?.platform ?? "arduino";
  const board = blueprint.board ?? "보드";
  return [{
    id: LEGACY_UNIT_ID, name: board, role: fw?.behavior ?? "", boardRef: boardRef ?? "", board, platform, count: 1, instances: [],
    refs: components.map((c) => c.ref),
    firmware: { behavior: fw?.behavior ?? "", pinAssignments: fw?.pinAssignments ?? [], loopSteps: fw?.loopSteps ?? [] },
    upload: { method: defaultUpload(platform, catalogId), note: "" }
  }];
}
export const linksOf = (blueprint: BuildBlueprint | null | undefined): UnitLink[] => blueprint?.links ?? [];
/** 장치를 따로 적은 설계인가(보드가 여럿이거나 같은 장치 여러 대) */
export const hasUnits = (blueprint: BuildBlueprint | null | undefined): boolean => Boolean(blueprint?.units?.length);
export const isMulti = (blueprint: BuildBlueprint | null | undefined): boolean => (blueprint?.units?.length ?? 0) > 1;
export function unitById(blueprint: BuildBlueprint | null | undefined, id: string | null | undefined): DesignUnit | null {
  const units = unitsOf(blueprint);
  return (id ? units.find((u) => u.id === id) : units[0]) ?? null;
}
export const unitCatalogId = (blueprint: BuildBlueprint | null | undefined, unit: DesignUnit | null): string | undefined => blueprint?.components?.find((c) => c.ref === unit?.boardRef)?.catalogId;
export const partnerName = (blueprint: BuildBlueprint | null | undefined, id: string): string => EXTERNAL_LABEL[id] ?? unitById(blueprint, id)?.name ?? id;

/** 장치의 파일이 놓이는 폴더. 장치를 따로 적지 않은 예전 회로는 폴더 없이 예전 이름 그대로다 */
export const unitDir = (blueprint: BuildBlueprint | null | undefined, unit: DesignUnit): string => hasUnits(blueprint) ? `units/${unit.id}/` : "";
export function firmwareFilename(blueprint: BuildBlueprint | null | undefined, unit: DesignUnit): string {
  if (!hasUnits(blueprint)) return codeFilename(unit.platform, "dalgeurak_firmware.ino");
  return `${unitDir(blueprint, unit)}${codeFilename(unit.platform, `${unit.id}_firmware.ino`)}`;
}

/** 번호 파일의 지문을 낼 글: 설명 두 줄은 빼고 예전 글로 센다. 설명만 다듬었는데 '설계가 바뀌었다'고 모든 프로젝트를 다시 보게 하지 않는다 */
export function configForBasis(unit: DesignUnit, content: string): string {
  const lines = content.split("\n"), py = lines[0].startsWith("#"), mark = py ? "#" : "//";
  if (!lines[0].startsWith(`${mark} ${unit.name}: 같은 코드를`)) return content;
  const old = py
    ? [`# ${unit.name}: 같은 코드를 ${unit.count}대에 넣어요. 넣기 전에 아래 UNIT_INDEX만 그 한 대의 번호로 바꿔요.`, "# 번호를 바꾸지 않으면 두 대가 같은 장치인 척해요."]
    : [`// ${unit.name}: 같은 코드를 ${unit.count}대에 올려요. 올리기 전에 아래 UNIT_INDEX만 그 한 대의 번호로 바꿔요.`, "// 번호를 바꾸지 않고 올리면 두 대가 같은 장치인 척해요. 올린 뒤 시리얼 창의 첫 줄에서 번호를 확인해요."];
  return [...old, ...lines.slice(2)].join("\n");
}
/** 같은 장치 여러 대 가운데 이 한 대가 몇 번째인지. 한 대뿐이거나 모르는 번호면 null */
export function instanceIndex(unit: Pick<DesignUnit, "count" | "instances"> | null | undefined, instance?: string | null): number | null {
  if (!unit || unit.count <= 1 || !instance) return null;
  const at = unit.instances.findIndex((i) => i.id === instance);
  return at < 0 ? null : at;
}
const INDEX_LINE = /^([ \t]*#[ \t]*define[ \t]+UNIT_INDEX[ \t]+)\d+[^\r\n]*$/m, INDEX_LINE_PY = /^(UNIT_INDEX[ \t]*=[ \t]*)\d+[^\r\n]*$/m;
/**
 * 올리거나 내려줄 사본에만 그 한 대의 번호를 넣는다(저장된 코드는 그대로).
 * 사람이 파일을 열어 번호를 고치게 했더니, 고치지 않고 올려 여러 대가 같은 장치가 됐다.
 * numbered가 false면 코드가 이 번호를 읽지 않는다: 여러 대가 같은 번호가 될 수 있다. 한 대를 고르지 않았거나 한 대뿐이면 그대로 두고 null이다.
 */
export function withUnitNumber<F extends { name: string; content: string }>(files: F[], unit: DesignUnit | null | undefined, instance: string | null | undefined): { files: F[]; numbered: boolean | null } {
  const index = instanceIndex(unit, instance);
  if (!unit || index === null) return { files, numbered: null };
  const reads = (f: F) => /\bunit_config\b|\bUNIT_INDEX\b/.test(f.content), base = (n: string) => n.split("/").pop()!;
  const config = instanceConfig(unit), code = files.filter((f) => !/^unit_config\./.test(base(f.name)));
  // 코드가 번호 파일을 부르는데 그 파일이 빠져 있으면 설계에서 다시 만들어 넣는다
  const all = config && code.some(reads) && !files.some((f) => base(f.name) === config.name) && !files.some((f) => INDEX_LINE.test(f.content) || INDEX_LINE_PY.test(f.content)) ? [...files, { name: config.name, content: config.content } as F] : files;
  let set = false;
  const out = all.map((f) => {
    const line = /\.py$/i.test(f.name) ? INDEX_LINE_PY : INDEX_LINE;
    if (!line.test(f.content)) return f;
    set = true; return { ...f, content: f.content.replace(line, `$1${index}`) };
  });
  return { files: out, numbered: set && code.some(reads) };
}

/** 같은 장치 여러 대의 한 대마다 다른 값을 담는 파일. 코드는 한 벌이고, 올릴 때 이 파일의 번호만 바꾼다 */
export function instanceConfig(unit: DesignUnit): { name: string; content: string } | null {
  if (!unit.instances.length) return null;
  const keys = [...new Set(unit.instances.flatMap((i) => Object.keys(i.settings)))];
  const clean = (v: string) => v.replace(/[\r\n"\\]/g, " ");
  const first = unit.instances[0];
  if (codeLang(unit.platform) === "arduino" || codeLang(unit.platform) === "c") {
    const lines = [
      `// ${unit.name}: 같은 코드를 ${unit.count}대에 올려요. UNIT_INDEX는 달그락이 올리거나 내려줄 때 그 한 대의 번호로 바꿔 넣어요.`,
      "// 손으로 고치지 않아요. 코드에서는 번호를 따로 적지 말고 UNIT_INDEX와 UNIT.id만 읽어요.",
      "#pragma once",
      `#define UNIT_COUNT ${unit.count}`,
      `#define UNIT_INDEX 0  // 0 = ${clean(first.label)}. 아래 표에서 골라요`,
      "",
      `struct UnitConfig { const char* id; const char* label;${keys.map((k) => ` const char* ${k};`).join("")} };`,
      "static const UnitConfig UNIT_TABLE[UNIT_COUNT] = {",
      ...unit.instances.map((i, n) => `  { "${clean(i.id)}", "${clean(i.label)}"${keys.map((k) => `, "${clean(i.settings[k] ?? "")}"`).join("")} },  // ${n}`),
      "};",
      "#define UNIT (UNIT_TABLE[UNIT_INDEX])",
      ""
    ];
    return { name: "unit_config.h", content: lines.join("\n") };
  }
  if (codeLang(unit.platform) === "text") return { name: "unit_config.json", content: `${JSON.stringify(unit.instances.map((i) => ({ id: i.id, label: i.label, ...i.settings })), null, 2)}\n` };
  const lines = [
    `# ${unit.name}: 같은 코드를 ${unit.count}대에 넣어요. UNIT_INDEX는 달그락이 내려줄 때 그 한 대의 번호로 바꿔 넣어요.`,
    "# 코드에서는 번호를 따로 적지 말고 UNIT_INDEX와 UNIT만 읽어요.",
    `UNIT_COUNT = ${unit.count}`,
    `UNIT_INDEX = 0  # 0 = ${clean(first.label)}. 아래 표에서 골라요`,
    "UNIT_TABLE = [",
    ...unit.instances.map((i, n) => `    {"id": "${clean(i.id)}", "label": "${clean(i.label)}"${keys.map((k) => `, "${k}": "${clean(i.settings[k] ?? "")}"`).join("")}},  # ${n}`),
    "]",
    "UNIT = UNIT_TABLE[UNIT_INDEX]",
    ""
  ];
  return { name: "unit_config.py", content: lines.join("\n") };
}

// ─── 장치 사이 연결 검사 ──────────────────────────────────────────────

const refOf = (member: string) => member.split(".")[0];
const touches = (net: CircuitNet, refs: string[]) => net.members.some((m) => refs.includes(refOf(m)));

type Level = { volts: number | null; tolerates5V: boolean | null; cardId: string | null };
function levelOf(blueprint: BuildBlueprint, unit: DesignUnit): Level {
  const card = findCard(blueprint.components.find((c) => c.ref === unit.boardRef)?.catalogId);
  return { volts: card?.logicVoltage ?? null, tolerates5V: card?.board?.ioTolerates5V ?? null, cardId: card?.id ?? null };
}

/**
 * 장치 사이 연결을 회로와 맞춰 본다: 선으로 이은 연결의 공통 접지와 전압 레벨, 한 장치가 다른 장치에 주는 전원.
 * 전압 레벨은 두 보드의 부품 카드에 값이 있을 때만 판정한다. 값이 없으면 통과가 아니라 '확인하지 못함'이다.
 */
export function linkChecks(blueprint: BuildBlueprint): RuleCheck[] {
  const units = blueprint.units ?? [];
  const out: RuleCheck[] = [];
  for (const link of blueprint.links ?? []) {
    const a = units.find((u) => u.id === link.from);
    const b = units.find((u) => u.id === link.to);
    const label = `${a?.name ?? link.from} ↔ ${b?.name ?? EXTERNAL_LABEL[link.to] ?? link.to} (${linkLabel(link.kind)})`;
    const affected = [a?.boardRef, b?.boardRef].filter((x): x is string => Boolean(x));
    if (!a) continue;
    if (!b && !(EXTERNAL as readonly string[]).includes(link.to)) { out.push({ id: `unit:link:${link.id}`, verdict: "unknown", severity: "warning", message: `${label}: '${link.to}'은 이 설계의 장치가 아니라서 바깥 기기로 봤어요. 접지와 전압은 검사하지 않았어요.`, affectedRefs: affected }); continue; }
    if (!b) { out.push({ id: `unit:link:${link.id}`, verdict: "pass", severity: "info", message: `${label}: 달그락 회로 밖의 기기와 잇는 연결이에요. 주고받는 줄은 데이터 약속으로 정해요.`, affectedRefs: affected }); continue; }
    if (a === b && a.count < 2) out.push({ id: `unit:link-self:${link.id}`, verdict: "unknown", severity: "warning", message: `${label}: 양쪽이 같은 장치인데 한 대뿐이에요. 여러 대가 서로 잇는 것이면 대수를 적어 주세요.`, affectedRefs: affected });
    if (!LINK_LABEL[link.kind] && !isWireless(link.kind)) {
      out.push({ id: `unit:link:${link.id}`, verdict: "unknown", severity: "warning", message: `${label}: 달그락이 모르는 연결 방식이라 공통 접지는 검사하지 않았어요. 선으로 이으면 두 보드의 접지와 신호 전압을 공식 문서에서 확인해 주세요.`, affectedRefs: affected });
      // 신호선을 적었으면 전압은 아는 방식과 똑같이 본다: 높은 전압이 낮은 전압 보드에 바로 닿는지는 방식과 상관없다
      if (link.signals.length) out.push(...levelChecks(blueprint, link, a, b, label));
    } else if (!WIRED.includes(link.kind)) {
      out.push({ id: `unit:link:${link.id}`, verdict: "pass", severity: "info", message: link.kind === "usb" ? `${label}: USB 선 하나로 이어요. 신호 전압과 접지는 USB 선이 맞춰 줘요. 선이 전원도 나르니, 전원을 주는 쪽이 받는 쪽의 전류를 감당하는지는 전원 계산에서 봐요.` : `${label}: 선 없이 이어요. 두 장치가 같은 데이터 약속을 쓰는지는 따로 확인해요.`, affectedRefs: affected });
    } else {
      // 공통 접지: 두 보드의 핀이 같은 접지선에 있어야 신호의 기준이 같다
      const ground = blueprint.nets.some((n) => n.kind === "ground" && touches(n, [a.boardRef]) && touches(n, [b.boardRef]));
      out.push(ground
        ? { id: `unit:link-ground:${link.id}`, verdict: "pass", severity: "info", message: `${label}: 두 보드의 접지(GND)가 한 선으로 이어져 있어요.`, affectedRefs: affected }
        : { id: `unit:link-ground:${link.id}`, verdict: "fail", severity: "blocked", message: `${label}: 두 보드의 접지(GND)가 서로 이어져 있지 않아요. 접지가 따로면 신호의 기준이 달라서 값이 엉뚱하게 읽히거나 보드가 상할 수 있어요.`, fix: `회로의 접지선(ground) 하나에 ${a.boardRef}의 GND와 ${b.boardRef}의 GND를 함께 넣어 주세요.`, affectedRefs: affected });
      out.push(...levelChecks(blueprint, link, a, b, label));
    }
    if (link.power) {
      const net = blueprint.nets.find((n) => n.name === link.power!.net);
      const giver = link.power.from === a.id ? a : b;
      const taker = giver === a ? b : a;
      const card = findCard(blueprint.components.find((c) => c.ref === taker.boardRef)?.catalogId);
      const id = `unit:link-power:${link.id}`;
      if (!net || net.kind !== "power" || !touches(net, giver.refs) || !touches(net, taker.refs)) out.push({ id, verdict: "fail", severity: "blocked", message: `${label}: ${giver.name}가 ${taker.name}에 전원을 준다고 했는데, 전원선 '${link.power.net}'에 두 장치의 핀이 함께 있지 않아요.`, fix: "회로의 전원선(power)에 주는 쪽의 출력 핀과 받는 쪽의 입력 핀을 함께 넣어 주세요.", affectedRefs: affected });
      else if (card?.voltageMin == null || card?.voltageMax == null) out.push({ id, verdict: "unknown", severity: "warning", message: `${label}: ${giver.name}가 ${taker.name}에 ${link.power.voltage}V를 줘요. ${taker.name} 보드가 받을 수 있는 전압 범위가 부품 카드에 없어서 맞는지 확인하지 못했어요. 보드의 공식 문서에서 입력 전압 범위를 확인해 주세요.`, affectedRefs: affected });
      else if (link.power.voltage < card.voltageMin || link.power.voltage > card.voltageMax) out.push({ id, verdict: "fail", severity: "blocked", message: `${label}: ${giver.name}가 주는 ${link.power.voltage}V가 ${taker.name} 보드가 받을 수 있는 범위(${card.voltageMin}~${card.voltageMax}V) 밖이에요.`, fix: "전압을 맞추는 모듈(강압·승압)을 사이에 넣거나, 받는 쪽 보드에 맞는 전원을 따로 주세요.", affectedRefs: affected, evidence: `부품 카드 ${card.id}` });
      else out.push({ id, verdict: "pass", severity: "info", message: `${label}: ${giver.name}가 주는 ${link.power.voltage}V가 ${taker.name} 보드의 입력 범위(${card.voltageMin}~${card.voltageMax}V) 안이에요.`, affectedRefs: affected, evidence: `부품 카드 ${card.id}` });
    }
  }
  return out;
}

function levelChecks(blueprint: BuildBlueprint, link: UnitLink, a: DesignUnit, b: DesignUnit, label: string): RuleCheck[] {
  const id = `unit:link-level:${link.id}`;
  const affected = [a.boardRef, b.boardRef];
  const la = levelOf(blueprint, a);
  const lb = levelOf(blueprint, b);
  const missing = [la.volts == null ? a : null, lb.volts == null ? b : null].filter((u): u is DesignUnit => Boolean(u));
  if (missing.length) {
    return [{ id, verdict: "unknown", severity: "warning", message: `${label}: 전압 레벨을 확인하지 못했어요. ${missing.map((u) => `${u.name}(${u.board})`).join(", ")}의 신호 전압이 부품 카드에 없어요. 두 보드의 신호 전압이 다르면(5V와 3.3V) 레벨 변환이 필요해요. 보드의 공식 문서에서 신호 전압을 확인해 주세요.`, affectedRefs: affected }];
  }
  if (la.volts === lb.volts) return [{ id, verdict: "pass", severity: "info", message: `${label}: 두 보드의 신호 전압이 ${la.volts}V로 같아요.`, affectedRefs: affected, evidence: `부품 카드 ${la.cardId}, ${lb.cardId}` }];
  const [high, low, lh, ll] = la.volts! > lb.volts! ? [a, b, la, lb] : [b, a, lb, la];
  const evidence = `부품 카드 ${lh.cardId}: 신호 ${lh.volts}V · ${ll.cardId}: 신호 ${ll.volts}V, 5V 입력 허용 ${ll.tolerates5V == null ? "값 없음" : ll.tolerates5V ? "예" : "아니오"}`;
  if (ll.tolerates5V === true && lh.volts! <= 5) return [{ id, verdict: "pass", severity: "info", message: `${label}: ${high.name}는 ${lh.volts}V, ${low.name}는 ${ll.volts}V 신호지만 ${low.name} 보드의 핀이 5V 입력을 견뎌요.`, affectedRefs: affected, evidence }];
  if (ll.tolerates5V == null) return [{ id, verdict: "unknown", severity: "warning", message: `${label}: ${high.name}는 ${lh.volts}V, ${low.name}는 ${ll.volts}V 신호예요. ${low.name} 보드의 핀이 ${lh.volts}V를 견디는지 부품 카드에 값이 없어서 확인하지 못했어요. 견딘다고 확인되기 전에는 레벨 변환을 넣어 주세요.`, affectedRefs: affected, evidence }];
  // 두 보드의 핀이 한 선에 바로 닿아 있는 신호선을 찾는다. signals를 적지 않았으면 회로에서 찾는다
  const direct = (n: CircuitNet) => n.kind === "signal" && touches(n, [a.boardRef]) && touches(n, [b.boardRef]);
  const named = link.signals.map((s) => ({ net: blueprint.nets.find((n) => n.name === s.net), driver: s.driver })).filter((s): s is { net: CircuitNet; driver: string | undefined } => Boolean(s.net));
  const found = named.length ? named : blueprint.nets.filter(direct).map((net) => ({ net, driver: undefined as string | undefined }));
  if (!found.length) {
    return [{ id, verdict: "unknown", severity: "warning", message: `${label}: ${high.name}는 ${lh.volts}V, ${low.name}는 ${ll.volts}V 신호라 레벨 변환이 필요한 연결이에요. 그런데 두 장치를 잇는 신호선을 회로에서 찾지 못해 확인하지 못했어요. links의 signals에 신호선 이름을 적어 주세요.`, affectedRefs: affected, evidence }];
  }
  const out: RuleCheck[] = [];
  for (const s of found) {
    const sid = `${id}:${s.net.name}`;
    if (!direct(s.net)) {
      const via = link.levelShifter && touches(s.net, [link.levelShifter]);
      out.push(via
        ? { id: sid, verdict: "pass", severity: "info", message: `${label}: 신호선 ${s.net.name}은 레벨 변환 부품 ${link.levelShifter}를 거쳐요.`, affectedRefs: [...affected, link.levelShifter!], evidence }
        : { id: sid, verdict: "unknown", severity: "warning", message: `${label}: 신호선 ${s.net.name}이 두 보드에 바로 닿지 않는데, 무엇을 거치는지 알 수 없어 확인하지 못했어요. 레벨 변환 부품을 거친다면 links의 levelShifter에 그 부품을 적어 주세요.`, affectedRefs: affected, evidence });
    } else if (s.driver === low.id) {
      out.push({ id: sid, verdict: "unknown", severity: "warning", message: `${label}: 신호선 ${s.net.name}은 ${low.name}(${ll.volts}V)가 내보내고 ${high.name}(${lh.volts}V)가 받아요. 받는 쪽이 상하지는 않지만, ${lh.volts}V 보드가 ${ll.volts}V를 '켜짐'으로 읽는지는 확인하지 못했어요. ${high.name} 보드의 공식 문서에서 입력을 켜짐으로 읽는 최소 전압을 확인해 주세요.`, affectedRefs: affected, evidence });
    } else {
      out.push({ id: sid, verdict: "fail", severity: "blocked", message: `${label}: 신호선 ${s.net.name}에서 ${high.name}의 ${lh.volts}V 신호가 ${low.name}의 ${ll.volts}V 핀에 바로 닿아요. ${low.name} 보드의 핀은 ${lh.volts}V를 견디지 못해서, 이대로 이으면 ${low.name} 보드가 상해요.`, fix: `두 보드 사이에 레벨 변환 부품(레벨 시프터)을 넣고, 신호선을 그 부품의 높은 전압 쪽과 낮은 전압 쪽으로 나눠 주세요. 그 부품의 ref를 links의 levelShifter에 적어요. ${high.name}에서 ${low.name}로만 가는 선이면 저항 두 개로 전압을 나누는 방법도 있어요.`, affectedRefs: affected, evidence });
    }
  }
  return out;
}

// ─── 장치 쌍의 데이터 약속 ────────────────────────────────────────────

export const pairKey = (pair: [string, string]) => `${pair[0]}__${pair[1]}`;
const samePair = (x: [string, string] | undefined, pair: [string, string]) => Boolean(x) && ((x![0] === pair[0] && x![1] === pair[1]) || (x![0] === pair[1] && x![1] === pair[0]));
export function contractFor(project: Pick<LocalProject, "unitContracts">, pair: [string, string]): DataContract | null {
  return (project.unitContracts ?? []).find((c) => samePair(c.between, pair)) ?? null;
}
export function contractsOfUnit(project: Pick<LocalProject, "unitContracts">, unitId: string): DataContract[] {
  return (project.unitContracts ?? []).filter((c) => c.between?.includes(unitId));
}
/** 약속을 넣거나 바꾼다(같은 쌍이면 바꾼다) */
export function putContract(list: DataContract[] | undefined, contract: DataContract & { between: [string, string] }): DataContract[] {
  return [...(list ?? []).filter((c) => !samePair(c.between, contract.between)), contract];
}

// ─── 장치별 상태 요약(get_project·다음 할 일) ───────────────────────────

export type UnitBrief = {
  id: string; name: string; role: string; board: string; boardRef: string; platform: FirmwarePlatform; count: number;
  instances: UnitInstance[]; upload: UnitUpload; uploadHow: string;
  files: string[];
  notes: boolean;
  /** 성공으로 기록된 마지막 올리기 */
  lastFlash: { version: string | null; at: string; instance: string | null } | null;
  /** 여러 대일 때: 올렸다고 기록된 한 대들 */
  flashedInstances: string[];
  todo: string[];
};

export function unitsBrief(project: LocalProject): { multi: boolean; units: UnitBrief[]; links: Array<UnitLink & { label: string; contract: boolean }>; next: string | null } | null {
  const blueprint = project.build?.blueprint;
  if (!blueprint) return null;
  const multi = hasUnits(blueprint);
  const flashes = project.firmware?.flashes ?? [];
  const units = unitsOf(blueprint).map((u): UnitBrief => {
    const mine = flashes.filter((f) => f.ok && (multi ? f.unitId === u.id : true));
    const last = mine.at(-1) ?? null;
    const flashedInstances = [...new Set(mine.map((f) => f.instance).filter((x): x is string => Boolean(x)))];
    const notes = multi ? Boolean(project.firmware?.units?.[u.id]?.notes) : Boolean(project.firmware?.notes);
    const todo: string[] = [];
    if (!notes) todo.push(`${u.name}의 코드가 하는 일을 set_firmware_notes${multi ? `(unitId: ${u.id})` : ""}로 적어요.`);
    if (u.platform === "linux" && !project.unitSetup?.[u.id]?.linux) todo.push(`${u.name}의 리눅스 설정(호스트 이름·켤 인터페이스·필요한 패키지)을 set_unit_setup으로 정해요. 정하기 전에는 기본값으로 만든 설정 묶음이 작업대에 있어요.`);
    if (u.count > 1) { const left = u.instances.filter((i) => !flashedInstances.includes(i.id)); if (left.length) todo.push(`${u.name} ${u.count}대 가운데 아직 올린 기록이 없는 것: ${left.map((i) => i.label).join(", ")}. 올릴 때마다 record_firmware_flash의 instance에 그 한 대를 적어요.`); }
    else if (!last) todo.push(`${u.name}에 코드를 올린 기록이 아직 없어요. ${uploadLabel(u.upload.method)}`);
    return { id: u.id, name: u.name, role: u.role, board: u.board, boardRef: u.boardRef, platform: u.platform, count: u.count, instances: u.instances, upload: u.upload.method, uploadHow: `${uploadLabel(u.upload.method)}${u.upload.note ? ` (${u.upload.note})` : ""}`,
      files: (project.build?.artifacts ?? []).filter((x) => x.kind === "firmware" && (multi ? x.unitId === u.id : true)).map((x) => x.filename), notes, lastFlash: last ? { version: last.version, at: last.at, instance: last.instance ?? null } : null, flashedInstances, todo };
  });
  const links = linksOf(blueprint).map((l) => ({ ...l, label: `${partnerName(blueprint, l.from)} ↔ ${partnerName(blueprint, l.to)} · ${linkLabel(l.kind)}`, contract: Boolean(contractFor(project, [l.from, l.to])) }));
  let next: string | null = null;
  if (multi) {
    const noContract = links.filter((l) => !l.contract && l.kind !== "gpio");
    const waiting = units.filter((u) => u.todo.length);
    next = [
      `이 설계는 장치가 ${units.length}가지예요(${units.map((u) => `${u.name}${u.count > 1 ? ` ${u.count}대` : ""}`).join(", ")}). 장치마다 따로 확인한 뒤에 서로 이어요.`,
      ...(noContract.length ? [`주고받는 줄이 아직 정해지지 않은 연결: ${noContract.map((l) => l.label).join(" / ")}. set_data_contract의 between에 두 장치 id를 넣어 정해요.`] : []),
      ...waiting.slice(0, 3).map((u) => u.todo[0])
    ].join(" ");
  }
  return { multi, units, links, next };
}

// ─── 장치별 단계: 혼자 확인 → 서로 잇기 ───────────────────────────────

/**
 * 조립 단계나 테스트에 적힌 장치 표시(unit)를 설계와 맞춰 본다. 장치가 둘 이상이면 단계마다 어느 장치의 것인지 있어야 하고,
 * 장치마다 혼자 확인하는 단계가 서로 잇는 단계("link")보다 먼저 와야 한다. 문제를 사람 말로 돌려준다(없으면 빈 배열).
 */
export function unitOrderProblems(blueprint: BuildBlueprint | null | undefined, items: Array<{ unit?: string; title: string }>, what: "단계" | "테스트"): string[] {
  if (!hasUnits(blueprint)) return items.some((i) => i.unit) ? [`이 설계는 장치를 따로 나누지 않아서 ${what}에 unit을 적지 않아요. 장치를 나누려면 회로(submit_circuit)의 units부터 적어 주세요.`] : [];
  const units = unitsOf(blueprint);
  const ids = units.map((u) => u.id);
  const problems: string[] = [];
  const bad = items.filter((i) => i.unit && i.unit !== "link" && !ids.includes(i.unit));
  if (bad.length) problems.push(`${what}의 unit이 이 설계의 장치가 아니에요: ${bad.map((i) => `'${i.title}'의 ${i.unit}`).join(", ")}. 쓸 수 있는 값: ${ids.join(", ")}, link`);
  if (units.length < 2) return problems;
  const untagged = items.filter((i) => !i.unit);
  if (untagged.length) problems.push(`이 설계는 장치가 ${units.length}가지라 ${what}마다 어느 장치의 것인지(unit) 적어야 해요. 빠진 ${what}: ${untagged.map((i) => `'${i.title}'`).join(", ")}. 장치 id(${ids.join(", ")})나, 장치끼리 잇는 ${what}면 link를 적어 주세요.`);
  const firstLink = items.findIndex((i) => i.unit === "link");
  const joined = linksOf(blueprint).some((l) => ids.includes(l.from) && ids.includes(l.to));
  if (joined && firstLink < 0) problems.push(`장치끼리 이어지는 설계인데 서로 잇는 ${what}(unit: "link")가 없어요. 장치마다 혼자 확인한 뒤에 잇는 ${what}를 넣어 주세요.`);
  for (const u of units) {
    const first = items.findIndex((i) => i.unit === u.id);
    if (first < 0) problems.push(`${u.name}(${u.id})를 혼자 확인하는 ${what}가 없어요. 다른 장치와 잇기 전에 이 장치만 따로 확인하는 ${what}를 넣어 주세요.`);
    else if (firstLink >= 0 && first > firstLink) problems.push(`${u.name}(${u.id})를 혼자 확인하는 ${what}가 서로 잇는 ${what}보다 뒤에 있어요. 순서는 '장치마다 혼자 확인 → 서로 잇기'예요. 이어 놓고 나면 어느 쪽이 문제인지 알기 어려워요.`);
  }
  return problems;
}

/** 약속의 두 장치를 회로와 맞춰 보고 알릴 것. 맞지 않아도 저장은 한다 */
export function contractPairNotes(blueprint: BuildBlueprint | null | undefined, pair: [string, string], transport: string): string[] {
  if (!hasUnits(blueprint)) return ["회로에 장치(units)가 아직 없어 두 장치를 맞춰 보지 못했어요. 회로를 저장할 때 같은 이름을 쓰면 장치마다 약속 코드가 생겨요."];
  const units = unitsOf(blueprint);
  const ids = units.map((u) => u.id);
  const notes: string[] = [];
  const outside = pair.filter((id) => !ids.includes(id) && !(EXTERNAL as readonly string[]).includes(id));
  if (outside.length) notes.push(`${outside.map((id) => `'${id}'`).join(", ")}은 이 설계의 장치가 아니라서 바깥 기기로 봤어요. 장치: ${ids.join(", ")}`);
  if (pair[0] === pair[1] && (units.find((u) => u.id === pair[0])?.count ?? 2) < 2) notes.push(`'${pair[0]}'은 한 대뿐인데 자기끼리의 약속이에요. 여러 대면 대수(count)를 적어 주세요.`);
  const links = linksOf(blueprint).filter((l) => samePair([l.from, l.to], pair));
  if (!links.length) notes.push(`${partnerName(blueprint, pair[0])}와 ${partnerName(blueprint, pair[1])} 사이의 연결이 회로의 links에 없어요. 무엇으로 이어지는지 회로에도 적어 주세요.`);
  const expected: Record<string, string[]> = { uart: ["serial"], usb: ["serial", "usb_hid"], ble: ["ble"], espnow: ["espnow"], i2c: ["i2c"], spi: ["spi"], wifi: ["wifi_http", "wifi_mqtt", "websocket", "udp", "tcp", "espnow"] };
  // 아는 방식끼리만 견준다. 연결이 여럿이면 하나라도 맞으면 된다
  const known = links.filter((l) => expected[l.kind]);
  if (known.length === links.length && known.length && knownTransport(transport) && !known.some((l) => expected[l.kind].includes(transportOf(transport)))) {
    notes.push(`연결은 ${known.map((l) => linkLabel(l.kind)).join(", ")}인데 약속의 통신 방식은 '${transportLabel(transport)}'예요. 둘 가운데 하나를 맞춰 주세요.`);
  }
  return notes;
}
