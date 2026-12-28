import { createHash, randomUUID } from "node:crypto";
import { mutateProject } from "../local-project-store";
import { uploadFit } from "./fit";
export { uploadFit, type UploadFit } from "./fit";
import { regionOutputs } from "../housing";
import { uploadDownloadUrl } from "./link";
import { printerFacts } from "../checkers/print";
import type { LocalProject, ProductForm } from "../project-types";
import { analyzeUpload, cleanName, formatOf, meshToBinaryStl, UPLOAD_LIMITS } from "./analyze";
import { convertFormatOf, convertToStl, type ConvertFrom } from "./convert";
import { getUpload, newKey, putUpload, removeUpload } from "./store";
import { analyzeHollow, hollowGuide } from "./hollow";
import { FORMAT_LABEL, hollowedBytes, hollowedIds, hollowedView, mm, needsScale, REFUSED_FORMATS, SCALE_RANGE, sizeText, UploadError, type ShapeUpload, type ShapeUploadView } from "./types";
import type { GeneratedOrigin } from "../shape3d";

// 외형 파일 올리기·지우기·부위 연결. 라우트(사람)와 도구(AI)가 같은 함수를 쓴다.
// 사람이 올리는 길은 addUpload, AI가 만든 파일을 넘기는 길은 hand.ts(put_project_file)다. AI는 요약(uploadView)만 읽는다.

export const downloadUrl = uploadDownloadUrl;

export const uploadView = (projectId: string, u: ShapeUpload): ShapeUploadView => {
  const { key: _key, hollowed, ...rest } = u;
  // 서버가 만든 속 빈 파일의 열쇠도 내보내지 않는다
  const made = hollowed ? hollowedView(hollowed) : undefined;
  return { ...rest, ...(made ? { hollowed: made } : {}), downloadUrl: downloadUrl(projectId, u.id) };
};

/** 메시 검사에 쓸 이 프로젝트의 프린터 값. 모르는 값은 넣지 않는다(그 검사는 건너뛴다) */
export function processOf(project: LocalProject) {
  const f = printerFacts(project);
  return { ...(f.bed ? { bedMm: f.bed } : {}), ...(f.nozzleMm != null ? { nozzleMm: f.nozzleMm } : {}), ...(f.layerHeightMm != null ? { layerHeightMm: f.layerHeightMm } : {}) };
}

