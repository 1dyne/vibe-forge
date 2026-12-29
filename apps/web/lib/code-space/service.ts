import { compileRunning, type CompileRunning } from "../firmware-flash";
import { STARTER } from "../firmware-shared";
import { annotateProject, getProject } from "../local-project-store";
import type { LocalProject } from "../project-types";
import type { UnitInstance } from "../units";
import { changedAspects, changedUnits, aspectLabel, compileNote, designBasis, firmwareMain, isUnitLayout, pinDefs, pinMismatches, scopesOf, seedSpace, syncDesign, syncSpec, unitMains, usesOf, PIN_FIX } from "./design-link";
import { CodeError, emptySpace, totalBytes } from "./ops";
import { previewEntries } from "./preview";
import { loadSpace, newSpaceKey, saveSpace } from "./store";
import { isScreenFile, type CodeSpace, type CodeSpaceMeta, type CompileSummary } from "./types";

// 코드 작업 공간을 여닫는 한 자리. 도구(lib/tools/code-tools.ts)와 화면 API(app/api/code)가 모두 여기를 지난다.
// - 프로젝트마다 한 번에 하나씩만 고친다(줄 세우기).
// - 처음 열 때 설계에서 시작 파일을 채운다.
// - 열 때마다 설계가 바뀌었는지 보고, 바뀌었으면 서버가 만든 파일을 다시 만들고 다시 볼 목록을 남긴다.
// - 바뀐 것이 있으면 파일 묶음을 저장하고, 프로젝트 안의 요약(codeSpace)을 고친다.

const queueKey = Symbol.for("dalgeurak.codeSpaceQueues");
const queues: Map<string, Promise<unknown>> = ((globalThis as Record<symbol, unknown>)[queueKey] as Map<string, Promise<unknown>> | undefined) ?? new Map();
(globalThis as Record<symbol, unknown>)[queueKey] = queues;

function serialized<T>(projectId: string, operation: () => Promise<T>): Promise<T> {
  const next = (queues.get(projectId) ?? Promise.resolve()).then(operation, operation);
  const tail = next.then(() => undefined, () => undefined);
  queues.set(projectId, tail);
  void tail.then(() => { if (queues.get(projectId) === tail) queues.delete(projectId); });
  return next;
}

