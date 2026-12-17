"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { LIMITS, MOODS, MOOD_LABEL, ROOM_SEATS, SEAT_BEAT_MS, type Mood, type PublicSeat } from "../../lib/village/types";
import { Name, Sprite, api, messageOf, type Motion } from "./kit";

// 작업실: 각자 자기 작업을 하는 공간. 지금 무엇을 하는지 한 줄과 상태만 보인다. 대화·음성은 없고, 응원만 보낼 수 있다.
// 실시간 서버 없이 20초마다 둘러보고, 앉아 있는 동안 45초마다 기척을 보낸다.
const LOOK_MS = 20_000;
const MOTION: Record<Mood, Motion> = { work: "dalgrak-wiggle", stuck: "dalgrak-squint", rest: "dalgrak-sleep", help: "dalgrak-wave" };
const since = (iso: string) => { const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000)); return m < 1 ? "방금 앉음" : m < 60 ? `${m}분째` : `${Math.floor(m / 60)}시간 ${m % 60}분째`; };
const cheered = (s: PublicSeat) => Boolean(s.cheerAt && Date.now() - new Date(s.cheerAt).getTime() < LOOK_MS + 5000);

export default function Room() {
  const [seats, setSeats] = useState<PublicSeat[] | null>(null);
  const [error, setError] = useState("");
  const [doing, setDoing] = useState(""); const [mood, setMood] = useState<Mood>("work");
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const mine = seats?.find((s) => s.mine) ?? null;
  const seated = useRef(false); seated.current = Boolean(mine);

  const post = useCallback(async (body: unknown) => { try { setSeats((await api<{ seats: PublicSeat[] }>("/api/village/room", { body })).seats); setError(""); return true; } catch (e) { setError(messageOf(e)); return false; } }, []);
  const look = useCallback(async () => { try { setSeats((await api<{ seats: PublicSeat[] }>("/api/village/room")).seats); } catch (e) { setError(messageOf(e)); } }, []);
  useEffect(() => {
    void look();
    const lookTimer = setInterval(() => { if (!document.hidden) void look(); }, LOOK_MS);
    const beatTimer = setInterval(() => { if (seated.current) void post({ act: "beat" }); }, SEAT_BEAT_MS);
    // 창을 닫으면 자리를 비운다(못 보내도 기척이 끊기면 저절로 비워진다)
    const bye = () => { if (seated.current) void fetch("/api/village/room", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ act: "leave" }) }); };
    window.addEventListener("pagehide", bye);
    return () => { clearInterval(lookTimer); clearInterval(beatTimer); window.removeEventListener("pagehide", bye); };
  }, [look, post]);
  useEffect(() => { if (mine) { setDoing(mine.doing); setMood(mine.mood); } }, [mine?.id, mine?.doing, mine?.mood]); // eslint-disable-line react-hooks/exhaustive-deps

  const sit = (seat?: number) => post({ act: "sit", seat: { doing, mood, ...(seat === undefined ? {} : { seat }) } });
  function submit(event: FormEvent) { event.preventDefault(); void sit(mine?.seat); }
  async function cheer(id: string) { if (await post({ act: "cheer", to: id })) { setSent((s) => ({ ...s, [id]: true })); setTimeout(() => setSent((s) => ({ ...s, [id]: false })), 4000); } }
  const bySeat = new Map((seats ?? []).map((s) => [s.seat, s]));
  // 빈 책상만 길게 늘어서지 않게: 앉은 사람이 있는 줄까지, 적어도 두 줄을 보여 준다(자리는 모두 24개)
  const shownSeats = Math.min(ROOM_SEATS, Math.max(12, Math.ceil((Math.max(-1, ...(seats ?? []).map((s) => s.seat)) + 2) / 6) * 6));

  return <div className="v-col v-room">
    <header className="v-head">
      <div><h1>작업실</h1><p>각자 자기 것을 만드는 곳이에요. 말을 걸지 않아도 돼요. 옆에 누가 무엇을 하고 있는지만 보여요.</p></div>
      <p className="v-room-count">{seats ? <><b>{seats.length}</b>명이 작업 중</> : " "}</p>
    </header>
    <form className="v-card v-desk" onSubmit={submit}>
      <Sprite motion={mine ? MOTION[mood] : "dalgrak-idle"} size={88} once={mine !== null && mood === "rest"} key={mine ? mood : "none"} />
      <div className="v-desk-fields">
        <label>지금 하는 일 한 줄<input value={doing} onChange={(e) => setDoing(e.target.value)} maxLength={LIMITS.doing} placeholder="예: 로드셀 납땜, ESP32 와이파이 붙이는 중" /></label>
        <div className="v-seg is-small" role="radiogroup" aria-label="지금 상태">{MOODS.map((m) => <button type="button" key={m} role="radio" aria-checked={mood === m} onClick={() => { setMood(m); if (mine) void post({ act: "sit", seat: { doing, mood: m, seat: mine.seat } }); }}>{MOOD_LABEL[m]}</button>)}</div>
      </div>
      <div className="v-desk-go">
        {mine ? <><button className="v-btn is-small">한 줄 바꾸기</button><button type="button" className="v-btn is-ghost is-small" onClick={() => post({ act: "leave" })}>자리 비우기</button><small className="v-quiet">{since(mine.since)}{mine.cheers > 0 && ` · 응원 ${mine.cheers}번 받았어요`}</small></>
          : <><button className="v-btn">자리에 앉기</button><small className="v-quiet">이 화면을 닫으면 자리가 비워져요.</small></>}
      </div>
    </form>
    {error && <p className="v-error" role="alert">{error}</p>}
    <ul className="v-seats" aria-label="작업실 자리">
      {Array.from({ length: shownSeats }, (_, i) => {
        const s = bySeat.get(i);
        if (!s) return <li key={i} className="v-seat is-empty">{!mine && seats ? <button type="button" onClick={() => sit(i)} aria-label={`${i + 1}번 자리에 앉기`}>빈 자리</button> : <span aria-hidden>·</span>}</li>;
        const jump = cheered(s);
        return <li key={i} className={`v-seat is-${s.mood}${s.mine ? " is-mine" : ""}`}>
          {jump && <span className="v-cheer" aria-hidden>응원!</span>}
          <Sprite motion={jump ? "dalgrak-jump" : MOTION[s.mood]} size={84} once={!jump && s.mood === "rest"} flip={i % 2 === 1} key={`${s.mood}${jump}`} />
          <Name author={s.author} />
          <span className="v-seat-doing">{s.doing || MOOD_LABEL[s.mood]}</span>
          <span className="v-seat-meta"><i className={`v-mood is-${s.mood}`}>{MOOD_LABEL[s.mood]}</i>{since(s.since)}</span>
          {!s.mine && <button type="button" className="v-text" disabled={sent[s.id]} onClick={() => cheer(s.id)}>{sent[s.id] ? "응원을 보냈어요" : s.mood === "stuck" ? "힘내요 보내기" : "응원 보내기"}</button>}
        </li>;
      })}
    </ul>
    <p className="v-quiet v-room-note">막혔을 때는 ‘막혔어요’로 바꿔 두세요. 도와줄 수 있는 사람이 광장이나 내 글의 댓글로 찾아올 수 있어요. 작업실 안에서는 대화하지 않아요.</p>
  </div>;
}
