"use client";
import { useState } from "react";
import { handheldAgent, setupOs } from "../lib/helper-setup";

// 터미널 안내(terminal-help.tsx)와 설치 마법사(setup-wizard.tsx)가 함께 쓰는 그림과 복사 줄.

export type Os = "windows" | "mac";
export const detect = (): Os => (typeof navigator !== "undefined" ? setupOs(navigator.platform || navigator.userAgent) : "windows");
/** 휴대폰·태블릿인가. 요즘 아이패드는 맥이라고 알려 오므로 손가락 수로 가른다 */
export const isHandheld = (): boolean => typeof navigator !== "undefined" && (handheldAgent(navigator.userAgent) || (/Mac/i.test(navigator.platform) && navigator.maxTouchPoints > 1));

export function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return <div className="copy-row"><code>{text}</code><button type="button" className="copy-button" onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>{copied ? "복사됨" : "복사"}</button></div>;
}

/** 검색해서 여는 모습 (그림) */
export function SearchPicture({ os }: { os: Os }) {
  const word = os === "windows" ? "cmd" : "터미널";
  const app = os === "windows" ? "명령 프롬프트" : "터미널";
  return <svg viewBox="0 0 360 150" role="img" aria-label={`${os === "windows" ? "시작 메뉴" : "Spotlight"}에서 ${word}을 검색한 모습 (그림)`} className="th-picture">
    <rect x="1" y="1" width="358" height="148" rx="12" fill="#f4f1ea" stroke="#232323" strokeWidth="2" />
    <rect x="18" y="16" width="324" height="30" rx="15" fill="#fff" stroke="#232323" strokeWidth="1.6" />
    <circle cx="36" cy="31" r="6" fill="none" stroke="#232323" strokeWidth="1.6" /><path d="M40.5 35.5l5 5" stroke="#232323" strokeWidth="1.6" strokeLinecap="round" />
    <text x="54" y="36" fontSize="14" fill="#232323">{word}</text>
    <rect x="18" y="58" width="324" height="40" rx="9" fill="#EDB69A" stroke="#232323" strokeWidth="1.6" />
    <rect x="28" y="66" width="24" height="24" rx="5" fill="#1f3a5f" /><text x="33" y="83" fontSize="12" fill="#fff" fontFamily="monospace">{">_"}</text>
    <text x="62" y="76" fontSize="13" fontWeight="700" fill="#232323">{app}</text><text x="62" y="91" fontSize="11" fill="#5a2e17">앱 · 이것을 눌러요</text>
    <rect x="18" y="106" width="324" height="30" rx="9" fill="#fff" stroke="#c9c2b4" strokeWidth="1.2" /><text x="62" y="126" fontSize="12" fill="#8a8478">{os === "windows" ? "Windows PowerShell (이건 아니에요)" : "다른 검색 결과"}</text>
  </svg>;
}

/** 열린 창에 붙여넣는 모습 (그림) */
export function WindowPicture({ os, command }: { os: Os; command: string }) {
  const prompt = os === "windows" ? "C:\\Users\\나>" : "나@내컴퓨터 ~ %";
  return <svg viewBox="0 0 360 130" role="img" aria-label="터미널 창에 명령을 붙여넣은 모습 (그림)" className="th-picture">
    <rect x="1" y="1" width="358" height="128" rx="12" fill={os === "windows" ? "#12284a" : "#1f1f1f"} stroke="#232323" strokeWidth="2" />
    <rect x="1" y="1" width="358" height="24" rx="12" fill="#3a3a3a" /><rect x="1" y="14" width="358" height="11" fill="#3a3a3a" />
    <circle cx="16" cy="13" r="4" fill="#ed6a5e" /><circle cx="30" cy="13" r="4" fill="#f4bf4f" /><circle cx="44" cy="13" r="4" fill="#61c554" />
    <text x="14" y="50" fontSize="12" fill="#cfd6e4" fontFamily="monospace">{prompt}</text>
    <text x="14" y="72" fontSize="12" fill="#fff" fontFamily="monospace">{command.length > 44 ? command.slice(0, 44) + "…" : command}<tspan fill="#EDB69A"> ▌</tspan></text>
    <text x="14" y="104" fontSize="11" fill="#9DD2C8">여기에 붙여넣고 Enter</text>
  </svg>;
}
