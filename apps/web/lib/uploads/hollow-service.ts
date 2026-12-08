import { createHash, randomUUID } from "node:crypto";
import { parseStl } from "@dalgeurak/print-check";
import { printerFacts } from "../checkers/print";
import { requiredInner } from "../housing-fit";
import { proposeSplit } from "../housing-make";
import { mutateProject } from "../local-project-store";
import type { LocalProject } from "../project-types";
import { analyzeUpload, UPLOAD_LIMITS } from "./analyze";
import { HALF_LABEL, HOLLOW_LIMITS, HollowError, makeHollow, splitClosed, type SplitAxis } from "./hollow-make";
import { getUpload, newKey, putUpload, removeUpload } from "./store";
import { mm, needsScale, UploadError, type ShapeUpload, type UploadHollowed } from "./types";

// 사람이 화면에서 '속 비우기'를 눌렀을 때 하는 일: 값 정하기 → 계산(hollow-make.ts) → 검증을 통과한 파일만 저장.
// 만든 파일은 올린 파일과 같은 저장소에 같은 방법으로 잠가 두고, 프로젝트의 올린 파일 합계 상한에 함께 센다.
// 올린 파일이나 프로젝트를 지우면 함께 지워진다. AI가 부르는 도구에는 이 기능이 없다(요약만 읽는다).

export type HollowInput = {
  /** 벽 두께 mm. 비우면 이은 부위의 벽 두께를 쓴다. 둘 다 없으면 만들지 않고 묻는다 */
  wallMm?: number | null;
  /** split 두 쪽으로 가른다 · whole 한 덩어리로 둔다 */
  mode: "split" | "whole";
  /** 가르는 면. 비우면 달그락의 제안(가장 짧은 방향의 가운데) */
  split?: { axis: SplitAxis; atMm?: number | null } | null;
  /** 물 빼는 구멍 (레진, 한 덩어리일 때만). 값을 줄 때만 뚫는다 */
  drain?: { diameterMm: number; count: 1 | 2 } | null;
};

type Progress = { stage: string; fraction: number; startedAt: number };
const jobs = new Map<string, Progress>();
/** 지금 돌고 있는 속 비우기의 진행 (없으면 null). 서버 한 대 안에서만 안다 */
export const hollowProgress = (uploadId: string): Progress | null => jobs.get(uploadId) ?? null;

const AXIS_INDEX = { x: 0, y: 1, z: 2 } as const;

/** 올린 파일들과 서버가 만든 속 빈 파일들의 크기 합계 */
export const storedBytes = (uploads: ShapeUpload[] | undefined, except?: string) => (uploads ?? []).reduce((sum, u) => sum + u.bytes + (u.id === except ? 0 : u.hollowed?.bytes ?? 0), 0);

/** 속 비우기에 쓸 벽 두께와 가르는 자리의 기본값 (화면이 처음 보여 주는 값과 같다) */
export function hollowDefaults(project: Pick<LocalProject, "housing">, upload: ShapeUpload) {
  const region = project.housing?.regions.find((r) => r.id === upload.regionId);
  const proposal = upload.measure ? proposeSplit(upload.measure.sizeMm, upload.measure.bboxMin) : null;
  return { wallMm: region?.material.thicknessMm ?? null, regionName: region?.name ?? null, resin: region?.method === "print_resin", split: proposal ? { axis: proposal.axis as SplitAxis, atMm: proposal.atMm } : null };
}

