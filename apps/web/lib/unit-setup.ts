import { z } from "zod";
import type { BuildBlueprint, LocalProject } from "./project-types";
import { findCard } from "./parts/catalog";
import { isRaspberryPi, usesLan } from "./linux-device";
import { InstancesSchema, linksOf, unitCatalogId, type DesignUnit, type UnitInstance } from "./units";

// 장치마다의 설정. 회로(핀·배선)는 승인 뒤에 얼지만, 이 설정은 소프트웨어를 짜면서 계속 바뀐다. 그래서 회로와 따로 둔다.
//  - 같은 장치 여러 대의 한 대마다 다른 값(노드 번호·몸의 위치)
//  - 리눅스 장치: 호스트 이름, 켤 인터페이스, 필요한 패키지, 자동 실행, 사용자가 채울 비밀 값의 자리
//  - 기기에서 돌리는 AI(로컬 모델·코딩 에이전트): 기기에서 돌릴지, 같은 네트워크의 PC에서 돌리고 기기는 단말로 쓸지
// 비밀번호·토큰 같은 비밀 값은 여기에 담지 않는다. 이름과 넣는 방법만 둔다.

/** 켤 인터페이스. 정해진 목록이 아니다: 아는 이름(i2c·spi·serial·camera)이면 켜는 순서를 적고, 모르는 이름(1-Wire, I2S, CAN, PCIe)은 그대로 적고 켜는 법은 '확인 필요'로 둔다 */
export type LinuxInterface = string;
const KNOWN_INTERFACE: Record<string, string> = { i2c: "I2C", spi: "SPI", serial: "시리얼 포트", camera: "카메라" };
const INTERFACE_ALIAS: Record<string, string> = { i2c: "i2c", "i²c": "i2c", spi: "spi", serial: "serial", uart: "serial", 시리얼: "serial", camera: "camera", csi: "camera", 카메라: "camera" };
export const interfaceId = (raw: string): string => INTERFACE_ALIAS[raw.trim().toLowerCase()] ?? raw.trim();
export const knownInterface = (id: string): boolean => id in KNOWN_INTERFACE;
export const interfaceLabel = (id: string): string => KNOWN_INTERFACE[id] ?? id;

export type SecretSlot = { name: string; purpose: string; how: string };
export type LinuxSetup = {
  /** 네트워크에서 보이는 이름. 영문 소문자·숫자·하이픈 */
  hostname: string;
  wifi: boolean;
  /** 원격 접속(SSH)을 여는 방식. 처음에는 비밀번호가 기본이다(이미지 도구에서 그대로 고를 수 있다). 열쇠는 나중에 더하는 보안이다 */
  sshAuth: "public_key" | "password";
  interfaces: LinuxInterface[];
  /** apt로 설치할 패키지 */
  packages: string[];
  /** 켜지면 프로그램을 자동으로 띄울지 */
  autostart: boolean;
  /** 사용자가 직접 채울 비밀 값의 자리(값은 없다) */
  secrets: SecretSlot[];
};

export type AiPlacement = "on_device" | "lan_pc";
export const PLACEMENT_LABEL: Record<AiPlacement, string> = { on_device: "기기 안에서 돌려요", lan_pc: "같은 네트워크의 PC에서 돌리고, 기기는 단말로 써요" };
export type DocLink = { url: string; title: string; checkedAt: string };
export type AiSetup = {
  /** 무엇을 하는 AI인지 (예: 본 것을 말로 설명하는 로컬 언어 모델, 코딩 에이전트) */
  purpose: string;
  kind: "local_llm" | "coding_agent" | "other";
  placement: AiPlacement;
  /** 쓰기로 한 실행 프로그램과 그 공식 문서. 사용자와 정한다. 아직 못 정했으면 null */
  runtime: { name: string; docs: DocLink; note: string } | null;
  /** 돌릴 모델과 그 모델이 요구하는 조건(공식 문서에서 확인한 값만. 모르면 null) */
  model: { name: string; ramNeededMb: number | null; storageNeededMb: number | null; source: DocLink | null } | null;
  /** 가장 많이 쓸 때 기기가 끌어가는 전류 mA (공식 문서나 실측. 모르면 null) */
  peakCurrentMa: number | null;
  /** 기억 구조: 무엇을 어디에 얼마나 오래 저장하는지 */
  memory: { store: string; keeps: string[]; retention: string } | null;
  /** 원격 조종: 누가 어떤 길로 들어와 무엇까지 할 수 있는지 */
  remote: { how: string; scope: string } | null;
  /** PC에서 돌릴 때: 그 PC와 기기가 무엇으로 이야기하는지 */
  host: { name: string; talksVia: string } | null;
};

