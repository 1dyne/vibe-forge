import { requiredInner } from "../housing-fit";
import type { LocalProject } from "../project-types";
import { mm, needsScale, type ShapeUpload } from "./types";

// 올린 외형 안에 부품이 들어가는지. 화면도 읽으므로 node 모듈을 쓰지 않는다.

export type UploadFit = { verdict: "fits_box" | "short" | "no_parts" | "unmeasured"; message: string; basis: string };

/**
 * 안 부품이 올린 외형 안에 들어가는지. 서버는 올린 파일의 속 모양(벽 두께·빈 자리)을 모른다.
 * 그래서 바깥 상자끼리만 견준다: 바깥 상자가 필요한 안쪽보다 작으면 "안 들어가요"는 확실하고,
 * 크면 "바깥 상자 기준으로는 들어갈 수 있어요"까지만 말한다.
 */
export function uploadFit(project: Pick<LocalProject, "productForm" | "housing" | "referenceBuild">, upload: ShapeUpload): UploadFit {
  const basis = "바깥 상자 기준이에요. 올린 파일의 벽 두께와 속 모양은 달그락이 판정하지 못해요. 실제로 들어가는지는 화면에서 겹쳐 보고, 뽑은 뒤 부품을 넣어 확인해 주세요.";
  if (!upload.measure) return { verdict: "unmeasured", message: "이 파일은 치수를 재지 못해서 들어가는지 볼 수 없어요.", basis };
  // 그림에서 만든 외형은 실제 치수가 없다. 크기를 정하기 전의 숫자로 견주지 않는다
  if (needsScale(upload)) return { verdict: "unmeasured", message: "그림에서 만든 외형이라 실제 치수가 아직 없어요. 가장 긴 변을 몇 mm로 할지 먼저 정해 주세요. 그 뒤에 부품이 들어가는지 견줘요.", basis };
  const form = project.productForm;
  const outer = upload.measure.sizeMm;
  const dims = (v: number[]) => v.map(mm).join(" × ");
  const desc = (v: number[]) => [...v].sort((p, q) => q - p);
  // 원작을 들여와 부품을 나란히 늘어놓기만 한 형태: 실제 배치를 모르므로 부품 하나하나와 부피로만 본다
  const listed = !!form && !!project.referenceBuild?.applied?.formAt && form.updatedAt === project.referenceBuild.applied.formAt;
  if (listed) {
    const parts = form!.internals;
    if (!parts.length) return { verdict: "no_parts", message: "안에 들어갈 부품 배치가 아직 없어서 견주지 못했어요.", basis };
    const b = desc(outer);
    const tooBig = parts.filter((p) => desc(p.size).some((v, i) => v > b[i]));
    const listBasis = `${basis} 부품의 실제 배치는 원작에서 읽지 못해서, 부품 하나하나가 바깥 상자보다 작은지와 부피만 견줬어요.`;
    if (tooBig.length) return { verdict: "short", basis: listBasis, message: `안 들어가요. ${tooBig.map((p) => `${p.ref} ${p.label}(${dims(p.size)}mm)`).join(", ")}이 올린 외형의 바깥 상자(${dims(outer)}mm)보다 커요. 어느 방향으로 돌려도 들어가지 않아요.` };
    const partsVolume = parts.reduce((sum, p) => sum + p.size[0] * p.size[1] * p.size[2], 0);
    const boxVolume = outer[0] * outer[1] * outer[2];
    if (partsVolume > boxVolume) return { verdict: "short", basis: listBasis, message: `안 들어가요. 부품 부피의 합(${Math.round(partsVolume / 100) / 10}cm³)이 올린 외형의 바깥 상자 부피(${Math.round(boxVolume / 100) / 10}cm³)보다 커요.` };
    return { verdict: "fits_box", basis: listBasis, message: `바깥 상자 기준으로는 들어갈 수 있어요. 부품 ${parts.length}개가 하나씩은 바깥 상자(${dims(outer)}mm)보다 작고, 부피의 합도 작아요. 함께 들어가는지는 화면에서 겹쳐 보고, 원작의 조립 사진과 견줘 주세요.` };
  }
  const need = requiredInner(form);
  if (!need) return { verdict: "no_parts", message: "안에 들어갈 부품 배치가 아직 없어서 견주지 못했어요.", basis };
  const wall = project.housing?.regions.find((r) => r.id === upload.regionId)?.material.thicknessMm ?? null;
  const a = desc(need.innerMm), b = desc(outer);
  const gaps = a.map((v, i) => Math.round((b[i] - v) * 10) / 10);
  if (gaps.some((g) => g < 0)) return { verdict: "short", basis, message: `안 들어가요. 올린 외형의 바깥 상자(${dims(outer)}mm)가 부품에 필요한 안쪽(${dims(need.innerMm)}mm)보다 작아요. 어느 방향으로 돌려도 ${mm(Math.max(...gaps.map((g) => -g)))}mm가 모자라요.` };
  return { verdict: "fits_box", basis, message: `바깥 상자 기준으로는 들어갈 수 있어요. 바깥 상자 ${dims(outer)}mm, 부품에 필요한 안쪽 ${dims(need.innerMm)}mm예요.${wall != null ? ` 벽 두께를 ${mm(wall)}mm로 보면 양쪽 벽만큼(${mm(wall * 2)}mm) 더 줄어요.` : ""} 남는 틈은 긴 쪽부터 ${gaps.map(mm).join(", ")}mm인데, 벽과 속 모양을 빼기 전 값이에요.` };
}

