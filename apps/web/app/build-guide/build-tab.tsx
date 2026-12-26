"use client";
import type { ReactNode } from "react";

import type { LocalProject } from "../../lib/project-types";
import BuildPanel from "./build-panel";
import { useBuildGuide } from "./use-build-guide";

// 만들기 탭에 그대로 끼우는 조각: <BuildTab projectId={project.id} onProject={setProject} />
// revision(프로젝트의 updatedAt)을 주면 달그락이 가이드를 고쳤을 때 다시 읽고, onAsk를 주면 '막혔어요'가 화면의 대화로 간다.
export default function BuildTab({ projectId, onProject, theme, revision, onAsk, onSkipAll, flash, uploadPending, project }: { /** 단계 그림(3D)을 지을 설계 */ project?: LocalProject | null; projectId: string; onProject?: (project: LocalProject) => void; theme?: "light" | "dark"; revision?: string | number; onAsk?: (text: string, photo?: { name: string; dataUrl: string }) => void; /** 남은 단계를 건너뛰고 써 보기로 */ onSkipAll?: () => void; /** 코드 올리기 카드 */ flash?: ReactNode; /** 올릴 코드를 아직 한 번도 안 올렸다 */ uploadPending?: boolean }) {
  const guide = useBuildGuide(projectId, { onProject, revision, onAsk });
  if (!guide.view) return guide.error ? <p className="tab-error" role="alert">{guide.error}</p> : null;
  return <BuildPanel view={guide.view} busy={guide.busy} error={guide.error} theme={theme} onNext={guide.next} onStuck={(input) => void guide.stuck(input)} onUnstuck={guide.unstuck} onSkipAll={onSkipAll} flash={flash} uploadPending={uploadPending} project={project} />;
}
