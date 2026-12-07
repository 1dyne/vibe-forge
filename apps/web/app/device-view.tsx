"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { LocalProject } from "../lib/project-types";
import { addPoint, checkLines, checkPage, latestValues, pageSize, penPoint, pointCount, series, splitLines, strokeShape, type DataLine, type PenPage, type PenStroke, type Sample, type StrokeShape } from "../lib/device/data";
import { DEVICE_LIMITS } from "../lib/device/limits";
import { isWearable, RISK_DOMAINS, WEARABLE_NOTICE } from "../lib/scope";
import { attachPhotoToChat } from "./person-post";
import css from "./device-view.module.css";

// 기기 데이터: 만든 기기와 달그락이 주고받는 길을 한 화면에서 본다.
//  1. 기기: 만들기(열쇠는 한 번만 보임)·목록·마지막 접속·끊기·알림 종류 켜고 끄기
//  2. 들어오는 값: 서버를 거친 값(SSE) 또는 브라우저에 직접 이은 값(Web Serial·Web Bluetooth). 값 표와 간단한 그래프
//  3. 필기: 데이터 약속에 획 메시지(x, y, 펜 올림/내림…)가 있으면 캔버스에 실시간으로 그린다. 쪽 저장·지우기·이미지·대화에 붙이기

type Device = { id: string; name: string; projectId: string | null; kinds: Record<string, boolean>; createdAt: string; lastSeenAt: string | null; revokedAt: string | null; hasContract: boolean };
type KindInfo = { kind: string; label: string; help: string; color: string; icon: string };
type Listing = { devices: Device[]; kinds: KindInfo[]; limits: { devicesPerOwner: number; eventsPerDevice: number; eventDays: number; dataDays: number; dataBytesPerDevice: number } };

const json = { "content-type": "application/json" };
const when = (iso: string | null) => {
  if (!iso) return "아직 접속한 적 없어요";
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "방금 접속";
  if (min < 60) return `${min}분 전 접속`;
  if (min < 60 * 24) return `${Math.floor(min / 60)}시간 전 접속`;
  return `${new Date(iso).toLocaleDateString("ko-KR")} 접속`;
};
const SAFETY = RISK_DOMAINS.accounts.safety.slice(0, 2).map((line) => line.replace(/^[a-z-]+: /, ""));

