"use client";

import type { LocalProject } from "../../lib/project-types";
import { BodyShapeView } from "../body-shape-view";
import { useEffect, useMemo, useRef, useState } from "react";
import type { BenchApi } from "../bench/bench-scene";
import BenchLabels from "../bench/bench-labels";
import "../bench/bench.css";
import { conceptSolids, mannequinSolids, BODY_MODEL, type ConceptSketch } from "../../lib/concept";
import { bodyForRegion, pickRenderer, sceneKey, withInnerParts, type BuildScene, type InnerPart, type StepScene } from "../../lib/build-guide/scene";
import type { ShapeRecord } from "../../lib/shape/record";
import Mockup3D from "../mockup-3d";
import { Stage } from "../mockup-view";
import { PartsBoard, placeParts } from "../parts-board";
import { IconClose } from "../icons";
import { IconRedo } from "./icons";
import ComputerStage from "./computer-scene";
import HowToCard from "./howto-card";
import type { ComputerRole, HowTo } from "../../lib/build-guide/types";
import s from "./build-guide.module.css";

// 지금 단계의 그림. 3D 조립 책상(app/bench)의 장면을 그대로 쓰고, 이번 단계가 손대는 부품과 선만 또렷하게 보인다.
// - 책상 단계(늘어놓기·잇기·놓기·확인): 한 장면을 단계끼리 나눠 쓴다. 단계가 넘어가면 카메라만 옮긴다.
// - 하우징 단계: 외형 기록의 3D 목업을 열어 속을 보인다. 몸에 차는 물건은 몸 위에서 본다.
// - 3D를 못 쓰는 기기: 같은 강조의 평면 그림. 그것도 없으면 그림 한 장. 빈 자리는 없다.

const IconBig = () => <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>;
const IconFit = () => <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3" /></svg>;

export function canWebgl(): boolean {
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; }
}

type Shape = { record: ShapeRecord | null };

