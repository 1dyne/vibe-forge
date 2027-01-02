"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BuildView, StepView } from "../../lib/build-guide/guide";
import type { ConnectWay } from "../../lib/build-guide/connect-way";
import type { LocalProject } from "../../lib/project-types";
import type { AskInput, StuckInput } from "./current-step";

export type SendAsk = (text: string, photo?: { name: string; dataUrl: string }, /** live: 실시간 대화에서 말로 물었다 */ how?: { live?: boolean }) => boolean | void;
const LOAD_TIMEOUT_MS = 15_000;
type Answer = { project?: LocalProject; view?: BuildView; stuck?: { firstAid: string; chief: string; stuckId: string; urgent: boolean } | null; ask?: { id: string; chief: string }; error?: string };
type Photo = { name: string; dataUrl: string };

/** 누른 표시를 답이 오기 전에 바로 보인다. 규칙은 서버와 같다: 안전 테스트를 지우면 전지 표시도 지워진다 */
function markUnit(step: StepView, key: string, on: boolean): StepView["again"] {
  const now = step.again!, units = now.units.map((u) => (key === `sold:${u.key}` ? { ...u, sold: on, safe: on && u.safe, made: on && u.made } : key === `safe:${u.key}` ? { ...u, safe: on, sold: on || u.sold, made: on } : key === `made:${u.key}` ? { ...u, made: on && u.safe } : u));
  return { ...now, units, made: units.filter((u) => u.made).length };
}

