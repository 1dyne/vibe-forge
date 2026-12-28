"use client";
import { IconBulb, IconCheck, IconWarn } from "./icons";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { LocalProject, TestCase } from "../lib/project-types";
import { boardCatalogId, boardFlashFor, decideFlashPath, expectPattern, FLASH_WAIT, hasSketch, matchSerial, serialEvidence, serverCompiles, unsupportedBoardName, type BoardFlash } from "../lib/firmware-shared";
import { classifyLine, firmwareOf, lastFlash, notesOf, type FirmwareNotes } from "../lib/firmware-notes";
import { placeOf, placeText } from "../lib/unit-places";
import { hasUnits, unitsOf, uploadLabel, type DesignUnit } from "../lib/units";
import { unitFiles } from "../lib/units-linux";
import { guideIdByName } from "../lib/firmware-guide";
import { spaceHasCode } from "../lib/linux-device";
import { ideSteps, symptoms, webSteps, type EasyStep } from "../lib/firmware-steps";
import { fillSlots, findSlots, type SecretSlot, type SecretValues } from "../lib/device/secret-slots";
import { FirmwareSecrets } from "./firmware-secrets";
import { rawError, serialTrouble, uploadTrouble, type UploadTrouble } from "../lib/upload-trouble";
import { flasher, fromBase64, isMobile, pickPort, readLines, serialApi, sha256Hex, type SerialSession, type WebSerialPort } from "../lib/esp-flasher";

// 테스트 탭의 "펌웨어 올리기 + 시리얼 창". 화면이 스스로 길을 고른다:
//   이 화면에서(크롬·엣지 PC + ESP32 계열 + .ino. 컴파일은 코드 작업 공간의 코드면 서버가, 그 밖에는 켜져 있는 연결 앱이) 또는 Arduino IDE를 따라 하는 길.
// 시리얼 창은 기대 줄이 나왔는지 표시만 한다. 통과는 사람이 버튼으로 정한다.

type Act = (input: Record<string, unknown>) => void;
type Problem = { file: string | null; line: number | null; raw: string; plain: string; next: string };
type CompileView = { state: "idle" | "sending" | "compiling" | "ready" | "failed"; status: string[]; problems: Problem[]; log: string; version: string | null; images: Array<{ name: string; offset: number; size: number; sha256: string }> };
type FlashView = { state: "idle" | "flashing" | "done" | "failed"; percent: number; part: string; error: UploadTrouble | null };
type Line = { at: number; text: string };

const MAX_LINES = 500;
const idleCompile: CompileView = { state: "idle", status: [], problems: [], log: "", version: null, images: [] };

type CompilePlace = { online: boolean; serverCompile: { available?: boolean; cores?: string[] } | null; /** 지금 다시 확인한다 */ recheck?: () => void; /** 한 번이라도 확인했는가. 확인 전에는 '못 올려요'라고 말하지 않는다 */ loaded?: boolean };
/** 컴파일을 맡을 곳: 연결 앱이 켜져 있는지, 서버가 컴파일해 줄 수 있는지 */
export function useCompilePlace(): CompilePlace {
  const [place, setPlace] = useState<CompilePlace>({ online: false, serverCompile: null });
  const again = useRef<() => void>(() => {});
  useEffect(() => {
    let stop = false;
    const check = () => fetch("/api/helper/status", { cache: "no-store" }).then((r) => r.ok ? r.json() : { online: false }).then((s) => { if (!stop) setPlace({ online: !!s.online, serverCompile: s.serverCompile ?? null, loaded: true }); }).catch(() => {});
    again.current = check;
    check();
    const t = setInterval(check, 10_000);
    return () => { stop = true; clearInterval(t); };
  }, []);
  return { ...place, recheck: () => again.current() };
}

