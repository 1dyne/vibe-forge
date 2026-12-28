"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BuildView } from "../../lib/build-guide/guide";
import type { ConnectWay } from "../../lib/build-guide/connect-way";
import type { LocalProject } from "../../lib/project-types";
import type { StuckInput } from "./current-step";

const LOAD_TIMEOUT_MS = 15_000;
type Answer = { project?: LocalProject; view?: BuildView; stuck?: { firstAid: string; chief: string; stuckId: string; urgent: boolean } | null; error?: string };

// 만들기 화면이 서버와 말하는 자리.
// - 읽기·기록: /api/projects/[id]/build-guide (가이드는 서버가 그 자리에서 만든다. AI를 기다리지 않는다)
// - 막혔어요: 기록을 남긴 뒤, 서버가 지어 준 글(단계 맥락 포함)을 채팅과 같은 길(/api/helper/chat)로 대장에게 보낸다.
//   누가 답할지(커넥터·연결 앱·웹 안의 AI)는 서버가 정하므로 세 길에서 똑같이 움직인다.
export function useBuildGuide(projectId: string, options: { onProject?: (project: LocalProject) => void; channel?: "main" | "chief"; /** 바뀌면 다시 읽는다 (달그락이 가이드를 고쳤을 때) */ revision?: string | number; /** 주면 '막혔어요'의 글을 직접 보내지 않고 이 길(화면의 대화 입력칸)로 넘긴다 */ onAsk?: (text: string, photo?: { name: string; dataUrl: string }) => void } = {}) {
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
  // 나중에 올릴게요: 끝난 것으로 적지 않는다. 코드가 필요한 단계는 '코드 올린 뒤에'로 남는다
  const later = useCallback((stepId: string) => { void post({ action: "skip", stepId, note: "나중에 올릴게요" }); }, [post]);
  const restore = useCallback((stepId: string) => { void post({ action: "restore", stepId }); }, [post]);
  const way = useCallback((to: ConnectWay) => { void post({ action: "connect_way", way: to }); }, [post]);
  const unstuck = useCallback((stuckId: string) => { void post({ action: "unstuck", stuckId }); }, [post]);
  const stuck = useCallback(async (input: StuckInput) => {
    const data = await post({ action: "stuck", stepId: input.stepId, symptomId: input.symptomId, ...(input.text ? { text: input.text } : {}), hasPhoto: !!input.photo });
    if (!data.stuck) return;
    if (onAsk) { onAsk(data.stuck.chief, input.photo); return; }
    // 대장에게: 실패해도 기록과 '먼저 해 보기'는 이미 화면에 있다
    const sent = await fetch("/api/helper/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId, text: data.stuck.chief, channel, ...(input.photo ? { images: [input.photo] } : {}) }) }).catch(() => null);
    if (!sent?.ok) setError("대장에게 못 보냈어요. 채팅으로 물어봐 주세요.");
  }, [post, projectId, channel, onAsk]);

  return { view, busy, error, reload: load, next, later, stuck, unstuck, restore, way };
}
