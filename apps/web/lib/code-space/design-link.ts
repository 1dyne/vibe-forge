import { createHash } from "node:crypto";
import { contractHeader, contractTs } from "../contract";
import { boardCatalogId, boardFlashFor, detectVersion, sketchFor } from "../firmware-flash";
import type { LocalProject, PinAssignment } from "../project-types";
import { workflowFor } from "../workflow";
import { CodeError, getFile, writeFile } from "./ops";
import { runGuideText } from "./run-guide";
import { CONTRACT_H, CONTRACT_TS, PINS_FILE, type CodeSpace, type CodeSpaceMeta, type DesignAspect, type DesignBasis, type PinDef } from "./types";

// 코드와 하드웨어 설계를 묶는 자리.
// - 작업 공간을 처음 만들 때 설계에서 시작 파일을 채운다(핀 정의, 데이터 약속 코드, SPEC.md, 달그락이 만든 펌웨어).
// - 설계(회로의 핀·데이터 약속·전원)가 바뀌면 그 지문이 달라진다. 서버가 만든 파일(핀 정의·약속 코드)은
//   서버가 다시 만들고, 사람이 다시 볼 파일 목록을 남긴다.
// - 코드에 적힌 핀 번호가 회로와 다르면 찾아낸다. 사람이 회로를 승인했으면 꼭 고칠 문제다.

const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value ?? null)).digest("hex").slice(0, 16);
const identifier = (value: string) => (value.replace(/[^A-Za-z0-9_]/g, "_").replace(/^([0-9])/, "_$1") || "SIGNAL").toUpperCase();

export const pinsOf = (project: Pick<LocalProject, "build">): PinAssignment[] => project.build?.blueprint.firmware.pinAssignments ?? [];
export const platformOf = (project: Pick<LocalProject, "build">) => project.build?.blueprint.firmware.platform ?? "arduino";
/** 회로가 정한 핀 값을 코드에 쓰는 모양으로(아날로그 입력은 A0처럼) */
export const pinToken = (pin: PinAssignment, platform = "arduino") => (platform === "arduino" && pin.role === "analog_input" ? `A${pin.pin}` : String(pin.pin));
export const pinSymbol = (pin: PinAssignment) => `PIN_${identifier(pin.symbol)}`;
export const pinsFileFor = (project: Pick<LocalProject, "build">) => (platformOf(project) === "arduino" ? PINS_FILE : PINS_FILE.replace(/\.h$/, ".py"));

export function designBasis(project: LocalProject, at = new Date().toISOString()): DesignBasis {
  const blueprint = project.build?.blueprint;
  const contract = project.dataContract;
  return {
    pins: sha(blueprint ? { board: blueprint.board, platform: blueprint.firmware.platform, pins: [...blueprint.firmware.pinAssignments].map((p) => [p.symbol, p.pin, p.role]).sort() } : null),
    contract: sha(contract ? { transport: contract.transport, format: contract.format, baud: contract.baud, messages: contract.messages } : null),
    power: sha(project.power ? { supply: blueprint?.supplyVoltage ?? null, source: project.power.source, rails: project.power.rails ?? null, modes: project.power.modes } : { supply: blueprint?.supplyVoltage ?? null }),
    at
  };
}

const ASPECT_LABEL: Record<DesignAspect, string> = { pins: "회로의 핀 배치", contract: "데이터 약속", power: "전원 조건" };
export const aspectLabel = (aspect: DesignAspect) => ASPECT_LABEL[aspect];

/** 코드가 만들어진 뒤로 설계의 어느 부분이 바뀌었나 */
export function changedAspects(meta: Pick<CodeSpaceMeta, "basis">, project: LocalProject): DesignAspect[] {
  const now = designBasis(project);
  return (["pins", "contract", "power"] as const).filter((aspect) => meta.basis[aspect] !== now[aspect]);
}

