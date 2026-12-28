import type { LocalProject } from "../../lib/project-types";
import { workflowFor } from "../../lib/workflow";
import type { BenchPhoto } from "./bench-view";

// 작업대 안의 질문도 채팅창과 같은 길(/api/helper/chat)로 보낸다. 누가 답할지(연결 앱·웹 안의 AI)는 서버가 정한다.
// HW 작업실이 열려 있으면 그 방으로, 아니면 대장 방으로 간다.
export async function askFromBench(project: LocalProject, text: string, photos: BenchPhoto[]): Promise<string> {
  const w = workflowFor(project);
  const channel = w.phase === "workshop" && w.activeAgents.includes("hw") ? "hw" : "main";
  const r = await fetch("/api/helper/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: project.id, text, channel, ...(photos.length ? { images: photos } : {}) }) });
  const b = await r.json().catch(() => ({}));
  if (!r.ok || !b.jobId) throw new Error(b.code === "offline" ? "달그락 연결 앱이 꺼져 있어요. 내 컴퓨터에서 연결 앱을 켜고 다시 보내 주세요." : b.error ?? "지금은 보내지 못했어요. 잠시 뒤 다시 보내 주세요.");
  let from = 0, shown = "";
  for (let misses = 0, turns = 0; turns < 600; turns++) {
    const res = await fetch(`/api/helper/jobs/${b.jobId}?from=${from}`, { cache: "no-store" }).catch(() => null);
    if (!res?.ok) { if (++misses > 5 || res?.status === 404) throw new Error("답변을 이어 받지 못했어요. 작업실 대화에서 확인해 주세요."); await new Promise((x) => setTimeout(x, 1500)); continue; }
    misses = 0;
    const body = await res.json() as { events: Array<{ type: string; text?: string; message?: string }>; next: number; finished: boolean };
    from = body.next;
    for (const e of body.events) {
      if (e.type === "delta") shown += e.text ?? "";
      else if (e.type === "error") throw new Error(e.message ?? "답변을 받지 못했어요.");
      else if (e.type === "done") return e.text || shown || "기록했어요. 작업실 대화에서 답을 확인해 주세요.";
    }
    if (body.finished) break;
  }
  return shown || "기록했어요. 작업실 대화에서 답을 확인해 주세요.";
}
