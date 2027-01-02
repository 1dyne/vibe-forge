"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BuildView, CurrentView } from "../../lib/build-guide/guide";
import { postponeAsk } from "../../lib/build-guide/postpone";
import { stepDiagram } from "../../lib/build-guide/diagram";
import type { ConnectWay } from "../../lib/build-guide/connect-way";
import type { buildScene } from "../../lib/build-guide/scene";
import { isFlashId, deviceOf, flashedAt, flashHeld } from "../../lib/build-guide/devices";
import { groupScene, sceneGroup } from "../../lib/build-guide/device-scene";
import { lastFlash } from "../../lib/firmware-notes";
import type { LocalProject } from "../../lib/project-types";
import { talksFor, type StepTalk } from "../../lib/build-guide/step-talk";
import type { LiveTalk } from "./step-talk";
import type { OnTick } from "./join-table";
import type { OnCheck } from "./check-off";
import type { OnPlan } from "./repeat-card";
import LiveCall from "./live-call";
import BenchDoor from "./bench-door";
import CurrentStep, { type AskInput, type StuckInput } from "./current-step";
import { IconCheck, IconIron, IconWire, IconWrench } from "./icons";
import { CODE_TEXT } from "../../lib/build-guide/code-state";
import { GoodToKnow, MustSee, ToCheck, type AskItem } from "./to-check";
import { BatchHead, PlaceBoard } from "./place-board";
import PlaceNames, { type OnNames } from "./place-names";
import SessionList from "./session-list";
import TodayOutcome from "./today-outcome";
import s from "./build-guide.module.css";

// 세 조각을 한 화면에 세운 것. 자료를 어디서 받고 어디로 보내는지는 모른다(use-build-guide.ts가 맡는다).
/** 코드 올리기의 글은 지금 카드에 있는 단추를 말한다: 코드가 없으면 '코드 만들기', 있으면 올리는 법. 글의 차례는 lib/build-guide/steps.ts flashText */
/** 어댑터를 먼저 뽑으라는 줄이 앞에 있으면(전원이 둘인 회로) 언제나 남긴다 */
export const forNow = <T extends { action: string; lines?: string[]; views?: unknown[]; doneLook: string; mistake: string; tools: string[] }>(step: T, ready: boolean, back = false): T => {
  // 코드가 없으면 '코드 만들기' 줄까지만, 있으면 그 줄만 뺀다(어댑터 뽑기·번호 맞추기 줄은 남는다)
  const all = step.lines?.length ? step.lines : [step.action], at = all.findIndex((l) => l.includes("'코드 만들기'")), make = Math.max(0, at);
  // 달그락이 새로 쓴 글이면 줄을 덜어 내지 않는다
  if (at < 0) return step;
  const lines = (ready ? (all.length > 1 ? all.filter((_, i) => i !== make) : all) : all.slice(0, make + 1)).map((l) => l.replace("같은 카드", "아래 카드"));
  return { ...step, action: lines[0], lines: lines.length > 1 ? lines : undefined, ...(step.views?.length ? { views: step.views.slice(0, make + 1) } : {}), ...(ready ? {} : { tools: [], mistake: back ? "지금 컴퓨터가 없으면 여기까지 해 두고, 컴퓨터가 생기면 이 화면에서 이어서 해요." : "", doneLook: "이 카드에 코드를 올리는 법이 나와요." }) };
};

/** 잇는 방식 고르기: 바로 납땜하거나 브레드보드에서 먼저 꽂아 본다 */
function Way({ way, busy, onWay }: { way: ConnectWay; busy?: boolean; onWay: (way: ConnectWay) => void }) {
  return (
    <div className={s.way} role="group" aria-label="잇는 방식">
      <button type="button" aria-pressed={way === "solder"} disabled={busy} onClick={() => way !== "solder" && onWay("solder")}><IconIron size={17} />바로 납땜</button>
      <button type="button" aria-pressed={way === "breadboard"} disabled={busy} onClick={() => way !== "breadboard" && onWay("breadboard")}><IconWire size={17} />브레드보드 먼저</button>
    </div>
  );
}

