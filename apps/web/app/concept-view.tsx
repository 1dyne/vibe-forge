"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { liveDocument } from "../lib/live-concept";
import type { LocalProject } from "../lib/project-types";
import { ANCHORS, BODY_MODEL, conceptColor, conceptSolids, conceptTag, mannequinSolids, type ConceptPart, type ConceptSketch } from "../lib/concept";
import { agentName } from "../lib/workflow";
import Mockup3D from "./mockup-3d";

// 스케치: 아이디어를 이야기하며 달그락이 띄운 3D 도형이나 그림. 확정된 설계가 아니다.
// 가장 최근 것을 크게 보이고, 앞서 그린 것은 위의 이름표로 바꿔 본다.

export function ConceptView({ project }: { project: LocalProject }) {
  const all = [...(project.concepts ?? [])].reverse();
  const [pick, setPick] = useState<string | null>(null);
  const concept = all.find((c) => c.id === pick) ?? all[0];
  if (!concept) return null;
  return <div className="concept-view">
    <div className="artifact-title"><span className="pill">{conceptTag(concept)}</span><h3>{concept.title}</h3></div>
    {all.length > 1 && <div className="concept-tabs" role="tablist" aria-label="스케치 고르기">{all.map((c) => <button type="button" role="tab" key={c.id} aria-selected={c.id === concept.id} className={c.id === concept.id ? "active" : ""} onClick={() => setPick(c.id)}>{c.title}</button>)}</div>}
    {concept.note && <p className="concept-note">{concept.note}</p>}
    {concept.kind === "live" ? <ConceptLive key={concept.id + concept.createdAt} concept={concept} /> : concept.kind === "3d" ? <Concept3D key={concept.id + concept.createdAt} concept={concept} projectId={project.id} /> : concept.image && <a className="concept-image" href={concept.image.dataUrl} download={concept.image.name}><img src={concept.image.dataUrl} alt={concept.title} /></a>}
    <p className="muted">{agentName(concept.by, false)}이 이야기하려고 그린 그림이에요. 치수와 자리는 어림이고, 확정된 설계가 아니에요. 옮기거나 빼고 싶은 곳은 대화에서 말해 주세요.</p>
  </div>;
}

/** 작동 목업: 달그락이 짠 코드를 격리된 틀에서 돌린다. 틀은 달그락 화면·쿠키·바깥 주소에 닿지 못한다 (lib/live-concept.ts) */
function ConceptLive({ concept }: { concept: ConceptSketch }) {
  const [run, setRun] = useState(0);
  const [big, setBig] = useState(false);
  // 접혀 있는 칸(휴대폰에서 대화를 보는 중)에서는 폭이 0이다. 그때 시작한 목업은 카메라 값이 깨져 펴도 빈 화면으로 남는다: 자리가 생긴 뒤에 시작한다
  const box = useRef<HTMLDivElement>(null), [open, setOpen] = useState(false);
  useEffect(() => {
    const el = box.current; if (!el || open) return;
    const watch = new ResizeObserver(() => { if (el.clientWidth > 0) setOpen(true); });
    watch.observe(el); return () => watch.disconnect();
  }, [open]);
  const doc = useMemo(() => liveDocument(concept.html ?? "", typeof window === "undefined" ? "" : window.location.origin), [concept.html]);
  return <div ref={box} className={big ? "mockup-view concept-live big" : "mockup-view concept-live"}>
    <div className="view-toolbar"><span /><span><button onClick={() => setRun((n) => n + 1)}>다시</button> <button onClick={() => setBig((b) => !b)}>{big ? "작게" : "크게"}</button></span></div>
    {!open ? <div className="concept-live-frame" /> : <iframe key={run} className="concept-live-frame" title={concept.title} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={doc} />}
    {!!concept.keeps?.length && <div className="concept-keeps"><b>정한 것</b><ul>{concept.keeps.map((k, i) => <li key={i}>{k}</li>)}</ul></div>}
  </div>;
}

/** 상상하기의 큰 자리에 맨 먼저 보이는 완성품의 모습 (app/forge-tabs.tsx FormSlot) */
export function LookStage({ concept, onDetail }: { concept: ConceptSketch; /** 그림 한 장이면 눌러서 크게 연다 */ onDetail: () => void }) {
  return <div className="look-stage">
    {concept.kind === "live" ? <ConceptLive key={concept.id + concept.createdAt} concept={concept} /> : concept.image && <button type="button" className="mini-mock is-image" aria-label={`${concept.title} 크게 보기`} onClick={onDetail}><img src={concept.image.dataUrl} alt={concept.title} /></button>}
    <p className="muted">어림 모습이에요. 바꾸고 싶은 곳은 대화에서 말해 주세요.</p>
  </div>;
}

