"use client";
import { useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { uploadDownloadUrl } from "../lib/uploads/link";
import { formatName, sizeOf, sizeText, unchecked, type ShapeUpload } from "../lib/uploads/types";
import Upload3D from "./upload-3d";

// 파일: 달그락이 만들어 넘긴 파일과 사람이 올린 외형 파일을 한자리에서 보고 내려받는다. 검사 결과는 막지 않고 붙여 보여 준다.
export function HandFilesView({ project, onProject }: { project: LocalProject; onProject?: (p: LocalProject) => void }) {
  const files = [...(project.uploads ?? [])].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function send(u: ShapeUpload, init: RequestInit) {
    setBusy(true); setError("");
    try {
      const res = await fetch(uploadDownloadUrl(project.id, u.id), init);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.error ?? "하지 못했어요. 다시 해 주세요."); else onProject?.(body.project);
    } catch { setError("하지 못했어요. 연결을 확인하고 다시 해 주세요."); }
    setBusy(false);
  }
  if (!files.length) return <p className="muted">파일 없음</p>;
  return <div className="hand-files">
    {error && <p className="notice" role="alert">{error}</p>}
    <ul>{files.map((u) => <FileRow key={u.id} project={project} file={u} busy={busy || !onProject}
      onLink={(regionId) => send(u, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ regionId }) })}
      onDelete={() => { if (confirm(`'${u.name}'을 지울까요?`)) send(u, { method: "DELETE" }); }} />)}</ul>
  </div>;
}

function FileRow({ project, file: u, busy, onLink, onDelete }: { project: LocalProject; file: ShapeUpload; busy: boolean; onLink: (regionId: string | null) => void; onDelete: () => void }) {
  const [show, setShow] = useState(false);
  const problems = u.findings.filter((f) => f.severity !== "info");
  const regions = project.housing?.regions ?? [];
  const region = regions.find((r) => r.id === u.regionId);
  return <li className="hand-file">
    <header>
      <b>{u.name}</b>
      <span className="hand-pills">
        {problems.length > 0 && <span className="pill unknown">볼 것 {problems.length}</span>}
        {u.measure && u.measure.watertight && !problems.length && <span className="pill pass">닫힌 면</span>}
        {(unchecked(u) || !u.measure) && <span className="pill">검사하지 않음</span>}
        {region && <span className="pill pass">{region.name}</span>}
      </span>
      <small>{[u.by === "ai" ? "달그락" : "내가 올림", formatName(u), sizeOf(u.bytes), u.version ? `${u.version}번째` : ""].filter(Boolean).join(" · ")}</small>
      {u.what && <p>{u.what}</p>}
    </header>
    {show && u.measure && <><Upload3D url={`${uploadDownloadUrl(project.id, u.id)}?preview=1&v=${u.sha256.slice(0, 8)}`} boxes={[]} showParts={false} seeThrough={false} /><small>{sizeText(u.measure.sizeMm)}</small></>}
    <div className="hand-actions">
      {u.measure && <button type="button" aria-pressed={show} onClick={() => setShow(!show)}>{show ? "접기" : "3D 보기"}</button>}
      <a href={uploadDownloadUrl(project.id, u.id)} download={u.name}>내려받기</a>
    </div>
    <details open={problems.some((f) => f.severity === "blocked")}><summary>{problems.length ? "볼 것" : "자세히"}</summary>
      {problems.map((f, i) => <p key={i}>{f.message}{f.fix && <><br /><small>고치는 방법: {f.fix}</small></>}</p>)}
      {u.note && <p>{u.note}</p>}
      {u.measure && !problems.length && <p>메시 검사 통과. 뽑아서 확인한 것은 아니에요.</p>}
      {regions.length > 0 && <label>쓰는 부위<select value={u.regionId ?? ""} disabled={busy} onChange={(e) => onLink(e.target.value || null)}><option value="">없음</option>{regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}
      <button type="button" className="hand-remove" disabled={busy} onClick={onDelete}>지우기</button>
    </details>
  </li>;
}
