"use client";
import { useEffect, useRef, useState } from "react";
import { pickVoice, VoiceTalk, type Mouth, type Recognizer, type VoiceView } from "../lib/voice-talk";

// 브라우저의 듣기·읽기를 lib/voice-talk.ts에 잇는다.
type Maker = new () => Recognizer;
const maker = (): Maker | null => { if (typeof window === "undefined") return null; const w = window as unknown as { SpeechRecognition?: Maker; webkitSpeechRecognition?: Maker }; return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null; };

function browserMouth(): Mouth {
  const synth = window.speechSynthesis; let hold: SpeechSynthesisUtterance | null = null; let guard: ReturnType<typeof setTimeout> | undefined;
  return {
    say(text, done) {
      const u = new SpeechSynthesisUtterance(text); hold = u; // 붙들어 두지 않으면 크롬이 다 읽었다는 소식을 버린다
      const voice = pickVoice(synth.getVoices()); if (voice) u.voice = voice;
      u.lang = "ko-KR"; u.rate = 1.05;
      let ended = false; const end = () => { if (ended) return; ended = true; clearTimeout(guard); if (hold === u) hold = null; done(); };
      u.onend = end; u.onerror = end;
      clearTimeout(guard); guard = setTimeout(() => { if (hold === u) synth.cancel(); end(); }, 6000 + text.length * 400); // 소식이 안 오는 브라우저에서 멈춰 있지 않게
      synth.resume(); synth.speak(u);
    },
    stop() { hold = null; clearTimeout(guard); synth.cancel(); }
  };
}

export function useVoice(on: { heard: (text: string) => void; draft: (text: string) => void }) {
  const [canHear, setCanHear] = useState(false); const [canTalk, setCanTalk] = useState(false);
  const [view, setView] = useState<VoiceView>({ mode: "off", state: "off", heard: "", muted: false, error: null });
  const latest = useRef(on); latest.current = on;
  const talk = useRef<VoiceTalk | null>(null);
  useEffect(() => {
    const Rec = maker(); if (!Rec) return;
    const speaks = "speechSynthesis" in window; if (speaks) window.speechSynthesis.getVoices(); // 목소리 목록은 한 번 부른 뒤에 채워진다
    const mouth: Mouth = speaks ? browserMouth() : { say: (_, done) => done(), stop: () => {} };
    const voice = new VoiceTalk({ make: () => new Rec(), mouth, bargeIn: !window.matchMedia("(pointer: coarse)").matches, onView: setView, onHeard: (t) => latest.current.heard(t), onDraft: (t) => latest.current.draft(t) });
    talk.current = voice; setCanHear(true); setCanTalk(speaks);
    return () => { voice.stop(); talk.current = null; };
  }, []);
  // 음성 대화 동안 휴대폰 화면이 꺼지면 듣기도 끊긴다
  useEffect(() => {
    if (view.mode !== "talk" || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null, over = false;
    const hold = () => { if (!document.hidden) void navigator.wakeLock.request("screen").then((l) => { if (over) void l.release(); else lock = l; }).catch(() => {}); };
    hold(); document.addEventListener("visibilitychange", hold);
    return () => { over = true; document.removeEventListener("visibilitychange", hold); void lock?.release().catch(() => {}); };
  }, [view.mode]);
  return { canHear, canTalk, view, talk };
}