/** 기기 목록·만들기·끊기. projectId가 null이면 계정 기기만(운영자 화면) */
export function DevicesPanel({ projectId, projectName }: { projectId: string | null; projectName?: string }) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [bound, setBound] = useState(projectId !== null);
  const [agreed, setAgreed] = useState(false);
  const [issued, setIssued] = useState<{ name: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/devices", { cache: "no-store" });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error);
      setListing(b);
    } catch (e) { setError(e instanceof Error && e.message ? e.message : "기기 목록을 불러오지 못했어요."); }
  }, []);
  // 마지막 접속 시각이 화면을 열어 둔 동안에도 따라오게 20초마다 다시 읽는다
  useEffect(() => { void load(); const timer = setInterval(() => void load(), 20_000); return () => clearInterval(timer); }, [load]);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || !agreed || busy) return;
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/devices", { method: "POST", headers: json, body: JSON.stringify({ name: name.trim(), projectId: bound ? projectId : null }) });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error);
      setIssued({ name: b.device.name, token: b.token }); setCopied(false); setName(""); setAgreed(false);
      await load();
    } catch (e) { setError(e instanceof Error && e.message ? e.message : "기기를 만들지 못했어요."); } finally { setBusy(false); }
  }
  async function revoke(id: string) {
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/devices/${id}`, { method: "DELETE" });
      if (!r.ok) throw new Error((await r.json()).error);
      setConfirming(null); await load();
    } catch (e) { setError(e instanceof Error && e.message ? e.message : "끊지 못했어요. 다시 눌러 주세요."); } finally { setBusy(false); }
  }
  async function toggle(device: Device, kind: string, on: boolean) {
    setListing((before) => before && { ...before, devices: before.devices.map((d) => (d.id === device.id ? { ...d, kinds: { ...d.kinds, [kind]: on } } : d)) });
    const r = await fetch(`/api/devices/${device.id}`, { method: "PATCH", headers: json, body: JSON.stringify({ kinds: { [kind]: on } }) });
    if (!r.ok) { setError("알림 설정을 바꾸지 못했어요."); await load(); }
  }

  const mine = (listing?.devices ?? []).filter((d) => d.projectId === null || d.projectId === projectId);
  const active = mine.filter((d) => !d.revokedAt), revoked = mine.filter((d) => d.revokedAt);
  return <section className={css.block} aria-label="기기">
    <h4>기기</h4>
    <p className={css.lead}>만든 기기마다 전용 열쇠를 하나씩 줘요. 열쇠로는 <b>그 기기의 알림 읽기</b>{projectId ? <>와 <b>이 프로젝트로 데이터 보내기</b></> : null}만 할 수 있어요. 설계를 고치거나 대화·계정 정보를 볼 수는 없어요.</p>
    {active.length > 0 && <p className={css.lost} role="note"><b>기기를 잃어버렸나요?</b> 아래에서 그 기기의 <b>끊기</b>를 누르세요. 그 열쇠는 바로 쓸 수 없게 돼요.</p>}
    {error && <p className={css.error} role="alert">{error}</p>}
    {issued && <div className={css.issued} role="status">
      <strong>‘{issued.name}’의 열쇠예요. 지금 한 번만 보여요.</strong>
      <p>기기 코드의 열쇠 자리에만 넣어 주세요. 대화창이나 공개 저장소에는 붙이지 마세요. 이 창을 닫으면 다시 볼 수 없고, 잃어버리면 끊고 새로 만들어요.</p>
      <div className={css.keyRow}><code data-testid="device-key">{issued.token}</code><button type="button" onClick={() => { void navigator.clipboard?.writeText(issued.token).then(() => setCopied(true)); }}>{copied ? "복사됨" : "복사"}</button></div>
      <button type="button" className={css.small} onClick={() => setIssued(null)}>기기에 넣었어요 (열쇠 가리기)</button>
    </div>}
    {listing && !active.length && <p className={css.empty}>아직 만든 기기가 없어요.</p>}
    <ul className={css.devices}>
      {active.map((device) => <li key={device.id}>
        <div className={css.deviceHead}>
          <div className={css.deviceName}><strong>{device.name}</strong><small>{device.projectId ? `이 프로젝트 전용 · 알림 읽기와 데이터 보내기${device.hasContract ? "" : " (데이터 약속이 생기면 보낼 수 있어요)"}` : "계정 기기 · 모든 프로젝트의 알림 읽기만"}</small><small>{when(device.lastSeenAt)}</small></div>
          {confirming === device.id
            ? <span className={css.confirm}><em>끊으면 되돌릴 수 없어요.</em><button type="button" className={css.danger} disabled={busy} onClick={() => void revoke(device.id)}>지금 끊기</button><button type="button" onClick={() => setConfirming(null)}>취소</button></span>
            : <button type="button" className={css.danger} onClick={() => setConfirming(device.id)} aria-label={`${device.name} 끊기`}>끊기</button>}
        </div>
        <details className={css.kinds}><summary>받을 알림 고르기</summary>
          <div className={css.kindList}>{(listing?.kinds ?? []).map((k) => <label key={k.kind} title={k.help}><input type="checkbox" checked={device.kinds[k.kind] !== false} onChange={(e) => void toggle(device, k.kind, e.target.checked)} /><i style={{ background: `#${k.color}` }} aria-hidden="true" />{k.label}</label>)}</div>
        </details>
      </li>)}
    </ul>
    {revoked.length > 0 && <details className={css.kinds}><summary>끊은 기기 {revoked.length}개</summary><ul className={css.revoked}>{revoked.map((d) => <li key={d.id}>{d.name} · {new Date(d.revokedAt!).toLocaleDateString("ko-KR")}에 끊음</li>)}</ul></details>}
    <form className={css.create} onSubmit={create}>
      <label className={css.field}><span>새 기기 이름</span><input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="예: 책상 키링" /></label>
      <small className={css.hint}>이름은 암호화하지 않고 저장돼요. 실명이나 연락처는 적지 마세요.</small>
      {projectId && <div className={css.scope} role="radiogroup" aria-label="기기 범위">
        <label><input type="radio" name="device-scope" checked={bound} onChange={() => setBound(true)} />이 프로젝트 전용 <small>({projectName ?? "이 프로젝트"}의 알림 + 데이터 보내기)</small></label>
        <label><input type="radio" name="device-scope" checked={!bound} onChange={() => setBound(false)} />계정 기기 <small>(내 모든 프로젝트의 알림만)</small></label>
      </div>}
      <div className={css.safety}>
        <strong>만들기 전에 읽어 주세요</strong>
        <ul>
          <li>이 열쇠가 든 기기를 잃어버리면 주운 사람이 내 알림(종류·짧은 제목·프로젝트 이름)을 읽고{projectId ? " 이 프로젝트에 값을 보낼" : " 볼"} 수 있어요. 잃어버리면 바로 이 화면에서 <b>끊기</b>를 눌러요.</li>
          <li>열쇠로 할 수 없는 것: 설계 보기·고치기, 대화 보기, 계정 정보 보기, 승인.</li>
          {SAFETY.map((line) => <li key={line}>{line}</li>)}
        </ul>
        <label className={css.agree}><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />읽었어요. 잃어버리면 끊을게요.</label>
      </div>
      <button type="submit" className="primary" disabled={busy || !name.trim() || !agreed}>기기 만들기</button>
      {listing && <small className={css.hint}>한 사람당 {listing.limits.devicesPerOwner}개까지. 알림은 기기마다 최근 {listing.limits.eventsPerDevice}건·{listing.limits.eventDays}일 동안만 쌓아 둬요.</small>}
    </form>
  </section>;
}

