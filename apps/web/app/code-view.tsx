"use client";
import { SpecButton } from "./sw-spec";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { LocalProject } from "../lib/project-types";
import type { CodeScreen, ScreenFile } from "../lib/code-space/screen";
import type { CodeUnitBrief } from "../lib/code-space/service";
import { diffLines, type DiffLine } from "../lib/code-space/ops";
import { highlight, langOf } from "../lib/code-space/highlight";
import { PhoneApp } from "./phone-app";
import { PREVIEW_ALLOW, PREVIEW_SANDBOX, buildPreview } from "../lib/code-space/preview";
import { NOT_RUN_HERE } from "../lib/code-space/run-guide";
import { boardCatalogId, boardFlashFor } from "../lib/firmware-shared";
import { rawError, uploadTrouble, type UploadTrouble } from "../lib/upload-trouble";
import { flasher, fromBase64, isMobile, pickPort, readLines, serialApi, sha256Hex, type SerialSession, type WebSerialPort } from "../lib/esp-flasher";

// 작업대의 '코드' 화면. 달그락(AI)과 사람이 같은 파일 묶음을 본다.
// 파일 나무 · 파일 내용(줄 번호, 가벼운 문법 색, 달그락이 이번에 바꾼 줄) · 바꾼 내용과 되돌리기 · 직접 고치기 ·
// 펌웨어 컴파일과 보드에 올리기 · 웹 화면 미리보기(가둔 틀) · 실행 안내 · 묶음 내려받기.
// 서버 쪽은 app/api/code, 규칙은 docs/CODE-WORKSPACE.md.

type Tab = "file" | "changes" | "preview" | "compile" | "run";
type Problem = { path: string | null; line: number | null; column: number | null; message: string; plain: string; next: string; excerpt: string | null };
type CompileDone = { status: "done"; ok: boolean; jobId: string; board: string; version: string | null; problems: Problem[]; logTail: string; images: Array<{ name: string; size: number; offset: number }>; by: "server" | "helper"; remaining: { hour: number; day: number } };
type CompileRefused = { status: "refused"; code: string; reason: string; details: string[] };
type CompileView = { state: "idle" | "running" | "done"; status: string[]; outcome: CompileDone | CompileRefused | null };
type FlashView = { state: "idle" | "flashing" | "done" | "failed"; percent: number; error: UploadTrouble | null };
type Binary = Array<{ name: string; offset: number; data: Uint8Array }>;

const WHO = { ai: "달그락", person: "사람", server: "달그락(설계에서)" } as const;
const OP: Record<string, string> = { create: "새로 만듦", write: "통째로 바꿈", edit: "부분 고침", delete: "지움", revert: "되돌림" };
const when = (iso: string) => (iso ? new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const kb = (bytes: number) => (bytes < 1000 ? `${bytes}B` : `${Math.round(bytes / 100) / 10}KB`);

async function call(url: string, body?: unknown): Promise<{ ok: boolean; status: number; data: Record<string, any> }> {
  const response = await fetch(url, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (response.status === 401) { window.location.assign("/login"); }
  return { ok: response.ok, status: response.status, data: await response.json().catch(() => ({})) };
}

/** 폴더별로 묶은 파일 나무 */
function Tree({ files, selected, changed, recheck, onPick }: { files: ScreenFile[]; selected: string | null; changed: Set<string>; recheck: Set<string>; onPick: (path: string) => void }) {
  const groups = useMemo(() => {
    const map = new Map<string, ScreenFile[]>();
    for (const file of files) { const dir = file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : ""; map.set(dir, [...(map.get(dir) ?? []), file]); }
    return [...map.entries()].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)));
  }, [files]);
  return <nav className="code-tree" aria-label="파일 나무">
    {groups.map(([dir, list]) => <details key={dir || "."} open>
      <summary>{dir ? `${dir}/` : "맨 위"} <small>{list.length}</small></summary>
      <ul>{list.map((file) => <li key={file.path}>
        <button type="button" className={file.path === selected ? "on" : ""} aria-current={file.path === selected ? "true" : undefined} title={file.path} onClick={() => onPick(file.path)}>
          <span className="code-name">{file.path.split("/").pop()}</span>
          {changed.has(file.path) && <em className="code-mark ai" title="달그락이 이번에 바꿨어요">바뀜</em>}
          {recheck.has(file.path) && <em className="code-mark warn" title="설계가 바뀌어 다시 볼 파일이에요">확인</em>}
          {file.by === "server" && <em className="code-mark auto" title="달그락이 설계에서 만든 파일이에요">설계</em>}
        </button>
      </li>)}</ul>
    </details>)}
  </nav>;
}

/** 줄 번호와 가벼운 문법 색. changed: 달그락이 이번에 바꾼 줄 번호 */
function Source({ file, changed, removedAfter, focusLine }: { file: ScreenFile; changed: Set<number>; removedAfter: Set<number>; focusLine: number | null }) {
  const rows = useMemo(() => highlight(file.content, langOf(file.path)), [file.content, file.path]);
  const box = useRef<HTMLOListElement>(null);
  useEffect(() => { if (focusLine) box.current?.querySelector(`[data-line="${focusLine}"]`)?.scrollIntoView({ block: "center" }); }, [focusLine, file.path]);
  if (!rows.length) return <p className="muted">빈 파일이에요.</p>;
  return <ol className="code-lines" ref={box} aria-label={`${file.path} 내용`}>
    {rows.map((tokens, index) => { const n = index + 1; return <li key={n} data-line={n} className={(changed.has(n) ? "chg " : "") + (removedAfter.has(n) ? "cut " : "") + (focusLine === n ? "focus" : "")}>
      <span className="ln" aria-hidden="true">{n}</span>
      <code>{tokens.map((t, i) => t.kind === "plain" ? t.text : <span key={i} className={`tk-${t.kind}`}>{t.text}</span>)}{"\n"}</code>
    </li>; })}
  </ol>;
}

