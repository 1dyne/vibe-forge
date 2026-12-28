import { cleanName } from "./analyze";
import { UploadError, type UploadFinding } from "./types";

// AI가 넘기는 파일(put_project_file)에서 받지 않는 것과, 보관만 하는 파일에 붙이는 말.
// 형식을 고른 목록으로 가두지 않는다: 실행되는 파일만 막고 나머지는 모두 받아 보관한다. 압축은 풀지 않고 목록만 읽는다.

/** 받는 사람의 컴퓨터에서 두 번 눌러 실행되는 파일 */
const RUNS = new Set(["exe", "dll", "msi", "msix", "msp", "com", "scr", "pif", "cpl", "sys", "bat", "cmd", "ps1", "psm1", "vbs", "vbe", "jse", "wsf", "wsh", "hta", "reg", "lnk", "url", "scf", "inf", "app", "dmg", "pkg", "command", "sh", "bash", "zsh", "run", "elf", "so", "dylib", "o", "ko", "deb", "rpm", "appimage", "snap", "flatpak", "apk", "aab", "ipa", "jar", "war", "class", "iso", "img", "vhd", "desktop", "chm", "xll", "xlam", "docm", "xlsm", "pptm"]);
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
export const extOf = (name: string) => (/\.([A-Za-z0-9_-]{1,16})$/.exec(name)?.[1] ?? "").toLowerCase();

/** 경로·제어 문자·글자 방향을 뒤집는 문자를 뺀 이름. 한글 이름은 그대로 둔다. 확장자가 없거나 실행 파일이면 거절한다 */
export function handName(raw: string): string {
  const flat = String(raw ?? "").normalize("NFC").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "").slice(0, 1000);
  // 이름이 길면 확장자를 남기고 앞을 줄인다
  const base = (flat.replace(/\\/g, "/").split("/").pop() ?? "").trim();
  const dot = base.lastIndexOf(".");
  const short = base.length > 110 && dot > 0 ? base.slice(0, 110 - Math.min(20, base.length - dot)) + base.slice(dot) : base;
  let name = cleanName(short).replace(/^[.\s]+/, "").replace(/[.\s]+$/, "");
  const ext = extOf(name);
  if (!name || !ext || name === ext) throw new UploadError("파일 이름은 확장자까지 적어 주세요 (예: body.stl, panel.dxf).");
  if (RUNS.has(ext)) throw new UploadError(`실행되는 파일(.${ext})은 받지 않아요. 기기에서 돌릴 스크립트는 code_write로 코드 작업 공간에 두어 주세요.`, 415);
  if (RESERVED.test(name.slice(0, -ext.length - 1))) name = `_${name}`;
  return name;
}

const starts = (bytes: Uint8Array, ...sig: number[]) => sig.every((b, i) => bytes[i] === b);
/** 이름과 상관없이 속이 실행 파일이면 거절한다 */
export function refuseProgram(bytes: Uint8Array): void {
  const dv = bytes.length >= 64 ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) : null;
  const pe = starts(bytes, 0x4d, 0x5a) && !!dv && (() => { const at = dv.getUint32(60, true); return at + 4 <= bytes.length && dv.getUint32(at, true) === 0x00004550; })();
  const elf = starts(bytes, 0x7f, 0x45, 0x4c, 0x46);
  const macho = [[0xcf, 0xfa, 0xed, 0xfe], [0xce, 0xfa, 0xed, 0xfe], [0xfe, 0xed, 0xfa, 0xcf], [0xfe, 0xed, 0xfa, 0xce], [0xca, 0xfe, 0xba, 0xbe]].some((s) => starts(bytes, ...s));
  if (pe || elf || macho) throw new UploadError("이 파일은 실행 파일이에요. 받지 않아요.", 415);
}

/** 압축(zip) 안의 이름 목록. 풀지 않고 끝의 목록만 읽는다. 읽지 못하면 null */
export function zipNames(bytes: Uint8Array): { names: string[]; total: number; count: number } | null {
  if (!starts(bytes, 0x50, 0x4b)) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) return null;
  const count = dv.getUint16(end + 10, true);
  let at = dv.getUint32(end + 16, true), total = 0;
  const names: string[] = [], text = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || dv.getUint32(at, true) !== 0x02014b50) return null;
    const nameLen = dv.getUint16(at + 28, true);
    total += dv.getUint32(at + 24, true);
    names.push(text.decode(bytes.subarray(at + 46, at + 46 + nameLen)));
    at += 46 + nameLen + dv.getUint16(at + 30, true) + dv.getUint16(at + 32, true);
  }
  return { names, total, count };
}