/** 사람이 올린 파일을 검사하고 저장한다. 소유자 검사는 부르는 쪽(라우트)이 먼저 한다 */
export async function addUpload(project: LocalProject, rawName: string, bytes: Uint8Array, opts: { originFileId?: string; origin?: GeneratedOrigin } = {}): Promise<{ project: LocalProject; upload: ShapeUpload }> {
  let name = cleanName(rawName);
  // GLB·OBJ는 삼각형만 꺼내 STL로 바꿔 저장한다(lib/uploads/convert.ts). 그 뒤는 STL과 같은 길이다
  let convertedFrom: ConvertFrom | undefined;
  if (bytes.length > UPLOAD_LIMITS.fileBytes()) throw new UploadError(`파일 하나는 ${Math.floor(UPLOAD_LIMITS.fileBytes() / 1_000_000)}MB까지 올릴 수 있어요. 슬라이서나 CAD에서 삼각형 수를 줄여(단순화) 다시 올려 주세요.`, 413);
  if (name && convertFormatOf(name)) {
    const made = convertToStl(name, bytes, UPLOAD_LIMITS.triangles());
    name = made.name; bytes = made.bytes; convertedFrom = made.from;
    if (bytes.length > UPLOAD_LIMITS.fileBytes()) throw new UploadError(`STL로 바꾸니 ${Math.ceil(bytes.length / 1_000_000)}MB라서 한도(${Math.floor(UPLOAD_LIMITS.fileBytes() / 1_000_000)}MB)를 넘어요. 삼각형을 ${Math.floor((UPLOAD_LIMITS.fileBytes() - 84) / 50 / 10000)}만 개 아래로 줄여(단순화) 다시 올려 주세요.`, 413);
  }
  if (!name || !formatOf(name)) throw new UploadError(`STL, 3MF, STEP(.step·.stp), GLB, OBJ 파일만 올릴 수 있어요. ${REFUSED_FORMATS}`, 415);
  const have = project.uploads ?? [];
  if (have.length >= UPLOAD_LIMITS.perProject()) throw new UploadError(`외형 파일은 프로젝트마다 ${UPLOAD_LIMITS.perProject()}개까지 올릴 수 있어요. 안 쓰는 파일을 지운 뒤 다시 올려 주세요.`, 409);
  if (have.reduce((s, u) => s + u.bytes + hollowedBytes(u.hollowed), 0) + bytes.length > UPLOAD_LIMITS.projectBytes()) throw new UploadError(`이 프로젝트에 올린 파일의 합계가 ${Math.floor(UPLOAD_LIMITS.projectBytes() / 1_000_000)}MB를 넘어요. 안 쓰는 파일을 지운 뒤 다시 올려 주세요.`, 413);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (have.some((u) => u.sha256 === sha256)) throw new UploadError("같은 파일이 이미 올라와 있어요.", 409);
  const analysis = analyzeUpload(name, bytes, processOf(project));
  const upload: ShapeUpload = {
    id: randomUUID(), name, format: analysis.format, bytes: bytes.length, sha256, key: newKey(), uploadedAt: new Date().toISOString(),
    measure: analysis.measure, findings: analysis.findings, skipped: analysis.skipped, ...(analysis.note ? { note: analysis.note } : {}),
    ...(analysis.mesh && analysis.measure ? { hollow: analyzeHollow(analysis.mesh, analysis.measure.volumeMm3 != null) } : {}),
    ...(opts.originFileId ? { originFileId: opts.originFileId } : {}),
    ...(opts.origin ? { origin: opts.origin } : {}),
    ...(convertedFrom ? { convertedFrom } : {})
  };
  await putUpload({ projectId: project.id, ownerId: project.ownerId ?? null, id: upload.id, key: upload.key, bytes });
  try {
    const updated = await mutateProject(project.id, (p) => {
      p.uploads = [...(p.uploads ?? []), upload];
      const m = upload.measure;
      // 그림에서 만든 외형은 실제 치수가 없다. 크기를 정하기 전의 숫자를 기록에 치수처럼 적지 않는다
      if (upload.origin) { p.messages.push({ id: randomUUID(), role: "user", channel: "main", shared: true, createdAt: upload.uploadedAt, text: `그림 '${upload.origin.image}'에서 ${upload.origin.tool}로 만든 외형이 올라왔어요: ${upload.name}. 실제 치수가 없는 파일이라, 작업대의 '외형 파일'에서 가장 긴 변을 몇 mm로 할지 정해야 해요.` }); return; }
      p.messages.push({ id: randomUUID(), role: "user", channel: "main", shared: true, createdAt: upload.uploadedAt, text: `외형 파일을 올렸어요: ${upload.name} (${FORMAT_LABEL[upload.format]}${upload.convertedFrom ? `, ${upload.convertedFrom.toUpperCase()}에서 바꿈` : ""})${m ? ` · ${sizeText(m.sizeMm)} · ${m.watertight ? "닫힌 면" : "닫히지 않은 면이 있어요"}` : " · 치수는 확인하지 못했어요"}` });
    });
    return { project: updated, upload };
  } catch (error) {
    await removeUpload(project.id, upload.id).catch(() => {});
    throw error;
  }
}

/** 올린 파일을 지운다. 부위에 연결돼 있었으면 그 부위는 달그락이 만든 파일로 돌아간다 */
export async function deleteUpload(projectId: string, uploadId: string): Promise<LocalProject> {
  let made: string[] = [];
  const updated = await mutateProject(projectId, (p) => {
    const found = (p.uploads ?? []).find((u) => u.id === uploadId);
    if (!found) throw new UploadError("올린 파일을 찾을 수 없어요.", 404);
    made = hollowedIds(found.hollowed);
    p.uploads = (p.uploads ?? []).filter((u) => u.id !== uploadId);
    if (p.housing) p.housing = { ...p.housing, regions: p.housing.regions.map((r) => ({ ...r, outputs: regionOutputs(r, p) })) };
    p.messages.push({ id: randomUUID(), role: "user", channel: "main", shared: true, createdAt: new Date().toISOString(), text: `올린 외형 파일을 지웠어요: ${found.name}` });
  });
  await removeUpload(projectId, uploadId);
  // 서버가 이 파일로 만든 속 빈 파일도 함께 지운다
  for (const id of made) await removeUpload(projectId, id);
  return updated;
}

/** 내려받기용 원본 */
export async function readUpload(project: LocalProject, uploadId: string): Promise<{ upload: ShapeUpload; bytes: Buffer }> {
  const upload = (project.uploads ?? []).find((u) => u.id === uploadId);
  if (!upload) throw new UploadError("올린 파일을 찾을 수 없어요.", 404);
  const bytes = await getUpload(project.id, upload.id, upload.key);
  if (!bytes) throw new UploadError("파일 내용을 열지 못했어요. 다시 올려 주세요.", 410);
  return { upload, bytes };
}