/** 바꾸기 전과 후의 차이: 바뀐 줄과 앞뒤 두 줄 */
function Diff({ before, after }: { before: string | null; after: string | null }) {
  const lines = useMemo(() => {
    const all = diffLines(before, after);
    const keep = new Set<number>();
    all.forEach((line, index) => { if (line.kind !== "same") for (let k = index - 2; k <= index + 2; k++) if (k >= 0 && k < all.length) keep.add(k); });
    const out: Array<DiffLine | null> = [];
    let previous = -2;
    for (const index of [...keep].sort((a, b) => a - b)) { if (index !== previous + 1 && out.length) out.push(null); out.push(all[index]); previous = index; if (out.length > 400) break; }
    return out;
  }, [before, after]);
  if (!lines.length) return <p className="muted">달라진 줄이 없어요.</p>;
  return <ol className="code-diff">{lines.map((line, i) => line === null
    ? <li key={i} className="gap" aria-hidden="true">⋯</li>
    : <li key={i} className={line.kind}><span className="ln" aria-hidden="true">{line.newNo ?? line.oldNo}</span><span className="sign">{line.kind === "add" ? "+" : line.kind === "del" ? "−" : " "}<span className="sr-only">{line.kind === "add" ? "더한 줄" : line.kind === "del" ? "지운 줄" : ""}</span></span><code>{line.text}{"\n"}</code></li>)}</ol>;
}