const SECRET = [/-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/, /\bdgk_[A-Za-z0-9_-]{16,}/, /\b(?:sk|ghp|gho|github_pat|xox[abp])[-_][A-Za-z0-9_-]{20,}/, /\bAKIA[0-9A-Z]{16}\b/];
/** 비밀 열쇠가 든 글은 저장하지 않는다. 비밀 값은 사람이 화면의 칸에 직접 넣는다 */
export function refuseSecret(bytes: Uint8Array): void {
  if (bytes.length > 2_000_000 || bytes.subarray(0, 4096).includes(0)) return;
  const text = new TextDecoder().decode(bytes);
  if (SECRET.some((re) => re.test(text))) throw new UploadError("이 파일에 비밀 열쇠가 들어 있어요. 열쇠를 뺀 뒤 다시 보내 주세요.", 422);
}

const BOARD = /\.(kicad_pcb|kicad_sch|kicad_pro|kicad_prl|kicad_sym|kicad_mod|brd|sch|gbr|gtl|gbl|gts|gbs|gto|gbo|gko|gm1|drl|xln|pcbdoc|schdoc)$/i;
const NOT_CHECKED = "검사하지 않음. 달그락은 이 형식을 읽지 않고, 보관과 내려받기만 해요.";

/** 보관만 하는 파일의 안내와, 이름과 속이 어긋날 때의 주의. 저장은 막지 않는다(압축 안의 실행 파일만 막는다) */
export function plainNotes(name: string, bytes: Uint8Array): { note: string; findings: UploadFinding[] } {
  const ext = extOf(name), findings: UploadFinding[] = [];
  const warn = (ruleId: string, message: string, evidence: string, fix?: string) => findings.push({ ruleId, severity: "warning", message, evidence, ...(fix ? { fix } : {}) });
  const head = new TextDecoder().decode(bytes.subarray(0, 1024)).replace(/^\ufeff/, "").trimStart();
  if (ext === "pdf" && !head.startsWith("%PDF")) warn("file-type", "PDF로 보이지 않아요. 열리지 않을 수 있어요.", "파일이 %PDF로 시작하지 않아요");
  if (ext === "svg" && !/<svg[\s>]/i.test(new TextDecoder().decode(bytes.subarray(0, 8192)))) warn("file-type", "SVG로 보이지 않아요. 열리지 않을 수 있어요.", "앞부분에 <svg>가 없어요");
  if (ext === "dxf" && !/^(0\s*\r?\n\s*SECTION|999|AutoCAD Binary DXF)/i.test(head)) warn("file-type", "DXF로 보이지 않아요. 열리지 않을 수 있어요.", "SECTION으로 시작하지 않아요");
  if (ext === "dxf" && !/\bEOF\s*$/.test(new TextDecoder().decode(bytes.subarray(Math.max(0, bytes.length - 64)))) && !head.startsWith("AutoCAD Binary")) warn("file-cut", "DXF의 끝이 없어요. 파일이 잘렸을 수 있어요.", "EOF 줄이 없어요");
  let board = BOARD.test(name);
  const zip = zipNames(bytes);
  if (zip) {
    const bad = zip.names.find((n) => RUNS.has(extOf(n)));
    if (bad) throw new UploadError(`압축 안에 실행되는 파일(${cleanName(bad)})이 있어요. 빼고 다시 보내 주세요.`, 415);
    board ||= zip.names.some((n) => BOARD.test(n));
  } else if (ext === "zip") warn("file-type", "압축 파일의 목록을 읽지 못했어요. 파일이 잘렸을 수 있어요.", "zip의 끝 표시가 없어요");
  const inside = zip && ext === "zip" ? ` 안에 파일 ${zip.count}개가 있어요. 풀어 보지는 않았어요.` : "";
  return { note: `${board ? "검사하지 않음. 기판 파일은 달그락이 확인하지 않아요. 주문하기 전에 만든 사람이 직접 확인해 주세요." : NOT_CHECKED}${inside}`, findings };
}
