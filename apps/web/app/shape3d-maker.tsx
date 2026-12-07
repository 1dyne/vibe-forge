"use client";
import { useEffect, useRef, useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { SHAPE3D_FAIL_TEXT, SHAPE3D_IMAGE, SHAPE3D_INSTALL_COMMAND, SHAPE3D_STATUS_COMMAND, SHAPE3D_PROGRESS, SHAPE3D_STEP_LABEL, SHAPE3D_SUGGEST_CODES, SHAPE3D_TOPIC, SHAPE3D_UNCONFIRMED, type Shape3dAdvice, type Shape3dFailCode, type Shape3dStatus, type Shape3dStep } from "../lib/shape3d";
import { SuggestForm } from "./suggest-form";

// 그림으로 외형 만들기: 그림 한 장을 내 컴퓨터의 연결 앱이 TripoSG로 3D 외형으로 바꾼다 (docs/SHAPE3D.md).
// 시작은 사람이 이 화면의 단추로만 한다. 그림은 달그락 서버에 저장되지 않고 연결 앱으로 지나가기만 한다.
// 내 컴퓨터 사양으로 안 되면 개발자에게 건의하는 길과, 지금 할 수 있는 다른 길을 보여 준다.

type Info = { online: boolean; shape3d: Shape3dStatus | null; advice: Shape3dAdvice; job: { id: string; step: Shape3dStep | null; cancelling?: boolean } | null };
type Run = { jobId: string; step: Shape3dStep | null; note: string; ended: null | { ok: true; uploadId: string | null } | { ok: false; code: string; message: string } };

const toBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

export function Shape3dMaker({ project, onProject }: { project: LocalProject; onProject?: (p: LocalProject) => void }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const running = !!run && !run.ended;

  // 연결 앱의 상태. 일이 도는 동안에는 사건을 따로 읽으므로 묻지 않는다
  useEffect(() => {
    if (running) return;
    let alive = true;
    const load = () => fetch(`/api/projects/${project.id}/shape3d`, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((b: Info | null) => {
      if (!alive || !b) return;
      setInfo(b);
      // 새로 고친 뒤에도 돌고 있는 일을 이어서 본다
      if (b.job) { setRun((now) => now ?? { jobId: b.job!.id, step: b.job!.step, note: "", ended: null }); if (b.job.cancelling) setCancelling(true); }
    }).catch(() => {});
    void load();
    const timer = setInterval(load, 8000);
    return () => { alive = false; clearInterval(timer); };
  }, [project.id, running]);

  // 일의 사건을 차례로 읽는다
  const jobId = running ? run!.jobId : null;
  useEffect(() => {
    if (!jobId) return;
    let alive = true;
    (async () => {
      let from = 0;
      while (alive) {
        const r = await fetch(`/api/helper/jobs/${jobId}?from=${from}`, { cache: "no-store" }).catch(() => null);
        if (!alive) return;
        if (!r) { await new Promise((done) => setTimeout(done, 3000)); continue; }
        if (!r.ok) { setRun((now) => now && { ...now, ended: { ok: false, code: "lost", message: "진행 상태를 잃어버렸어요. 서버가 다시 켜졌을 수 있어요. 아래 목록에 외형이 올라왔는지 확인하고, 없으면 다시 해 주세요." } }); return; }
        const b = await r.json() as { events: Array<Record<string, string>>; next: number; finished: boolean };
        from = b.next;
        let ended: Run["ended"] = null, step: Shape3dStep | null = null, note = "";
        for (const e of b.events) {
          if (e.type === "shape3d") {
            step = e.state as Shape3dStep; note = e.note ?? "";
            if (e.state === "done") ended = { ok: true, uploadId: e.uploadId ?? null };
            // 연결 앱이 왜 안 됐는지 적어 준 글(note)이 있으면 함께 보여 준다(설치 명령 등)
            if (e.state === "failed") ended = { ok: false, code: e.code ?? "tool_error", message: [SHAPE3D_FAIL_TEXT[(e.code ?? "tool_error") as Shape3dFailCode] ?? SHAPE3D_FAIL_TEXT.tool_error, e.note].filter(Boolean).join(" ") };
          } else if (e.type === "error") ended = { ok: false, code: e.code ?? "tool_error", message: e.message ?? "만들지 못했어요." };
          else if (e.type === "status") note = e.text ?? "";
        }
        if (b.finished && !ended) ended = { ok: false, code: "tool_error", message: "연결 앱이 결과를 알려 주지 않고 끝났어요." };
        setRun((now) => now && { ...now, step: step ?? now.step, note: note || now.note, ended });
        if (ended) {
          // 올라온 외형이 아래 목록에 보이게 프로젝트를 다시 읽는다
          const fresh = await fetch(`/api/projects/${project.id}/shape3d?project=1`, { cache: "no-store" }).then((p) => p.ok ? p.json() : null).catch(() => null);
          if (alive && fresh?.project) onProject?.(fresh.project);
          return;
        }
      }
    })();
    return () => { alive = false; };
    // onProject는 부모가 매번 새로 만들 수 있어 넣지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, project.id]);

  function pick(files: FileList | null) {
    const f = files?.[0] ?? null;
    setError("");
    if (f && !(SHAPE3D_IMAGE.mimes as readonly string[]).includes(f.type)) { setFile(null); setError("PNG나 JPEG 그림만 쓸 수 있어요."); return; }
    if (f && f.size > SHAPE3D_IMAGE.maxBytes) { setFile(null); setError(`그림은 ${SHAPE3D_IMAGE.maxBytes / 1_000_000}MB까지예요. 그림을 줄여서 다시 골라 주세요.`); return; }
    setFile(f);
  }
  async function cancel() {
    if (cancelling || !confirm("만들기를 그만둘까요?")) return;
    setCancelling(true);
    const r = await fetch(`/api/projects/${project.id}/shape3d`, { method: "DELETE" }).catch(() => null);
    if (!r?.ok && r?.status !== 404) { setCancelling(false); setError("취소하지 못했어요. 다시 눌러 주세요."); }
  }
  async function start() {
    if (!file || busy) return;
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/projects/${project.id}/shape3d`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ image: { name: file.name, mime: file.type, base64: await toBase64(file) } }) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) { setError(b.error ?? "시작하지 못했어요. 다시 해 주세요."); if (b.advice) setInfo((now) => now && { ...now, advice: b.advice }); }
      else { setCancelling(false); setRun({ jobId: b.jobId, step: null, note: "", ended: null }); setFile(null); if (input.current) input.current.value = ""; }
    } catch { setError("시작하지 못했어요. 연결을 확인하고 다시 해 주세요."); }
    setBusy(false);
  }

  const advice = info?.advice;
  const gpu = info?.shape3d?.gpu;
  const failed = run?.ended && !run.ended.ok ? run.ended : null;
  const suggestContext = (code?: string): Record<string, string> => ({ ...(gpu ? { gpu: gpu.name, vramMb: gpu.vramMb == null ? "확인하지 못함" : String(gpu.vramMb) } : {}), state: info?.online ? info.shape3d?.state ?? "알려 주지 않음" : "연결 앱 꺼짐", ...(code ? { code } : {}), projectId: project.id });
  const suggest = (code?: string) => <details className="shape3d-suggest" open={!!code}>
    <summary>개발자에게 건의하기</summary>
    <p className="muted">내 컴퓨터로는 돌릴 수 없다는 것을 개발자에게 알려요. 같은 건의가 모이면 달그락 쪽에서 대신 돌려 주는 방법을 정할 때 근거가 돼요. 언제 될지는 약속하지 못해요.</p>
    <SuggestForm preset={{ kind: "capability_request", topic: SHAPE3D_TOPIC, title: "그림으로 외형 만들기를 내 그래픽카드 없이도 쓰고 싶어요", context: suggestContext(code) }} />
  </details>;
  const others = advice && <div className="shape3d-other"><b>지금 할 수 있는 다른 길</b><ul>{advice.alternatives.map((a, i) => <li key={i}>{a}</li>)}</ul></div>;

  return <section className="shape3d-maker" aria-labelledby="shape3d-title">
    <h4 id="shape3d-title">그림으로 외형 만들기</h4>
    <p className="muted">캐릭터 그림 한 장을 3D 외형(STL)으로 바꿔요. 내 컴퓨터의 달그락 연결 앱이 내 그래픽카드로 TripoSG를 돌려서 만들어요. 그림은 달그락 서버에 저장되지 않고 연결 앱으로 지나가기만 해요.</p>
    {!info && <p className="muted">연결 앱의 상태를 확인하는 중…</p>}

    {running && <div className="shape3d-run" role="status">
      <b>만들고 있어요</b>
      <ol>{SHAPE3D_PROGRESS.map((s) => { const at = SHAPE3D_PROGRESS.indexOf(run!.step as Shape3dStep); const i = SHAPE3D_PROGRESS.indexOf(s); return <li key={s} className={i < at ? "done" : i === at ? "now" : ""}>{SHAPE3D_STEP_LABEL[s]}</li>; })}</ol>
      {run!.note && <p className="muted">{run!.note}</p>}
      <p className="muted">내 그래픽카드로 몇 분에서 20분쯤 걸려요. 모델 파일을 처음 받는 중이면 더 오래 걸릴 수 있어요. 이 화면을 닫아도 일은 이어져요.</p>
      <div className="upload-actions"><button type="button" disabled={cancelling} onClick={cancel}>{cancelling ? "그만두는 중이에요 (길면 1분쯤 걸려요)" : "그만두기"}</button></div>
    </div>}

    {run?.ended?.ok && <div className="shape3d-done" role="status"><b>외형이 올라왔어요.</b><p>아래 목록에서 그 파일을 찾아 <b>가장 긴 변을 몇 mm로 할지</b> 정해 주세요. 그림에서 만든 외형은 실제 치수가 없어서, 크기를 정해야 부품이 들어가는지 볼 수 있어요.</p><div className="upload-actions"><button type="button" onClick={() => setRun(null)}>다른 그림으로 하나 더 만들기</button></div></div>}

    {failed && <div className="shape3d-fail" role="alert"><b>만들지 못했어요</b><p>{failed.message}</p>
      {SHAPE3D_SUGGEST_CODES.includes(failed.code) ? <>{suggest(failed.code)}{others}</> : null}
      <div className="upload-actions"><button type="button" onClick={() => setRun(null)}>다시 해 보기</button></div></div>}

    {info && advice && !run && <>
      <div className={`shape3d-state ${advice.kind}`}>
        <b>{advice.title}</b>
        <p>{advice.why}</p>
        <dl><div><dt>필요한 것</dt><dd>{advice.need}</dd></div><div><dt>내 것</dt><dd>{advice.mine}</dd></div></dl>
      </div>
      {(advice.kind === "start" || advice.tryAnyway) && <>
        <label className="uploads-pick">그림 고르기 (PNG · JPEG, 4MB까지)<input ref={input} type="file" accept="image/png,image/jpeg" disabled={busy || !onProject} onChange={(e) => pick(e.target.files)} /></label>
        <small className="muted">배경이 단순하고 물건 하나가 또렷하게 보이는 그림이 잘 돼요. 내가 써도 되는 그림인지 먼저 확인해 주세요.</small>
        <div className="upload-actions"><button type="button" className="primary" disabled={!file || busy || !onProject} onClick={start}>{busy ? "보내는 중…" : "이 그림으로 만들기 시작"}</button></div>
        <p className="muted">{SHAPE3D_UNCONFIRMED}</p>
      </>}
      {advice.kind === "install" && <div className="shape3d-install">
        <b>내 컴퓨터에 설치하는 방법</b>
        <ol>
          <li>연결 앱을 켠 그 컴퓨터에서 터미널(윈도우는 PowerShell)을 하나 더 열고 아래 명령을 붙여 넣어요.<div className="copy-row"><code>{SHAPE3D_INSTALL_COMMAND}</code></div></li>
          <li>터미널이 내 그래픽카드, 디스크 여유, 받을 것과 받는 곳, 실행할 명령을 차례로 보여 줘요. 내려받는 양은 수 GB이고, 수십 분에서 몇 시간 걸릴 수 있어요. 읽어 보고 <b>y</b>를 눌러야만 받아요. 허락은 그 터미널에서만 해요.</li>
          <li>달그락이 확인하지 못한 라이선스(모델 가중치, 배경 지우기 모델)도 그 터미널에서 알려 줘요. 읽어 보고 정해 주세요.</li>
          <li>Python 3.10이 있어야 해요. 없으면 터미널이 설치 방법을 알려 줘요.</li>
          <li>설치가 끝나면 이 화면이 저절로 "만들 수 있어요"로 바뀌어요(길면 10분쯤 걸려요). 지금 상태는 <code>{SHAPE3D_STATUS_COMMAND}</code>로도 볼 수 있어요.</li>
        </ol>
        {info.shape3d?.reason && <p className="muted">연결 앱이 알려 준 것: {info.shape3d.reason}</p>}
      </div>}
      {advice.kind === "suggest" && <>{suggest()}{others}</>}
    </>}
    {error && <p className="notice" role="alert">{error}</p>}
  </section>;
}
