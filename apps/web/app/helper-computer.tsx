"use client";
import { useEffect, useState } from "react";
import type { WishKind } from "../lib/helper-home";
import type { AiStates } from "../lib/helper-setup";
import { codingLine } from "./helper-work";
import { HELPER_CHANGED_EVENT, rememberStart } from "./helper-power";

// 답하는 컴퓨터의 이름과, 그 컴퓨터의 설정을 화면에서 바꾸는 단추들.
// 단추는 연결 앱에 '부탁'을 올릴 뿐이고(app/api/helper/control), 코딩 권한은 허락 카드(helper-asks.tsx)가 한 번 더 묻는다.

export type ComputerView = { key: string; name: string; version: string | null; online: boolean; current: boolean; /** 화면의 부탁을 아는 연결 앱(0.7.0부터) */ home: boolean; autostart: boolean | null; ai: "ok" | "login" | "missing" | null; /** AI마다의 상태(0.9.0부터) */ ais?: AiStates | null; installed: boolean | null };
/** /api/helper/status 가운데 이 화면이 쓰는 것 */
export type HelperPlace = { online: boolean; coding?: "on" | "off" | "ask" | null; link?: string | null; computer?: ComputerView | null; computers?: ComputerView[]; chosen?: string | null; takeover?: { from: string; to: string } | null; updated?: { from: string; to: string } | null };

export async function control(body: { do: "choose"; key: string | null } | { do: "dismiss" } | { do: "wish"; kind: WishKind; key?: string }): Promise<string | null> {
  const r = await fetch("/api/helper/control", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  window.dispatchEvent(new Event(HELPER_CHANGED_EVENT));
  if (r?.ok) return null;
  return (await r?.json().catch(() => null))?.error ?? "전하지 못했어요. 다시 눌러 주세요.";
}

/** 누른 뒤 바뀔 때까지의 '전하는 중'. watch가 바뀌면 끝나고, 오래 그대로면 다시 누를 수 있게 푼다 */
function useWish(watch: unknown) {
  const [sent, setSent] = useState<WishKind | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { setSent(null); }, [watch]);
  useEffect(() => {
    if (!sent) return;
    // 바뀐 것을 빨리 보이게, 기다리는 동안만 자주 읽는다
    const look = setInterval(() => window.dispatchEvent(new Event(HELPER_CHANGED_EVENT)), 2500);
    const end = setTimeout(() => setSent(null), sent === "coding_on" ? 120_000 : 30_000);
    return () => { clearInterval(look); clearTimeout(end); };
  }, [sent]);
  const wish = async (kind: WishKind, key?: string) => { setError(""); setSent(kind); const problem = await control({ do: "wish", kind, key }); if (problem) { setSent(null); setError(problem); } };
  return { sent, error, wish };
}

/** 쓰던 컴퓨터가 꺼져 다른 컴퓨터가 이어받았다. 접지 않는다: 모르고 지나가면 버전과 권한이 저절로 바뀐 줄 안다 */
export function TakeoverNote({ status }: { status: HelperPlace }) {
  if (!status.takeover || !status.online) return null;
  return <p className="helper-takeover" role="status"><span><b>{status.takeover.from}</b> 꺼짐 → 지금은 <b>{status.takeover.to}</b>에서 답해요.</span><button type="button" onClick={() => void control({ do: "dismiss" })}>확인</button></p>;
}

/** 답하는 컴퓨터의 이름. 여러 대가 켜져 있으면 고른다 */
export function ComputerPick({ status }: { status: HelperPlace }) {
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const all = status.computers ?? [], now = status.computer;
  if (!now) return null;
  if (all.filter((c) => c.online).length < 2) return <span className="helper-computer" title="지금 답하는 컴퓨터예요.">{now.name}</span>;
  const pick = async (key: string | null) => { setPicking(true); setError((await control({ do: "choose", key })) ?? ""); setPicking(false); };
  return <>
    <select className="helper-computer" aria-label="답하는 컴퓨터" title="고르지 않으면 가장 나중에 켠 컴퓨터가 답해요." value={now.key} disabled={picking} onChange={(e) => void pick(e.target.value === "auto" ? null : e.target.value)}>
      {all.map((c) => <option key={c.key} value={c.key} disabled={!c.online}>{c.name}{all.some((o) => o.key !== c.key && o.name === c.name) && c.version ? ` ${c.version}` : ""}{c.online ? "" : " (꺼짐)"}</option>)}
      {status.chosen && <option value="auto">자동 (나중에 켠 컴퓨터)</option>}
    </select>
    {error && <small role="alert" className="helper-problem">{error}</small>}
  </>;
}