// ── 들어오는 값 ─────────────────────────────────────────────────────

type Source = "server" | "serial" | "ble";
type SerialPortLike = { open: (o: { baudRate: number }) => Promise<void>; close: () => Promise<void>; readable: ReadableStream<Uint8Array> | null };
type BleCharacteristic = { startNotifications: () => Promise<unknown>; addEventListener: (type: string, listener: (event: Event) => void) => void; value?: DataView };
type BleDevice = { gatt?: { connect: () => Promise<{ getPrimaryService: (id: string) => Promise<{ getCharacteristic: (id: string) => Promise<BleCharacteristic> }> }>; disconnect: () => void; connected: boolean }; addEventListener: (type: string, listener: () => void) => void };
// 블루투스로 글을 주고받을 때 널리 쓰는 서비스(Nordic UART). 기기 펌웨어가 이 서비스로 줄을 내보내야 해요.
const NUS = "6e400001-b5a3-f393-e0a9-e50e24dcca9e", NUS_TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";
const MAX_SAMPLES = 3000;

/** 이 브라우저에서 직접 잇는 길을 쓸 수 없으면 그 이유 */
export function directSupport(kind: "serial" | "ble"): string | null {
  if (typeof window === "undefined" || typeof navigator === "undefined") return "화면을 준비하고 있어요.";
  if (!window.isSecureContext) return "보안 연결(https)로 연 화면에서만 기기에 직접 이을 수 있어요.";
  if (kind === "serial" && !("serial" in navigator)) return "이 브라우저는 USB로 기기에 직접 잇는 기능(Web Serial)이 없어요. 컴퓨터의 Chrome이나 Edge에서 열어 주세요. 아이폰·아이패드, Firefox, Safari에서는 쓸 수 없어요.";
  if (kind === "ble" && !("bluetooth" in navigator)) return "이 브라우저는 블루투스로 기기에 직접 잇는 기능(Web Bluetooth)이 없어요. 컴퓨터나 안드로이드의 Chrome·Edge에서 열어 주세요. 아이폰·아이패드, Firefox, Safari에서는 쓸 수 없어요.";
  return null;
}

function Chart({ points, unit }: { points: Array<{ at: string; value: number }>; unit: string }) {
  if (points.length < 2) return <p className={css.empty}>값이 두 개 이상 들어오면 그래프가 그려져요.</p>;
  const W = 600, H = 160, pad = 6;
  const values = points.map((p) => p.value);
  const min = Math.min(...values), max = Math.max(...values), spanY = max - min || 1;
  const path = points.map((p, i) => `${i ? "L" : "M"}${(pad + (i / (points.length - 1)) * (W - pad * 2)).toFixed(1)},${(H - pad - ((p.value - min) / spanY) * (H - pad * 2)).toFixed(1)}`).join(" ");
  return <figure className={css.chart}>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`최근 ${points.length}개 값의 그래프. 가장 작은 값 ${min}, 가장 큰 값 ${max}${unit ? ` ${unit}` : ""}`} preserveAspectRatio="none"><path d={path} fill="none" stroke="#3f8f80" strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg>
    <figcaption><span>가장 큰 값 {max}{unit && ` ${unit}`}</span><span>가장 작은 값 {min}{unit && ` ${unit}`}</span><span>최근 {points.length}개</span></figcaption>
  </figure>;
}

