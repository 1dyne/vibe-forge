"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CurrentView } from "../../lib/build-guide/guide";
import type { StuckSymptom } from "../../lib/build-guide/types";
import { IconClose, IconNext } from "../icons";
import { IconBox, IconCheck, IconChip, IconClock, IconCode, IconDot, IconFlame, IconHand, IconIron, IconMeter, IconPower, IconPrinter, IconQuestion, IconRedo, IconSend, IconShield, IconWarn, IconWire, IconWrench, KindIcon, SafetyIcon } from "./icons";
import { josa } from "../../lib/josa";
import LiveLink from "./live-link";
import type { HelperLink } from "../../lib/helper-link";
import { waitOf } from "../../lib/build-guide/finish";
import type { LocalProject } from "../../lib/project-types";
import StepPicture from "./step-scene";
import type { BuildScene } from "../../lib/build-guide/scene";
import type { ConceptSketch } from "../../lib/concept";
import { isFlashId } from "../../lib/build-guide/devices";
import { KNOWN_KINDS } from "../../lib/build-guide/diagram";
import { PrepareCuts, StepCuts } from "./cut-list";
import { JoinTable, type OnTick } from "./join-table";
import type { OnCheck } from "./check-off";
import RepeatCard, { type OnPlan } from "./repeat-card";
import { AskRow, TalkList, type LiveTalk } from "./step-talk";
import type { StepTalk } from "../../lib/build-guide/step-talk";
import { batchWho } from "../../lib/unit-places";
import { TurnOnList } from "./place-board";
import { WordHints } from "./to-check";
import { wordHints } from "../../lib/build-guide/see-words";
import s from "./build-guide.module.css";

/** 단계 그림(3D)에 필요한 것. 없으면 서버가 그린 그림 한 장만 보인다 */
export type StepVisual = { scene: BuildScene | null; projectId: string; concepts?: ConceptSketch[]; regions?: Array<{ id: string; name: string }>; revision?: string | number; own?: Pick<LocalProject, "id" | "bodyDesign" | "productForm"> | null; /** 글 속의 보드 글씨를 풀이할 회로 */ design?: Pick<LocalProject, "build"> | null };

/** 그냥 물어보기: 종류를 고르지 않는다. 단계는 그대로다 */
export type AskInput = { stepId: string; /** 실시간 대화에서 물었다 */ live?: boolean; text?: string; photo?: { name: string; dataUrl: string } };
/** 이 단계에서 나눈 말 */
export type StepTalkView = { talks: StepTalk[]; live?: LiveTalk | null; waitingId?: string | null; onTalk?: () => void };
export type StuckInput = { stepId: string; symptomId: string; text?: string; photo?: { name: string; dataUrl: string } };

const SYMPTOM_ICON: Record<StuckSymptom["icon"], typeof IconDot> = {
  heat: IconFlame, bridge: IconIron, loose: IconWire, find: IconChip, meter: IconMeter, dead: IconPower, fit: IconBox, print: IconPrinter, code: IconCode, other: IconQuestion
};

/** 사진을 긴 변 1280px JPEG으로 줄여 대화에 실을 수 있게 한다 */
export async function shrink(file: File): Promise<{ name: string; dataUrl: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url; });
    const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { name: file.name || "사진.jpg", dataUrl: canvas.toDataURL("image/jpeg", 0.82) };
  } finally { URL.revokeObjectURL(url); }
}

// 지금 단계: 한 번에 하나. 그림, 할 일 한 문장, 다 된 모습, 흔한 실수, 그리고 단추 둘(막혔어요 · 다음).
/** 카드의 머리가 보이게: 카드를 담은 구르는 칸만 움직인다 (scrollIntoView는 화면 전체까지 밀어 올린다) */
function toTop(el: HTMLElement) {
  let box = el.parentElement;
  while (box && !(/(auto|scroll)/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight + 1)) box = box.parentElement;
  if (!box) return;
  box.scrollTo({ top: box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - 8, behavior: "smooth" });
}

