"use client";
import { useEffect, useRef, useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { boardCatalogId, boardFlashFor, hasSketch } from "../lib/firmware-shared";
import { firmwareOf, lastFlash } from "../lib/firmware-notes";
import { flasher, fromBase64, isMobile, pickPort, serialApi, sha256Hex, type WebSerialPort } from "../lib/esp-flasher";
import { IconCheck, IconUndo, IconUpload } from "./icons";

// 만들기 탭의 "코드 올리기" 카드. 코드는 한 번에 끝나지 않는다: 올려 보고, 안 되면 고쳐서 다시 올린다.
//   다시 올리기 → (보드에 올라감) → 됐어요 / 아직이에요 → 아직이면 대장에게 넘어가 고친 뒤 다시 올리기
// 컴파일과 올리기는 이미 있는 길을 그대로 부른다(app/firmware-flash.tsx와 같은 주소·같은 기록).
// 긴 설명·시리얼 창·Arduino IDE 안내는 자세히 보기의 테스트 화면에 그대로 있다.

type Phase = "idle" | "port" | "making" | "sending" | "ask" | "failed";
type Image = { name: string; offset: number; data: Uint8Array };

export default function UploadCard({ project, onProject, onAsk, onDetail }: {
  project: LocalProject; onProject: (p: LocalProject) => void;
  /** 대장에게 말을 보낸다 (아직 안 될 때) */ onAsk: (text: string) => void;
  /** 긴 안내가 있는 화면을 연다 */ onDetail: () => void;
}) {
  const count = firmwareOf(project).flashes.length;
  const last = lastFlash(project);
  const board = boardFlashFor(boardCatalogId(project));
  const [env, setEnv] = useState<{ webSerial: boolean; mobile: boolean } | null>(null);
  useEffect(() => { setEnv({ webSerial: !!serialApi(), mobile: isMobile() }); }, []);
  const [phase, setPhase] = useState<Phase>("idle");
  const [line, setLine] = useState("");
  const [percent, setPercent] = useState(0);
  const [reverted, setReverted] = useState(false);
  const port = useRef<WebSerialPort | null>(null);
  const sketch = hasSketch(project);
  // 이 화면에서 바로 올릴 수 있는 조건: PC의 크롬·엣지, 브라우저 올리기를 지원하는 보드, 올릴 코드
  const here = !!env && env.webSerial && !env.mobile && !!board?.browserFlash && sketch;
  const why = !env ? "" : !sketch ? "코드 준비 중" : env.mobile ? "컴퓨터에서 올려요" : !env.webSerial ? "크롬·엣지에서 올려요" : !board ? "보드 미정" : !board.browserFlash ? "따로 올리는 보드" : "";

  const record = async (body: Record<string, unknown>) => {
    const r = await fetch(`/api/projects/${project.id}/firmware`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "flash", ...body }) }).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => null) : null;
    if (j?.project) onProject(j.project);
  };
  const fail = (text: string) => { setLine(text); setPhase("failed"); };

  async function upload() {
    setReverted(false); setPercent(0);
    // 포트 고르기는 사람이 누른 그 순간에만 열 수 있어서 맨 먼저 한다
    setPhase("port"); setLine("보드 선택");
    const p = port.current ?? await pickPort().catch(() => null);
    if (!p) return fail("보드를 고르지 않았어요.");
    port.current = p;
    setPhase("making"); setLine("코드 변환 중");
    const r = await fetch("/api/helper/compile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: project.id }) }).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (!r?.ok || !j?.jobId) return fail(j?.error ?? "변환 실패. 다시 눌러 주세요.");
    let from = 0, images: Image[] | null = null, version: string | null = j.version ?? null;
    for (let i = 0; i < 80 && !images; i++) {
      const res = await fetch(`/api/helper/compile/${j.jobId}?from=${from}`, { cache: "no-store" }).catch(() => null);
      const s = await res?.json().catch(() => null);
      if (!res?.ok || !s) return fail(s?.error ?? "진행을 읽지 못했어요.");
      from = s.next;
      const text = s.events.at(-1)?.text; if (text) setLine(text);
      if (!s.result) continue;
      if (!s.result.ok) return fail(s.result.problems?.[0]?.plain ?? "코드에 고칠 곳이 있어요.");
      const b = await fetch(`/api/helper/compile/${j.jobId}/binary`, { cache: "no-store" }).catch(() => null);
      const bj = await b?.json().catch(() => null);
      if (!b?.ok || !bj) return fail(bj?.error ?? "파일을 받지 못했어요.");
      version = s.result.version ?? version;
      images = bj.images.map((im: { name: string; offset: number; base64: string }) => ({ name: im.name, offset: im.offset, data: fromBase64(im.base64) }));
    }
    if (!images) return fail("시간 초과. 다시 눌러 주세요.");
    setPhase("sending"); setLine("올리는 중");
    try {
      await flasher()(p, images, { progress: (x) => setPercent(Math.round(((x.part - 1) * 100 + x.percent) / x.parts)), log: () => {} });
      const app = images.find((b) => b.offset >= 0x10000) ?? images.at(-1)!;
      await record({ method: "web", ok: true, version, sha256: await sha256Hex(app.data) });
      setPhase("ask"); setLine("잘 움직이나요?");
    } catch (error) {
      const msg = error instanceof Error ? error.message : "알 수 없는 오류";
      await record({ method: "web", ok: false, version, note: msg.slice(0, 280) });
      fail("올리기 실패. 케이블을 확인해 주세요.");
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
  const notYet = (text: string) => { setPhase("idle"); setLine("대장에게 전달"); onAsk(text); };
  return <section className="tab-card upload-card" aria-label="코드 올리기">
    <header><IconUpload size={18} /><b>코드 올리기</b><span className="count" title="올린 횟수">{count}회</span></header>
    {(line || why) && <p className="upload-line" role="status">{line || why}{phase === "sending" && percent > 0 ? ` ${percent}%` : ""}</p>}
    {phase === "ask"
      ? <div className="tab-row"><button type="button" className="quiet-yes" onClick={() => { setPhase("idle"); setLine(""); }}><IconCheck /> 됐어요</button><button type="button" onClick={() => notYet(`코드를 ${count}번째 올렸는데 아직 안 돼요.`)}>아직이에요</button></div>
      : <div className="tab-row">
        {here ? <button type="button" disabled={working} onClick={() => void upload()}><IconUpload /> {working ? "올리는 중" : count ? "다시 올리기" : "올리기"}</button>
          : <button type="button" onClick={onDetail}>방법 보기</button>}
        {!here && sketch && <><button type="button" className="quiet-yes" onClick={() => void record({ method: "ide", ok: true, version: last?.version ?? null }).then(() => setLine("기록 완료"))}><IconCheck /> 됐어요</button><button type="button" onClick={() => { void record({ method: "ide", ok: false, version: last?.version ?? null }); notYet("코드를 올렸는데 아직 안 돼요."); }}>아직이에요</button></>}
        {!!project.codeSpace && count > 0 && !reverted && <button type="button" className="ghost" disabled={working} onClick={() => void revert()} title="앞 것으로 되돌리기"><IconUndo /> 되돌리기</button>}
      </div>}
  </section>;
}
