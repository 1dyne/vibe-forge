import { CODE_LIMITS, type CodeActor, type CodeChange, type CodeFile, type CodeSpace } from "./types";

// 파일 묶음을 고치는 순수 함수들. 저장소도 프로젝트도 모른다(테스트와 화면이 그대로 쓴다).
// 거절은 CodeError로 던진다. 글은 그대로 사람과 AI에게 보인다.

export class CodeError extends Error {
  constructor(public code: "path" | "not_found" | "exists" | "limit" | "binary" | "no_match" | "many_matches" | "rewrite" | "same" | "history", message: string) { super(message); }
}

export const emptySpace = (): CodeSpace => ({ version: 1, files: [], changes: [], seq: 0, batch: 0 });

const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$|^\.[A-Za-z0-9_][A-Za-z0-9._-]{0,62}$/;
// 한글 이름은 달그락이 설계에서 만드는 안내 파일(리눅스 설정 묶음의 01-OS-준비.md 등)에만 쓰인다.
// 서버가 만들 때와, 이미 있는 파일을 읽고 고칠 때만 받아 준다. 사람과 AI가 새로 만드는 파일 이름에는 쓸 수 없다.
const SEGMENT_HANGUL = /^[A-Za-z0-9_가-힣][A-Za-z0-9가-힣._-]{0,63}$/;
// 글 파일만 둔다. 실행 파일·압축 파일 같은 것은 이름에서 막는다.
const BLOCKED_EXT = /\.(exe|dll|so|dylib|bin|elf|hex|uf2|zip|tar|gz|7z|rar|png|jpe?g|gif|webp|pdf|mp[34]|wav|woff2?|ttf)$/i;

/** 경로를 정리하고 검사한다. 폴더는 /로 나눈다 */
export function cleanPath(raw: string, opts: { hangul?: boolean } = {}): string {
  const path = String(raw ?? "").trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+/g, "/");
  if (!path || path.length > 160) throw new CodeError("path", "파일 경로는 1~160자로 적어 주세요.");
  if (path.startsWith("/") || path.endsWith("/")) throw new CodeError("path", "경로는 폴더/파일이름 모양으로 적어 주세요(맨 앞과 끝에 /를 두지 않아요).");
  const parts = path.split("/");
  if (parts.length > 6) throw new CodeError("path", "폴더는 다섯 단계까지만 만들 수 있어요.");
  for (const part of parts) {
    if (part === "." || part === ".." || !(SEGMENT.test(part) || (opts.hangul && SEGMENT_HANGUL.test(part)))) throw new CodeError("path", `경로의 ‘${part.slice(0, 40)}’는 쓸 수 없어요. 영문·숫자·밑줄·점·빼기표만 쓰고, ..은 쓸 수 없어요.`);
  }
  if (parts[0] === ".git") throw new CodeError("path", ".git 폴더는 둘 수 없어요.");
  if (BLOCKED_EXT.test(path)) throw new CodeError("binary", "코드 작업 공간에는 글 파일만 둘 수 있어요(그림·압축·실행 파일은 안 돼요).");
  return path;
}

export const bytesOf = (text: string) => new TextEncoder().encode(text).length;
export const totalBytes = (space: CodeSpace) => space.files.reduce((n, f) => n + bytesOf(f.content), 0);
export const lineCount = (text: string) => (text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0));
const find = (space: CodeSpace, path: string) => space.files.find((f) => f.path === path);

function checkContent(space: CodeSpace, path: string, content: string) {
  if (typeof content !== "string") throw new CodeError("binary", "파일 내용은 글이어야 해요.");
  if (content.includes("\u0000")) throw new CodeError("binary", "글 파일만 둘 수 있어요(이 내용에는 글이 아닌 바이트가 있어요).");
  const size = bytesOf(content);
  if (size > CODE_LIMITS.maxFileBytes()) throw new CodeError("limit", `파일 하나는 ${Math.round(CODE_LIMITS.maxFileBytes() / 1000)}KB까지 둘 수 있어요(지금 ${Math.round(size / 1000)}KB). 파일을 나눠 주세요.`);
  const others = space.files.filter((f) => f.path !== path);
  if (!find(space, path) && others.length >= CODE_LIMITS.maxFiles()) throw new CodeError("limit", `파일은 ${CODE_LIMITS.maxFiles()}개까지 둘 수 있어요. 안 쓰는 파일을 지워 주세요.`);
  const total = others.reduce((n, f) => n + bytesOf(f.content), 0) + size;
  if (total > CODE_LIMITS.maxTotalBytes()) throw new CodeError("limit", `코드 작업 공간은 모두 합쳐 ${Math.round(CODE_LIMITS.maxTotalBytes() / 1000)}KB까지예요(이 파일을 넣으면 ${Math.round(total / 1000)}KB). 안 쓰는 파일을 지워 주세요.`);
}