/**
 * 속 분석이 없는 파일(이 기능이 생기기 전에 올린 것)을 다시 읽어 속을 잰다. only를 주면 그 파일만.
 * 파일 내용을 열지 못하면 그 파일은 그대로 둔다(분석 없음으로 남는다).
 */
export async function ensureHollow(project: LocalProject, only?: string): Promise<LocalProject> {
  const todo = (project.uploads ?? []).filter((u) => u.measure && (only ? u.id === only : !u.hollow));
  if (only && !(project.uploads ?? []).some((u) => u.id === only)) throw new UploadError("올린 파일을 찾을 수 없어요.", 404);
  const found = new Map<string, ShapeUpload["hollow"]>();
  for (const u of todo) {
    try {
      const bytes = await getUpload(project.id, u.id, u.key);
      if (!bytes) continue;
      const analysis = analyzeUpload(u.name, bytes);
      if (analysis.mesh && analysis.measure) found.set(u.id, analyzeHollow(analysis.mesh, analysis.measure.volumeMm3 != null));
    } catch { /* 읽지 못한 파일은 분석 없음으로 둔다 */ }
  }
  if (!found.size) return project;
  return mutateProject(project.id, (p) => { for (const u of p.uploads ?? []) { const h = found.get(u.id); if (h) u.hollow = h; } });
}

/**
 * 크기 맞추기: 가장 긴 변이 longestMm가 되게 메시 전체를 같은 비율로 키우거나 줄인다.
 * 그림에서 만든 외형처럼 실제 치수가 없는 파일에 쓰고, 단위가 틀린 채 올린 파일에도 쓸 수 있다.
 * 결과는 이진 STL로 다시 저장하고(3MF였다면 STL로 바뀐다) 치수·검사·속 분석을 새로 잰다. STEP은 삼각형으로 읽지 못해 맞출 수 없다.
 */
export const rescaleUpload = (project: LocalProject, uploadId: string, longestMm: number) => reshapeUpload(project, uploadId, { longestMm });

/** 축 하나를 중심으로 90도 돌린 좌표. 그림에서 만든 외형은 좌표축이 달라 누워 있을 수 있다 */
const TURN: Record<"x" | "y" | "z", (x: number, y: number, z: number) => [number, number, number]> = {
  x: (x, y, z) => [x, -z, y],
  y: (x, y, z) => [z, y, -x],
  z: (x, y, z) => [-y, x, z]
};
export type TurnAxis = keyof typeof TURN;

/**
 * 올린 메시를 고친다: 가장 긴 변을 longestMm로 맞추거나(같은 비율), 축 하나를 중심으로 90도 돌린다(turn). 둘을 함께 줘도 된다.
 * 돌리기는 모양과 크기를 바꾸지 않고 어느 쪽이 위인지만 바꾼다.
 */
