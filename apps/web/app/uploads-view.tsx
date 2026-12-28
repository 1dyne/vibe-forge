"use client";
import { useEffect, useRef, useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { footprint } from "../lib/form-check";
import { fabLabel } from "../lib/housing-words";
import { uploadFit } from "../lib/uploads/fit";
import { HOLLOW_LABEL, hollowGuide, hollowedLines } from "../lib/uploads/hollow";
import { printToleranceOf, proposeSplit } from "../lib/housing-make";
import { uploadDownloadUrl } from "../lib/uploads/link";
import { FORMAT_LABEL, FORMAT_SUPPORT, REFUSED_FORMATS, needsScale, sizeText, type HollowJoint, type ShapeUpload } from "../lib/uploads/types";
import Upload3D, { type OverlayBox, type Section } from "./upload-3d";
import { Shape3dMaker } from "./shape3d-maker";
import { UploadScale } from "./upload-scale";
import { CONVERT_NOTE } from "../lib/uploads/convert-note";

// 외형 파일 올리기: 사람이 STL·3MF·STEP을 올리고, 서버가 잰 치수·검사 결과를 보고, 3D로 돌려 보고,
// 안 부품과 겹쳐 보고, 하우징 부위의 제작 파일로 잇는다. 달그락(AI)이 만들어 넘긴 외형 파일(put_project_file)도 여기에 함께 보인다.
const SEVERITY = { blocked: ["fail", "꼭 고칠 것"], warning: ["unknown", "주의"], info: ["", "참고"] } as const;

export function UploadsView({ project, onProject, connectorOnly = false }: { project: LocalProject; onProject?: (p: LocalProject) => void; connectorOnly?: boolean }) {
  // 보관만 하는 파일(PDF·DXF·zip 등)은 '파일' 문서에서 본다 (hand-files-view.tsx)
  const uploads = (project.uploads ?? []).filter((u) => u.format !== "file");
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [origin, setOrigin] = useState("");
  const shapeFiles = project.referenceBuild?.shapeFiles ?? [];
  const waiting = shapeFiles.filter((f) => !uploads.some((u) => u.originFileId === f.id));
  const talk = connectorOnly ? "쓰고 계신 AI 대화창" : "왼쪽 대화창";

  async function send(path: string, init: RequestInit, label: string) {
    setBusy(label); setError("");
    try {
      const res = await fetch(path, init);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.error ?? "하지 못했어요. 다시 해 주세요."); else onProject?.(body.project);
    } catch { setError("하지 못했어요. 연결을 확인하고 다시 해 주세요."); }
    setBusy("");
  }
  async function upload(files: FileList | null) {
    for (const file of Array.from(files ?? [])) {
      const query = new URLSearchParams({ name: file.name, ...(origin ? { origin } : {}) });
      await send(`/api/projects/${project.id}/uploads?${query}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: file }, `${file.name}을 읽고 있어요`);
    }
    setOrigin("");
    if (input.current) input.current.value = "";
  }
  const patch = (u: ShapeUpload, body: Record<string, unknown>, label: string) => send(uploadDownloadUrl(project.id, u.id), { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, label);

  return <div className="plan-view uploads-view">
    <div className="artifact-title"><span className="pill">외형 파일</span><h3>따로 만든 외형 올리기</h3></div>
    <p>캐릭터 모양처럼 달그락의 도형으로 만들 수 없는 외형이나, 공개된 원작의 외형 파일을 여기에 올려요. 올린 파일은 달그락 서버가 직접 읽어 치수와 닫힌 면을 확인해요.</p>
    {waiting.length > 0 && <div className="notice"><b>원작에서 받아 올릴 파일 {waiting.length}개</b><ul>{waiting.map((f) => <li key={f.id}>{f.name} <span className="muted">· {f.what}</span> {f.url ? <a href={f.url} target="_blank" rel="noopener noreferrer">받을 주소</a> : <span className="muted">받을 주소를 원작에서 확인하지 못했어요</span>}</li>)}</ul><p className="muted">달그락 서버는 원작의 파일을 대신 내려받지 않아요. 직접 받아서 아래에 올려 주세요.</p></div>}
    <Shape3dMaker project={project} onProject={onProject} />
    <form className="uploads-add" onSubmit={(e) => e.preventDefault()}>
      {shapeFiles.length > 0 && <label>원작의 어느 파일인가요<select value={origin} onChange={(e) => setOrigin(e.target.value)}><option value="">원작 파일이 아니에요 (직접 만든 것)</option>{shapeFiles.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
      <label className="uploads-pick">파일 고르기 (STL · 3MF · STEP · GLB · OBJ)<input ref={input} type="file" accept=".stl,.3mf,.step,.stp,.glb,.obj" multiple disabled={!!busy || !onProject} onChange={(e) => upload(e.target.files)} /></label>
      {busy && <p className="muted" role="status">{busy}…</p>}
      {error && <p className="notice" role="alert">{error}</p>}
      <details><summary>올릴 수 있는 형식</summary><ul>{FORMAT_SUPPORT.map((f) => <li key={f.format}><b>{f.label}</b> {f.does}</li>)}<li>{REFUSED_FORMATS}</li></ul></details>
    </form>
    {uploads.length === 0 && <p className="muted">아직 올린 파일이 없어요.</p>}
    {uploads.map((u) => <UploadCard key={u.id} project={project} upload={u} busy={!!busy || !onProject} onPatch={patch} onProject={onProject} onDelete={() => { if (confirm(`'${u.name}'을 지울까요? 부위에 이어 뒀다면 그 부위는 달그락이 만든 파일로 돌아가요.`)) send(uploadDownloadUrl(project.id, u.id), { method: "DELETE" }, "지우고 있어요"); }} talk={talk} />)}
  </div>;
}

function UploadCard({ project, upload: u, busy, onPatch, onProject, onDelete, talk }: { project: LocalProject; upload: ShapeUpload; busy: boolean; onPatch: (u: ShapeUpload, body: Record<string, unknown>, label: string) => void; onProject?: (p: LocalProject) => void; onDelete: () => void; talk: string }) {
  const [parts, setParts] = useState(true);
  const [clear, setClear] = useState(true);
  const m = u.measure;
  const fit = uploadFit(project, u);
  const regions = project.housing?.regions ?? [];
  const internals = project.productForm?.internals ?? [];
  const boxes: OverlayBox[] = internals.map((i) => ({ label: `${i.ref} ${i.label}`, size: footprint(i), at: i.position }));
  const shapeFiles = project.referenceBuild?.shapeFiles ?? [];
  const problems = u.findings.filter((f) => f.severity !== "info");
  return <article className="upload-card">
    <header><b>{u.name}</b><span className="pill">{FORMAT_LABEL[u.format]}</span>{u.by === "ai" && <span className="pill">달그락이 만듦</span>}{m && <span className={`pill ${m.watertight ? "pass" : "unknown"}`}>{m.watertight ? "닫힌 면" : "닫히지 않은 면이 있어요"}</span>}{u.regionId && <span className="pill pass">부위에 이어짐</span>}</header>
    {m ? <>
      <div className="view-toolbar"><span>{sizeText(m.sizeMm)}</span>{boxes.length > 0 && <button type="button" aria-pressed={parts} onClick={() => setParts(!parts)}>{parts ? "부품 숨기기" : "부품 겹쳐 보기"}</button>}<button type="button" aria-pressed={clear} onClick={() => setClear(!clear)}>{clear ? "겉모습 보기" : "속 비쳐 보기"}</button></div>
      <Upload3D url={`${uploadDownloadUrl(project.id, u.id)}?preview=1&v=${u.sha256.slice(0, 8)}`} boxes={boxes} showParts={parts && boxes.length > 0} seeThrough={clear} />
      <p className="muted">드래그로 돌려 봐요. {boxes.length > 0 ? "짙은 상자가 안 부품이에요. 부품은 외형 바깥 상자의 가운데 바닥에 놓은 그림이라 실제 자리와 다를 수 있어요." : "안 부품 배치가 생기면 겹쳐 볼 수 있어요."}</p>
      <dl className="upload-facts">
        <div><dt>가로 × 세로 × 높이</dt><dd>{m.sizeMm.map((v) => v.toFixed(1)).join(" × ")} mm</dd></div>
        <div><dt>부피 어림</dt><dd>{m.volumeMm3 == null ? "확인하지 못함" : `${(m.volumeMm3 / 1000).toFixed(1)} cm³`}</dd></div>
        <div><dt>삼각형</dt><dd>{m.triangles.toLocaleString("ko-KR")}개{m.encoding ? ` · ${m.encoding === "binary" ? "이진" : "글"} STL` : ""}</dd></div>
        <div><dt>닫힌 면</dt><dd>{m.watertight ? "예" : `아니요 · 열린 모서리 ${m.openEdges}개`}{m.shells > 1 ? ` · 덩어리 ${m.shells}개` : ""}</dd></div>
      </dl>
      {m.volumeMm3 == null && <p className="muted">닫힌 면이 아니면 부피를 믿을 수 없어서 적지 않았어요.</p>}
    </> : <p className="notice">{u.note ?? "이 파일은 치수를 재지 못했어요."}</p>}
    {u.origin && <p className="muted">그림 '{u.origin.image}'에서 {u.origin.tool}로 만든 외형이에요 ({u.origin.license}). 출처와 확인하지 못한 라이선스는 작업대의 '원작과 출처'에 있어요.</p>}
    {u.convertedFrom && <p className="muted">{CONVERT_NOTE[u.convertedFrom]}</p>}
    <UploadScale upload={u} busy={busy} onPatch={onPatch} />
    <div className={`upload-fit ${fit.verdict}`}><b>안에 들어가나요</b><p>{fit.message}</p><p className="muted">{fit.basis}</p></div>
    <InsideGuide project={project} upload={u} busy={busy} onPatch={onPatch} />
    {needsScale(u) ? <p className="muted">먼저 위에서 크기를 정해 주세요. 그다음에 속을 비울 수 있어요.</p> : <HollowMaker project={project} upload={u} busy={busy} boxes={boxes} onProject={onProject} />}
    {problems.length > 0 && <ul className="upload-findings">{problems.map((f, i) => <li key={i}><span className={`pill ${SEVERITY[f.severity][0]}`}>{SEVERITY[f.severity][1]}</span> {f.message}{f.fix && <><br /><small className="muted">고치는 방법: {f.fix}</small></>}</li>)}</ul>}
    {m && problems.length === 0 && <p className="muted">메시 검사에서 문제는 나오지 않았어요. 뽑아서 확인한 것은 아니에요.</p>}
    {u.skipped.length > 0 && <details><summary>하지 못한 검사 {u.skipped.length}개</summary><ul>{u.skipped.map((s, i) => <li key={i}>{s}</li>)}</ul></details>}
    <div className="upload-link">
      <label>이 파일로 만들 하우징 부위<select value={u.regionId ?? ""} disabled={busy || regions.length === 0} onChange={(e) => onPatch(u, { regionId: e.target.value || null }, "부위에 잇고 있어요")}>
        <option value="">잇지 않음</option>{regions.map((r) => <option key={r.id} value={r.id}>{r.name} · {fabLabel(r.method)}</option>)}</select></label>
      {regions.length === 0 && <small className="muted">하우징 부위가 아직 없어요. {talk}에 "올린 외형 파일로 하우징을 정해 줘"라고 말해 주세요.</small>}
      {u.regionId && <small className="muted">이 부위는 달그락이 만든 도형 대신 올린 파일을 제작 파일로 써요.</small>}
      {shapeFiles.length > 0 && <label>원작의 어느 파일인가요<select value={u.originFileId ?? ""} disabled={busy} onChange={(e) => onPatch(u, { originFileId: e.target.value || null }, "적고 있어요")}><option value="">원작 파일이 아니에요</option>{shapeFiles.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
    </div>
    <div className="upload-actions">
      {m && project.productForm?.partsOnly && <button type="button" disabled={busy} onClick={() => onPatch(u, { asOuterForm: true }, "형태로 정하고 있어요")}>이 파일의 바깥 상자를 완성품 형태로 쓰기</button>}
      <a href={uploadDownloadUrl(project.id, u.id)} download={u.name}>내려받기 ↓</a>
      <button type="button" className="ref-remove" disabled={busy} onClick={onDelete}>지우기</button>
    </div>
  </article>;
}

/** 올린 껍데기의 속: 이미 비었는지, 어디가 얼마나 모자란지, 슬라이서에서 비우는 방법, 달그락이 만들어 주는 것 */
function InsideGuide({ project, upload: u, busy, onPatch }: { project: LocalProject; upload: ShapeUpload; busy: boolean; onPatch: (u: ShapeUpload, body: Record<string, unknown>, label: string) => void }) {
  const [error, setError] = useState("");
  if (!u.measure) return null;
  const g = hollowGuide(project, u);
  if (!g.hollow) return <div className="upload-inside"><b>속이 비어 있나요</b><p className="muted">{g.unknown.join(" ")}</p><button type="button" disabled={busy} onClick={() => onPatch(u, { analyzeInside: true }, "속을 재고 있어요")}>속 분석하기</button></div>;
  const tone = g.hollow.kind === "unknown" ? "unknown" : g.hollow.kind === "solid" ? "" : "pass";
  // 받침대는 서버가 그때 만든다. 값이 모자라 못 만들면 이유를 여기에 보여 준다
  async function tray() {
    setError("");
    const res = await fetch(`${uploadDownloadUrl(project.id, u.id)}?kit=tray`);
    if (!res.ok) { setError((await res.json().catch(() => ({}))).error ?? "받침대를 만들지 못했어요."); return; }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a"); a.href = url; a.download = `${u.name.replace(/\.[^.]+$/, "")}-부품받침대.stl`; a.click();
    URL.revokeObjectURL(url);
  }
  return <div className="upload-inside">
    <b>속이 비어 있나요</b> <span className={`pill ${tone}`}>{HOLLOW_LABEL[g.hollow.kind]}</span>
    <p>{g.hollow.why}</p>
    <p className="muted">속을 비우는 방법은 둘이에요. 아래의 '달그락이 속 비우기'를 누르면 서버가 속 빈 파일을 만들어요. 슬라이서에서 직접 비우려면 여기의 안내를 따라 주세요.</p>
    {g.shortage && <div className={`upload-fit ${g.shortage.verdict === "short" ? "short" : ""}`}><b>안쪽 공간</b><p>{g.shortage.text}</p><p className="muted">{g.inner?.basis}</p></div>}
    <details open={g.hollow.kind === "solid"}><summary>슬라이서에서 속 비우고 가르기</summary><ul>{g.slicer.map((s, i) => <li key={i}>{s}</li>)}</ul></details>
    {g.split && <p><b>가르는 자리 제안</b> {g.split.text}</p>}
    <p><b>달그락이 만들어 주는 것</b> {g.kit.text}</p>
    {g.kit.tray && <div className="upload-actions"><button type="button" disabled={busy} onClick={tray}>부품 받침대 STL 받기 ↓</button></div>}
    {error && <p className="notice" role="alert">{error}</p>}
    {g.unknown.length > 0 && <p className="muted">확인하지 못함: {g.unknown.join(" ")}</p>}
  </div>;
}

/** 속 비우기 결과의 맞춤 턱·핀 한눈 표시: 들어갔는지, 끊긴 구간, 핀 수 */
function JointPills({ joint: j }: { joint?: HollowJoint }) {
  if (!j || !j.applied) return <> <span className="pill unknown">턱과 핀 없음 (평평한 면)</span></>;
  return <>
    {" "}<span className={`pill ${j.lip.ok ? "pass" : "unknown"}`}>{j.lip.ok ? "맞춤 턱 있음" : "맞춤 턱 없음"}</span>
    {j.lip.ok && <> <span className={`pill ${j.lip.thinGaps ? "unknown" : "pass"}`}>{j.lip.thinGaps ? `턱이 끊긴 구간 ${j.lip.thinGaps}곳` : "끊긴 구간 없음"}</span></>}
    {" "}<span className={`pill ${j.pins.ok ? "pass" : "unknown"}`}>{j.pins.ok ? `핀 ${j.pins.count}개` : "핀 없음"}</span>
  </>;
}

const AXIS_PICK = [["x", "가로 (왼쪽·오른쪽으로 가름)"], ["y", "세로 (뒤·앞으로 가름)"], ["z", "높이 (아래·위로 가름)"]] as const;
type Axis = "x" | "y" | "z";

/**
 * 달그락이 속 비우기: 사람이 벽 두께와 가르는 자리를 정하고 누르면 서버가 속 빈 파일을 만든다.
 * 서버가 닫힘·부피·벽 두께를 검증한 파일만 나온다. 결과는 단면으로 속을 들여다보고 내려받는다.
 */
function HollowMaker({ project, upload: u, busy, boxes, onProject }: { project: LocalProject; upload: ShapeUpload; busy: boolean; boxes: OverlayBox[]; onProject?: (p: LocalProject) => void }) {
  const m = u.measure, h = u.hollowed;
  const region = project.housing?.regions.find((r) => r.id === u.regionId);
  const regionWall = region?.material.thicknessMm ?? null;
  const proposal = m ? proposeSplit(m.sizeMm, m.bboxMin) : null;
  const [wall, setWall] = useState(regionWall != null ? String(regionWall) : h ? String(h.wallMm) : "");
  const [mode, setMode] = useState<"split" | "whole">(h?.mode ?? "split");
  const [axis, setAxis] = useState<Axis>(h?.split?.ok ? h.split.axis : proposal?.axis ?? "z");
  const [at, setAt] = useState(h?.split?.ok ? String(h.split.askedMm) : proposal ? String(proposal.atMm) : "");
  const knownClearance = region?.toleranceMm ?? printToleranceOf(project);
  const [joint, setJoint] = useState<"auto" | "none">(h?.joint?.asked ?? "auto");
  const [clearance, setClearance] = useState(h?.joint?.clearanceFrom === "person" && h.joint.clearanceMm != null ? String(h.joint.clearanceMm) : "");
  const [show, setShow] = useState<"whole" | "a" | "b">("whole");
  const [drain, setDrain] = useState("");
  const [drainCount, setDrainCount] = useState<1 | 2>(2);
  const [running, setRunning] = useState<{ stage: string; fraction: number; seconds: number } | null>(null);
  const [error, setError] = useState("");
  const [cut, setCut] = useState<Section | null>(null);
  const [parts, setParts] = useState(true);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);
  if (!m) return null;
  const base = uploadDownloadUrl(project.id, u.id);
  const cannot = !m.watertight || m.volumeMm3 == null ? "닫힌 면이 아니라서 서버가 속을 비울 수 없어요. 슬라이서나 CAD에서 메시를 고친 뒤 다시 올려 주세요."
    : m.shells !== 1 ? (u.hollow?.kind === "hollow_closed" ? "이 파일은 이미 속이 비어 있어서 다시 비우지 않아요." : `덩어리가 ${m.shells}개인 파일이에요. 서버의 속 비우기는 닫힌 덩어리 하나일 때만 해요.`) : "";
  const k = { x: 0, y: 1, z: 2 }[axis];
  const pickAxis = (next: Axis) => { setAxis(next); const i = { x: 0, y: 1, z: 2 }[next]; setAt(String(Math.round((m.bboxMin[i] + m.sizeMm[i] / 2) * 10) / 10)); };

  async function run() {
    setError("");
    const wallMm = Number(wall);
    if (!wall.trim() || !Number.isFinite(wallMm) || wallMm <= 0) { setError("벽 두께를 mm로 적어 주세요. 달그락이 대신 고르지 않아요."); return; }
    const body: Record<string, unknown> = { wallMm, mode };
    if (mode === "split") { const atMm = Number(at); if (!at.trim() || !Number.isFinite(atMm)) { setError("가르는 자리를 mm로 적어 주세요."); return; } body.split = { axis, atMm }; body.joint = joint; if (joint === "auto" && knownClearance == null && clearance.trim()) { const c = Number(clearance); if (!Number.isFinite(c) || c <= 0 || c > 3) { setError("끼움 여유는 0보다 크고 3mm 이하인 숫자로 적어 주세요. 턱과 핀 없이 가르려면 '턱 없이'를 골라 주세요."); return; } body.clearanceMm = c; } }
    else if (drain.trim()) { const d = Number(drain); if (!Number.isFinite(d) || d < 0.75) { setError("물 빼는 구멍의 지름은 0.75mm 이상으로 적어 주세요. 구멍을 뚫지 않으려면 비워 두세요."); return; } body.drain = { diameterMm: d, count: drainCount }; }
    const started = Date.now();
    setRunning({ stage: "시작", fraction: 0, seconds: 0 });
    timer.current = setInterval(async () => {
      const seconds = Math.round((Date.now() - started) / 1000);
      try {
        const res = await fetch(`${base}?hollowStatus=1`);
        const p = res.ok ? (await res.json()).progress : null;
        setRunning((now) => now && { stage: p?.stage ?? now.stage, fraction: p?.fraction ?? now.fraction, seconds });
      } catch { setRunning((now) => now && { ...now, seconds }); }
    }, 800);
    try {
      const res = await fetch(base, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) setError(json.error ?? "속을 비우지 못했어요. 다시 해 주세요."); else { setCut(null); setShow("whole"); onProject?.(json.project); }
    } catch { setError("속을 비우지 못했어요. 연결을 확인하고 다시 해 주세요."); }
    if (timer.current) clearInterval(timer.current);
    timer.current = null; setRunning(null);
  }
  async function remove() {
    if (!confirm("서버가 만든 속 빈 파일을 지울까요? 올린 파일은 그대로 있어요.")) return;
    setError("");
    const res = await fetch(`${base}?hollow=1`, { method: "DELETE" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) setError(json.error ?? "지우지 못했어요."); else onProject?.(json.project);
  }
  const off = busy || !!running || !onProject;
  const cutAxis: Axis = cut?.axis ?? (h?.split?.ok ? h.split.axis : axis);
  return <div className="upload-inside upload-hollow">
    <b>달그락이 속 비우기</b>
    <p className="muted">서버가 겉면은 그대로 두고 벽 두께만큼 안쪽에 면을 만들어 속을 비워요. 만든 파일이 닫힌 덩어리인지, 부피와 벽 두께가 계산과 맞는지 서버가 확인하고, 맞지 않으면 파일을 내지 않아요. 벽 두께의 두 배보다 얇은 곳(귀·팔)은 속이 찬 채로 남아요.</p>
    {cannot ? <p className="notice">{cannot}</p> : <form className="hollow-form" onSubmit={(e) => { e.preventDefault(); run(); }}>
      <label>벽 두께 (mm)<input type="number" inputMode="decimal" step="0.1" min="0.8" max="20" value={wall} disabled={off} onChange={(e) => setWall(e.target.value)} placeholder="예: 2" /></label>
      <small className="muted">{regionWall != null ? `이은 부위 '${region!.name}'의 벽 두께 ${regionWall}mm를 넣어 뒀어요. 바꿔도 돼요.` : "이 파일을 이은 부위에 벽 두께가 없어요. 직접 정해 주세요. 달그락의 하우징 벽 권장 값은 2mm이고, 0.8mm보다 얇은 벽은 서버가 만들지 못해요."}</small>
      <fieldset><legend>조각</legend>
        <label><input type="radio" name={`mode-${u.id}`} checked={mode === "split"} disabled={off} onChange={() => setMode("split")} /> 두 쪽으로 가르기 (부품을 넣을 수 있어요)</label>
        <label><input type="radio" name={`mode-${u.id}`} checked={mode === "whole"} disabled={off} onChange={() => setMode("whole")} /> 한 덩어리로 두기</label>
      </fieldset>
      {mode === "split" && <>
        <label>가르는 방향<select value={axis} disabled={off} onChange={(e) => pickAxis(e.target.value as Axis)}>{AXIS_PICK.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>
        <label>가르는 자리 (파일 좌표 mm)<input type="number" inputMode="decimal" step="0.1" value={at} disabled={off} onChange={(e) => setAt(e.target.value)} /></label>
        <small className="muted">이 방향으로 파일은 {m.bboxMin[k].toFixed(1)}mm에서 {m.bboxMax[k].toFixed(1)}mm까지예요.{proposal ? ` 달그락의 제안은 ${AXIS_PICK.find(([v]) => v === proposal.axis)![1].split(" ")[0]} 방향 ${proposal.atMm}mm예요.` : ""}</small>
        <fieldset><legend>두 쪽을 맞추는 턱과 핀</legend>
          <label><input type="radio" name={`joint-${u.id}`} checked={joint === "auto"} disabled={off} onChange={() => setJoint("auto")} /> 맞춤 턱과 핀 넣기</label>
          <label><input type="radio" name={`joint-${u.id}`} checked={joint === "none"} disabled={off} onChange={() => setJoint("none")} /> 턱 없이 (가른 면을 평평하게)</label>
          {joint === "auto" && (knownClearance != null
            ? <small className="muted">끼움 여유 {knownClearance}mm({region?.toleranceMm != null ? `이은 부위 '${region.name}'의 끼움 공차` : "프린터 오차"})를 써요. 아래쪽 조각에 턱과 핀이 서고, 위쪽 조각에 홈과 구멍이 파여요. 벽이 얇은 구간은 턱을 끊고, 검증에서 떨어지면 평평한 조각으로 내요.</small>
            : <>
              <label>끼움 여유 (mm)<input type="number" inputMode="decimal" step="0.05" min="0.05" max="3" value={clearance} disabled={off} onChange={(e) => setClearance(e.target.value)} placeholder="비우면 턱 없이" /></label>
              <small className="muted">턱과 홈, 핀과 구멍 사이에 둘 틈이에요. 이은 부위의 끼움 공차도 프린터 오차도 없어서 달그락이 값을 몰라요. 대신 고르지 않으니 직접 적어 주세요. 쓰는 프린터로 시험 조각을 뽑아 재 본 값이 가장 좋아요. 비워 두면 턱과 핀 없이 평평하게 갈라요.</small>
            </>)}
        </fieldset>
      </>}
      {mode === "whole" && <details><summary>물 빼는 구멍 (레진으로 뽑을 때만)</summary>
        <label>구멍 지름 (mm)<input type="number" inputMode="decimal" step="0.1" min="0.75" max="20" value={drain} disabled={off} onChange={(e) => setDrain(e.target.value)} placeholder="비우면 안 뚫어요" /></label>
        <label>빈 방마다 구멍 수<select value={drainCount} disabled={off} onChange={(e) => setDrainCount(Number(e.target.value) as 1 | 2)}><option value={2}>2개 (레진이 나갈 구멍과 공기가 들어갈 구멍)</option><option value={1}>1개</option></select></label>
        <small className="muted">지름은 달그락이 정해 드리지 않아요. 프린트 검사 규칙은 0.75mm보다 작은 구멍을 경고해요. 구멍은 빈 방의 가장 낮은 곳에서 아래(높이 방향)로 곧게 뚫어요.</small>
      </details>}
      <div className="upload-actions"><button type="submit" disabled={off}>{h ? "다시 속 비우기" : "속 비우기"}</button></div>
    </form>}
    {running && <div role="status" className="hollow-progress"><progress max={1} value={running.fraction > 0 ? running.fraction : undefined} /><span>{running.stage} · {running.seconds}초 지났어요. 큰 파일은 1분쯤 걸릴 수 있어요.</span></div>}
    {error && <p className="notice" role="alert">{error}</p>}
    {h && <div className="hollow-result">
      <div><b>서버가 만든 속 빈 파일</b> <span className={`pill ${h.pieces.every((p) => p.closed) ? "pass" : "fail"}`}>{h.pieces.every((p) => p.closed) ? "닫힌 덩어리 확인" : "닫히지 않음"}</span> {h.fit.verdict !== "no_parts" && <span className={`pill ${h.fit.verdict === "fits" ? "pass" : "unknown"}`}>{h.fit.verdict === "fits" ? "부품 상자가 들어가요" : "부품 상자가 안 들어가요"}</span>}{h.split?.ok && <JointPills joint={h.joint} />}</div>
      <div className="view-toolbar">
        <button type="button" aria-pressed={!!cut} onClick={() => setCut(cut ? null : { axis: cutAxis, frac: 0.5 })}>{cut ? "단면 끄기" : "단면으로 속 보기"}</button>
        {boxes.length > 0 && <button type="button" aria-pressed={parts} onClick={() => setParts(!parts)}>{parts ? "부품 숨기기" : "부품 겹쳐 보기"}</button>}
        {cut && <label>자르는 방향<select value={cut.axis} onChange={(e) => setCut({ axis: e.target.value as Axis, frac: cut.frac })}><option value="x">가로</option><option value="y">세로</option><option value="z">높이</option></select></label>}
        {h.split?.ok && <label>보는 조각<select value={show} onChange={(e) => setShow(e.target.value as "whole" | "a" | "b")}>{h.pieces.map((p) => <option key={p.piece} value={p.piece}>{p.label}{h.joint?.applied && p.piece === "a" ? " (턱과 핀)" : h.joint?.applied && p.piece === "b" ? " (홈과 구멍)" : ""}</option>)}</select></label>}
        {cut && <label className="hollow-cut">자르는 자리<input type="range" min={0} max={1} step={0.01} value={cut.frac} onChange={(e) => setCut({ axis: cut.axis, frac: Number(e.target.value) })} /></label>}
      </div>
      <Upload3D url={`${base}?hollow=${h.split?.ok ? show : "whole"}&v=${h.sha256.slice(0, 12)}`} boxes={boxes} showParts={parts && boxes.length > 0} seeThrough={!cut} section={cut} />
      <p className="muted">'단면으로 속 보기'를 누르고 자르는 자리를 움직이면 벽과 빈 속이 보여요. 짙은 면이 안쪽 면이에요.{h.joint?.applied ? " 맞춤 턱과 핀은 '보는 조각'에서 조각을 하나 골라야 보여요. 한 덩어리에는 없어요." : ""}</p>
      <ul>{hollowedLines(h).map((line, i) => <li key={i}>{line}</li>)}</ul>
      <div className="upload-actions">
        {h.pieces.map((p) => <a key={p.piece} href={`${base}?hollow=${p.piece}`} download>{p.label} STL 받기 ↓ <small>({(p.bytes / 1_000_000).toFixed(1)}MB)</small></a>)}
        <button type="button" className="ref-remove" disabled={off} onClick={remove}>속 빈 파일 지우기</button>
      </div>
      <small className="muted">{h.madeAt.slice(0, 10)}에 만들었어요 · 계산 {(h.timing.totalMs / 1000).toFixed(1)}초 · 격자 {h.grid.cellMm}mm</small>
    </div>}
  </div>;
}
