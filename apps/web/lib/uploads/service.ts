import { createHash, randomUUID } from "node:crypto";
import { mutateProject } from "../local-project-store";
import { requiredInner } from "../housing-fit";
import { regionOutputs } from "../housing";
import { uploadDownloadUrl } from "./link";
import { printerFacts } from "../checkers/print";
import type { LocalProject, ProductForm } from "../project-types";
import { analyzeUpload, cleanName, formatOf, meshToBinaryStl, UPLOAD_LIMITS } from "./analyze";
import { getUpload, newKey, putUpload, removeUpload } from "./store";
import { FORMAT_LABEL, mm, sizeText, UploadError, type ShapeUpload, type ShapeUploadView } from "./types";

// 외형 파일 올리기·지우기·부위 연결. 라우트(사람)와 도구(AI)가 같은 함수를 쓴다.
// AI는 파일 내용을 올리지 못한다. 올리는 것은 사람이 화면에서 하고, AI는 요약(uploadView)만 읽는다.

export const downloadUrl = uploadDownloadUrl;

export const uploadView = (projectId: string, u: ShapeUpload): ShapeUploadView => {
  const { key: _key, ...rest } = u;
  return { ...rest, downloadUrl: downloadUrl(projectId, u.id) };
};

/** 메시 검사에 쓸 이 프로젝트의 프린터 값. 모르는 값은 넣지 않는다(그 검사는 건너뛴다) */
function processOf(project: LocalProject) {
  const f = printerFacts(project);
  return { ...(f.bed ? { bedMm: f.bed } : {}), ...(f.nozzleMm != null ? { nozzleMm: f.nozzleMm } : {}), ...(f.layerHeightMm != null ? { layerHeightMm: f.layerHeightMm } : {}) };
}

/** 사람이 올린 파일을 검사하고 저장한다. 소유자 검사는 부르는 쪽(라우트)이 먼저 한다 */
export async function addUpload(project: LocalProject, rawName: string, bytes: Uint8Array, opts: { originFileId?: string } = {}): Promise<{ project: LocalProject; upload: ShapeUpload }> {
  const name = cleanName(rawName);
  if (!name || !formatOf(name)) throw new UploadError("STL, 3MF, STEP(.step·.stp) 파일만 올릴 수 있어요. 다른 형식은 CAD나 슬라이서에서 STL로 내보내 올려 주세요.", 415);
  if (bytes.length > UPLOAD_LIMITS.fileBytes()) throw new UploadError(`파일 하나는 ${Math.floor(UPLOAD_LIMITS.fileBytes() / 1_000_000)}MB까지 올릴 수 있어요. 슬라이서나 CAD에서 삼각형 수를 줄여(단순화) 다시 올려 주세요.`, 413);
  const have = project.uploads ?? [];
  if (have.length >= UPLOAD_LIMITS.perProject()) throw new UploadError(`외형 파일은 프로젝트마다 ${UPLOAD_LIMITS.perProject()}개까지 올릴 수 있어요. 안 쓰는 파일을 지운 뒤 다시 올려 주세요.`, 409);
  if (have.reduce((s, u) => s + u.bytes, 0) + bytes.length > UPLOAD_LIMITS.projectBytes()) throw new UploadError(`이 프로젝트에 올린 파일의 합계가 ${Math.floor(UPLOAD_LIMITS.projectBytes() / 1_000_000)}MB를 넘어요. 안 쓰는 파일을 지운 뒤 다시 올려 주세요.`, 413);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (have.some((u) => u.sha256 === sha256)) throw new UploadError("같은 파일이 이미 올라와 있어요.", 409);
  const analysis = analyzeUpload(name, bytes, processOf(project));
  const upload: ShapeUpload = {
    id: randomUUID(), name, format: analysis.format, bytes: bytes.length, sha256, key: newKey(), uploadedAt: new Date().toISOString(),
    measure: analysis.measure, findings: analysis.findings, skipped: analysis.skipped, ...(analysis.note ? { note: analysis.note } : {}),
    ...(opts.originFileId ? { originFileId: opts.originFileId } : {})
  };
  await putUpload({ projectId: project.id, ownerId: project.ownerId ?? null, id: upload.id, key: upload.key, bytes });
  try {
    const updated = await mutateProject(project.id, (p) => {
      p.uploads = [...(p.uploads ?? []), upload];
      const m = upload.measure;
      p.messages.push({ id: randomUUID(), role: "user", channel: "main", shared: true, createdAt: upload.uploadedAt, text: `외형 파일을 올렸어요: ${upload.name} (${FORMAT_LABEL[upload.format]})${m ? ` · ${sizeText(m.sizeMm)} · ${m.watertight ? "닫힌 면" : "닫히지 않은 면이 있어요"}` : " · 치수는 확인하지 못했어요"}` });
    });
    return { project: updated, upload };
  } catch (error) {
    await removeUpload(project.id, upload.id).catch(() => {});
    throw error;
  }
}

