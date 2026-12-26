import type { LocalProject } from "../project-types";
import { compileRemaining } from "./compile";
import { compileLimits, probeCompiler } from "./compiler";
import { afterOf, batchFiles, bytesOf, diffStat, lastAiBatch, lineCount } from "./ops";
import { DEVICE_SCRIPT, DEVICE_SCRIPT_SOURCE, previewEntries } from "./preview";
import { runUnits } from "./design-link";
import { runGuide, runGuideText, type RunUnit } from "./run-guide";
import { codeBrief, type CodeBrief, type Opened } from "./service";
import { CODE_LIMITS, type CodeActor, type CodeSpace } from "./types";
import { SECRETS_HEADER, secretsHeader } from "../device/secret-slots";
import { makeZip, type ZipEntry } from "./zip";

// 코드 화면(app/code-view.tsx)에 보내는 한 덩어리와 내려받기 묶음. 화면 API(app/api/code)가 쓴다.

export type ScreenFile = { path: string; content: string; bytes: number; lines: number; by: CodeActor; updatedAt: string };
export type ScreenChange = { id: string; batch: number; at: string; by: CodeActor; path: string; op: string; note: string; added: number; removed: number };
export type CodeScreen = {
  exists: true;
  files: ScreenFile[];
  changes: ScreenChange[];
  /** 달그락(AI)이 마지막으로 이어서 바꾼 묶음: 파일마다 바꾸기 전과 후 */
  aiBatch: { batch: number; at: string; files: Array<{ path: string; before: string | null; after: string | null; changes: number; firstChangeId: string }> } | null;
  brief: CodeBrief;
  previewPages: string[];
  runGuide: ReturnType<typeof runGuide>;
  compiler: { available: boolean; reason: string | null; cores: string[]; libraries: string[]; isolation: string | null; remaining: { hour: number; day: number } | null; perHour: number; perDay: number; detail?: string[] };
  limits: { maxFiles: number; maxFileBytes: number; maxTotalBytes: number };
};

export async function codeScreen(opened: Opened, project: LocalProject, userId: string | null, operator: boolean): Promise<CodeScreen> {
  const { space } = opened;
  const batch = lastAiBatch(space);
  const status = await probeCompiler();
  const limits = compileLimits();
  const paths = space.files.map((f) => f.path);
  return {
    exists: true,
    files: [...space.files].sort((a, b) => a.path.localeCompare(b.path)).map((f) => ({ path: f.path, content: f.content, bytes: bytesOf(f.content), lines: lineCount(f.content), by: f.by, updatedAt: f.updatedAt })),
    changes: space.changes.slice(-40).reverse().map((c) => { const s = diffStat(c.before, afterOf(space, c)); return { id: c.id, batch: c.batch, at: c.at, by: c.by, path: c.path, op: c.op, note: c.note ?? "", added: s.added, removed: s.removed }; }),
    aiBatch: batch === null ? null : { batch, at: space.changes.filter((c) => c.batch === batch).at(-1)?.at ?? "", files: batchFiles(space, batch).map(({ path, before, after, changes, firstChangeId }) => ({ path, before, after, changes, firstChangeId })) },
    brief: codeBrief(project),
    previewPages: previewEntries(space.files),
    runGuide: runGuide(paths, project.name, runUnits(project)),
    compiler: { available: status.available, reason: status.reason, cores: status.cores, libraries: status.libraries, isolation: status.isolation, remaining: userId ? compileRemaining(userId) : null, perHour: limits.perHour, perDay: limits.perDay, ...(operator ? { detail: status.detail } : {}) },
    limits: { maxFiles: CODE_LIMITS.maxFiles(), maxFileBytes: CODE_LIMITS.maxFileBytes(), maxTotalBytes: CODE_LIMITS.maxTotalBytes() }
  };
}

/** 내려받기 묶음: 작업 공간의 파일 그대로 + 실행 안내 + (웹 화면이 있으면) 기기 연결 스크립트 */
export function codeZip(space: Pick<CodeSpace, "files">, projectName: string, units: RunUnit[] = []): Buffer {
  const entries: ZipEntry[] = space.files.filter((f) => !!f.content.trim() || /__init__\.py$/.test(f.path)).map((f) => ({ path: f.path, content: f.content, at: new Date(f.updatedAt) }));
  const has = (path: string) => entries.some((e) => e.path === path);
  const dirs = new Set(previewEntries(space.files).map((p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/") + 1) : "")));
  for (const dir of dirs) if (!has(`${dir}${DEVICE_SCRIPT}`)) entries.push({ path: `${dir}${DEVICE_SCRIPT}`, content: DEVICE_SCRIPT_SOURCE });
  // 올릴 때만 채우는 비밀 값의 헤더: 포함하는 코드가 있으면 그 폴더에 넣어 Arduino IDE에서도 컴파일되게 한다
  for (const f of space.files) if (/#\s*include\s*[<"]dalgrak_secrets\.h[>"]/.test(f.content)) { const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/") + 1) : ""; if (!has(`${dir}${SECRETS_HEADER}`)) entries.push({ path: `${dir}${SECRETS_HEADER}`, content: secretsHeader() }); }
  if (!has("실행-안내.txt")) entries.push({ path: "실행-안내.txt", content: runGuideText(space.files.map((f) => f.path), projectName, units) });
  return makeZip(entries);
}
