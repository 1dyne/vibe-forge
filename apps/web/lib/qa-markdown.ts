import type { LocalProject } from "./project-types";
import { qaOf, qaProgress, QA_AREA_LABEL, QA_ISSUE_KIND_LABEL, rangeText } from "./qa";
import { releaseOf } from "./release";

// 작업대 "써 보기 기록" 탭의 내려받기 본문. 화면(app/qa-view.tsx)과 같은 내용을 글로.
const STATUS = { pass: "통과", fail: "실패", skipped: "건너뜀" } as const;
const SEVERITY = { must: "고치지 않으면 못 써요", should: "고치면 좋아요", nice: "여유 있을 때" } as const;
const ISSUE_STATUS = { open: "열림", fixed: "고침", wontfix: "고치지 않기로 함" } as const;

export function qaMarkdown(project: LocalProject): string {
  const qa = qaOf(project);
  const release = releaseOf(project);
  const p = qaProgress(qa);
  const head = `# ${project.name} · 써 보기 기록\n\nv${release.current} · ${release.status === "complete" ? "완성" : "만드는 중"}`;
  const items = !qa.enabled ? "QA 체크리스트가 꺼져 있어요." : `${p.total}개 중 통과 ${p.pass} · 실패 ${p.fail} · 건너뜀 ${p.skipped} · 남음 ${p.unanswered}\n\n${qa.items.map((i) => `- [${i.result ? (i.result.status === "pass" ? "x" : i.result.status === "fail" ? "!" : "-") : " "}] (${QA_AREA_LABEL[i.area]}) ${i.title}\n  할 일: ${i.how}\n  정상이면: ${i.expect}${i.measure ? `\n  잴 것: ${i.measure.what} · 기준 ${rangeText(i.measure)}` : ""}${i.result ? `\n  결과: ${STATUS[i.result.status]}${i.result.value != null ? ` ${i.result.value}${i.measure?.unit ?? ""}` : ""}${i.result.note ? ` · ${i.result.note}` : ""}` : ""}`).join("\n")}`;
  const issues = qa.issues.length ? qa.issues.map((x) => `- [${ISSUE_STATUS[x.status]}] ${x.title} (${QA_ISSUE_KIND_LABEL[x.kind]}, ${SEVERITY[x.severity]}, v${x.foundInVersion}에서 발견)\n  ${x.detail}${x.resolution ? `\n  어떻게: ${x.resolution}` : ""}`).join("\n") : "적힌 문제가 없어요.";
  const history = release.history.length ? release.history.map((h) => `- v${h.version} 완성 ${h.completedAt.slice(0, 10)}${h.note ? ` · “${h.note}”` : ""} · 열린 문제 ${h.openIssues.length}개`).join("\n") : "아직 완성한 버전이 없어요.";
  return `${head}\n\n## 체크리스트\n\n${items}\n\n## 문제\n\n${issues}\n\n## 버전\n\n${history}\n`;
}
