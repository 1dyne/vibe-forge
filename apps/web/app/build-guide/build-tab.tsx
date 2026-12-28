"use client";
import type { ReactNode } from "react";

import type { LocalProject } from "../../lib/project-types";
import BuildPanel from "./build-panel";
import { useBuildGuide } from "./use-build-guide";

// 만들기 탭에 그대로 끼우는 조각: <BuildTab projectId={project.id} onProject={setProject} />
// revision(프로젝트의 updatedAt)을 주면 달그락이 가이드를 고쳤을 때 다시 읽고, onAsk를 주면 '막혔어요'가 화면의 대화로 간다.
export default function BuildTab({ projectId, onProject, theme, revision, onAsk, onSkipAll, flash, calibrate, uploadPending, uploaded, codeReady, project, print, watch }: { /** 켜짐 확인: 코드를 올린 뒤의 확인 단계에서 볼 것과 보드의 답 */ watch?: (device: { unitId?: string; instance?: string; label?: string }) => ReactNode; /** 출력 단계에 놓는 색별 출력 카드 */ print?: ReactNode; /** 보드에 올린 기록이 있다 */ uploaded?: boolean; /** 올릴 코드가 있다 */ codeReady?: boolean | ((unitId?: string) => boolean); /** 단계 그림(3D)을 지을 설계 */ project?: LocalProject | null; calibrate?: ReactNode; projectId: string; onProject?: (project: LocalProject) => void; theme?: "light" | "dark"; revision?: string | number; onAsk?: (text: string, photo?: { name: string; dataUrl: string }) => void; /** 남은 단계를 건너뛰고 써 보기로 */ onSkipAll?: () => void; /** 코드 올리기 카드 */ flash?: ReactNode | ((device: { unitId?: string; instance?: string; label?: string }) => ReactNode); /** 올릴 코드를 아직 한 번도 안 올렸다 */ uploadPending?: boolean }) {
  const guide = useBuildGuide(projectId, { onProject, revision, onAsk });
  // 순서를 읽는 동안에도 화면을 비워 두지 않는다. 못 읽었으면 한 줄과 '다시 시도'
  if (!guide.view) return guide.error
    ? <section className="tab-card" role="alert" aria-label="순서"><p className="tab-error">{guide.error}</p><div className="tab-row"><button type="button" className="tab-primary" onClick={() => void guide.reload()}>다시 시도</button></div></section>
    : <section className="tab-card tab-loading" role="status" aria-label="순서 불러오는 중"><span className="spin" aria-hidden="true" /><p>순서 불러오는 중</p></section>;
  return <BuildPanel view={guide.view} busy={guide.busy} error={guide.error} theme={theme} onNext={guide.next} onLater={guide.later} onStuck={(input) => void guide.stuck(input)} onUnstuck={guide.unstuck} onRestore={guide.restore} onWay={guide.way} onSkipAll={onSkipAll} flash={flash} calibrate={calibrate} uploadPending={uploadPending} uploaded={uploaded} codeReady={codeReady} project={project} print={print} watch={watch} />;
}
