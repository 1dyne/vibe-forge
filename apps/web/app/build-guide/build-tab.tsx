"use client";
import { useMemo, type ReactNode } from "react";
import { buildKit } from "../../lib/bench/from-build";

import type { LocalProject } from "../../lib/project-types";
import BuildPanel from "./build-panel";
import { useBuildGuide } from "./use-build-guide";

// 만들기 탭에 그대로 끼우는 조각: <BuildTab projectId={project.id} onProject={setProject} />
// revision(프로젝트의 updatedAt)을 주면 달그락이 가이드를 고쳤을 때 다시 읽고, onAsk를 주면 '막혔어요'가 화면의 대화로 간다.
export default function BuildTab({ project, projectId, onProject, theme, revision, onAsk, onSkipAll, flash, uploadPending }: { /** 주면 단계 그림을 3D로 보인다(부품 자리와 몸체 도형을 이 프로젝트에서 읽는다) */ project?: LocalProject; projectId: string; onProject?: (project: LocalProject) => void; theme?: "light" | "dark"; revision?: string | number; onAsk?: (text: string, photo?: { name: string; dataUrl: string }) => void; /** 남은 단계를 건너뛰고 써 보기로 */ onSkipAll?: () => void; /** 코드 올리기 카드 */ flash?: ReactNode; /** 올릴 코드를 아직 한 번도 안 올렸다 */ uploadPending?: boolean }) {
  const guide = useBuildGuide(projectId, { onProject, revision, onAsk });
  const view = guide.view;
  // 3D 단계 그림: 모든 단계를 번호 순으로 한 벌의 장면으로 만든다. 단계가 넘어가도 장면은 그대로 두고 그 단계의 동작만 보인다
  const steps = useMemo(() => (view?.state === "ready" ? view.sessions.flatMap((s) => s.steps).sort((a, b) => a.number - b.number) : []), [view]);
  const stepsKey = steps.map((s) => s.id).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const bench = useMemo(() => (project && steps.length ? buildKit(project, steps) : null), [stepsKey, project?.assembly, project?.build, project?.housing, project?.productForm]);
  if (!guide.view) return guide.error ? <p className="tab-error" role="alert">{guide.error}</p> : null;
  return <BuildPanel bench={bench} view={guide.view} busy={guide.busy} error={guide.error} theme={theme} onNext={guide.next} onStuck={(input) => void guide.stuck(input)} onUnstuck={guide.unstuck} onSkipAll={onSkipAll} flash={flash} uploadPending={uploadPending} />;
}