export default function CodeView({ project, onProject, connectorOnly = false }: { project: LocalProject; onProject?: (project: LocalProject) => void; connectorOnly?: boolean }) {
  const [screen, setScreen] = useState<CodeScreen | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("file");
  const [selected, setSelected] = useState<string | null>(null);
  const [focusLine, setFocusLine] = useState<number | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [newPath, setNewPath] = useState<string | null>(null);
  const [treeOpen, setTreeOpen] = useState(false);
  // 장치를 따로 적은 설계에서 지금 보는 장치. null은 '전체'. 장치가 둘 이상이면 사람이 고른다(첫 장치로 알아서 정하지 않는다)
  const [unitPick, setUnitPick] = useState<string | null>(null);
  const stamp = project.codeSpace?.updatedAt ?? "";
  const basis = project.codeSpace ? `${project.designRevision}:${project.dataContract?.updatedAt ?? ""}:${JSON.stringify(project.power?.modes ?? "").length}` : "";
  const base = `/api/code/${project.id}`;

  const take = useCallback((data: Record<string, any>) => {
    if (data.exists === false) { setMissing(true); setScreen(null); return; }
    setMissing(false);
    setScreen(data as CodeScreen);
    if (data.project && onProject) onProject(data.project as LocalProject);
  }, [onProject]);

  // 달그락이 파일을 바꾸거나 설계가 바뀌면 다시 읽는다
  useEffect(() => {
    let stop = false;
    void call(base).then((r) => { if (stop) return; if (r.ok) take(r.data); else setError(r.data.error ?? "코드 작업 공간을 읽지 못했어요."); });
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, stamp, basis]);

  const act = useCallback(async (body: Record<string, unknown>): Promise<boolean> => {
    setBusy(true); setError("");
    try {
      const r = await call(base, body);
      if (!r.ok) { setError(r.data.error ?? "반영하지 못했어요. 잠시 뒤 다시 해 주세요."); return false; }
      take(r.data);
      return true;
    } finally { setBusy(false); }
  }, [base, take]);

  const allFiles = screen?.files ?? [];
  const units = screen?.brief.units ?? [];
  const unit = units.length === 1 ? units[0] : units.find((u) => u.id === unitPick) ?? null;
  // 장치를 고르면 그 장치의 폴더와 장치에 속하지 않는 파일(web/, SPEC.md 등)만 보인다
  const files = useMemo(() => (unit && units.length > 1 ? allFiles.filter((f) => f.path.startsWith(unit.dir) || !units.some((u) => f.path.startsWith(u.dir))) : allFiles), [allFiles, unit, units]);
  const file = files.find((f) => f.path === selected) ?? files.find((f) => f.path === (unit ? unit.firmware.main : screen?.brief.firmware.main)) ?? files[0] ?? null;
  const aiFiles = screen?.aiBatch?.files ?? [];
  const aiChanged = useMemo(() => new Set(aiFiles.map((f) => f.path)), [aiFiles]);
  const recheck = useMemo(() => new Set((screen?.brief.recheck ?? []).map((r) => r.path)), [screen]);
  // 지금 보는 파일에서 달그락이 이번에 바꾼 줄
  const marks = useMemo(() => {
    const changed = new Set<number>(); const removedAfter = new Set<number>();
    const hit = aiFiles.find((f) => f.path === file?.path);
    // 그 뒤에 되돌리거나 사람이 고쳤으면 줄 번호가 맞지 않으니 표시하지 않는다
    if (hit && hit.after !== null && hit.after === file?.content) {
      let last = 0;
      for (const line of diffLines(hit.before, hit.after)) { if (line.kind === "add") changed.add(line.newNo!); if (line.kind === "del") removedAfter.add(last); if (line.newNo) last = line.newNo; }
    }
    return { changed, removedAfter };
  }, [aiFiles, file?.path, file?.content]);

  function open(path: string, line: number | null = null) {
    // 다른 장치의 파일을 열면 그 장치로 옮겨 간다(고른 장치의 파일만 보이므로)
    const owner = units.find((u) => path.startsWith(u.dir));
    if (owner && units.length > 1 && unitPick !== null && owner.id !== unitPick) setUnitPick(owner.id);
    setSelected(path); setFocusLine(line); setDraft(null); setTab("file"); setTreeOpen(false);
  }
  function pickUnit(id: string | null) { setUnitPick(id); setSelected(null); setFocusLine(null); setDraft(null); }

  if (error && !screen && !missing) return <section className="code-view"><p className="code-alert" role="alert">{error}</p></section>;
  if (missing) return <section className="code-view code-empty" aria-label="코드">
    <div className="artifact-title"><span className="pill">코드</span><h3>달그락 안에서 코드를 쓰고 고쳐요</h3></div>
    <p>코드 작업 공간을 만들면 지금 설계에서 시작 파일이 채워져요: 회로의 핀 정의, 데이터 약속의 메시지 형식, 명세서, 달그락이 만든 펌웨어.</p>
    <ul className="code-can">
      <li><b>여기서 돼요</b> 파일 읽고 고치기 · 펌웨어 컴파일 · 웹 화면 미리보기 · 묶음 내려받기</li>
      <li><b>여기서 안 돼요</b> {NOT_RUN_HERE}</li>
    </ul>
    {error && <p className="code-alert" role="alert">{error}</p>}
    <button className="primary" disabled={busy} onClick={() => void act({ action: "create" })}>코드 작업 공간 만들기</button>
    <p className="muted">달그락에게 “코드를 써 주세요”라고 말해도 만들어져요.</p>
  </section>;
  if (!screen) return <section className="code-view"><p className="muted" role="status">코드 작업 공간을 여는 중이에요…</p></section>;

  const brief = screen.brief;
  const tabs: Array<[Tab, string]> = [["file", "파일"], ["changes", `바뀐 내용${aiFiles.length ? ` ${aiFiles.length}` : ""}`], ["compile", "코드 확인"], ["preview", "미리보기"], ["run", "실행 안내"]];
  return <section className="code-view" aria-label="코드">
    <header className="code-top">
      <div><span className="pill">코드</span> <b>{project.name}</b> <small className="muted">파일 {allFiles.length}개 · {kb(brief.bytes)} / {kb(screen.limits.maxTotalBytes)}</small></div>
      <div className="code-links"><SpecButton project={project} /><a className="code-zip" href={`${base}/zip`} download>묶음 내려받기 (zip)</a></div>
    </header>

    {units.length > 0 && <div className="code-units" role="group" aria-label="장치 고르기">
      <span className="code-units-label">장치</span>
      {units.length > 1 && <button type="button" className={unit ? "" : "on"} aria-pressed={!unit} onClick={() => pickUnit(null)}>전체</button>}
      {units.map((u) => <button key={u.id} type="button" className={unit?.id === u.id ? "on" : ""} aria-pressed={unit?.id === u.id} title={`${u.board} · ${u.dir}`} onClick={() => pickUnit(u.id)}>
        {u.name}{u.count > 1 ? ` ×${u.count}` : ""}
        {u.pinProblems && <em className={`code-mark ${u.pinProblems.level === "blocked" ? "stop" : "warn"}`}>{u.pinProblems.level === "blocked" ? "고칠 것" : "확인"}</em>}
        {!u.pinProblems && u.designChanged.length > 0 && <em className="code-mark warn">확인</em>}
      </button>)}
      <p className="code-units-note muted">{unit
        ? <>{unit.board} · <code>{unit.dir}</code>{unit.count > 1 ? ` · 같은 것 ${unit.count}대, 코드는 한 벌이에요` : ""} · {unit.compilable ? "달그락 안에서 컴파일해요" : unit.platform === "linux" ? "리눅스 컴퓨터라 컴파일하지 않고 폴더째 옮겨 실행해요" : "컴파일하지 않고 그대로 복사해 올려요"}</>
        : "장치마다 폴더가 따로 있어요. 장치를 고르면 그 장치의 파일과 컴파일만 보여요."}</p>
    </div>}

    {brief.pinProblems && <div className={`code-alert ${brief.pinProblems.level}`} role="alert">
      <b>{brief.pinProblems.level === "blocked" ? "꼭 고칠 문제: 코드의 핀 번호가 확정한 회로와 달라요" : "확인: 코드의 핀 번호가 회로와 달라요 (빌드 시작 전이라 회로가 바뀔 수 있어요)"}</b>
      <ul>{brief.pinProblems.items.map((item) => { const m = item.match(/^(\S+) (\d+)번째 줄/); return <li key={item}>{m ? <button type="button" className="link-btn" onClick={() => open(m[1], Number(m[2]))}>{item}</button> : item}</li>; })}</ul>
      <p>{brief.pinProblems.fix}</p>
    </div>}
    {brief.designChanged.length > 0 && <div className="code-alert changed" role="status">
      <b>설계가 바뀌었어요 ({brief.designChanged.join(", ")}). 이 파일들을 다시 확인하세요.</b>
      <ul>{brief.recheck.map((r) => <li key={r.path}><button type="button" className="link-btn" onClick={() => open(r.path)}>{r.path}</button> <small>{r.why}</small></li>)}</ul>
      <p className="muted">핀 정의와 약속 코드는 달그락이 설계에서 다시 만들었어요. 무엇이 달라졌는지는 ‘바뀐 내용’의 기록에서 볼 수 있어요. 파일을 고치거나 아래 단추를 누르면 이 알림이 사라져요.</p>
      <button type="button" disabled={busy} onClick={() => void act({ action: "ack" })}>다 확인했어요</button>
    </div>}
    {error && <p className="code-alert" role="alert">{error} <button type="button" className="link-btn" onClick={() => setError("")}>닫기</button></p>}

    <div className="code-tabs" role="tablist" aria-label="코드 화면">{tabs.map(([id, label]) => <button key={id} role="tab" type="button" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{label}</button>)}</div>

    {tab === "file" && <div className="code-body">
      <button type="button" className="code-tree-toggle" aria-expanded={treeOpen} onClick={() => setTreeOpen(!treeOpen)}>{treeOpen ? "파일 목록 접기" : `파일 목록 (${files.length})`}{file ? ` · ${file.path}` : ""}</button>
      <div className={"code-side" + (treeOpen ? " open" : "")}>
        <Tree files={files} selected={file?.path ?? null} changed={aiChanged} recheck={recheck} onPick={(path) => open(path)} />
        {newPath === null
          ? <button type="button" className="code-new" onClick={() => setNewPath("")}>＋ 새 파일</button>
          : <form className="code-new-form" onSubmit={(e) => { e.preventDefault(); const path = newPath.trim(); if (!path) return; void act({ action: "write", path, content: "" }).then((ok) => { if (ok) { setNewPath(null); open(path); setDraft(""); } }); }}>
              <input autoFocus aria-label="새 파일 경로" placeholder="예: web/index.html" value={newPath} onChange={(e) => setNewPath(e.target.value)} />
              <button disabled={busy || !newPath.trim()}>만들기</button><button type="button" onClick={() => setNewPath(null)}>취소</button>
            </form>}
      </div>
      <div className="code-main">
        {file ? <>
          <div className="code-file-bar">
            <span className="code-path" title={file.path}>{file.path}</span>
            <small className="muted">{file.lines}줄 · {WHO[file.by]} · {when(file.updatedAt)}</small>
            <span className="code-file-actions">
              {draft === null
                ? <><button type="button" onClick={() => setDraft(file.content)}>직접 고치기</button><button type="button" disabled={busy} onClick={() => { if (window.confirm(`${file.path} 파일을 지울까요? ‘바뀐 내용’의 기록에서 되살릴 수 있어요.`)) void act({ action: "delete", path: file.path }).then(() => setSelected(null)); }}>지우기</button></>
                : <><button type="button" className="primary" disabled={busy || draft === file.content} onClick={() => void act({ action: "write", path: file.path, content: draft }).then((ok) => { if (ok) setDraft(null); })}>저장</button><button type="button" onClick={() => setDraft(null)}>취소</button></>}
            </span>
          </div>
          {file.by === "server" && draft !== null && <p className="code-note">이 파일은 달그락이 설계에서 만든 파일이에요. 설계가 바뀌면 다시 만들어져서 여기서 고친 것이 사라질 수 있어요. 핀을 바꾸려면 회로를 바꿔 주세요.</p>}
          {marks.changed.size + marks.removedAfter.size > 0 && draft === null && <p className="code-legend"><i className="chg" /> 달그락이 이번에 바꾼 줄 {marks.changed.size}개{marks.removedAfter.size ? ` · 지운 곳 ${marks.removedAfter.size}군데` : ""} <button type="button" className="link-btn" onClick={() => setTab("changes")}>바꾸기 전과 견주기</button></p>}
          {draft === null
            ? <Source file={file} changed={marks.changed} removedAfter={marks.removedAfter} focusLine={focusLine} />
            : <textarea className="code-editor" aria-label={`${file.path} 고치기`} spellCheck={false} autoCapitalize="off" autoCorrect="off" value={draft} onChange={(e) => setDraft(e.target.value)} />}
        </> : <p className="muted">파일이 없어요. ‘＋ 새 파일’로 만들거나 달그락에게 코드를 써 달라고 해 주세요.</p>}
      </div>
    </div>}

    {tab === "changes" && <div className="code-pane">
      <h4>달그락이 이번에 바꾼 내용</h4>
      {screen.aiBatch && aiFiles.length ? <>
        <p className="muted">{when(screen.aiBatch.at)} · 파일 {aiFiles.length}개. 마음에 들지 않으면 되돌릴 수 있어요. 되돌린 것도 기록에 남아 다시 되돌릴 수 있어요.</p>
        <button type="button" disabled={busy} onClick={() => void act({ action: "revert", batch: screen.aiBatch!.batch })}>이번에 바꾼 것 모두 되돌리기</button>
        {aiFiles.map((f) => <article key={f.path} className="code-change">
          <header><button type="button" className="link-btn" onClick={() => open(f.path)}>{f.path}</button><small>{f.before === null ? "새 파일" : f.after === null ? "지운 파일" : `${f.changes}번 고침`}</small><button type="button" disabled={busy} onClick={() => void act({ action: "revert", changeId: f.firstChangeId })}>이 파일만 되돌리기</button></header>
          <Diff before={f.before} after={f.after} />
        </article>)}
      </> : <p className="muted">달그락이 바꾼 것이 아직 없어요. 달그락에게 고칠 것을 말하면 바뀐 줄이 여기에 보여요.</p>}
      <h4>기록</h4>
      {screen.changes.length ? <ul className="code-history">{screen.changes.map((c) => <li key={c.id}>
        <span><b>{WHO[c.by]}</b> · <button type="button" className="link-btn" onClick={() => open(c.path)}>{c.path}</button> · {OP[c.op] ?? c.op} <small>(+{c.added} −{c.removed})</small>{c.note && <small> · {c.note}</small>}<small className="muted"> · {when(c.at)}</small></span>
        <button type="button" disabled={busy} title="이 변경 전의 내용으로 이 파일을 되돌려요" onClick={() => void act({ action: "revert", changeId: c.id })}>이 변경 전으로</button>
      </li>)}</ul> : <p className="muted">기록이 없어요.</p>}
    </div>}

    {tab === "compile" && (units.length > 1 && !unit
      ? <div className="code-pane">
          <h4>펌웨어 컴파일</h4>
          <p>이 프로젝트는 코드가 올라가는 장치가 {units.length}가지예요. 장치마다 보드가 달라서, 어느 장치를 컴파일할지 먼저 골라 주세요.</p>
          <ul className="code-unit-list">{units.map((u) => <li key={u.id}><button type="button" onClick={() => pickUnit(u.id)}>{u.name}</button> <small className="muted">{u.board} · {u.compilable ? "컴파일해요" : u.platform === "linux" ? "리눅스 컴퓨터라 컴파일하지 않아요" : "컴파일하지 않아요"}</small></li>)}</ul>
        </div>
      : <CompilePane key={unit?.id ?? "main"} project={project} screen={screen} unit={unit} base={base} connectorOnly={connectorOnly} onOpen={open} onProject={onProject} />)}
    {tab === "preview" && <PreviewPane project={project} screen={screen} baud={project.dataContract?.baud ?? 115200} />}
    {tab === "run" && <div className="code-pane">
      <h4>달그락 안에서 되는 것과 안 되는 것</h4>
      <ul className="code-can">
        <li><b>돼요</b> 펌웨어 컴파일(보드가 알아듣는 형태로 바꾸기) · 웹 화면(HTML·JS·CSS) 미리보기 · 파일 읽고 고치기</li>
        <li><b>안 돼요</b> {NOT_RUN_HERE}</li>
      </ul>
      <p className="muted">그래서 달그락은 서버 프로그램을 “돌려 봤다”고 말하지 않아요. 아래 순서대로 직접 돌려 보고, 나온 글이나 오류를 달그락에게 붙여 주면 이어서 고쳐요.</p>
      <ol className="code-run">
        <li><b>묶음 내려받기</b> <a href={`${base}/zip`} download>zip 받기</a>를 누르고 압축을 풀어요. 안에 ‘실행-안내.txt’가 함께 들어 있어요.</li>
        {screen.runGuide.steps.some((x) => !x.title.includes("(리눅스 컴퓨터)")) && <li><b>다른 기기로 옮기기</b> USB로 옮기거나, 같은 와이파이에서 <code>scp -r 폴더이름 사용자@기기주소:~/</code> 를 써요.</li>}
      </ol>
      {screen.runGuide.steps.length ? screen.runGuide.steps.map((step) => <article key={step.title} className="code-run-step"><h5>{step.title}</h5><p className="muted">어디서: {step.where}</p><pre>{step.commands.join("\n")}</pre>{step.note && <p className="muted">{step.note}</p>}</article>)
        : <p className="muted">이 기기는 따로 돌릴 프로그램이 없어요. 보드에 코드만 올리면 돼요.</p>}
    </div>}
  </section>;
}

