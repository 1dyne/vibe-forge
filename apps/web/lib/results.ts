import { firmwareRows, firmwareSummary, rowNamed } from "./firmware-devices";
import { hasPrinted } from "./filament/filament";
import { printPieces } from "./housing-body";
import { fabricationBlockers } from "./housing-fit";
import { currentMockup } from "./shape/current";
import type { LocalProject } from "./project-types";
import type { WorkbenchItem } from "./workbench";

// 사람이 찾는 결과 넷: 펌웨어, 목업, 작업 화면, 출력 파일. 문서 목록이 서른 개 가까이 되어
// 정작 받아야 할 펌웨어가 어디 있는지 몰랐다. 넷을 맨 앞에 두고 나머지는 '더 보기' 안에 둔다(지우지 않는다).

export type ResultId = "firmware" | "mockup" | "screen" | "print";
export const RESULT_NAME: Record<ResultId, string> = { firmware: "펌웨어", mockup: "목업", screen: "작업 화면", print: "출력 파일" };
export const RESULT_IDS = Object.keys(RESULT_NAME) as ResultId[];
export const RESULT_KEY = "result:";
export type ResultRow = { id: ResultId; name: string; line: string; /** 열어 볼 것이 있는가 */ there: boolean };
/** 'result:firmware' 또는 'result:firmware/포드 1번' */
export const resultOf = (want: string): { id: ResultId; focus: string } | null => { const m = /^result:([a-z]+)(?:\/(.*))?$/.exec(want); return m && (RESULT_IDS as string[]).includes(m[1]) ? { id: m[1] as ResultId, focus: m[2] ?? "" } : null; };

/** 목업으로 열 문서: 정밀 목업이 있으면 그것, 없으면 완성품 모양 */
export const mockupItem = (items: Array<Pick<WorkbenchItem, "id" | "kind">>): string | null => (items.find((i) => i.kind === "mockup") ?? items.find((i) => i.kind === "product") ?? items.find((i) => i.kind === "cad"))?.id ?? null;
/** 넷에 들지 않는 문서. 회로는 납땜하다 자주 보니 맨 앞에 둔다 */
export function otherItems<T extends Pick<WorkbenchItem, "id" | "kind">>(items: T[]): T[] {
  const main = mockupItem(items), rest = items.filter((i) => i.id !== main && i.kind !== "firmware");
  return [...rest.filter((i) => i.kind === "circuit"), ...rest.filter((i) => i.kind !== "circuit")];
}

export function resultRows(project: LocalProject, items: Array<Pick<WorkbenchItem, "id" | "kind">>, making = false): ResultRow[] {
  const none = "아직 없음", rows = firmwareRows(project, making), row = (id: ResultId, line: string, there: boolean): ResultRow => ({ id, name: RESULT_NAME[id], line, there });
  const mock = mockupItem(items), pages = project.codeSpace?.pages, shown = project.concepts?.length ?? 0;
  const pieces = hasPrinted(project) ? printPieces(project).length : 0, held = pieces > 0 && fabricationBlockers(project).length > 0;
  return [
    row("firmware", firmwareSummary(rows), rows.some((r) => r.state !== "none" && r.state !== "making")),
    row("mockup", mock ? (currentMockup(project) ? "정밀" : "완성 모양") : none, !!mock),
    // 예전 요약에는 화면 수가 없다: 열어 봐야 안다
    row("screen", pages ? `화면 ${pages}개` : shown ? `그림 ${shown}장` : pages === undefined && project.codeSpace ? "열어 보기" : none, !!pages || shown > 0 || (pages === undefined && !!project.codeSpace)),
    row("print", pieces ? (held ? `조각 ${pieces}개 · 정하는 중` : `조각 ${pieces}개`) : currentMockup(project) ? "목업에서 받기" : none, pieces > 0 || !!currentMockup(project))
  ];
}

// ── 대장의 말 속의 자리 ─────────────────────────────────────────────────────
const WORDS: Record<string, ResultId> = { 펌웨어: "firmware", "코드 올리기": "firmware", 목업: "mockup", "작업 화면": "screen", "출력 파일": "print" };
const PLACE = /['‘"“「](펌웨어|코드 올리기|목업|작업 화면|출력 파일)(?:\s*[·:]\s*([^'’"”」\n]{1,30}))?['’"”」]/g;
export type PlacePiece = { kind: "text"; text: string } | { kind: "place"; text: string; want: string };
/** 따옴표로 쓴 자리 이름을 누르는 단추로 가른다: '펌웨어', '펌웨어 · 포드 3번', '출력 파일' */
export function splitPlaces(text: string): PlacePiece[] {
  const out: PlacePiece[] = []; let last = 0;
  for (const m of text.matchAll(PLACE)) {
    if (m.index > last) out.push({ kind: "text", text: text.slice(last, m.index) });
    out.push({ kind: "place", text: m[2] ? `${m[1]} · ${m[2].trim()}` : m[1], want: `${RESULT_KEY}${WORDS[m[1]]}${m[2] ? `/${m[2].trim()}` : ""}` });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}
const ASK = "(?:주세요|보세요|돼요|하세요|면 돼)";
const UPLOAD = new RegExp(`(?:펌웨어|코드|보드에)[^.\\n]{0,30}(?:올려|올리|업로드|컴파일|넣어)[^.\\n]{0,12}${ASK}`), PRINT = new RegExp(`(?:STL|3MF|출력물|조각|3D ?프린)[^.\\n]{0,30}(?:뽑|출력|받아|내려받)[^.\\n]{0,12}${ASK}`, "i");
/** 올리거나 뽑으라고 하면서 자리를 말하지 않은 답에 붙일 단추. 예전 답과 다른 AI의 답에도 길이 생긴다 */
export function placesFor(text: string): ResultId[] {
  const named = new Set(splitPlaces(text).flatMap((p) => p.kind === "place" ? [resultOf(p.want)!.id] : []));
  return ([["firmware", UPLOAD], ["print", PRINT]] as const).filter(([id, re]) => re.test(text) && !named.has(id)).map(([id]) => id);
}
export const focusRow = (project: LocalProject, focus: string): string | null => focus ? rowNamed(firmwareRows(project), focus)?.key ?? null : null;