// 만들기 화면이 서버와 말하는 자리.
// - 읽기·기록: /api/projects/[id]/build-guide (가이드는 서버가 그 자리에서 만든다. AI를 기다리지 않는다)
// - 물어보기: 아무것도 기록하지 않고, 서버가 단계의 맥락을 붙여 준 글을 대장에게 보낸다. 단계는 멈추지 않는다.
// - 막혔어요: 기록을 남긴 뒤, 서버가 지어 준 글(단계 맥락 포함)을 채팅과 같은 길(/api/helper/chat)로 대장에게 보낸다.
//   누가 답할지(커넥터·연결 앱·웹 안의 AI)는 서버가 정하므로 세 길에서 똑같이 움직인다.
export function useBuildGuide(projectId: string, options: { onProject?: (project: LocalProject) => void; channel?: "main" | "chief"; /** 바뀌면 다시 읽는다 (달그락이 가이드를 고쳤을 때) */ revision?: string | number; /** 주면 '막혔어요'의 글을 직접 보내지 않고 이 길(화면의 대화 입력칸)로 넘긴다. 돌려준 값이 false면 지금은 보낼 수 없다는 뜻이다 */ onAsk?: SendAsk } = {}) {
  const { onProject, channel = "main", revision, onAsk } = options;
  const [view, setView] = useState<BuildView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = `/api/projects/${projectId}/build-guide`;

  // 받는 함수가 다시 그릴 때마다 바뀌어도 가이드를 다시 읽지 않는다
  const projectRef = useRef(onProject); useEffect(() => { projectRef.current = onProject; }, [onProject]);

  // 읽기가 오래 걸리면(15초) 빈 화면으로 두지 않고 멈춘 뒤 '다시 시도'를 보인다
  const load = useCallback(async () => {
    setError(null);
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), LOAD_TIMEOUT_MS);
    const r = await fetch(url, { cache: "no-store", signal: stop.signal }).catch(() => null);
    clearTimeout(timer);
    const data = r ? ((await r.json().catch(() => ({}))) as Answer) : {};
    if (data.project) projectRef.current?.(data.project);
    if (data.view) setView(data.view); else setError(stop.signal.aborted ? "오래 걸려서 멈췄어요." : "불러오지 못했어요.");
  }, [url]);
  useEffect(() => { void load(); }, [load, revision]);

  const post = useCallback(async (body: Record<string, unknown>): Promise<Answer> => {
    setBusy(true); setError(null);
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = (await r.json().catch(() => ({}))) as Answer;
      if (!r.ok) { setError(data.error ?? "다시 해 주세요."); return data; }
      if (data.view) setView(data.view);
      if (data.project) onProject?.(data.project);
      return data;
    } catch { setError("연결을 확인해 주세요."); return {}; } finally { setBusy(false); }
  }, [url, onProject]);

  const next = useCallback((stepId: string) => { void post({ action: "done", stepId }); }, [post]);
  // 한 자리 끝냄: 인두를 든 채 빠르게 누른다. 답을 기다리지 않고 바로 표시하고, 보내는 것은 누른 차례대로 한다
  const line = useRef<Promise<void>>(Promise.resolve()), left = useRef(0);
  const tick = useCallback((stepId: string, key: string, on: boolean) => {
    const mark = (st: StepView): StepView => (st.id !== stepId ? st : st.again ? { ...st, again: markUnit(st, key, on) } : { ...st, ticks: { half: st.ticks?.half ?? [], on: on ? [...(st.ticks?.on ?? []), key] : (st.ticks?.on ?? []).filter((k) => k !== key) } });
    setView((v) => (v?.state !== "ready" ? v : { ...v, sessions: v.sessions.map((x) => ({ ...x, steps: x.steps.map(mark) })), steps: v.steps.map(mark), current: v.current ? { ...v.current, step: mark(v.current.step) } : null }));
    left.current++;
    line.current = line.current.then(async () => {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "tick", stepId, key, on }) }).catch(() => null), data = r ? ((await r.json().catch(() => ({}))) as Answer) : {};
      left.current--;
      // 못 적었으면 서버에 있는 것으로 되돌린다: 적히지 않은 표시를 남겨 두지 않는다
      if (!r?.ok) { await load(); setError(data.error ?? "연결을 확인해 주세요."); return; }
      if (!left.current) { if (data.view) setView(data.view); if (data.project) projectRef.current?.(data.project); }
    });
  }, [url, load]);
  // 체크한 것을 한 번에 확인한다. 적었으면 true. 못 적었으면 고른 것을 화면에 남겨 다시 누르게 한다
  const check = useCallback(async (stepId: string, items: Array<{ key: string; on: boolean }>, finish: boolean): Promise<boolean> => { await line.current; return !!(await post({ action: "ticks", stepId, items, finish })).view; }, [post]);
  const plan = useCallback((stepId: string, today: number) => { void post({ action: "plan", stepId, today }); }, [post]);
  // 나중에 올릴게요: 끝난 것으로 적지 않는다. 코드가 필요한 단계는 '코드 올린 뒤에'로 남는다
  const later = useCallback((stepId: string) => { void post({ action: "skip", stepId, note: "나중에 올릴게요" }); }, [post]);
  const restore = useCallback((stepId: string) => { void post({ action: "restore", stepId }); }, [post]);
  const way = useCallback((to: ConnectWay) => { void post({ action: "connect_way", way: to }); }, [post]);
  // 번호마다의 자리 이름을 확인하거나 고친다. names가 없으면 번호로 둔다
  const names = useCallback(async (unitId: string, to?: Record<string, string>): Promise<boolean> => !!(await post(to ? { action: "places", unitId, names: to } : { action: "places_keep", unitId })).view, [post]);
  const unstuck = useCallback((stuckId: string) => { void post({ action: "unstuck", stuckId }); }, [post]);
  // 대장이 앞의 말에 답하는 중이라 못 보냈으면 버리지 않고 들고 있다가, 자리가 나면 보낸다
  const [waiting, setWaiting] = useState<{ chief: string; photo?: Photo; how?: { live?: boolean } } | null>(null);
  const sendRef = useRef(onAsk); useEffect(() => { sendRef.current = onAsk; });
  useEffect(() => { if (!waiting) return; const timer = setInterval(() => { if (sendRef.current?.(waiting.chief, waiting.photo, waiting.how) !== false) setWaiting(null); }, 1000); return () => clearInterval(timer); }, [waiting]);
  const deliver = useCallback(async (chief: string, photo?: Photo, how?: { live?: boolean }): Promise<boolean> => {
    if (sendRef.current) { if (sendRef.current(chief, photo, how) === false) setWaiting({ chief, photo, how }); return true; }
    const sent = await fetch("/api/helper/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId, text: chief, channel, ...(photo ? { images: [photo] } : {}), ...(how?.live ? { voice: true, live: true } : {}) }) }).catch(() => null);
    if (!sent?.ok) setError("대장에게 못 보냈어요. 채팅으로 물어봐 주세요.");
    return !!sent?.ok;
  }, [projectId, channel]);
  /** 보냈으면 그 물음의 id(화면이 답을 찾는 표식), 못 보냈으면 false */
  const ask = useCallback(async (input: AskInput): Promise<string | false> => {
    if (waiting) { setError("앞의 물음을 아직 보내는 중이에요."); return false; }
    const data = await post({ action: "ask", stepId: input.stepId, ...(input.text ? { text: input.text } : {}), hasPhoto: !!input.photo });
    return data.ask && await deliver(data.ask.chief, input.photo, input.live ? { live: true } : undefined) ? data.ask.id : false;
  }, [post, deliver, waiting]);
  const stuck = useCallback(async (input: StuckInput) => {
    const data = await post({ action: "stuck", stepId: input.stepId, symptomId: input.symptomId, ...(input.text ? { text: input.text } : {}), hasPhoto: !!input.photo });
    if (!data.stuck) return;
    // 대장에게: 실패해도 기록과 '먼저 해 보기'는 이미 화면에 있다
    await deliver(data.stuck.chief, input.photo);
  }, [post, deliver]);

  return { view, busy, error, reload: load, next, later, tick, check, plan, ask, waiting: waiting?.chief ?? null, stuck, unstuck, restore, way, names };
}
