"use client";
import { useState } from "react";
import type { LocalProject } from "../lib/project-types";

// 사람이 직접 하는 자리(QA·문제·완성)에서 쓰는 요청. 돌아온 프로젝트를 화면에 반영하고,
// 서버가 거절하면 그 말을 그대로 이 자리에 보여 준다(아래 입력창의 오류 줄까지 내려가지 않게).
export function usePersonPost(projectId: string, onProject: (project: LocalProject) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function post(path: "qa" | "release", body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    if (busy) return null;
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/projects/${projectId}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (r.status === 401) { window.location.assign("/login"); return null; }
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.error ?? "반영하지 못했어요. 잠시 뒤 다시 해 주세요.");
      if (b.project) onProject(b.project as LocalProject);
      return b;
    } catch (e) {
      setError(e instanceof Error ? e.message : "반영하지 못했어요.");
      return null;
    } finally { setBusy(false); }
  }
  return { post, busy, error, setError };
}

/** 어느 화면에서든 "문제 적기" 창을 연다. 창은 project-workspace에 하나만 있다(issue-dialog.tsx) */
export type IssueContext = { itemId?: string | null; step?: number | null };
export const ISSUE_EVENT = "forge:report-issue";
export function openIssue(context: IssueContext = {}) {
  window.dispatchEvent(new CustomEvent<IssueContext>(ISSUE_EVENT, { detail: context }));
}

/** QA 탭을 연다(채팅 쪽 띠에서 누를 때). project-workspace가 받아 작업대를 연다 */
export const OPEN_QA_EVENT = "forge:open-qa";
/** 열자마자 보여 줄 버전. QA 탭이 아직 안 그려졌을 수 있어서 이벤트와 함께 여기에도 둔다 */
export const qaRequest: { version: number | null } = { version: null };
export function openQa(version?: number) {
  qaRequest.version = version ?? null;
  window.dispatchEvent(new CustomEvent<{ version?: number }>(OPEN_QA_EVENT, { detail: { version } }));
}

/** 화면의 다른 곳(필기 쪽 등)에서 만든 그림을 대화 입력칸의 사진 첨부로 넘긴다. 입력칸(helper-composer)이 받으면 accept를 부른다 */
export type AttachPhotoDetail = { name: string; dataUrl: string; accept?: () => void };
export const ATTACH_PHOTO_EVENT = "forge:attach-photo";
/** 입력칸이 받았으면 true. 입력칸이 없는 화면(커넥터만 쓰는 경우)이면 false */
export function attachPhotoToChat(name: string, dataUrl: string): boolean {
  let taken = false;
  window.dispatchEvent(new CustomEvent<AttachPhotoDetail>(ATTACH_PHOTO_EVENT, { detail: { name, dataUrl, accept: () => { taken = true; } } }));
  return taken;
}