/** 이어서 바꾼 것을 한 묶음으로 본다: 같은 사람(또는 AI)이 5분 안에 이어서 바꾼 것 */
const BATCH_GAP_MS = 5 * 60_000;
function record(space: CodeSpace, by: CodeActor, path: string, op: CodeChange["op"], before: string | null, now: Date, note?: string): CodeChange {
  const last = space.changes[space.changes.length - 1];
  const sameBatch = last && last.by === by && now.getTime() - new Date(last.at).getTime() < BATCH_GAP_MS;
  if (!sameBatch) space.batch += 1;
  const change: CodeChange = { id: `c${space.seq + 1}`, seq: ++space.seq, at: now.toISOString(), by, batch: space.batch, path, op, before, ...(note ? { note: note.slice(0, 200) } : {}) };
  space.changes.push(change);
  trimHistory(space);
  return change;
}

/** 오래된 기록부터 버린다. 버려진 기록은 되돌릴 수 없다 */
function trimHistory(space: CodeSpace) {
  let bytes = space.changes.reduce((n, c) => n + (c.before ? bytesOf(c.before) : 0), 0);
  while (space.changes.length > 1 && (space.changes.length > CODE_LIMITS.maxChanges || bytes > CODE_LIMITS.maxHistoryBytes())) {
    const gone = space.changes.shift()!;
    bytes -= gone.before ? bytesOf(gone.before) : 0;
  }
}

export type FileInfo = { path: string; bytes: number; lines: number; updatedAt: string; by: CodeActor };
export function listFiles(space: CodeSpace, under?: string): FileInfo[] {
  const prefix = under ? `${cleanPath(under, { hangul: true })}/` : "";
  return space.files.filter((f) => !prefix || f.path.startsWith(prefix)).map((f) => ({ path: f.path, bytes: bytesOf(f.content), lines: lineCount(f.content), updatedAt: f.updatedAt, by: f.by })).sort((a, b) => a.path.localeCompare(b.path));
}

export function getFile(space: CodeSpace, rawPath: string): CodeFile {
  const path = cleanPath(rawPath, { hangul: true });
  const file = find(space, path);
  if (!file) {
    const base = path.split("/").pop()!.toLowerCase();
    const near = space.files.filter((f) => f.path.toLowerCase().endsWith(base)).map((f) => f.path).slice(0, 3);
    throw new CodeError("not_found", `‘${path}’ 파일이 없어요.${near.length ? ` 혹시 ${near.join(", ")}인가요?` : " code_list로 파일 목록을 확인해 주세요."}`);
  }
  return file;
}

export const READ_MAX_LINES = 400;
export const READ_MAX_CHARS = 24_000;
/** 줄 번호를 붙여 읽는다. from·to는 1부터, to 포함 */
export function readFile(space: CodeSpace, rawPath: string, from?: number, to?: number): { path: string; totalLines: number; from: number; to: number; text: string; truncated: boolean } {
  const file = getFile(space, rawPath);
  const lines = file.content.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  const total = lines.length;
  const start = Math.max(1, Math.floor(from ?? 1));
  let end = Math.min(total, Math.floor(to ?? total), start + READ_MAX_LINES - 1);
  if (start > total && total > 0) throw new CodeError("not_found", `이 파일은 ${total}줄까지 있어요.`);
  const width = String(end).length;
  const out: string[] = [];
  let chars = 0;
  let last = start - 1;
  for (let n = start; n <= end; n++) {
    const row = `${String(n).padStart(width)}| ${lines[n - 1]}`;
    if (chars + row.length > READ_MAX_CHARS && out.length) break;
    out.push(row); chars += row.length + 1; last = n;
  }
  end = last;
  return { path: file.path, totalLines: total, from: start, to: end, text: out.join("\n"), truncated: end < Math.min(total, Math.floor(to ?? total)) };
}

