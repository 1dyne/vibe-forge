"use client";

import type { LocalProject } from "../../lib/project-types";
import BuildPanel from "./build-panel";
import { useBuildGuide } from "./use-build-guide";

// 만들기 탭에 그대로 끼우는 조각: <BuildTab projectId={project.id} onProject={setProject} />
// revision(프로젝트의 updatedAt)을 주면 달그락이 가이드를 고쳤을 때 다시 읽고, onAsk를 주면 '막혔어요'가 화면의 대화로 간다.
export default function BuildTab({ projectId, onProject, theme, revision, onAsk }: { projectId: string; onProject?: (project: LocalProject) => void; theme?: "light" | "dark"; revision?: string | number; onAsk?: (text: string, photo?: { name: string; dataUrl: string }) => void }) {
  const guide = useBuildGuide(projectId, { onProject, revision, onAsk });
  if (!guide.view) return guide.error ? <p className="tab-error" role="alert">{guide.error}</p> : null;
  return <BuildPanel view={guide.view} busy={guide.busy} error={guide.error} theme={theme} onNext={guide.next} onStuck={(input) => void guide.stuck(input)} onUnstuck={guide.unstuck} />;
}
