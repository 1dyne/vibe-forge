import type { ColorGroup, ColorPiece } from "./report";

// 색별 파일의 이름. 한글은 그대로 두고, 어느 컴퓨터에서도 저장되지 않는 글자만 바꾼다. macOS가 풀어 쓴 한글(NFD)은 합친다.
const safe = (t: string, max: number) => t.normalize("NFC").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/\s+/g, " ").trim().replace(/^\.+|\.+$/g, "").slice(0, max).trim();
export const fileStem = (projectName: string): string => safe(projectName, 40) || "dalgeurak";
export const plateName = (stem: string, g: Pick<ColorGroup, "title" | "plan">, plate: number): string => `${stem}-${safe(g.title, 40)}-판${g.plan.plates.length > 1 ? plate : ""}.3mf`;
export const stlName = (stem: string, g: Pick<ColorGroup, "title">, p: Pick<ColorPiece, "name" | "count">): string => `${stem}-${safe(g.title, 40)}-${safe(p.name, 40)}${p.count > 1 ? ` ${p.count}개` : ""}.stl`;
const base = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/filament/file`;
export const plateUrl = (projectId: string, color: string, plate: number) => `${base(projectId)}?color=${encodeURIComponent(color)}&plate=${plate}`;
export const pieceUrl = (projectId: string, piece: string) => `${base(projectId)}?piece=${encodeURIComponent(piece)}`;