/** 올린 파일의 속을 비운다. 검증을 통과하지 못하면 아무것도 저장하지 않고 이유를 UploadError로 알린다 */
export async function hollowUpload(project: LocalProject, uploadId: string, input: HollowInput): Promise<{ project: LocalProject; hollowed: UploadHollowed }> {
  const upload = (project.uploads ?? []).find((u) => u.id === uploadId);
  if (!upload) throw new UploadError("올린 파일을 찾을 수 없어요.", 404);
  const m = upload.measure;
  if (!m) throw new UploadError("이 형식은 서버가 삼각형으로 읽지 못해서 속을 비울 수 없어요. STL로 내보내 올려 주세요.", 422);
  // 그림에서 만든 외형은 실제 치수가 없다. 크기를 정하기 전에 비우면 벽 두께가 뜻이 없다
  if (needsScale(upload)) throw new UploadError("먼저 크기를 정해 주세요. 그림에서 만든 외형이라 실제 치수가 없어요. 위의 '먼저 크기를 정해 주세요'에서 가장 긴 변을 정한 뒤 속을 비울 수 있어요.", 422);
  if (!m.watertight || m.volumeMm3 == null) throw new UploadError("닫힌 면이 아니라서 속을 비울 수 없어요. 슬라이서나 CAD에서 메시를 고친 뒤 다시 올려 주세요.", 422);
  if (m.shells !== 1) throw new UploadError(upload.hollow?.kind === "hollow_closed" ? "이 파일은 이미 속이 비어 있어요(안쪽을 향한 닫힌 면이 있어요). 다시 비우지 않아요." : `덩어리가 ${m.shells}개인 파일이에요. 속 비우기는 닫힌 덩어리 하나일 때만 해요. CAD에서 한 덩어리로 합치거나 따로 내보내 올려 주세요.`, 422);
  const defaults = hollowDefaults(project, upload);
  const wallMm = input.wallMm ?? defaults.wallMm;
  if (wallMm == null) throw new UploadError("벽 두께를 정해 주세요. 이 파일을 하우징 부위에 잇고 그 부위의 벽 두께를 정하거나, 화면에 벽 두께를 적어 주세요. 달그락이 대신 고르지 않아요.", 422);
  if (input.mode === "split" && input.drain) throw new UploadError("물 빼는 구멍은 가르지 않는 한 덩어리에만 뚫어요. 가른 조각은 열려 있어서 구멍이 필요 없어요.", 400);
  let split: { axis: SplitAxis; atMm: number } | null = null;
  if (input.mode === "split") {
    const axis = input.split?.axis ?? defaults.split!.axis, k = AXIS_INDEX[axis];
    const atMm = input.split?.atMm ?? (input.split ? Math.round((m.bboxMin[k] + m.sizeMm[k] / 2) * 10) / 10 : defaults.split!.atMm);
    if (atMm <= m.bboxMin[k] + wallMm || atMm >= m.bboxMax[k] - wallMm) throw new UploadError(`가르는 자리(${mm(atMm)}mm)가 파일의 끝에 너무 가까워요. ${mm(m.bboxMin[k] + wallMm)}mm에서 ${mm(m.bboxMax[k] - wallMm)}mm 사이로 정해 주세요.`, 400);
    split = { axis, atMm };
  }
  if (jobs.size) throw new UploadError("다른 속 비우기가 돌고 있어요. 끝난 뒤에 다시 눌러 주세요.", 429);
  jobs.set(uploadId, { stage: "파일 읽기", fraction: 0, startedAt: Date.now() });
  try {
    const bytes = await getUpload(project.id, upload.id, upload.key);
    if (!bytes) throw new UploadError("파일 내용을 열지 못했어요. 다시 올려 주세요.", 410);
    const analysis = analyzeUpload(upload.name, bytes);
    const f = printerFacts(project);
    const process = { kind: defaults.resin ? "resin" as const : "fdm" as const, ...(f.bed ? { bedMm: f.bed } : {}), ...(f.nozzleMm != null ? { nozzleMm: f.nozzleMm } : {}), ...(f.layerHeightMm != null ? { layerHeightMm: f.layerHeightMm } : {}) };
    let build;
    try {
      build = await makeHollow(analysis.mesh!, {
        wallMm, split, drain: input.drain ?? null, needMm: requiredInner(project.productForm)?.innerMm ?? null, process, name: upload.name,
        onProgress: (stage, fraction) => { const job = jobs.get(uploadId); if (job) { job.stage = stage; job.fraction = fraction; } }
      });
    } catch (error) {
      if (error instanceof HollowError) throw new UploadError(error.message, error.code === "limit" ? 413 : 422);
      throw error;
    }
    const total = storedBytes(project.uploads, uploadId) + build.whole.length;
    if (total > UPLOAD_LIMITS.projectBytes()) throw new UploadError(`속 빈 파일(${(build.whole.length / 1_000_000).toFixed(1)}MB)을 더하면 이 프로젝트의 파일 합계가 ${Math.floor(UPLOAD_LIMITS.projectBytes() / 1_000_000)}MB를 넘어요. 안 쓰는 파일을 지운 뒤 다시 해 주세요.`, 413);
    const hollowed: UploadHollowed = {
      id: randomUUID(), key: newKey(), bytes: build.whole.length, sha256: createHash("sha256").update(build.whole).digest("hex"), madeAt: new Date().toISOString(),
      wallFrom: input.wallMm != null ? "person" : "region", ...build.summary
    };
    await putUpload({ projectId: project.id, ownerId: project.ownerId ?? null, id: hollowed.id, key: hollowed.key, bytes: build.whole });
    let old: string | undefined;
    try {
      const updated = await mutateProject(project.id, (p) => {
        const u = (p.uploads ?? []).find((x) => x.id === uploadId);
        if (!u) throw new UploadError("올린 파일을 찾을 수 없어요.", 404);
        old = u.hollowed?.id;
        u.hollowed = hollowed;
        const s = hollowed.split;
        p.messages.push({ id: randomUUID(), role: "user", channel: "main", shared: true, createdAt: hollowed.madeAt, text: `올린 외형 파일의 속을 비웠어요: ${u.name} · 벽 ${mm(hollowed.wallMm)}mm · 빈 속 ${(hollowed.cavityMm3 / 1000).toFixed(1)}cm³${s?.ok ? ` · ${HALF_LABEL[s.axis].join("과 ")}으로 갈랐어요` : s ? " · 가르지 못해 한 덩어리로 냈어요" : " · 한 덩어리"}` });
      });
      if (old) await removeUpload(project.id, old).catch(() => {});
      return { project: updated, hollowed };
    } catch (error) {
      await removeUpload(project.id, hollowed.id).catch(() => {});
      throw error;
    }
  } finally { jobs.delete(uploadId); }
}