export type UnitSetup = { unitId: string; instances?: UnitInstance[]; linux?: LinuxSetup; ai?: AiSetup; updatedAt: string };

const Https = z.string().url().max(400).refine((u) => /^https:\/\//i.test(u), "https 주소여야 해요");
const Doc = z.object({ url: Https, title: z.string().min(1).max(120), checkedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "확인한 날짜 YYYY-MM-DD") }).strict();
const PKG = z.string().regex(/^[a-z0-9][a-z0-9+.-]{0,63}$/, "apt 패키지 이름");
export const LinuxInput = z.object({
  hostname: z.string().regex(/^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/, "영문 소문자·숫자·하이픈만 (예: dalgeurak-robot)"),
  wifi: z.boolean().optional(),
  sshAuth: z.enum(["public_key", "password"]).optional(),
  interfaces: z.array(z.string().trim().min(1).max(60).transform((t) => interfaceId(t.replace(/[\r\n`|']+/g, " ")))).max(16).transform((all) => [...new Set(all)]).optional(),
  packages: z.array(PKG).max(60).optional(),
  autostart: z.boolean().optional(),
  secrets: z.array(z.object({ name: z.string().regex(/^[A-Z][A-Z0-9_]{0,39}$/, "영문 대문자와 밑줄 (예: API_KEY)"), purpose: z.string().min(1).max(160), how: z.string().min(1).max(240) }).strict()).max(24).optional()
}).strict();
export const AiInput = z.object({
  purpose: z.string().min(1).max(300),
  kind: z.enum(["local_llm", "coding_agent", "other"]),
  placement: z.enum(["on_device", "lan_pc"]),
  runtime: z.object({ name: z.string().min(1).max(80), docs: Doc, note: z.string().max(300).optional() }).strict().nullable(),
  model: z.object({ name: z.string().min(1).max(80), ramNeededMb: z.number().int().min(1).max(4_000_000).nullable(), storageNeededMb: z.number().int().min(1).max(40_000_000).nullable(), source: Doc.nullable() }).strict().nullable().optional(),
  peakCurrentMa: z.number().min(1).max(20000).nullable().optional(),
  memory: z.object({ store: z.string().min(1).max(160), keeps: z.array(z.string().min(1).max(160)).min(1).max(8), retention: z.string().min(1).max(200) }).strict().nullable().optional(),
  remote: z.object({ how: z.string().min(1).max(300), scope: z.string().min(1).max(300) }).strict().nullable().optional(),
  host: z.object({ name: z.string().min(1).max(80), talksVia: z.string().min(1).max(200) }).strict().nullable().optional()
}).strict();
export const SetupInput = z.object({ unitId: z.string().regex(/^[a-z][a-z0-9_]{0,23}$/), instances: InstancesSchema.optional(), linux: LinuxInput.optional(), ai: AiInput.nullable().optional() }).strict();

/** 비밀 값처럼 보이는 글. 설정에 비밀 값을 넣으면 작업대 파일과 기록에 그대로 남는다 */
const SECRET_LIKE = [/\bsk-[A-Za-z0-9_-]{16,}/, /\bgh[pousr]_[A-Za-z0-9]{20,}/, /\bAKIA[0-9A-Z]{16}\b/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bxox[baprs]-[A-Za-z0-9-]{10,}/, /\b(password|passwd|비밀번호|token|토큰|secret|api[_-]?key)\s*[:=]\s*\S{6,}/i];
export function looksSecret(value: unknown): boolean {
  const text = JSON.stringify(value) ?? "";
  return SECRET_LIKE.some((re) => re.test(text));
}

// ─── 회로에서 읽어 낸 기본 리눅스 설정 ────────────────────────────────

/** 출처를 확인한 apt 패키지. 여기 없는 이름은 설치 스크립트에 '확인 필요'로 표시된다 */
export const VERIFIED_PACKAGES: Record<string, string> = {
  "python3-picamera2": "accessories/camera/libcamera-python.adoc (sudo apt install -y python3-picamera2 --no-install-recommends)"
};

export function defaultLinux(blueprint: BuildBlueprint, unit: DesignUnit): LinuxSetup {
  const mine = blueprint.components.filter((c) => unit.refs.includes(c.ref));
  const cards = mine.map((c) => findCard(c.catalogId));
  const boardNets = blueprint.nets.filter((n) => n.members.some((m) => m.split(".")[0] === unit.boardRef));
  const pinNames = boardNets.flatMap((n) => n.members.filter((m) => m.split(".")[0] === unit.boardRef).map((m) => m.split(".").slice(1).join(".").toUpperCase()));
  const links = linksOf(blueprint).filter((l) => l.from === unit.id || l.to === unit.id);
  const interfaces: LinuxInterface[] = [];
  if (cards.some((c) => c?.i2cAddresses.length || c?.interface.includes("I2C")) || pinNames.some((p) => /SDA|SCL/.test(p)) || boardNets.some((n) => /^(SDA|SCL)/i.test(n.name)) || links.some((l) => l.kind === "i2c")) interfaces.push("i2c");
  if (cards.some((c) => c?.interface.includes("SPI")) || boardNets.some((n) => /^(MOSI|MISO|SCLK|SCK)$/i.test(n.name)) || links.some((l) => l.kind === "spi")) interfaces.push("spi");
  if (links.some((l) => l.kind === "uart")) interfaces.push("serial");
  const camera = mine.some((c) => /camera|카메라/i.test(`${c.type} ${c.valueOrModel}`));
  if (camera) interfaces.push("camera");
  // python3-picamera2는 라즈베리 파이의 것이다. 다른 보드에는 넣지 않는다
  const pi = isRaspberryPi(unit.board);
  return { hostname: `dalgeurak-${unit.id.replace(/_/g, "-")}`, wifi: true, sshAuth: "password", interfaces, packages: camera && pi ? ["python3-picamera2"] : [], autostart: true, secrets: [] };
}

export function linuxOf(project: Pick<LocalProject, "unitSetup" | "build"> & Partial<Pick<LocalProject, "buildPlan" | "assembly">>, unit: DesignUnit): LinuxSetup {
  const linux = project.unitSetup?.[unit.id]?.linux ?? defaultLinux(project.build!.blueprint, unit);
  // 부품에 랜선이 있으면 유선으로 잇는 기기다: 와이파이를 넣으라고 하지 않는다
  return linux.wifi && usesLan(project) ? { ...linux, wifi: false } : linux;
}

// ─── 기기에서 돌리는 AI: 조건을 부품 카드 값과 견준다 ───────────────────

export type FitLine = { topic: "memory" | "power" | "runtime"; level: "ok" | "short" | "not_judged"; text: string };

/**
 * 두 구성(기기에서 / 같은 네트워크의 PC에서)의 메모리·전원 조건을 부품 카드 값과 견준다.
 * 값이 한쪽이라도 없으면 판정하지 않는다(통과로 치지 않는다). 무엇이 없는지와 어디서 확인하는지를 돌려준다.
 */
export function aiFit(project: Pick<LocalProject, "build" | "power">, unit: DesignUnit, ai: AiSetup): FitLine[] {
  const out: FitLine[] = [];
  const card = findCard(unitCatalogId(project.build?.blueprint, unit));
  const ramMb = card?.board?.ramMb ?? null;
  if (!ai.runtime) out.push({ topic: "runtime", level: "not_judged", text: "실행 프로그램이 아직 정해지지 않았어요. 사용자와 정한 뒤 공식 문서 링크와 확인한 날짜를 runtime.docs에 남겨 주세요." });
  if (ai.placement === "on_device") {
    const need = ai.model?.ramNeededMb ?? null;
    if (need == null) out.push({ topic: "memory", level: "not_judged", text: `메모리: 판정하지 않았어요. ${ai.model ? `모델 ${ai.model.name}이 요구하는 메모리 값이 없어요` : "돌릴 모델이 아직 없어요"}. 모델의 공식 문서에서 필요한 메모리를 확인해 model.ramNeededMb와 source에 남겨 주세요.` });
    else if (ramMb == null) out.push({ topic: "memory", level: "not_judged", text: `메모리: 판정하지 않았어요. 모델은 ${need.toLocaleString("ko-KR")}MB가 필요하다고 적혔는데, ${unit.board}의 메모리 값이 부품 카드에 없어요${card ? "(메모리가 판마다 다른 보드는 카드에 값을 두지 않아요)" : ""}. 산 보드의 메모리를 공식 사양에서 확인해 사용자와 직접 견줘 주세요.` });
    else if (ramMb < need) out.push({ topic: "memory", level: "short", text: `메모리: 모자라요. 모델은 ${need.toLocaleString("ko-KR")}MB가 필요한데 ${unit.board}는 ${ramMb.toLocaleString("ko-KR")}MB예요. 더 작은 모델을 고르거나, 같은 네트워크의 PC에서 돌리는 구성(lan_pc)으로 바꿔 주세요.` });
    else out.push({ topic: "memory", level: "ok", text: `메모리: ${unit.board} ${ramMb.toLocaleString("ko-KR")}MB 가운데 모델이 ${need.toLocaleString("ko-KR")}MB를 써요. 운영체제와 다른 프로그램이 쓸 몫은 따로 남겨야 해요.` });
    const peak = ai.peakCurrentMa ?? card?.maxCurrentMa ?? null;
    const supply = project.power?.source.maxCurrentMa ?? null;
    if (peak == null) out.push({ topic: "power", level: "not_judged", text: `전원: 판정하지 않았어요. ${unit.board}가 가장 많이 쓸 때의 전류가 부품 카드에 없어요. 보드의 공식 문서에서 권장 전원 용량을 확인해 주세요.` });
    else if (supply == null) out.push({ topic: "power", level: "not_judged", text: `전원: 판정하지 않았어요. 기기는 가장 많이 쓸 때 ${peak}mA를 끌어가는데, 전원이 줄 수 있는 최대 전류가 전원 계산(set_power_budget의 source.maxCurrentMa)에 없어요.` });
    else if (supply < peak) out.push({ topic: "power", level: "short", text: `전원: 모자라요. 기기는 가장 많이 쓸 때 ${peak}mA를 끌어가는데 전원은 ${supply}mA까지 줘요. 모델이 도는 동안 기기가 꺼질 수 있어요.` });
    else out.push({ topic: "power", level: "ok", text: `전원: 기기가 가장 많이 쓸 때 ${peak}mA, 전원은 ${supply}mA까지 줘요.` });
  } else {
    out.push({ topic: "memory", level: "not_judged", text: `메모리: 모델은 PC(${ai.host?.name ?? "이름 미정"})에서 돌아요. PC는 부품 카드가 없어 판정하지 않았어요.${ai.model?.ramNeededMb != null ? ` 모델이 요구하는 ${ai.model.ramNeededMb.toLocaleString("ko-KR")}MB가 그 PC에 있는지 사용자가 확인해야 해요.` : " 모델이 요구하는 메모리를 공식 문서에서 확인해 사용자에게 알려 주세요."} 기기는 단말이라 모델만큼의 메모리가 필요하지 않아요.` });
    const typical = card?.typicalCurrentMa ?? null;
    const supply = project.power?.source.maxCurrentMa ?? null;
    if (typical == null || supply == null) out.push({ topic: "power", level: "not_judged", text: `전원: 판정하지 않았어요. ${typical == null ? `${unit.board}의 평소 전류가 부품 카드에 없어요` : "전원이 줄 수 있는 최대 전류가 전원 계산에 없어요"}. 기기는 단말로만 쓰니 모델을 돌릴 때만큼 전류가 늘지는 않아요.` });
    else out.push({ topic: "power", level: supply >= typical ? "ok" : "short", text: `전원: 기기는 평소 ${typical}mA, 전원은 ${supply}mA까지 줘요.${supply >= typical ? "" : " 모자라요."}` });
    if (!ai.host) out.push({ topic: "runtime", level: "not_judged", text: "어느 PC에서 돌리고 기기와 무엇으로 이야기하는지(host)가 아직 없어요. PC가 꺼져 있으면 기기가 어떻게 되는지도 정해야 해요." });
  }
  return out;
}

export const fitText = (lines: FitLine[]) => lines.map((l) => `- ${l.level === "ok" ? "맞아요" : l.level === "short" ? "모자라요" : "판정 안 함"} · ${l.text}`).join("\n");
