import type { LocalProject } from "../project-types";
import { uploadFit } from "./fit";
import { HOLLOW_LABEL, hollowGuide } from "./hollow";
import { formatName, FORMAT_SUPPORT, needsScale, REFUSED_FORMATS, sizeText } from "./types";
import { generatedCredit } from "../shape3d";

// 내려받는 문서: 올린 외형 파일의 요약. 화면도 읽으므로 node 모듈을 쓰지 않는다.
export function uploadsMarkdown(project: LocalProject): string {
  const uploads = project.uploads ?? [];
  const waiting = (project.referenceBuild?.shapeFiles ?? []).filter((f) => !uploads.some((u) => u.originFileId === f.id));
  return [
    `# ${project.name} · 외형 파일`, "",
    "사람이 올렸거나 달그락이 만들어 넘긴 파일이에요. 치수와 검사 결과는 달그락 서버가 파일을 읽어 잰 값이에요.", "",
    ...(uploads.length ? uploads.flatMap((u) => {
      const m = u.measure; const fit = uploadFit(project, u);
      const region = project.housing?.regions.find((r) => r.id === u.regionId)?.name;
      return [`## ${u.name}`, "",
        `- 형식: ${formatName(u)}${m?.encoding ? ` (${m.encoding === "binary" ? "이진" : "글"})` : ""} · ${(u.bytes / 1000).toFixed(1)}KB · ${u.uploadedAt.slice(0, 10)} ${u.by === "ai" ? "달그락이 만듦" : "올림"}`, ...(u.what ? [`- 쓰임: ${u.what}`] : []),
        ...(m ? [`- 치수: ${sizeText(m.sizeMm)}`, `- 삼각형: ${m.triangles.toLocaleString("ko-KR")}개 · 덩어리 ${m.shells}개`, `- 닫힌 면: ${m.watertight ? "예" : `아니요 (열린 모서리 ${m.openEdges}개, 셋 이상이 만나는 모서리 ${m.nonManifoldEdges}개)`}`, `- 부피 어림: ${m.volumeMm3 == null ? "확인하지 못함 (닫힌 면이 아니면 부피를 믿을 수 없어요)" : `${(m.volumeMm3 / 1000).toFixed(1)}cm³`}`] : [`- ${u.note ?? "치수를 재지 못했어요."}`]),
        ...(u.origin ? [`- 출처: 그림 '${u.origin.image}'에서 ${u.origin.tool}로 만들었어요 (${u.origin.license}). 자세한 출처 표시는 문서 끝에 있어요.`] : []),
        ...(needsScale(u) ? ["- 크기: 실제 치수가 없는 파일이에요. 위 치수는 파일 안의 숫자일 뿐이고, 가장 긴 변을 몇 mm로 할지 아직 정하지 않았어요."] : u.scale ? [`- 크기: 가장 긴 변을 ${u.scale.longestMm}mm로 맞췄어요 (${u.scale.at.slice(0, 10)}, 처음 파일의 ${Number(u.scale.factor.toPrecision(4))}배).`] : []),
        `- 쓰는 곳: ${region ? `하우징 부위 '${region}'의 제작 파일` : "아직 부위에 잇지 않았어요"}`,
        `- 들어가는지: ${fit.message}`, `  - ${fit.basis}`,
        ...((g) => g.hollow ? [`- 속: ${HOLLOW_LABEL[g.hollow.kind]}. ${g.hollow.why}`, ...(g.shortage ? [`- 안쪽 공간: ${g.shortage.text}`, `  - ${g.inner!.basis}`] : []), ...(g.split ? [`- 가르는 자리 제안: ${g.split.text}`] : []), ...(g.made ? ["- 서버가 속을 비운 결과:", ...g.made.map((x) => `  - ${x}`)] : []), "- 슬라이서에서 속 비우기:", ...g.slicer.map((x) => `  - ${x}`), `- 달그락이 만드는 것: ${g.kit.text}`] : [`- 속: ${g.unknown.join(" ")}`])(hollowGuide(project, u)),
        ...u.findings.filter((f) => f.severity !== "info").map((f) => `- 검사(${f.severity === "blocked" ? "꼭 고칠 것" : "주의"}): ${f.message}${f.fix ? ` → ${f.fix}` : ""}`),
        ...(u.skipped.length ? [`- 하지 못한 검사: ${u.skipped.join(" / ")}`] : []), ""];
    }) : ["아직 올린 파일이 없어요.", ""]),
    ...(waiting.length ? ["## 원작에서 받아 올릴 파일", "", ...waiting.map((f) => `- ${f.name} (${f.format.toUpperCase()}) · ${f.what} · ${f.url ? `받을 주소: ${f.url}` : "받을 주소를 원작에서 확인하지 못했어요"}`), "", "달그락 서버는 원작의 파일을 대신 내려받지 않아요. 위 주소에서 직접 받아 올려 주세요.", ""] : []),
    ...(uploads.some((u) => u.origin) ? ["## 그림에서 만든 외형의 출처", "", ...uploads.filter((u) => u.origin).flatMap((u) => [generatedCredit(u.name, u.origin!), ""])] : []),
    "## 올릴 수 있는 형식", "", ...FORMAT_SUPPORT.map((f) => `- ${f.label}: ${f.does}`), `- ${REFUSED_FORMATS}`, ""
  ].join("\n");
}