/** 서버가 만든 속 빈 파일을 지운다(올린 파일은 그대로) */
export async function removeHollowed(projectId: string, uploadId: string): Promise<LocalProject> {
  let old: string | undefined;
  const updated = await mutateProject(projectId, (p) => {
    const u = (p.uploads ?? []).find((x) => x.id === uploadId);
    if (!u) throw new UploadError("올린 파일을 찾을 수 없어요.", 404);
    old = u.hollowed?.id;
    delete u.hollowed;
  });
  if (old) await removeUpload(projectId, old);
  return updated;
}

/**
 * 내려받기: 속 빈 한 덩어리(whole)나 가른 조각(a·b). 조각은 저장해 둔 한 덩어리를 그때 갈라 내고,
 * 닫혔는지와 부피를 다시 확인한다(틀리면 내지 않는다).
 */
export async function readHollowed(project: LocalProject, uploadId: string, piece: "whole" | "a" | "b"): Promise<{ bytes: Uint8Array; fileName: string }> {
  const upload = (project.uploads ?? []).find((u) => u.id === uploadId);
  if (!upload) throw new UploadError("올린 파일을 찾을 수 없어요.", 404);
  const h = upload.hollowed;
  if (!h) throw new UploadError("이 파일은 아직 속을 비우지 않았어요. 화면에서 '속 비우기'를 눌러 주세요.", 404);
  const whole = await getUpload(project.id, h.id, h.key);
  if (!whole) throw new UploadError("속 빈 파일의 내용을 열지 못했어요. '속 비우기'를 다시 눌러 주세요.", 410);
  const base = upload.name.replace(/\.[^.]+$/, "");
  if (piece === "whole") return { bytes: whole, fileName: `${base}-속빈.stl` };
  if (!h.split?.ok) throw new UploadError("이 파일은 두 쪽으로 가르지 않았어요. 한 덩어리 파일을 받아 주세요.", 404);
  const parsed = parseStl(whole);
  if (!parsed.ok) throw new UploadError("속 빈 파일을 다시 읽지 못했어요. '속 비우기'를 다시 눌러 주세요.", 410);
  const wholePiece = h.pieces.find((p) => p.piece === "whole")!;
  try {
    const done = await splitClosed(parsed.mesh, wholePiece.volumeMm3, h.split.axis, h.split.askedMm, undefined, upload.name);
    const index = piece === "a" ? 0 : 1;
    return { bytes: done.halves[index], fileName: `${base}-속빈-${HALF_LABEL[h.split.axis][index].replace(" 조각", "")}.stl` };
  } catch (error) {
    if (error instanceof HollowError) throw new UploadError(`${error.message} 한 덩어리 파일을 받아 슬라이서에서 갈라 주세요.`, 422);
    throw error;
  }
}

export { HOLLOW_LIMITS };
