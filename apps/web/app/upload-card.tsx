"use client";
import { useEffect, useRef, useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { boardCatalogId, boardFlashFor, FLASH_WAIT, hasSketch, serverCompiles, usesWifi } from "../lib/firmware-shared";
import type { UploadOutline } from "../lib/firmware-steps";
import { useCompilePlace } from "./firmware-flash";
import { checkSecret, fillSlots, findSlots, SECRET_SLOTS, type SecretValues } from "../lib/device/secret-slots";
import { firmwareOf, lastFlash, notesOf, type FlashRecord } from "../lib/firmware-notes";
import { flasher, isMobile, pickPort, serialApi, sha256Hex, type WebSerialPort } from "../lib/esp-flasher";
import { followCompile, type CompiledImage } from "../lib/compile-follow";
import { rawError, uploadTrouble, type UploadTrouble } from "../lib/upload-trouble";
import { runningFor } from "../lib/firmware-shared";
import type { JoEntry } from "../lib/jo-chat";
import { IconCheck, IconUndo, IconUpload } from "./icons";

// 만들기 탭의 "코드 올리기" 카드. 코드는 한 번에 끝나지 않는다: 올려 보고, 안 되면 고쳐서 다시 올린다.
//   다시 올리기 → (보드에 올라감) → 됐어요 / 아직이에요 → 아직이면 대장에게 넘어가 고친 뒤 다시 올리기
// 컴파일과 올리기는 이미 있는 길을 그대로 부른다(app/firmware-flash.tsx와 같은 주소·같은 기록).
// 긴 설명·시리얼 창·Arduino IDE 안내는 자세히 보기의 테스트 화면에 그대로 있다.
// 아직이에요: 증상 하나를 고르면 그 증상과 함께 대장에게 넘어간다. 대장이 코드를 고치면 "왜 안 됐는지"로 조에게 물을 수 있다.

/** 올렸는데 안 될 때 고르는 증상. 대장에게 그대로 간다 */
const SYMPTOMS = ["안 켜져요", "반응 없어요", "값이 이상해요", "멈춰요", "다르게 움직여요"] as const;
type Pending = { symptom: string; codeAt: string | null; at: string };
const pendingKey = (id: string) => `forge-upload-pending-${id}`;
const readPending = (id: string): Pending | null => { try { const raw = localStorage.getItem(pendingKey(id)); return raw ? JSON.parse(raw) as Pending : null; } catch { return null; } };

type Phase = "idle" | "port" | "making" | "sending" | "ask" | "symptom" | "failed";
/** 만들어 둔 파일. 올리기만 실패했으면 다시 만들지 않고 이것으로 올린다 */
type Made = { images: CompiledImage[]; version: string | null; of: string; /** 코드가 한 대의 번호를 받지 않는다 */ unnumbered?: boolean };

/** 휴대폰에서 주소를 보낸 뒤 할 일 한 줄 */
const PC_NEXT = "컴퓨터 크롬에서 이 주소를 열어요.";
/**
 * 코드 만들기: 설계는 끝났는데 보드에 올릴 코드가 아직 없을 때, '코드 올리기' 앞에 오는 한 걸음.
 * 단추 하나와 예상 비용·시간. 누르면 대장이 코드를 만든다(문서 안에서 "코드를 써 주세요"라고 말하라고 하지 않는다).
 */
export function CodeMakeCard({ device, busy, cost, onMake, linux = false, here = true, step = "설정 넣기", outline }: { /** 어느 장치의 코드인지(장치가 여럿일 때) */ device?: string; /** 만든 뒤에 할 일의 줄거리. 코드를 만들기 전에 보인다 */ outline?: UploadOutline; /** 이 화면에서 바로 올릴 수 있는 보드인가 */ here?: boolean; /** 기기에 넣는 단계의 이름 */ step?: string; busy: boolean; /** 누르기 전에 보이는 예상 비용 한 줄(웹 안의 AI일 때만) */ cost: { line: string; short: boolean } | null; onMake: () => void; /** 리눅스 컴퓨터: USB로 올리지 않는다 */ linux?: boolean }) {
  return <section className="tab-card upload-card" aria-label="코드 만들기" data-code-make>
    <header><IconUpload size={18} /><b>코드 만들기</b>{device && <span className="count">{device}</span>}</header>
    <p className="upload-line">{linux ? `이 기기에서 돌릴 프로그램을 대장이 만들어요. 다 되면 '${step}' 단계에 기기에 넣을 파일 하나와 순서가 나와요.` : here ? "보드에 올릴 코드를 대장이 만들어요. 다 되면 여기서 바로 올려요." : "보드에 올릴 코드를 대장이 만들어요. 이 보드는 아직 여기서 바로 올리지 못해요. 다 되면 컴퓨터의 Arduino IDE(무료 프로그램)로 올리는 순서를 보여 드려요."}</p>
    {cost && <p className="upload-line" data-cost-note>{cost.line}</p>}
    <div className="tab-row"><button type="button" className="tab-primary" disabled={busy || !!cost?.short} onClick={onMake}>{busy ? "만드는 중" : "코드 만들기"}</button></div>
    {!linux && outline && <dl className="upload-outline" data-upload-outline>
      <div><dt>있어야 할 것</dt><dd>{outline.needs.join(", ")}</dd></div>
      <div><dt>올리는 순서</dt><dd>{outline.steps.join(" → ")}</dd></div>
      <div><dt>걸리는 시간</dt><dd>{outline.time} · 작은 단계 {outline.count}개</dd></div>
      <div><dt>컴퓨터가 없으면</dt><dd>{outline.noComputer}</dd></div>
    </dl>}
  </section>;
}

/**
 * 리눅스 컴퓨터의 코드 카드: 만든 코드를 보고(코드 보기), 기기에 넣었으면 적는다(기기에 넣었어요).
 * USB로 올리는 단추는 없다. 넣는 순서는 만들기의 '설정 넣기' 단계에 있다.
 */
export function LinuxCodeCard({ project, onProject, onDetail }: { project: LocalProject; onProject: (p: LocalProject) => void; /** 만든 코드를 연다 */ onDetail: () => void }) {
  const count = firmwareOf(project).flashes.filter((f) => f.ok).length;
  const [line, setLine] = useState("");
  const record = async () => {
    const r = await fetch(`/api/projects/${project.id}/firmware`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "flash", method: "copy", ok: true, version: lastFlash(project)?.version ?? null }) }).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => null) : null;
    if (j?.project) { onProject(j.project); setLine("기록 완료"); } else setLine(j?.error ?? "기록하지 못했어요. 다시 눌러 주세요.");
  };
  return <section className="tab-card upload-card" aria-label="설정 넣기" data-code-ready>
    <header><IconCheck size={18} /><b>코드 만들었어요</b>{count > 0 && <span className="count" title="기기에 넣은 횟수">넣음 {count}회</span>}</header>
    <p className="upload-line">기기에 넣는 순서는 위에 있어요. 다 넣었으면 눌러 주세요.</p>
    {line && <p className="upload-line" role="status">{line}</p>}
    <div className="tab-row"><button type="button" className="tab-primary" onClick={() => void record()}><IconCheck /> 기기에 넣었어요</button><button type="button" className="quiet-yes" onClick={onDetail}>코드 보기</button></div>
  </section>;
}