// ─── 컴파일과 올리기 ────────────────────────────────────────────────

function CompilePane({ project, screen, unit, base, connectorOnly, onOpen, onProject }: { project: LocalProject; screen: CodeScreen; /** 장치를 따로 적은 설계에서 고른 장치. 예전 프로젝트는 null */ unit: CodeUnitBrief | null; base: string; connectorOnly: boolean; onOpen: (path: string, line?: number | null) => void; onProject?: (project: LocalProject) => void }) {
  const board = boardFlashFor(boardCatalogId(project, unit?.id));
  // 같은 장치 여러 대: 어느 한 대에 올리는지 골라야 올린 기록이 그 한 대에 남는다
  const [instance, setInstance] = useState("");
  const needInstance = !!unit && unit.count > 1;
  const [view, setView] = useState<CompileView>({ state: "idle", status: [], outcome: null });
  const [flash, setFlash] = useState<FlashView>({ state: "idle", percent: 0, error: null });
  const [portReady, setPortReady] = useState(false);
  const [env, setEnv] = useState<{ webSerial: boolean; mobile: boolean } | null>(null);
  const binary = useRef<Binary | null>(null);
  const port = useRef<WebSerialPort | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => { setEnv({ webSerial: !!serialApi(), mobile: isMobile() }); }, []);
  const compiler = screen.compiler;
  const last = unit ? unit.lastCompile : screen.brief.lastCompile;
  const outcome = view.outcome;
  const firmware = unit ? unit.firmware.main : screen.brief.firmware.main;
  const version = unit ? unit.firmware.version : screen.brief.firmware.version;
  const folder = unit ? unit.dir : "firmware/";

  async function start() {
    binary.current = null; setSaved(null);
    setFlash({ state: "idle", percent: 0, error: null });
    setView({ state: "running", status: ["컴파일을 시작해요."], outcome: null });
    const started = await call(`${base}/compile`, unit ? { unitId: unit.id, ...(needInstance && instance ? { instance } : {}) } : {});
    if (!started.data.jobId) {
      const d = started.data;
      setView({ state: "done", status: [], outcome: d.status ? d as CompileDone | CompileRefused : { status: "refused", code: "error", reason: d.error ?? "컴파일을 시작하지 못했어요. 잠시 뒤 다시 눌러 주세요.", details: [] } });
      return;
    }
    const jobId = started.data.jobId as string;
    // 진행 글을 읽는다. 끝나면 파일·줄이 붙은 결과를 받는다.
    let from = 0;
    for (let i = 0; i < 1500; i++) {
      const progress = await call(`/api/helper/compile/${jobId}?from=${from}`);
      if (!progress.ok) break;
      from = progress.data.next ?? from;
      const texts = (progress.data.events ?? []).map((e: { text: string }) => e.text);
      if (texts.length) setView((v) => ({ ...v, status: [...v.status, ...texts].slice(-6) }));
      if (progress.data.result) break;
    }
    const done = await call(`${base}/compile?job=${jobId}`);
    const result = (done.data.status ? done.data : { status: "refused", code: "error", reason: done.data.error ?? "컴파일 결과를 받지 못했어요. 다시 눌러 주세요.", details: [] }) as CompileDone | CompileRefused;
    if (result.status === "done" && result.ok) {
      const b = await call(`/api/helper/compile/${jobId}/binary`);
      if (b.ok) binary.current = (b.data.images as Array<{ name: string; offset: number; base64: string }>).map((im) => ({ name: im.name, offset: im.offset, data: fromBase64(im.base64) }));
    }
    setView({ state: "done", status: [], outcome: result });
    // 요약(마지막 컴파일)을 다시 읽는다
    void call(base).then((r) => { if (r.ok && r.data.project && onProject) onProject(r.data.project as LocalProject); });
  }

  async function connect() { const p = await pickPort({ ask: !!unit }); port.current = p; setPortReady(!!p); }

  async function upload() {
    if (!port.current || !binary.current || outcome?.status !== "done" || (needInstance && !instance)) return;
    setFlash({ state: "flashing", percent: 0, error: null });
    const record = (body: Record<string, unknown>) => call(`/api/projects/${project.id}/firmware`, { action: "flash", method: "web", version: outcome.version, ...(unit ? { unitId: unit.id } : {}), ...(needInstance ? { instance } : {}), ...body }).then((r) => { if (r.ok && r.data.project && onProject) onProject(r.data.project as LocalProject); });
    try {
      await flasher()(port.current, binary.current, { progress: (p) => setFlash((f) => ({ ...f, percent: Math.round(((p.part - 1) * 100 + p.percent) / p.parts) })), log: () => {}, expectChip: board?.chip });
      setFlash({ state: "done", percent: 100, error: null });
      const app = binary.current.find((b) => b.offset >= 0x10000) ?? binary.current.at(-1)!;
      await record({ ok: true, sha256: await sha256Hex(app.data) });
    } catch (e) {
      const trouble = uploadTrouble(e, board);
      setFlash({ state: "failed", percent: 0, error: trouble });
      await record({ ok: false, trouble: trouble.kind, note: rawError(e) });
    }
  }

  function saveBinary() {
    const main = binary.current?.at(-1);
    if (!main) return;
    const url = URL.createObjectURL(new Blob([main.data as BlobPart], { type: "application/octet-stream" }));
    const a = document.createElement("a"); a.href = url; a.download = main.name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    setSaved(main.name);
  }

  // 컴파일 대상이 아닌 장치(리눅스 컴퓨터 등): 이유와 그 장치의 길을 보여 준다
  if (unit && !unit.compilable) {
    const steps = screen.runGuide.steps.filter((s) => s.title.startsWith(`${unit.name} `));
    return <div className="code-pane">
      <h4>{unit.name}: 컴파일하지 않는 장치예요</h4>
      <div className="code-alert changed" role="status"><p>{unit.compileWhy}</p></div>
      <dl className="code-facts">
        <dt>보드</dt><dd>{unit.board}</dd>
        <dt>폴더</dt><dd><code>{unit.dir}</code></dd>
        <dt>프로그램</dt><dd>{firmware ? <button type="button" className="link-btn" onClick={() => onOpen(firmware)}>{firmware}</button> : "아직 없어요"}</dd>
      </dl>
      {steps.map((step) => <article key={step.title} className="code-run-step"><h5>{step.title}</h5><p className="muted">어디서: {step.where}</p><pre>{step.commands.join("\n")}</pre>{step.note && <p className="muted">{step.note}</p>}</article>)}
      <p className="muted">파일은 <a href={`${base}/zip`} download>묶음 내려받기 (zip)</a>로 받아요. 이 장치의 파일은 묶음 안의 <code>{unit.dir}</code>에 있어요.</p>
    </div>;
  }

  return <div className="code-pane">
    <h4>코드 확인{unit ? `: ${unit.name}` : ""}</h4>
    <p className="muted">코드를 보드가 알아듣는 형태로 바꿔 봐요. 설치할 것은 없어요. 보드에 올리는 것은 만들기의 ‘펌웨어’에서 해요.</p>
    <ol className="code-plain-steps"><li>아래 ‘확인’을 눌러요.</li><li>고칠 곳이 나오면 대장에게 그대로 말해요.</li><li>통과하면 만들기의 ‘펌웨어’에서 ‘올리기’를 눌러요.</li></ol>
    <details className="code-more"><summary>자세히</summary>
    <dl className="code-facts">
      {unit && <><dt>장치</dt><dd>{unit.name}{unit.count > 1 ? ` · 같은 것 ${unit.count}대 (코드는 한 벌이고, 번호는 올릴 때 달그락이 넣어요)` : ""}</dd></>}
      <dt>보드</dt><dd>{board ? board.boardName : unit ? `${unit.board} (달그락이 컴파일할 줄 아는 보드 목록에 없어요. 회로의 보드를 부품 카드에 있는 보드로 맞춰 주세요.)` : "아직 몰라요. 회로에 보드가 정해지면 컴파일할 수 있어요."}</dd>
      <dt>코드 파일</dt><dd>{firmware ? <button type="button" className="link-btn" onClick={() => onOpen(firmware)}>{firmware}</button> : "아직 없어요"}{version ? ` · v${version}` : ""}</dd>
      <dt>바꾸는 곳</dt><dd>{compiler.available ? `쓸 수 있어요${compiler.cores.length && compiler.isolation !== "test" ? ` (보드 종류: ${compiler.cores.join(", ")})` : ""}` : `${compiler.reason ?? "지금은 쓸 수 없어요."} 내 컴퓨터에서 달그락 연결 앱을 켜면 그쪽에서 컴파일해요.`}</dd>
      {compiler.available && compiler.libraries.length > 0 && <><dt>쓸 수 있는 부품 코드</dt><dd>{compiler.libraries.join(", ")}</dd></>}
      <dt>횟수</dt><dd>{compiler.remaining ? `이번 시간 ${compiler.remaining.hour}번, 오늘 ${compiler.remaining.day}번 남았어요 ` : ""}<small className="muted">(한 시간 {compiler.perHour}번 · 하루 {compiler.perDay}번, 한 번에 하나씩. 서버의 컴파일 자리를 여러 사람이 나눠 써서 정해 둔 횟수예요.)</small></dd>
    </dl>
    {compiler.detail && <details><summary>운영자용: 컴파일 자리의 사정</summary><ul>{compiler.detail.map((d) => <li key={d}>{d}</li>)}<li>가두는 수준: {compiler.isolation ?? "없음"}</li></ul></details>}
    </details>
    {connectorOnly && <p className="muted">달그락(AI)에게 “컴파일해 주세요”라고 해도 같은 일을 해요.</p>}
    {/* 번호는 컴파일할 때 들어가니 어느 한 대인지 먼저 고른다. 고르지 않아도 코드 확인은 된다 */}
    {needInstance && <label className="code-instance">어느 한 대 <select aria-label="올릴 한 대" value={instance} disabled={view.state === "running" || flash.state === "flashing"} onChange={(e) => { setInstance(e.target.value); binary.current = null; setSaved(null); setView({ state: "idle", status: [], outcome: null }); }}><option value="">확인만</option>{unit!.instances.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}</select></label>}
    <button type="button" className="primary" disabled={view.state === "running" || !firmware} onClick={() => void start()}>{view.state === "running" ? "확인하는 중…" : outcome ? "다시 확인" : "확인"}</button>
    {view.state === "running" && <ul className="code-status" aria-live="polite">{view.status.map((s, i) => <li key={i}>{s}</li>)}</ul>}

    {outcome?.status === "refused" && <div className={`code-alert ${outcome.code === "pins" ? "blocked" : "changed"}`} role="alert">
      <b>{outcome.code === "rate" ? "컴파일 횟수 제한에 걸렸어요" : outcome.code === "pins" ? "컴파일하지 않았어요: 꼭 고칠 문제가 있어요" : outcome.code === "busy" ? "앞선 컴파일이 아직 끝나지 않았어요" : "컴파일하지 않았어요"}</b>
      <p style={{ whiteSpace: "pre-wrap" }}>{outcome.reason}</p>
      {outcome.details.length > 0 && <ul>{outcome.details.map((d) => { const m = d.match(/^(\S+) (\d+)번째 줄/); return <li key={d}>{m ? <button type="button" className="link-btn" onClick={() => onOpen(m[1], Number(m[2]))}>{d}</button> : d}</li>; })}</ul>}
    </div>}

    {outcome?.status === "done" && !outcome.ok && <div className="code-alert blocked" role="alert">
      <b>컴파일 오류 {outcome.problems.length}개 ({outcome.board})</b>
      <ul className="code-problems">{outcome.problems.map((p, i) => <li key={i}>
        {p.path ? <button type="button" className="link-btn" onClick={() => onOpen(p.path!, p.line)}>{p.path}{p.line ? ` ${p.line}번째 줄` : ""}</button> : <span>(파일을 알 수 없어요)</span>}
        <p>{p.plain}</p>{p.excerpt && <code>{p.excerpt}</code>}<p className="muted">컴파일러의 말: {p.message}</p><p className="muted">할 일: {p.next}</p>
      </li>)}</ul>
      <p className="muted">달그락에게 “컴파일 오류를 고쳐 주세요”라고 하면 이 오류를 읽고 고쳐요.</p>
      <details><summary>원래 오류 글 보기</summary><pre>{outcome.logTail}</pre></details>
    </div>}

    {outcome?.status === "done" && outcome.ok && <div className="code-ok" role="status">
      <b>컴파일이 됐어요 ({outcome.board}{outcome.version ? ` · v${outcome.version}` : ""})</b>
      <p>파일 {outcome.images.length}개, 모두 {Math.round(outcome.images.reduce((n, i) => n + i.size, 0) / 1024)}KB. {outcome.by === "helper" ? "내 컴퓨터의 연결 앱이 컴파일했어요." : "달그락 서버가 컴파일했어요."} 남은 횟수: 이번 시간 {outcome.remaining.hour}번, 오늘 {outcome.remaining.day}번.</p>
      <p className="muted">컴파일이 됐다는 것은 문법이 맞다는 뜻이에요. 보드에서 기대대로 도는지는 올려서 직접 봐야 알아요.</p>
      <h5>보드에 올리기</h5>
      {needInstance && !instance ? <p className="muted">올리려면 위에서 어느 한 대인지 고르고 다시 확인해요. 그 번호를 달그락이 넣어요.</p>
        : !binary.current ? <p className="muted">만든 파일을 받지 못했어요. 다시 컴파일해 주세요.</p>
        : board?.browserFlash && env?.webSerial && !env.mobile ? <div className="code-flash">
          <p>{board.usbPlug}</p>
          <button type="button" disabled={flash.state === "flashing"} onClick={() => void connect()}>① 보드 연결하기</button>{portReady && <span className="code-good">연결됐어요</span>}
          <button type="button" className="primary" disabled={!portReady || flash.state === "flashing" || (needInstance && !instance)} onClick={() => void upload()}>② 보드에 올리기</button>
          {flash.state === "flashing" && <div className="fw-progress" role="progressbar" aria-valuenow={flash.percent} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${flash.percent}%` }} /><span>{flash.percent}% 올리는 중… 케이블을 건드리지 마세요</span></div>}
          {flash.state === "done" && <p className="code-good" role="status">다 올렸어요. 보드의 동작과 시리얼 줄은 ‘테스트’ 문서의 시리얼 창에서 확인해 주세요.</p>}
          {flash.state === "failed" && <div className="code-alert" role="alert"><b>{flash.error!.title}</b><p>{flash.error!.steps.join(" ")}</p></div>}
        </div>
        : <div className="code-flash">
          <p>{board?.browserFlash
            ? env?.mobile ? "폰에서는 보드에 올릴 수 없어요(브라우저가 USB 시리얼을 못 써요). PC의 크롬이나 엣지에서 이 화면을 열어 올려 주세요. 코드 고치기와 컴파일은 폰에서도 돼요." : "이 브라우저는 USB 시리얼을 쓸 수 없어요. PC의 크롬이나 엣지에서 열면 이 화면에서 바로 올릴 수 있어요."
            : board?.chip === "rp2040" ? "이 보드는 BOOTSEL 버튼을 누른 채 USB를 꽂으면 컴퓨터에 저장 장치처럼 떠요. 아래에서 받은 파일을 거기에 끌어다 놓으면 올라가요."
            : "이 보드는 브라우저에서 바로 올리는 길이 아직 없어요. 만든 파일을 받아 두거나, 묶음을 내려받아 Arduino IDE로 올려 주세요(‘테스트’ 문서에 순서가 있어요)."}</p>
          <button type="button" onClick={saveBinary}>만든 파일 받기</button>{saved && <span className="code-good">{saved}을(를) 받았어요</span>}
        </div>}
    </div>}

    {!outcome && last && <p className="muted">마지막 컴파일: {when(last.at)} · {last.ok ? "됐어요" : `오류 ${last.problems.length}개`} · {last.board} · {WHO[last.by]}가 눌렀어요.{!last.ok && last.problems[0] ? ` 첫 오류: ${last.problems[0].file ?? ""}${last.problems[0].line ? ` ${last.problems[0].line}번째 줄` : ""} ${last.problems[0].plain}` : ""}</p>}
  </div>;
}

// ─── 작업 화면: 달그락이 만든 화면만 ───────────────────────────────

/** 문서의 '작업 화면'이 쓴다. 코드 목록 없이 화면만 바로 보인다 */
export function WorkScreen({ project, empty }: { project: LocalProject; /** 아직 화면이 없을 때 */ empty: ReactNode }) {
  const [screen, setScreen] = useState<CodeScreen | null>(null), [state, setState] = useState<"wait" | "none" | "ok">("wait");
  const stamp = project.codeSpace?.updatedAt;
  useEffect(() => { let off = false; if (!stamp) { setState("none"); return; } void call(`/api/code/${project.id}`).then((r) => { if (off) return; const got = r.ok && r.data.exists !== false ? r.data as CodeScreen : null; setScreen(got); setState(got?.previewPages.length ? "ok" : "none"); }); return () => { off = true; }; }, [project.id, stamp]);
  return state === "wait" ? <p className="muted" role="status">여는 중</p> : state === "none" || !screen ? <>{empty}</> : <PreviewPane project={project} screen={screen} baud={project.dataContract?.baud ?? 115200} />;
}

// ─── 웹 화면 미리보기 (가둔 틀) ─────────────────────────────────────

function PreviewPane({ project, screen, baud }: { project: LocalProject; screen: CodeScreen; baud: number }) {
  const [page, setPage] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const [logs, setLogs] = useState<Array<{ level: string; text: string }>>([]);
  const [serialOn, setSerialOn] = useState(false);
  const [asked, setAsked] = useState(false);
  const [serialError, setSerialError] = useState("");
  const [env, setEnv] = useState<{ webSerial: boolean } | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const session = useRef<SerialSession | null>(null);
  useEffect(() => { setEnv({ webSerial: !!serialApi() }); return () => { void session.current?.close(); }; }, []);
  const entry = page && screen.previewPages.includes(page) ? page : screen.previewPages[0] ?? null;
  const bundle = useMemo(() => (entry ? buildPreview(screen.files.map(({ path, content }) => ({ path, content })), entry) : null), [screen.files, entry]);
  const toFrame = useCallback((message: Record<string, unknown>) => { frame.current?.contentWindow?.postMessage({ source: "dalgrak-host", ...message }, "*"); }, []);

  useEffect(() => {
    // 틀 안에서 온 말만 듣는다. 틀은 출처가 없어서(origin "null") 보낸 창으로 가린다.
    function onMessage(event: MessageEvent) {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const data = event.data as { source?: string; type?: string; level?: string; text?: string; line?: string } | null;
      if (!data || data.source !== "dalgrak-preview") return;
      if (data.type === "ready") toFrame({ type: "serial-status", connected: !!session.current });
      if (data.type === "log") setLogs((l) => [...l, { level: String(data.level ?? "log"), text: String(data.text ?? "").slice(0, 2000) }].slice(-100));
      if (data.type === "serial-send" && session.current) void session.current.send(String(data.line ?? "").slice(0, 2000)).catch(() => {});
      if (data.type === "serial-connect" && !session.current) setAsked(true);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [toFrame]);

  async function connect() {
    setSerialError(""); setAsked(false);
    const port = await pickPort();
    if (!port) return;
    try {
      session.current = await readLines(port, baud, (line) => toFrame({ type: "serial-line", line }), (err) => { session.current = null; setSerialOn(false); toFrame({ type: "serial-status", connected: false }); if (err) setSerialError(`기기와의 연결이 끊겼어요: ${err}`); });
      setSerialOn(true); toFrame({ type: "serial-status", connected: true });
    } catch (e) { setSerialError(`기기를 열지 못했어요(${e instanceof Error ? e.message : "알 수 없음"}). 다른 프로그램이 이 보드를 쓰고 있으면 닫아 주세요.`); }
  }
  async function disconnect() { await session.current?.close(); session.current = null; setSerialOn(false); toFrame({ type: "serial-status", connected: false }); }

  if (!entry || !bundle) return <div className="code-pane"><h4>웹 화면 미리보기</h4><p className="muted">미리 볼 웹 화면(HTML 파일)이 아직 없어요. web/ 폴더에 index.html을 만들면 여기서 바로 볼 수 있어요. 달그락에게 “센서 값을 보여 주는 화면을 만들어 주세요”라고 말해 보세요.</p></div>;
  return <div className="code-pane">
    <h4>웹 화면 미리보기</h4>
    <PhoneApp key={entry} projectId={project.id} entry={entry} stamp={project.codeSpace?.updatedAt ?? ""} />
    <div className="code-preview-bar">
      {screen.previewPages.length > 1 && <select aria-label="미리 볼 화면" value={entry} onChange={(e) => { setPage(e.target.value); setLogs([]); }}>{screen.previewPages.map((p) => <option key={p} value={p}>{p}</option>)}</select>}
      {screen.previewPages.length === 1 && <span className="code-path">{entry}</span>}
      <button type="button" onClick={() => { setLogs([]); setRun(run + 1); }}>다시 띄우기</button>
      {env?.webSerial
        ? serialOn ? <button type="button" onClick={() => void disconnect()}>기기 연결 끊기</button> : <button type="button" onClick={() => void connect()}>기기 연결 (USB 시리얼 · {baud})</button>
        : <small className="muted">기기 연결(USB 시리얼)은 PC의 크롬·엣지에서 돼요.</small>}
      {serialOn && <span className="code-good">기기와 이어졌어요</span>}
    </div>
    {asked && !serialOn && <p className="code-note" role="status">미리보기 화면이 기기 연결을 바라고 있어요. 위의 ‘기기 연결’을 눌러 보드를 골라 주세요.</p>}
    {serialError && <p className="code-alert" role="alert">{serialError}</p>}
    {bundle.notes.length > 0 && <ul className="code-note">{bundle.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
    <iframe key={`${entry}:${run}`} ref={frame} className="code-preview" title={`${entry} 미리보기`} sandbox={PREVIEW_SANDBOX} allow={PREVIEW_ALLOW} referrerPolicy="no-referrer" srcDoc={bundle.html} />
    <details className="code-console" open={logs.some((l) => l.level === "error")}><summary>미리보기가 남긴 글 {logs.length}</summary>{logs.length ? <ol>{logs.map((l, i) => <li key={i} className={l.level}>{l.text}</li>)}</ol> : <p className="muted">console.log와 오류가 여기에 보여요.</p>}</details>
    <details><summary>미리보기는 이렇게 가둬져 있어요</summary><ul>
      <li>달그락과 분리된 틀 안에서 돌아요. 미리보기 코드는 달그락의 로그인 정보·저장된 것·내 프로젝트에 닿지 못해요.</li>
      <li>바깥 사이트의 스크립트·그림·글꼴은 불러오지 못해요. 필요한 코드는 작업 공간에 파일로 넣어요.</li>
      <li>기기와는 USB 시리얼로 이어 볼 수 있어요. 미리보기 코드가 포트를 직접 열지는 못하고, 이 화면이 사람이 고른 포트의 줄만 주고받아 줘요(<code>dalgrak.serial.onLine</code>, <code>dalgrak.serial.send</code>).</li>
      <li>와이파이 기기와는 웹소켓으로 이어 볼 수 있어요: 내 컴퓨터(<code>ws://localhost</code>)와 암호화된 주소(<code>wss://</code>)만 돼요. 집 안 기기의 <code>ws://192.168…</code> 주소는 브라우저가 막아서, 묶음을 내려받아 내 컴퓨터에서 열어야 해요.</li>
      <li>블루투스(BLE)는 미리보기에서 쓸 수 없어요. 묶음을 내려받아 내 컴퓨터의 크롬에서 열면 쓸 수 있어요.</li>
    </ul></details>
  </div>;
}
