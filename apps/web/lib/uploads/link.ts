import type { HousingRegion } from "../project-types";
import { sizeText, type ShapeUpload } from "./types";

// 올린 파일과 하우징 부위의 연결에서 나오는 것(부위의 outputs 한 줄). 화면도 읽으므로 node 모듈을 쓰지 않는다.
// 연결의 기준은 올린 파일 쪽(ShapeUpload.regionId)이다. 하우징 계획을 다시 저장해도 연결이 사라지지 않는다.

export const uploadDownloadUrl = (projectId: string, uploadId: string) => `/api/projects/${encodeURIComponent(projectId)}/uploads/${encodeURIComponent(uploadId)}`;

/** 이 부위에 연결된 올린 파일들의 outputs 줄 */
export function uploadOutputsFor(regionId: string, uploads: ShapeUpload[] | undefined, projectId: string): HousingRegion["outputs"] {
  return (uploads ?? []).filter((u) => u.regionId === regionId).map((u) => ({
    kind: "upload" as const, status: "ready" as const, uploadId: u.id, url: uploadDownloadUrl(projectId, u.id),
    note: `올린 파일 ${u.name}${u.measure ? ` · ${sizeText(u.measure.sizeMm)} · ${u.measure.watertight ? "닫힌 면" : "닫히지 않은 면이 있어요"}` : " · 치수는 확인하지 못했어요"}. 달그락이 만든 도형 대신 이 파일로 만들어요`
  }));
}

/** 이 부위에 올린 파일이 연결돼 있나 (달그락이 만든 STL을 내놓지 않는 조건) */
export const hasLinkedUpload = (regionId: string, uploads: ShapeUpload[] | undefined) => (uploads ?? []).some((u) => u.regionId === regionId);
