"use client";
import { useEffect, useState } from "react";

// 이 기기로 알림 받기. 달그락이 나에게 무언가를 넘기면(재 달라, 골라 달라, 승인해 달라) 휴대폰이 울린다.
// 아이폰은 사파리에서 '홈 화면에 추가'로 깐 뒤에만 알림을 받을 수 있다(애플의 규칙). 그때는 그 방법을 알려 준다.

type State = "loading" | "unsupported" | "ios-install" | "off" | "on" | "blocked" | "unavailable";
const bytes = (b64url: string) => Uint8Array.from(atob(b64url.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const b64url = (buffer: ArrayBuffer | null) => buffer ? btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : "";
const deviceLabel = () => { const ua = navigator.userAgent; return /iPhone|iPad/.test(ua) ? "아이폰·아이패드" : /Android/.test(ua) ? "안드로이드 폰" : /Mac/.test(ua) ? "맥" : /Windows/.test(ua) ? "윈도우 컴퓨터" : "이 기기"; };

export default function PushToggle({ compact = false }: { compact?: boolean }) {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [serverKey, setServerKey] = useState<string | null>(null);

  useEffect(() => { let alive = true; (async () => {
    const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    if (!supported) {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches;
      if (alive) setState(ios && !standalone ? "ios-install" : "unsupported");
      return;
    }
    const info = await fetch("/api/push", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).catch(() => null) as { available: boolean; publicKey: string | null } | null;
    if (!alive) return;
    if (!info?.available || !info.publicKey) { setState("unavailable"); return; }
    setServerKey(info.publicKey);
    if (Notification.permission === "denied") { setState("blocked"); return; }
    const registration = await navigator.serviceWorker.getRegistration("/");
    const sub = await registration?.pushManager.getSubscription();
    // 서버의 열쇠가 바뀌었으면 옛 구독으로는 알림이 오지 않는다. 꺼진 것으로 보고 다시 켜게 한다
    const same = sub && b64url(sub.options.applicationServerKey) === info.publicKey;
    if (alive) setState(sub && same && Notification.permission === "granted" ? "on" : "off");
  })().catch(() => alive && setState("unsupported")); return () => { alive = false; }; }, []);

  async function turnOn() {
    if (!serverKey) return;
    setBusy(true); setNote("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setState(permission === "denied" ? "blocked" : "off"); return; }
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const old = await registration.pushManager.getSubscription();
      if (old && b64url(old.options.applicationServerKey) !== serverKey) await old.unsubscribe();
      const sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(serverKey) });
      const json = sub.toJSON();
      const saved = await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "subscribe", subscription: { endpoint: json.endpoint, keys: json.keys }, label: deviceLabel() }) });
      if (!saved.ok) throw new Error((await saved.json().catch(() => ({})) as { error?: string }).error ?? "알림을 켜지 못했어요.");
      setState("on");
      const test = await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "test" }) }).then((r) => r.json()).catch(() => null) as { ok?: boolean } | null;
      setNote(test?.ok ? "확인 알림을 보냈어요." : "켜졌어요. 확인 알림은 보내지 못했어요.");
    } catch (error) { setNote(error instanceof Error ? error.message : "알림을 켜지 못했어요."); }
    finally { setBusy(false); }
  }
  async function turnOff() {
    setBusy(true); setNote("");
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const sub = await registration?.pushManager.getSubscription();
      if (sub) { await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "unsubscribe", endpoint: sub.endpoint }) }).catch(() => null); await sub.unsubscribe(); }
      setState("off");
    } finally { setBusy(false); }
  }

  if (state === "loading" || state === "unavailable") return null;
  if (compact && state === "on") return null;
  const text: Record<Exclude<State, "loading" | "unavailable">, string> = {
    on: "이 기기로 알림을 받고 있어요.",
    off: "달그락이 나를 기다릴 때 이 기기로 알려 드릴까요?",
    blocked: "이 브라우저에서 알림이 막혀 있어요. 주소창 옆의 자물쇠(사이트 설정)에서 알림을 허용해 주세요.",
    "ios-install": "아이폰에서는 사파리의 공유 단추 → ‘홈 화면에 추가’로 달그락을 깐 뒤, 그 아이콘으로 열면 알림을 켤 수 있어요.",
    unsupported: "이 브라우저는 알림을 받을 수 없어요."
  };
  if (compact && state === "unsupported") return null;
  return <div className={"push-toggle push-" + state}>
    <p>{text[state]}{note && <small> {note}</small>}</p>
    {state === "off" && <button type="button" className="primary" disabled={busy} onClick={() => void turnOn()}>알림 받기</button>}
    {state === "on" && <button type="button" disabled={busy} onClick={() => void turnOff()}>끄기</button>}
  </div>;
}