function Steps({ steps, title, slots = {} }: { steps: EasyStep[]; title: string; slots?: Record<string, ReactNode> }) {
  const [done, setDone] = useState<Record<string, boolean>>({});
  return <section className="fw-steps" aria-label={title}><h4>{title}</h4><ol>
    {steps.map((s, i) => <li key={s.id} className={done[s.id] ? "done" : ""} data-step={s.id}>
      <label className="fw-step-check"><input type="checkbox" checked={!!done[s.id]} onChange={(e) => setDone({ ...done, [s.id]: e.target.checked })} /> <b>{i + 1}.</b></label>
      <div><p className="fw-do">{s.do}</p><p className="fw-see"><span>그러면</span> {s.see}</p>
        {/* 그림이 아직 없다. 빈 그림 자리의 설명글("그림 자리: …")은 사람에게 보이지 않는다 */}
        {s.tip && <p className="fw-tip"><IconBulb/> {s.tip}</p>}
        {slots[s.id] && <div className="fw-action">{slots[s.id]}</div>}</div>
    </li>)}
  </ol></section>;
}

function NotesPanel({ notes }: { notes: FirmwareNotes | undefined }) {
  if (!notes) return <aside className="fw-notes"><h4>이 펌웨어가 하는 일</h4><p className="muted">아직 설명이 없어요. 달그락에게 “이 펌웨어가 어떻게 동작하는지 적어 주세요”라고 말해 주세요. 설명이 있으면 시리얼 줄마다 뜻이 붙어요.</p></aside>;
  return <aside className="fw-notes" aria-label="이 펌웨어가 하는 일"><h4>이 펌웨어가 하는 일{notes.version && <span className="pill">v{notes.version}</span>}</h4>
    <p>{notes.summary}</p>
    <h5>켜면 이렇게 돼요</h5><ol>{notes.onBoot.map((x, i) => <li key={i}>{x}</li>)}</ol>
    <h5>정상이면</h5><ul>{notes.normal.map((x, i) => <li key={i}>✓ {x}</li>)}</ul>
    {notes.serialLines.length > 0 && <><h5>시리얼 줄의 뜻</h5><ul className="fw-line-notes">{notes.serialLines.map((l, i) => <li key={i} className={l.kind}><code>{l.pattern}</code> {l.meaning}{l.next && <small> → {l.next}</small>}</li>)}</ul></>}
    {notes.faults.length > 0 && <><h5>고장 신호</h5><ul className="fw-faults">{notes.faults.map((f, i) => <li key={i}><b>{f.sign}</b> — {f.meaning}<br /><small>할 일: {f.next}</small></li>)}</ul></>}
  </aside>;
}

function ExpectCard({ c, lines, onAction, busy }: { c: TestCase; lines: string[]; onAction: Act; busy: boolean }) {
  const matches = useMemo(() => matchSerial(c.expect.serial ?? [], lines), [c.expect.serial, lines]);
  const seen = matches.filter((m) => m.seen).length;
  const [sent, setSent] = useState<string | null>(null);
  return <article className="fw-expect" data-case={c.id}>
    <header><b>{c.stage}단계 · {c.title}</b><span className={`pill ${seen === matches.length ? "pass" : "unknown"}`}>{seen}/{matches.length} 나옴</span></header>
    <p className="muted">할 일: {c.do}</p>
    <ul>{matches.map((m) => <li key={m.expected} className={m.seen ? "seen" : "waiting"}>{m.seen ? "✓ 이 줄이 나왔어요" : "… 아직 안 나왔어요"} <code>{m.expected}</code>{m.line && <small> ← “{m.line.slice(0, 80)}”</small>}</li>)}</ul>
    {c.expect.observe && <p className="muted">눈으로 볼 것: {c.expect.observe}</p>}
    <p className="fw-confirm-hint">줄이 나왔다고 저절로 통과되지 않아요. 보드에서 본 것과 함께 확인하고 눌러 주세요.</p>
    <div className="row-btns">{(["pass", "fail", "unknown"] as const).map((st) => <button key={st} disabled={busy || !lines.length} onClick={() => { onAction({ action: "test_result", caseId: c.id, status: st, evidence: serialEvidence(matches, lines) }); setSent(st); }}>{{ pass: "기대대로 돼요", fail: "달라요", unknown: "모르겠어요" }[st]}</button>)}</div>
    {sent && <p className="fw-sent" role="status">테스트 결과로 보냈어요({{ pass: "기대대로", fail: "다름", unknown: "모름" }[sent as "pass"]}).</p>}
  </article>;
}

