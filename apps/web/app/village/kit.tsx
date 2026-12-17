"use client";
import { createContext, useContext, useState, type CSSProperties, type ReactNode } from "react";
import sprites from "../../lib/village/sprites.json";
import { REASON_LABEL, REPORT_REASONS, type Author, type PublicProfile, type ReportReason } from "../../lib/village/types";

// 마을 화면이 같이 쓰는 작은 것들: 서버 부르기, 다인이 그린 달그락·조 스프라이트, 이름표, 신고.

export class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }
export async function api<T>(path: string, init?: { method?: string; body?: unknown; raw?: Blob }): Promise<T> {
  const response = await fetch(path, {
    method: init?.method ?? (init?.body !== undefined || init?.raw ? "POST" : "GET"), cache: "no-store",
    headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init?.raw ?? (init?.body !== undefined ? JSON.stringify(init.body) : undefined)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError((data as { error?: string }).error ?? "잠시 뒤에 다시 해 주세요.", response.status);
  return data as T;
}
export const messageOf = (error: unknown) => error instanceof Error ? error.message : "잠시 뒤에 다시 해 주세요.";

export type Me = { profile: PublicProfile | null; blocked: boolean; suggestedName: string };
export const MeContext = createContext<{ me: Me; reload: () => Promise<void> } | null>(null);
export function useMe() { const value = useContext(MeContext); if (!value) throw new Error("마을 밖에서는 쓸 수 없어요."); return value; }

export type Motion = keyof typeof sprites;
/**
 * 다인이 그린 스프라이트(가로 한 줄 스트립)를 CSS steps로 돌린다. 그림은 고치지 않는다.
 * once면 한 번만 재생하고 마지막 프레임에 멈춘다(잠들기). still이면 첫 프레임 한 장만.
 * 움직임을 줄이기로 한 사람에게는 첫 프레임만 보인다(village.css).
 */
export function Sprite({ motion, size = 96, once = false, still = false, flip = false, label, className }: { motion: Motion; size?: number; once?: boolean; still?: boolean; flip?: boolean; label?: string; className?: string }) {
  const info = sprites[motion];
  const style = { width: size, height: size, backgroundImage: `url(/village/sprites/${motion}${still ? "-still" : ""}.webp)`, backgroundSize: still ? "100% 100%" : `${info.frames * 100}% 100%`, animationDuration: `${info.ms}ms`, animationTimingFunction: `steps(${info.frames}, jump-none)`, animationIterationCount: once ? 1 : "infinite", transform: flip ? "scaleX(-1)" : undefined } as CSSProperties;
  return <span className={`v-sprite${still ? " is-still" : ""}${className ? ` ${className}` : ""}`} style={style} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

export function Name({ author, link = true }: { author: Author; link?: boolean }) {
  const inner = <>{author.nickname}{author.role === "vendor" && <em className="v-vendor" title="운영자가 확인한 보드·부품사예요">{author.vendorName ?? "부품사"}</em>}</>;
  return link && author.id ? <a className="v-name" href={`/village/u/${author.id}`}>{inner}</a> : <span className="v-name">{inner}</span>;
}

export function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "방금";
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}일 전`;
  const d = new Date(iso);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
}

/** 신고: 사유를 고르면 보낸다. 누가 신고했는지는 글쓴이에게 보이지 않는다 */
export function ReportButton({ target, targetId, onHidden }: { target: "post" | "comment" | "wish"; targetId: string; onHidden?: () => void }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"idle" | "sent" | string>("idle");
  async function send(reason: ReportReason) {
    try { const out = await api<{ hidden: boolean }>("/api/village/report", { body: { target, targetId, reason } }); setState("sent"); setOpen(false); if (out.hidden) onHidden?.(); }
    catch (error) { setState(messageOf(error)); }
  }
  if (state === "sent") return <span className="v-quiet">신고를 받았어요. 운영자가 확인할게요.</span>;
  return <span className="v-report">
    <button type="button" className="v-text" aria-expanded={open} onClick={() => setOpen((v) => !v)}>신고</button>
    {open && <span className="v-report-menu" role="group" aria-label="신고 사유">{REPORT_REASONS.map((r) => <button type="button" key={r} onClick={() => send(r)}>{REASON_LABEL[r]}</button>)}</span>}
    {state !== "idle" && <span className="v-error" role="alert">{state}</span>}
  </span>;
}

export function Empty({ motion = "dalgrak-point", title, children }: { motion?: Motion; title: string; children?: ReactNode }) {
  return <div className="v-empty"><Sprite motion={motion} size={112} /><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}

/** 글 속의 주소를 누를 수 있게. https만 잇는다 */
export function Linked({ text }: { text: string }) {
  const parts = text.split(/(https:\/\/[^\s<>"']+)/g);
  return <>{parts.map((part, i) => i % 2 ? <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow">{part}</a> : part)}</>;
}

/** 사진을 올리기 전에 줄인다(긴 변 1600px, WebP). 다시 그리는 과정에서 사진 속 위치 정보가 빠진다 */
export async function shrinkImage(file: File, maxBytes: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  let side = 1600; let quality = 0.82;
  for (let attempt = 0; attempt < 6; attempt++) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality)) ?? await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= maxBytes) return blob;
    side = Math.round(side * 0.8); quality = Math.max(0.6, quality - 0.06);
  }
  throw new Error("사진을 줄이지 못했어요. 다른 사진으로 해 주세요.");
}