/** 상상하기의 큰 3D 자리에 쓰는 스케치 그림 (app/forge-tabs.tsx MockupSlot) */
export function ConceptStage({ concept, projectId, say, cables }: { concept: ConceptSketch; /** 보드와 다른 물건을 잇는 케이블(lib/wear-band.ts) */ cables?: ConceptPart[]; projectId: string; /** 부품을 부르는 이름을 화면의 다른 곳과 맞춘다 */ say?: (text: string) => string }) {
  return <Concept3D key={concept.id + concept.createdAt} concept={concept} projectId={projectId} say={say} cables={cables} />;
}

function Concept3D({ concept, projectId, say = (t) => t, cables = [] }: { concept: ConceptSketch; cables?: ConceptPart[]; projectId: string; say?: (text: string) => string }) {
  const [webgl, setWebgl] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [resetKey, setResetKey] = useState(0);
  const parts = concept.parts ?? [];
  // 몸에 찬 그림은 몸 전체가 아니라 찬 자리에서 연다(물건이 화면의 3분의 1쯤 되게)
  const worn = (concept.parts?.length ?? 0) > 0 && (concept.assets ?? []).some((a) => a.asset.startsWith("human/"));
  return <div className="mockup-view">
    {webgl ? <>
      <div className="view-toolbar"><span>드래그로 돌려 보기 · 도형을 누르면 이름이 나와요</span><button onClick={() => { setZoom(1); setResetKey((k) => k + 1); }}>시점 초기화</button></div>
      <Mockup3D smooth closeUp={worn} solids={conceptSolids(concept, cables)} models={(concept.assets ?? []).filter((a) => a.model).map((a) => ({ urls: a.model!.urls, label: a.name, position: a.position, rotation: a.rotation, unitMm: a.model!.unitMm, sizeMm: a.sizeMm, opacity: a.model!.opacity, keepColors: a.model!.keepColors, color: a.model!.color, pose: a.model!.pose, highlight: a.model!.highlight }))} meshes={(concept.assets ?? []).filter((a) => a.upload).map((a) => ({ url: `/api/projects/${projectId}/uploads/${a.upload!.id}?preview=1`, label: a.name, position: a.position, rotation: a.rotation, origin: a.upload!.origin, scale: a.upload!.scale, sizeMm: a.sizeMm, opacity: a.upload!.opacity, color: a.upload!.color }))} body={concept.mannequinMm ? { url: BODY_MODEL.url, modelHeightM: BODY_MODEL.heightM, heightMm: concept.mannequinMm, fallback: mannequinSolids(concept.mannequinMm) } : undefined} inside={false} zoom={worn ? zoom * 1.8 : zoom} resetKey={resetKey} onFail={() => setWebgl(false)} />
      <label className="zoom-slider">확대 <input aria-label="3D 확대" type="range" min=".5" max="2.4" step=".05" value={zoom} onChange={(e) => setZoom(Number(e.target.value))} /></label>
    </> : <p className="notice">이 기기에서는 3D를 그리지 못해요. 아래 목록으로 자리를 확인해 주세요.</p>}
    <ul className="concept-legend">{(concept.assets ?? []).map((a, i) => <li key={`a${i}`}><i style={{ background: a.upload?.color ?? a.model?.color ?? "#D9DEDB" }} aria-hidden="true" /><b>{a.name}</b><span>{[a.upload ? "올린 외형 파일" : "기본 제공 에셋", `${a.sizeMm.join("×")}mm`].join(" · ")}</span></li>)}{parts.map((p, i) => <li key={i}><i style={{ background: conceptColor(p, i) }} aria-hidden="true" /><b>{say(p.name)}</b><span>{[p.anchor ? ANCHORS[p.anchor] : null, worn && /밴드|스트랩|띠/.test(p.name) ? "감은 크기" : null, `${p.size.map((v) => Math.round(v)).join("×")}mm`, p.note].filter(Boolean).join(" · ")}</span></li>)}{cables.length > 0 && <li><i style={{ background: cables[0].color }} aria-hidden="true" /><b>{cables[0].name}</b><span>보드와 이어요</span></li>}</ul>
  </div>;
}

/** 대화 안의 스케치: 달그락이 "작업대에 띄웠어요"라고 한 답 바로 아래에 그림을 보이고, 누르면 작업대에서 크게 연다 */
export function ConceptInChat({ concepts, onOpen }: { concepts: ConceptSketch[]; onOpen: () => void }) {
  return <div className="concept-chat">{concepts.map((c) => <button type="button" key={c.id} className="concept-chip" onClick={onOpen} title="작업대에서 크게 보기">
    {c.kind === "image" && c.image ? <img src={c.image.dataUrl} alt={c.title} /> : <span className="concept-chip-3d" aria-hidden="true">{c.kind === "live" ? "▶" : "3D"}</span>}
    <span><small>{conceptTag(c)}</small><b>{c.title}</b><em>{c.kind === "live" ? "작업대에서 움직여 보기 →" : c.kind === "3d" ? "작업대에서 돌려 보기 →" : "작업대에서 크게 보기 →"}</em></span>
  </button>)}</div>;
}
