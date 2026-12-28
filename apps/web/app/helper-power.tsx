"use client";
import { useEffect, useRef, useState } from "react";
import { HELPER_URL, START_HINT_MS, canStartFromWeb } from "../lib/helper-setup";
import { isHandheld } from "./terminal-parts";

// 꺼진 연결 앱을 화면에서 켜는 단추. 터미널을 열지 않는다.
// 누르면 컴퓨터에 등록된 주소(dalgrak://)를 연다. 등록한 것은 "이미 깔린 연결 앱을 켜기"뿐이고 주소에 적힌 글은 읽지 않는다
// (dalgrak-helper의 SECURITY.md). 웹 페이지는 그 주소가 등록돼 있는지 알 수 없으므로, 서버에 인사가 왔는지만 보고
// 몇 초 안에 오지 않으면 바탕화면 바로가기와 설치를 알려 준다.

/** 다른 표시들이 바로 다시 읽게 알린다(입력창은 8초마다 읽는다) */
export const HELPER_CHANGED_EVENT = "dalgrak-helper-changed";

const HERE = "helper-starts-here", TRIED = "helper-start-tried";
/** 이 브라우저의 '켜기'로 켜졌다. 화면에서 끄면 잊는다: 일부러 끈 것을 다시 켜지 않는다 */
export function rememberStart(on: boolean) { try { if (on) localStorage.setItem(HERE, "1"); else localStorage.removeItem(HERE); } catch { /* 없어도 된다 */ } }
const startsHere = () => { try { return localStorage.getItem(HERE) === "1"; } catch { return false; } };
/** 창 하나에 한 번만 */
const firstTry = () => { try { if (sessionStorage.getItem(TRIED)) return false; sessionStorage.setItem(TRIED, "1"); return true; } catch { return false; } };

/** 숨은 iframe으로 연다. 화면을 옮기면, 등록이 없는 컴퓨터의 어떤 브라우저는 오류 화면을 띄워 쓰던 글이 사라진다 */
function openHelper() {
  const frame = document.createElement("iframe");
  frame.hidden = true; frame.src = HELPER_URL; frame.setAttribute("aria-hidden", "true");
  document.body.appendChild(frame);
  setTimeout(() => frame.remove(), 5000);
}

export default function HelperStart({ version = null, name = null, onSetup }: { /** 마지막으로 본 연결 앱의 버전. 옛것은 화면에서 켤 수 없다 */ version?: string | null; name?: string | null; onSetup?: () => void }) {
  const [step, setStep] = useState<"idle" | "starting" | "slow">("idle");
  const [handheld, setHandheld] = useState(false);
  const alive = useRef(true);
  const timers = useRef<{ look?: number; hint?: number }>({});
  const quit = () => { window.clearTimeout(timers.current.look); window.clearTimeout(timers.current.hint); };
  useEffect(() => { alive.current = true; setHandheld(isHandheld()); return () => { alive.current = false; quit(); }; }, []);

  function start() {
    quit(); setStep("starting"); openHelper();
    timers.current.hint = window.setTimeout(() => { if (alive.current) setStep("slow"); }, START_HINT_MS);
    const look = async () => {
      const s = await fetch("/api/helper/status", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!alive.current) return;
      if (s?.online) { rememberStart(true); quit(); setStep("idle"); window.dispatchEvent(new Event(HELPER_CHANGED_EVENT)); return; }
      timers.current.look = window.setTimeout(look, 1500);
    };
    timers.current.look = window.setTimeout(look, 1500);
  }

  // 이 브라우저에서 켜 본 적이 있으면(연결 앱이 이 컴퓨터에 있다) 화면을 열 때 누르지 않아도 한 번 켠다
  useEffect(() => { if (!isHandheld() && canStartFromWeb(version) && startsHere() && firstTry()) start(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 휴대폰에서는 컴퓨터를 켤 수 없다. 어느 컴퓨터인지만 말한다
  if (handheld) return <span className="link-fix">{name ? `${name}에서 켜 주세요.` : "컴퓨터에서 켜 주세요."}</span>;
  if (!canStartFromWeb(version)) return onSetup ? <button type="button" onClick={onSetup}>다시 설치</button> : null;
  return <span className="helper-start" data-start={step}>
    <button type="button" onClick={start} disabled={step === "starting"}>{step === "starting" ? "켜는 중…" : step === "slow" ? "다시 켜기" : "켜기"}</button>
    {step === "starting" && <small role="status">브라우저가 물으면 ‘열기’를 눌러요.</small>}
    {step === "slow" && <small role="alert">안 켜지나요? 바탕화면의 <b>달그락 연결 앱</b>을 두 번 눌러요.{onSetup && <> 없으면 <button type="button" className="link-button" onClick={onSetup}>설치</button></>}</small>}
  </span>;
}