const SECRET_ORDER = (found: SecretSlot[]) => found.filter((slot, i) => found.findIndex((x) => x.id === slot.id) === i);
const HOW: Record<string, string> = { web: "이 화면에서", ide: "Arduino IDE로", helper: "연결 앱이 내 컴퓨터에서 (허락한 뒤)", copy: "파일을 옮겨서" };

/** 만들기 카드에서 '직접 올리는 법'을 누른 장치. 긴 안내가 그 장치로 열린다 */
let asked: { projectId: string; unitId?: string; instance?: string } | null = null;
export const askFlashGuide = (projectId: string, unitId?: string, instance?: string) => { asked = { projectId, unitId, instance }; window.dispatchEvent(new Event("dalgrak:flash-guide")); };

/** 장치가 여럿이면 장치를 고르게 하고, 고른 장치에 맞는 올리는 길을 보여 준다 */
export function FirmwareFlash({ project, onAction, busy }: { project: LocalProject; onAction: Act; busy: boolean }) {
  const blueprint = project.build?.blueprint;
  const split = hasUnits(blueprint);
  const units = useMemo(() => unitsOf(blueprint), [blueprint]);
  const [picked, setPicked] = useState<string | null>(null);
  const [one, setOne] = useState<Record<string, string>>({});
  useEffect(() => {
    const take = () => { const a = asked; if (a?.projectId !== project.id || !a.unitId) return; asked = null; setPicked(a.unitId); if (a.instance) setOne((o) => ({ ...o, [a.unitId!]: a.instance! })); };
    take(); window.addEventListener("dalgrak:flash-guide", take); return () => window.removeEventListener("dalgrak:flash-guide", take);
  }, [project.id]);
  const unit = units.find((u) => u.id === picked) ?? units[0] ?? null;
  if (!unit || (!split && unit.platform === "arduino")) return <FlashOne project={project} onAction={onAction} busy={busy} unit={null} instance={null} />;
  const instance = unit.count > 1 ? (one[unit.id] ?? unit.instances[0]?.id ?? null) : null;
  const nameOf = (id: string) => { const p = placeOf(project, unit.id, id); return p ? placeText(p) : id; };
  return <div className="fw-units">
    {units.length > 1 && <nav className="fw-unit-pick" aria-label="장치 고르기"><p className="muted">이 설계는 장치가 {units.length}가지예요. 코드를 올릴 장치를 골라 주세요. 장치마다 따로 올리고, 기록도 따로 남아요.</p>
      <div className="fw-unit-tabs">{units.map((u) => { const last = lastFlash(project, u.id); return <button key={u.id} type="button" className={u.id === unit.id ? "active" : ""} aria-pressed={u.id === unit.id} onClick={() => setPicked(u.id)}><b>{u.name}{u.count > 1 ? ` × ${u.count}` : ""}</b><small>{u.board}</small><small>{last ? `올림${last.version ? ` v${last.version}` : ""}` : "아직 안 올림"}</small></button>; })}</div></nav>}
    <p className="fw-unit-role"><b>{unit.name}</b> · {unit.role}</p>
    {unit.count > 1 && <div className="fw-unit-one"><label>어느 한 대에 올리나요? <select value={instance ?? ""} onChange={(e) => setOne({ ...one, [unit.id]: e.target.value })}>{unit.instances.map((i) => <option key={i.id} value={i.id}>{nameOf(i.id)}</option>)}</select></label>
      <ul>{unit.instances.map((i) => { const done = [...firmwareOf(project).flashes].reverse().find((f) => f.ok && f.unitId === unit.id && f.instance === i.id); return <li key={i.id} className={done ? "done" : ""}>{done ? "✓" : "…"} {nameOf(i.id)}{Object.keys(i.settings).length > 0 && <small> ({Object.entries(i.settings).map(([k, v]) => `${k}=${v}`).join(", ")})</small>} {done ? `올림${done.version ? ` v${done.version}` : ""}` : "아직 안 올림"}</li>; })}</ul>
      <p className="muted">{unit.platform === "arduino" ? <>코드는 한 벌이에요. 여기서 올리면 번호가 저절로 들어가요. 다른 프로그램으로 직접 올릴 때만 <code>unit_config</code> 파일의 번호를 바꿔요.</> : <>코드는 한 벌이에요. 올리기 전에 <code>unit_config</code> 파일에서 이 한 대의 번호만 바꿔요.</>}</p></div>}
    {unit.platform === "arduino"
      ? <FlashOne key={`${unit.id}:${instance ?? ""}`} project={project} onAction={onAction} busy={busy} unit={unit} instance={instance} />
      : <CopyUpload key={`${unit.id}:${instance ?? ""}`} project={project} unit={unit} unitId={split ? unit.id : null} instance={instance} />}
  </div>;
}

