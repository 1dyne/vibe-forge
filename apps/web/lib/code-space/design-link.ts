import { setupStepName } from "../linux-device";
import { createHash } from "node:crypto";
import { contractHeader, contractTs } from "../contract";
import { boardCatalogId, boardFlashFor, detectVersion, sketchFor } from "../firmware-flash";
import type { FirmwarePlatform, LocalProject, PinAssignment } from "../project-types";
import { codeLang, pinsExt, platformLabel, roleLabel } from "../firmware-kinds";
import { uploadLabel, contractFor, configForBasis, hasUnits, instanceConfig, linksOf, unitsOf, type DesignUnit } from "../units";
import { unitFiles } from "../units-linux";
import { workflowFor } from "../workflow";
import { CodeError, getFile, writeFile } from "./ops";
import { runGuideText, type RunUnit } from "./run-guide";
import { CONTRACT_H, CONTRACT_TS, PINS_FILE, type CodeSpace, type CodeSpaceMeta, type DesignAspect, type DesignBasis, type PinDef, type ReviewFile, type UnitBasis } from "./types";

// 코드와 하드웨어 설계를 묶는 자리.
// - 작업 공간을 처음 만들 때 설계에서 시작 파일을 채운다(핀 정의, 데이터 약속 코드, SPEC.md, 달그락이 만든 펌웨어).
// - 설계(회로의 핀·데이터 약속·전원)가 바뀌면 그 지문이 달라진다. 서버가 만든 파일(핀 정의·약속 코드)은
//   서버가 다시 만들고, 사람이 다시 볼 파일 목록을 남긴다.
// - 코드에 적힌 핀 번호가 회로와 다르면 찾아낸다. 사람이 회로를 승인했으면 꼭 고칠 문제다.
//
// 장치를 따로 적은 설계(blueprint.units: 보드가 여럿이거나 같은 장치 여러 대)는 이 모든 일이 장치마다 돈다.
// 장치마다 폴더(units/<id>/, 작업대의 장치 파일과 같은 이름)가 있고, 그 안에 그 보드 기준의 핀 정의·시작 코드·
// 약속 코드·(리눅스 장치면) 설정 묶음이 들어간다. 같은 장치 여러 대(count)는 코드가 한 벌이라 폴더도 하나다.
// 장치를 따로 적지 않은 예전 프로젝트는 firmware/ 하나 그대로다.

const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value ?? null)).digest("hex").slice(0, 16);
const identifier = (value: string) => (value.replace(/[^A-Za-z0-9_]/g, "_").replace(/^([0-9])/, "_$1") || "SIGNAL").toUpperCase();

export const pinsOf = (project: Pick<LocalProject, "build">): PinAssignment[] => project.build?.blueprint.firmware.pinAssignments ?? [];
export const platformOf = (project: Pick<LocalProject, "build">) => project.build?.blueprint.firmware.platform ?? "arduino";
/** 회로가 정한 핀 값을 코드에 쓰는 모양으로(아날로그 입력은 A0처럼) */
export const pinToken = (pin: PinAssignment, platform: FirmwarePlatform = "arduino") => (platform === "arduino" && pin.role === "analog_input" ? `A${pin.pin}` : String(pin.pin));
export const pinSymbol = (pin: PinAssignment) => `PIN_${identifier(pin.symbol)}`;
export const pinsFileFor = (project: Pick<LocalProject, "build">) => PINS_FILE.replace(/\.h$/, `.${pinsExt(platformOf(project))}`);

// ─── 장치마다의 자리 ───────────────────────────────────────────────

/**
 * 코드가 놓이는 자리 하나. 장치를 따로 적은 설계면 장치마다 하나(units/<id>/),
 * 예전 프로젝트면 하나뿐이고(firmware/) 작업 공간 전체가 그 자리다.
 */
export type CodeScope = { unit: DesignUnit; dir: string; multi: boolean; pins: PinAssignment[]; platform: FirmwarePlatform; pinsFile: string | null; /** 기기에 넣는 만들기 단계의 이름(리눅스) */ step?: string };

export function scopesOf(project: Pick<LocalProject, "build">): CodeScope[] {
  const blueprint = project.build?.blueprint;
  if (!blueprint) return [];
  if (!hasUnits(blueprint)) {
    const unit = unitsOf(blueprint)[0];
    return [{ unit, dir: "firmware/", multi: false, pins: pinsOf(project), platform: platformOf(project), pinsFile: pinsFileFor(project), step: setupStepName(project) }];
  }
  return unitsOf(blueprint).map((unit) => {
    const dir = `units/${unit.id}/`;
    // 리눅스 장치는 핀을 쓸 때만 핀 파일을 둔다(카메라·USB만 쓰는 컴퓨터가 많다)
    const pinsFile = unit.platform === "linux" && !unit.firmware.pinAssignments.length ? null : `${dir}dalgrak_pins.${pinsExt(unit.platform)}`;
    return { unit, dir, multi: true, pins: unit.firmware.pinAssignments, platform: unit.platform, pinsFile, step: setupStepName(project) };
  });
}
export const isUnitLayout = (project: Pick<LocalProject, "build">) => hasUnits(project.build?.blueprint);
/** 이 파일이 그 자리의 것인가. 예전 프로젝트는 모든 파일이 한 자리다 */
export const inScope = (scope: CodeScope, path: string) => !scope.multi || path.startsWith(scope.dir);