function BenchStage({ scene, step, big, onFail }: { scene: BuildScene; step: StepScene; big: boolean; onFail: () => void }) {
  const mount = useRef<HTMLDivElement>(null);
  const api = useRef<BenchApi | null>(null);
  const [ready, setReady] = useState<BenchApi | null>(null);
  const [free, setFree] = useState(false);
  const [replay, setReplay] = useState(0);
  const [band, setBand] = useState({ x: 0, y: 0, w: 0, h: 0 });
  // 그림 위의 단추('맞춤'·'다시'와 '크게 보기'·닫기) 자리에는 이름표를 놓지 않는다
  const buttons = useMemo(() => { const left = free ? 156 : 82, right = big ? 62 : 112, h = big ? 64 : 48, w = band.w + 12; return [{ x: 0, y: 0, w: left, h }, { x: w - right, y: 0, w: right, h }]; }, [free, big, band.w]);
  const kit = scene.kit!;
  const key = useMemo(() => sceneKey(scene), [scene]);
  const failRef = useRef(onFail); failRef.current = onFail;

  useEffect(() => {
    let disposed = false;
    (async () => {
      try {
        const { createBench } = await import("../bench/bench-scene");
        if (disposed || !mount.current) return;
        // 카드 안의 작은 그림이라 늘 가벼운 장면으로 그린다(소품·큰 그림자 없음). 글자는 또렷하게 둔다
        const a = await createBench(mount.current, kit, { hue: 0, light: true, dim: true, cb: { onTarget: () => {}, onPart: () => {}, onFree: (f) => { if (!disposed) setFree(f); }, onFps: (fps) => { if (mount.current) mount.current.dataset.fps = String(Math.round(fps)); } } });
        if (disposed) { a.dispose(); return; }
        a.setChallenge(false);
        api.current = a; setReady(a);
      } catch (e) {
        console.error(e);
        if (!disposed) failRef.current();
      }
    })();
    return () => { disposed = true; api.current?.dispose(); api.current = null; setReady(null); };
    // 장면은 부품 자리나 단계의 동작이 바뀔 때만 다시 만든다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // 단계가 바뀌거나 다시 보기: 앞 단계까지 놓고 이번 단계를 한 번 보여 준다
  useEffect(() => {
    if (!ready || step.bench == null) return;
    ready.goto(Math.min(step.bench, kit.steps.length - 1));
    void ready.play();
  }, [ready, step.bench, replay, kit.steps.length]);

  useEffect(() => {
    const el = mount.current; if (!el) return;
    const measure = () => setBand({ x: 6, y: 6, w: Math.max(0, el.clientWidth - 12), h: Math.max(0, el.clientHeight - 52) });
    measure(); const ro = new ResizeObserver(measure); ro.observe(el); return () => ro.disconnect();
  }, [big]);
  // 크게 보기를 켜고 끄면 칸의 모양이 바뀐다: 이번 단계의 동작이 다시 한가운데 오게 맞춘다
  useEffect(() => { if (!ready) return; const t = window.setTimeout(() => ready.fit(), 120); return () => window.clearTimeout(t); }, [big, ready]);

  return (
    <div className={s.scene3d} ref={mount} data-ready={!!ready} data-step={step.stepId} role="img" aria-label={`3D 그림: ${step.pins.length ? step.pins.map((p) => `${p.partName} ${p.label}`).join(", ") : "부품"}`}>
      {!ready && <div className={s.sceneWait} aria-busy="true" />}
      {ready && band.w > 0 && <BenchLabels api={ready} labels={step.labels} band={band} reserve={buttons} />}
      <div className={s.sceneTools}>
        {free && <button type="button" onClick={() => ready?.fit()} aria-label="맞춤"><IconFit />맞춤</button>}
        <button type="button" onClick={() => setReplay((n) => n + 1)} aria-label="다시 보기"><IconRedo size={15} />다시</button>
      </div>
    </div>
  );
}

function FlatStage({ scene, step }: { scene: BuildScene; step: StepScene }) {
  const board = scene.board!, flat = step.flat!;
  const placed = useMemo(() => placeParts(board.parts.filter((p) => flat.placed.includes(p.ref))), [board.parts, flat.placed]);
  const fresh = new Set(flat.fresh.length ? flat.fresh : step.focus);
  return (
    <div className={s.sceneFlat} data-step={step.stepId}>
      <PartsBoard base={board.base} placed={placed} label="" plain replayKey={step.stepId}
        wires={flat.wires.map((w) => ({ from: w.from, to: w.to, stroke: w.stroke, fresh: w.fresh }))}
        freshRefs={fresh} pastRefs={new Set(flat.placed.filter((r) => !fresh.has(r) && !step.focus.includes(r)))} activePins={new Set(flat.activePins)} />
    </div>
  );
}

function BodyStage({ shape, concept, step, projectId, regions, inner, onFail }: { shape: Shape | null; inner: InnerPart[]; concept: ConceptSketch | null; step: StepScene; projectId: string; regions: Array<{ id: string; name: string }>; onFail: () => void }) {
  // 외형 기록에 부품 자리가 없으면 회로의 부품을 몸체 안에 실제 크기로 넣어 보인다 (넣는 것이 보여야 한다)
  const record = useMemo(() => (shape?.record ? withInnerParts(shape.record, inner) : null), [shape, inner]);
  const worn = !!concept && (step.kind === "worn" || !record);
  const [onBody, setOnBody] = useState(worn);
  useEffect(() => { setOnBody(worn); }, [worn, step.stepId]);
  const selected = useMemo(() => (record ? bodyForRegion(record.bodies, regions.find((r) => r.id === step.regionId)) : []), [record, regions, step.regionId]);
  const failed = useMemo(() => new Set<string>(), []);
  // 대 보기·고정은 속이 보이게 열어 두고, 덮기는 거의 닫힌 모습으로
  const open = step.stepId.includes(":fit") ? 0.75 : step.kind === "worn" ? 0 : /:join:|:put|^housing:[^:]+$/.test(step.stepId) ? 0.4 : 0.55;
  return (
    <div className={s.sceneBody} data-step={step.stepId} data-view={onBody && concept ? "worn" : "inside"}>
      {onBody && concept
        ? <Mockup3D solids={conceptSolids(concept)} inside={false} zoom={1} resetKey={0} onFail={onFail} closeUp
            models={(concept.assets ?? []).filter((a) => a.model).map((a) => ({ urls: a.model!.urls, label: a.name, position: a.position, rotation: a.rotation, unitMm: a.model!.unitMm, sizeMm: a.sizeMm, opacity: a.model!.opacity, keepColors: a.model!.keepColors, color: a.model!.color, pose: a.model!.pose, highlight: a.model!.highlight }))}
            meshes={(concept.assets ?? []).filter((a) => a.upload).map((a) => ({ url: `/api/projects/${projectId}/uploads/${a.upload!.id}?preview=1`, label: a.name, position: a.position, rotation: a.rotation, origin: a.upload!.origin, scale: a.upload!.scale, sizeMm: a.sizeMm, opacity: a.upload!.opacity, color: a.upload!.color }))}
            body={concept.mannequinMm ? { url: BODY_MODEL.url, modelHeightM: BODY_MODEL.heightM, heightMm: concept.mannequinMm, fallback: mannequinSolids(concept.mannequinMm) } : undefined} />
        : record && <Stage record={record} failed={failed} selected={selected} mode="explode" amount={open} spin={false} reference={false} refKind="hand" dark={false} onFail={onFail} />}
      {concept && record && (
        <div className={s.sceneSwitch} role="group" aria-label="보기">
          <button type="button" aria-pressed={!onBody} onClick={() => setOnBody(false)}>속</button>
          <button type="button" aria-pressed={onBody} onClick={() => setOnBody(true)}>착용</button>
        </div>
      )}
    </div>
  );
}

/** 몸 위에 올려 본 스케치: 사람 몸 에셋이나 사람 모형이 든 3D 스케치 가운데 가장 나중 것 */
export function wornConcept(concepts: ConceptSketch[] | undefined): ConceptSketch | null {
  const hit = [...(concepts ?? [])].reverse().find((c) => c.kind === "3d" && (c.mannequinMm || (c.assets ?? []).some((a) => /^human\//.test((a as { asset?: string }).asset ?? "") || /사람|몸|human|body/i.test(a.name))));
  return hit ?? null;
}

export default function StepPicture({ scene, step, picture, projectId, concepts, regions, revision, howto, role, caption, line = 0, own, shape: only }: {
  /** 대장이 직접 만든 몸체 모양과, 이 단계에서 보일 조각 */
  own?: Pick<LocalProject, "id" | "bodyDesign" | "productForm"> | null;
  shape?: { pieces: string[]; parts: string[] };
  /** 여러 줄로 넘기는 단계의 지금 줄: 줄마다 다른 그림이 있으면 그것을 보인다 */
  line?: number;
  /** 크게 볼 때 그림 위에 함께 보일 이 단계의 할 일 */
  caption?: string;
  /** 노트북에서 하는 단계의 따라 하기 카드 */
  howto?: HowTo;
  role?: ComputerRole;
  scene: BuildScene | null;
  /** 이 단계의 장면. 없으면 그림 한 장 */
  step: StepScene | null;
  /** 서버가 그린 그림(SVG). 3D가 없을 때와 코드·동작 확인 단계에 쓴다 */
  picture: string;
  projectId?: string;
  concepts?: ConceptSketch[];
  regions?: Array<{ id: string; name: string }>;
  revision?: string | number;
}) {
  const [webgl, setWebgl] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  const [big, setBig] = useState(false);
  const [shape, setShape] = useState<Shape | null>(null);
  useEffect(() => { setWebgl(canWebgl()); }, []);
  const wantsBody = step?.kind === "body" || step?.kind === "worn";
  const concept = useMemo(() => (scene?.wearable ? wornConcept(concepts) : null), [scene?.wearable, concepts]);
  // 외형 기록은 하우징 단계에 처음 올 때 한 번 읽는다
  useEffect(() => {
    if (!wantsBody || !projectId) return;
    let off = false;
    fetch(`/api/projects/${encodeURIComponent(projectId)}/shape`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d: Shape | null) => { if (!off) setShape(d ?? { record: null }); }).catch(() => { if (!off) setShape({ record: null }); });
    return () => { off = true; };
  }, [wantsBody, projectId, revision]);
  useEffect(() => { if (!big) return; const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setBig(false); }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [big]);

  const hasShape = !!shape?.record?.bodies.length || (!!concept && wantsBody);
  // 3D를 쓸 수 있는지 알기 전(첫 그리기)과 외형 기록을 읽는 동안에는 그림 한 장을 먼저 보인다
  const how = webgl == null ? "picture" : pickRenderer(step, { webgl: webgl && !failed, hasKit: !!scene?.kit, hasShape });
  // 외형 기록이 없는 몸체 단계: 하우징 계획의 도형을 씌우는 책상 장면으로 보인다 (그림 한 장보다 낫다)
  const altAt = step && wantsBody && how === "picture" && webgl && !failed && shape && scene?.alt ? scene.alt.index[step.stepId] : undefined;
  const altScene = useMemo(() => (scene?.alt ? { ...scene, kit: scene.alt.kit } : null), [scene]);
  const altStep = useMemo(() => (step && altAt != null ? { ...step, bench: altAt, labels: [], focus: [] } : null), [step, altAt]);
  const three = how === "bench" || how === "body" || how === "computer" || !!altStep;
  if (only && own?.bodyDesign && webgl) return <div className={s.picture} data-how="shape"><BodyShapeView project={own} only={only} /></div>;
  // 따라 하기 카드가 있는 단계는 3D를 알기 전에도 카드를 보인다(빈 띠가 없다)
  if (howto && (how === "howto" || how === "picture")) return <div className={s.picture} data-how="howto"><HowToCard howto={howto} role={role} projectId={projectId} /></div>;

  return (
    <div className={s.picture} data-how={altStep ? "bench" : how} data-big={big && three}>
      {altStep && altScene && <BenchStage scene={altScene} step={altStep} big={big} onFail={() => setFailed(true)} />}
      {how === "bench" && <BenchStage scene={scene!} step={step!} big={big} onFail={() => setFailed(true)} />}
      {how === "computer" && (step?.computer || step?.stage) && <ComputerStage line={line} input={step.computer} stage={step.stage?.lines?.[line] ?? step.stage} stepId={step.stepId} big={big} onFail={() => setFailed(true)} />}
      {how === "flat" && <FlatStage scene={scene!} step={step!} />}
      {how === "body" && <BodyStage shape={shape} concept={concept} step={step!} projectId={projectId ?? ""} regions={regions ?? []} inner={scene?.inner ?? []} onFail={() => setFailed(true)} />}
      {/* 그림은 서버가 회로 기록에서 만든 SVG다(글자는 모두 이스케이프됨, 바깥 그림 없음) */}
      {how === "picture" && !altStep && <div className={s.svg} dangerouslySetInnerHTML={{ __html: picture }} />}
      {three && big && caption && <p className={s.sceneCaption} data-caption="">{caption}</p>}
      {three && (big
        ? <button type="button" className={s.sceneClose} onClick={() => setBig(false)} aria-label="닫기"><IconClose /></button>
        : <button type="button" className={s.sceneBig} onClick={() => setBig(true)}><IconBig />크게 보기</button>)}
    </div>
  );
}
