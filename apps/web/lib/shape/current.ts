import type { MockupSpec } from "../mockup";
import type { LocalProject } from "../project-types";
import { toMockupSpec } from "./record";

// 만들기를 시작한 뒤에 크기를 바꾸면 모양의 기록이 두 벌이 된다: 새 크기의 기록과, 예전에 손으로 짠 정밀 목업.
// 화면과 출력 파일은 늘 나중 것을 읽는다. 예전 것은 지우지 않는다(기록에 그대로 있다).

type Holder = Partial<Pick<LocalProject, "name" | "preciseMockup" | "shapeRecord" | "revision">>;

/** 승인한 수정안이 겉모양을 마지막으로 바꾼 때. 그때 정밀 목업도 함께 바꿨으면 그 목업이 새것이다 */
function reshapedAt(project: Holder): string {
  return (project.revision?.proposals ?? []).filter((p) => p.status === "approved" && p.decidedAt && p.changes?.productForm && !p.changes.preciseMockup && JSON.stringify(p.changes.productForm.shape) !== JSON.stringify(p.previous?.productForm?.shape)).reduce((last, p) => (p.decidedAt! > last ? p.decidedAt! : last), "");
}
const mockupAt = (project: Holder) => (project.preciseMockup as (MockupSpec & { updatedAt?: string }) | undefined)?.updatedAt ?? "";

/** 지금의 외형 기록. 저장한 뒤에 겉모양을 바꾸는 수정안을 승인했으면 옛것이다 */
export const currentRecord = (project: Holder) => (project.shapeRecord?.bodies.length && project.shapeRecord.updatedAt >= reshapedAt(project) ? project.shapeRecord : undefined);

/** 지금 크기의 정밀 목업(화면·출력 파일이 읽는다). 외형 기록이 더 나중이면 그 기록에서 만들고, 겉모양을 바꾼 뒤 다시 짜지 않았으면 없다 */
export function currentMockup(project: Holder): LocalProject["preciseMockup"] {
  const record = currentRecord(project), mockup = project.preciseMockup, at = mockupAt(project);
  if (!mockup) return undefined;
  if (record && mockup.source !== "shape_record" && record.updatedAt > at) return { ...toMockupSpec(record, `${project.name ?? "완성품"} 외형`), source: "shape_record", updatedAt: record.updatedAt } as LocalProject["preciseMockup"];
  return at >= reshapedAt(project) ? mockup : undefined;
}