/** Arduino로 올리지 않는 장치(리눅스 컴퓨터, 파이썬 보드): 옮길 파일과 순서를 보여 주고, 사람이 올렸다고 누르면 기록한다 */
function CopyUpload({ project, unit, unitId, instance }: { project: LocalProject; unit: DesignUnit; unitId: string | null; instance: string | null }) {
  const files = useMemo(() => [
    ...(project.build?.artifacts ?? []).filter((a) => a.kind === "firmware" && (unitId ? a.unitId === unit.id : true)).map((a) => ({ name: a.filename, label: "장치에서 돌릴 프로그램" })),
    ...unitFiles(project).filter((f) => f.unitId === unit.id).map((f) => ({ name: f.filename, label: f.label }))
  ], [project, unit.id, unitId]);
  const notes = notesOf(project, unitId);
  const [recorded, setRecorded] = useState(lastFlash(project, unitId));
  const [version, setVersion] = useState(notes?.version ?? "");
  const [error, setError] = useState<string | null>(null);
  async function record(ok: boolean) {
    setError(null);
    const r = await fetch(`/api/projects/${project.id}/firmware`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "flash", method: "copy", ok, version: version.trim() || null, ...(unitId ? { unitId } : {}), ...(instance ? { instance } : {}) }) });
    const j = await r.json().catch(() => null);
    if (r.ok && j) setRecorded(lastFlash(j.project, unitId)); else setError(j?.error ?? "기록하지 못했어요. 다시 눌러 주세요.");
  }
  return <section className="fw-flash" aria-label={`${unit.name}에 프로그램 올리기`}>
    <div className="fw-path ide" role="status"><b>{uploadLabel(unit.upload.method)}</b>
      <p>이 장치는 {unit.platform === "linux" ? "리눅스 컴퓨터라 이 화면에서 바로 올리지 않아요. 아래 파일을 순서대로 따라 해 주세요." : unit.platform === "micropython" ? "파이썬으로 돌리는 보드라 이 화면에서 바로 올리지 않아요. 아래 파일을 보드에 옮겨 주세요." : `${unit.platform} 방식이라 이 화면에서 바로 올리지 않아요. 그 도구로 올려 주세요.`}</p>
      {unit.upload.note && <p>{unit.upload.note}</p>}</div>
    {recorded && <p className="muted fw-last">마지막으로 올린 것: {recorded.version ? `v${recorded.version} · ` : ""}{new Date(recorded.at).toLocaleString("ko-KR")} · {HOW[recorded.method] ?? recorded.method}</p>}
    <div className="fw-grid"><div className="fw-main">
      <section className="fw-steps" aria-label="옮길 파일"><h4>작업대에 있는 이 장치의 파일</h4>
        {files.length ? <ol className="fw-unit-files">{files.map((f) => <li key={f.name}><code>{f.name}</code> <span>{f.label}</span></li>)}</ol> : <p className="muted">아직 파일이 없어요. 달그락에게 이 장치의 코드를 만들어 달라고 말해 주세요.</p>}
        <p className="muted">파일은 작업대(파일 탭)에서 열거나 내려받아요. 비밀번호 같은 값은 파일에 적혀 있지 않아요. 빈칸을 채우는 방법이 파일 안에 있어요.</p></section>
      <div className="fw-action fw-ide-done"><label>올린 버전 <input value={version} placeholder="모르면 비워 두세요" onChange={(e) => setVersion(e.target.value)} /></label>
        <button onClick={() => record(true)}>옮겨서 실행했어요</button><button onClick={() => record(false)}>해 봤는데 안 됐어요</button></div>
      {error && <p className="fw-problems" role="alert">{error}</p>}
    </div><NotesPanel notes={notes} /></div>
  </section>;
}