/** 새로 쓰거나 통째로 바꾼다. 긴 파일을 통째로 바꾸려면 overwrite가 있어야 한다 */
export function writeFile(space: CodeSpace, rawPath: string, content: string, by: CodeActor, opts: { overwrite?: boolean; now?: Date; note?: string; op?: CodeChange["op"] } = {}): CodeChange {
  const lenient = cleanPath(rawPath, { hangul: true });
  const path = by === "server" || find(space, lenient) ? lenient : cleanPath(rawPath);
  const now = opts.now ?? new Date();
  const existing = find(space, path);
  checkContent(space, path, content);
  if (existing) {
    if (existing.content === content) throw new CodeError("same", `‘${path}’는 이미 같은 내용이에요. 바뀐 것이 없어요.`);
    if (by === "ai" && !opts.overwrite && lineCount(existing.content) > CODE_LIMITS.rewriteLines()) {
      throw new CodeError("rewrite", `‘${path}’는 ${lineCount(existing.content)}줄짜리 파일이에요. 통째로 다시 쓰지 말고 code_edit로 바꿀 부분만 고쳐 주세요(code_read로 그 줄을 먼저 읽어요). 정말 전부 바꿔야 하면 overwrite: true와 이유(note)를 함께 보내 주세요.`);
    }
    const change = record(space, by, path, opts.op ?? "write", existing.content, now, opts.note);
    existing.content = content; existing.updatedAt = now.toISOString(); existing.by = by;
    return change;
  }
  const change = record(space, by, path, opts.op ?? "create", null, now, opts.note);
  space.files.push({ path, content, updatedAt: now.toISOString(), by });
  return change;
}

export type Edit = { old: string; new: string; all?: boolean };
const linesOf = (text: string, index: number) => text.slice(0, index).split("\n").length;
function occurrences(text: string, needle: string): number[] {
  const at: number[] = [];
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + Math.max(1, needle.length))) at.push(i);
  return at;
}

/** 정확한 문자열 치환. old는 파일에 꼭 한 번 나와야 한다(all이면 전부). 하나라도 안 맞으면 아무것도 바꾸지 않는다 */
export function editFile(space: CodeSpace, rawPath: string, edits: Edit[], by: CodeActor, opts: { now?: Date; note?: string } = {}): { change: CodeChange; replaced: number; firstLine: number } {
  const file = getFile(space, rawPath);
  if (!edits.length) throw new CodeError("no_match", "바꿀 곳(edits)을 하나 이상 보내 주세요.");
  let text = file.content;
  let replaced = 0;
  let firstLine = Infinity;
  edits.forEach((edit, index) => {
    const label = edits.length > 1 ? `${index + 1}번째 ` : "";
    if (!edit.old) throw new CodeError("no_match", `${label}old가 비어 있어요. 바꿀 원래 글을 그대로 넣어 주세요.`);
    if (edit.old === edit.new) throw new CodeError("same", `${label}old와 new가 같아요.`);
    const hits = occurrences(text, edit.old);
    if (!hits.length) {
      // 공백·줄 끝만 다른 경우가 가장 흔하다. 어디가 비슷한지 알려 준다.
      const squash = (s: string) => s.replace(/\s+/g, " ").trim();
      const first = squash(edit.old.split("\n").find((l) => l.trim()) ?? "");
      const near = first ? text.split("\n").map((l, i) => ({ n: i + 1, l })).filter((x) => squash(x.l) === first || (first.length > 12 && squash(x.l).includes(first))).slice(0, 3).map((x) => x.n) : [];
      throw new CodeError("no_match", `${label}old가 ‘${file.path}’에 그대로는 없어요.${near.length ? ` ${near.join(", ")}번째 줄이 비슷해요. 띄어쓰기·들여쓰기·줄 끝이 다른지 code_read로 그 줄을 다시 읽고 글자 그대로 넣어 주세요.` : " code_read로 지금 내용을 다시 읽고 글자 그대로 넣어 주세요."}`);
    }
    if (hits.length > 1 && !edit.all) throw new CodeError("many_matches", `${label}old가 ‘${file.path}’에 ${hits.length}번 나와요(${hits.slice(0, 5).map((i) => linesOf(text, i)).join(", ")}번째 줄). 앞뒤 줄을 더 넣어 한 곳만 가리키게 하거나, 전부 바꾸려면 all: true를 넣어 주세요.`);
    firstLine = Math.min(firstLine, linesOf(text, hits[0]));
    replaced += edit.all ? hits.length : 1;
    text = edit.all ? text.split(edit.old).join(edit.new) : text.slice(0, hits[0]) + edit.new + text.slice(hits[0] + edit.old.length);
  });
  checkContent(space, file.path, text);
  const now = opts.now ?? new Date();
  const change = record(space, by, file.path, "edit", file.content, now, opts.note);
  file.content = text; file.updatedAt = now.toISOString(); file.by = by;
  return { change, replaced, firstLine: Number.isFinite(firstLine) ? firstLine : 1 };
}

