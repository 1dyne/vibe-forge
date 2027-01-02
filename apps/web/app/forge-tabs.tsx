"use client";
import { BodyShapeView } from "./body-shape-view";
import { bodyLooks, hasPrinted } from "../lib/filament/filament";
import { twoBodies } from "../lib/body/plan";
import { printWay } from "../lib/print-way";
import FilamentCard, { ColorPrint } from "./filament/filament-card";
import { designFixes, fixText, showFixes, startAsIs } from "../lib/design-fixes";
import { printPieces } from "../lib/housing-body";
import { wornConcept } from "../lib/wear-check";
import { conceptCables } from "../lib/wear-band";
import { outerSize } from "../lib/shape/record";
import { chiefDecisions } from "../lib/chief-decisions";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { carriedRefs } from "../lib/carry-over";
import { ver } from "../lib/josa";
import type { LocalProject } from "../lib/project-types";
import { shopSearch } from "../lib/cart-shops";
import { handsOnLabel, projectNumbers, stepsLabel } from "../lib/project-numbers";
import { TAB_NAME, buildClosedWhy, emptyNext, TAB_ORDER, imagineState, costLine, costText, kitTools, needsSolder, prepareState, printInfo, productSize, sizeAssumed, waitingForApproval, waitingForChange, uploadPending, shopGroups, shopsLeft, sizeLike, waitingGroups, PRINT_LABEL, type Primary, type ShopLine, type TabId } from "../lib/forge-tabs";
import { deliveryLabel, partsList, sameParts } from "../lib/parts-list";
import { blockingChecks } from "../lib/build-pipeline";
import { fabricationBlockers } from "../lib/housing-fit";
import { unackedRisks } from "../lib/safety";
import { boardOf, viewBoard } from "../lib/board";
import { issueLine, qaNeeds, qaOf, qaProgress, rangeText, type QaItem } from "../lib/qa";
import { closedUnbuilt, completeLabel, isComplete, releaseOf, triedEnough } from "../lib/release";
import { CONCEPT_ITEM_ID } from "../lib/concept";
import type { JoEntry } from "../lib/jo-chat";
import { durationText } from "../lib/shape/print-estimate";
import { WIRING_HOW } from "../lib/carry-over";
import { POWER_CARD } from "../lib/power-switch";
import { SPEC_CARD, SW_CARDS, WAY_CARD } from "../lib/sw-brief";
import { SwAsk } from "./sw-spec";
import BuildTab from "./build-guide/build-tab";
import { isWearable } from "../lib/scope";
import { oneName } from "../lib/build-guide/finish";
import CalibrateCard from "./calibrate-card";
import { hasScale } from "../lib/device/calibrate";
import CardPrompt from "./card-prompt";
import LeftFixes from "./left-fixes";
import NeedsCard from "./needs-card";
import PcbCard from "./pcb-card";
import JoCartCard from "./jo-cart-card";
import { MockupView } from "./mockup-view";
import DeviceFirmware, { codeThere } from "./device-firmware";
import FirmwareShelf, { FirmwareBar } from "./firmware-shelf";
import { firmwareRows, firmwareSummary } from "../lib/firmware-devices";
import { BoardAnswer } from "./upload-card";
import { WordHints, type AskItem } from "./build-guide/to-check";
import { wordHints } from "../lib/build-guide/see-words";
import { ConceptStage, LookStage } from "./concept-view";
import { productConcept, wholeLook } from "../lib/concept";
import { perDevice } from "../lib/build-guide/devices";
import { rename } from "../lib/polite";
import { HELPER_NAME, wantsHelper } from "../lib/linux-device";
import { codeUploaded } from "../lib/build-guide/postpone";
import { unitsOf } from "../lib/units";
import { unitCodeReady } from "../lib/firmware-shared";
import { bedLine, type ShapeData, type ShapeState } from "./use-shape";
import { IconAddCircle, IconBuild, IconCalendar, IconChat, IconCheck, IconChevron, IconClock, IconClose, IconCube, IconDetail, IconFlag, IconHand, IconImagine, IconNext, IconPlug, IconPrepare, IconPrinter, IconRuler, IconSeed, IconStuck, IconSwap, IconThumb, IconTry, IconUndo, IconWarn, IconWon } from "./icons";

// 네 탭의 화면. 탭마다 지금 할 것 하나와 주 버튼 하나만 둔다.
// 달그락이 만든 문서(회로·설계도·검사·파일)는 여기에 펼치지 않고 자세히 보기(작업대)로 보낸다.
// 글은 짧은 명사로, 그림으로 되는 것은 그림으로 둔다.

const TAB_ICON: Record<TabId, (p: { size?: number }) => ReactNode> = { imagine: (p) => <IconImagine {...p} />, prepare: (p) => <IconPrepare {...p} />, build: (p) => <IconBuild {...p} />, try: (p) => <IconTry {...p} /> };
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const dday = (date: string) => { const d = Math.ceil((new Date(`${date}T00:00:00`).getTime() - Date.now()) / 86_400_000); return d > 0 ? `D-${d}` : d === 0 ? "오늘" : `${-d}일 지남`; };

/** 그림으로 된 탭 줄. 지금 보고 있는 탭만 이름을 함께 보인다. 지금 탭을 다시 누르면 그 탭의 맨 위로 간다 */
export function TabBar({ tab, now, onTab, resting }: { /** 좁은 화면에서 대화를 보는 중: 지금 탭은 돌아갈 자리로만 연하게 표시한다 */ resting?: boolean; tab: TabId; /** 지금 사람이 있어야 할 탭 */ now: TabId; onTab: (tab: TabId) => void }) {
  return <nav className="tab-bar" role="tablist" aria-label="단계">
    {TAB_ORDER.map((t) => <button key={t} type="button" role="tab" aria-selected={t === tab} aria-label={TAB_NAME[t]} title={TAB_NAME[t]}
      className={(t === tab ? resting ? "is-on is-rest" : "is-on" : "") + (t === now ? " is-now" : "") + (TAB_ORDER.indexOf(t) < TAB_ORDER.indexOf(now) ? " is-done" : "")} onClick={() => onTab(t)}>{TAB_ICON[t]({ size: 21 })}{t === tab && <span aria-hidden="true">{TAB_NAME[t]}</span>}</button>)}
  </nav>;
}
/** 탭의 그림 하나 */
export function TabGlyph({ tab, size }: { tab: TabId; size?: number }) { return <>{TAB_ICON[tab]({ size })}</>; }

/** 지금 탭의 이름과 어디까지 왔는지 한 줄 */
export function TabHead({ tab, line, onClose }: { tab: TabId; line: string; /** 이 화면을 접고 대화를 넓게 본다 */ onClose?: () => void }) {
  return <header className="tab-head"><h2>{TAB_NAME[tab]}</h2><p>{line}</p>{onClose && <button type="button" className="tab-close" aria-label={`${TAB_NAME[tab]} 접기`} title={`접기 · 위의 ${TAB_NAME[tab]} 그림을 누르면 다시 열려요`} onClick={onClose}><IconClose /></button>}</header>;
}

/** 탭 아래의 주 버튼 한 개 */
export function PrimaryButton({ primary, busy, onClick, cost, onPlan }: { primary: Primary; busy: boolean; onClick: () => void; /** 누르기 전에 보이는 예상 비용 한 줄(lib/turn-cost.ts). 잔액이 모자라면 short */ cost?: { line: string; short: boolean } | null; /** 잔액이 모자랄 때 갈 곳(요금) */ onPlan?: () => void }) {
  const short = !primary.disabled && !!cost?.short;
  return <>
    {(primary.disabled || primary.act === "resume") && primary.why && <p className="primary-why" role="note">{primary.why}</p>}
    {!primary.disabled && cost && <p className={"primary-why primary-cost" + (short ? " is-short" : "")} role="note" data-cost={short ? "short" : "ok"}>{cost.line}</p>}
    {short && onPlan
      ? <button type="button" className="tab-primary" data-call="primary" onClick={onPlan}>요금 보기</button>
      : <button type="button" className={"tab-primary" + (primary.quiet ? " is-quiet" : "")} data-call="primary" disabled={busy || primary.disabled || short} onClick={onClick}>{primary.label}</button>}
  </>;
}

