"use client";
import { withPlace } from "../lib/unit-places";
import { codeWord, isDevLine, seeLine, seeLines } from "../lib/build-guide/see-words";
import { useEffect, useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { boardCatalogId, boardFlashFor, FLASH_WAIT, hasSketch, unitCodeReady, runningFor, serverCompiles, usesWifi } from "../lib/firmware-shared";
import type { UploadOutline } from "../lib/firmware-steps";
import { useCompilePlace } from "./firmware-flash";
import { checkSecret, SECRET_SLOTS, type SecretValues } from "../lib/device/secret-slots";
import { firmwareOf, lastFlash, notesOf } from "../lib/firmware-notes";
import { isMobile, serialApi } from "../lib/esp-flasher";
import { uploadResult } from "../lib/upload-result";
import { uploadTrouble } from "../lib/upload-trouble";
import type { JoEntry } from "../lib/jo-chat";
import { forgetPort, recheckBoot, resetRun, runKey, runLine, saveFlash, startUpload, useRun, working as isWorking, type Device } from "./upload-run";
import { IconCheck, IconClock, IconUndo, IconUpload, IconWarn } from "./icons";

// 보드 한 대의 "올리기" 카드. 만들기의 '코드 올리기' 단계와 '펌웨어' 자리가 같은 것을 쓴다.
//   컴파일 → 올림 → 켜짐 확인 → 됐어요 / 안 돼요 → 안 되면 대장에게 넘어가 고친 뒤 다시 올리기
// 세 가지는 끝난 뒤에도 그대로 남는다. 올리자마자 카드가 사라져 "컴파일이 된 건지, 올라간 건지" 알 수 없었다.
// 진행은 app/upload-run.ts가 들고 있어서 화면을 옮겨도 이어진다.

/** 올렸는데 안 될 때 고르는 증상. 대장에게 그대로 간다 */
const SYMPTOMS = ["안 켜져요", "반응 없어요", "값이 이상해요", "멈춰요", "다르게 움직여요"] as const;
type Pending = { symptom: string; codeAt: string | null; at: string };
// 안 된 까닭은 한 대마다 따로 적는다. 프로젝트에 하나만 두면 포드 1번의 증상이 포드 2번에도 뜬다
const pendingKey = (key: string) => `forge-upload-pending-${key}`;
const readPending = (key: string): Pending | null => { try { const raw = localStorage.getItem(pendingKey(key)); return raw ? JSON.parse(raw) as Pending : null; } catch { return null; } };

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

/** 몇 시 몇 분에 (오늘이 아니면 날짜도) */
const at = (iso: string) => { const d = new Date(iso), day = d.toDateString() === new Date().toDateString(); return d.toLocaleString("ko-KR", { ...(day ? {} : { month: "numeric", day: "numeric" }), hour: "numeric", minute: "2-digit" }); };

/** 보드의 답: 확인 결과, 눈으로 볼 것, 방금 온 줄. 올린 뒤와 '동작 확인' 단계가 같이 쓴다 */
export function BoardAnswer({ device: raw, project, onProject, watch = false }: { device?: Device; project: LocalProject; onProject: (p: LocalProject) => void; /** 동작 확인 단계: 볼 것을 먼저 크게 */ watch?: boolean }) {
  const device = raw && withPlace(project, raw), run = useRun(project.id, device), last = lastFlash(project, device?.unitId, device?.instance), notes = notesOf(project, device?.unitId);
  const board = boardFlashFor(boardCatalogId(project, device?.unitId));
  const [can, setCan] = useState(false);
  useEffect(() => { setCan(!!serialApi() && !isMobile()); }, []);
  const live = run.verdict, check = live ? { state: live.state, version: live.version, note: live.note } : last?.check ?? null, busy = isWorking(run);
  const result = check ? uploadResult(check, notes) : null, said = seeLines((notes?.normal.length ? notes.normal : notes?.onBoot ?? []).map(codeWord)), signs = said.see.length || !said.more.length ? said.see : seeLines((notes?.onBoot ?? []).map(codeWord)).see;
  // 눈에 보이는 것만 먼저 보이고, 명령어와 기록 줄은 '자세히'에 접는다
  // 고장 신호는 눈에 보이는 것이면 늘 남긴다. 할 일에 명령어가 섞였으면 그 글만 접는다
  const all = notes?.faults ?? [], faults = all.filter((x) => !isDevLine(x.sign)).map((x) => ({ sign: codeWord(x.sign), next: seeLine(codeWord(x.next)).see || "'자세히'를 봐요." })), deep = [...said.more, ...all.filter((x) => isDevLine(x.sign) || isDevLine(x.next)).map((x) => `${x.sign} → ${x.next}`)];
  if (watch && !last) return null;
  return <div className="board-answer" data-tone={busy ? "wait" : result?.tone ?? "look"}>
    {watch && device?.label && <b className="board-name">{device.label}</b>}
    {signs.length > 0 && watch && <div className="board-signs"><b>볼 것</b><ul>{signs.slice(0, 3).map((x) => <li key={x}>{x}</li>)}</ul></div>}
    {run.phase === "checking" ? <p className="board-line" role="status"><IconClock size={16} /> 보드의 답을 기다리는 중</p>
      : result && !busy && <p className="board-line" role="status" data-check={check!.state}>{result.tone === "ok" ? <IconCheck /> : <IconWarn />} <b>{result.title}</b></p>}
    {watch && deep.length > 0 && <details className="board-faults"><summary>자세히</summary><ul>{deep.map((x) => <li key={x}>{x}</li>)}</ul></details>}
    {!!faults.length && !busy && (watch || result?.tone !== "ok") && <details className="board-faults"><summary>이러면 아직이에요</summary><ul>{faults.slice(0, 3).map((x) => <li key={x.sign}>{x.sign} → {x.next}</li>)}</ul></details>}
    {!busy && result?.next && <p className="upload-line">{result.next}</p>}
    {signs.length > 0 && !watch && !busy && <p className="upload-line"><b>볼 것</b> {signs[0]}</p>}
    {run.lines.length > 0 && <pre className="board-said" aria-label="보드가 보낸 줄">{(live?.line && !busy ? [live.line] : run.lines.slice(-4)).join("\n")}</pre>}
    {can && board?.browserFlash && last && run.phase !== "checking" && !busy && !result?.reflash && (watch || result?.tone !== "ok") && <div className="tab-row"><button type="button" onClick={() => void recheckBoot({ project, device, onProject })}>{result ? "다시 확인" : "보드 답 보기"}</button></div>}
  </div>;
}

export default function UploadCard({ device, project, onProject, onAsk, onDetail, onCode, onJo }: {
  /** 장치가 여럿일 때 지금 올리는 한 대 */ device?: Device;
  project: LocalProject; onProject: (p: LocalProject) => void;
  /** 대장에게 말을 보낸다 (아직 안 될 때) */ onAsk: (text: string) => void;
  /** 직접 올리는 법(긴 안내)을 연다 */ onDetail: () => void;
  /** 코드 파일을 본다 */ onCode: () => void;
  /** 조에게 묻는다 (고쳐진 코드가 왜 안 됐는지) */ onJo?: (entry: JoEntry) => void;
}) {
  const unitId = device?.unitId, key = runKey(project.id, device), run = useRun(project.id, device);
  const mine = firmwareOf(project).flashes.filter((f) => !unitId || (f.unitId === unitId && (!device?.instance || f.instance === device.instance)));
  const count = mine.filter((f) => f.ok).length, latest = mine.at(-1) ?? null, last = lastFlash(project, unitId, device?.instance);
  const board = boardFlashFor(boardCatalogId(project, unitId));
  // 설계에 보드가 정해져 있으면 '보드 미정'이라고 하지 않는다(달그락이 바로 올리지 못하는 보드일 뿐이다)
  const designBoard = (project.build?.blueprint.units?.find((u) => u.id === unitId)?.board ?? project.build?.blueprint.components.find((c) => c.type === "board")?.valueOrModel ?? project.build?.blueprint.board ?? "").replace(/\s*\(.*$/, "").trim();
  const [env, setEnv] = useState<{ webSerial: boolean; mobile: boolean } | null>(null);
  useEffect(() => { setEnv({ webSerial: !!serialApi(), mobile: isMobile() }); }, []);
  // 코드를 보드가 알아듣게 바꿔 줄 곳(서버나 연결 앱)이 지금 있는가. 없으면 Arduino IDE 길로 보내지 않고, 한 줄로 말하고 '다시 시도'를 둔다
  const place = useCompilePlace();
  const waitServer = !!place.loaded && !place.online && !serverCompiles(place.serverCompile, board) && !!board?.browserFlash && (hasSketch(project, unitId) || (!!unitId && unitCodeReady(project, unitId)));
  const [line, setLine] = useState("");
  const [symptom, setSymptom] = useState(false);
  const [reverted, setReverted] = useState(false);
  const codeAt = project.codeSpace?.updatedAt ?? null;
  // 만드는 데 몇 분이 걸린다: 멈춘 것처럼 보이지 않게 얼마나 됐는지를 함께 보인다
  const [, setTick] = useState(0);
  useEffect(() => { if (run.since === null) return; const t = setInterval(() => setTick((n) => n + 1), 10_000); return () => clearInterval(t); }, [run.since]);
  // 코드 작업 공간에만 있는 코드도 올릴 수 있는 코드다: 펌웨어 줄은 '준비됨'인데 카드는 '코드 준비 중'이라고 하면 안 된다
  const sketch = hasSketch(project, unitId) || (!!unitId && unitCodeReady(project, unitId));
  const version = (unitId ? project.codeSpace?.units?.[unitId]?.version : project.codeSpace?.firmware?.version) ?? notesOf(project, unitId)?.version ?? null;
  // 이 화면에서 바로 올릴 수 있는 조건: PC의 크롬·엣지, 브라우저 올리기를 지원하는 보드, 올릴 코드
  const here = !!env && env.webSerial && !env.mobile && !!board?.browserFlash && sketch;
  // 휴대폰: 올리기는 컴퓨터에서 한다. 긴 안내 대신 두 줄과, 같은 자리를 컴퓨터에서 여는 길 하나만 보인다
  const phone = !!env && env.mobile;
  const [sent, setSent] = useState("");
  const sendToPc = async () => {
    const url = `${location.origin}/?p=${project.id}&open=firmware`;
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

  const job = { project, device, onProject }, working = isWorking(run);
  const byHand = async (ok: boolean) => { const r = await saveFlash(job, { method: "ide", ok, version: last?.version ?? null }); setLine(r.error ?? (ok ? "기록 완료" : "")); return !r.error; };
  const upload = (sure = false) => { setReverted(false); setLine(""); void startUpload({ ...job, secrets, sure }); };

  async function revert() {
    const screen = await fetch(`/api/code/${project.id}`, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).catch(() => null);
    const batch = screen?.aiBatch?.batch;
    if (!batch) { setLine("되돌릴 것이 없어요."); return; }
    const r = await fetch(`/api/code/${project.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "revert", batch }) }).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (!r?.ok) { setLine(j?.error ?? "되돌리지 못했어요."); return; }
    if (j?.project) onProject(j.project);
    setReverted(true); resetRun(project.id, device); setLine("되돌렸어요. 다시 올려 주세요.");
  }

  // 달그락이 같은 때에 컴파일하고 있으면 그 상태를 보인다(사람이 아무것도 안 눌러도 도는 일이 보이게)
  const [theirs, setTheirs] = useState<string | null>(null);
  useEffect(() => {
    if (working || !project.codeSpace) { setTheirs(null); return; }
    let live = true;
    const look = async () => { if (document.hidden) return; const r = await fetch(`/api/code/${project.id}/compile`, { cache: "no-store" }).catch(() => null); const j = r?.ok ? await r.json().catch(() => null) : null; if (live) setTheirs(j?.compiling && (j.compiling.unitId ?? null) === (unitId ?? null) ? runningFor(j.compiling.seconds, j.compiling.status) : null); };
    void look(); const t = setInterval(() => void look(), 12_000);
    return () => { live = false; clearInterval(t); };
  }, [working, project.id, project.codeSpace, unitId]);
  // 안 돼요 → 증상 고르기 → 대장에게. 그때의 코드 시각을 적어 두고, 달라지면 고쳐진 것으로 본다
  const [pending, setPending] = useState<Pending | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => { setPending(readPending(key)); setLine(""); setSymptom(false); setSecrets({}); }, [key]);
  const fixed = !!pending && pending.codeAt !== codeAt;
  const clearPending = () => { setPending(null); try { localStorage.removeItem(pendingKey(key)); } catch { /* 저장소는 없어도 된다 */ } };
  const answer = async (value: "ok" | "no") => { if (last?.check) { const r = await saveFlash(job, { action: "check", recordId: last.id, answer: value }); if (r.error) { setLine(r.error); return false; } } return true; };
  const notYet = (picked: string) => {
    const said = [picked, note.trim()].filter(Boolean).join(" · "), notes = notesOf(project, unitId), check = last?.check;
    const next: Pending = { symptom: said, codeAt, at: new Date().toISOString() };
    setPending(next); try { localStorage.setItem(pendingKey(key), JSON.stringify(next)); } catch { /* 저장소는 없어도 된다 */ }
    setSymptom(false); setLine("대장에게 보냄"); setNote("");
    onAsk(`${device?.label ? `${device.label}: ` : ""}코드를 ${count ? `${count}번째 ` : ""}올렸는데 아직 안 돼요.\n증상: ${said}${board ? `\n보드: ${board.boardName}` : ""}${last?.version ? `\n올린 버전: ${last.version}` : ""}${check && check.state !== "wait" ? `\n켜짐 확인: ${uploadResult(check, notes).title}` : ""}\n코드에서 고칠 곳을 찾아 고쳐 주세요.`);
  };
  const whyFailed = async () => {
    if (!onJo || !pending) return;
    const screen = await fetch(`/api/code/${project.id}`, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).catch(() => null);
    const file = screen?.aiBatch?.files?.[0] as { path: string; before: string | null; after: string | null } | undefined;
    onJo({ kind: "fix", summary: pending.symptom.slice(0, 200), ...(file ? { file: file.path.slice(0, 120), ...(file.before ? { before: file.before.slice(0, 1200) } : {}), ...(file.after ? { after: file.after.slice(0, 1200) } : {}) } : {}) });
  };
  const ok = () => { void answer("ok").then((saved) => { if (saved) { clearPending(); resetRun(project.id, device); setLine(""); } }); };
  const no = () => { void answer("no"); setSymptom(true); };

  // 올린 결과는 진행이 메모리에서 사라져도(새로 고침) 기록에서 다시 세운다
  const failedBefore = run.phase === "idle" && !!latest && !latest.ok, trouble = run.trouble ?? (failedBefore && latest?.trouble && latest.trouble !== "unknown" ? troubleOf(latest.trouble, board) : null);
  const failed = run.phase === "failed" || failedBefore, sentNow = !working && !failedBefore && !(run.phase === "failed" && run.at) && !!last;
  const made = run.made ?? (sentNow && last!.method === "web" ? { at: last!.at, version: last!.version } : null);
  const showRun = working || (run.phase === "failed" && !!run.at) || (sentNow && last!.method === "web");
  // 방금 들은 답은 기록에 적히기 전에도 보인다
  const heard = run.verdict ? { state: run.verdict.state, version: run.verdict.version, note: run.verdict.note, answer: last?.check?.answer } : last?.check;
  const steps: Array<[string, "done" | "now" | "bad" | "todo", string]> = [
    ["컴파일", run.phase === "failed" && run.at === "compile" ? "bad" : run.phase === "making" ? "now" : made ? "done" : "todo", made ? ["됨", made.version].filter(Boolean).join(" · ") : ""],
    ["올림", run.phase === "failed" && run.at === "flash" ? "bad" : run.phase === "sending" ? "now" : run.phase === "checking" || sentNow ? "done" : "todo", run.phase === "sending" ? `${run.percent}%` : (run.phase === "checking" || sentNow) && last ? [at(last.at), last.version].filter(Boolean).join(" · ") : ""],
    ["켜짐 확인", run.phase === "checking" ? "now" : sentNow && heard ? (uploadResult(heard).tone === "ok" || heard.answer === "ok" ? "done" : uploadResult(heard).tone === "bad" ? "bad" : "now") : "todo", sentNow && heard ? (heard.answer === "ok" ? "됐어요" : heard.state === "seen" ? "확인됨" : ["silent", "port"].includes(heard.state) ? "답 없음" : "") : ""]
  ];
  const asking = sentNow && !!last?.check && last.check.answer !== "ok";
  const shown = symptom ? "" : working ? runLine(run) : run.phase === "failed" ? run.line : line || (failedBefore ? trouble?.title ?? "지난번에 올리지 못했어요." : why);

  return <section className="tab-card upload-card" aria-label="코드 올리기" data-device={device?.label ?? ""}>
    <header><IconUpload size={18} /><b>코드 올리기</b><span className="count" title="올린 횟수">{count}회</span></header>
    {/* 무엇을 어디에 올리는지: 단추 하나만 있으면 수신기 코드인지 포드 코드인지 알 수 없다 */}
    <dl className="upload-what" data-upload-what={unitId ?? ""}>
      <div><dt>펌웨어</dt><dd><b>{device?.label ?? project.name}</b>{version && <small>{version}</small>}</dd></div>
      <div><dt>꽂을 보드</dt><dd><b>{board?.boardName ?? (designBoard || "보드 미정")}</b></dd></div>
    </dl>
    {phone && sketch && !symptom && <p className="upload-phone">올리기는 컴퓨터에서 해요.<br />USB 데이터 케이블로 보드를 꽂아요.</p>}
    {/* 끝난 뒤에도 남는 세 가지: 컴파일 됨 → 올림 → 켜짐 확인 */}
    {showRun && <ol className="upload-run" aria-label="진행">{steps.map(([name, state, small]) => <li key={name} data-state={state}><i aria-hidden="true">{state === "done" ? <IconCheck size={14} /> : state === "bad" ? "!" : ""}</i><b>{name}</b><small>{small}</small></li>)}</ol>}
    {/* 컴퓨터: 순서 셋. 케이블 → 와이파이(쓰는 기기만) → 올리기 */}
    {here && !working && !asking && !(failed && trouble) && run.phase !== "same" && !symptom && <ol className="upload-steps">
      <li><b>케이블 연결</b><span>{device?.label ? <>USB 데이터 케이블로 <b>{device.label}</b> 보드만 컴퓨터에 꽂아요.</> : "USB 데이터 케이블로 보드를 컴퓨터에 꽂아요."}</span></li>
      {wifi && <li><b>와이파이</b>
        <div className="upload-wifi">{wifiSlots.map((slot) => <input key={slot.id} type={slot.secret ? "password" : "text"} value={secrets[slot.id] ?? ""} placeholder={slot.id === "wifi_ssid" ? "와이파이 이름" : "비밀번호"} aria-label={slot.id === "wifi_ssid" ? "와이파이 이름" : "와이파이 비밀번호"} autoComplete="off" spellCheck={false} data-slot={slot.id} onChange={(e) => setSecrets((v) => ({ ...v, [slot.id]: e.target.value }))} />)}</div>
        <span>{wifiProblem ?? "보드로만 가요. 저장하지 않아요."}</span></li>}
      <li><b>올리기</b><span>누르면 창이 떠요. {device?.label ? "USB를 꽂을 때 새로 생긴 것을 골라요." : "목록에 뜬 보드를 골라요."}</span></li>
    </ol>}
    {/* 서버가 쉬는 중: 한 줄 + 다시 시도. 단계는 열린 채로 둔다 */}
    {waitServer && !symptom && <p className="upload-wait" role="status"><b>{FLASH_WAIT.title}</b> {FLASH_WAIT.reason}<button type="button" onClick={() => { setLine("확인 중"); place.recheck?.(); setTimeout(() => setLine(""), 1500); }}>{FLASH_WAIT.retry}</button></p>}
    {shown && !(run.phase === "checking") && <p className="upload-line" role={failed ? "alert" : "status"} data-failed={failed || undefined}>{failed ? <b>{shown}</b> : shown}</p>}
    {failed && trouble && !symptom && <ol className="upload-fix" data-trouble={trouble.kind}>{trouble.steps.map((x) => <li key={x}>{x}</li>)}</ol>}
    {run.phase === "same" && <div className="upload-wait" role="alertdialog" aria-label="보드 확인"><span>지금 이 보드: <b>{run.other}</b>{run.by === "port" ? " (방금 올림)" : ""}<br />올릴 것: <b>{device?.label ?? project.name}</b></span><button type="button" className="tab-primary" onClick={() => { forgetPort(project.id, device); upload(); }}>다른 보드 고르기</button><button type="button" onClick={() => upload(true)}>이 보드에 올리기</button><button type="button" className="ghost" onClick={() => resetRun(project.id, device)}>그만</button></div>}
    {theirs && !line && run.phase === "idle" && <p className="upload-line" role="status" data-compiling>{theirs}</p>}
    {(asking || run.phase === "checking") && !symptom && <BoardAnswer device={device} project={project} onProject={onProject} />}
    {run.unnumbered && !symptom && <p className="upload-wait" role="status">이 코드는 번호를 읽지 않아요. 여러 대가 같은 번호로 보일 수 있어요.<button type="button" onClick={() => onAsk(`${device?.label ?? "이 장치"}의 코드가 한 대마다의 번호(unit_config의 UNIT_INDEX·UNIT.id)를 읽지 않아요. 번호를 따로 적지 말고 그것을 읽게 고쳐 주세요.`)}>대장에게 맡기기</button></p>}
    {run.note && !symptom && <p className="upload-line">{run.note}</p>}
    {fixed && !symptom && <p className="upload-fixed" role="status"><IconCheck /> 고침{onJo && <button type="button" className="ghost" onClick={() => void whyFailed()}>왜 안 됐는지</button>}</p>}
    {symptom
      ? <div className="upload-symptom">
        <div className="symptoms" role="group" aria-label="증상">{SYMPTOMS.map((x) => <button key={x} type="button" onClick={() => notYet(x)}>{x}</button>)}</div>
        <div className="answer-form"><input value={note} maxLength={120} placeholder="다른 증상" aria-label="다른 증상" onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && note.trim()) notYet(""); }} /><button type="button" className="strong" disabled={!note.trim()} onClick={() => notYet("")}>보내기</button></div>
      </div>
      : <>
        {/* 결과를 보고 사람이 답한다. 답하기 전에는 만들기 순서가 넘어가지 않는다 */}
        {asking && <><p className="upload-line"><b>잘 움직이나요?</b></p><div className="tab-row"><button type="button" className="tab-primary" onClick={ok}><IconCheck /> 됐어요</button><button type="button" onClick={no}>안 돼요</button></div></>}
        {phone ? <>
          <div className="tab-row"><button type="button" disabled={!sketch} onClick={() => void sendToPc()}><IconUpload /> 컴퓨터로 보내기</button>{(sketch || !!project.codeSpace) && <button type="button" className="ghost" onClick={onCode}>코드 보기</button>}{sent && <span className="upload-sent" role="status">{sent}</span>}</div>
          {sketch && !board?.browserFlash && <div className="tab-row"><button type="button" onClick={onDetail}>직접 올리는 법</button></div>}
          {sketch && count === 0 && <div className="tab-row"><button type="button" className="quiet-yes" onClick={() => void byHand(true).then((done) => { if (done) clearPending(); })}><IconCheck /> 컴퓨터에서 올렸어요</button></div>}
          {/* 컴퓨터에서 이미 올렸으면 여기서 결과만 적는다 */}
          {sketch && count > 0 && !asking && <div className="tab-row"><button type="button" className="quiet-yes" onClick={() => { clearPending(); setLine("기록 완료"); }}><IconCheck /> 됐어요</button><button type="button" onClick={() => setSymptom(true)}>안 돼요</button></div>}
        </> : <>
          {sketch && !!env && !board?.browserFlash && <div className="tab-row"><button type="button" className="tab-primary" onClick={onDetail}>직접 올리는 법</button></div>}
          <div className="tab-row">
            {here ? <button type="button" className={asking && !uploadResult(last!.check!).reflash ? "ghost" : "tab-primary"} disabled={working || run.phase === "same" || !!wifiProblem || waitServer} onClick={() => upload()}><IconUpload /> {run.phase === "making" ? "컴파일 중" : run.phase === "checking" ? "확인 중" : working ? "올리는 중" : `${device?.label ? `${device.label}에 ` : ""}${failed || count ? "다시 올리기" : "올리기"}`}</button>
              : sketch && <><button type="button" className="quiet-yes" onClick={() => void byHand(true).then((done) => { if (done) clearPending(); })}><IconCheck /> 올렸어요</button><button type="button" onClick={() => { void byHand(false); setSymptom(true); }}>안 돼요</button></>}
            {(sketch || !!project.codeSpace) && <button type="button" className="ghost" onClick={onCode}>코드 보기</button>}
            {!!project.codeSpace && count > 0 && !reverted && <button type="button" className="ghost" disabled={working} onClick={() => void revert()} title="앞 것으로 되돌리기"><IconUndo /> 되돌리기</button>}
            {/* 손으로 올리는 길(프로그램 설치)은 뒤에 둔다 */}
            {here && <button type="button" className="ghost" aria-expanded={other} onClick={() => setOther((v) => !v)}>자세히</button>}
          </div>
          {/* 이 화면에서 올릴 수 있는 보드에는 프로그램을 깔아 올리는 길(Arduino IDE)을 내밀지 않는다 */}
          {other && here && <div className="tab-row upload-other"><button type="button" className="quiet-yes" onClick={() => void byHand(true).then((done) => { if (done) clearPending(); })}><IconCheck /> 직접 올렸어요</button></div>}
        </>}
      </>}
  </section>;
}
/** 기록에 남은 실패의 종류로 할 일을 다시 세운다 */
const TROUBLE_SAMPLE: Record<string, string> = { port_busy: "Failed to open serial port", port_gone: "device disconnected", wrong_board: "unexpected chip", no_boot: "timeout" };
const troubleOf = (kind: string, board: Parameters<typeof uploadTrouble>[1]) => uploadTrouble(new Error(TROUBLE_SAMPLE[kind] ?? kind), board);
