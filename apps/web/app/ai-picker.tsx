"use client";
import { useEffect, useState } from "react";
import { AI_CHOICES, nextAi, type AiKey, type AiStates } from "../lib/helper-setup";
import { control, type HelperPlace } from "./helper-computer";

// 설치 마법사의 'AI 고르기'. ChatGPT와 Claude 가운데 쓸 것을 1개 이상 고르면, 고른 차례대로 하나씩 로그인 화면을 연다.
// 로그인 화면은 연결 앱이 깔린 컴퓨터의 브라우저에 뜨고, 됐는지는 연결 앱이 알린 상태(computer.ais)로만 안다.
// 하나라도 연결되면 언제든 끝낼 수 있다.

const WISH = { chatgpt: "login_chatgpt", claude: "login_claude" } as const;
/** 로그인이 이만큼 안 끝나면 막힌 것으로 보고 도움말을 펼친다 */
const STUCK_MS = 90_000;

export default function AiPicker({ status, ais, onDone }: { status: HelperPlace; ais: AiStates; onDone: () => void }) {
  const [picked, setPicked] = useState<AiKey[]>([]);
  const [skipped, setSkipped] = useState<AiKey[]>([]);
  const [going, setGoing] = useState(false);
  const [asked, setAsked] = useState<AiKey | null>(null);
  const [error, setError] = useState("");
  const [stuck, setStuck] = useState(false);
  const any = ais.chatgpt === "ok" || ais.claude === "ok";
  const now = going ? nextAi(picked, ais, skipped) : null;

  const open = async (key: AiKey) => { setAsked(key); setError(""); const problem = await control({ do: "wish", kind: WISH[key] }); if (problem) setError(problem); };
  // 앞의 것이 연결되면 다음 것을 저절로 연다. 고른 것이 모두 끝나면 마법사도 끝난다
  useEffect(() => {
    if (!going) return;
    if (now) { if (asked !== now) void open(now); return; }
    if (any) onDone(); else { setGoing(false); setAsked(null); setSkipped([]); }
  }, [going, now]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setStuck(false); if (!now) return; const timer = setTimeout(() => setStuck(true), STUCK_MS); return () => clearTimeout(timer); }, [now]);

  const flip = (key: AiKey) => setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : AI_CHOICES.map((c) => c.key).filter((k) => k === key || p.includes(k))));
  const state = (key: AiKey) => ais[key] === "ok" ? "연결됨" : ais[key] === "installing" ? "설치 중" : key === now ? "로그인 중" : going && picked.includes(key) && !skipped.includes(key) ? "다음" : "";
  const label = AI_CHOICES.find((c) => c.key === now)?.name;
  const failed = now === "claude" && ais.claude === "failed", installing = now === "claude" && ais.claude === "installing";

  return <>
    <p>{going ? "고른 AI에 하나씩 로그인해요." : "쓸 AI를 1개 이상 골라요. 둘 다 골라도 돼요."}</p>
    <div className="sw-ais" role="group" aria-label="쓸 AI">{AI_CHOICES.map((c) => <label key={c.key} className={`sw-ai${ais[c.key] === "ok" ? " is-ok" : ""}${c.key === now ? " is-now" : ""}`} data-ai={c.key} data-state={ais[c.key]}>
      <input type="checkbox" checked={ais[c.key] === "ok" || picked.includes(c.key)} disabled={going || ais[c.key] === "ok"} onChange={() => flip(c.key)} />
      <span><b>{c.name}</b><small>{c.plan}</small></span>
      {state(c.key) && <em>{state(c.key)}</em>}
    </label>)}</div>
    {now && !failed && <div className="sw-now" role="status">
      <p className="sw-wait"><i aria-hidden="true" />{installing ? "Claude를 설치하고 있어요. 몇 분 걸려요." : <span>{status.computer?.name ? <><b>{status.computer.name}</b>의 </> : ""}브라우저에서 {label}에 로그인해요.</span>}</p>
      {!installing && <p>{now === "chatgpt" ? "‘ChatGPT 요금제 사용’을 묻는 화면에서 허용을 눌러요." : "‘승인’을 누르면 이 화면이 저절로 넘어가요."}</p>}
    </div>}
    {failed && <p role="alert" className="helper-problem">Claude를 설치하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.</p>}
    {error && <p role="alert" className="helper-problem">{error}</p>}
    <div className="sw-row">
      {!going && picked.some((k) => ais[k] !== "ok") && <button type="button" className="primary" onClick={() => { setSkipped([]); setAsked(null); setGoing(true); }}>로그인 시작</button>}
      {!going && !picked.some((k) => ais[k] !== "ok") && !any && <button type="button" className="primary" disabled>로그인 시작</button>}
      {now && !installing && <button type="button" className={failed || error ? "primary" : ""} onClick={() => void open(now)}>{failed ? "다시 설치" : "로그인 화면 다시 열기"}</button>}
      {now && !installing && <button type="button" className="sw-back" onClick={() => setSkipped((s) => [...s, now])}>건너뛰기</button>}
      {any && <button type="button" className={now || picked.some((k) => ais[k] !== "ok") ? "sw-back" : "primary"} onClick={onDone}>끝내기</button>}
    </div>
    <details className="sw-help" key={String(stuck)} open={stuck}><summary>잘 안 돼요</summary><ul>
      <li><b>로그인 화면이 안 보여요.</b> 연결 앱을 설치한 컴퓨터의 브라우저에 열려요. 닫았다면 ‘로그인 화면 다시 열기’를 눌러요.</li>
      <li><b>유료 요금제가 없어요.</b> 다른 AI를 골라 주세요. 둘 다 없으면 <b>내 계정 → AI 연결</b>에서 달그락 AI를 쓸 수 있어요.</li>
      <li><b>로그인했는데 안 넘어가요.</b> 1분쯤 걸릴 수 있어요.</li>
      <li><b>Claude가 코드를 보여 줘요.</b> ‘로그인 화면 다시 열기’를 누르면 작은 창이 함께 떠요. 그 창에 코드를 붙여넣고 <kbd>Enter</kbd>를 눌러요.</li>
    </ul></details>
  </>;
}