function Empty({ icon, text, go }: { icon: ReactNode; text: string; /** 지금 할 일이 있는 탭으로 가는 단추 하나 */ go?: { label: string; onClick: () => void } }) {
  return <div className="tab-empty">{icon}<p>{text}</p>{go && <button type="button" className="tab-button" data-empty-go onClick={go.onClick}>{go.label}<IconNext size={15} /></button>}</div>;
}
/** 아직 열리지 않은 탭: 언제 열리는지 한 줄과 지금 갈 곳 하나 */
function NotYet({ project, tab, onTab }: { project: LocalProject; tab: Exclude<TabId, "imagine">; onTab?: (tab: TabId) => void }) {
  const next = emptyNext(project, tab);
  return <Empty icon={TAB_ICON[tab]({ size: 30 })} text={next.text} go={onTab && next.to !== tab ? { label: `${TAB_NAME[next.to]}로`, onClick: () => onTab(next.to) } : undefined} />;
}

/** 달그락이 사람에게 넘긴 질문·부탁(작업 카드의 내 차례). 방을 돌아다니지 않고 여기서 답한다. 여러 장이면 한 장씩 쌓인다 */
export function AskCard({ project, busy, onBoard, only, fold }: { /** 이 카드들은 한 줄로 접어 둔다 (만들기: 지금 하는 납땜 단계를 첫 화면에서 밀어내지 않게). 답하기 전까지 줄은 남는다 */ fold?: string[]; /** 이 카드들만 보인다 (준비하기: 살 것이 달라지는 전원 끄는 법, 부품을 기다리는 동안 만드는 앱) */ only?: string[]; project: LocalProject; busy: boolean; onBoard: (body: Record<string, unknown>) => Promise<unknown> | void }) {
  const cards = viewBoard(boardOf(project)).cards.filter((c) => c.active && c.turn === "person" && (!only || only.includes(c.id)));
  if (!cards.length) return null;
  // 앱 맡기기와 명세서 확인은 저마다의 칸이 있다 (app/sw-spec.tsx)
  const body = (card: (typeof cards)[number]) => <>{card.ask && <p>{card.ask}</p>}{SW_CARDS.has(card.id) ? <SwAsk project={project} cardId={card.id} busy={busy} onSend={async (act) => (await onBoard(act) as string | null | undefined) ?? null} /> : <CardPrompt card={card} busy={busy} onAnswer={(answer) => onBoard({ action: "answer", ...answer })} />}</>;
  return <>{cards.map((card) => fold?.includes(card.id) ? <details key={card.id} className="tab-card ask-card ask-fold" aria-label={card.title} data-call={`ask:${card.id}`}><summary><IconStuck size={18} /><b>{card.title}</b><IconNext size={15} /></summary>{body(card)}</details> : <section key={card.id} className="tab-card ask-card" aria-label={card.title} data-call={`ask:${card.id}`}><header><IconStuck size={18} /><b>{card.title}</b></header>{body(card)}</section>)}</>;
}

/** 만들기의 '확인할 것'에 넣는 카드들: 하나가 한 줄이고, 누르면 그 자리에서 답한다. 낯선 글씨에는 풀이를 붙인다 */
export function askItems({ project, busy, onBoard }: { project: LocalProject; busy: boolean; onBoard: (body: Record<string, unknown>) => Promise<unknown> | void }): AskItem[] {
  const words = (card: { title: string; ask?: string; prompt?: { kind: string; options?: Array<{ label: string; effect?: string }> } }) => [card.title, card.ask, ...(card.prompt?.options ?? []).flatMap((o) => [o.label, o.effect])].filter(Boolean).join(" ");
  return viewBoard(boardOf(project)).cards.filter((c) => c.active && c.turn === "person").map((card) => ({ id: card.id, title: card.title, node: <details className="tab-card ask-card ask-fold" aria-label={card.title} data-call={`ask:${card.id}`}>
    <summary><IconStuck size={18} /><b>{card.title}</b><IconNext size={15} /></summary>
    {card.ask && <p>{card.ask}</p>}<WordHints hints={wordHints(project, words(card))} />
    {SW_CARDS.has(card.id) ? <SwAsk project={project} cardId={card.id} busy={busy} onSend={async (act) => (await onBoard(act) as string | null | undefined) ?? null} /> : <CardPrompt card={card} busy={busy} onAnswer={(answer) => onBoard({ action: "answer", ...answer })} />}
  </details> }));
}

// ── 상상하기 ────────────────────────────────────────────────────────────────
/** 대장이 직접 만든 모양이 있으면 뽑을 조각을 먼저 보인다. 스케치나 전체 모습이 따로 있으면 바꿔 본다 */
function MockupSlot(props: { project: LocalProject; shape: ShapeState; onDetail: (itemId?: string) => void; onFix?: (text: string) => void }) {
  const { project } = props, [other, setOther] = useState(false), more = !!(project.concepts?.length || project.shapeRecord || project.preciseMockup);
  // 부름(3D 확인)이 닿는 자리: 어떤 그림이 놓이든 이름은 하나다
  if (!project.bodyDesign) return <div data-call="mockup"><FormSlot {...props} /></div>;
  return <div data-call="mockup">
    {more && <div className="mock-switch" role="tablist" aria-label="3D 보기"><button type="button" role="tab" aria-selected={!other} onClick={() => setOther(false)}>뽑을 조각</button><button type="button" role="tab" aria-selected={other} onClick={() => setOther(true)}>스케치</button></div>}
    {other && more ? <FormSlot {...props} /> : <BodyShapeView project={project} onFix={props.onFix} />}
  </div>;
}
/** 3D 목업 자리. 외형 기록이 있으면 목업(app/mockup-view.tsx), 없으면 스케치 그림이나 빈 자리 */
function FormSlot({ project, shape, onDetail }: { project: LocalProject; shape: ShapeState; onDetail: (itemId?: string) => void }) {
  const concepts = project.concepts ?? [];
  const liveConcept = [...concepts].reverse().find((c) => c.kind === "live" && c.html);
  const live = useMemo(() => liveConcept?.html ? { title: liveConcept.title, html: liveConcept.html } : null, [liveConcept?.id, liveConcept?.html]); // eslint-disable-line react-hooks/exhaustive-deps
  const pieces = useMemo(() => (project.productForm?.partsOnly || project.shapeRecord ? [] : printPieces(project).map((p) => p.name)), [project]);
  const sketch = [...concepts].reverse().find((c) => c.kind === "image" && c.image);
  const data = shape.data, looks = useMemo(() => (data?.record ? bodyLooks(project, data.record.bodies, data.facts) : undefined), [project, data]);
  // 물건의 생김새를 그린 스케치가 설계 3D(겉 상자)보다 자세하면 그것을 먼저 보인다. 둘 다 있으면 '모양 | 치수'로 바꿔 본다
  const product = productConcept(concepts, data?.record ? data.record.bodies.length : shape.failed || !(project.productForm || project.shapeRecord || project.preciseMockup) ? null : 0);
  const look = wholeLook(concepts);
  const [pick, setPick] = useState<"look" | "shape" | "size" | null>(null);
  // 스케치의 '보드(센서·전지·화면)'도 만들기와 같은 이름으로 부른다
  const say = useMemo(() => { const c = project.build?.blueprint.components.find((x) => x.type === "board"), name = c ? project.assembly?.parts.find((p) => p.ref === c.ref)?.label : undefined, one = oneName(project, { board: name }); return (t: string) => (name && /^보드\s*(\(.*\))?$/.test(t.trim()) ? name : one(t)); }, [project]);
  const cables = useMemo(() => (product ? conceptCables(project, product) : []), [project, product]);
  // 완성품의 모습이 맨 앞이다. 기본 도형(배치)과 설계 3D(치수)는 바꿔 본다
  const views = [look && { id: "look" as const, name: "모습" }, product && { id: "shape" as const, name: look ? "배치" : "모양" }, data?.record && { id: "size" as const, name: "치수" }].filter((v) => !!v);
  const view = views.find((v) => v.id === pick)?.id ?? views[0]?.id;
  if (view) return <div data-main-3d={view === "look" ? "look" : view === "shape" ? "concept" : "mockup"}>
    {views.length > 1 && <div className="mock-switch" role="tablist" aria-label="3D 보기">{views.map((v) => <button key={v.id} type="button" role="tab" aria-selected={v.id === view} onClick={() => setPick(v.id)}>{v.name}</button>)}</div>}
    {view === "look" ? <LookStage concept={look!} onDetail={() => onDetail(CONCEPT_ITEM_ID)} />
      : view === "shape" ? <ConceptStage concept={product!} projectId={project.id} say={say} cables={cables} />
      : <MockupView projectId={project.id} looks={looks} className="tab-mock" record={data!.record!} pieces={pieces} source={data!.source} fit={data!.fit ?? undefined} facts={data!.facts} ownBed={data!.ownBed} live={look?.kind === "live" ? null : live} theme="light" />}
  </div>;
  if (!data && !shape.failed && (project.productForm || project.shapeRecord || project.preciseMockup)) return <div className="tab-empty is-loading" aria-busy="true" aria-label="목업 불러오는 중"><IconCube size={30} /></div>;
  if (sketch?.image) return <button type="button" className="mini-mock is-image" aria-label={`${sketch.title} 크게 보기`} onClick={() => onDetail(CONCEPT_ITEM_ID)}><img src={sketch.image.dataUrl} alt={sketch.title} /></button>;
  if (concepts.length) return <button type="button" className="tab-empty is-link" onClick={() => onDetail(CONCEPT_ITEM_ID)}><IconCube size={30} /><p>스케치 보기</p></button>;
  return <Empty icon={<IconCube size={30} />} text="3D 목업" />;
}