export function deleteFile(space: CodeSpace, rawPath: string, by: CodeActor, opts: { now?: Date; note?: string } = {}): CodeChange {
  const file = getFile(space, rawPath);
  const change = record(space, by, file.path, "delete", file.content, opts.now ?? new Date(), opts.note);
  space.files = space.files.filter((f) => f !== file);
  return change;
}

export type SearchHit = { path: string; line: number; text: string };
/** 글자 그대로 찾는다(regex면 정규식). 대소문자는 기본으로 가리지 않는다 */
export function searchFiles(space: CodeSpace, query: string, opts: { regex?: boolean; caseSensitive?: boolean; under?: string; max?: number } = {}): { hits: SearchHit[]; more: boolean; files: number } {
  if (!query || query.length > 200) throw new CodeError("no_match", "찾을 말은 1~200자로 적어 주세요.");
  let re: RegExp;
  try { re = new RegExp(opts.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), opts.caseSensitive ? "" : "i"); }
  catch { throw new CodeError("no_match", "정규식을 읽지 못했어요. regex를 빼고 글자 그대로 찾아 보세요."); }
  const max = Math.min(opts.max ?? 60, 200);
  const prefix = opts.under ? `${cleanPath(opts.under)}/` : "";
  const hits: SearchHit[] = [];
  const files = new Set<string>();
  let more = false;
  for (const file of [...space.files].sort((a, b) => a.path.localeCompare(b.path))) {
    if (prefix && !file.path.startsWith(prefix)) continue;
    const lines = file.content.split("\n");
    for (let i = 0; i < lines.length; i++) {
      // 한 줄이 아주 긴 파일(묶은 코드)에서 정규식이 오래 돌지 않게 줄을 자른다
      if (!re.test(lines[i].slice(0, 2000))) continue;
      if (hits.length >= max) { more = true; break; }
      hits.push({ path: file.path, line: i + 1, text: lines[i].trim().slice(0, 200) });
      files.add(file.path);
    }
    if (more) break;
  }
  return { hits, more, files: files.size };
}

/** 그 기록 바로 뒤의 내용(다음 기록의 before, 없으면 지금 파일. 지워졌으면 null) */
export function afterOf(space: CodeSpace, change: CodeChange): string | null {
  const next = space.changes.find((c) => c.path === change.path && c.seq > change.seq);
  if (next) return next.before;
  return find(space, change.path)?.content ?? null;
}

function restore(space: CodeSpace, path: string, content: string | null, by: CodeActor, now: Date, note: string): CodeChange | null {
  const file = find(space, path);
  if ((file?.content ?? null) === content) return null;
  if (content !== null) checkContent(space, path, content);
  const change = record(space, by, path, "revert", file?.content ?? null, now, note);
  if (content === null) space.files = space.files.filter((f) => f.path !== path);
  else if (file) { file.content = content; file.updatedAt = now.toISOString(); file.by = by; }
  else space.files.push({ path, content, updatedAt: now.toISOString(), by });
  return change;
}

/**
 * 되돌리기. 그 기록이 바꾸기 전의 내용으로 파일을 돌린다(그 뒤에 그 파일에 한 변경도 함께 사라진다).
 * 되돌린 것도 기록으로 남으므로, 되돌리기를 다시 되돌릴 수 있다.
 */
export function revertChange(space: CodeSpace, changeId: string, by: CodeActor, now = new Date()): { path: string; undone: number; change: CodeChange | null } {
  const target = space.changes.find((c) => c.id === changeId);
  if (!target) throw new CodeError("history", "그 변경 기록을 찾지 못했어요. 오래된 기록은 지워져요(code_history로 남은 기록을 확인해 주세요).");
  const undone = space.changes.filter((c) => c.path === target.path && c.seq >= target.seq).length;
  const change = restore(space, target.path, target.before, by, now, `${target.id} 전으로 되돌렸어요`);
  return { path: target.path, undone, change };
}

/** 한 묶음(예: AI가 한 턴에 바꾼 것)을 통째로 되돌린다 */
export function revertBatch(space: CodeSpace, batch: number, by: CodeActor, now = new Date()): Array<{ path: string; change: CodeChange | null }> {
  const inBatch = space.changes.filter((c) => c.batch === batch);
  if (!inBatch.length) throw new CodeError("history", "그 묶음의 변경 기록을 찾지 못했어요.");
  const firstByPath = new Map<string, CodeChange>();
  for (const change of inBatch) if (!firstByPath.has(change.path)) firstByPath.set(change.path, change);
  return [...firstByPath.values()].map((first) => ({ path: first.path, change: restore(space, first.path, first.before, by, now, `묶음 ${batch} 전으로 되돌렸어요`) }));
}

