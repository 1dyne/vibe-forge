"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { BuildView, CurrentView } from "../../lib/build-guide/guide";
import { stepDiagram } from "../../lib/build-guide/diagram";
import { buildScene } from "../../lib/build-guide/scene";
import type { LocalProject } from "../../lib/project-types";
import CurrentStep, { type StuckInput } from "./current-step";
import { IconCheck, IconWrench } from "./icons";
import SessionList from "./session-list";
import TodayOutcome from "./today-outcome";
import s from "./build-guide.module.css";

// 세 조각을 한 화면에 세운 것. 자료를 어디서 받고 어디로 보내는지는 모른다(use-build-guide.ts가 맡는다).
export default function BuildPanel({ view, busy, error, theme, onNext, onStuck, onUnstuck, onSkipAll, flash, calibrate, uploadPending, project }: {
  view: BuildView;
  busy?: boolean;
  error?: string | null;
  /** 넣지 않으면 기기의 밝기 설정을 따른다 */
  theme?: "light" | "dark";
  onNext: (stepId: string) => void;
  onStuck: (input: StuckInput) => void;
  onUnstuck?: (stuckId: string) => void;
  /** 남은 단계를 건너뛰고 써 보기로 간다. 주면 맨 아래에 확인을 거치는 길이 생긴다 */
  onSkipAll?: () => void;
  /** 코드 올리기 카드. 올리는 단계에서는 그 단계 안에, 아니면 목록 아래에 놓는다 */
  flash?: ReactNode;
  /** 보정 카드. 보정 단계에서 그 단계 안에 놓는다 (저울만) */
  calibrate?: ReactNode;
  /** 올릴 코드를 아직 한 번도 안 올렸다: 올리는 단계의 '다음'이 '나중에 올릴게요'가 되고, 다 끝나도 조립 완료로 적지 않는다 */
  uploadPending?: boolean;
  /** 단계 그림(3D)을 지을 설계. 없으면 그림 한 장만 보인다 */
  project?: LocalProject | null;
}) {
  // 코드 카드가 들어가는 단계: 코드 올리기, 리눅스 컴퓨터는 설정 넣기(운영체제를 카드에 넣는 단계는 아니다)
  const atFlash = view.state === "ready" && view.current?.step.kind === "flash" && view.current.step.role !== "os_image";
  const linux = view.state === "ready" && view.sessions.some((x) => x.steps.some((y) => !!y.role));
  const [asking, setAsking] = useState(false);
  // 끝낸 단계 다시 보기: 목록에서 누른 단계를 보기만 하는 카드로 연다
  const [reviewId, setReviewId] = useState<string | null>(null);
  const steps = useMemo(() => (view.state === "ready" ? view.sessions.flatMap((x) => x.steps).sort((a, b) => a.number - b.number) : []), [view]);
  const currentId = view.state === "ready" ? view.current?.step.id ?? null : null;
  useEffect(() => { setReviewId(null); }, [currentId]);
  // 장면은 설계와 단계가 같으면 다시 짓지 않는다(단계를 끝낼 때마다 3D를 새로 만들지 않게)
  const stepsKey = useMemo(() => JSON.stringify(steps.map((x) => [x.id, x.kind, x.connections, x.parts, x.check?.probes, x.check?.how, x.regionId, x.role, x.bread, x.title, x.action, x.lines, x.plug, x.move, x.shapes, x.views])), [steps]);
  const designKey = project ? JSON.stringify([project.id, project.build?.blueprint.components, project.build?.blueprint.nets, project.assembly?.parts, project.assembly?.base, project.scope?.domains, project.housing?.environment.skinContact, project.productForm?.shape, project.productForm?.internals, project.productForm?.features, project.housing?.regions, project.housing?.assemblyOrder, project.buildPlan?.modules.map((m) => m.part), project.unitSetup]) : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const scene = useMemo(() => { try { return project && steps.length ? buildScene(project, steps) : null; } catch { return null; } }, [designKey, stepsKey]);
  const visual = project ? { scene, projectId: project.id, concepts: project.concepts, regions: project.housing?.regions.map((r) => ({ id: r.id, name: r.name })), revision: project.housing?.updatedAt } : null;
  const reviewing = reviewId ? steps.find((x) => x.id === reviewId) ?? null : null;
  const reviewView: CurrentView | null = reviewing && view.state === "ready" ? { step: reviewing, total: steps.length, sessionId: view.sessions.find((x) => x.steps.some((y) => y.id === reviewing.id))?.id ?? "", picture: stepDiagram(reviewing), symptoms: [], stuck: null, next: null } : null;
  if (view.state === "blocked") return <div className={s.root} data-theme={theme} data-build-guide=""><div className={s.blocked} data-code={view.code}><IconWrench size={22} /><span>{view.personLine}</span></div></div>;
  return (
    <div className={s.root} data-theme={theme} data-build-guide="">
      {view.today && <TodayOutcome today={view.today} />}
      {reviewView
        ? <CurrentStep current={reviewView} onNext={() => {}} onStuck={() => {}} visual={visual} review={{ onClose: () => setReviewId(null) }} />
        : view.current && <CurrentStep current={view.current} busy={busy} error={error} onNext={onNext} onStuck={onStuck} onUnstuck={onUnstuck} slot={atFlash ? flash : view.current.step.id === "check:recalibrate" ? calibrate ?? null : null} nextLabel={atFlash && uploadPending && !linux ? "나중에 올릴게요" : undefined} visual={visual} />}
      {view.finished && (uploadPending
        ? <><div className={s.done} data-pending="true" role="status"><IconWrench size={20} />코드 올리기 남음</div>{flash}</>
        : <div className={s.done} role="status"><IconCheck size={20} />조립 완료</div>)}
      <SessionList sessions={view.sessions} currentStepId={view.current?.step.id ?? null} reviewStepId={reviewId} onPick={(id) => setReviewId(id === currentId ? null : id)} />
      {!atFlash && !(view.finished && uploadPending) && flash}
      {onSkipAll && !view.current && view.finished && uploadPending && (
        <div className={s.skip}>
          {asking
            ? <div className={s.skipAsk} role="group" aria-label="건너뛰기 확인"><p>코드를 안 올리면 움직이지 않아요. 그래도 넘어갈까요?</p><div><button type="button" className={s.btn} onClick={() => setAsking(false)}>올릴게요</button><button type="button" className={s.btn} disabled={busy} onClick={() => { setAsking(false); onSkipAll(); }}>나중에 올릴게요</button></div></div>
            : <button type="button" className={s.skipLink} onClick={() => setAsking(true)}>나중에 올릴게요</button>}
        </div>
      )}
      {onSkipAll && view.current && (() => { const left = view.current.total - view.current.step.number + 1; return (
        <div className={s.skip}>
          {asking
            ? <div className={s.skipAsk} role="group" aria-label="건너뛰기 확인"><p>{left}단계가 남았어요. 건너뛸까요?</p><div><button type="button" className={s.btn} onClick={() => setAsking(false)}>계속 만들기</button><button type="button" className={s.btn} disabled={busy} onClick={() => { setAsking(false); onSkipAll(); }}>건너뛰기</button></div></div>
            : <button type="button" className={s.skipLink} onClick={() => setAsking(true)}>이미 다 만들었어요</button>}
        </div>
      ); })()}
    </div>
  );
}