function drawPage(canvas: HTMLCanvasElement, strokes: PenStroke[], size: { x0: number; y0: number; w: number; h: number }) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const W = canvas.width, H = canvas.height;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
  const scale = Math.min(W / size.w, H / size.h);
  const ox = (W - size.w * scale) / 2, oy = (H - size.h * scale) / 2;
  ctx.strokeStyle = "#1f1f1f"; ctx.fillStyle = "#1f1f1f"; ctx.lineCap = "round"; ctx.lineJoin = "round";
  const base = Math.max(1.5, W / 500);
  for (const stroke of strokes) {
    if (stroke.length === 1) { const [x, y] = stroke[0]; ctx.beginPath(); ctx.arc(ox + (x - size.x0) * scale, oy + (y - size.y0) * scale, base * 0.7, 0, Math.PI * 2); ctx.fill(); continue; }
    for (let i = 1; i < stroke.length; i++) {
      const a = stroke[i - 1], b = stroke[i];
      ctx.lineWidth = base * (b[2] === undefined ? 1 : 0.4 + b[2] * 1.4);
      ctx.beginPath(); ctx.moveTo(ox + (a[0] - size.x0) * scale, oy + (a[1] - size.y0) * scale); ctx.lineTo(ox + (b[0] - size.x0) * scale, oy + (b[1] - size.y0) * scale); ctx.stroke();
    }
  }
}

/** 쪽을 PNG 그림(data URL)으로. 대화에 붙이거나 내려받을 때 쓴다 */
function pageImage(strokes: PenStroke[], size: { x0: number; y0: number; w: number; h: number }): string {
  const canvas = document.createElement("canvas");
  const longest = 1200;
  canvas.width = size.w >= size.h ? longest : Math.max(200, Math.round((longest * size.w) / size.h));
  canvas.height = size.w >= size.h ? Math.max(200, Math.round((longest * size.h) / size.w)) : longest;
  drawPage(canvas, strokes, size);
  return canvas.toDataURL("image/png");
}

