"use client";
import { useEffect, useState } from "react";
import type { HelperActivity, HelperWork } from "../lib/helper-activity";
import type { TurnProgress } from "../lib/turn-progress";
import { LiveProgress } from "./turn-progress";

// 연결 앱이 내 컴퓨터에서 코드 작업을 한 턴에 붙는 두 가지 표시.
//   HelperWorkPanel: 그 턴의 답 아래에 접어 두는 "실행한 명령 / 한 일 / 하지 않은 것 / 바뀐 파일"
//   LiveStatus: 답을 기다리는 동안의 진행 줄. 사람 확인을 기다리는 중인지, 마지막 소식이 언제였는지 보여 준다
// 승인은 내 컴퓨터의 연결 앱 창에서만 한다. 이 화면에는 승인 단추를 두지 않는다.

/** 연결 앱의 코딩 권한 상태를 한 줄로 */
export function codingLine(coding: "on" | "off" | "ask" | null | undefined): { label: string; tail: string } {
  if (coding === "on") return { label: "켜짐", tail: "내 컴퓨터의 프로젝트 작업 폴더에서 코드를 만들고 돌려요" };
  if (coding === "off") return { label: "꺼짐", tail: "대화와 설계만 해요. 켜는 것은 연결 앱에서만 해요 (dalgrak-helper coding on)" };
  if (coding === "ask") return { label: "아직 안 물음", tail: "처음 코드 작업 때 연결 앱 창에서 한 번 물어요" };
  return { label: "확인하지 못함", tail: "이 연결 앱은 상태를 알려 주지 않아요. 연결 앱 창에서 볼 수 있어요" };
}

const ago = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s}초 전` : `${Math.floor(s / 60)}분 전`; };

export function LiveStatus({ live }: { live: { text: string; step: string; waiting?: string | null; lastAt?: number; startedAt?: number; progress?: TurnProgress } }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(timer); }, []);
  const silent = live.lastAt ? now - live.lastAt : 0;
  const running = live.startedAt ? now - live.startedAt : 0;
  return <>
    {live.waiting && <div className="helper-waiting" role="status"><b>연결 앱 창에서 확인을 기다리고 있어요</b><span>{live.waiting}</span><small>허락은 내 컴퓨터의 연결 앱 창에서만 할 수 있어요. 5분 동안 대답이 없으면 그 일은 하지 않고 넘어가요.</small></div>}
    {live.progress ? <LiveProgress progress={live.progress} startedAt={live.startedAt} hasText={!!live.text} />
      : <p className="helper-live-step">{live.step || (live.text ? "이어서 쓰는 중" : "기다리는 중")}<span className="loading-dots">…</span></p>}
    {(silent >= 30_000 || running >= 120_000) && <p className="helper-live-age">{running >= 60_000 && <>{Math.floor(running / 60_000)}분째 하고 있어요 · </>}마지막 소식 {ago(silent)}{silent >= 5 * 60_000 ? " · 오래 조용해요. 컴퓨터의 연결 앱 창을 확인해 주세요. 15분 동안 소식이 없으면 멈춘 것으로 보고 알려 드려요." : running >= 120_000 && !live.progress?.eta ? " · 코드 작업은 길게는 한 시간쯤 걸려요." : ""}</p>}
  </>;
}

export function HelperWorkPanel({ work, full }: { work: HelperWork; full?: HelperActivity | null }) {
  const ops = full?.ops ?? work.ops;
  const files = full?.files ?? work.files;
  const counts = [work.commandCount ? `명령 ${work.commandCount}개` : "", ops.length ? `한 일 ${ops.length}개` : "", work.deniedCount ? `하지 않은 것 ${work.deniedCount}개` : "", work.fileCount ? `바뀐 파일 ${work.fileCount}개` : "", work.removedCount ? `지워진 파일 ${work.removedCount}개` : ""].filter(Boolean);
  return <details className="helper-work">
    <summary><b>내 컴퓨터에서 한 일</b><span>{counts.join(" · ") || "기록된 것이 없어요"}</span></summary>
    {work.commandCount > 0 && <section><h4>실행한 명령 <small>작업 폴더 안에서</small></h4>
      {full ? <ul className="helper-work-code">{full.commands.map((c, i) => <li key={i}><code>{c.command}</code></li>)}</ul>
        : <p>명령 {work.commandCount}개를 실행했어요. 명령 원문에는 비밀값이 섞일 수 있어서 달그락에 저장하지 않아요. 그 턴이 끝난 화면에서만 볼 수 있어요.</p>}</section>}
    {ops.length > 0 && <section><h4>한 일 <small>연결 앱이 컴파일·올리기·설치를 한 것</small></h4>
      <ul>{ops.map((o, i) => <li key={i} className={o.ok ? "ok" : "fail"}><em>{o.ok ? "됨" : "안 됨"}</em> {o.summary}</li>)}</ul></section>}
    {work.deniedCount > 0 && <section><h4>하지 않은 것 <small>막았거나 허락을 받지 못했어요</small></h4>
      {full ? <ul>{full.denied.map((d, i) => <li key={i}><code>{d.what}</code> · {d.why}</li>)}</ul>
        : <p>{work.deniedCount}개를 하지 않았어요. 무엇이었는지는 달그락에 저장하지 않아요. 막힌 점으로 남긴 것은 진행 기록에서 볼 수 있어요.</p>}</section>}
    {work.fileCount > 0 && <section><h4>바뀐 파일 <small>내 컴퓨터의 프로젝트 작업 폴더</small></h4>
      <ul className="helper-work-files">{files.map((p, i) => <li key={i}>{p}</li>)}</ul>
      {work.fileCount > files.length && <p>그 밖에 {work.fileCount - files.length}개가 더 있어요.</p>}</section>}
    {work.removedCount > 0 && <section><h4>지워진 파일</h4>
      {full ? <ul className="helper-work-files">{full.removed.map((p, i) => <li key={i}>{p}</li>)}</ul> : <p>{work.removedCount}개가 지워졌어요.</p>}</section>}
  </details>;
}