/** 가장 최근에 AI가 바꾼 묶음 번호 */
export function lastAiBatch(space: CodeSpace): number | null {
  for (let i = space.changes.length - 1; i >= 0; i--) if (space.changes[i].by === "ai") return space.changes[i].batch;
  return null;
}

export type BatchFile = { path: string; before: string | null; after: string | null; changes: number; firstChangeId: string };
/** 묶음 하나가 파일마다 무엇을 바꿨는지(묶음 전 → 묶음 뒤) */
export function batchFiles(space: CodeSpace, batch: number): BatchFile[] {
  const out = new Map<string, BatchFile>();
  for (const change of space.changes.filter((c) => c.batch === batch)) {
    const entry = out.get(change.path);
    if (entry) { entry.changes += 1; entry.after = afterOf(space, change); }
    else out.set(change.path, { path: change.path, before: change.before, after: afterOf(space, change), changes: 1, firstChangeId: change.id });
  }
  return [...out.values()].filter((f) => f.before !== f.after);
}

// ─── 줄 단위 차이 ──────────────────────────────────────────────────

export type DiffLine = { kind: "same" | "add" | "del"; text: string; oldNo: number | null; newNo: number | null };

/** 두 글의 줄 단위 차이. 아주 긴 파일은 앞뒤 같은 부분을 떼고 가운데만 비교한다 */
export function diffLines(before: string | null, after: string | null): DiffLine[] {
  // 끝의 줄바꿈은 줄로 세지 않는다("a\n"은 한 줄)
  const rows = (text: string | null) => { if (text === null || text === "") return []; const lines = text.split("\n"); if (lines[lines.length - 1] === "") lines.pop(); return lines; };
  const a = rows(before);
  const b = rows(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const midA = a.slice(head, a.length - tail);
  const midB = b.slice(head, b.length - tail);
  const out: DiffLine[] = [];
  for (let i = 0; i < head; i++) out.push({ kind: "same", text: a[i], oldNo: i + 1, newNo: i + 1 });
  let oldNo = head + 1;
  let newNo = head + 1;
  const push = (kind: DiffLine["kind"], text: string) => out.push({ kind, text, oldNo: kind === "add" ? null : oldNo++, newNo: kind === "del" ? null : newNo++ });
  if (midA.length * midB.length > 4_000_000) {
    // 너무 크면 가운데를 통째로 지움·더함으로 본다
    for (const line of midA) push("del", line);
    for (const line of midB) push("add", line);
  } else {
    const n = midA.length, m = midB.length;
    const table: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) table[i][j] = midA[i] === midB[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) { push("same", midA[i]); i++; j++; }
      else if (table[i + 1][j] >= table[i][j + 1]) push("del", midA[i++]);
      else push("add", midB[j++]);
    }
    while (i < n) push("del", midA[i++]);
    while (j < m) push("add", midB[j++]);
  }
  for (let k = 0; k < tail; k++) push("same", a[a.length - tail + k]);
  return out;
}

/** 바뀐 줄과 그 앞뒤 몇 줄만 남긴 글(AI와 화면에 보여 줄 짧은 차이) */
export function diffText(before: string | null, after: string | null, context = 2, maxLines = 80): string {
  const lines = diffLines(before, after);
  const keep = new Set<number>();
  lines.forEach((line, index) => { if (line.kind !== "same") for (let k = index - context; k <= index + context; k++) if (k >= 0 && k < lines.length) keep.add(k); });
  const out: string[] = [];
  let previous = -2;
  for (const index of [...keep].sort((x, y) => x - y)) {
    if (index !== previous + 1 && out.length) out.push("…");
    const line = lines[index];
    out.push(`${line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}${String(line.newNo ?? line.oldNo ?? "").padStart(4)}| ${line.text}`);
    previous = index;
    if (out.length >= maxLines) { out.push(`…(차이가 길어 ${maxLines}줄까지만 보여요)`); break; }
  }
  return out.join("\n");
}

export const diffStat = (before: string | null, after: string | null) => diffLines(before, after).reduce((s, l) => ({ added: s.added + (l.kind === "add" ? 1 : 0), removed: s.removed + (l.kind === "del" ? 1 : 0) }), { added: 0, removed: 0 });
