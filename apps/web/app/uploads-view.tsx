"use client";
import { useRef, useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { footprint } from "../lib/form-check";
import { FAB_LABEL } from "../lib/housing";
import { uploadFit } from "../lib/uploads/fit";
import { HOLLOW_LABEL, hollowGuide } from "../lib/uploads/hollow";
import { uploadDownloadUrl } from "../lib/uploads/link";
import { FORMAT_LABEL, FORMAT_SUPPORT, REFUSED_FORMATS, sizeText, type ShapeUpload } from "../lib/uploads/types";
import Upload3D, { type OverlayBox } from "./upload-3d";
import { Shape3dMaker } from "./shape3d-maker";
import { UploadScale } from "./upload-scale";

// 외형 파일 올리기: 사람이 STL·3MF·STEP을 올리고, 서버가 잰 치수·검사 결과를 보고, 3D로 돌려 보고,
// 안 부품과 겹쳐 보고, 하우징 부위의 제작 파일로 잇는다. 올리는 것은 사람만 한다(AI는 요약만 읽는다).
const SEVERITY = { blocked: ["fail", "꼭 고칠 것"], warning: ["unknown", "주의"], info: ["", "참고"] } as const;

export function UploadsView({ project, onProject, connectorOnly = false }: { project: LocalProject; onProject?: (p: LocalProject) => void; connectorOnly?: boolean }) {
  const uploads = project.uploads ?? [];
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
    {waiting.length > 0 && <div className="notice"><b>원작에서 받아 올릴 파일 {waiting.length}개</b><ul>{waiting.map((f) => <li key={f.id}>{f.name} <span className="muted">· {f.what}</span> {f.url ? <a href={f.url} target="_blank" rel="noopener noreferrer">받을 주소 ↗</a> : <span className="muted">받을 주소를 원작에서 확인하지 못했어요</span>}</li>)}</ul><p className="muted">달그락 서버는 원작의 파일을 대신 내려받지 않아요. 직접 받아서 아래에 올려 주세요.</p></div>}
    <Shape3dMaker project={project} onProject={onProject} />
    <form className="uploads-add" onSubmit={(e) => e.preventDefault()}>
      {shapeFiles.length > 0 && <label>원작의 어느 파일인가요<select value={origin} onChange={(e) => setOrigin(e.target.value)}><option value="">원작 파일이 아니에요 (직접 만든 것)</option>{shapeFiles.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
      <label className="uploads-pick">파일 고르기 (STL · 3MF · STEP)<input ref={input} type="file" accept=".stl,.3mf,.step,.stp" multiple disabled={!!busy || !onProject} onChange={(e) => upload(e.target.files)} /></label>
      {busy && <p className="muted" role="status">{busy}…</p>}
      {error && <p className="notice" role="alert">{error}</p>}
      <details><summary>올릴 수 있는 형식</summary><ul>{FORMAT_SUPPORT.map((f) => <li key={f.format}><b>{f.label}</b> {f.does}</li>)}<li>{REFUSED_FORMATS}</li></ul></details>
    </form>
    {uploads.length === 0 && <p className="muted">아직 올린 파일이 없어요.</p>}
    {uploads.map((u) => <UploadCard key={u.id} project={project} upload={u} busy={!!busy || !onProject} onPatch={patch} onDelete={() => { if (confirm(`'${u.name}'을 지울까요? 부위에 이어 뒀다면 그 부위는 달그락이 만든 파일로 돌아가요.`)) send(uploadDownloadUrl(project.id, u.id), { method: "DELETE" }, "지우고 있어요"); }} talk={talk} />)}
  </div>;
}

function UploadCard({ project, upload: u, busy, onPatch, onDelete, talk }: { project: LocalProject; upload: ShapeUpload; busy: boolean; onPatch: (u: ShapeUpload, body: Record<string, unknown>, label: string) => void; onDelete: () => void; talk: string }) {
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
    <header><b>{u.name}</b><span className="pill">{FORMAT_LABEL[u.format]}</span>{m && <span className={`pill ${m.watertight ? "pass" : "unknown"}`}>{m.watertight ? "닫힌 면" : "닫히지 않은 면이 있어요"}</span>}{u.regionId && <span className="pill pass">부위에 이어짐</span>}</header>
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
    <UploadScale upload={u} busy={busy} onPatch={onPatch} />
    <div className={`upload-fit ${fit.verdict}`}><b>안에 들어가나요</b><p>{fit.message}</p><p className="muted">{fit.basis}</p></div>
    <InsideGuide project={project} upload={u} busy={busy} onPatch={onPatch} />
    {problems.length > 0 && <ul className="upload-findings">{problems.map((f, i) => <li key={i}><span className={`pill ${SEVERITY[f.severity][0]}`}>{SEVERITY[f.severity][1]}</span> {f.message}{f.fix && <><br /><small className="muted">고치는 방법: {f.fix}</small></>}</li>)}</ul>}
    {m && problems.length === 0 && <p className="muted">메시 검사에서 문제는 나오지 않았어요. 뽑아서 확인한 것은 아니에요.</p>}
    {u.skipped.length > 0 && <details><summary>하지 못한 검사 {u.skipped.length}개</summary><ul>{u.skipped.map((s, i) => <li key={i}>{s}</li>)}</ul></details>}
    <div className="upload-link">
      <label>이 파일로 만들 하우징 부위<select value={u.regionId ?? ""} disabled={busy || regions.length === 0} onChange={(e) => onPatch(u, { regionId: e.target.value || null }, "부위에 잇고 있어요")}>
        <option value="">잇지 않음</option>{regions.map((r) => <option key={r.id} value={r.id}>{r.name} · {FAB_LABEL[r.method]}</option>)}</select></label>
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
    <p className="muted">달그락은 올린 파일의 속을 직접 비우지 않아요. 아무 모양이나 믿을 수 있게 비우지 못해서, 파일을 재서 알려 드리고 슬라이서에서 하는 방법을 안내해요.</p>
    {g.shortage && <div className={`upload-fit ${g.shortage.verdict === "short" ? "short" : ""}`}><b>안쪽 공간</b><p>{g.shortage.text}</p><p className="muted">{g.inner?.basis}</p></div>}
    <details open={g.hollow.kind === "solid"}><summary>슬라이서에서 속 비우고 가르기</summary><ul>{g.slicer.map((s, i) => <li key={i}>{s}</li>)}</ul></details>
    {g.split && <p><b>가르는 자리 제안</b> {g.split.text}</p>}
    <p><b>달그락이 만들어 주는 것</b> {g.kit.text}</p>
    {g.kit.tray && <div className="upload-actions"><button type="button" disabled={busy} onClick={tray}>부품 받침대 STL 받기 ↓</button></div>}
    {error && <p className="notice" role="alert">{error}</p>}
    {g.unknown.length > 0 && <p className="muted">확인하지 못함: {g.unknown.join(" ")}</p>}
  </div>;
}