function FlashOne({ project, onAction, busy, unit, instance }: { project: LocalProject; onAction: Act; busy: boolean; unit: DesignUnit | null; instance: string | null }) {
  const unitId = unit?.id ?? null;
  const catalogId = boardCatalogId(project, unitId);
  const board: BoardFlash | null = boardFlashFor(catalogId);
  // 이름만 적힌 보드도 설계에 있는 보드다: '보드를 모른다'고 하지 않고, 아는 안내표가 있으면 그것으로 안내한다
  const named = catalogId ? null : (project.build?.blueprint.components.find((c) => c.ref === unit?.boardRef || (!unit?.boardRef && c.type === "board"))?.valueOrModel ?? null);
  const guideId = catalogId ?? guideIdByName(named);
  const place = useCompilePlace();
  const helperOnline = place.online;
  const [env, setEnv] = useState<{ webSerial: boolean; mobile: boolean } | null>(null);
  useEffect(() => { setEnv({ webSerial: !!serialApi(), mobile: isMobile() }); }, []);
  const decision = env ? decideFlashPath({ ...env, helperOnline, serverCompile: !place.loaded || serverCompiles(place.serverCompile, board), unsupportedBoard: unsupportedBoardName(project, unitId) ?? named, board, hasSketch: hasSketch(project, unitId) }) : null;
  const notes = notesOf(project, unitId);
  const [recorded, setRecorded] = useState(lastFlash(project, unitId));

  const [compile, setCompile] = useState<CompileView>(idleCompile);
  const binary = useRef<Array<{ name: string; offset: number; data: Uint8Array }> | null>(null);
  // 올릴 때만 넣는 값: 이 화면의 메모리에만 있다. 서버로 보내지 않는다
  const [slots, setSlots] = useState<SecretSlot[]>([]);
  const [secrets, setSecrets] = useState<SecretValues>({});
  const port = useRef<WebSerialPort | null>(null);
  const [portReady, setPortReady] = useState(false);
  const [flash, setFlash] = useState<FlashView>({ state: "idle", percent: 0, part: "", error: null });
  const [lines, setLines] = useState<Line[]>([]);
  const [serialOpen, setSerialOpen] = useState(false);
  const [serialError, setSerialError] = useState<string | null>(null);
  const [baud, setBaud] = useState(notes?.baud ?? board?.baud ?? 115200);
  const session = useRef<SerialSession | null>(null);
  const [command, setCommand] = useState("");
  const [ideVersion, setIdeVersion] = useState(notes?.version ?? "");
  useEffect(() => () => { void session.current?.close(); }, []);

  const serialCases = (project.testPlan?.cases ?? []).filter((c) => c.expect.serial?.length && (!unitId || !c.unit || c.unit === unitId));
  const texts = useMemo(() => lines.map((l) => l.text), [lines]);
  const path = decision?.path ?? "ide";

  const record = useCallback(async (body: Record<string, unknown>) => {
    const r = await fetch(`/api/projects/${project.id}/firmware`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "flash", ...body, ...(unitId ? { unitId } : {}), ...(instance ? { instance } : {}) }) });
    if (r.ok) { const j = await r.json(); setRecorded(lastFlash(j.project, unitId)); }
  }, [project.id, unitId, instance]);

  async function startCompile() {
    binary.current = null;
    setCompile({ ...idleCompile, state: "sending" });
    const r = await fetch("/api/helper/compile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: project.id, ...(unitId ? { unitId } : {}), ...(instance ? { instance } : {}) }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setCompile({ ...idleCompile, state: "failed", problems: [{ file: null, line: null, raw: "", plain: j.error ?? "펌웨어 만들기를 시작하지 못했어요.", next: "잠시 뒤 다시 눌러 주세요." }] }); return; }
    setCompile({ ...idleCompile, state: "compiling", version: j.version ?? null, status: [j.by === "server" ? "서버에서 펌웨어를 만들고 있어요. 기다려 주세요." : "연결 앱에게 맡겼어요. 기다려 주세요."] });
    let from = 0;
    for (let i = 0; i < 1500; i++) {
      const res = await fetch(`/api/helper/compile/${j.jobId}?from=${from}`, { cache: "no-store" });
      const s = await res.json().catch(() => null);
      if (!res.ok || !s) { setCompile((c) => ({ ...c, state: "failed", problems: [{ file: null, line: null, raw: "", plain: s?.error ?? "진행을 읽지 못했어요.", next: "다시 눌러 주세요." }] })); return; }
      from = s.next;
      if (s.events.length) setCompile((c) => ({ ...c, status: [...c.status, ...s.events.map((e: { text: string }) => e.text)].slice(-8) }));
      if (s.result) {
        if (!s.result.ok) { setCompile((c) => ({ ...c, state: "failed", problems: s.result.problems, log: s.result.log })); return; }
        const b = await fetch(`/api/helper/compile/${j.jobId}/binary`, { cache: "no-store" });
        const bj = await b.json().catch(() => null);
        if (!b.ok || !bj) { setCompile((c) => ({ ...c, state: "failed", problems: [{ file: null, line: null, raw: "", plain: bj?.error ?? "만든 파일을 받지 못했어요.", next: "다시 눌러 주세요." }] })); return; }
        binary.current = bj.images.map((im: { name: string; offset: number; base64: string }) => ({ name: im.name, offset: im.offset, data: fromBase64(im.base64) }));
        setSlots(SECRET_ORDER(binary.current!.flatMap((b) => findSlots(b.data))));
        setCompile((c) => ({ ...c, state: "ready", images: s.result.images, version: s.result.version ?? c.version, log: s.result.log }));
        return;
      }
    }
    setCompile((c) => ({ ...c, state: "failed", problems: [{ file: null, line: null, raw: "", plain: "너무 오래 걸려요.", next: j.by === "server" ? "잠시 뒤 다시 눌러 주세요." : "연결 앱 창을 확인하고 다시 눌러 주세요." }] }));
  }

  async function connect() {
    if (session.current) { await session.current.close(); session.current = null; setSerialOpen(false); }
    const p = await pickPort();
    port.current = p;
    setPortReady(!!p);
  }

  async function openSerial() {
    if (!port.current) return;
    setSerialError(null);
    try {
      session.current = await readLines(port.current, baud, (text) => setLines((ls) => [...ls, { at: Date.now(), text }].slice(-MAX_LINES)), (err) => { setSerialOpen(false); session.current = null; if (err) setSerialError(`시리얼이 끊겼어요: ${err}. 케이블을 확인하고 ‘시리얼 창 열기’를 다시 눌러 주세요.`); });
      setSerialOpen(true);
    } catch (error) {
      setSerialError(serialTrouble(error));
    }
  }

  async function stopSerial() { await session.current?.close(); session.current = null; setSerialOpen(false); }

  async function sendCommand() {
    const line = command.trim();
    if (!line || !session.current) return;
    try { await session.current.send(line); setLines((ls) => [...ls, { at: Date.now(), text: `> ${line}` }].slice(-MAX_LINES)); setCommand(""); }
    catch (error) { setSerialError(`보내지 못했어요(${error instanceof Error ? error.message : "알 수 없음"}).`); }
  }

  async function startFlash() {
    if (!port.current || !binary.current) return;
    await stopSerial();
    setFlash({ state: "flashing", percent: 0, part: "", error: null });
    try {
      // 빈자리가 있는 묶음은 사본에 값을 써 넣어 올린다. 받은 묶음(binary.current)은 그대로 둔다
      const parts = await Promise.all(binary.current.map(async (b) => findSlots(b.data).length ? { ...b, data: (await fillSlots(b.data, secrets)).image } : b));
      await flasher()(port.current, parts, { progress: (p) => setFlash((f) => ({ ...f, percent: Math.round(((p.part - 1) * 100 + p.percent) / p.parts), part: `${p.part}/${p.parts}` })), log: () => {}, expectChip: board?.chip });
      setFlash({ state: "done", percent: 100, part: "", error: null });
      const app = binary.current.find((b) => b.offset >= 0x10000) ?? binary.current.at(-1)!;
      await record({ method: "web", ok: true, version: compile.version, sha256: await sha256Hex(app.data) });
      setLines([]);
      await openSerial();
    } catch (error) {
      const trouble = uploadTrouble(error, board);
      setFlash({ state: "failed", percent: 0, part: "", error: trouble });
      await record({ method: "web", ok: false, version: compile.version, trouble: trouble.kind, note: rawError(error) });
    }
  }

  if (!decision) return null;
  return <section className="fw-flash" aria-label="펌웨어 올리기와 시리얼 창">
    {/* 올릴 코드가 아직 없으면 먼저 그것을 말한다(순서만 읽고 따라 하다 막히지 않게) */}
    {!hasSketch(project, unitId) && <p className="notice" role="status">올릴 코드가 아직 없어요. 코드가 준비되면 이 순서대로 올려요.</p>}
    {path === "wait" ? <div className="fw-path wait" role="status">
      <b>{FLASH_WAIT.title}</b>
      <p>{FLASH_WAIT.reason}</p>
      <button type="button" className="primary" onClick={() => place.recheck?.()}>{FLASH_WAIT.retry}</button>
    </div> : <div className={`fw-path ${path}`} role="status">
      <b>{path === "web" ? "이 화면에서 바로 올릴 수 있어요" : decision.title}</b>
      {decision.reasons.length > 0 && <ul>{decision.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
      {decision.fix && <p>{decision.fix}</p>}
    </div>}
    {recorded && <p className="muted fw-last">마지막으로 올린 것: {recorded.version ? `v${recorded.version} · ` : ""}{new Date(recorded.at).toLocaleString("ko-KR")} · {HOW[recorded.method] ?? recorded.method}</p>}

    <div className="fw-grid">
      <div className="fw-main">
        {path === "web" && board ? <>
          <Steps steps={webSteps(board)} title={`${board.boardName}에 올리는 순서`} slots={{
            compile: <><button className="primary" disabled={compile.state === "sending" || compile.state === "compiling"} onClick={startCompile}>{compile.state === "ready" ? "다시 만들기" : "① 펌웨어 만들기"}</button>
              {compile.state === "compiling" && <ul className="fw-status" aria-live="polite">{compile.status.map((s, i) => <li key={i}>{s}</li>)}</ul>}
              {compile.state === "ready" && <p className="fw-ok" role="status">준비됐어요{compile.version ? ` (v${compile.version})` : ""}. 파일 {compile.images.length}개, 모두 {Math.round(compile.images.reduce((n, i) => n + i.size, 0) / 1024)}KB.</p>}
              {compile.state === "failed" && <div className="fw-problems" role="alert"><b>펌웨어를 만들지 못했어요</b><ul>{compile.problems.map((p, i) => <li key={i}><p>{p.plain}{p.file && <small> ({p.file}{p.line ? ` ${p.line}번째 줄` : ""})</small>}</p><p className="fw-next">할 일: {p.next}</p>{p.raw && <code>{p.raw}</code>}</li>)}</ul>{compile.log && <details><summary>원래 오류 글 보기</summary><pre>{compile.log.slice(-4000)}</pre></details>}</div>}</>,
            port: <><button disabled={flash.state === "flashing"} onClick={connect}>② 보드 연결하기</button>{portReady && <span className="fw-ok" role="status">연결됐어요</span>}</>,
            flash: <><FirmwareSecrets slots={compile.state === "ready" ? slots : []} values={secrets} onChange={setSecrets} disabled={flash.state === "flashing"} />
              <button className="primary" disabled={!portReady || compile.state !== "ready" || flash.state === "flashing"} onClick={startFlash}>③ 보드에 올리기</button>
              {flash.state === "flashing" && <div className="fw-progress" role="progressbar" aria-valuenow={flash.percent} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${flash.percent}%` }} /><span>{flash.percent}% 올리는 중… 케이블을 건드리지 마세요</span></div>}
              {flash.state === "done" && <p className="fw-ok" role="status">다 올렸어요. 아래 시리얼 창을 봐 주세요.</p>}
              {flash.state === "failed" && <div className="fw-problems" role="alert"><b>{flash.error!.title}</b><ol>{flash.error!.steps.map((x) => <li key={x}>{x.replace("다시 올리기", "③ 보드에 올리기")}</li>)}</ol></div>}</>
          }} />
        </> : path === "wait" ? null : <>
          <Steps steps={ideSteps(guideId, board, { folder: spaceHasCode(project) })} title="Arduino IDE로 올리는 순서" />
          <div className="fw-action fw-ide-done"><label>올린 펌웨어 버전 <input value={ideVersion} placeholder="모르면 비워 두세요" onChange={(e) => setIdeVersion(e.target.value)} /></label>
            <button onClick={() => record({ method: "ide", ok: true, version: ideVersion.trim() || null })}>IDE로 올렸어요</button></div>
        </>}
        <details className="fw-symptoms"><summary>잘 안 되면 (증상별로 할 일)</summary><ul>{symptoms(guideId, board).map((s) => <li key={s.id}><b>{s.symptom}</b><ol>{s.next.map((n, i) => <li key={i}>{n}</li>)}</ol></li>)}</ul></details>
      </div>
      <NotesPanel notes={notes} />
    </div>

    {path === "web" && <section className="fw-serial" aria-label="시리얼 창">
      <header><h4>시리얼 창</h4>
        <label>속도 <select value={baud} onChange={(e) => setBaud(Number(e.target.value))}>{[9600, 57600, 115200, 230400, 460800].map((b) => <option key={b} value={b}>{b}</option>)}</select></label>
        {serialOpen ? <button onClick={stopSerial}>닫기</button> : <button disabled={!portReady} onClick={openSerial}>시리얼 창 열기</button>}
        <button onClick={() => setLines([])} disabled={!lines.length}>지우기</button>
      </header>
      {serialError && <p className="fw-problems" role="alert">{serialError}</p>}
      {!serialOpen && !lines.length && <p className="muted">올리기가 끝나면 저절로 열려요. 이미 올린 보드라면 ‘② 보드 연결하기’ 뒤 ‘시리얼 창 열기’를 눌러요.</p>}
      {serialOpen && !lines.length && <p className="muted">줄을 기다리는 중이에요. 5초가 지나도 아무것도 없으면: {board?.silentHint}</p>}
      {serialOpen && <form className="fw-send" onSubmit={(e) => { e.preventDefault(); void sendCommand(); }}><input aria-label="보드에 보낼 명령" value={command} placeholder="테스트의 ‘할 일’에 적힌 명령(예: log 2)을 쳐서 보내요" onChange={(e) => setCommand(e.target.value)} /><button type="submit" disabled={!command.trim()}>보내기</button></form>}
      <ol className="fw-lines" aria-live="polite">{lines.slice(-200).map((l, i) => { const n = classifyLine(notes, l.text, expectPattern); return <li key={`${l.at}-${i}`} className={n?.kind ?? ""}><code>{l.text}</code>{n && <small>{n.kind === "fault" ? <IconWarn/> : n.kind === "warning" ? <IconWarn/> : <IconCheck/>} {n.meaning}{n.next ? ` → ${n.next}` : ""}</small>}</li>; })}</ol>
    </section>}

    {serialCases.length > 0 && <section className="fw-expects" aria-label="기대하는 줄"><h4>기대하는 줄 (테스트 계획)</h4>
      {path === "ide" && <p className="muted">Arduino IDE 시리얼 모니터의 줄을 아래 칸에 붙여 넣으면 같은 방법으로 대조해요.</p>}
      {path === "ide" && <PasteLines onLines={(ls) => setLines(ls.map((text, i) => ({ at: i, text })))} />}
      {serialCases.map((c) => <ExpectCard key={c.id} c={c} lines={texts} onAction={onAction} busy={busy} />)}
    </section>}
  </section>;
}

function PasteLines({ onLines }: { onLines: (lines: string[]) => void }) {
  const [text, setText] = useState("");
  return <div className="evidence-input"><textarea aria-label="시리얼 모니터 줄 붙여 넣기" placeholder="시리얼 모니터에 찍힌 줄을 붙여 넣어 주세요" value={text} onChange={(e) => { setText(e.target.value); onLines(e.target.value.split(/\r?\n/).filter((l) => l.trim())); }} /></div>;
}

/** 연결 앱이 켜져 있는지만 필요한 화면용 */
export function useHelperOnline() { return useCompilePlace().online; }