export default function BuildPanel({ view, busy, error, theme, onNext, onLater, onStuck, onAsk, onTick, onCheck, onPlan, talks = [], live, waitingId, onTalk, onUnstuck, onSkipAll, onNames, onKeepNumbers, flash: flashCard, calibrate, uploadPending, uploaded: anyUploaded, onRestore, onWay, codeReady: ready, project, print, watch, top, asks = [] }: {
  /** '확인할 것'과 한 줄에 놓는 것(펌웨어 줄) */ top?: ReactNode;
  /** 달그락이 맡긴 카드들. 단계와 같은 일인 것은 여기서 빼고 그 단계 하나로 보인다 */ asks?: AskItem[];
  /** 코드를 올린 뒤의 확인 단계에 놓는 '볼 것 + 보드의 답' */
  watch?: (device: { unitId?: string; instance?: string; label?: string }) => ReactNode;
  /** 잇는 방식을 고른다. 설계도의 연결 방식과 같은 값이다 */
  onWay?: (way: ConnectWay) => void;
  /** 색별 출력 카드. 출력을 거는 단계 안에, 그런 단계가 없는 순서에서는 목록 위에 놓는다 */
  print?: ReactNode;
  view: BuildView;
  busy?: boolean;
  error?: string | null;
  /** 넣지 않으면 기기의 밝기 설정을 따른다 */
  theme?: "light" | "dark";
  onNext: (stepId: string) => void;
  /** 코드 올리기를 나중으로 미룬다(끝난 것으로 적지 않는다) */
  onLater?: (stepId: string) => void;
  /** 보드에 코드를 올린 기록이 있다 */
  uploaded?: boolean;
  /** 올릴 코드가 있다. 장치가 여럿이면 그 장치의 코드가 있는지를 묻는다 */
  codeReady?: boolean | ((unitId?: string) => boolean);
  onStuck: (input: StuckInput) => void;
  onTick?: OnTick;
  /** 체크한 여러 대를 한 번에 확인한다 */ onCheck?: OnCheck;
  /** 되풀이 단계에서 오늘 만들 개수 */ onPlan?: OnPlan;
  /** 종류를 고르지 않고 물어보기 */ onAsk?: (input: AskInput) => Promise<string | false>;
  /** 단계에서 물은 것들과 그 답 */ talks?: StepTalk[]; /** 지금 흘러오는 답 */ live?: LiveTalk | null; /** 아직 못 보낸 물음 */ waitingId?: string | null; /** 대화를 연다 */ onTalk?: () => void;
  onUnstuck?: (stuckId: string) => void;
  /** 대장이 뺀 단계를 되돌린다 */
  onRestore?: (stepId: string) => void;
  /** 번호마다의 자리 이름을 적는다 */ onNames?: OnNames; /** 이름 대신 번호로 둔다 */ onKeepNumbers?: (unitId: string) => void;
  /** 남은 단계를 건너뛰고 써 보기로 간다. 주면 맨 아래에 확인을 거치는 길이 생긴다 */
  onSkipAll?: () => void;
  /** 코드 올리기 카드. 올리는 단계에서는 그 단계 안에, 아니면 목록 아래에 놓는다 */
  flash?: ReactNode | ((device: { unitId?: string; instance?: string; label?: string }) => ReactNode);
  /** 보정 카드. 보정 단계에서 그 단계 안에 놓는다 (저울만) */
  calibrate?: ReactNode;
  /** 올릴 코드를 아직 한 번도 안 올렸다: 올리는 단계의 '다음'이 '나중에 올릴게요'가 되고, 다 끝나도 조립 완료로 적지 않는다 */
  uploadPending?: boolean;
  /** 단계 그림(3D)을 지을 설계. 없으면 그림 한 장만 보인다 */
  project?: LocalProject | null;
}) {
  // 코드 카드가 들어가는 단계: 코드 올리기, 리눅스 컴퓨터는 설정 넣기(운영체제를 카드에 넣는 단계는 아니다)
  const atFlash = view.state === "ready" && view.current?.step.kind === "flash" && view.current.step.role !== "os_image";
  // 끝낸 단계 다시 보기: 목록에서 누른 단계를 보기만 하는 카드로 연다
  const [reviewId, setReviewId] = useState<string | null>(null);
  // 장치가 여럿이면 카드는 지금 단계의 장치 것이다. 장치 단계가 아니면 아직 안 올린 첫 장치의 것을 보인다
  const flashSteps = view.state === "ready" ? view.steps.filter((x) => x.kind === "flash" && x.unit) : [];
  const turn = flashSteps.find((x) => x.id === reviewId) ?? (view.state === "ready" && atFlash ? view.current!.step : /* 방금 올린 것은 답할 때까지 그 카드를 둔다: 기록이 저장되자마자 다음 장치로 바뀌면 결과를 못 본다 */ flashSteps.find((x) => !!project && flashHeld(project, x.id)) ?? flashSteps.find((x) => !project || !flashedAt(project, x.id)) ?? flashSteps[0]);
  const device: { unitId?: string; instance?: string; label?: string } = turn?.unit ? { ...deviceOf(turn.id), label: turn.unit.label.replace(/ · .*$/, "") } : {};
  const uploaded = turn?.unit && project ? flashedAt(project, turn.id) : anyUploaded;
  const codeReady = typeof ready === "function" ? ready(device.unitId) : ready;
  const flash = typeof flashCard === "function" ? flashCard(device) : flashCard;
  // 코드를 올린 뒤의 확인 단계: 볼 것을 글로 먼저, 보드의 답을 그 옆에, 3D 그림은 접어 둔다
  const checking = view.state === "ready" && view.current?.step.kind === "check" && view.current.step.check?.guards.some(isFlashId) ? view.current.step : null, own = checking ? deviceOf(checking.id) : null;
  const answer = checking && watch && project && own!.unitId !== "link" && lastFlash(project, own!.unitId, own!.instance) ? watch({ ...own, label: checking.unit?.label.replace(/ · .*$/, "") }) : null;
  const linux = view.state === "ready" && view.steps.some((y) => !!y.role);
  const [asking, setAsking] = useState(false), [naming, setNaming] = useState(false);
  // 실시간 대화: 단계가 넘어가도 이어지게 단계 카드 밖에 둔다
  const [calling, setCalling] = useState(false);
  const steps = useMemo(() => (view.state === "ready" ? view.steps : []), [view]);
  const currentId = view.state === "ready" ? view.current?.step.id ?? null : null;
  useEffect(() => { setReviewId(null); }, [currentId]);
  // 물어 놓고 다음 단계로 넘어갔으면, 그 답은 넘어온 단계에서 보인다
  const [carried, setCarried] = useState<string | null>(null), open = useRef<string | null>(null);
  useEffect(() => { setCarried(open.current); }, [currentId]);
  const lastTalk = talks.at(-1); useEffect(() => { open.current = lastTalk && !lastTalk.answer ? lastTalk.id : null; });
  // 장면은 설계와 단계가 같으면 다시 짓지 않는다(단계를 끝낼 때마다 3D를 새로 만들지 않게)
  const stepsKey = useMemo(() => JSON.stringify(steps.map((x) => [x.id, x.kind, x.connections, x.parts, x.check?.probes, x.check?.how, x.regionId, x.role, x.bread, x.title, x.action, x.lines, x.plug, x.move, x.shapes, x.views, x.horn, x.groups, x.tools])), [steps]);
  const designKey = project ? JSON.stringify([project.id, project.build?.blueprint.components, project.build?.blueprint.nets, project.build?.blueprint.units?.map((u) => u.refs), project.assembly?.parts, project.assembly?.base, project.scope?.domains, project.housing?.environment.skinContact, project.productForm?.shape, project.productForm?.internals, project.productForm?.features, project.housing?.regions, project.housing?.assemblyOrder, project.buildPlan?.modules.map((m) => m.part), project.unitSetup]) : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sceneOf = useMemo(() => { const made = new Map<string, ReturnType<typeof buildScene> | null>(); return (id?: string) => { const unit = steps.find((x) => x.id === id)?.unit, key = sceneGroup(unit); if (!made.has(key)) made.set(key, project && steps.length ? groupScene(project, steps, unit) : null); return made.get(key)!; }; }, [designKey, stepsKey]);
  const visualFor = (id?: string) => project ? { scene: sceneOf(id), projectId: project.id, concepts: project.concepts, regions: project.housing?.regions.map((r) => ({ id: r.id, name: r.name })), revision: project.housing?.updatedAt, own: project.bodyDesign ? project : null, design: project } : null;
  // 3D 작업대: 보고 있는 단계의 책상을 크게 연다
  const doorId = reviewId ?? currentId ?? steps.at(-1)?.id ?? null, doorScene = doorId ? sceneOf(doorId) : null;
  const door = project && doorScene?.kit && doorScene.alt && Object.keys(doorScene.alt.index).length > 0 ? <BenchDoor bench={doorScene.alt} stepId={doorId!} project={project} /> : null;
  const reviewing = reviewId ? steps.find((x) => x.id === reviewId) ?? null : null;
  const reviewView: CurrentView | null = reviewing && view.state === "ready" ? { step: reviewing.kind === "flash" && reviewing.status !== "done" ? forNow(reviewing, !!codeReady, true) : reviewing, total: steps.length, sessionId: view.sessions.find((x) => x.steps.some((y) => y.id === reviewing.id))?.id ?? "", picture: stepDiagram(reviewing), symptoms: [], stuck: null, next: null } : null;
  // 코드 올리기 단계의 단추: 올렸으면 '다음', 처음이면 '나중에 올릴게요'(미루기), 미룬 뒤 돌아왔으면 단추가 없다(카드의 '올리기'·'올렸어요'가 올린 기록을 남기고, 그러면 다음 단계로 간다)
  // 몸체를 닫기 전에 미루면 회로가 되는지 모른 채 닫게 된다: 한 번 더 묻는다
  const [later, setLater] = useState<string | null>(null);
  useEffect(() => { setLater(null); }, [currentId]);
  // 빼 둔 전원 선이 있으면 다시 꽂고 넘어간다: 그대로 두면 다음에 켤 때 보드가 안 켜진다
  const laterAsk = [postponeAsk(steps.filter((x) => x.status === "todo")), atFlash && view.current!.step.usbFeed?.way === "apart" ? `미루면 빼 둔 빨간 선을 '${view.current!.step.lines?.map((l) => /'([^']+)'에 꽂은 빨간 선/.exec(l)?.[1]).find(Boolean) ?? "VIN"}'에 다시 꽂아요.` : null].filter(Boolean).join(" ") || null;
  // 아직 납땜하기 전이면 맨 위에서 고르고, 그 뒤에는 목록 앞으로 내려간다
  const wayFirst = view.state === "ready" && !!view.current && !steps.some((x) => x.kind === "solder" && x.status === "done");
  const way = view.state === "ready" && view.way && onWay && !view.finished ? <Way way={view.way} busy={busy} onWay={onWay} /> : null;
  const uploading = atFlash && !linux && !uploaded, resumed = view.state === "ready" && !!view.postponed && uploading;
  // 지금 단계가 맨 위다. 이름 묻기와 맡긴 카드는 한 줄로 접고, 단계와 같은 일인 카드는 그 단계에만 보인다
  const linked = view.state === "ready" ? view.cards ?? {} : {}, forms = view.state === "ready" && onNames ? (view.names ?? []).filter((f) => f.ask) : [], toCheck: AskItem[] = [...asks.filter((x) => !linked[x.id]), ...forms.map((f): AskItem => ({ id: `names:${f.unitId}`, title: `${f.unitName} 자리 이름`, node: <PlaceNames key={`${f.unitId}:${f.rows.map((r) => r.name).join()}`} form={f} busy={busy} onSave={onNames!} onKeep={onKeepNumbers} /> }))];
  const row = top || toCheck.length ? <div className="build-top">{top}<ToCheck items={toCheck} /></div> : null;
  if (view.state === "blocked") return <div className={s.root} data-theme={theme} data-build-guide="">{row}<div className={s.blocked} data-code={view.code}><IconWrench size={22} /><span>{view.personLine}</span></div></div>;
  return (
    <div className={s.root} data-theme={theme} data-build-guide="">
      {calling && onAsk && view.current && <LiveCall step={view.current.step} talks={talks} live={live} waitingId={waitingId} onAsk={onAsk} onClose={() => setCalling(false)} />}
      {row}
      {view.today ? <TodayOutcome today={view.today} door={door} /> : door}
      <MustSee found={view.found} busy={busy} onRestore={onRestore} />
      {way && wayFirst && way}
      {onNames && naming && (view.names ?? []).filter((f) => !f.ask).map((f) => <PlaceNames key={`${f.unitId}:${f.ask}:${f.rows.map((r) => r.name).join()}`} form={f} busy={busy} onSave={onNames} onKeep={onKeepNumbers} onClose={f.ask ? undefined : () => setNaming(false)} />)}
      {/* 단계와 같은 일인 맡긴 카드를 부르면 이 자리로 온다 */}
      {Object.keys(linked).map((id) => <i key={id} data-call={`ask:${id}`} hidden={false} />)}
      {!reviewView && view.batch && <BatchHead batch={view.batch} listed={!!view.current?.step.repeat || !!view.current?.step.turnOn} />}
      {reviewView
        ? <CurrentStep current={reviewView} onNext={() => {}} onStuck={() => {}} visual={visualFor(reviewView.step.id)} review={{ onClose: () => setReviewId(null) }} />
        : view.current && <CurrentStep current={atFlash && !linux && flash ? { ...view.current, step: forNow(view.current.step, !!codeReady, resumed) } : view.current} busy={busy} error={error} onNext={uploading && !resumed && onLater ? (id) => (laterAsk ? setLater(id) : onLater(id)) : onNext} noNext={resumed} onStuck={onStuck} onAsk={onAsk} onCall={onAsk && !calling ? () => setCalling(true) : undefined} onTick={onTick} onCheck={onCheck} onPlan={onPlan} talk={{ talks: talksFor(talks, view.current.step.id, carried), live, waitingId, onTalk }} onUnstuck={onUnstuck} ask={later && onLater ? <div className={s.skipAsk} role="alertdialog" aria-label="나중에 올리기 확인"><p>{laterAsk}</p><div><button type="button" className={`${s.btn} ${s.primary}`} onClick={() => setLater(null)}>지금 올릴게요</button><button type="button" className={s.btn} disabled={busy} onClick={() => { const id = later; setLater(null); onLater(id); }}>그래도 미루기</button></div></div> : null} slotFirst={(atFlash && !linux && !!flash) || !!answer} foldPicture={!!answer} slot={answer ?? (atFlash ? flash : view.current.step.id === "check:recalibrate" ? calibrate ?? null : view.current.step.kind === "print_start" ? print ?? null : null)} nextLabel={uploading && (onLater || uploadPending) ? "나중에 올릴게요" : undefined} visual={visualFor(view.current.step.id)} handed={Object.values(linked).includes(view.current.step.id)} />}
      {view.finished && (uploadPending
        ? <><div className={s.done} data-pending="true" role="status"><IconWrench size={20} />코드 올리기 남음</div>{flash}</>
        : <div className={s.done} role="status"><IconCheck size={20} />조립 완료</div>)}
      {print && !view.finished && !steps.some((x) => x.kind === "print_start") && print}
      {way && !wayFirst && way}
      {/* 코드 올리기는 긴 목록 위에 둔다: 목록 아래에 있으면 어느 장치의 것인지, 어디서 올리는지 찾지 못했다 */}
      {(!atFlash || reviewing?.kind === "flash") && !linux && !(view.finished && uploadPending) && flash}
      {!linux && project && flashSteps.length > 1 && <label className="upload-pick"><span>올릴 장치</span><select value={turn?.id ?? ""} onChange={(e) => setReviewId(e.target.value === currentId ? null : e.target.value)}>{flashSteps.map((x) => <option key={x.id} value={x.id}>{x.unit!.label.replace(/ · .*$/, "")}{x.unit!.no ? ` (${x.unit!.no})` : ""}{x.code ? ` · ${CODE_TEXT[x.code]}` : ""}</option>)}</select></label>}
      {view.places && <PlaceBoard rows={view.places} openId={reviewId ?? currentId} onOpen={(id) => setReviewId(id === currentId ? null : id)} onName={onNames && view.names?.length && !view.names.some((f) => f.ask) && !naming ? () => setNaming(true) : undefined} />}
      <SessionList sessions={view.sessions} currentStepId={view.current?.step.id ?? null} reviewStepId={reviewId} onPick={(id) => setReviewId(id === currentId ? null : id)} />
      <GoodToKnow found={view.found} busy={busy} onRestore={onRestore} />
      {onSkipAll && !view.current && view.finished && uploadPending && (
        <div className={s.skip}>
          {asking
            ? <div className={s.skipAsk} role="group" aria-label="건너뛰기 확인"><p>코드를 안 올리면 움직이지 않아요. 그래도 넘어갈까요?</p><div><button type="button" className={s.btn} onClick={() => setAsking(false)}>올릴게요</button><button type="button" className={s.btn} disabled={busy} onClick={() => { setAsking(false); onSkipAll(); }}>나중에 올릴게요</button></div></div>
            : <button type="button" className={s.skipLink} onClick={() => setAsking(true)}>나중에 올릴게요</button>}
        </div>
      )}
      {onSkipAll && view.current && (() => { const left = steps.length - (view.today?.done ?? 0); return (
        <div className={s.skip}>
          {asking
            ? <div className={s.skipAsk} role="group" aria-label="건너뛰기 확인"><p>{left}단계가 남았어요. 건너뛸까요?</p><div><button type="button" className={s.btn} onClick={() => setAsking(false)}>계속 만들기</button><button type="button" className={s.btn} disabled={busy} onClick={() => { setAsking(false); onSkipAll(); }}>건너뛰기</button></div></div>
            : <button type="button" className={s.skipLink} onClick={() => setAsking(true)}>이미 다 만들었어요</button>}
        </div>
      ); })()}
    </div>
  );
}