/** 올린 파일을 지운다. 부위에 연결돼 있었으면 그 부위는 달그락이 만든 파일로 돌아간다 */
export async function deleteUpload(projectId: string, uploadId: string): Promise<LocalProject> {
  const updated = await mutateProject(projectId, (p) => {
    const found = (p.uploads ?? []).find((u) => u.id === uploadId);
    if (!found) throw new UploadError("올린 파일을 찾을 수 없어요.", 404);
    p.uploads = (p.uploads ?? []).filter((u) => u.id !== uploadId);
    if (p.housing) p.housing = { ...p.housing, regions: p.housing.regions.map((r) => ({ ...r, outputs: regionOutputs(r, p) })) };
    p.messages.push({ id: randomUUID(), role: "user", channel: "main", shared: true, createdAt: new Date().toISOString(), text: `올린 외형 파일을 지웠어요: ${found.name}` });
  });
  await removeUpload(projectId, uploadId);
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

/** 3D 미리보기용 이진 STL. 형식이 3MF여도 화면은 같은 것을 그린다. STEP은 그릴 수 없다 */
export async function previewStl(project: LocalProject, uploadId: string): Promise<Uint8Array> {
  const { upload, bytes } = await readUpload(project, uploadId);
  if (upload.format === "step") throw new UploadError("STEP은 미리보기를 그리지 못해요. STL로 내보내 함께 올려 주세요.", 422);
  const analysis = analyzeUpload(upload.name, bytes);
  return meshToBinaryStl(analysis.mesh!);
}

/** 올린 파일을 부위에 연결하거나(regionId) 푼다(null). 프로젝트를 바꾸는 함수라 mutateProject 안에서 부른다 */
export function linkUpload(p: LocalProject, uploadId: string, regionId: string | null): ShapeUpload {
  const upload = (p.uploads ?? []).find((u) => u.id === uploadId);
  if (!upload) throw new UploadError("올린 파일을 찾을 수 없어요. list_shape_uploads로 id를 확인해 주세요.", 404);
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
  p.productForm = form;
  return form;
}

export type UploadFit = { verdict: "fits_box" | "short" | "no_parts" | "unmeasured"; message: string; basis: string };

/**
 * 안 부품이 올린 외형 안에 들어가는지. 서버는 올린 파일의 속 모양(벽 두께·빈 자리)을 모른다.
 * 그래서 바깥 상자끼리만 견준다: 바깥 상자가 필요한 안쪽보다 작으면 "안 들어가요"는 확실하고,
 * 크면 "바깥 상자 기준으로는 들어갈 수 있어요"까지만 말한다.
 */
export function uploadFit(project: Pick<LocalProject, "productForm" | "housing">, upload: ShapeUpload): UploadFit {
  const basis = "바깥 상자 기준이에요. 올린 파일의 벽 두께와 속 모양은 달그락이 판정하지 못해요. 실제로 들어가는지는 화면에서 겹쳐 보고, 뽑은 뒤 부품을 넣어 확인해 주세요.";
  if (!upload.measure) return { verdict: "unmeasured", message: "이 파일은 치수를 재지 못해서 들어가는지 볼 수 없어요.", basis };
  const need = requiredInner(project.productForm);
  if (!need) return { verdict: "no_parts", message: "안에 들어갈 부품 배치가 아직 없어서 견주지 못했어요.", basis };
  const wall = project.housing?.regions.find((r) => r.id === upload.regionId)?.material.thicknessMm ?? null;
  const outer = upload.measure.sizeMm;
  const a = [...need.innerMm].sort((p, q) => q - p), b = [...outer].sort((p, q) => q - p);
  const gaps = a.map((v, i) => Math.round((b[i] - v) * 10) / 10);
  const dims = (v: number[]) => v.map(mm).join(" × ");
  if (gaps.some((g) => g < 0)) return { verdict: "short", basis, message: `안 들어가요. 올린 외형의 바깥 상자(${dims(outer)}mm)가 부품에 필요한 안쪽(${dims(need.innerMm)}mm)보다 작아요. 어느 방향으로 돌려도 ${mm(Math.max(...gaps.map((g) => -g)))}mm가 모자라요.` };
  return { verdict: "fits_box", basis, message: `바깥 상자 기준으로는 들어갈 수 있어요. 바깥 상자 ${dims(outer)}mm, 부품에 필요한 안쪽 ${dims(need.innerMm)}mm예요.${wall != null ? ` 벽 두께를 ${mm(wall)}mm로 보면 양쪽 벽만큼(${mm(wall * 2)}mm) 더 줄어요.` : ""} 남는 틈은 긴 쪽부터 ${gaps.map(mm).join(", ")}mm인데, 벽과 속 모양을 빼기 전 값이에요.` };
}

/** AI와 화면이 읽는 요약: 치수·검사 결과·연결된 부위·들어가는지 */
export function uploadsBrief(project: LocalProject) {
  return (project.uploads ?? []).map((u) => ({
    ...uploadView(project.id, u),
    regionName: project.housing?.regions.find((r) => r.id === u.regionId)?.name ?? null,
    fit: uploadFit(project, u)
  }));
}
