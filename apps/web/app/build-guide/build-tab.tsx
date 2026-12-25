"use client";

import type { LocalProject } from "../../lib/project-types";
import BuildPanel from "./build-panel";
import { useBuildGuide } from "./use-build-guide";

// 만들기 탭에 그대로 끼우는 조각: <BuildTab projectId={project.id} onProject={setProject} />
export default function BuildTab({ projectId, onProject, theme }: { projectId: string; onProject?: (project: LocalProject) => void; theme?: "light" | "dark" }) {
  const guide = useBuildGuide(projectId, { onProject });
  if (!guide.view) return null;
  return <BuildPanel view={guide.view} busy={guide.busy} error={guide.error} theme={theme} onNext={guide.next} onStuck={(input) => void guide.stuck(input)} onUnstuck={guide.unstuck} />;
}