/** 이 장치를 달그락 안에서 컴파일할 수 있나. 못 하면 이유(사람과 AI에게 그대로 보인다) */
export function compileNote(scope: CodeScope): { compilable: boolean; code: "linux" | "not_arduino" | null; why: string | null } {
  const { unit } = scope;
  if (scope.platform === "linux") return { compilable: false, code: "linux", why: `${unit.name}(${unit.board})는 리눅스 컴퓨터라 컴파일하지 않아요. 보드에 구워 넣는 펌웨어가 아니라, 리눅스 위에서 파이썬 프로그램을 그대로 돌리기 때문이에요. ${scope.multi ? `만들기 탭의 '${scope.step ?? "설정 넣기"}' 단계에서 파일 하나를 받아 기기로 옮겨 돌려요(${uploadLabel(unit.upload.method)}).` : `만들기 탭의 '${scope.step ?? "설정 넣기"}' 단계에서 파일 하나를 받아 기기로 옮겨 돌려요.`} 달그락 서버는 이 프로그램을 실행하지 않아요.` };
  if (scope.platform === "micropython") return { compilable: false, code: "not_arduino", why: `${scope.multi ? `${unit.name}의 ` : "이 "}펌웨어는 파이썬(MicroPython)이라 컴파일하지 않아요. 묶음을 내려받아 보드에 그대로 복사해 올려요.` };
  if (scope.platform !== "arduino") return { compilable: false, code: "not_arduino", why: `${scope.multi ? `${unit.name}의 ` : "이 "}코드 방식 '${platformLabel(scope.platform)}'은 달그락이 컴파일하지 못해요. 묶음을 내려받아 그 도구로 만들고 올려요.` };
  return { compilable: true, code: null, why: null };
}

// ─── 설계의 지문 ───────────────────────────────────────────────────

const contractPart = (c: LocalProject["dataContract"]) => (c ? { transport: c.transport, format: c.format, baud: c.baud, messages: c.messages, ...(c.description ? { description: c.description } : {}) } : null);

export function designBasis(project: LocalProject, at = new Date().toISOString()): DesignBasis {
  const blueprint = project.build?.blueprint;
  const power = sha(project.power ? { supply: blueprint?.supplyVoltage ?? null, source: project.power.source, rails: project.power.rails ?? null, modes: project.power.modes } : { supply: blueprint?.supplyVoltage ?? null });
  if (!isUnitLayout(project)) {
    // 예전 프로젝트: 저장된 지문과 같은 식이어야 한다(식이 바뀌면 멀쩡한 프로젝트에 '설계가 바뀌었어요'가 뜬다)
    return {
      pins: sha(blueprint ? { board: blueprint.board, platform: blueprint.firmware.platform, pins: [...blueprint.firmware.pinAssignments].map((p) => [p.symbol, p.pin, p.role]).sort() } : null),
      contract: sha(contractPart(project.dataContract)),
      power, at
    };
  }
  const units: Record<string, UnitBasis> = {};
  for (const scope of scopesOf(project)) {
    const generated = generatedFiles(project, scope);
    units[scope.unit.id] = {
      pins: sha({ board: scope.unit.board, platform: scope.platform, pins: [...scope.pins].map((p) => [p.symbol, p.pin, p.role]).sort() }),
      contract: sha(generated.filter((f) => f.kind === "contract").map((f) => [f.path, f.content])),
      setup: sha(generated.filter((f) => f.kind === "setup").map((f) => [f.path, /\/unit_config\.(h|py)$/.test(f.path) ? configForBasis(scope.unit, f.content) : f.content]))
    };
  }
  return { pins: sha(Object.entries(units).map(([id, u]) => [id, u.pins])), contract: sha({ top: contractPart(project.dataContract), units: Object.entries(units).map(([id, u]) => [id, u.contract]) }), power, at, units };
}

const ASPECT_LABEL: Record<DesignAspect, string> = { pins: "회로의 핀 배치", contract: "데이터 약속", power: "전원 조건", setup: "장치 설정" };
export const aspectLabel = (aspect: DesignAspect) => ASPECT_LABEL[aspect];
const ASPECTS = ["pins", "contract", "power", "setup"] as const;

