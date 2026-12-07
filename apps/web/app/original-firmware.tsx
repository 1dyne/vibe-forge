"use client";
import { useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { firmwareOf, type FlashRecord } from "../lib/firmware-notes";

// 원작 펌웨어를 그대로 쓰는 프로젝트의 올리기 안내와 기록.
// 달그락은 펌웨어를 새로 만들지 않고, 원작 코드를 가져오거나 보관하지도 않는다. 주소·경로·빌드 방법·커밋만 보여 준다.
// 빌드와 올리기는 사람이 자기 컴퓨터에서 원작의 방법으로 한다. 여기서는 "올렸어요"를 기록한다.
const NOT_READ = "원작에서 확인하지 못함";

export function OriginalFirmware({ project, onProject }: { project: LocalProject; onProject?: (p: LocalProject) => void }) {
  const fw = firmwareOf(project);
  const o = fw.original;
  const [commit, setCommit] = useState(o?.commit ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [records, setRecords] = useState<FlashRecord[]>(fw.flashes.filter((f) => f.source === "original"));
  if (!o) return null;
  const last = [...records].reverse()[0];
  async function record(ok: boolean) {
    setBusy(true); setMessage("");
    try {
      const res = await fetch(`/api/projects/${project.id}/firmware`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "flash", method: "ide", ok, version: o!.version, source: "original", ...(commit.trim() ? { commit: commit.trim() } : {}) }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setMessage(body.error ?? "기록하지 못했어요. 다시 해 주세요.");
      else { const p = body.project as LocalProject; setRecords(firmwareOf(p).flashes.filter((f) => f.source === "original")); onProject?.(p); setMessage(ok ? "올린 기록을 남겼어요." : "실패 기록을 남겼어요. 대화창에 화면에 나온 오류를 알려 주세요."); }
    } catch { setMessage("기록하지 못했어요. 연결을 확인해 주세요."); }
    setBusy(false);
  }
  return <section className="origin-fw" aria-labelledby="origin-fw-title">
    <h4 id="origin-fw-title">원작 펌웨어 올리기 <span className="pill pass">원작 그대로</span></h4>
    <p>이 프로젝트는 달그락이 펌웨어를 새로 만들지 않아요. 원작 펌웨어를 원작의 방법으로 내 컴퓨터에서 빌드해 보드에 올려요. 달그락 서버는 원작 코드를 가져오거나 보관하지 않아요.</p>
    <dl>
      <dt>저장소</dt><dd><a href={o.repoUrl} target="_blank" rel="noopener noreferrer">{o.repoUrl} ↗</a></dd>
      <dt>펌웨어 경로</dt><dd>{o.repoPath ? <code>{o.repoPath}</code> : NOT_READ}</dd>
      <dt>빌드 방법</dt><dd>{o.buildMethod ?? NOT_READ}</dd>
      <dt>버전</dt><dd>{o.version ?? NOT_READ}</dd>
      <dt>읽은 커밋</dt><dd>{o.commit ? <code>{o.commit}</code> : NOT_READ}</dd>
      <dt>읽은 곳</dt><dd>{o.source ?? NOT_READ}</dd>
    </dl>
    {o.settings.length > 0 && <><h5>빌드 전에 넣을 값</h5><ul>{o.settings.map((s) => <li key={s.name}><code>{s.name}</code> {s.value ? <>예: <code>{s.value}</code></> : "직접 정해요"}{s.note ? ` · ${s.note}` : ""}</li>)}</ul><p className="muted">와이파이 비밀번호 같은 값은 내 컴퓨터의 설정 파일에만 넣어요. 달그락에는 적지 않아요.</p></>}
    <label>올린 커밋·태그 (원작이 그 뒤에 바뀌었으면 고쳐 적어요)<input type="text" maxLength={80} value={commit} onChange={(e) => setCommit(e.target.value)} placeholder="예: a1b2c3d 또는 v1.2.0" /></label>
    <div className="row-btns"><button type="button" className="primary" disabled={busy} onClick={() => record(true)}>원작의 방법으로 올렸어요</button><button type="button" disabled={busy} onClick={() => record(false)}>올리다 실패했어요</button></div>
    {message && <p role="status" className="muted">{message}</p>}
    {last && <p className="muted fw-last">마지막 원작 펌웨어 기록: {last.ok ? "성공" : "실패"} · {last.commit ? `커밋 ${last.commit} · ` : ""}{last.version ? `${last.version} · ` : ""}{new Date(last.at).toLocaleString("ko-KR")} · 지금까지 {records.length}번</p>}
  </section>;
}