/** 이미 만든 기기: 달그락이 적어 둔 부품·배선을 사람이 확인하고 v1로 남긴다. 사람만 누른다 */
function DeclareCard({ project }: { project: LocalProject }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const parts = project.build?.blueprint.components ?? [];
  const unknowns = project.existingDevice?.unknowns ?? [];
  async function declare() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/projects/${project.id}/release`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "declare_built" }) });
      if (r.status === 401) { window.location.assign("/login"); return; }
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.error ?? "반영하지 못했어요. 잠시 뒤 다시 해 주세요.");
      // 이 화면은 프로젝트를 위에서 받는다. 바뀐 상태로 다시 읽는다
      window.location.reload();
    } catch (e) { setError(e instanceof Error ? e.message : "반영하지 못했어요."); setBusy(false); }
  }
  return <section className="tab-card ask-card" aria-label="기기 확인" data-call="declare">
    <header><IconPlug size={18} /><b>기기 확인</b></header>
    <p>부품 {parts.length}개{unknowns.length ? ` · 미확인 ${unknowns.length}` : ""}</p>
    {/* 선 자리를 모르는 부품: 고칠 때 꼭 필요한 것이라 처음에 알린다. 몰라도 막지 않는다 */}
    {(project.existingDevice?.unknownWiring?.length ?? 0) > 0 && <details className="sheet-how"><summary>선 자리 모름 {project.existingDevice!.unknownWiring!.length}개 · 확인 방법</summary><p>{WIRING_HOW}. 몰라도 넘어갈 수 있어요.</p></details>}
    {/* 부품 이름만 보인다. 회로 기록의 번호(U1, AMP1)와 달그락의 긴 메모는 화면에 올리지 않는다 */}
    <ul className="sheet-parts">{parts.map((c) => <li key={c.ref}><span>{c.valueOrModel.replace(/\s*\((추정|가정)\)\s*$/, "")}</span>{/(추정|가정)\)\s*$/.test(c.valueOrModel) && <em>추정</em>}</li>)}</ul>
    {unknowns.length > 0 && <details className="sheet-how"><summary>미확인 {unknowns.length}개 보기</summary><p>{unknowns.join(" · ")}</p></details>}
    <button type="button" className="tab-primary" disabled={busy} onClick={() => void declare()}>이미 만든 기기예요</button>
    {error && <p className="qa-error" role="alert">{error}</p>}
  </section>;
}

/** 길이가 200mm를 넘는 차는 물건: 이 치수는 밴드를 펴서 잰 것이다. 찬 그림의 '감은 크기'와 다른 값이라 이름을 붙인다 */
const bandFlat = (project: LocalProject, size: readonly number[]) => isWearable(project) && Math.max(...size) >= 200;

/** 만들기 전에 고칠 곳. 그대로 두어도 빌드는 시작할 수 있고, 그러면 무엇을 테이프로 붙이는지 말한다 */
function FixCard({ project, busy, onAsk }: { project: LocalProject; busy?: boolean; onAsk?: (text: string) => void }) {
  const fixes = useMemo(() => designFixes(project), [project]);
  const [all, setAll] = useState(false);
  if (!showFixes(project, fixes)) return null;
  // 사람에게는 무엇이 틀렸고 그대로 만들면 어떻게 되는지만 말한다. 치수가 든 설계의 말은 단추로 대장에게 간다
  const line = (f: (typeof fixes.list)[number]) => <li key={f.id}><span><b>{f.plain}</b><small>{f.then}</small></span></li>;
  return <section className="tab-card fixes" aria-label="고칠 곳" data-call="fixes">
    <header><IconWarn size={18} /><b>고칠 곳</b><span className="count">{fixes.list.length}</span></header>
    <ul>{(all ? fixes.list : fixes.list.slice(0, 2)).map(line)}</ul>
    {fixes.list.length > 2 && <button type="button" className="fixes-more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "접기" : `${fixes.list.length - 2}개 더 보기`}<IconChevron open={all} /></button>}
    {onAsk && <button type="button" className="tab-button" disabled={busy} onClick={() => onAsk(fixText(fixes))}><IconSwap size={17} /> 대장에게 고쳐 달라기</button>}
  </section>;
}

/** 빌드 시작 단추 바로 위의 한 줄: 고칠 곳이 몇 군데이고 그대로 시작하면 어떻게 되는지. 누르면 고칠 곳 카드로 간다(카드는 3D 아래라 첫 화면에 안 보인다) */
export function FixChip({ project }: { project: LocalProject }) {
  const fixes = useMemo(() => designFixes(project), [project]);
  if (!showFixes(project, fixes)) return null;
  const go = () => {
    const el = document.querySelector<HTMLElement>('[data-call="fixes"]'); let box = el?.parentElement ?? null; if (!el) return;
    while (box && !(/(auto|scroll)/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight + 1)) box = box.parentElement;
    if (box) box.scrollTo({ top: box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - 8, behavior: "smooth" }); else el.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return <button type="button" className="fix-chip" data-fix-chip onClick={go}><IconWarn size={16} /><span><b>고칠 곳 {fixes.list.length}</b> {startAsIs(fixes)}</span><IconNext size={15} /></button>;
}

/** '완성 모습 그리기'가 대신 보내는 말 */
const LOOK_ASK = "완성품의 전체 모습을 그려 주세요. 어떻게 생겼는지 한눈에 보고 싶어요.";

export function ImagineSurface({ project, shape, codeCost, busy, onDetail, onAsk, onChange, onReload, afterLook }: { /** 모습 바로 아래에 둘 것 (휴대폰: 안전 확인, 전원 끄는 법) */ afterLook?: ReactNode; /** 필라멘트를 고른 뒤 프로젝트를 다시 읽는다 */ onReload?: () => void; /** 대장이 일하는 중 */ busy?: boolean; /** 단추가 대신 보내는 말 */ onAsk?: (text: string) => void; /** 코드 만들기의 예상 비용 한 줄 */ codeCost?: string | null; project: LocalProject; /** 외형·출력 정보 (app/use-shape.ts) */ shape: ShapeState; onDetail: (itemId?: string) => void; /** 대장이 정한 것을 바꾸자고 말한다: 입력창에 그 말을 채워 둔다(보내는 것은 사람이 한다) */ onChange?: (ask: string) => void }) {
  const decided = imagineState(project) === "started" ? [] : chiefDecisions(project);
  // 다른 물건에 들어 있는 기능(보드 내장 센서)은 부품 수에 세지 않는다
  const parts = sameParts(partsList(project).rows.filter((r) => !r.builtInto));
  const plan = project.buildPlan;
  const buy = plan ? projectNumbers(project).cost?.knownKRW ?? plan.cost.toBuyKRW ?? plan.cost.totalKRW : null;
  // 값·단계 수·시간은 한 곳에서 읽는다(lib/project-numbers.ts)
  const numbers = projectNumbers(project);
  const weeks = numbers.weeks;
  const state = imagineState(project);
  const warns = state === "started" ? [] : [
    blockingChecks(project.build).length ? { text: `회로 ${blockingChecks(project.build).length}`, item: "circuit" } : null,
    project.productForm && fabricationBlockers(project).length ? { text: "형태", item: "document:product" } : null,
    unackedRisks(project).length ? { text: `안전 ${unackedRisks(project).length}`, item: "document:safety" } : null
  ].filter((w): w is { text: string; item: string } => !!w);
  const verdict = plan ? { within: "예산 안", tight: "빠듯", over: "초과", unknown: "" }[plan.cost.verdict] : "";
  const print = shape.data?.totals ? shape.data : null;
  const bed = print ? bedLine(print) : null;
  // 완성품의 겉 크기는 한 곳에서만 읽는다: 3D가 있으면 3D가 그리는 몸체의 크기(그림 아래 '크기'와 같은 값), 없으면 문서의 값.
  // 몸체가 여럿이면 위 줄은 비우고 그림 아래에서 몸체마다 본다. 출력 조각의 크기(아래 표)와는 다르다.
  const drawn = shape.data?.record?.bodies ?? [];
  const size = drawn.length === 1 ? (outerSize(drawn[0].shell).map((v) => Math.round(v * 10) / 10) as [number, number, number]) : drawn.length > 1 ? null : productSize(project);
  const worn = wornConcept(project), look = wholeLook(project.concepts);
  const lookless = !look && !project.existingDevice && (state === "designing" || state === "ready") && !!(project.productForm || project.shapeRecord || project.concepts?.length);
  const cost = numbers.cost;
  return <div className="tab-surface">
    {state === "declare" && <DeclareCard project={project} />}
    {size && <div className="size-line" aria-label="크기"><IconRuler size={17} /><b>{size.join("×")}mm</b>{sizeAssumed(project) && <span className="guess-tag" title="직접 재지 않은 값이에요">추정</span>}<small>{bandFlat(project, size) ? "밴드를 펼친 크기" : "기기 크기"} (가로×깊이×높이)</small>{sizeLike(size) && <em><IconHand size={15} /> {sizeLike(size)}</em>}</div>}
    {/* 도형만 있고 완성품의 모습이 없는 프로젝트(이 기능 전에 만든 것, 대장이 빠뜨린 것): 사람이 눌러 부탁한다 */}
    {lookless && onAsk && <button type="button" className="tab-button" data-ask-look disabled={busy} onClick={() => onAsk(LOOK_ASK)}><IconImagine size={17} /> 완성 모습 그리기</button>}
    <MockupSlot project={project} shape={shape} onDetail={onDetail} onFix={onChange} />
    {afterLook}
    {/* 몸에 차는 물건: 몸 위에 얹은 그림이 있으면 바로 열 수 있게 한다 */}
    {worn && shape.data?.record && (look || productConcept(project.concepts ?? [], drawn.length)?.id !== worn.id) && <button type="button" className="worn-link" onClick={() => onDetail(CONCEPT_ITEM_ID)}><IconHand size={17} /> 찬 모습 보기</button>}
    {state !== "started" && <NeedsCard project={project} codeCost={codeCost} />}
    <FixCard project={project} busy={busy} onAsk={onAsk} />
    <FilamentCard project={project} shape={shape} onReload={onReload} onFix={onChange} />
    {/* 대장이 정한 것: 묻지 않고 정해 둔 것 가운데 설계를 가장 크게 가르는 세 가지. 긴 문서는 '자세히' 뒤에 있다 */}
    {decided.length > 0 && <section className="tab-card decided" aria-label="대장이 정한 것" data-call="decided">
      <header><IconCheck size={18} /><b>대장이 정한 것</b><button type="button" className="decided-more" onClick={() => onDetail(project.buildPlan ? "document:plan" : undefined)}>자세히</button></header>
      <ul>{decided.map((d) => <li key={d.id}><span><b>{d.decision}</b><small>{d.why}</small></span>{onChange && <button type="button" onClick={() => onChange(d.ask)}>바꾸기</button>}</li>)}</ul>
    </section>}
    {(parts.length > 0 || plan) && <details className="tab-card sheet">
      <summary aria-label="부품·예산·일정">
        <span title="부품"><IconPlug size={17} /><small>부품</small><b>{parts.length}종</b></span>
        {/* 값은 준비하기·문서와 같은 곳에서 읽는다. 모르는 것이 있으면 어림 범위와 몇 종을 모르는지 적는다 */}
        {cost && <span title="예산" className={plan?.cost.verdict === "over" ? "is-warn" : ""}><IconWon size={17} /><b>{costText(cost).main}</b>{(costText(cost).sub || verdict) && <small>{costText(cost).sub || verdict}</small>}</span>}
        {weeks != null && <span title="전체 일정(주문·배송·출력을 기다리는 날까지)"><IconCalendar size={17} /><small>전체 기간</small><b>{weeks}주</b></span>}
        {handsOnLabel(numbers) && <span title="손으로 만드는 시간(기다리는 날은 빼고)"><IconClock size={17} /><small>조립</small><b>{handsOnLabel(numbers)!.replace(/^약 /, "")}</b></span>}
        {stepsLabel(numbers) && <span title="만들기 단계"><IconBuild size={17} /><small>만들기</small><b>{stepsLabel(numbers)}</b></span>}
      </summary>
      {print && <PrintFacts data={print} bed={bed} className="sheet-print" />}
      <ul className="sheet-parts">{parts.map((r) => <li key={r.key}><span>{r.name}{r.use && <small>{r.use}</small>}</span><em>{r.buy > 0 ? `${r.buy}개` : "보유"}</em></li>)}</ul>
      {plan?.cost.budgetKRW != null && <p className="sheet-note">예산 {won(plan.cost.budgetKRW)}</p>}
    </details>}
    {/* 전용 기판을 꺼낼 만한 프로젝트에만: 설계가 도는 동안과 이야기 중에는 띄우지 않는다 (lib/pcb-handoff.ts) */}
    {state !== "talk" && state !== "declare" && state !== "designing" && <PcbCard project={project} />}
    {warns.length > 0 && <div className="tab-row warn-chips" role="group" aria-label="고칠 것">{warns.map((w) => <button key={w.text} type="button" onClick={() => onDetail(w.item)}><IconWarn /> {w.text}</button>)}</div>}
  </div>;
}

/** 출력 정보 한 줄: 가장 큰 조각의 크기 · 판에 올라가는지 · 시간 범위. 서버가 제작 파일에서 잰 값이다 */
function PrintFacts({ data, bed, className }: { data: ShapeData; bed: ReturnType<typeof bedLine>; className?: string }) {
  const totals = data.totals!;
  const biggest = [...data.facts].sort((x, y) => Math.max(...y.sizeMm) - Math.max(...x.sizeMm))[0];
  return <div className={"stats " + (className ?? "")} aria-label="3D 출력">
    {biggest && <span title="가장 큰 출력 조각"><IconCube /> {data.facts.length > 1 ? `${[...new Set(biggest.name.split(" "))].join(" ")} ` : ""}{biggest.sizeMm.map((v) => Math.round(v)).join("×")}mm</span>}
    {bed && <span title="프린터 판" className={bed.fit === "no" ? "is-warn" : ""}><IconPrinter /> {bed.text}</span>}
    <span title="출력 시간"><IconClock /> {[...new Set([durationText(totals.minutes.low), durationText(totals.minutes.high)])].join("~")}</span>
  </div>;
}

// ── 준비하기 ────────────────────────────────────────────────────────────────
export function PrepareSurface({ onTab, onFix, project, started, shape, codeCost, visitDate, onVisitDate, onBoard, onHave, onReload, onKit, onDetail }: {
  /** 다른 탭으로 */ onTab?: (tab: TabId) => void; /** 대장에게 할 말을 입력창에 채운다 */ onFix?: (text: string) => void;
  project: LocalProject; started: boolean; shape: ShapeState; /** 코드 만들기의 예상 비용 한 줄 */ codeCost?: string | null;
  /** 현장 구매하러 갈 날짜 (다 주문했어요를 누를 때 함께 적는다) */ visitDate: string; onVisitDate: (date: string) => void;
  onBoard: (body: Record<string, unknown>) => Promise<unknown> | void;
  /** 살 것을 이미 모두 가지고 있다 */ onHave?: () => void;
  /** 장바구니에서 상품을 바꾼 뒤 프로젝트를 다시 읽는다 */ onReload: () => void;
  /** 도구가 있는지, 납땜을 해 봤는지, 출력을 어디서 할지 적는다 */ onKit: (body: Record<string, unknown>) => void;
  onDetail: (itemId?: string) => void;
}) {
  const kit = kitTools(project), [filesAt, setFilesAt] = useState(0);
  // 부품이 하는 일의 글도 제품의 이름 하나로 부른다
  const use = (t: string) => wantsHelper(project) ? rename(t, /(?:달그락\s*)?(?:터미널\s*)?도우미/g, HELPER_NAME) : t;
  const maybe = partsList(project).maybe;
  const profile = project.workflow?.profile;
  const solder = needsSolder(project);
  const access = printWay(project), two = twoBodies(project);
  const groups = shopGroups(project);
  const left = shopsLeft(groups);
  const waiting = waitingGroups(groups);
  const cost = costLine(project);
  const onsite = groups.find((g) => g.onsite);
  const print = printInfo(project);
  const facts = shape.data?.totals ? shape.data : null;
  const state = prepareState(project);
  const mark = (line: ShopLine, more: Record<string, unknown>) => {
    // 같은 부품 여러 개(서보 4개)는 한 줄이다: 회로의 번호마다 적는다
    const refs = line.refs?.filter((r) => r.length <= 16) ?? [];
    if (!refs.length) return onBoard({ action: "delivery", label: deliveryLabel(line.name), ...more });
    return (async () => { for (const ref of refs) await onBoard({ action: "delivery", label: deliveryLabel(line.name), ref, ...more }); })();
  };
  // 물건의 이름은 영어인데 만들기는 '진동 모터'라고 부른다: 같은 것임을 여기서 말한다
  const calledAs = (name: string, role: string) => /vibrat|진동\s*(모터\s*)?유닛/i.test(name) && !/driver|드라이버/i.test(name) ? "만들기에서는 '진동 모터'" : use(role);
  if (!started) return <div className="tab-surface"><NotYet project={project} tab="prepare" onTab={onTab} /></div>;
  return <div className="tab-surface">
    <LeftFixes project={project} onFix={onFix} />
    {state === "empty" && <Empty icon={<IconCheck size={30} />} text="살 것 없음" />}
    {cost && <div className="size-line" aria-label="모두 얼마"><IconWon size={17} /><b>{costText(cost).main}</b>{costText(cost).sub && <small>{costText(cost).sub}</small>}<em>부품 {cost.buying}종</em></div>}
    {state === "ready" && <div className="goal is-done" role="status"><IconCheck size={18} /><small>준비 완료</small><b>{groups.reduce((n, g) => n + g.lines.length, 0)}종</b></div>}
    {/* 앞 버전에서 쓰던 부품: 사지 않는다는 것이 보이게 '있음'으로 */}
    {(() => { const owned = partsList(project).rows.filter((r) => r.status === "owned"); return carriedRefs(project).size > 0 && owned.length > 0 ? <details className="tab-card owned-sheet"><summary><IconCheck size={17} /><b>있음</b><span className="count">{owned.length}종</span></summary><ul className="sheet-parts">{owned.map((r) => <li key={r.key}><span>{r.name}</span><em>있음</em></li>)}</ul></details> : null; })()}
    <NeedsCard project={project} codeCost={codeCost} />
    {/* 살 것 목록은 하나다: 가게별 장바구니(app/jo-cart-card.tsx). 확장 프로그램이 없으면 가게별 링크로 보인다 */}
    {left.length > 0 && <div data-call="cart"><JoCartCard projectId={project.id} revision={project.updatedAt} onChange={onReload} />{onHave && <button type="button" className="have-all" onClick={onHave}><IconCheck size={17} />이미 다 있어요</button>}</div>}
    {onsite && <section className="tab-card" aria-label="현장 구매" data-call="visit-date">
      <header><IconPrepare size={18} /><b>현장 구매</b><span className="count">{onsite.lines.length}종</span>{onsite.ordered && <em className="done-mark"><IconCheck /> 적음</em>}</header>
      <label className="date-field"><IconCalendar size={17} /><span>갈 날</span><input type="date" value={onsite.ordered ? onsite.expectedAt ?? "" : visitDate} disabled={onsite.ordered} onChange={(e) => onVisitDate(e.target.value)} /></label>
    </section>}
    {/* 기다리는 중: 주문해 둔 것. 부품마다 받았다고 적지 않는다. 다 오면 아래의 '다 받았어요' 한 번이다. 문제가 있는 것만 깃발로 표시한다 */}
    {waiting.length > 0 && <section className="tab-card waiting" aria-label="기다리는 중" data-call="waiting">
      <header><IconClock size={18} /><b>기다리는 중</b><span className="count">{waiting.reduce((n, g) => n + g.lines.length, 0)}종</span></header>
      {waiting.map((g) => <div key={g.id} className="wait-shop">
        <div className="wait-head"><b>{g.name}</b>{g.overseas && <span className="count">해외</span>}{g.subtotalKRW > 0 && <em>{g.subtotalKRW.toLocaleString("ko-KR")}원{g.unpriced > 0 ? "+" : ""}</em>}{g.expectedAt && <span className="count">{dday(g.expectedAt)}</span>}</div>
        <ul className="wait-lines">{g.lines.map((l) => <li key={l.key}><span><a className="part-link" href={l.url ?? shopSearch(g.name, l.search || l.name).url} target="_blank" rel="noreferrer noopener">{l.name}</a>{l.use && <small>{calledAs(l.name, l.use)}</small>}</span><em>{l.qty}개{l.priceText ? ` · 하나 ${l.priceText}` : l.unitKRW != null ? ` · ${(l.unitKRW * l.qty).toLocaleString("ko-KR")}원` : ""}</em><button type="button" className="flag" aria-label={`${l.name} 문제 알리기`} title="문제 알리기" onClick={() => void mark(l, { status: "problem" })}><IconFlag size={15} />문제 알리기</button></li>)}</ul>
        {!g.onsite && <label className="date-field"><IconCalendar size={17} /><span>도착일</span><input type="date" value={g.expectedAt ?? ""} aria-label={`${g.name} 도착일`} onChange={(e) => { for (const l of g.lines) void mark(l, { status: "ordered", expectedAt: e.target.value || null }); }} /></label>}
      </div>)}
    </section>}
    {/* 다 받은 뒤에도 무엇을 어디서 샀는지는 남는다 (읽기만, 문제가 있으면 깃발) */}
    {state === "ready" && groups.some((g) => g.lines.some((l) => l.status === "received")) && <section className="tab-card" aria-label="받은 것">
      <header><IconCheck size={18} /><b>받은 것</b></header>
      {groups.map((g) => { const got = g.lines.filter((l) => l.status === "received"); return got.length ? <div key={g.id} className="wait-shop"><div className="wait-head"><b>{g.name}</b></div>
        <ul className="wait-lines">{got.map((l) => <li key={l.key}><span><a className="part-link" href={l.url ?? shopSearch(g.name, l.search || l.name).url} target="_blank" rel="noreferrer noopener">{l.name}</a>{l.use && <small>{calledAs(l.name, l.use)}</small>}</span><em>{l.qty}개</em><button type="button" className="flag" aria-label={`${l.name} 문제 알리기`} title="문제 알리기" onClick={() => void mark(l, { status: "problem" })}><IconFlag size={15} />문제 알리기</button></li>)}</ul></div> : null; })}
    </section>}
    {/* 문제 있음으로 적은 것: 다시 살 것으로 장바구니에 돌아와 있다. 잘못 눌렀으면 되돌린다 */}
    {groups.some((g) => g.lines.some((l) => l.status === "problem")) && <section className="tab-card" aria-label="문제 있음">
      <header><IconWarn size={18} /><b>문제 있음</b></header>
      <ul className="wait-lines">{groups.flatMap((g) => g.lines.filter((l) => l.status === "problem")).map((l) => <li key={l.key}><span><b>{l.name}</b><small>다시 살 것에 넣었어요</small></span><button type="button" className="flag is-on" aria-label={`${l.name} 문제 없음`} onClick={() => void mark(l, { status: "ordered" })}>되돌리기</button></li>)}</ul>
    </section>}
    {/* 상자에 함께 온다고 확인하지 못한 것: 살 것에 넣지는 않았지만, 없으면 따로 사야 한다 */}
    {maybe.length > 0 && state !== "ready" && <section className="tab-card" aria-label="따로 사야 할 수 있음" data-call="maybe">
      <header><IconWarn size={18} /><b>따로 사야 할 수 있음</b><span className="count">{maybe.length}종</span></header>
      <ul className="wait-lines">{maybe.map((m) => <li key={m.item}><span><b>{m.item}</b><small>상자에 함께 오는지 확인하지 못했어요. 상품 설명의 구성품을 봐 주세요.</small></span></li>)}</ul>
    </section>}
    {/* 도구: 사기 전에 무엇이 필요한지. 있는 것만 누른다. 없는 것은 어디서 구하는지 한 줄 */}
    {kit.length > 0 && <section className="tab-card kit" aria-label="도구" data-call="kit">
      <header><IconBuild size={18} /><b>도구</b><span className="count">{kit.filter((t) => t.have).length}/{kit.length}</span></header>
      <ul className="wait-lines">{kit.map((t) => <li key={t.name}><span><b>{t.name}</b>{t.note && <small>{t.note}</small>}{!t.have && <small>{t.where}{t.unitKRW != null ? ` · 약\u00a0${t.unitKRW.toLocaleString("ko-KR")}원` : ""}</small>}{!t.have && t.name !== "3D 프린터" && !/빌려|집에 있는/.test(t.where) && <a className="kit-find" href={shopSearch("", t.name).url} target="_blank" rel="noreferrer noopener">{shopSearch("", t.name).label}</a>}</span>
        <span className="have" role="group" aria-label={t.name}><button type="button" aria-pressed={t.have} onClick={() => onKit({ tool: t.name, have: true })}>있어요</button><button type="button" aria-pressed={!t.have && !!profile?.toolsConfirmed} onClick={() => onKit({ tool: t.name, have: false })}>없어요</button></span></li>)}</ul>
      {solder && (profile?.solderingSkill ?? "unanswered") === "unanswered" && <div className="kit-ask" role="group" aria-label="납땜 경험"><p>납땜을 해 봤나요?</p><div className="have"><button type="button" onClick={() => onKit({ solderingSkill: "none" })}>처음이에요</button><button type="button" onClick={() => onKit({ solderingSkill: "tried" })}>해 봤어요</button></div></div>}
      {solder && profile?.solderingSkill === "none" && <p className="upload-line">첫 납땜은 메이커스페이스에서 배우면 쉬워요.</p>}
    </section>}
    {print.needed && <section className={"tab-card print" + (print.done ? " is-done" : "")} aria-label="3D 출력" data-call="print-date">
      <header><IconPrinter size={18} /><b>3D 출력</b>{print.date && <span className="count">{dday(print.date)}</span>}</header>
      {facts ? <PrintFacts data={facts} bed={bedLine(facts)} /> : <p className="upload-line">{shape.data || shape.failed ? "크기 미정" : "재는 중"}</p>}
      {/* 어디서 뽑을지: 고르면 그 길에 필요한 것 한 줄 */}
      <div className="have wide" role="group" aria-label="출력할 곳">{([["own", "집에서"], ["makerspace", "메이커스페이스"], ["service", "출력 대행"]] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={access === id} onClick={() => onKit({ printerAccess: id })}>{label}</button>)}</div>
      {access && <p className="upload-line">{{ own: "파일을 받아 프린터에 올려요.", makerspace: "파일을 USB에 담아 가요. 예약이 필요해요.", service: "파일을 보내면 택배로 와요. 값은 업체마다 달라요." }[access]}</p>}
      {/* 파일은 바로 아래 필라멘트 카드에 있다: 조각마다의 STL과 고른 색마다의 3MF. 조각의 크기를 아직 모르면 하우징 문서를 연다 */}
      <button type="button" className="tab-button" data-print-files onClick={() => (facts && hasPrinted(project) ? setFilesAt(Date.now()) : onDetail("document:housing"))}><IconPrinter /> 출력 파일</button>
      {two && <p className="upload-line" data-two-bodies>{two}</p>}
      <label className="date-field"><IconCalendar size={17} /><span>출력일</span><input type="date" value={print.date ?? ""} onChange={(e) => void onBoard({ action: "delivery", label: PRINT_LABEL, status: "ordered", expectedAt: e.target.value || null })} /></label>
    </section>}
    <FilamentCard project={project} shape={shape} onReload={onReload} filesAt={filesAt} onFix={onFix} />
  </div>;
}

// ── 만들기 ──────────────────────────────────────────────────────────────────
export function BuildSurface({ onTab, onFix, project, started, busy, making = false, codeCost = null, onAsk, onDetail, onProject, onBoard, onJo, onBuilt, onTalk, onReload, live }: {
  /** 대장이 지금 하고 있는 답. 만들기 단계에서 물은 것이면 그 단계 안에 흘러 보인다 */ live?: { user: string; text: string } | null;
  /** 다른 탭으로 */ onTab?: (tab: TabId) => void; /** 대장에게 할 말을 입력창에 채운다 */ onFix?: (text: string) => void;
  /** 필라멘트를 바꾼 뒤 프로젝트를 다시 읽는다 */ onReload?: () => void;
  project: LocalProject; started: boolean; busy: boolean; /** 달그락이 지금 올릴 코드를 쓰고 있다(뒤에서 하는 일 포함) */ making?: boolean;
  /** '코드 만들기' 단추 위의 예상 비용 한 줄 */ codeCost?: { line: string; short: boolean } | null;
  /** 대장에게 말을 보낸다 (막혔어요, 아직이에요). 사진을 붙일 수 있다 */ onAsk: (text: string, photo?: { name: string; dataUrl: string }) => boolean | void;
  onDetail: (itemId?: string) => void; onProject: (p: LocalProject) => void;
  onBoard: (body: Record<string, unknown>) => Promise<unknown> | void;
  /** 조에게 묻는다 */ onJo: (entry: JoEntry) => void;
  /** 남은 단계를 건너뛰고 써 보기로 간다 (확인을 거친 뒤) */ onBuilt?: () => void;
  /** 대장과의 대화를 연다 (다음 버전에서 바꿀 것 말하기) */ onTalk?: () => void;
}) {
  if (!started) return <div className="tab-surface"><NotYet project={project} tab="build" onTab={onTab} /></div>;
  // 부품을 주문하기 전에는 조립 단계를 펼치지 않는다. 왜 닫혀 있는지 한 줄만 보인다 (lib/forge-tabs.ts buildClosedWhy)
  const closed = buildClosedWhy(project);
  if (closed) return <div className="tab-surface" data-build-closed><LeftFixes project={project} onFix={onFix} /><NotYet project={project} tab="build" onTab={onTab} /></div>;
  const release = releaseOf(project);
  // 수정안이 승인을 기다린다: 할 일은 위의 '수정안 확인' 카드 하나
  if (waitingForApproval(project)) return <div className="tab-surface" />;
  // 다음 버전을 막 시작했다: 아직 바뀐 것이 없으니 순서도 없다. 할 일은 바꿀 것을 말하는 것 하나
  if (waitingForChange(project)) return <div className="tab-surface">
    <section className="tab-card ask-card" aria-label="바꿀 것 말하기" data-call="primary">
      <header><IconSwap size={18} /><b>v{release.current} · 바꿀 것 말하기</b></header>
      <p>무엇을 바꾸고 싶은지 대장에게 말해 주세요.</p>
      <p className="upload-line">가진 부품은 그대로 쓰고, 바뀌는 것만 사요.</p>
      <button type="button" className="tab-primary" disabled={!onTalk} onClick={onTalk}><IconChat /> 대장에게 말하기</button>
    </section>
  </div>;
  const fixes = release.current > 1 ? qaOf(project).issues.filter((i) => i.status === "open") : [];
  // 리눅스 컴퓨터(라즈베리 파이)는 USB로 올리지 않는다: 코드 카드가 '코드 보기 · 기기에 넣었어요'로 끝난다
  const linux = unitsOf(project.build?.blueprint).some((u) => u.platform === "linux");
  const code = codeThere(project);
  const manyDevices = !linux && !!perDevice(project);
  // 달그락 연결 앱을 돌리는 기기: 넣는 순서는 '달그락 연결 앱 깔기' 단계 하나에 있다. 코드가 있어도 그 단계 안에 들어 있다
  const noCode = linux && wantsHelper(project);
  // 선으로 이어진 장치들: 순서는 하나지만 보드는 여럿이라 어느 보드에 올리는지 줄로 고른다
  const wiredMany = !linux && !manyDevices && firmwareRows(project).length > 1;
  const firmware = { project, busy, making, codeCost, onProject, onAsk, onJo, onDetail }, rows = noCode ? [] : firmwareRows(project, making || busy);
  return <div className="tab-surface">
    <LeftFixes project={project} onFix={onFix} />
    {fixes.length > 0 && <section className="tab-card" aria-label="고칠 것"><header><IconSwap size={18} /><b>v{release.current} 고칠 것</b><span className="count">{fixes.length}</span></header><ul className="sheet-parts">{fixes.map((i) => <li key={i.id}><span>{issueLine(i).main}{issueLine(i).sub && <small>{issueLine(i).sub}</small>}</span></li>)}</ul></section>}
    {/* 작업 목표 · 지금 단계 · 자리 목록 (app/build-guide). 가이드는 서버가 설계에서 바로 만든다 */}
    {/* 코드 올리기는 그 단계의 카드 안에 들어간다. 그 단계가 아닐 때는 목록 아래에 있다 */}
    {/* 펌웨어 줄과 '확인할 것'은 한 줄에 나란히: 지금 하는 단계가 첫 화면에 남는다. 펼치면 제 줄로 내려온다 */}
    <BuildTab top={rows.length > 0 ? <FirmwareBar text={firmwareSummary(rows)} onOpen={() => onDetail("result:firmware")} /> : null} asks={askItems({ project, busy, onBoard })} print={<ColorPrint project={project} onReload={onReload} />} project={project} projectId={project.id} revision={project.updatedAt} theme="light" onProject={onProject} onAsk={onAsk} live={live} onTalk={onTalk} onSkipAll={!qaOf(project).enabled && !isComplete(project) ? onBuilt : undefined}
      uploadPending={uploadPending(project)} uploaded={codeUploaded(project)} codeReady={manyDevices ? (id?: string) => unitCodeReady(project, id) : code} calibrate={hasScale(project) ? <CalibrateCard projectId={project.id} /> : null}
      flash={manyDevices ? (d) => <DeviceFirmware {...firmware} device={d} /> : noCode ? null : wiredMany ? <FirmwareShelf {...firmware} /> : <DeviceFirmware {...firmware} />}
      watch={linux ? undefined : (d) => <BoardAnswer watch device={d} project={project} onProject={onProject} />} />
  </div>;
}

// ── 써 보기 ─────────────────────────────────────────────────────────────────
type Answer = "good" | "change" | "more";
/** 지금은 못 봐요: 못 해 본 것을 좋아요로 적지 않게, 건너뛴 것으로 적는다 (qa의 skipped) */
const LATER = "지금은 못 봐요";
/** 한 번 눌러 적은 답에 붙는 말 (글은 바꿔요에서만, 그것도 원할 때만 받는다) */
const GOOD = "좋아요", CHANGE = "바꿔요";
const MORE = "더하고 싶어요: ";
const ANSWERS: Array<{ id: Answer; label: string; icon: ReactNode; ask: string }> = [
  { id: "good", label: GOOD, icon: <IconThumb />, ask: "본 것 (선택)" },
  { id: "change", label: CHANGE, icon: <IconSwap />, ask: "바꿀 점 (선택)" },
  { id: "more", label: "더할 것", icon: <IconAddCircle />, ask: "더하고 싶은 것" }
];
const answerOf = (item: QaItem): Answer | null => !item.result || item.result.status === "skipped" ? null : item.result.status === "fail" ? "change" : item.result.note.startsWith(MORE) ? "more" : "good";

function TryItem({ item, project, locked, call, onProject }: { item: QaItem; project: LocalProject; locked: boolean; /** 부름이 닿는 자리: 아직 안 본 첫 항목 하나 */ call?: boolean; onProject: (p: LocalProject) => void }) {
  const saved = answerOf(item);
  const [pick, setPick] = useState<Answer | null>(null);
  const [note, setNote] = useState("");
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const needsValue = qaNeeds(item).kind === "value";
  const post = async (body: Record<string, unknown>) => {
    const r = await fetch(`/api/projects/${project.id}/qa`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.project) throw new Error(j?.error ?? "적지 못했어요.");
    return j.project as LocalProject;
  };
  const later = item.result?.status === "skipped";
  async function skip() {
    setBusy(true); setError("");
    try { onProject(await post({ action: "result", itemId: item.id, status: "skipped", note: LATER })); setPick(null); setNote(""); setValue(""); }
    catch (e) { setError(e instanceof Error ? e.message : "적지 못했어요."); }
    finally { setBusy(false); }
  }
  async function save(answer: Answer | null = pick) {
    if (!answer) return;
    if (answer === "more" && !note.trim()) { setError("더하고 싶은 것을 적어 주세요."); return; }
    setBusy(true); setError("");
    try {
      const pick = answer;
      const text = note.trim();
      let p = await post({ action: "result", itemId: item.id, status: pick === "change" ? "fail" : "pass", ...(needsValue && value !== "" ? { value: Number(value) } : {}), note: pick === "more" ? MORE + text : text || (pick === "change" ? CHANGE : GOOD) });
      // 더하고 싶은 것은 고칠 문제가 아니라 다음에 넣을 것으로 따로 적어 둔다
      if (pick === "more" && text) p = await post({ action: "issue", itemId: item.id, kind: "usability", severity: "nice", title: `더하기: ${text}`.slice(0, 60), detail: text });
      onProject(p); setPick(null); setNote(""); setValue("");
    } catch (e) { setError(e instanceof Error ? e.message : "적지 못했어요."); }
    finally { setBusy(false); }
  }
  return <article className={"tab-card try-item" + (saved ? " is-" + saved : later ? " is-later" : "")} {...(call ? { "data-call": "try" } : {})}>
    <header><b>{item.title}</b>{item.measure && <span className="count">{rangeText(item.measure)}</span>}</header>
    {/* 하는 법 한 줄, 그리고 맞게 됐을 때의 모습 */}
    {item.how && <p className="try-how"><IconHand size={15} /><span><span className="sr-only">하는 법: </span>{item.how}</span></p>}
    <p className="step-check"><IconCheck size={15} /><span><span className="sr-only">기대: </span>{item.expect}</span></p>
    {/* 한 번 누르면 적힌다. 좋아요는 바로, 바꿔요는 바꿀 점을 적을 수 있게 한 줄이 열린다(안 적어도 된다). 잰 값이 필요한 항목만 값을 묻는다 */}
    <div className="answers" role="group" aria-label={item.title}>
      {ANSWERS.filter((a) => a.id !== "more").map((a) => <button key={a.id} type="button" aria-pressed={(pick ?? saved) === a.id} disabled={locked || busy} onClick={() => { if (a.id === "good" && !needsValue) { setPick(null); void save("good"); } else setPick(pick === a.id ? null : a.id); }}>{a.icon}<span>{a.label}</span></button>)}
      <button type="button" aria-pressed={!pick && later} disabled={locked || busy} onClick={() => { setPick(null); if (!later) void skip(); }}><IconClock /><span>{LATER}</span></button>
    </div>
    {pick && <div className="answer-form">
      {needsValue && <input type="number" inputMode="decimal" value={value} placeholder={item.measure ? `${item.measure.what} (${item.measure.unit})` : "값"} aria-label="잰 값" onChange={(e) => setValue(e.target.value)} />}
      {!(pick === "good" && needsValue) && <input value={note} placeholder={ANSWERS.find((a) => a.id === pick)!.ask} aria-label={ANSWERS.find((a) => a.id === pick)!.ask} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void save(); }} />}
      <button type="button" className="strong" disabled={busy} onClick={() => void save()}>적기</button>
    </div>}
    {!pick && !locked && <button type="button" className="try-later" aria-pressed={saved === "more"} disabled={busy} onClick={() => setPick("more")}><IconAddCircle size={15} /> 더할 것</button>}
    {error && <p className="tab-error" role="alert">{error}</p>}
    {!pick && item.result?.note && !later && ![GOOD, CHANGE].includes(item.result.note) && <p className="try-note">{item.result.note}</p>}
  </article>;
}

export function TrySurface({ project, started, onProject, onTab }: { /** 다른 탭으로 */ onTab?: (tab: TabId) => void; project: LocalProject; started: boolean; onProject: (p: LocalProject) => void }) {
  const qa = qaOf(project);
  const release = releaseOf(project);
  const done = release.status === "complete";
  // 완성된 프로젝트는 써 보기 확인을 켜지 않았어도(이미 만든 기기로 들여온 것) 완성 카드와 '다음 버전'이 보인다
  if (!started || (!qa.enabled && !done)) return <div className="tab-surface"><NotYet project={project} tab="try" onTab={onTab} /></div>;
  const first = qa.items.find((i) => !i.result)?.id;
  const progress = qaProgress(qa);
  const changes = qa.issues.filter((i) => i.status === "open" && i.foundInVersion === release.current);
  const declared = release.history.find((r) => r.version === release.current)?.declared;
  return <div className="tab-surface">
    {/* 완성: 축하 한 장. 무엇을 확인했고 다음에 무엇을 고칠지 */}
    {done && <section className="done-card" role="status" aria-label={closedUnbuilt(project) ? "닫음" : "완성"}>
      <IconFlag size={26} /><b>{completeLabel(project)}</b><p>{project.name}</p>
      {/* 끝낸 순간: 한 줄과 다음에 할 일 하나 */}
      {!declared && <p className="done-next">{closedUnbuilt(project) ? "만들지 않고 닫았어요. 만들게 되면 다시 열어요." : changes.length > 0 ? "수고했어요. 고칠 것은 다음 버전에서 이어 가요." : "수고했어요. 더하고 싶은 것이 생기면 다음 버전으로 이어 가요."}</p>}
      {declared ? <p className="exit-sum">이미 만든 기기 · 고칠 것은 다음 버전에서</p> : <div className="exit-sum"><span><IconThumb /> {progress.pass}</span><span><IconSwap /> {progress.fail}</span>{progress.skipped > 0 && <span><IconClock /> {progress.skipped}</span>}</div>}
      {changes.length > 0 && <ul className="sheet-parts" aria-label="다음에 고칠 것">{changes.map((i) => <li key={i.id}><span>{issueLine(i).main}{issueLine(i).sub && <small>{issueLine(i).sub}</small>}</span></li>)}</ul>}
    </section>}
    {/* 완성한 뒤가 기판으로 넘어갈 때다. 만들지 않고 닫은 것은 확인한 연결이 없으므로 꺼내지 않는다 */}
    {done && !closedUnbuilt(project) && <PcbCard project={project} open />}
    {qa.enabled && qa.items.map((item) => <TryItem key={item.id} item={item} project={project} locked={done} call={item.id === first} onProject={onProject} />)}
  </div>;
}

/** 써 보기에서 나가는 길 셋: 완성 / 다음 버전 / 새 프로젝트로 */
export function TryExits({ project, started, onProject, onNewProject, onNext }: { project: LocalProject; started: boolean; onProject: (p: LocalProject) => void; /** 더하고 싶은 것을 들고 새 프로젝트로 */ onNewProject: (idea: string) => void; /** 다음 버전을 시작한 뒤 */ onNext: () => void }) {
  const qa = qaOf(project);
  const progress = qaProgress(qa);
  const release = releaseOf(project);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  useEffect(() => { setError(""); setAsking(false); }, [project.id]);
  const done = release.status === "complete";
  if (!started || (!qa.enabled && !done)) return null;
  const ready = progress.unanswered === 0;
  // 다 답했어도 해 본 것이 적으면(대부분 '지금은 못 봐요') 완성이 아니다. 만들지 않고 닫는 길만 남는다
  const tried = triedEnough(progress);
  const post = async (action: string) => {
    const r = await fetch(`/api/projects/${project.id}/release`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(action === "close_unbuilt" ? { action: "complete", unbuilt: true } : { action }) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.project) throw new Error(j?.error ?? "반영하지 못했어요.");
    onProject(j.project);
  };
  const run = async (actions: string[], after?: () => void) => { setBusy(true); setError(""); try { for (const a of actions) await post(a); after?.(); } catch (e) { setError(e instanceof Error ? e.message : "반영하지 못했어요."); } finally { setBusy(false); } };
  const wishes = qa.items.filter((i) => i.result?.note.startsWith(MORE)).map((i) => i.result!.note.slice(MORE.length)).filter(Boolean);
  // 완성은 한 번 묻는다. 바꿔요로 적은 것이 있으면 그대로 끝내는 대신 다음 버전을 먼저 권한다
  const change = progress.fail;
  const fixes = qa.issues.filter((i) => i.status === "open");
  const next = () => void run(done ? ["next_version"] : ["complete", "next_version"], () => { setAsking(false); onNext(); });
  return <>
    {error && <p className="tab-error" role="alert">{error}</p>}
    {asking && done ? <div className="exit-ask" role="group" aria-label="다음 버전 확인">
      <p>{ver(release.current + 1, "을를")} 시작할까요?</p>
      {fixes.length > 0 ? <ul className="sheet-parts" aria-label="고칠 것">{fixes.slice(0, 5).map((i) => <li key={i.id}><span>{issueLine(i).main}{issueLine(i).sub && <small>{issueLine(i).sub}</small>}</span></li>)}</ul> : <p className="exit-sum">고칠 것은 대장에게 말해 주세요.</p>}
      <p className="exit-sum">가진 부품은 그대로 쓰고, 바뀌는 곳만 다시 해요.</p>
      <div className="exits"><button type="button" className="tab-primary" disabled={busy} onClick={next}><IconNext /> v{release.current + 1} 시작</button><button type="button" className="wide" disabled={busy} onClick={() => setAsking(false)}>취소</button></div>
    </div> : asking && !done ? <div className="exit-ask" role="group" aria-label="완성 확인">
      <p className="exit-sum"><span><IconThumb /> {progress.pass}</span><span className={change ? "is-warn" : ""}><IconSwap /> {change}</span>{progress.skipped > 0 && <span><IconClock /> {progress.skipped}</span>}</p>
      <p>{change ? `바꿀 것이 ${change}개 있어요. 다음 버전에서 고칠까요?` : `${ver(release.current, "을를")} 완성할까요?`}</p>
      <div className="exits">
        {change > 0
          ? <><button type="button" className="tab-primary" disabled={busy} onClick={next}><IconNext /> 다음 버전</button><button type="button" disabled={busy} onClick={() => void run(["complete"], () => setAsking(false))}><IconFlag /> 그대로 완성</button><button type="button" disabled={busy} onClick={() => setAsking(false)}>취소</button></>
          : <><button type="button" className="tab-primary" disabled={busy} onClick={() => void run(["complete"], () => setAsking(false))}><IconFlag /> 완성</button><button type="button" className="wide" disabled={busy} onClick={() => setAsking(false)}>취소</button></>}
      </div>
    </div> : <div className="exits">
      {!done && !ready && <p className="primary-why wide" role="note">확인 {progress.unanswered}개 남음</p>}
      {!done && ready && !tried && <p className="primary-why wide" role="note">해 본 확인이 적어요 · 만든 뒤 다시 확인</p>}
      {!done && <button type="button" className="tab-primary" data-call="primary" disabled={busy || !ready || !tried} onClick={() => setAsking(true)}><IconFlag /> 완성</button>}
      {!done && ready && !tried && <button type="button" disabled={busy} data-call="close-unbuilt" onClick={() => { if (window.confirm("만들지 않고 닫을까요? 완성으로 세지 않아요.")) void run(["close_unbuilt"]); }}>만들지 않고 닫기</button>}
      {done && closedUnbuilt(project) && <button type="button" className="tab-primary" disabled={busy} onClick={() => void run(["reopen"])}>다시 열기</button>}
      <button type="button" className={done && !closedUnbuilt(project) ? "tab-primary" : undefined} {...(done ? { "data-call": "next-version" } : {})} disabled={busy || (!done && (!ready || !tried)) || (done && closedUnbuilt(project))} onClick={() => setAsking(true)}><IconNext /> 다음 버전</button>
      <button type="button" disabled={busy} onClick={() => onNewProject(`${project.name}에 더하고 싶은 것으로 새로 만들고 싶어요.${wishes.length ? ` ${wishes.join(", ")}` : ""}`)}><IconSeed /> 새 프로젝트</button>
    </div>}
  </>;
}