export async function reshapeUpload(project: LocalProject, uploadId: string, change: { longestMm?: number; turn?: TurnAxis }): Promise<LocalProject> {
  const { longestMm, turn } = change;
  if (longestMm == null && !turn) throw new UploadError("바꿀 것을 골라 주세요.", 400);
  if (longestMm != null && (!Number.isFinite(longestMm) || longestMm < SCALE_RANGE.min || longestMm > SCALE_RANGE.max)) throw new UploadError(`가장 긴 변은 ${SCALE_RANGE.min}mm에서 ${SCALE_RANGE.max}mm 사이로 적어 주세요.`, 400);
  const { upload, bytes } = await readUpload(project, uploadId);
  if (upload.format === "file") throw new UploadError("이 형식은 달그락이 크기를 맞추거나 돌릴 수 없어요.", 422);
  if (upload.format === "step") throw new UploadError("STEP은 달그락이 삼각형으로 읽지 못해서 크기를 맞추거나 돌릴 수 없어요. CAD에서 고쳐 STL로 내보내 올려 주세요.", 422);
  const before = analyzeUpload(upload.name, bytes);
  if (!before.mesh || !before.measure) throw new UploadError("이 파일은 치수를 재지 못해서 크기를 맞출 수 없어요.", 422);
  const longest = Math.max(...before.measure.sizeMm);
  if (!(longest > 0)) throw new UploadError("이 파일은 크기가 0이라 맞출 수 없어요.", 422);
  const factor = longestMm != null ? longestMm / longest : 1;
  // 돌린 뒤 가장 낮은 모서리를 원점에 놓고 키운다. 좌표가 원점에서 멀리 떨어진 파일도 같은 자리에 온다
  const src = before.mesh.positions;
  const turned = turn ? src.slice() : src;
  if (turn) for (let i = 0; i < src.length; i += 3) { const [x, y, z] = TURN[turn](src[i], src[i + 1], src[i + 2]); turned[i] = x; turned[i + 1] = y; turned[i + 2] = z; }
  const min = [Infinity, Infinity, Infinity];
  for (let i = 0; i < turned.length; i++) if (turned[i] < min[i % 3]) min[i % 3] = turned[i];
  const positions = turned.map((v, i) => (v - min[i % 3]) * factor);
  const stl = meshToBinaryStl({ ...before.mesh, positions });
  if (stl.length > UPLOAD_LIMITS.fileBytes()) throw new UploadError("크기를 맞춘 파일이 올릴 수 있는 크기를 넘어요. 삼각형 수를 줄인 파일로 다시 올려 주세요.", 413);
  const name = upload.format === "stl" ? upload.name : `${upload.name.replace(/\.[^.]+$/, "")}.stl`;
  const after = analyzeUpload(name, stl, processOf(project));
  const sha256 = createHash("sha256").update(stl).digest("hex");
  if ((project.uploads ?? []).some((u) => u.id !== upload.id && u.sha256 === sha256)) throw new UploadError("같은 크기의 같은 파일이 이미 올라와 있어요.", 409);
  const at = new Date().toISOString();
  let staleHollow: string[] = [];
  // 같은 id와 열쇠로 내용을 바꿔 쓴다. 기록을 고치지 못하면 원래 내용으로 되돌린다
  await putUpload({ projectId: project.id, ownerId: project.ownerId ?? null, id: upload.id, key: upload.key, bytes: stl });
  try {
    const updated = await mutateProject(project.id, (p) => {
      const u = (p.uploads ?? []).find((x) => x.id === uploadId);
      if (!u) throw new UploadError("올린 파일을 찾을 수 없어요.", 404);
      // 크기나 방향이 바뀌면 전에 서버가 만든 속 빈 파일은 더 맞지 않는다. 지우고 다시 만들게 한다
      staleHollow = hollowedIds(u.hollowed);
      delete u.hollowed;
      Object.assign(u, { name, format: after.format, bytes: stl.length, sha256, measure: after.measure, findings: after.findings, skipped: after.skipped });
      delete u.note;
      if (after.mesh && after.measure) u.hollow = analyzeHollow(after.mesh, after.measure.volumeMm3 != null); else delete u.hollow;
      // fromSizeMm은 처음 올린 때의 값을 남긴다(여러 번 맞춰도 원래 파일의 숫자를 알 수 있게)
      if (longestMm != null) u.scale = { longestMm, factor: (u.scale?.factor ?? 1) * factor, fromSizeMm: u.scale?.fromSizeMm ?? before.measure!.sizeMm, at };
      if (p.housing) p.housing = { ...p.housing, regions: p.housing.regions.map((r) => ({ ...r, outputs: regionOutputs(r, p) })) };
      p.messages.push({ id: randomUUID(), role: "user", channel: "main", shared: true, createdAt: at, text: longestMm != null ? `외형 파일 ${name}의 크기를 맞췄어요: 가장 긴 변 ${mm(longestMm)}mm · ${sizeText(after.measure!.sizeMm)}` : `외형 파일 ${name}을 90도 돌렸어요.` });
    });
    for (const id of staleHollow) await removeUpload(project.id, id).catch(() => {});
    return updated;
  } catch (error) {
    await putUpload({ projectId: project.id, ownerId: project.ownerId ?? null, id: upload.id, key: upload.key, bytes }).catch(() => {});
    throw error;
  }
}

/** 3D 미리보기용 이진 STL. 형식이 3MF여도 화면은 같은 것을 그린다. STEP은 그릴 수 없다 */
export async function previewStl(project: LocalProject, uploadId: string): Promise<Uint8Array> {
  const { upload, bytes } = await readUpload(project, uploadId);
  if (upload.format === "file") throw new UploadError("이 형식은 3D로 그리지 못해요. 내려받아 열어 주세요.", 422);
  if (upload.format === "step") throw new UploadError("STEP은 미리보기를 그리지 못해요. STL로 내보내 함께 올려 주세요.", 422);
  const analysis = analyzeUpload(upload.name, bytes);
  return meshToBinaryStl(analysis.mesh!);
}