export type UnitChange = { scope: CodeScope; aspects: DesignAspect[]; /** 작업 공간이 아직 모르는 장치(새로 생겼거나, 예전 모양에서 넘어온 프로젝트) */ fresh: boolean };

/** 장치마다: 코드가 만들어진 뒤로 그 장치의 무엇이 바뀌었나 */
export function changedUnits(meta: Pick<CodeSpaceMeta, "basis">, project: LocalProject, now = designBasis(project)): UnitChange[] {
  if (!now.units) return [];
  const out: UnitChange[] = [];
  for (const scope of scopesOf(project)) {
    const before = meta.basis.units?.[scope.unit.id];
    const after = now.units[scope.unit.id];
    const aspects = (["pins", "contract", "setup"] as const).filter((a) => !before || before[a] !== after[a]);
    if (aspects.length) out.push({ scope, aspects: [...aspects], fresh: !before });
  }
  return out;
}

/** 코드가 만들어진 뒤로 설계의 어느 부분이 바뀌었나 */
export function changedAspects(meta: Pick<CodeSpaceMeta, "basis">, project: LocalProject): DesignAspect[] {
  const now = designBasis(project);
  const found = new Set<DesignAspect>((["pins", "contract", "power"] as const).filter((aspect) => meta.basis[aspect] !== now[aspect]));
  for (const unit of changedUnits(meta, project, now)) for (const aspect of unit.aspects) found.add(aspect);
  return ASPECTS.filter((aspect) => found.has(aspect));
}

// ─── 서버가 만드는 파일 ────────────────────────────────────────────