export default function DeviceView({ project, onProject }: { project: LocalProject; onProject?: (project: LocalProject) => void }) {
  const contract = project.dataContract ?? null;
  const shape = useMemo<StrokeShape | null>(() => strokeShape(contract), [contract]);
  const [source, setSource] = useState<Source>("server");
  const [status, setStatus] = useState("");
  const [note, setNote] = useState("");
  const [connected, setConnected] = useState(false);
  const [, setTick] = useState(0);
  const samples = useRef<Sample[]>([]);
  const strokes = useRef<PenStroke[]>([]);
  const penState = useRef({ down: false, lastT: null as number | null });
  const dirty = useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const closer = useRef<(() => void) | null>(null);
  const [chartKey, setChartKey] = useState("");
  const [pageNote, setPageNote] = useState("");
  const [saving, setSaving] = useState(false);
  // 쪽을 저장하거나 지운 시각. 서버에 쌓인 예전 획을 다시 읽어도 이 시각 전의 것은 새 쪽에 그리지 않는다
  const penCut = useRef("");
  const cutKey = `dalgeurak-pen-cut:${project.id}`;
  useEffect(() => { try { penCut.current = localStorage.getItem(cutKey) ?? ""; } catch { penCut.current = ""; } }, [cutKey]);

  const take = useCallback((at: string, lines: DataLine[]) => {
    for (const line of lines) {
      samples.current.push({ at, line });
      const point = shape && at > penCut.current ? penPoint(shape, line) : null;
      if (point && shape) addPoint(strokes.current, point, penState.current, shape);
    }
    if (samples.current.length > MAX_SAMPLES) samples.current = samples.current.slice(-MAX_SAMPLES);
    dirty.current = true;
  }, [shape]);

  // 들어온 값은 1초에 네 번까지만 화면에 그린다(빠르게 들어와도 화면이 버벅이지 않게)
  useEffect(() => {
    const timer = setInterval(() => {
      if (!dirty.current) return;
      dirty.current = false;
      setTick((n) => n + 1);
      if (canvas.current && shape) drawPage(canvas.current, strokes.current, pageSize(shape, strokes.current));
    }, 250);
    return () => clearInterval(timer);
  }, [shape]);

  const disconnect = useCallback(() => { closer.current?.(); closer.current = null; setConnected(false); }, []);

  // 서버를 거쳐 온 값: 먼저 최근 값을 읽고, 이어서 SSE로 새 묶음을 받는다
  useEffect(() => {
    if (source !== "server") return;
    let stream: EventSource | null = null;
    let stopped = false;
    samples.current = []; strokes.current = []; penState.current = { down: false, lastT: null }; dirty.current = true;
    setStatus("서버에 쌓인 값을 읽는 중이에요…");
    void (async () => {
      try {
        const r = await fetch(`/api/projects/${project.id}/device-data`, { cache: "no-store" });
        const b = await r.json();
        if (!r.ok) throw new Error(b.error);
        if (stopped) return;
        for (const batch of b.batches as Array<{ at: string; lines: DataLine[] }>) take(batch.at, batch.lines);
        stream = new EventSource(`/api/projects/${project.id}/device-data?stream=1&after=${b.next}`);
        stream.addEventListener("data", (event) => { const batch = JSON.parse((event as MessageEvent).data) as { at: string; lines: DataLine[] }; take(batch.at, batch.lines); });
        stream.onopen = () => { setConnected(true); setStatus("서버에 이어져 있어요. 기기가 값을 보내면 여기에 보여요."); };
        stream.onerror = () => { setConnected(false); setStatus("잠시 끊겼어요. 곧 다시 이어져요."); };
      } catch (e) { if (!stopped) setStatus(e instanceof Error && e.message ? e.message : "값을 읽지 못했어요."); }
    })();
    closer.current = () => stream?.close();
    return () => { stopped = true; stream?.close(); setConnected(false); };
  }, [source, project.id, take]);

  const feed = useCallback((buffer: { text: string }, chunk: string) => {
    buffer.text += chunk;
    const cut = buffer.text.lastIndexOf("\n");
    if (cut < 0) { if (buffer.text.length > 4096) buffer.text = ""; return; }
    const lines = splitLines(buffer.text.slice(0, cut));
    buffer.text = buffer.text.slice(cut + 1);
    if (!contract || !lines.length) return;
    // 부팅 글처럼 약속과 무관한 줄은 건너뛰고, 약속 메시지인데 값이 틀린 줄은 이유와 함께 보여 준다
    take(new Date().toISOString(), checkLines(contract, lines).lines.filter((line) => line.ok || line.m));
  }, [contract, take]);

  async function connectSerial() {
    setNote("");
    try {
      const port = await (navigator as unknown as { serial: { requestPort: () => Promise<SerialPortLike> } }).serial.requestPort();
      await port.open({ baudRate: contract?.baud ?? 115200 });
      const reader = port.readable!.getReader();
      const decoder = new TextDecoder();
      const buffer = { text: "" };
      let open = true;
      closer.current = () => { open = false; void reader.cancel().catch(() => {}).then(() => port.close().catch(() => {})); };
      setConnected(true); setStatus(`USB로 이어졌어요 (${contract?.baud ?? 115200}bps). 기기가 보내는 줄을 바로 읽어요.`);
      void (async () => {
        try { while (open) { const { value, done } = await reader.read(); if (done) break; feed(buffer, decoder.decode(value, { stream: true })); } }
        catch { /* 선이 빠짐 */ }
        if (open) { setConnected(false); setStatus("USB 연결이 끊겼어요. 다시 이어 주세요."); }
      })();
    } catch (e) { setNote(e instanceof Error && e.name === "NotFoundError" ? "기기를 고르지 않았어요." : "USB로 잇지 못했어요. 다른 프로그램(시리얼 모니터)이 같은 포트를 쓰고 있으면 닫아 주세요."); }
  }

  async function connectBle() {
    setNote("");
    try {
      const device = await (navigator as unknown as { bluetooth: { requestDevice: (o: unknown) => Promise<BleDevice> } }).bluetooth.requestDevice({ filters: [{ services: [NUS] }] });
      const server = await device.gatt!.connect();
      const tx = await (await server.getPrimaryService(NUS)).getCharacteristic(NUS_TX);
      const decoder = new TextDecoder();
      const buffer = { text: "" };
      tx.addEventListener("characteristicvaluechanged", (event) => { const value = (event.target as unknown as BleCharacteristic).value; if (value) feed(buffer, decoder.decode(value, { stream: true })); });
      await tx.startNotifications();
      device.addEventListener("gattserverdisconnected", () => { setConnected(false); setStatus("블루투스 연결이 끊겼어요. 다시 이어 주세요."); });
      closer.current = () => { if (device.gatt?.connected) device.gatt.disconnect(); };
      setConnected(true); setStatus("블루투스로 이어졌어요. 기기가 보내는 줄을 바로 읽어요.");
    } catch (e) { setNote(e instanceof Error && e.name === "NotFoundError" ? "기기를 고르지 않았어요." : "블루투스로 잇지 못했어요. 기기가 켜져 있고, 글을 내보내는 블루투스 서비스(Nordic UART)를 쓰는지 확인해 주세요."); }
  }

  function pick(next: Source) {
    if (next === source) return;
    disconnect(); setNote(""); setStatus(next === "server" ? "" : "아직 잇지 않았어요.");
    samples.current = []; strokes.current = []; penState.current = { down: false, lastT: null }; dirty.current = true;
    setSource(next);
  }
  useEffect(() => () => { closer.current?.(); }, []);

  const all = samples.current;
  const latest = contract ? latestValues(contract, all) : [];
  const numeric = latest.filter((v) => v.numeric && !(shape && v.messageId === shape.messageId));
  const chosen = numeric.find((v) => `${v.messageId}.${v.field}` === chartKey) ?? numeric[0];
  const bad = all.filter((s) => !s.line.ok).slice(-5).reverse();
  const recent = all.filter((s) => s.line.ok).slice(-6).reverse();
  const unsupported = source === "server" ? null : directSupport(source);

  async function examples() {
    setNote("");
    const r = await fetch(`/api/projects/${project.id}/device-examples`, { method: "POST" });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) { setNote(b.error ?? "예제를 두지 못했어요."); return; }
    onProject?.(b.project as LocalProject);
    setNote(`작업대에 예제 두 개를 뒀어요: ${(b.files as string[]).join(", ")}. 열쇠 자리는 비어 있어요.`);
  }
  async function wipe() {
    const r = await fetch(`/api/projects/${project.id}/device-data`, { method: "DELETE" });
    if (!r.ok) { setNote("지우지 못했어요."); return; }
    samples.current = []; strokes.current = []; dirty.current = true; setNote("서버에 쌓인 값을 지웠어요.");
  }

  // ── 필기 쪽 ──
  const pages = project.penPages ?? [];
  async function pagePost(body: Record<string, unknown>, done: string) {
    setSaving(true); setPageNote("");
    try {
      const r = await fetch(`/api/projects/${project.id}/pen-pages`, { method: "POST", headers: json, body: JSON.stringify(body) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.error ?? "반영하지 못했어요.");
      onProject?.(b.project as LocalProject);
      setPageNote(done);
      return true;
    } catch (e) { setPageNote(e instanceof Error ? e.message : "반영하지 못했어요."); return false; } finally { setSaving(false); }
  }
  async function savePage() {
    const problem = checkPage(strokes.current);
    if (problem) { setPageNote(problem); return; }
    const size = pageSize(shape, strokes.current);
    if (await pagePost({ action: "save", w: size.w, h: size.h, strokes: strokes.current.map((s) => s.map((p) => (p.length === 3 ? [p[0] - size.x0, p[1] - size.y0, p[2]] : [p[0] - size.x0, p[1] - size.y0]))) }, "쪽을 저장했어요. 새 쪽에서 이어 쓸 수 있어요.")) clearPage();
  }
  function clearPage() {
    strokes.current = []; penState.current = { down: false, lastT: null }; dirty.current = true;
    penCut.current = new Date().toISOString();
    try { localStorage.setItem(cutKey, penCut.current); } catch { /* 이번 화면에서만 기억 */ }
  }
  const sizeOf = (page: PenPage) => ({ x0: 0, y0: 0, w: page.w, h: page.h });
  function download(name: string, strokesOf: PenStroke[], size: { x0: number; y0: number; w: number; h: number }) {
    const link = document.createElement("a");
    // 파일 이름이 지켜지게 문서에 붙였다가 뗀다
    link.href = pageImage(strokesOf, size); link.download = `${name.replace(/[\\/:*?"<>|]/g, "_")}.png`; link.style.display = "none";
    document.body.appendChild(link); link.click(); link.remove();
  }
  function attach(name: string, strokesOf: PenStroke[], size: { x0: number; y0: number; w: number; h: number }) {
    if (!pointCount(strokesOf)) { setPageNote("아직 그려진 획이 없어요."); return; }
    setPageNote(attachPhotoToChat(`${name}.png`, pageImage(strokesOf, size))
      ? "대화 입력칸에 그림으로 붙였어요. 물어볼 말을 적고 보내면 AI가 필기를 봐요."
      : "이 화면에는 대화 입력칸이 없어요. ‘이미지로 내보내기’로 받아서 쓰시는 AI 대화에 붙여 주세요.");
  }

  return <div className={css.wrap}>
    <div className="artifact-title"><span className="pill">기기 데이터</span><h3>{project.name}</h3></div>
    {isWearable(project) && <p className="notice wearable-notice">{WEARABLE_NOTICE}</p>}
    <DevicesPanel projectId={project.id} projectName={project.name} />

    <section className={css.block} aria-label="들어오는 값">
      <h4>들어오는 값</h4>
      <div className={css.sources} role="tablist" aria-label="값을 받는 길">
        {([["server", "서버를 거쳐"], ["serial", "USB로 직접"], ["ble", "블루투스로 직접"]] as Array<[Source, string]>).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={source === id} className={source === id ? css.on : ""} onClick={() => pick(id)}>{label}</button>)}
      </div>
      <p className={css.lead}>{source === "server"
        ? <>기기가 인터넷으로 달그락에 보낸 값이에요. 화면이 1초마다 새 값을 읽어서, 기기가 보낸 뒤 <b>보통 1~2초 뒤</b>에 보여요(와이파이 상태에 따라 더 걸릴 수 있어요). 이 화면을 닫아도 값은 {DEVICE_LIMITS.dataDays}일 동안 쌓여 있다가 지워져요.</>
        : <>기기를 이 브라우저에 바로 이어요. 서버를 거치지 않아서 <b>거의 바로</b> 보여요(필기처럼 빠른 값에 맞아요). 대신 이 화면이 열려 있는 동안만 받고, 서버에는 남지 않아요. 저장한 필기 쪽만 남아요.</>}</p>
      {!contract && <p className={css.warn}>이 프로젝트에는 데이터 약속이 아직 없어요. 약속이 있어야 줄을 검사하고 값으로 읽을 수 있어요. 달그락에게 “보드와 앱이 주고받을 데이터 약속을 정해 주세요”라고 말해 보세요.</p>}
      {unsupported && <p className={css.warn} role="note">{unsupported}</p>}
      {source === "serial" && !unsupported && <div className={css.row}>{connected ? <button type="button" onClick={disconnect}>연결 끊기</button> : <button type="button" className="primary" disabled={!contract} onClick={() => void connectSerial()}>USB 기기 고르기</button>}</div>}
      {source === "ble" && !unsupported && <div className={css.row}>{connected ? <button type="button" onClick={disconnect}>연결 끊기</button> : <button type="button" className="primary" disabled={!contract} onClick={() => void connectBle()}>블루투스 기기 고르기</button>}</div>}
      {status && <p className={css.status} role="status"><i className={connected ? css.live : css.idle} aria-hidden="true" />{status}</p>}
      {note && <p className={css.status} role="status">{note}</p>}

      {latest.length > 0 ? <div className={css.tableWrap}><table className={css.values}>
        <thead><tr><th>메시지</th><th>이름</th><th>가장 최근 값</th><th>받은 시각</th></tr></thead>
        <tbody>{latest.map((v) => <tr key={`${v.messageId}.${v.field}`}><td>{v.messageId}</td><td>{v.field}</td><td><b>{v.value}</b>{v.unit && ` ${v.unit}`}</td><td>{new Date(v.at).toLocaleTimeString("ko-KR")}</td></tr>)}</tbody>
      </table></div> : contract && <p className={css.empty}>아직 들어온 값이 없어요.</p>}

      {numeric.length > 0 && chosen && <>
        <label className={css.field}><span>그래프로 볼 값</span><select value={`${chosen.messageId}.${chosen.field}`} onChange={(e) => setChartKey(e.target.value)}>{numeric.map((v) => <option key={`${v.messageId}.${v.field}`} value={`${v.messageId}.${v.field}`}>{v.messageId} · {v.field}{v.unit && ` (${v.unit})`}</option>)}</select></label>
        <Chart points={series(all, chosen.messageId, chosen.field)} unit={chosen.unit} />
      </>}

      {recent.length > 0 && <details className={css.kinds}><summary>최근에 받은 줄</summary><ul className={css.lines}>{recent.map((s, i) => <li key={i}><code>{s.line.l}</code></li>)}</ul></details>}
      {bad.length > 0 && <div className={css.bad}><strong>약속에 맞지 않아 받지 않은 줄</strong><ul>{bad.map((s, i) => <li key={i}><code>{s.line.l}</code><span>{(s.line.e ?? []).join(" / ")}</span></li>)}</ul></div>}

      <div className={css.row}>
        <button type="button" onClick={() => void examples()}>기기 쪽 예제 코드 작업대에 두기</button>
        {source === "server" && all.length > 0 && <button type="button" onClick={() => void wipe()}>서버에 쌓인 값 지우기</button>}
      </div>
      <small className={css.hint}>예제는 ESP32(아두이노)와 리눅스(파이썬) 두 가지예요. 열쇠 자리는 비어 있어요.</small>
    </section>

    <section className={css.block} aria-label="필기">
      <h4>필기</h4>
      {shape ? <>
        <p className={css.lead}>데이터 약속의 <code>{shape.messageId}</code> 메시지를 획으로 그려요 (x: {shape.x}, y: {shape.y}{shape.pen ? `, 펜 올림/내림: ${shape.pen}` : ""}{shape.t ? `, 시각: ${shape.t}` : ""}{shape.pressure ? `, 압력: ${shape.pressure}` : ""}). 펜이 종이에 닿아 있는 동안의 점이 이어져요.</p>
        <canvas ref={canvas} className={css.paper} width={900} height={640} aria-label={`필기 쪽. 지금까지 획 ${strokes.current.length}개`} />
        <div className={css.row}>
          <button type="button" className="primary" disabled={saving} onClick={() => void savePage()}>이 쪽 저장하고 새 쪽</button>
          <button type="button" onClick={() => { clearPage(); setPageNote("이 쪽을 지웠어요."); }}>이 쪽 지우기</button>
          <button type="button" onClick={() => download(`${project.name}-필기`, strokes.current, pageSize(shape, strokes.current))}>이미지로 내보내기</button>
          <button type="button" onClick={() => attach(`${project.name}-필기`, strokes.current, pageSize(shape, strokes.current))}>대화에 붙이기</button>
        </div>
      </> : <p className={css.lead}>필기 펜처럼 획을 보내는 기기라면, 데이터 약속의 보드→앱 메시지에 <code>x</code>, <code>y</code>와 펜 올림/내림(<code>pen</code>), 있으면 시각(<code>t</code>)·압력(<code>p</code>)을 넣어 주세요. 그러면 여기에 글씨가 실시간으로 그려져요.</p>}
      {pageNote && <p className={css.status} role="status">{pageNote}</p>}
      {pages.length > 0 && <>
        <strong className={css.sub}>저장한 쪽 {pages.length}개</strong>
        <ul className={css.pages}>{pages.map((page) => <li key={page.id}>
          <PageThumb page={page} />
          <div><b>{page.name}</b><small>{new Date(page.savedAt).toLocaleString("ko-KR")}</small>
            <span className={css.row}>
              <button type="button" className={css.small} onClick={() => attach(page.name, page.strokes, sizeOf(page))}>대화에 붙이기</button>
              <button type="button" className={css.small} onClick={() => download(page.name, page.strokes, sizeOf(page))}>이미지</button>
              <button type="button" className={css.small} disabled={saving} onClick={() => void pagePost({ action: "delete", pageId: page.id }, "쪽을 지웠어요.")}>지우기</button>
            </span></div>
        </li>)}</ul>
      </>}
    </section>
  </div>;
}

function PageThumb({ page }: { page: PenPage }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (ref.current) drawPage(ref.current, page.strokes, { x0: 0, y0: 0, w: page.w, h: page.h }); }, [page]);
  return <canvas ref={ref} width={240} height={170} className={css.thumb} aria-label={`${page.name} 미리보기`} />;
}
