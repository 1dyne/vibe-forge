"use client";
import { useMemo, type ReactNode } from "react";

import type { LocalProject } from "../../lib/project-types";
import { isTalkOf, stepTalks } from "../../lib/build-guide/step-talk";
import { liveTalkOf } from "./live-talk-of";
import BuildPanel from "./build-panel";
import type { TurnNow } from "./live-talk-of";
import { ToCheck, type AskItem } from "./to-check";
import { useBuildGuide, type SendAsk } from "./use-build-guide";

// 만들기 탭에 그대로 끼우는 조각: <BuildTab projectId={project.id} onProject={setProject} />
// revision(프로젝트의 updatedAt)을 주면 달그락이 가이드를 고쳤을 때 다시 읽고, onAsk를 주면 '막혔어요'가 화면의 대화로 간다.
export default function BuildTab({ projectId, onProject, theme, revision, onAsk, live, onTalk, onSkipAll, flash, calibrate, uploadPending, uploaded, codeReady, project, print, watch, top, asks = [] }: { /** 맨 위 한 줄(펌웨어) */ top?: ReactNode; /** 달그락이 맡긴 카드들 */ asks?: AskItem[]; /** 켜짐 확인: 코드를 올린 뒤의 확인 단계에서 볼 것과 보드의 답 */ watch?: (device: { unitId?: string; instance?: string; label?: string }) => ReactNode; /** 출력 단계에 놓는 색별 출력 카드 */ print?: ReactNode; /** 보드에 올린 기록이 있다 */ uploaded?: boolean; /** 올릴 코드가 있다 */ codeReady?: boolean | ((unitId?: string) => boolean); /** 단계 그림(3D)을 지을 설계 */ project?: LocalProject | null; calibrate?: ReactNode; projectId: string; onProject?: (project: LocalProject) => void; theme?: "light" | "dark"; revision?: string | number; onAsk?: SendAsk; /** 대장이 지금 하고 있는 답: 무엇에 답하는지와 지금까지의 글 */ live?: TurnNow | null; /** 대화를 연다 */ onTalk?: () => void; /** 남은 단계를 건너뛰고 써 보기로 */ onSkipAll?: () => void; /** 코드 올리기 카드 */ flash?: ReactNode | ((device: { unitId?: string; instance?: string; label?: string }) => ReactNode); /** 올릴 코드를 아직 한 번도 안 올렸다 */ uploadPending?: boolean }) {
  const guide = useBuildGuide(projectId, { onProject, revision, onAsk });
  // 단계에서 물은 것과 답. 아직 기록되지 않은 물음(보내는 중)도 바로 보인다
  const talks = useMemo(() => {
    const kept = project?.messages ?? [], now = new Date().toISOString();
    const fresh = [live?.user, guide.waiting].filter((t): t is string => !!t && !stepTalks(kept).some((k) => isTalkOf(k, t)));
    return stepTalks([...kept, ...fresh.map((text, i) => ({ id: `sending:${i}`, role: "user" as const, channel: "main" as const, text, createdAt: now }))]);
  }, [project?.messages, live?.user, guide.waiting]);
  const liveTalk = live ? talks.find((t) => isTalkOf(t, live.user)) : undefined, waitingId = guide.waiting ? talks.find((t) => isTalkOf(t, guide.waiting!))?.id ?? null : null;
  // 순서를 읽는 동안에도 화면을 비워 두지 않는다. 못 읽었으면 한 줄과 '다시 시도'
  const row = top || asks.length ? <div className="build-top">{top}<ToCheck items={asks} /></div> : null;
  if (!guide.view) return <>{row}{guide.error
    ? <section className="tab-card" role="alert" aria-label="순서"><p className="tab-error">{guide.error}</p><div className="tab-row"><button type="button" className="tab-primary" onClick={() => void guide.reload()}>다시 시도</button></div></section>
    : <section className="tab-card tab-loading" role="status" aria-label="순서 불러오는 중"><span className="spin" aria-hidden="true" /><p>순서 불러오는 중</p></section>}</>;
  return <BuildPanel view={guide.view} busy={guide.busy} error={guide.error} theme={theme} onNext={guide.next} onLater={guide.later} onStuck={(input) => void guide.stuck(input)} onAsk={guide.ask} onTick={guide.tick} onCheck={guide.check} onPlan={guide.plan} talks={talks} live={live && liveTalk ? liveTalkOf(liveTalk.id, live) : null} waitingId={waitingId} onTalk={onTalk} onUnstuck={guide.unstuck} onRestore={guide.restore} onWay={guide.way} onNames={guide.names} onKeepNumbers={(unitId) => void guide.names(unitId)} onSkipAll={onSkipAll} flash={flash} calibrate={calibrate} uploadPending={uploadPending} uploaded={uploaded} codeReady={codeReady} project={project} print={print} watch={watch} top={top} asks={asks} />;
}