// ─── 서버가 만드는 파일 ────────────────────────────────────────────

const ROLE: Record<PinAssignment["role"], string> = { digital_input: "디지털 입력", analog_input: "아날로그 입력", digital_output: "디지털 출력", pwm_output: "PWM 출력", servo: "서보" };
const oneLine = (text: string) => text.replace(/[\r\n]+/g, " ").replace(/\*\//g, "* /").slice(0, 120);

/** 핀 정의 파일. 회로가 바뀌면 서버가 이 파일을 다시 만든다 */
export function pinsFileContent(project: LocalProject): string | null {
  const blueprint = project.build?.blueprint;
  if (!blueprint) return null;
  const pins = pinsOf(project);
  const approved = !!workflowFor(project).circuitApprovedAt;
  const head = [
    `${oneLine(project.name)} · 핀 정의 (달그락 대장간이 회로에서 만든 파일이에요)`,
    "이 파일은 손으로 고치지 않아요. 핀을 바꾸려면 회로를 바꾸고, 그러면 달그락이 이 파일을 다시 만들어요.",
    `보드: ${oneLine(blueprint.board)} · 회로 승인: ${approved ? "사람이 승인했어요" : "아직이에요(핀이 바뀔 수 있어요)"}`
  ];
  if (blueprint.firmware.platform !== "arduino") {
    return [...head.map((l) => `# ${l}`), "", ...pins.map((p) => `${pinSymbol(p)} = ${pinToken(p, blueprint.firmware.platform)}  # ${ROLE[p.role]} · ${oneLine(p.symbol)}`), ...(pins.length ? [] : ["# 회로에 아직 핀 배치가 없어요."]), ""].join("\n");
  }
  return [...head.map((l) => `// ${l}`), "#pragma once", "", `#define DALGRAK_BOARD "${oneLine(blueprint.board).replace(/["\\]/g, "")}"`, ...pins.map((p) => `#define ${pinSymbol(p)} ${pinToken(p)} // ${ROLE[p.role]} · ${oneLine(p.symbol)}`), ...(pins.length ? [] : ["// 회로에 아직 핀 배치가 없어요."]), ""].join("\n");
}

function readme(project: LocalProject, space: CodeSpace): string {
  const board = boardFlashFor(boardCatalogId(project));
  return `# ${project.name} · 코드 작업 공간

달그락 대장간 안에서 코드를 쓰고 고치는 곳이에요. 달그락(AI)과 사람이 같은 파일을 봐요.

## 폴더
- \`firmware/\` 보드 안에서 도는 프로그램(펌웨어). \`${pinsFileFor(project).split("/").pop()}\`는 달그락이 회로에서 만든 핀 정의예요. 손으로 고치지 않아요.
- \`web/\` 브라우저에서 여는 화면(HTML·JS·CSS). 코드 화면의 '미리보기'로 바로 볼 수 있어요.
- \`SPEC.md\` 무엇을 만드는지 적은 명세서.

## 달그락 안에서 되는 것
- 펌웨어 컴파일(코드를 보드가 알아듣는 형태로 바꾸기)${board ? `: ${board.boardName}` : ""}. 오류가 나면 파일과 줄을 알려 줘요.
- 웹 화면 미리보기. 미리보기는 달그락과 분리된 틀 안에서 돌아요.
- 묶음 내려받기(zip).

## 달그락 안에서 안 되는 것
- 파이썬·Node 같은 서버 프로그램은 달그락 서버에서 실행하지 않아요. 묶음을 내려받아 내 컴퓨터나 리눅스 기기(라즈베리파이 등)에서 돌려요.

${runGuideText(space.files.map((f) => f.path), project.name)}
`;
}

/** 달그락이 만든 펌웨어의 핀 줄을 핀 정의 파일로 옮긴다(같은 이름이 두 번 정의되지 않게) */
function adoptPinsHeader(source: string, project: LocalProject): string {
  const symbols = new Set(pinsOf(project).map(pinSymbol));
  if (!symbols.size) return source;
  const lines = source.split("\n");
  const kept = lines.filter((line) => { const m = line.match(/^\s*const int (PIN_[A-Z0-9_]+) = [A0-9]+;\s*$/); return !(m && symbols.has(m[1])); });
  if (kept.length === lines.length || /dalgrak_pins\.h/.test(source)) return source;
  const at = Math.max(0, kept.findIndex((line) => !line.startsWith("//")));
  kept.splice(at, 0, '#include "dalgrak_pins.h" // 핀 번호는 회로에서 만든 이 파일에 있어요');
  return kept.join("\n");
}

/** 작업 공간을 처음 만들 때 설계에서 채우는 시작 파일 */
export function seedFiles(project: LocalProject): Array<{ path: string; content: string; note: string }> {
  const out: Array<{ path: string; content: string; note: string }> = [];
  const pins = pinsFileContent(project);
  if (pins) out.push({ path: pinsFileFor(project), content: pins, note: "회로에서 만든 핀 정의" });
  if (project.dataContract) {
    out.push({ path: CONTRACT_H, content: contractHeader(project.dataContract, project), note: "데이터 약속에서 만든 메시지 형식(펌웨어)" });
    out.push({ path: CONTRACT_TS, content: contractTs(project.dataContract), note: "데이터 약속에서 만든 메시지 형식(웹·앱)" });
  }
  const latest = new Map<string, { content: string; at: string }>();
  for (const file of project.workspaceFiles ?? []) {
    if (file.agent !== "sw" || !/^(SPEC|CLAUDE|AGENTS|CONTRACT)\.md$/.test(file.filename)) continue;
    const before = latest.get(file.filename);
    if (!before || before.at <= file.createdAt) latest.set(file.filename, { content: file.content, at: file.createdAt });
  }
  for (const [name, file] of latest) out.push({ path: name, content: file.content, note: "SW 명세서" });
  const platform = platformOf(project);
  if (platform === "arduino") {
    const sketch = sketchFor(project);
    for (const file of sketch?.files ?? []) {
      if (out.some((f) => f.path === `firmware/${file.name}`) || file.name === "contract.h") continue;
      out.push({ path: `firmware/${file.name}`, content: /\.ino$/i.test(file.name) && sketch!.source === "build" ? adoptPinsHeader(file.content, project) : file.content, note: "달그락이 만든 펌웨어" });
    }
  } else {
    const main = (project.build?.artifacts ?? []).find((a) => a.kind === "firmware" && /\.py$/i.test(a.filename));
    if (main) out.push({ path: `firmware/${main.filename}`, content: main.content, note: "달그락이 만든 펌웨어" });
  }
  return out;
}

export function seedSpace(space: CodeSpace, project: LocalProject, now = new Date()) {
  for (const file of seedFiles(project)) {
    try { writeFile(space, file.path, file.content, "server", { now, note: file.note }); } catch (error) { if (!(error instanceof CodeError)) throw error; }
  }
  try { writeFile(space, "README.md", readme(project, space), "server", { now, note: "작업 공간 안내" }); } catch (error) { if (!(error instanceof CodeError)) throw error; }
}

// ─── 코드에 적힌 핀 ────────────────────────────────────────────────

const CODE_FILE = /\.(ino|h|hpp|c|cc|cpp|py)$/i;
const PIN_PATTERNS = [
  /^\s*#\s*define\s+(PIN_[A-Za-z0-9_]+|[A-Za-z0-9_]+_PIN)\s+\(?\s*(A?\d+)\s*\)?\s*(?:\/\/.*|\/\*.*)?$/,
  /^\s*(?:static\s+|const\s+|constexpr\s+|inline\s+)*(?:unsigned\s+)?(?:int|uint8_t|uint16_t|byte|gpio_num_t|auto)\s+(PIN_[A-Za-z0-9_]+|[A-Za-z0-9_]+_PIN)\s*=\s*\(?\s*(?:GPIO_NUM_)?(A?\d+)\s*\)?\s*;/,
  /^(PIN_[A-Za-z0-9_]+|[A-Za-z0-9_]+_PIN)\s*=\s*(?:const\()?\s*(\d+)\s*\)?\s*(?:#.*)?$/
];

/** 코드 파일에서 핀 정의 줄을 찾는다 */
export function pinDefs(space: Pick<CodeSpace, "files">): PinDef[] {
  const out: PinDef[] = [];
  for (const file of space.files) {
    if (!CODE_FILE.test(file.path)) continue;
    file.content.split("\n").forEach((text, index) => {
      for (const pattern of PIN_PATTERNS) {
        const m = text.match(pattern);
        if (m) { out.push({ path: file.path, line: index + 1, symbol: m[1], value: m[2] }); break; }
      }
    });
  }
  return out.slice(0, 200);
}

const bare = (symbol: string) => symbol.toUpperCase().replace(/^PIN_/, "").replace(/_PIN$/, "");
export type PinMismatch = { path: string; line: number; symbol: string; inCode: string; inCircuit: string; text: string };

/** 코드의 핀 번호가 회로와 다른 곳. 이름이 회로의 신호와 같은데 번호가 다른 것만 본다 */
export function pinMismatches(defs: PinDef[], project: LocalProject): { approved: boolean; mismatches: PinMismatch[] } {
  const platform = platformOf(project);
  const expected = new Map(pinsOf(project).map((p) => [identifier(p.symbol), { token: pinToken(p, platform), pin: p }]));
  const approved = !!workflowFor(project).circuitApprovedAt;
  const mismatches: PinMismatch[] = [];
  for (const def of defs) {
    const want = expected.get(bare(def.symbol));
    if (!want) continue;
    // 아날로그 핀은 A0과 0을 같은 것으로 본다(보드에 따라 둘 다 쓴다)
    const same = def.value === want.token || (want.pin.role === "analog_input" && def.value.replace(/^A/, "") === String(want.pin.pin));
    if (same) continue;
    mismatches.push({ path: def.path, line: def.line, symbol: def.symbol, inCode: def.value, inCircuit: want.token, text: `${def.path} ${def.line}번째 줄: ${def.symbol}이 코드에서는 ${def.value}인데 ${approved ? "승인한 " : ""}회로에서는 ${want.token}이에요.` });
  }
  return { approved, mismatches };
}

export const PIN_FIX = "코드의 핀 번호를 회로에 맞추거나(핀 정의 파일을 include해서 쓰면 저절로 맞아요), 핀을 정말 바꿔야 하면 코드가 아니라 회로를 바꿔 주세요(변경 제안). 회로와 다른 핀으로 올리면 부품이 동작하지 않거나 상할 수 있어요.";

/** 설계 조각을 쓰는 파일 */
export function usesOf(space: Pick<CodeSpace, "files">, project: LocalProject): CodeSpaceMeta["uses"] {
  const symbols = pinsOf(project).map(pinSymbol);
  const generated = new Set([PINS_FILE, PINS_FILE.replace(/\.h$/, ".py"), CONTRACT_H, CONTRACT_TS]);
  const pins: string[] = [];
  const contract: string[] = [];
  for (const file of space.files) {
    if (generated.has(file.path) || /\.md$/i.test(file.path)) continue;
    if (/dalgrak_pins/.test(file.path) === false && (/dalgrak_pins/.test(file.content) || symbols.some((s) => file.content.includes(s)))) pins.push(file.path);
    if (/contract\.(h|ts)|["'/]contract["']|CONTRACT_BAUD|\bparseLine\b|\bsend_[a-z0-9_]+\(|\bmake_[a-z0-9_]+\(/.test(file.content)) contract.push(file.path);
  }
  return { pins: pins.slice(0, 40), contract: contract.slice(0, 40) };
}

/** 펌웨어의 중심 파일(.ino, 없으면 main.py)과 거기 적힌 버전 */
export function firmwareMain(space: Pick<CodeSpace, "files">): CodeSpaceMeta["firmware"] {
  const inos = space.files.filter((f) => /\.ino$/i.test(f.path)).sort((a, b) => Number(b.path.startsWith("firmware/")) - Number(a.path.startsWith("firmware/")) || b.updatedAt.localeCompare(a.updatedAt));
  const main = inos[0] ?? space.files.find((f) => /(^|\/)main\.py$/.test(f.path)) ?? null;
  return { main: main?.path ?? null, version: main ? detectVersion(main.content) : null };
}

/**
 * 설계가 바뀌었으면 서버가 만든 파일을 다시 만들고, 사람이 다시 볼 파일 목록을 돌려준다.
 * 바뀐 것이 없으면 null. space를 직접 고친다.
 */
export function syncDesign(space: CodeSpace, meta: CodeSpaceMeta, project: LocalProject, now = new Date()): NonNullable<CodeSpaceMeta["review"]> | null {
  const aspects = changedAspects(meta, project);
  if (!aspects.length) return null;
  const files: Array<{ path: string; why: string; touched: boolean }> = [];
  const add = (path: string, why: string) => { if (!files.some((f) => f.path === path)) files.push({ path, why, touched: false }); };
  const regenerate = (path: string, content: string | null, note: string, why: string) => {
    if (content === null) return;
    try { writeFile(space, path, content, "server", { now, note, overwrite: true }); add(path, why); }
    catch (error) { if (!(error instanceof CodeError)) throw error; if (error.code !== "same") add(path, `${why} (다시 만들지 못했어요: ${error.message})`); }
  };
  const uses = usesOf(space, project);
  if (aspects.includes("pins")) {
    regenerate(pinsFileFor(project), pinsFileContent(project), "회로가 바뀌어 핀 정의를 다시 만들었어요", "회로가 바뀌어 달그락이 다시 만들었어요. 무엇이 달라졌는지 차이를 확인해 주세요.");
    for (const path of uses.pins) add(path, "핀을 쓰는 코드예요. 바뀐 핀에 맞는지 확인해 주세요.");
    for (const def of pinDefs(space)) if (def.path !== pinsFileFor(project)) add(def.path, "핀 번호를 직접 적은 코드예요. 회로와 같은지 확인해 주세요.");
  }
  if (aspects.includes("contract") && project.dataContract) {
    const had = (path: string) => { try { getFile(space, path); return true; } catch { return false; } };
    if (had(CONTRACT_H) || platformOf(project) === "arduino") regenerate(CONTRACT_H, contractHeader(project.dataContract, project), "데이터 약속이 바뀌어 다시 만들었어요", "데이터 약속이 바뀌어 달그락이 다시 만들었어요.");
    regenerate(CONTRACT_TS, contractTs(project.dataContract), "데이터 약속이 바뀌어 다시 만들었어요", "데이터 약속이 바뀌어 달그락이 다시 만들었어요.");
    for (const path of uses.contract) add(path, "메시지를 보내거나 읽는 코드예요. 바뀐 약속에 맞는지 확인해 주세요.");
  }
  if (aspects.includes("power")) {
    const main = firmwareMain(space).main;
    if (main) add(main, "전원 조건이 바뀌었어요. 잠자기·측정 주기·전압에 기대는 코드를 확인해 주세요.");
  }
  // 앞서 남아 있던 확인 목록은 이어 간다
  for (const old of meta.review?.files ?? []) if (!old.touched) add(old.path, old.why);
  return { at: now.toISOString(), aspects: [...new Set([...(meta.review?.aspects ?? []), ...aspects])], files: files.slice(0, 40) };
}