/** 단계마다 마지막으로 본 줄. 새로 고치거나 다른 화면에 다녀와도 그 줄에서 이어진다 */
const lineKey = (project: string | undefined, step: string, review: boolean) => `build-line:${project ?? ""}:${review ? "review:" : ""}${step}`;
const lastLineOf = (key: string, count: number): number => { try { const n = Number(sessionStorage.getItem(key)); return Number.isInteger(n) && n > 0 && n < count ? n : 0; } catch { return 0; } };

export default function CurrentStep({ current, busy = false, error = null, onNext, onStuck, onAsk, onCall, onTick, onCheck, onPlan, talk, onUnstuck, slot, slotFirst = false, ask, nextLabel, noNext = false, visual, review, foldPicture = false, handed = false }: {
  /** 달그락이 맡긴 카드와 같은 일이다: 끝내면 그 카드도 함께 끝난다 */ handed?: boolean;
  /** 그림을 접어 둔다: 볼 것이 글과 보드의 답인 단계 */ foldPicture?: boolean;
  current: CurrentView;
  busy?: boolean;
  error?: string | null;
  /** 이 단계를 끝냈다 */
  onNext: (stepId: string) => void;
  /** 이 단계에서 바로 하는 것(코드 올리기 카드)을 단추 줄 위에 놓는다 */ slot?: ReactNode;
  /** 이 단계의 큰일이 그 카드에 있다(코드 올리기): 마지막 줄에서 그림보다 먼저 놓고, 넘어가는 단추는 작게 둔다 */ slotFirst?: boolean;
  /** 다음 단추의 다른 이름 (올리지 않고 넘어갈 때: 나중에 올릴게요) */ nextLabel?: string;
  /** 아직 끝낼 수 없다: 다음 단추 대신 카드의 단추를 누른다 */ noNext?: boolean;
  /** 막혔어요를 보낸다. 바로 해 볼 것은 다음 view의 current.stuck에 실려 온다 */
  onStuck: (input: StuckInput) => void;
  /** 물어보기를 보낸다. 보냈으면 true(칸을 비운다) */ onAsk?: (input: AskInput) => Promise<string | false>; /** 실시간 대화를 켠다 */ onCall?: () => void;
  /** 묶음 안의 한 자리를 끝냈다고 표시한다 */ onTick?: OnTick;
  /** 체크한 여러 대를 한 번에 확인한다 */ onCheck?: OnCheck;
  /** 되풀이 단계에서 오늘 만들 개수를 정한다 */ onPlan?: OnPlan;
  talk?: StepTalkView | null;
  /** 스스로 풀었다 */
  onUnstuck?: (stuckId: string) => void;
  visual?: StepVisual | null;
  /** 단추를 누른 바로 그 자리에서 되묻는 것. 있으면 단추 줄 대신 보인다(카드 안쪽에 두면 화면 밖이라 못 본다) */
  ask?: ReactNode;
  /** 끝낸 단계를 다시 본다: 단추 없이 보기만 하고, 닫으면 지금 단계로 돌아간다 */
  review?: { onClose: () => void } | null;
}) {
  const { step, stuck } = current;
  // 되풀이 카드의 '확인'이 들어오는 자리(단추 줄)
  const [dock, setDock] = useState<HTMLElement | null>(null);
  const lines = step.lines?.length ? step.lines : null;
  const [line, setLine] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [symptom, setSymptom] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<{ name: string; dataUrl: string } | null>(null);
  const memory = lineKey(visual?.projectId, step.id, !!review), count = lines?.length ?? 0;
  // 앞줄로 돌아갈 수도 있다
  const go = (n: number) => { setLine(n); try { sessionStorage.setItem(memory, String(n)); } catch { /* 저장이 막힌 창 */ } };
  useEffect(() => { setLine(lastLineOf(memory, count)); setSheet(false); setSymptom(null); setText(""); setPhoto(null); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.id, stuck?.id]);
  // 단계가 넘어가거나 막힘을 보낸 뒤에는 이 카드의 머리가 보이는 자리로 온다 (처음 열 때는 화면 맨 위 그대로)
  const card = useRef<HTMLElement>(null);
  const shown = useRef<string | null>(null);
  useEffect(() => { const mark = `${step.id}/${stuck?.id ?? ""}`; if ((review || shown.current !== null) && shown.current !== mark && card.current) toTop(card.current); shown.current = mark;
    // 다시 보기는 목록에서 눌러 여는 새 카드라 처음부터 머리로 온다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.id, stuck?.id]);
  // 한 단계를 여러 줄로 넘길 때는 마지막 줄에서만 끝낸다. 다시 볼 때는 줄만 넘긴다

  // 붙어 있는 단추 줄에 주의할 점이 가렸으면 아래에 더 있다고 알린다
  const notes = useRef<HTMLUListElement>(null), [below, setBelow] = useState(false);
  useEffect(() => { const el = notes.current?.lastElementChild; if (!el || typeof IntersectionObserver === "undefined") { setBelow(false); return; } const io = new IntersectionObserver(([e]) => setBelow(!e.isIntersecting && e.boundingClientRect.top > 0), { rootMargin: "0px 0px -190px 0px", threshold: 0.6 }); io.observe(el); return () => io.disconnect(); }, [step.id, line, stuck?.id, sheet]);

  // 누르면 바로 그 줄로 가고 잠깐 빛난다: 부드럽게 미는 움직임은 3D가 도는 동안 멈춰 아무 일도 없는 것처럼 보였다
  const showMistake = () => { const el = notes.current?.lastElementChild; el?.scrollIntoView({ block: "center" }); el?.animate?.([{ backgroundColor: "#f6c56b" }, { backgroundColor: "#f6c56b", offset: 0.5 }, { backgroundColor: "transparent" }], 1600); };
  const lastLine = !lines || line >= lines.length - 1;
  const stopped = stuck?.adapted === "stopped";
  const said = lines ? lines[line] ?? lines[0] : step.action, waits = waitOf(said);
  const next = () => (lastLine ? onNext(step.id) : go(line + 1));
  // 줄마다 하는 일이 다르면 그림도 다르다
  const base = visual?.scene?.steps[step.id] ?? null, own = base?.stages?.[line];
  const shownScene = useMemo(() => (base && own ? { ...base, stage: own } : base), [base, own]);
  const phase = step.phase && !step.atBody ? { bench: "책상 시험", body: "몸체 조립", try: "써 보기" }[step.phase] : null;
  // 연결을 보는 단계: '연결됨'이 아닌데 넘어가려 하면 한 번 묻는다
  const [link, setLink] = useState<HelperLink | null | undefined>(undefined), [unlinked, setUnlinked] = useState(false);
  useEffect(() => { setUnlinked(false); }, [step.id, line, link]);
  const nextOrAsk = () => (lastLine && step.live === "helper" && link !== "connected" ? setUnlinked(true) : next());
  // 막혔어요를 누르면 고르는 칸이 보이는 자리로 온다(긴 카드에서는 화면 밖에 있다)
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => { if (sheet && panel.current) toTop(panel.current); }, [sheet]);
  const slotNow = slotFirst && (lastLine || foldPicture) && !!slot && !review;
  // 물어보기: 단계를 멈추지도, 막힘으로 적지도 않는다
  const question = async () => { if (onAsk && await onAsk({ stepId: step.id, ...(text.trim() ? { text: text.trim() } : {}), ...(photo ? { photo } : {}) })) { setText(""); setPhoto(null); setSheet(false); } };
  const pickPhoto = async (f: File | null) => { if (f) setPhoto(await shrink(f).catch(() => null)); };
  const urgent = stopped || step.waiting ? undefined : current.symptoms.find((x) => x.urgent);
  const send = () => { if (!symptom) { void question(); return; } if (symptom) onStuck({ stepId: step.id, symptomId: symptom, ...(text.trim() ? { text: text.trim() } : {}), ...(photo ? { photo } : {}) }); };

  // 같은 작업 되풀이: 그림은 카드 안에서 열 때만 그린다. 오늘 정한 만큼 해야 넘어간다
  const again = step.repeat && step.again, short = !!again && again.made < again.until;
  // 첫 대와 같은 방법으로 하나씩 더 올리는 단계: 같은 그림을 되풀이하지 않는다
  const sameUpload = step.batch === "code" && !!step.unit?.instance && isFlashId(step.id);
  const drawing = () => <StepPicture line={line} caption={said} scene={visual?.scene ?? null} step={shownScene} picture={current.picture} howto={step.howto} role={step.role} projectId={visual?.projectId} concepts={visual?.concepts} regions={visual?.regions} revision={visual?.revision} own={visual?.own} shape={step.shape} />;

  const picture = () => <StepPicture line={line} caption={said} scene={visual?.scene ?? null} step={shownScene} picture={current.picture} howto={step.howto} role={step.role} projectId={visual?.projectId} concepts={visual?.concepts} regions={visual?.regions} revision={visual?.revision} own={visual?.own} shape={step.shape} />;
  return (
    <section className={s.step} aria-label={review ? "끝낸 단계" : "지금 단계"} data-review={!!review} data-safety={!!step.safetyTest} data-long={!!step.howto} ref={card}>
      <header className={s.stepHead}>
        <span className={s.kind}>{step.safetyTest ? <IconShield size={20} /> : <KindIcon kind={step.kind} size={20} />}</span>
        {step.unit ? <div className={s.placeHead}><span data-unit={step.unit.id}>{again ? batchWho(step.unit.name, again.units.some((u) => !u.made) ? again.units.filter((u) => !u.made) : again.units) : step.unit.label.replace(/ · .*$/, "")}{step.unit.no && <small> {step.unit.no}</small>}</span><h2>{/* 남은 수는 카드 안의 큰 숫자 하나로 말한다 */ again ? step.title.replace(/ \d+개.*$/, "") : step.title}</h2></div> : <h2>{step.title}</h2>}
        {step.safetyTest && <span className={s.safetyBadge}><IconShield size={12} />안전 테스트</span>}
        {review && !current.step.waiting && current.step.status === "done" && <span className={s.badge} data-done="true"><IconCheck size={12} />끝냄</span>}
        {step.waiting && <span className={s.badge}><IconCode size={12} />코드 올린 뒤에</span>}
        {step.status === "redo" && <span className={s.badge}><IconRedo size={12} />다시</span>}
        {step.kind === "fix" && <span className={s.badge}><IconWrench size={12} />고치기</span>}
        {!KNOWN_KINDS.has(step.kind) && step.kind !== step.title && <span className={s.phase}>{step.kind}</span>}
        {!step.unit && phase && phase !== step.title && <span className={s.phase}>{phase}</span>}
      </header>
      <div className={s.lead}>
        <p className={s.action}>{said}</p>
        {step.keep && <WordHints hints={wordHints(visual?.design, said, step.parts.find((x) => visual?.design?.build?.blueprint.components.some((c) => c.ref === x.ref && c.type === "board"))?.ref)} />}
        {step.cuts && step.cuts.length > 0 && !step.join && !again && <StepCuts cuts={step.cuts} strip={step.strip} />}
        {step.cutList && (!step.groups?.includes("power") || step.groups[line] === "power") && <PrepareCuts list={step.cutList} />}
        {lines && lines.length > 1 && <div className={s.dots} aria-label={`${line + 1}/${lines.length}`}>{lines.map((_, i) => <i key={i} data-on={i === line} />)}{!review && line > 0 && <button type="button" className={s.lineBack} onClick={() => go(line - 1)}><IconRedo size={13} />앞 줄</button>}</div>}
      </div>
      {step.join && <JoinTable step={step} onTick={review ? undefined : onTick} />}
      {step.turnOn && <TurnOnList key={step.id} step={step} busy={busy} onCheck={review ? undefined : onCheck} />}
      {again && <RepeatCard key={step.id} step={step} busy={busy} onCheck={review ? undefined : onCheck} onPlan={review ? undefined : onPlan} picture={drawing} dock={review ? undefined : dock} />}
      {slotNow && <div className={s.slot}>{slot}</div>}
      {!again && !sameUpload && (foldPicture ? <details className={s.pictureFold}><summary>그림</summary>{drawing()}</details> : drawing())}
      <div className={s.body}>
        {/* 부품은 그림에 있으니 글로 다시 적지 않는다. 도구만 적는다 */}
        {/* 꺼내 놓기는 도구를 꺼내는 줄에서만 적는다: 다른 줄에서는 주의할 점을 밀어낸다 */}
        {step.tools.length > 0 && (!step.groups || step.groups[line] === "tools") && <div className={s.chips}>{step.tools.map((t) => <span key={t} className={s.chip}><IconWrench size={13} />{t}{step.optionalTools?.includes(t) && " (있으면 좋아요)"}</span>)}</div>}
        {!review && line === 0 && (current.missing?.length ?? 0) > 0 && <p className={s.missing} role="status"><IconWrench size={15} /><span>{josa(current.missing!.join(", "), "이가")} 없다고 했어요. 이 단계에서 써요. 먼저 챙겨요.</span></p>}
        {stuck && (
          <div className={s.first} data-urgent={stopped} role="status">
            <div className={s.firstTop}><IconHand size={14} />{stopped ? "멈춤" : "먼저 해 보기"}<span className={s.sent}><IconSend size={13} />대장에게 보냄</span></div>
            <p>{stuck.firstAid}</p>
          </div>
        )}
        <ul className={s.notes} ref={notes}>
          {step.safety.map((x) => <li key={x.domain} className={`${s.note} ${s.safe}`}><span><SafetyIcon domain={x.domain} size={16} /></span><span>{x.line}</span></li>)}
          {step.button && said.includes(step.button.name) && <li className={`${s.note} ${s.tip}`}><span><IconHand size={16} /></span><span>{step.button.note}</span></li>}
          {waits && <li className={`${s.note} ${s.tip}`}><span><IconClock size={16} /></span><span>{josa(waits.label, "은는")} 손을 놓고 기다려요. 조립 시간에는 들어 있지 않아요.</span></li>}
          {step.live === "helper" && <LiveLink onLink={setLink} />}
          {lastLine && step.doneLook.trim() && <li className={`${s.note} ${s.ok}`}><span><IconCheck size={16} /></span><span><span className={s.sr}>다 된 모습: </span>{step.doneLook}</span></li>}
          {step.mistake.trim() && <li className={`${s.note} ${s.slip}`}><span><IconWarn size={16} /></span><span><span className={s.sr}>흔한 실수: </span>{step.mistake}</span></li>}
          {!review && handed && <li className={`${s.note} ${s.tip}`}><span><IconSend size={16} /></span><span>달그락이 맡긴 일이에요. 끝내면 달그락에게도 알려요.</span></li>}
        </ul>
        {step.more && step.more.length > 0 && <details className={s.more}><summary>자세히</summary>{step.more.map((x) => <p key={x}>{x}</p>)}</details>}
        {!review && talk && <TalkList {...talk} />}
        {error && <p className={s.error} role="alert">{error}</p>}
      </div>
      {review ? (
        <div className={s.actions}>
          {lines && lines.length > 1 && <button type="button" className={`${s.btn} ${s.ghost}`} onClick={() => go((line + 1) % lines.length)}>다음 줄<IconNext /></button>}
          <button type="button" className={`${s.btn} ${s.primary}`} onClick={review.onClose}>지금 단계로<IconNext /></button>
        </div>
      ) : sheet ? (
        <div className={s.sheet} ref={panel}>
          <div className={s.sheetTop}><IconHand size={16} />막혔어요<button type="button" aria-label="닫기" onClick={() => setSheet(false)}><IconClose /></button></div>
          <div className={s.symptoms} role="group" aria-label="증상">
            {current.symptoms.map((x) => { const Icon = SYMPTOM_ICON[x.icon] ?? IconDot; return <button key={x.id} type="button" className={s.chipBtn} aria-pressed={symptom === x.id} onClick={() => setSymptom(symptom === x.id ? null : x.id)}><Icon size={15} />{x.label}</button>; })}
          </div>
          {/* 문제가 생기면: 증상을 고르면 바로 해 볼 것이 그 자리에 나온다. 보내면 대장이 이어서 본다 */}
          {(() => { const picked = current.symptoms.find((x) => x.id === symptom); return picked ? <p className={s.aid} data-urgent={!!picked.urgent} role="status"><IconHand size={16} /><span><span className={s.sr}>먼저 해 보기: </span>{picked.firstAid}</span></p> : step.check?.ifNot ? <p className={s.aid} role="status"><IconHand size={16} /><span>{step.check.ifNot}</span></p> : null; })()}
          {/* 증상은 골라도 되고 안 골라도 된다. 고르지 않으면 그냥 물어보기다 */}
          <AskRow text={text} photo={photo} busy={busy} placeholder="한마디 (선택)" onText={setText} onPhoto={(f) => void pickPhoto(f)} onSend={send} />
          {symptom && <button type="button" className={`${s.btn} ${s.primary}`} disabled={busy} onClick={send}><IconSend size={16} />보내기</button>}
        </div>
      ) : (<>
        {slot && !slotFirst && <div className={s.slot}>{slot}</div>}
        {unlinked ? <div className={s.actions} data-ask="true"><div className={s.skipAsk} role="alertdialog" ref={(el) => el?.scrollIntoView({ block: "nearest" })} aria-label="연결 확인"><p>{link == null ? "연결 상태를 아직 못 봤어요." : "연결이 안 됐어요."} 그래도 {current.next ? "넘어갈까요" : "마칠까요"}?</p><div><button type="button" className={`${s.btn} ${s.primary}`} onClick={() => setUnlinked(false)}>연결 다시 보기</button><button type="button" className={s.btn} disabled={busy} onClick={() => { setUnlinked(false); next(); }}>{current.next ? "그래도 넘어가기" : "그래도 마치기"}</button></div></div></div> : ask ? <div className={s.actions} data-ask="true">{ask}</div> : <div className={s.actions}>
          {onAsk && <AskRow text={text} photo={photo} busy={busy} onText={setText} onPhoto={(f) => void pickPhoto(f)} onSend={() => void question()} onCall={onCall} />}
          {stuck && onUnstuck
            ? <button type="button" className={`${s.btn} ${s.ghost}`} disabled={busy} onClick={() => onUnstuck(stuck.id)}><IconCheck size={16} />풀렸어요</button>
            : <button type="button" className={`${s.btn} ${s.ghost}`} disabled={busy} onClick={() => setSheet(true)}><IconHand size={16} />막혔어요</button>}
          {/* 타는 냄새·연기는 한 번에: 누르면 할 일이 바로 보인다 */}
          {urgent && !stuck && <button type="button" className={`${s.btn} ${s.hot}`} aria-label={urgent.label} title={urgent.label} onClick={() => { setSymptom(urgent.id); setSheet(true); }}><IconFlame size={18} /><small>{urgent.label}</small></button>}
          {/* 붙어 있는 단추 줄 밑에 주의할 점이 가렸을 때만. 그림 하나로 자리를 아낀다 */}
          {below && !slot && <button type="button" className={`${s.btn} ${s.below}`} aria-label="주의할 점" title="주의할 점" onClick={showMistake}><IconWarn size={18} /><small>주의</small></button>}
          {again && <span className={s.dock} ref={setDock} />}
          {!(noNext && lastLine) && !short && <button type="button" className={`${s.btn} ${slotNow && nextLabel ? s.ghost : s.primary}`} disabled={busy || stopped} onClick={nextOrAsk}>{again && again.made < again.total ? "나머지는 나중에" : step.turnOn && (step.ticks?.on.length ?? 0) < step.turnOn.length ? "다 켜짐" : lastLine && nextLabel ? nextLabel : waits ? "다 기다렸어요" : "다음"}<IconNext /></button>}
        </div>}
      </>)}
    </section>
  );
}