/** 서버가 회로에서 만들어 두는 파일(핀 정의·약속 코드·번호·열쇠 자리). 사람이나 대장이 쓴 프로그램이 아니다 */
const SERVER_MADE = /(^|\/)(dalgrak_[\w-]+|contract_\w+|unit_config|first-boot-setup)\.\w+$/;
/** 돌릴 프로그램이 하나도 없는가: 서버가 만든 파일을 빼고, 빈 줄과 주석만 있는 파일은 빈 파일로 센다 */
export const blankCode = (files: Array<{ path: string; content: string }>): boolean => files.filter((f) => /\.(py|ino|cpp|cc|c|h|hpp|m?js|ts|sh|html)$/i.test(f.path) && !SERVER_MADE.test(f.path)).every((f) => !f.content.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").some((l) => l.trim() && !/^\s*(#(?!include|define)|\/\/)/.test(l)));

function metaFor(space: CodeSpace, project: LocalProject, previous: CodeSpaceMeta, now: Date): CodeSpaceMeta {
  const { units: _old, ...rest } = previous;
  const mains = unitMains(space, project);
  // 장치를 따로 적은 설계: 장치마다 중심 파일을 따로 둔다. 맨 위의 firmware는 컴파일할 수 있는 첫 장치의 것이다
  const scopes = scopesOf(project);
  const lead = mains ? (scopes.find((s) => compileNote(s).compilable && mains[s.unit.id]?.main) ?? scopes.find((s) => mains[s.unit.id]?.main)) : null;
  const units = mains ? Object.fromEntries(Object.entries(mains).map(([id, main]) => [id, { ...main, starter: !main.main || STARTER.test(space.files.find((f) => f.path === main.main)?.content ?? ""), ...(previous.units?.[id]?.lastCompile ? { lastCompile: previous.units[id].lastCompile } : {}) }])) : undefined;
  const webAt = previous.webAt ?? (previous.pages ? previous.createdAt : space.files.filter((f) => f.by !== "server" && isScreenFile(f.path)).map((f) => f.updatedAt).sort()[0]);
  return { ...rest, ...(webAt ? { webAt } : {}), updatedAt: now.toISOString(), files: space.files.length, bytes: totalBytes(space), blank: blankCode(space.files), pages: previewEntries(space.files).length, pins: pinDefs(space), uses: usesOf(space, project), firmware: mains ? (lead ? mains[lead.unit.id] : { main: null, version: null }) : firmwareMain(space), ...(units ? { units } : {}) };
}

export type Opened = { project: LocalProject; space: CodeSpace; meta: CodeSpaceMeta };
export type OpenResult<T> = Opened & { result: T; created: boolean; synced: NonNullable<CodeSpaceMeta["review"]> | null; /** 이번에 새로 넣은 명세서 파일 */ specs: string[] };

export const NO_SPACE = "이 프로젝트에는 아직 코드 작업 공간이 없어요.";

/**
 * 작업 공간을 열고 일을 한다. create가 참이면 없을 때 만든다(시작 파일을 설계에서 채운다).
 * ownerId는 부른 쪽이 확인한 소유자다(운영자의 프로젝트는 null). 여기서 한 번 더 본다.
 */
export function withCodeSpace<T>(projectId: string, ownerId: string | null, opts: { create: boolean; now?: Date; touchOpened?: boolean }, work: (opened: Opened) => T | Promise<T>): Promise<OpenResult<T>> {
  return serialized(projectId, async () => {
    const now = opts.now ?? new Date();
    const project = await getProject(projectId);
    if (!project || (ownerId === null ? !!project.ownerId : project.ownerId !== ownerId)) throw new CodeError("not_found", "프로젝트를 찾을 수 없어요.");
    let meta = project.codeSpace ?? null;
    let space = meta ? await loadSpace(projectId, meta.key) : null;
    let created = false;
    if (!meta || !space) {
      if (!opts.create) throw new CodeError("not_found", NO_SPACE);
      space = emptySpace();
      seedSpace(space, project, now);
      meta = { key: meta?.key ?? newSpaceKey(), createdAt: now.toISOString(), updatedAt: now.toISOString(), files: 0, bytes: 0, basis: designBasis(project, now.toISOString()), pins: [], uses: { pins: [], contract: [] }, firmware: { main: null, version: null } };
      created = true;
    }
    const seqBefore = created ? -1 : space.seq;
    const synced = created ? null : syncDesign(space, meta, project, now);
    if (synced) meta = { ...meta, basis: designBasis(project, now.toISOString()), review: synced };
    // 작업 공간을 만든 뒤에 쓴 명세서도 넣는다
    const spec = created ? null : syncSpec(space, meta, project, now);
    if (spec) meta = { ...meta, specAt: spec.at };
    const metaBefore = JSON.stringify(project.codeSpace ?? null);
    const result = await work({ project, space, meta });
    let saved = project;
    if (space.seq !== seqBefore) await saveSpace(projectId, project.ownerId ?? null, meta.key, space);
    // 파일이 바뀌었거나, 설계가 장치를 따로 적는 모양으로(또는 그 반대로) 바뀌었으면 요약을 다시 만든다
    // 예전 요약에는 프로그램이 하는 일(about)이 없다: 읽을 설명이 있으면 한 번 채운다
    const wasNoAbout = !!meta.firmware.main && meta.firmware.about === undefined && !!firmwareMain(space, meta.units ? scopesOf(project).find((s) => meta!.units?.[s.unit.id]?.main === meta!.firmware.main)?.dir : undefined).about;
    if (space.seq !== seqBefore || isUnitLayout(project) !== !!meta.units || wasNoAbout || Object.values(meta.units ?? {}).some((u) => u.starter === undefined)) {
      meta = metaFor(space, project, meta, now);
      // 설계가 바뀐 뒤에 사람이든 AI든 고친 파일은 '다시 봤다'로 친다
      if (meta.review) {
        const touched = new Set(space.changes.filter((c) => c.by !== "server" && c.at >= meta!.review!.at).map((c) => c.path));
        meta.review = { ...meta.review, files: meta.review.files.map((f) => ({ ...f, touched: f.touched || touched.has(f.path) })) };
      }
    }
    if (opts.touchOpened) meta = { ...meta, openedAt: now.toISOString() };
    if (JSON.stringify(meta) !== metaBefore) saved = (await annotateProject(projectId, (p) => { p.codeSpace = meta!; })) ?? project;
    return { project: saved, space, meta, result, created, synced, specs: spec?.files ?? [] };
  });
}

/** 프로젝트 요약만 고친다(컴파일 결과, 확인 표시 등) */
export function updateCodeMeta(projectId: string, ownerId: string | null, change: (meta: CodeSpaceMeta) => void): Promise<LocalProject | null> {
  return serialized(projectId, () => annotateProject(projectId, (p) => {
    if ((ownerId === null ? !!p.ownerId : p.ownerId !== ownerId) || !p.codeSpace) return;
    change(p.codeSpace);
  }));
}

export const recordCompile = (projectId: string, ownerId: string | null, summary: CompileSummary) => updateCodeMeta(projectId, ownerId, (meta) => {
  meta.lastCompile = summary;
  if (summary.unitId && meta.units) meta.units[summary.unitId] = { ...(meta.units[summary.unitId] ?? { main: null, version: null }), lastCompile: summary };
});

// ─── 프로젝트 요약에 넣는 한 덩어리 (get_project, 화면) ─────────────────

export type CodeBrief = {
  exists: boolean;
  files: number; bytes: number;
  firmware: CodeSpaceMeta["firmware"];
  /** 설계가 바뀌었는데 아직 코드에 반영(확인)되지 않은 부분 */
  designChanged: string[];
  designChangedText: string | null;
  /** 다시 볼 파일 */
  recheck: Array<{ path: string; why: string }>;
  /** 코드의 핀 번호가 회로와 다른 곳 */
  pinProblems: { level: "blocked" | "warning"; items: string[]; fix: string } | null;
  lastCompile: CompileSummary | null;
  /** 지금 도는 컴파일. 돌지 않으면 자리도 없다 */
  compiling?: Pick<CompileRunning, "unitId" | "since" | "seconds" | "by">;
  /**
   * 장치를 따로 적은 설계(보드가 여럿이거나 같은 장치 여러 대)일 때만 채워진다. 장치마다 폴더·보드·컴파일 여부와,
   * 그 장치의 설계 변경·다시 볼 파일·핀 어긋남·마지막 컴파일. 예전(보드 하나) 프로젝트는 빈 배열이다.
   */
  units: CodeUnitBrief[];
  /** 컴파일할 때 장치를 꼭 골라야 하나(장치가 둘 이상) */
  pickUnit: boolean;
  /** 폴더 구조를 한 줄로 (장치를 따로 적은 설계일 때만) */
  layout: string | null;
};

export type CodeUnitBrief = {
  id: string; name: string; board: string; platform: string;
  /** 같은 장치를 몇 대 만드는지. 여러 대여도 코드 폴더는 하나다 */
  count: number; instances: UnitInstance[];
  /** 이 장치의 코드 폴더 (예: units/motor/) */
  dir: string;
  pinsFile: string | null;
  /** 달그락 안에서 컴파일하는 장치인가. 아니면 compileWhy에 이유 */
  compilable: boolean; compileWhy: string | null;
  firmware: CodeSpaceMeta["firmware"];
  designChanged: string[];
  recheck: Array<{ path: string; why: string }>;
  pinProblems: { level: "blocked" | "warning"; items: string[]; fix: string } | null;
  lastCompile: CompileSummary | null;
};

export function codeBrief(project: LocalProject): CodeBrief {
  const meta = project.codeSpace;
  const multi = isUnitLayout(project);
  const scopes = multi ? scopesOf(project) : [];
  const layout = multi ? `장치마다 폴더가 따로 있어요: ${scopes.map((s) => `${s.dir}(${s.unit.name}${s.unit.count > 1 ? ` ${s.unit.count}대, 코드는 한 벌` : ""})`).join(", ")}. 핀 정의와 약속 코드는 그 장치 폴더 안의 것만 써요.` : null;
  const pickUnit = scopes.length > 1;
  const bareUnit = (s: (typeof scopes)[number]): CodeUnitBrief => { const note = compileNote(s); return { id: s.unit.id, name: s.unit.name, board: s.unit.board, platform: s.platform, count: s.unit.count, instances: s.unit.instances, dir: s.dir, pinsFile: s.pinsFile, compilable: note.compilable, compileWhy: note.why, firmware: { main: null, version: null }, designChanged: [], recheck: [], pinProblems: null, lastCompile: null }; };
  const running = compileRunning(project.id), compiling = running ? { compiling: { unitId: running.unitId, since: running.since, seconds: running.seconds, by: running.by } } : {};
  if (!meta) return { ...compiling, exists: false, files: 0, bytes: 0, firmware: { main: null, version: null }, designChanged: [], designChangedText: null, recheck: [], pinProblems: null, lastCompile: null, units: scopes.map(bareUnit), pickUnit, layout };
  // 아직 다시 만들지 않은 변경(열어 보기 전)과, 다시 만들었지만 사람이 확인하지 않은 변경을 함께 본다
  const pending = changedAspects(meta, project);
  const pendingUnits = multi ? changedUnits(meta, project) : [];
  const waiting = (meta.review?.files ?? []).filter((f) => !f.touched);
  const aspects = [...new Set([...pending, ...(waiting.length ? meta.review!.aspects : [])])];
  // 장치를 따로 적은 설계: 바뀐 장치의 폴더에 있는 파일만 다시 보라고 한다
  const inChanged = (aspect: "pins" | "contract") => (path: string) => !multi || pendingUnits.some((u) => u.aspects.includes(aspect) && path.startsWith(u.scope.dir)) || (aspect === "contract" && !scopes.some((s) => path.startsWith(s.dir)));
  const powerMains = multi ? scopes.map((s) => meta.units?.[s.unit.id]?.main).filter((x): x is string => !!x) : meta.firmware.main ? [meta.firmware.main] : [];
  const recheck = [
    ...waiting.map(({ path, why }) => ({ path, why })),
    ...(pending.includes("pins") ? meta.uses.pins.filter(inChanged("pins")).map((path) => ({ path, why: "핀을 쓰는 코드예요. 바뀐 핀에 맞는지 확인해 주세요." })) : []),
    ...(pending.includes("contract") ? meta.uses.contract.filter(inChanged("contract")).map((path) => ({ path, why: "메시지를 보내거나 읽는 코드예요. 바뀐 약속에 맞는지 확인해 주세요." })) : []),
    ...(pending.includes("power") ? powerMains.map((path) => ({ path, why: "전원 조건이 바뀌었어요. 잠자기·측정 주기를 확인해 주세요." })) : [])
  ].filter((item, index, all) => all.findIndex((x) => x.path === item.path) === index);
  const { approved, mismatches } = pinMismatches(meta.pins, project);
  const units = scopes.map((s): CodeUnitBrief => {
    const mine = mismatches.filter((m) => m.unitId === s.unit.id);
    const changed = new Set([...(pendingUnits.find((u) => u.scope.unit.id === s.unit.id)?.aspects ?? []), ...(pending.includes("power") ? ["power" as const] : []), ...waiting.filter((f) => f.unit === s.unit.id && f.aspect).map((f) => f.aspect!)]);
    return {
      ...bareUnit(s),
      firmware: { main: meta.units?.[s.unit.id]?.main ?? null, version: meta.units?.[s.unit.id]?.version ?? null },
      designChanged: [...changed].map(aspectLabel),
      recheck: recheck.filter((r) => r.path.startsWith(s.dir)),
      pinProblems: mine.length ? { level: approved ? "blocked" : "warning", items: mine.map((m) => m.text), fix: PIN_FIX } : null,
      lastCompile: meta.units?.[s.unit.id]?.lastCompile ?? null
    };
  });
  const changedNames = units.filter((u) => u.designChanged.length).map((u) => u.name);
  return {
    ...compiling, exists: true, files: meta.files, bytes: meta.bytes, firmware: meta.firmware,
    designChanged: aspects.map(aspectLabel),
    designChangedText: aspects.length ? `설계가 바뀌었어요(${aspects.map(aspectLabel).join(", ")}${changedNames.length ? ` · 장치: ${changedNames.join(", ")}` : ""}). 이 파일들을 다시 확인하세요: ${recheck.map((r) => r.path).join(", ") || "(코드 화면에서 확인)"}` : null,
    recheck,
    pinProblems: mismatches.length ? { level: approved ? "blocked" : "warning", items: mismatches.map((m) => m.text), fix: PIN_FIX } : null,
    lastCompile: meta.lastCompile ?? null,
    units, pickUnit, layout
  };
}

export { isCodingTurn } from "./is-coding-turn";