export default function UploadCard({ device, project, onProject, onAsk, onDetail, onCode, onJo }: {
  /** 장치가 여럿일 때 지금 올리는 한 대 */ device?: { unitId?: string; instance?: string; label?: string };
  project: LocalProject; onProject: (p: LocalProject) => void;
  /** 대장에게 말을 보낸다 (아직 안 될 때) */ onAsk: (text: string) => void;
  /** 직접 올리는 법(긴 안내)을 연다 */ onDetail: () => void;
  /** 코드 파일을 본다 */ onCode: () => void;
  /** 조에게 묻는다 (고쳐진 코드가 왜 안 됐는지) */ onJo?: (entry: JoEntry) => void;
}) {
  const unitId = device?.unitId, own = unitId ? { unitId, ...(device?.instance ? { instance: device.instance } : {}) } : {};
  const count = firmwareOf(project).flashes.filter((f) => f.ok && (!unitId || (f.unitId === unitId && (!device?.instance || f.instance === device.instance)))).length;
  const last = lastFlash(project, unitId);
  const board = boardFlashFor(boardCatalogId(project, unitId));
  // 설계에 보드가 정해져 있으면 '보드 미정'이라고 하지 않는다(달그락이 바로 올리지 못하는 보드일 뿐이다)
  const designBoard = (project.build?.blueprint.units?.find((u) => u.id === unitId)?.board ?? project.build?.blueprint.components.find((c) => c.type === "board")?.valueOrModel ?? project.build?.blueprint.board ?? "").replace(/\s*\(.*$/, "").trim();
  const [env, setEnv] = useState<{ webSerial: boolean; mobile: boolean } | null>(null);
  useEffect(() => { setEnv({ webSerial: !!serialApi(), mobile: isMobile() }); }, []);
  // 코드를 보드가 알아듣게 바꿔 줄 곳(서버나 연결 앱)이 지금 있는가. 없으면 Arduino IDE 길로 보내지 않고, 한 줄로 말하고 '다시 시도'를 둔다
  const place = useCompilePlace();
  const waitServer = !!place.loaded && !place.online && !serverCompiles(place.serverCompile, board) && !!board?.browserFlash && hasSketch(project, unitId);
  const [phase, setPhase] = useState<Phase>("idle");
  const [line, setLine] = useState("");
  const [percent, setPercent] = useState(0);
  const [reverted, setReverted] = useState(false);
  const codeAt = project.codeSpace?.updatedAt ?? null;
  // 만들어 둔 파일이 지금 코드의 것인지 가리는 표시. 코드나 올릴 장치가 바뀌면 다시 만든다
  const madeOf = JSON.stringify([codeAt, project.workspaceFiles?.at(-1)?.createdAt, unitId, device?.instance]);
  const port = useRef<WebSerialPort | null>(null);
  const made = useRef<Made | null>(null);
  const [trouble, setTrouble] = useState<UploadTrouble | null>(null);
  // 만드는 데 몇 분이 걸린다: 멈춘 것처럼 보이지 않게 얼마나 됐는지를 함께 보인다
  const [since, setSince] = useState<number | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => { if (since === null) return; const t = setInterval(() => setTick((n) => n + 1), 10_000); return () => clearInterval(t); }, [since]);
  const sketch = hasSketch(project, unitId);
  const version = notesOf(project, unitId)?.version ?? null;
  // 이 화면에서 바로 올릴 수 있는 조건: PC의 크롬·엣지, 브라우저 올리기를 지원하는 보드, 올릴 코드
  const here = !!env && env.webSerial && !env.mobile && !!board?.browserFlash && sketch;
  // 휴대폰: 올리기는 컴퓨터에서 한다. 긴 안내 대신 두 줄과, 같은 프로젝트를 컴퓨터에서 여는 길 하나만 보인다
  const phone = !!env && env.mobile;
  const [sent, setSent] = useState("");
  const sendToPc = async () => {
    const url = `${location.origin}/?p=${project.id}&tab=build`;
    try {
      if (navigator.share) { await navigator.share({ title: project.name, url }); setSent(`보냈어요. ${PC_NEXT}`); }
      else { await navigator.clipboard.writeText(url); setSent(`주소를 복사했어요. ${PC_NEXT}`); }
    } catch (e) { if ((e as Error)?.name !== "AbortError") { try { await navigator.clipboard.writeText(url); setSent(`주소를 복사했어요. ${PC_NEXT}`); } catch { setSent(`${PC_NEXT} ${url}`); } } }
  };
  const [other, setOther] = useState(false);
  // 와이파이 이름·비밀번호: 이 브라우저의 메모리에만 있다가 올리는 순간 보드로 간다. 서버로 보내지 않고 저장하지 않는다(lib/device/secret-slots.ts)
  const wifi = usesWifi(project, unitId);
  const [secrets, setSecrets] = useState<SecretValues>({});
  const wifiSlots = SECRET_SLOTS.filter((x) => x.id !== "device_key");
  const wifiProblem = wifiSlots.map((slot) => secrets[slot.id] ? checkSecret(slot, secrets[slot.id]!) : null).find(Boolean) ?? null;
  const why = !env ? "" : !sketch ? "코드 준비 중" : env.mobile ? "" : !env.webSerial ? "크롬·엣지에서 올려요" : !board ? (designBoard ? `${designBoard}: 아직 이 화면에서 바로 올리지 못해요. 컴퓨터의 Arduino IDE(무료 프로그램)로 올려요.` : "보드 미정") : !board.browserFlash ? `${board.boardName}: 아직 이 화면에서 바로 올리지 못해요. 컴퓨터의 Arduino IDE(무료 프로그램)로 올려요.` : "";

  const record = async (body: Record<string, unknown>) => {
    const r = await fetch(`/api/projects/${project.id}/firmware`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "flash", ...own, ...body }) }).catch(() => null);
    const j = await r?.json().catch(() => null) ?? null;
    if (r?.ok && j?.project) { onProject(j.project); return true; }
    setLine(j?.error ?? "기록하지 못했어요. 다시 눌러 주세요.");
    return false;
  };
  const fail = (text: string) => { setSince(null); setLine(text); setPhase("failed"); };

  async function upload() {
    setReverted(false); setPercent(0); setTrouble(null);
    // 포트 고르기는 사람이 누른 그 순간에만 열 수 있어서 맨 먼저 한다
    setPhase("port"); setLine("보드 선택");
    const p = port.current ?? await pickPort({ ask: !!unitId }).catch(() => null);
    if (!p) return fail("보드가 안 잡혔어요. USB 데이터 케이블로 보드를 꽂고, 뜨는 창에서 보드를 골라요.");
    port.current = p;
    if (!made.current || made.current.of !== madeOf) {
      made.current = null;
      setPhase("making"); setLine("컴파일 중"); setSince(Date.now());
      const r = await fetch("/api/helper/compile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: project.id, ...own }) }).catch(() => null);
      const j = await r?.json().catch(() => null);
      if (!r?.ok || !j?.jobId) { if (j?.code === "offline" || j?.code === "unavailable") place.recheck?.(); return fail(j?.code === "offline" || j?.code === "unavailable" ? `${FLASH_WAIT.title}. ${FLASH_WAIT.reason}` : j?.error ?? "컴파일 실패. 다시 눌러 주세요."); }
      const done = await followCompile(j.jobId, setLine);
      if (!done.ok) return fail(done.error);
      made.current = { images: done.images, version: done.version ?? j.version ?? null, of: madeOf, unnumbered: j.numbered === false };
      setSince(null);
    }
    const { images, version } = made.current;
    setPhase("sending"); setLine("올리는 중");
    let wifiNote = "";
    try {
      // 와이파이 값은 여기서, 올리는 사본에만 써 넣는다
      const slotted = images.some((b) => findSlots(b.data).length > 0);
      const typed = Object.values(secrets).some((v) => v?.trim());
      const parts = slotted && typed ? await Promise.all(images.map(async (b) => findSlots(b.data).length ? { ...b, data: (await fillSlots(b.data, secrets)).image } : b)) : images;
      wifiNote = typed && !slotted ? " 이 코드는 와이파이 값을 받지 않아요. 대장에게 말해 주세요." : slotted && !typed ? " 와이파이 값 없이 올렸어요." : "";
      await flasher()(p, parts, { progress: (x) => setPercent(Math.round(((x.part - 1) * 100 + x.percent) / x.parts)), log: () => {}, expectChip: board?.chip });
      const app = images.find((b) => b.offset >= 0x10000) ?? images.at(-1)!;
      const told = [wifiNote.trim(), made.current?.unnumbered ? `이 코드는 번호를 받지 않아요. 여러 대면 대장에게 "한 대마다 번호가 들어가게 고쳐 줘"라고 말해 주세요.` : ""].filter(Boolean).join(" ");
      await record({ method: "web", ok: true, version, sha256: await sha256Hex(app.data), ...(told ? { note: told } : {}) });
      // 됐는지 묻는 것은 FlashResult가 한다: 이 카드는 기록이 남는 순간 다음 장치의 것으로 바뀐다
      setPhase("idle"); setLine(told);
    } catch (error) {
      // 다시 꽂으면 포트가 새것으로 잡힐 수 있어 다음에는 다시 찾는다. 만든 파일은 그대로 두고 올리기만 다시 한다
      port.current = null;
      const t = uploadTrouble(error, board);
      setTrouble(t);
      await record({ method: "web", ok: false, version, trouble: t.kind, note: rawError(error) });
      fail(t.title);
    }
  }

  async function revert() {
    const screen = await fetch(`/api/code/${project.id}`, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).catch(() => null);
    const batch = screen?.aiBatch?.batch;
    if (!batch) { setLine("되돌릴 것이 없어요."); return; }
    const r = await fetch(`/api/code/${project.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "revert", batch }) }).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (!r?.ok) { setLine(j?.error ?? "되돌리지 못했어요."); return; }
    if (j?.project) onProject(j.project);
    setReverted(true); setPhase("idle"); setLine("되돌렸어요. 다시 올려 주세요.");
  }

  const working = phase === "port" || phase === "making" || phase === "sending";
  // 아직이에요 → 증상 고르기 → 대장에게. 그때의 코드 시각을 적어 두고, 달라지면 고쳐진 것으로 본다
  // 달그락이 같은 때에 컴파일하고 있으면 그 상태를 보인다(사람이 아무것도 안 눌러도 도는 일이 보이게)
  const [theirs, setTheirs] = useState<string | null>(null);
  useEffect(() => {
    if (working || !project.codeSpace) { setTheirs(null); return; }
    let live = true;
    const look = async () => { if (document.hidden) return; const r = await fetch(`/api/code/${project.id}/compile`, { cache: "no-store" }).catch(() => null); const j = r?.ok ? await r.json().catch(() => null) : null; if (live) setTheirs(j?.compiling && (j.compiling.unitId ?? null) === (unitId ?? null) ? runningFor(j.compiling.seconds, j.compiling.status) : null); };
    void look(); const t = setInterval(() => void look(), 12_000);
    return () => { live = false; clearInterval(t); };
  }, [working, project.id, project.codeSpace, unitId]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => { setPending(readPending(project.id)); setPhase("idle"); setLine(""); setTrouble(null); made.current = null; }, [project.id, unitId]);
  const fixed = !!pending && pending.codeAt !== codeAt;
  const clearPending = () => { setPending(null); try { localStorage.removeItem(pendingKey(project.id)); } catch { /* 저장소는 없어도 된다 */ } };
  const notYet = (symptom: string) => {
    const said = [symptom, note.trim()].filter(Boolean).join(" · ");
    const next: Pending = { symptom: said, codeAt, at: new Date().toISOString() };
    setPending(next); try { localStorage.setItem(pendingKey(project.id), JSON.stringify(next)); } catch { /* 저장소는 없어도 된다 */ }
    setPhase("idle"); setLine("대장에게 보냄"); setNote("");
    onAsk(`${device?.label ? `${device.label}: ` : ""}코드를 ${count ? `${count}번째 ` : ""}올렸는데 아직 안 돼요.\n증상: ${said}${board ? `\n보드: ${board.boardName}` : ""}${last?.version ? `\n올린 버전: ${last.version}` : ""}\n코드에서 고칠 곳을 찾아 고쳐 주세요.`);
  };
  const whyFailed = async () => {
    if (!onJo || !pending) return;
    const screen = await fetch(`/api/code/${project.id}`, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).catch(() => null);
    const file = screen?.aiBatch?.files?.[0] as { path: string; before: string | null; after: string | null } | undefined;
    onJo({ kind: "fix", summary: pending.symptom.slice(0, 200), ...(file ? { file: file.path.slice(0, 120), ...(file.before ? { before: file.before.slice(0, 1200) } : {}), ...(file.after ? { after: file.after.slice(0, 1200) } : {}) } : {}) });
  };
  const ok = () => { clearPending(); setPhase("idle"); setLine(""); };
  return <section className="tab-card upload-card" aria-label="코드 올리기">
    <header><IconUpload size={18} /><b>코드 올리기</b><span className="count" title="올린 횟수">{count}회</span></header>
    {/* 무엇을 어디에 올리는지: 단추 하나만 있으면 수신기 코드인지 포드 코드인지 알 수 없다 */}
    <dl className="upload-what" data-upload-what={unitId ?? ""}>
      <div><dt>펌웨어</dt><dd><b>{device?.label ?? project.name}</b>{version && <small>{version}</small>}</dd></div>
      <div><dt>꽂을 보드</dt><dd><b>{board?.boardName ?? (designBoard || "보드 미정")}</b></dd></div>
    </dl>
    {phone && sketch && phase !== "symptom" && <p className="upload-phone">올리기는 컴퓨터에서 해요.<br />USB 데이터 케이블로 보드를 꽂아요.</p>}
    {/* 컴퓨터: 순서 셋. 케이블 → 와이파이(쓰는 기기만) → 올리기 */}
    {here && (phase === "idle" || (phase === "failed" && !trouble)) && <ol className="upload-steps">
      <li><b>케이블 연결</b><span>USB 데이터 케이블로 보드를 컴퓨터에 꽂아요.</span></li>
      {wifi && <li><b>와이파이</b>
        <div className="upload-wifi">{wifiSlots.map((slot) => <input key={slot.id} type={slot.secret ? "password" : "text"} value={secrets[slot.id] ?? ""} placeholder={slot.id === "wifi_ssid" ? "와이파이 이름" : "비밀번호"} aria-label={slot.id === "wifi_ssid" ? "와이파이 이름" : "와이파이 비밀번호"} autoComplete="off" spellCheck={false} data-slot={slot.id} onChange={(e) => setSecrets((v) => ({ ...v, [slot.id]: e.target.value }))} />)}</div>
        <span>{wifiProblem ?? "보드로만 가요. 저장하지 않아요."}</span></li>}
      <li><b>올리기</b><span>누르면 창이 떠요. {unitId ? "USB를 꽂을 때 새로 생긴 것을 골라요." : "목록에 뜬 보드를 골라요."}</span></li>
    </ol>}
    {/* 서버가 쉬는 중: 한 줄 + 다시 시도. 단계는 열린 채로 둔다 */}
    {waitServer && phase !== "symptom" && <p className="upload-wait" role="status"><b>{FLASH_WAIT.title}</b> {FLASH_WAIT.reason}<button type="button" onClick={() => { setLine("확인 중"); place.recheck?.(); setTimeout(() => setLine(""), 1500); }}>{FLASH_WAIT.retry}</button></p>}
    {(line || why) && phase !== "symptom" && <p className="upload-line" role="status">{phase === "making" && since !== null ? runningFor(Math.round((Date.now() - since) / 1000), line) : line || why}{phase === "sending" && percent > 0 ? ` ${percent}%` : ""}</p>}
    {phase === "failed" && trouble && <ol className="upload-fix" data-trouble={trouble.kind}>{trouble.steps.map((x) => <li key={x}>{x}</li>)}</ol>}
    {theirs && !line && phase === "idle" && <p className="upload-line" role="status" data-compiling>{theirs}</p>}
    {fixed && phase !== "symptom" && <p className="upload-fixed" role="status"><IconCheck /> 고침{onJo && <button type="button" className="ghost" onClick={() => void whyFailed()}>왜 안 됐는지</button>}</p>}
    {phase === "symptom"
      ? <div className="upload-symptom">
        <div className="symptoms" role="group" aria-label="증상">{SYMPTOMS.map((x) => <button key={x} type="button" onClick={() => notYet(x)}>{x}</button>)}</div>
        <div className="answer-form"><input value={note} maxLength={120} placeholder="다른 증상" aria-label="다른 증상" onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && note.trim()) notYet(""); }} /><button type="button" className="strong" disabled={!note.trim()} onClick={() => notYet("")}>보내기</button></div>
      </div>
      : phase === "ask"
      ? <div className="tab-row"><button type="button" className="quiet-yes" onClick={ok}><IconCheck /> 됐어요</button><button type="button" onClick={() => setPhase("symptom")}>아직이에요</button></div>
      : phone
      ? <>
        <div className="tab-row"><button type="button" disabled={!sketch} onClick={() => void sendToPc()}><IconUpload /> 컴퓨터로 보내기</button>{(sketch || !!project.codeSpace) && <button type="button" className="ghost" onClick={onCode}>코드 보기</button>}{sent && <span className="upload-sent" role="status">{sent}</span>}</div>
        {sketch && !board?.browserFlash && <div className="tab-row"><button type="button" onClick={onDetail}>직접 올리는 법</button></div>}
        {sketch && count === 0 && <div className="tab-row"><button type="button" className="quiet-yes" onClick={() => void record({ method: "ide", ok: true, version: last?.version ?? null }).then((ok) => { if (ok) { clearPending(); setLine("기록 완료"); } })}><IconCheck /> 컴퓨터에서 올렸어요</button></div>}
        {/* 컴퓨터에서 이미 올렸으면 여기서 결과만 적는다 */}
        {sketch && count > 0 && <div className="tab-row"><button type="button" className="quiet-yes" onClick={() => { clearPending(); setLine("기록 완료"); }}><IconCheck /> 됐어요</button><button type="button" onClick={() => setPhase("symptom")}>아직이에요</button></div>}
      </>
      : <>
        {sketch && !!env && !board?.browserFlash && <div className="tab-row"><button type="button" className="tab-primary" onClick={onDetail}>직접 올리는 법</button></div>}
        <div className="tab-row">
          {here ? <button type="button" className="tab-primary" disabled={working || !!wifiProblem || waitServer} onClick={() => void upload()}><IconUpload /> {phase === "making" ? "컴파일 중" : working ? "올리는 중" : `${device?.label ? `${device.label}에 ` : ""}${phase === "failed" || count ? "다시 올리기" : "올리기"}`}</button>
            : sketch && <><button type="button" className="quiet-yes" onClick={() => void record({ method: "ide", ok: true, version: last?.version ?? null }).then((ok) => { if (ok) { clearPending(); setLine("기록 완료"); } })}><IconCheck /> 올렸어요</button><button type="button" onClick={() => { void record({ method: "ide", ok: false, version: last?.version ?? null }); setPhase("symptom"); }}>아직이에요</button></>}
          {(sketch || !!project.codeSpace) && <button type="button" className="ghost" onClick={onCode}>코드 보기</button>}
          {!!project.codeSpace && count > 0 && !reverted && <button type="button" className="ghost" disabled={working} onClick={() => void revert()} title="앞 것으로 되돌리기"><IconUndo /> 되돌리기</button>}
          {/* 손으로 올리는 길(프로그램 설치)은 뒤에 둔다 */}
          {here && <button type="button" className="ghost" aria-expanded={other} onClick={() => setOther((v) => !v)}>자세히</button>}
        </div>
        {/* 이 화면에서 올릴 수 있는 보드에는 프로그램을 깔아 올리는 길(Arduino IDE)을 내밀지 않는다 */}
        {other && <div className="tab-row upload-other">{here && <><button type="button" className="quiet-yes" onClick={() => void record({ method: "ide", ok: true, version: last?.version ?? null }).then((ok) => { if (ok) { clearPending(); setLine("기록 완료"); } })}><IconCheck /> 직접 올렸어요</button></>}</div>}
      </>}
  </section>;
}

/**
 * 올린 결과. 올리자마자 다음 단계로 넘어가면 올라갔는지 알 수 없었다: 사람이 답할 때까지 이것이 지금 단계의 자리에 남는다.
 * 무엇이 어디에 올라갔는지와, 켜졌으면 보이는 것(펌웨어 설명)을 함께 보인다.
 */
export function FlashResult({ project, flash, label, onOk, onAsk }: { project: LocalProject; flash: FlashRecord; /** 장치 이름 */ label?: string; onOk: () => void; onAsk: (text: string) => void }) {
  const [bad, setBad] = useState(false), [note, setNote] = useState("");
  const notes = notesOf(project, flash.unitId);
  const at = new Date(flash.at).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Seoul" });
  const send = (symptom: string) => { const said = [symptom, note.trim()].filter(Boolean).join(" · "); onOk(); onAsk(`${label ? `${label}: ` : ""}코드를 올렸는데 아직 안 돼요.\n증상: ${said}${flash.board ? `\n보드: ${flash.board}` : ""}${flash.version ? `\n올린 버전: ${flash.version}` : ""}\n코드에서 고칠 곳을 찾아 고쳐 주세요.`); };
  return <section className="tab-card upload-card upload-result" role="status" aria-label="올린 결과" data-flash-result={flash.unitId ?? ""}>
    <header><IconCheck size={20} /><b>올렸어요</b><span className="count">{at}</span></header>
    <dl className="upload-what">
      <div><dt>펌웨어</dt><dd><b>{label ?? project.name}</b>{flash.version && <small>{flash.version}</small>}</dd></div>
      <div><dt>보드</dt><dd><b>{flash.board ?? "보드"}</b></dd></div>
    </dl>
    {flash.note && <p className="upload-line">{flash.note}</p>}
    {!!(notes?.normal.length || notes?.onBoot.length) && <div className="upload-look"><b>이렇게 보이면 돼요</b><ul>{(notes.normal.length ? notes.normal : notes.onBoot).slice(0, 3).map((x) => <li key={x}>{x}</li>)}</ul></div>}
    {!!notes?.faults.length && <div className="upload-look is-bad"><b>이러면 아직이에요</b><ul>{notes.faults.slice(0, 3).map((x) => <li key={x.sign}>{x.sign} → {x.next}</li>)}</ul></div>}
    {bad
      ? <div className="upload-symptom">
        <div className="symptoms" role="group" aria-label="증상">{SYMPTOMS.map((x) => <button key={x} type="button" onClick={() => send(x)}>{x}</button>)}</div>
        <div className="answer-form"><input value={note} maxLength={120} placeholder="다른 증상" aria-label="다른 증상" onChange={(e) => setNote(e.target.value)} /><button type="button" className="strong" disabled={!note.trim()} onClick={() => send("")}>보내기</button></div>
      </div>
      : <div className="tab-row"><button type="button" className="tab-primary" onClick={onOk}><IconCheck /> 됐어요</button><button type="button" onClick={() => setBad(true)}>아직이에요</button></div>}
  </section>;
}