/** 코딩 권한 한 줄. 켜기는 허락 카드가 뜨고, 거기서 허락해야 켜진다 */
export function CodingSwitch({ status, onSetup }: { status: HelperPlace; onSetup: () => void }) {
  const { sent, error, wish } = useWish(status.coding);
  const c = codingLine(status.coding), on = status.coding === "on";
  return <p className={`helper-coding coding-${status.coding ?? "unknown"}`}>코딩 권한 <b>{c.label}</b> <span>· {c.tail}</span>{" "}
    {status.computer?.home
      ? <button type="button" className="helper-mini" disabled={!!sent} onClick={() => void wish(on ? "coding_off" : "coding_on")}>{sent === "coding_on" ? "묻는 중…" : sent ? "끄는 중…" : on ? "끄기" : "켜기"}</button>
      : !on && <button type="button" className="helper-mini" title="옛 연결 앱은 화면에서 켤 수 없어요." onClick={onSetup}>다시 설치</button>}
    {error && <small role="alert" className="helper-problem"> {error}</small>}</p>;
}

/** 그 컴퓨터에 AI가 없거나 로그인이 풀렸다. 로그인 화면은 그 컴퓨터의 브라우저에 열린다 */
export function AiLogin({ status, onSetup }: { status: HelperPlace; onSetup: () => void }) {
  const { sent, error, wish } = useWish(status.link);
  const computer = status.computer;
  if (!status.online || status.link !== "login" || !computer?.home) return null;
  // 새 연결 앱: 고르기와 로그인을 마법사의 'AI 고르기'가 한다
  if (computer.ais) return <div className="helper-login" role="status"><span><b>{computer.name}</b>에 연결된 AI가 없어요.</span><button type="button" onClick={onSetup}>AI 연결</button></div>;
  const missing = computer.ai === "missing";
  return <div className="helper-login" role="status">
    <span>{sent ? <><b>{computer.name}</b>의 브라우저에서 로그인해 주세요.</> : missing ? <><b>{computer.name}</b>에 AI가 없어요.</> : <><b>{computer.name}</b>의 AI 로그인이 필요해요.</>}</span>
    {missing ? <button type="button" onClick={onSetup}>Claude 설치</button> : <button type="button" disabled={!!sent} onClick={() => void wish("login_claude")}>Claude 로그인</button>}
    <button type="button" disabled={!!sent} onClick={() => void wish("login_chatgpt")}>ChatGPT 로그인</button>
    {error && <small role="alert" className="helper-problem">{error}</small>}
  </div>;
}

/** 컴퓨터를 켤 때 함께 켜기. 저절로 켜 두지 않고 사람이 고른다 */
export function AutostartChoice({ status }: { status: HelperPlace }) {
  const computer = status.computer;
  const { sent, error, wish } = useWish(computer?.autostart);
  if (!status.online || !computer?.home || computer.autostart === null) return null;
  return <label className="helper-autostart"><input type="checkbox" checked={sent ? sent === "autostart_on" : computer.autostart} disabled={!!sent} onChange={(e) => void wish(e.target.checked ? "autostart_on" : "autostart_off")} /><span>컴퓨터를 켤 때 함께 켜기<small>여럿이 쓰는 컴퓨터라면 꺼 두세요.</small>{error && <small role="alert" className="helper-problem">{error}</small>}</span></label>;
}

/** 연결 앱 끄기 */
export function StopButton({ status }: { status: HelperPlace }) {
  const { sent, error, wish } = useWish(status.online);
  if (!status.online || !status.computer?.home) return null;
  return <><button type="button" disabled={!!sent} onClick={() => { rememberStart(false); void wish("stop"); }}>{sent ? "끄는 중…" : "연결 앱 끄기"}</button>{error && <small role="alert" className="helper-problem">{error}</small>}</>;
}
