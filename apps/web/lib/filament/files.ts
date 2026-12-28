import { makeZip } from "../code-space/zip";
import type { LocalProject } from "../project-types";
import { readBinaryStl, type PieceFiles } from "../shape/print-estimate";
import { projectShape } from "../shape/print-service";
import { parseStl } from "@dalgeurak/print-check";
import type { PlateItem } from "./plate";
import { filamentReport, type ColorGroup, type FilamentReport } from "./report";
import { fileStem, plateName, stlName } from "./names";

// 색별 제작 파일(서버 전용): 한 색의 조각을 판에 늘어놓은 3MF와, 조각마다의 STL. 저장하지 않고 받을 때 만든다.

const xml = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const num = (n: number) => String(Math.round(n * 1e4) / 1e4 || 0);

/** STL을 왼쪽 앞 바닥이 0이 되게 옮기고(필요하면 90도 돌리고) 꼭짓점을 합친다 */
function meshXml(stl: Uint8Array, turned: boolean): string {
  const text = readBinaryStl(stl) ? null : parseStl(stl), mesh = readBinaryStl(stl) ?? (text?.ok ? text.mesh : null); if (!mesh) throw new Error("STL을 읽지 못했어요.");
  // 꼭짓점을 이미 나눠 쓰는 파일도 삼각형 차례대로 편다
  const n = mesh.indices.length, pt = (i: number): [number, number, number] => { const v = mesh.indices[i] * 3, x = mesh.positions[v], y = mesh.positions[v + 1], z = mesh.positions[v + 2]; return turned ? [-y, x, z] : [x, y, z]; };
  const min = [Infinity, Infinity, Infinity]; for (let i = 0; i < n; i++) pt(i).forEach((v, k) => { if (v < min[k]) min[k] = v; });
  const seen = new Map<string, number>(), vs: string[] = [], idx: number[] = [];
  for (let i = 0; i < n; i++) { const [x, y, z] = pt(i).map((v, k) => num(v - min[k])), key = `${x},${y},${z}`; let at = seen.get(key); if (at === undefined) { at = vs.length; seen.set(key, at); vs.push(`<vertex x="${x}" y="${y}" z="${z}"/>`); } idx.push(at); }
  const ts: string[] = []; for (let t = 0; t < idx.length; t += 3) if (idx[t] !== idx[t + 1] && idx[t + 1] !== idx[t + 2] && idx[t] !== idx[t + 2]) ts.push(`<triangle v1="${idx[t]}" v2="${idx[t + 1]}" v3="${idx[t + 2]}"/>`);
  return `<mesh><vertices>${vs.join("")}</vertices><triangles>${ts.join("")}</triangles></mesh>`;
}

/** 판 하나를 3MF로. 색은 재료 이름과 함께 적어 둔다 */
export function plate3mf(items: PlateItem[], files: PieceFiles, group: Pick<ColorGroup, "title" | "hex">): Buffer {
  const objects = items.map((it, i) => `<object id="${i + 2}" type="model" name="${xml(it.copy > 1 ? `${it.name} ${it.copy}` : it.name)}" pid="1" pindex="0">${meshXml(files.get(it.id)!, it.turned)}</object>`);
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="ko-KR" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${xml(group.title)}</metadata><resources><basematerials id="1"><base name="${xml(group.title)}" displaycolor="${group.hex.toUpperCase()}FF"/></basematerials>${objects.join("")}</resources><build>${items.map((it, i) => `<item objectid="${i + 2}" transform="1 0 0 0 1 0 0 0 1 ${num(it.x)} ${num(it.y)} 0"/>`).join("")}</build></model>`;
  return makeZip([
    { path: "[Content_Types].xml", content: `<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>` },
    { path: "_rels/.rels", content: `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>` },
    { path: "3D/3dmodel.model", content: model }
  ]);
}

export async function filamentFiles(project: LocalProject): Promise<{ report: FilamentReport; files: PieceFiles }> {
  const files: PieceFiles = new Map(), shape = await projectShape(project, files);
  return { report: filamentReport(project, shape.facts, shape.ownBed?.size ?? null), files };
}
export type MadeFile = { filename: string; mimeType: string; body: Uint8Array };
/** 판 하나(색 + 번호) 또는 조각 하나 */
export async function colorFile(project: LocalProject, want: { color: string; plate: number } | { piece: string }): Promise<MadeFile | null> {
  const { report, files } = await filamentFiles(project), stem = fileStem(project.name);
  if ("piece" in want) {
    const g = report.groups.find((x) => x.pieces.some((p) => p.id === want.piece)), p = g?.pieces.find((x) => x.id === want.piece), stl = files.get(want.piece);
    return g && p && stl ? { filename: stlName(stem, g, p), mimeType: "model/stl", body: stl } : null;
  }
  const g = report.groups.find((x) => x.key === want.color), items = g?.plan.plates[want.plate - 1];
  if (!g || !items || items.some((i) => !files.has(i.id))) return null;
  return { filename: plateName(stem, g, want.plate), mimeType: "model/3mf", body: plate3mf(items, files, g) };
}