/** 올린 파일을 부위에 연결하거나(regionId) 푼다(null). undefined면 연결은 그대로 둔다. originFileId는 원작의 어느 외형 파일인지. 프로젝트를 바꾸는 함수라 mutateProject 안에서 부른다 */
export function linkUpload(p: LocalProject, uploadId: string, regionId: string | null | undefined, originFileId?: string | null): ShapeUpload {
  const upload = (p.uploads ?? []).find((u) => u.id === uploadId);
  if (!upload) throw new UploadError("올린 파일을 찾을 수 없어요. list_shape_uploads로 id를 확인해 주세요.", 404);
  if (originFileId !== undefined) {
    if (originFileId && !(p.referenceBuild?.shapeFiles ?? []).some((f) => f.id === originFileId)) throw new UploadError("원작의 외형 파일 목록에 없는 id예요. get_project의 referenceBuild.shapeFiles에서 id를 확인해 주세요.", 404);
    if (originFileId) upload.originFileId = originFileId; else delete upload.originFileId;
  }
  if (regionId === undefined) return upload;
  if (regionId) {
    if (!p.housing) throw new UploadError("하우징 계획이 아직 없어요. 먼저 set_housing_plan으로 부위를 정한 뒤 연결해 주세요.", 409);
    if (!p.housing.regions.some((r) => r.id === regionId)) throw new UploadError(`하우징 부위 '${regionId}'를 찾을 수 없어요. 부위 id: ${p.housing.regions.map((r) => r.id).join(", ")}`, 404);
    upload.regionId = regionId;
  } else delete upload.regionId;
  if (p.housing) p.housing = { ...p.housing, regions: p.housing.regions.map((r) => ({ ...r, outputs: regionOutputs(r, p) })) };
  return upload;
}

/**
 * 올린 파일의 바깥 상자를 완성품 형태의 외형으로 쓴다(임시 '부품만' 형태를 확정 형태로).
 * 도형은 바깥 상자 하나다. 속 모양은 서버가 모르므로 이름에 '바깥 상자'라고 적는다.
 */
export function useUploadAsForm(p: LocalProject, uploadId: string): ProductForm {
  const upload = (p.uploads ?? []).find((u) => u.id === uploadId);
  if (!upload) throw new UploadError("올린 파일을 찾을 수 없어요.", 404);
  if (!upload.measure) throw new UploadError("이 파일은 치수를 재지 못해서 외형으로 쓸 수 없어요. STL로 내보내 올려 주세요.", 422);
  const [x, y, z] = upload.measure.sizeMm.map((v) => Math.max(1, Math.round(v * 10) / 10));
  if (Math.max(x, y, z) > 400) throw new UploadError("바깥 치수가 400mm를 넘어 완성품 형태로 쓸 수 없어요.", 422);
  const now = new Date().toISOString();
  const before = p.productForm;
  const form: ProductForm = {
    ...(before ?? { summary: `올린 외형 파일(${upload.name})을 그대로 써요.`, answers: [{ question: "겉모양은 어떻게 정했나요?", answer: "따로 만든 외형 파일을 올려서 써요." }], features: [], internals: [], material: "올린 외형 파일의 권장 재료를 따라요" }),
    shape: [{ name: `올린 외형 ${upload.name} (바깥 상자)`.slice(0, 60), primitive: "box", size: [x, y, z], position: [0, 0, 0] }],
    updatedAt: now
  };
  delete form.partsOnly;
  delete form.recheck;
  // 부품을 나란히 늘어놓은 임시 배치(원작을 들여올 때 만든 것)는 실제 자리가 아니다. 외형만 바꿨으니 그 표시를 이어 간다.
  const applied = p.referenceBuild?.applied;
  if (applied?.formAt && before?.updatedAt === applied.formAt) applied.formAt = now;
  p.productForm = form;
  return form;
}

/** AI와 화면이 읽는 요약: 치수·검사 결과·연결된 부위·들어가는지 */
export function uploadsBrief(project: LocalProject) {
  return (project.uploads ?? []).map((u) => ({
    ...uploadView(project.id, u),
    regionName: project.housing?.regions.find((r) => r.id === u.regionId)?.name ?? null,
    fit: uploadFit(project, u),
    // 그림에서 만든 외형인데 아직 크기를 정하지 않았다: 치수·속 분석의 숫자는 실제 값이 아니다
    needsScale: needsScale(u),
    // 속이 비었는지, 어디가 얼마나 모자란지, 슬라이서 안내, 달그락이 만드는 것
    inside: hollowGuide(project, u)
  }));
}
