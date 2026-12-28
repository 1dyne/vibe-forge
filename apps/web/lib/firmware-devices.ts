import { signOf } from "./upload-result";
import { boardCatalogId, boardFlashFor, hasSketch, starterCodeOnly, unitCodeReady, type BoardFlash } from "./firmware-shared";
import { firmwareOf, notesOf, type FlashRecord } from "./firmware-notes";
import { deviceCodeMade, spaceHasCode } from "./linux-device";
import type { LocalProject } from "./project-types";
import { placesOf, plainUnit as plain } from "./unit-places";
import { hasUnits, unitsOf } from "./units";

// 펌웨어 자리의 줄: 손에 든 보드 하나에 한 줄. 계산만 한다.
// 사람은 "내 펌웨어가 어디 있는지" 몰랐다. 파일이 아니라 기기로 세운다: 수신기, 포드 1번, 포드 2번 …

export type FirmwareState = "making" | "none" | "ready" | "sent" | "failed";
export type FirmwareRow = {
  key: string; unitId?: string; instance?: string; /** 자리 이름. 없으면 "포드 1번" */ label: string; /** 이름 옆에 작게 두는 번호 */ no?: string; /** 번호로도 찾는다: "포드 1번" */ alias?: string; boardName: string; board: BoardFlash | null;
  /** web 브라우저가 올린다 · file 파일을 받아 옮긴다 · linux 설정으로 넣는다 */ way: "web" | "file" | "linux";
  /** 파이썬 보드: 폴더째 옮긴다 */ python: boolean;
  state: FirmwareState; /** 마지막으로 올린 것 */ last: FlashRecord | null; /** 보드의 답까지 확인됐다 */ seen: boolean;
  /** 올린 뒤에 코드가 새로 나왔다 */ newer: string | null; sign: string | null;
};
export const STATE_TEXT: Record<FirmwareState, string> = { making: "만드는 중", none: "아직 없음", ready: "준비됨", sent: "올림", failed: "안 됨" };

export function firmwareRows(project: LocalProject, making = false): FirmwareRow[] {
  const b = project.build?.blueprint;
  if (!b && !project.codeSpace) return [];
  const row = (label: string, unitId?: string, instance?: string, platform?: string, unitBoard?: string): FirmwareRow => {
    const board = boardFlashFor(boardCatalogId(project, unitId)), linux = platform === "linux";
    const code = linux ? deviceCodeMade(project) : unitId ? unitCodeReady(project, unitId) : (hasSketch(project) && !starterCodeOnly(project)) || spaceHasCode(project);
    const mine = firmwareOf(project).flashes.filter((f) => (!unitId || f.unitId === unitId) && (!instance || f.instance === instance)), latest = mine.at(-1) ?? null, last = [...mine].reverse().find((f) => f.ok) ?? null;
    const version = (unitId ? project.codeSpace?.units?.[unitId]?.version : project.codeSpace?.firmware?.version) ?? null;
    const newer = last?.version && version && version !== last.version ? version : null;
    const bad = !!latest && (!latest.ok || latest.check?.answer === "no" || (latest.check?.answer !== "ok" && ["old", "other", "fault", "download"].includes(latest.check?.state ?? "")));
    const state: FirmwareState = !code ? (last ? "sent" : making ? "making" : "none") : newer ? "ready" : bad ? "failed" : last ? "sent" : "ready";
    return { key: `${unitId ?? ""}#${instance ?? ""}`, unitId, instance, label, boardName: board?.boardName ?? unitBoard ?? b?.board ?? "", board, python: platform === "micropython" || (!unitId && /\.py$/i.test(project.codeSpace?.firmware?.main ?? "")), way: linux ? "linux" : board?.browserFlash && platform !== "micropython" ? "web" : "file", state, last, seen: last?.check?.state === "seen" || last?.check?.answer === "ok", newer, sign: signOf(notesOf(project, unitId)) };
  };
  if (!hasUnits(b)) return [row(plain(b?.title || project.name), undefined, undefined, unitsOf(b)[0]?.platform, unitsOf(b)[0]?.board)];
  const units = new Map(unitsOf(b).map((u) => [u.id, u]));
  return placesOf(project).map((p) => { const u = units.get(p.unitId)!; return { ...row(p.name, u.id, p.instance, u.platform, u.board), ...(p.no ? { no: p.no, alias: `${plain(u.name)} ${p.no}` } : {}) }; });
}
/** 목록에 붙는 한 줄: "올림 2/11" */
export function firmwareSummary(rows: FirmwareRow[]): string {
  if (!rows.length || rows.every((r) => r.state === "none")) return "아직 없음";
  if (rows.every((r) => r.state === "making" || r.state === "none")) return "아직 없음 · 대장이 만드는 중";
  const sent = rows.filter((r) => r.last && !r.newer).length, bad = rows.filter((r) => r.state === "failed").length;
  return rows.length === 1 ? STATE_TEXT[rows[0].state] : `올림 ${sent}/${rows.length}${bad ? ` · 안 됨 ${bad}` : ""}`;
}
/** '펌웨어 · 포드 3번'이 가리키는 줄 */
export const rowNamed = (rows: FirmwareRow[], name: string): FirmwareRow | null => { const flat = (s: string) => s.replace(/\s+/g, "").toLowerCase(), want = flat(name); const full = (r: FirmwareRow) => flat(`${r.label}${r.no ?? ""}`), same = (r: FirmwareRow) => [flat(r.label), full(r), flat(r.alias ?? r.label)].includes(want.replace(/[·()]/g, "")); return want ? rows.find(same) ?? rows.find((r) => flat(r.label).includes(want)) ?? null : null; };