const oneLine = (text: string) => text.replace(/[\r\n]+/g, " ").replace(/\*\//g, "* /").slice(0, 120);

/** 핀 정의 파일. 회로가 바뀌면 서버가 이 파일을 다시 만든다. scope를 주면 그 장치의 보드 기준이다 */
export function pinsFileContent(project: LocalProject, scope: CodeScope | undefined = scopesOf(project)[0]): string | null {
  const blueprint = project.build?.blueprint;
  if (!blueprint || !scope) return null;
  const { pins, platform, unit } = scope;
  const board = scope.multi ? unit.board : blueprint.board;
  const approved = !!workflowFor(project).circuitApprovedAt;
  const head = [
    `${oneLine(project.name)} · ${scope.multi ? `${oneLine(unit.name)} · ` : ""}핀 정의 (달그락 대장간이 회로에서 만든 파일이에요)`,
    "이 파일은 손으로 고치지 않아요. 핀을 바꾸려면 회로를 바꾸고, 그러면 달그락이 이 파일을 다시 만들어요.",
    `보드: ${oneLine(board)}${!pins.length ? "" : ` · ${approved ? "확정한 회로의 핀이에요" : "아직 확정하지 않은 회로의 핀이에요. 바뀔 수 있어요"}`}`,
    ...(scope.multi ? [`이 번호는 ${oneLine(unit.name)}(${unit.id}) 보드 기준이에요. 다른 장치의 핀 파일과 섞어 쓰지 않아요.`] : [])
  ];
  if (codeLang(platform) === "python" || codeLang(platform) === "text") {
    return [...head.map((l) => `# ${l}`), "", ...pins.map((p) => `${pinSymbol(p)} = ${pinToken(p, platform)}  # ${roleLabel(p.role)} · ${oneLine(p.symbol)}`), ...(pins.length ? [] : ["# 회로에 아직 핀 배치가 없어요."]), ""].join("\n");
  }
  return [...head.map((l) => `// ${l}`), "#pragma once", "", `#define DALGRAK_BOARD "${oneLine(board).replace(/["\\]/g, "")}"`, ...pins.map((p) => `#define ${pinSymbol(p)} ${pinToken(p, platform)} // ${roleLabel(p.role)} · ${oneLine(p.symbol)}`), ...(pins.length ? [] : ["// 회로에 아직 핀 배치가 없어요."]), ""].join("\n");
}

export type GeneratedFile = { path: string; content: string; note: string; kind: "pins" | "contract" | "setup" };

/**
 * 장치 하나의 폴더에 서버가 설계에서 만들어 넣는 파일(장치를 따로 적은 설계에서만).
 * - pins: 그 보드 기준의 핀 정의
 * - contract: 이 장치가 낀 약속(unitContracts)의 약속 코드. 약속의 양쪽 장치 폴더에 각각 들어간다
 * - setup: 같은 장치 여러 대의 번호 파일(unit_config), 리눅스 장치의 설정 묶음(앱 뼈대 dalgeurak_app.py 포함)
 */
export function generatedFiles(project: LocalProject, scope: CodeScope): GeneratedFile[] {
  if (!scope.multi) return [];
  const { unit, dir } = scope;
  const out: GeneratedFile[] = [];
  const pins = scope.pinsFile ? pinsFileContent(project, scope) : null;
  if (scope.pinsFile && pins !== null) out.push({ path: scope.pinsFile, content: pins, note: `${unit.name}의 회로에서 만든 핀 정의`, kind: "pins" });
  for (const file of unitFiles(project)) {
    if (file.unitId !== unit.id || !file.filename.startsWith(dir)) continue;
    const contract = /^contract_/.test(file.name);
    out.push({ path: file.filename, content: file.content, note: contract ? `${file.label} (${unit.name})` : `${unit.name}의 리눅스 설정 묶음: ${file.label}`, kind: contract ? "contract" : "setup" });
  }
  // 앱(컴퓨터·휴대폰)과 주고받는 프로젝트 약속: 바깥과 이어진 아두이노 장치의 폴더에 넣는다(그 쌍의 약속을 따로 정했으면 그쪽이 이긴다)
  if (project.dataContract && unit.platform === "arduino") {
    const outward = linksOf(project.build?.blueprint).some((l) => l.from === unit.id && !unitsOf(project.build?.blueprint).some((u) => u.id === l.to) && !contractFor(project, [l.from, l.to]));
    if (outward) out.push({ path: `${dir}contract.h`, content: contractHeader(project.dataContract, { name: `${project.name} · ${unit.name}` }), note: `앱과의 데이터 약속에서 만든 메시지 형식 (${unit.name})`, kind: "contract" });
  }
  const config = instanceConfig(unit);
  if (config) out.push({ path: `${dir}${config.name}`, content: config.content, note: `${unit.name} ${unit.count}대의 번호 파일(코드는 한 벌이고 올릴 때 달그락이 번호를 넣어요)`, kind: "setup" });
  return out;
}

/** 실행 안내(run-guide)에 넘기는 장치 목록. 장치를 따로 적지 않은 프로젝트는 빈 배열 */
export function runUnits(project: Pick<LocalProject, "build">): RunUnit[] {
  return scopesOf(project).filter((s) => s.multi).map((s) => ({ id: s.unit.id, name: s.unit.name, dir: s.dir, platform: s.platform, how: uploadLabel(s.unit.upload.method), step: s.step }));
}

function readme(project: LocalProject, space: CodeSpace): string {
  if (isUnitLayout(project)) {
    const scopes = scopesOf(project);
    const lines = scopes.map((s) => {
      const note = compileNote(s);
      return `- \`${s.dir}\` ${s.unit.name}${s.unit.count > 1 ? ` (같은 것 ${s.unit.count}대, 코드는 한 벌)` : ""} · ${s.unit.board} · ${note.compilable ? "달그락 안에서 컴파일해요" : s.platform === "linux" ? "리눅스 컴퓨터라 컴파일하지 않고, 폴더째 옮겨 실행해요" : "컴파일하지 않고 그대로 복사해 올려요"}${s.pinsFile ? ` · 핀 정의 \`${s.pinsFile.split("/").pop()}\`` : ""}`;
    });
    return `# ${project.name} · 코드 작업 공간

달그락 대장간 안에서 코드를 쓰고 고치는 곳이에요. 달그락(AI)과 사람이 같은 파일을 봐요.
이 프로젝트는 코드가 올라가는 장치를 따로 적은 설계라, 장치마다 폴더가 따로 있어요.

## 폴더
${lines.join("\n")}
- \`web/\` 브라우저에서 여는 화면(HTML·JS·CSS). 코드 화면의 '미리보기'로 바로 볼 수 있어요.
- \`SPEC.md\` 무엇을 만드는지 적은 명세서.

장치 폴더 안의 핀 정의, 약속 코드(contract로 시작하는 파일), 번호 파일(unit_config)은 달그락이 설계에서 만든 파일이에요. 손으로 고치지 않아요.
핀 번호는 그 장치의 보드 기준이에요. 한 장치의 코드는 그 장치 폴더의 핀 정의만 써요.

## 달그락 안에서 되는 것
- 펌웨어 컴파일: 장치를 골라 그 장치의 보드로 컴파일해요. 오류가 나면 파일과 줄을 알려 줘요.
- 웹 화면 미리보기. 미리보기는 달그락과 분리된 틀 안에서 돌아요.
- 묶음 내려받기(zip).

## 달그락 안에서 안 되는 것
- 리눅스 컴퓨터(라즈베리 파이 등)의 프로그램과 파이썬·Node 같은 서버 프로그램은 달그락 서버에서 실행하지 않아요. 묶음을 내려받아 그 기기에서 돌려요.

${runGuideText(space.files.map((f) => f.path), project.name, runUnits(project))}
`;
  }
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
function adoptPinsHeader(source: string, pins: PinAssignment[]): string {
  const symbols = new Set(pins.map(pinSymbol));
  if (!symbols.size) return source;
  const lines = source.split("\n");
  const kept = lines.filter((line) => { const m = line.match(/^\s*const int (PIN_[A-Z0-9_]+) = [A0-9]+;\s*$/); return !(m && symbols.has(m[1])); });
  if (kept.length === lines.length || /dalgrak_pins\.h/.test(source)) return source;
  const at = Math.max(0, kept.findIndex((line) => !line.startsWith("//")));
  kept.splice(at, 0, '#include "dalgrak_pins.h" // 핀 번호는 회로에서 만든 이 파일에 있어요');
  return kept.join("\n");
}

type Seed = { path: string; content: string; note: string };

/** 장치 하나의 시작 코드(달그락이 회로에서 만든 펌웨어). 서버가 다시 만들지 않는, 사람과 AI가 고쳐 가는 파일이다 */
function unitStartFiles(project: LocalProject, scope: CodeScope): Seed[] {
  const { unit, dir } = scope;
  const out: Seed[] = [];
  const generated = new Set(generatedFiles(project, scope).map((f) => f.path));
  if (scope.platform === "arduino") {
    const sketch = sketchFor(project, unit.id);
    for (const file of sketch?.files ?? []) {
      const path = `${dir}${file.name}`;
      if (generated.has(path) || out.some((f) => f.path === path)) continue;
      out.push({ path, content: /\.ino$/i.test(file.name) && sketch!.source === "build" ? adoptPinsHeader(file.content, scope.pins) : file.content, note: `달그락이 만든 ${unit.name}의 펌웨어` });
    }
  } else if (scope.platform !== "linux") {
    for (const a of project.build?.artifacts ?? []) {
      const name = a.filename.split("/").pop() ?? a.filename;
      if (a.kind !== "firmware" || a.unitId !== unit.id || (scope.platform === "micropython" && !/\.py$/i.test(name)) || generated.has(`${dir}${name}`) || out.some((f) => f.path === `${dir}${name}`)) continue;
      out.push({ path: `${dir}${name}`, content: a.content, note: `달그락이 만든 ${unit.name}의 펌웨어` });
    }
  }
  return out;
}

/** SW 달그락이 가장 나중에 쓴 명세서 묶음 */
function latestSpecs(project: LocalProject): Map<string, { content: string; at: string }> {
  const latest = new Map<string, { content: string; at: string }>();
  for (const file of project.workspaceFiles ?? []) {
    if (file.agent !== "sw" || !/^(SPEC|CLAUDE|AGENTS|CONTRACT)\.md$/.test(file.filename)) continue;
    const before = latest.get(file.filename);
    if (!before || before.at <= file.createdAt) latest.set(file.filename, { content: file.content, at: file.createdAt });
  }
  return latest;
}
/**
 * 작업 공간을 만든 뒤에 새로 쓴 명세서를 넣는다. 한 번 넣은 것은 다시 넣지 않는다(그 뒤에 여기서 고치거나 지운 것을 되돌리지 않는다).
 * 예전 내용은 기록에 남는다. 새로 쓴 명세서가 없으면 null.
 */
export function syncSpec(space: CodeSpace, meta: Pick<CodeSpaceMeta, "createdAt" | "specAt">, project: LocalProject, now = new Date()): { at: string; files: string[] } | null {
  const since = meta.specAt ?? meta.createdAt, fresh = [...latestSpecs(project)].filter(([, f]) => f.at > since);
  if (!fresh.length) return null;
  const files: string[] = [];
  for (const [name, file] of fresh) {
    const mine = space.files.find((f) => f.path === name);
    if (mine && mine.by !== "server" && mine.updatedAt > file.at) continue;
    try { writeFile(space, name, file.content, "server", { now, note: "새 명세서를 넣었어요", overwrite: true }); files.push(name); }
    catch (error) { if (!(error instanceof CodeError)) throw error; }
  }
  return { at: fresh.map(([, f]) => f.at).sort().at(-1)!, files };
}

/** 작업 공간을 처음 만들 때 설계에서 채우는 시작 파일 */
export function seedFiles(project: LocalProject): Seed[] {
  const out: Seed[] = [];
  const multi = isUnitLayout(project);
  if (multi) {
    for (const scope of scopesOf(project)) out.push(...generatedFiles(project, scope).map(({ path, content, note }) => ({ path, content, note })), ...unitStartFiles(project, scope));
    if (project.dataContract) out.push({ path: CONTRACT_TS, content: contractTs(project.dataContract), note: "데이터 약속에서 만든 메시지 형식(웹·앱)" });
  } else {
    const pins = pinsFileContent(project);
    if (pins) out.push({ path: pinsFileFor(project), content: pins, note: "회로에서 만든 핀 정의" });
    if (project.dataContract) {
      out.push({ path: CONTRACT_H, content: contractHeader(project.dataContract, project), note: "데이터 약속에서 만든 메시지 형식(펌웨어)" });
      out.push({ path: CONTRACT_TS, content: contractTs(project.dataContract), note: "데이터 약속에서 만든 메시지 형식(웹·앱)" });
    }
  }
  for (const [name, file] of latestSpecs(project)) out.push({ path: name, content: file.content, note: "SW 명세서" });
  if (multi) return out;
  const platform = platformOf(project);
  if (platform === "arduino") {
    const sketch = sketchFor(project);
    for (const file of sketch?.files ?? []) {
      if (out.some((f) => f.path === `firmware/${file.name}`) || file.name === "contract.h") continue;
      out.push({ path: `firmware/${file.name}`, content: /\.ino$/i.test(file.name) && sketch!.source === "build" ? adoptPinsHeader(file.content, pinsOf(project)) : file.content, note: "달그락이 만든 펌웨어" });
    }
  } else {
    const main = (project.build?.artifacts ?? []).find((a) => a.kind === "firmware" && /\.(py|c|txt)$/i.test(a.filename));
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
export type PinMismatch = { path: string; line: number; symbol: string; inCode: string; inCircuit: string; text: string; /** 장치를 따로 적은 설계일 때 어느 장치의 코드인가 */ unitId?: string };

/**
 * 코드의 핀 번호가 회로와 다른 곳. 이름이 회로의 신호와 같은데 번호가 다른 것만 본다.
 * 장치를 따로 적은 설계는 장치마다 본다: 그 장치 폴더의 코드를 그 장치 보드의 핀과 견준다(unitId를 주면 그 장치만).
 */
export function pinMismatches(defs: PinDef[], project: LocalProject, unitId?: string): { approved: boolean; mismatches: PinMismatch[] } {
  const approved = !!workflowFor(project).circuitApprovedAt;
  const mismatches: PinMismatch[] = [];
  for (const scope of scopesOf(project)) {
    if (scope.multi && unitId && scope.unit.id !== unitId) continue;
    const expected = new Map(scope.pins.map((p) => [identifier(p.symbol), { token: pinToken(p, scope.platform), pin: p }]));
    for (const def of defs) {
      if (!inScope(scope, def.path)) continue;
      const want = expected.get(bare(def.symbol));
      if (!want) continue;
      // 아날로그 핀은 A0과 0을 같은 것으로 본다(보드에 따라 둘 다 쓴다)
      const same = def.value === want.token || (want.pin.role === "analog_input" && def.value.replace(/^A/, "") === String(want.pin.pin));
      if (same) continue;
      mismatches.push({ path: def.path, line: def.line, symbol: def.symbol, inCode: def.value, inCircuit: want.token, ...(scope.multi ? { unitId: scope.unit.id } : {}), text: `${def.path} ${def.line}번째 줄: ${def.symbol}이 코드에서는 ${def.value}인데 ${approved ? "승인한 " : ""}${scope.multi ? `${scope.unit.name}의 ` : ""}회로에서는 ${want.token}이에요.` });
    }
  }
  return { approved, mismatches };
}

export const PIN_FIX = "코드의 핀 번호를 회로에 맞추거나(핀 정의 파일을 include해서 쓰면 저절로 맞아요), 핀을 정말 바꿔야 하면 코드가 아니라 회로를 바꿔 주세요(변경 제안). 회로와 다른 핀으로 올리면 부품이 동작하지 않거나 상할 수 있어요.";

const CONTRACT_USE = /contract(_[a-z0-9_]+)?\.(h|ts|py)|["'/]contract["']|\bimport\s+contract_|\bfrom\s+contract_|CONTRACT_BAUD|\bparseLine\b|\bsend_[a-z0-9_]+\(|\bmake_[a-z0-9_]+\(/;

/** 설계 조각을 쓰는 파일 */
export function usesOf(space: Pick<CodeSpace, "files">, project: LocalProject): CodeSpaceMeta["uses"] {
  const scopes = scopesOf(project);
  const generated = new Set([PINS_FILE, PINS_FILE.replace(/\.h$/, ".py"), PINS_FILE.replace(/\.h$/, ".txt"), CONTRACT_H, CONTRACT_TS, ...scopes.flatMap((s) => generatedFiles(project, s).map((f) => f.path))]);
  const pins: string[] = [];
  const contract: string[] = [];
  for (const file of space.files) {
    if (generated.has(file.path) || /\.md$/i.test(file.path)) continue;
    const symbols = scopes.filter((s) => inScope(s, file.path)).flatMap((s) => s.pins.map(pinSymbol));
    if (/dalgrak_pins/.test(file.path) === false && (/dalgrak_pins/.test(file.content) || symbols.some((s) => file.content.includes(s)))) pins.push(file.path);
    if (CONTRACT_USE.test(file.content)) contract.push(file.path);
  }
  return { pins: pins.slice(0, 40), contract: contract.slice(0, 40) };
}

/**
 * 펌웨어의 중심 파일(.ino, 없으면 main.py)과 거기 적힌 버전.
 * dir을 주면 그 장치 폴더 안에서만 찾는다(리눅스 장치는 앱 뼈대 dalgeurak_app.py가 중심이다).
 */
export function firmwareMain(space: Pick<CodeSpace, "files">, dir?: string): CodeSpaceMeta["firmware"] {
  const files = dir ? space.files.filter((f) => f.path.startsWith(dir)) : space.files;
  const inos = files.filter((f) => /\.ino$/i.test(f.path)).sort((a, b) => Number(b.path.startsWith("firmware/")) - Number(a.path.startsWith("firmware/")) || b.updatedAt.localeCompare(a.updatedAt));
  const main = inos[0] ?? files.find((f) => /(^|\/)main\.py$/.test(f.path)) ?? files.find((f) => /^(firmware|units\/[^/]+)\/(main\.(c|cpp|rs)|code\.py)$/.test(f.path)) ?? (dir ? files.find((f) => f.path === `${dir}dalgeurak_app.py`) : undefined) ?? null;
  const about = main ? codeAbout(main.content) : null;
  return { main: main?.path ?? null, version: main ? detectVersion(main.content) : null, ...(about ? { about } : {}) };
}

/**
 * 프로그램이 하는 일 한 문장. 중심 파일 맨 위의 설명(#·//·""")에서 '…요.'로 끝나는 첫 문장을 읽는다. 설명이 없으면 null.
 * 집 폴더 아래에 남기는 파일을 이름만 적었으면 코드에 적힌 자리(~/폴더/이름)로 바꿔, 어디서 보는지 알게 한다.
 */
export function codeAbout(content: string): string | null {
  const head: string[] = [];
  for (const raw of content.split("\n").slice(0, 40)) {
    const l = raw.trim();
    if (!l || l.startsWith("#!") || l === '"""' || l === "/*" || l === "*/") { if (head.length && !l) break; continue; }
    if (!/^(#(?!include|define|pragma)|\/\/|\*|""")/.test(l)) break;
    head.push(l.replace(/^(#+|\/\/+|\*+|""")\s*/, "").replace(/"""$/, ""));
  }
  const said = head.join("\n").split(/(?<=요\.)\s+|\n/).map((t) => t.trim()).find((t) => /[가-힣]요\.$/.test(t) && t.length <= 160 && !/손으로 고치지|만든 파일/.test(t));
  if (!said) return null;
  const at = /expanduser\(\s*["']~["']\s*\)((?:\s*,\s*["'][\w.-]+["'])+)/.exec(content)?.[1].match(/[\w.-]+/g);
  const file = at?.at(-1);
  return file && said.includes(file) && !said.includes(`/${file}`) ? said.replace(file, `~/${at!.join("/")}`) : said;
}

/** 장치마다의 중심 파일. 장치를 따로 적지 않은 프로젝트는 undefined */
export function unitMains(space: Pick<CodeSpace, "files">, project: LocalProject): Record<string, CodeSpaceMeta["firmware"]> | undefined {
  if (!isUnitLayout(project)) return undefined;
  return Object.fromEntries(scopesOf(project).map((s) => [s.unit.id, firmwareMain(space, s.dir)]));
}

/**
 * 설계가 바뀌었으면 서버가 만든 파일을 다시 만들고, 사람이 다시 볼 파일 목록을 돌려준다.
 * 바뀐 것이 없으면 null. space를 직접 고친다.
 */
export function syncDesign(space: CodeSpace, meta: CodeSpaceMeta, project: LocalProject, now = new Date()): NonNullable<CodeSpaceMeta["review"]> | null {
  const aspects = changedAspects(meta, project);
  if (!aspects.length) return null;
  const files: ReviewFile[] = [];
  const add = (path: string, why: string, tag: { unit?: string; aspect?: DesignAspect } = {}) => { if (!files.some((f) => f.path === path)) files.push({ path, why, touched: false, ...tag }); };
  const has = (path: string) => space.files.some((f) => f.path === path);
  const regenerate = (path: string, content: string | null, note: string, why: string, tag: { unit?: string; aspect?: DesignAspect } = {}) => {
    if (content === null) return;
    try { writeFile(space, path, content, "server", { now, note, overwrite: true }); add(path, why, tag); }
    catch (error) { if (!(error instanceof CodeError)) throw error; if (error.code !== "same") add(path, `${why} (다시 만들지 못했어요: ${error.message})`, tag); }
  };
  const uses = usesOf(space, project);
  if (isUnitLayout(project)) {
    // 장치마다: 그 장치의 바뀐 부분만 그 장치의 폴더에서 다시 만든다
    for (const { scope, aspects: changed, fresh } of changedUnits(meta, project)) {
      const { unit, dir } = scope;
      const generated = generatedFiles(project, scope);
      const of = (kind: "pins" | "contract" | "setup") => generated.filter((f) => f.kind === kind);
      if (changed.includes("pins")) {
        const tag = { unit: unit.id, aspect: "pins" as const };
        for (const f of of("pins")) regenerate(f.path, f.content, `${unit.name}의 회로가 바뀌어 핀 정의를 다시 만들었어요`, `${unit.name}의 회로가 바뀌어 달그락이 다시 만들었어요. 무엇이 달라졌는지 차이를 확인해 주세요.`, tag);
        for (const path of uses.pins) if (path.startsWith(dir)) add(path, `${unit.name}의 핀을 쓰는 코드예요. 바뀐 핀에 맞는지 확인해 주세요.`, tag);
        for (const def of pinDefs(space)) if (def.path.startsWith(dir) && def.path !== scope.pinsFile) add(def.path, `핀 번호를 직접 적은 코드예요. ${unit.name}의 회로와 같은지 확인해 주세요.`, tag);
      }
      if (changed.includes("contract")) {
        const tag = { unit: unit.id, aspect: "contract" as const };
        for (const f of of("contract")) regenerate(f.path, f.content, "데이터 약속이 바뀌어 약속 코드를 다시 만들었어요", `${unit.name}의 데이터 약속이 바뀌어 달그락이 다시 만들었어요. 바뀐 줄은 기록의 차이에서 볼 수 있어요.`, tag);
        for (const path of uses.contract) if (path.startsWith(dir)) add(path, `${unit.name}에서 메시지를 보내거나 읽는 코드예요. 바뀐 약속에 맞는지 확인해 주세요.`, tag);
      }
      if (changed.includes("setup")) {
        const tag = { unit: unit.id, aspect: "setup" as const };
        for (const f of of("setup")) {
          const existing = space.files.find((x) => x.path === f.path);
          // 사람이나 AI가 고친 파일(앱 뼈대 등)은 덮어쓰지 않고 다시 보라고만 한다
          if (existing && existing.by !== "server") { if (existing.content !== f.content && !fresh) add(f.path, `${unit.name}의 설정이 바뀌었어요. 이 파일은 직접 고친 파일이라 달그락이 다시 만들지 않았어요. 바뀐 설정에 맞는지 확인해 주세요.`, tag); continue; }
          regenerate(f.path, f.content, `${unit.name}의 설정이 바뀌어 다시 만들었어요`, `${unit.name}의 설정이 바뀌어 달그락이 다시 만들었어요.`, tag);
        }
      }
      // 작업 공간이 처음 보는 장치: 시작 코드를 채운다(이미 있는 파일은 건드리지 않는다)
      if (fresh) for (const f of unitStartFiles(project, scope)) if (!has(f.path)) regenerate(f.path, f.content, f.note, `${unit.name}의 시작 코드예요. 설계에 장치가 생겨 달그락이 만들었어요.`, { unit: unit.id });
    }
    if (aspects.includes("contract") && project.dataContract) regenerate(CONTRACT_TS, contractTs(project.dataContract), "데이터 약속이 바뀌어 다시 만들었어요", "데이터 약속이 바뀌어 달그락이 다시 만들었어요.", { aspect: "contract" });
    if (aspects.includes("contract")) for (const path of uses.contract) if (!scopesOf(project).some((s) => path.startsWith(s.dir))) add(path, "메시지를 보내거나 읽는 코드예요. 바뀐 약속에 맞는지 확인해 주세요.", { aspect: "contract" });
    if (aspects.includes("power")) for (const scope of scopesOf(project)) { const main = firmwareMain(space, scope.dir).main; if (main) add(main, "전원 조건이 바뀌었어요. 잠자기·측정 주기·전압에 기대는 코드를 확인해 주세요.", { unit: scope.unit.id, aspect: "power" }); }
  } else {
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
  }
  // 앞서 남아 있던 확인 목록은 이어 간다
  for (const old of meta.review?.files ?? []) if (!old.touched) add(old.path, old.why, { ...(old.unit ? { unit: old.unit } : {}), ...(old.aspect ? { aspect: old.aspect } : {}) });
  return { at: now.toISOString(), aspects: [...new Set([...(meta.review?.aspects ?? []), ...aspects])], files: files.slice(0, 60) };
}
