"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { HELPER_INSTALL, SETUP_ABOUT, SETUP_FILE_NAME, SETUP_FILE_URL, SETUP_NAMES, SETUP_ORDER, SETUP_TITLES, STUCK_MS, advance, resumeAt, type SetupOs, type SetupStep } from "../lib/helper-setup";
import AiPicker from "./ai-picker";
import { AiLogin, AutostartChoice, type HelperPlace } from "./helper-computer";
import HelperStart, { HELPER_CHANGED_EVENT } from "./helper-power";
import { OpenFile, OpenFileHelp, PasteLine, PasteLineHelp } from "./setup-parts";
import { CopyLine, detect, isHandheld } from "./terminal-parts";

// 연결 앱 설치 마법사. 한 화면에 할 일 하나만 보이고, 로그인과 연결은 서버를 보고 저절로 다음으로 넘어간다.
// 규칙은 lib/helper-setup.ts.

type Seen = { online: boolean; linkedAt: string | null; link?: string | null; version?: string | null; place: HelperPlace };
const MAIL = "1dyne.official@gmail.com";
const POLL_MS = 2500;

/** 달그락에 로그인까지 한 연결 앱이 이만큼 소식이 없으면 꺼진 것으로 보고 '켜기'를 보인다 */
const LATE_MS = 10_000;
function LateStart({ version }: { version?: string | null }) {
  const [late, setLate] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setLate(true), LATE_MS); return () => clearTimeout(timer); }, []);
  return late ? <div className="sw-again"><b>연결 앱이 꺼져 있나요?</b> <HelperStart version={version} /></div> : null;
}

export default function SetupWizard({ onClose, resume = false }: { onClose: () => void; /** 이미 설치한 사람: 받기가 아니라 남은 자리에서 연다 */ resume?: boolean }) {
  const [os, setOs] = useState<SetupOs>("windows");
  const [handheld, setHandheld] = useState(false);
  const [step, setStep] = useState<SetupStep>("get");
  const [seen, setSeen] = useState<Seen | null>(null);
  const [stuck, setStuck] = useState(false);
  const [copied, setCopied] = useState(false);
  // 마법사를 열었을 때의 로그인 시각. 이것과 달라지면 방금 로그인한 것이다
  const before = useRef<string | null | undefined>(undefined);
  // 켜져 있는 옛 연결 앱을 바꾸려고 열었으면 그 버전. 새 버전이 보일 때까지 '준비 끝'으로 넘어가지 않는다
  const replacing = useRef<string | null>(null);
  const placed = useRef(false);
  const card = useRef<HTMLElement>(null);

  useEffect(() => {
    setOs(detect()); setHandheld(isHandheld()); card.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let alive = true; let timer: ReturnType<typeof setTimeout>;
    const look = () => fetch("/api/helper/status", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((b) => {
      if (!alive || !b) return;
      const now: Seen = { online: !!b.online, linkedAt: b.linkedAt ?? null, link: b.link ?? null, version: b.version ?? null, place: b };
      if (before.current === undefined) { before.current = now.linkedAt; if (!resume && now.online && b.helperOutdated && !now.place.computer?.ais) replacing.current = now.version ?? null; }
      const state = { ...now, ais: now.place.computer?.online ? now.place.computer.ais ?? null : null };
      setSeen(now);
      if (resume && !placed.current) { placed.current = true; setStep(resumeAt(state)); return; }
      setStep((s) => advance(s, state, before.current ?? null, replacing.current));
    }).catch(() => {}).finally(() => { if (alive) timer = setTimeout(look, POLL_MS); });
    void look();
    const changed = () => { clearTimeout(timer); void look(); };
    window.addEventListener(HELPER_CHANGED_EVENT, changed);
    return () => { alive = false; clearTimeout(timer); window.removeEventListener(HELPER_CHANGED_EVENT, changed); };
  }, []);

  useEffect(() => {
    setStuck(false);
    if (!Number.isFinite(STUCK_MS[step])) return;
    const timer = setTimeout(() => setStuck(true), STUCK_MS[step]);
    return () => clearTimeout(timer);
  }, [step, os]);

  const win = os === "windows";
  const at = SETUP_ORDER.findIndex((s) => s === step);
  const back = at > 0 ? <button type="button" className="sw-back" onClick={() => setStep(SETUP_ORDER[at - 1])}>이전</button> : null;
  const waiting = (text: string) => <p className="sw-wait" role="status"><i aria-hidden="true" />{text}</p>;
  const help = (children: ReactNode) => <details className="sw-help" key={`${step}-${os}-${stuck}`} open={stuck}><summary>{stuck ? "잘 안 되나요? 이것을 확인해 보세요" : "잘 안 돼요"}</summary><ul>{children}<li>그래도 안 되면 화면을 사진으로 찍어 <a href={`mailto:${MAIL}`}>{MAIL}</a>으로 보내 주세요.</li></ul></details>;

  const frame = (children: ReactNode) => <div className="modal-backdrop" onClick={onClose}>
    <section ref={card} tabIndex={-1} className="profile-modal terminal-help setup-wizard" role="dialog" aria-modal="true" aria-label="내 AI 연결" onClick={(e) => e.stopPropagation()}>
      <header><h2>내 AI 연결</h2><button aria-label="닫기" onClick={onClose}>×</button></header>
      {children}
    </section>
  </div>;

  if (resume && !seen) return frame(<div className="sw-body">{waiting("연결을 확인하고 있어요.")}</div>);

  if (step === "done") return frame(<div className="sw-body">
    <h3>준비 끝</h3>
    <p>이제 이 화면에서 바로 대화할 수 있어요.</p>
    {seen && <AutostartChoice status={seen.place} />}
    <button type="button" className="primary sw-main" onClick={onClose}>대화 시작</button>
    <ul className="sw-notes">{win && <li>다음에는 바탕화면의 <b>달그락 대장간</b>을 두 번 눌러 열어요.</li>}<li>다음부터는 컴퓨터를 켜면 <b>저절로 이어져요</b>. 새 버전도 스스로 받아요.</li><li>위험할 수 있는 일은 하기 전에 이 화면에서 물어요.</li></ul>
  </div>);

  const ais = seen?.online ? seen.place.computer?.ais ?? null : null;
  if (handheld && !(step === "ai" && ais)) return frame(<div className="sw-body">
    <h3>컴퓨터에서 이어서 해 주세요</h3>
    <p>연결 앱은 컴퓨터에만 설치할 수 있어요. 컴퓨터에서 아래 주소를 열고 <b>같은 계정</b>으로 로그인한 뒤 설정 → 내 AI 연결 → ‘연결’을 눌러 주세요.</p>
    <CopyLine text={typeof window === "undefined" ? "" : window.location.origin} />
    {waiting("컴퓨터에서 켜지면 이 화면도 저절로 바뀌어요.")}
  </div>);

  return frame(<>
    <ol className="sw-dots" aria-label="진행 단계">{SETUP_ORDER.map((s, i) => <li key={s} className={i < at ? "is-done" : i === at ? "is-now" : ""} aria-current={i === at ? "step" : undefined}><i>{i < at ? "✓" : i + 1}</i><span>{SETUP_NAMES[s]}</span></li>)}</ol>
    <div className="sw-body">
      <h3>{SETUP_TITLES[os][step]}</h3>

      {step === "get" && <>
        {replacing.current && seen?.online ? <p className="sw-again"><b>{seen.place.computer?.name ?? "컴퓨터"}</b>의 연결 앱({seen.version})을 새것으로 바꿔요. <b>그 컴퓨터에서</b> 해 주세요. 켜져 있는 것은 알아서 꺼요.</p>
          : seen?.linkedAt && !seen.online && <div className="sw-again"><b>전에 설치한 적이 있어요.</b> <HelperStart version={seen.place.computer?.version} /></div>}
        {win ? <>
          <p>{SETUP_ABOUT}</p>
          <a className="sw-main sw-link" href={SETUP_FILE_URL} download={SETUP_FILE_NAME} onClick={() => setTimeout(() => setStep("run"), 400)}>설치 파일 받기</a>
        </> : <>
          <p>{SETUP_ABOUT} 아래 단추를 누르면 설치할 한 줄이 복사돼요.</p>
          <button type="button" className="primary sw-main" onClick={() => { void (navigator.clipboard?.writeText(HELPER_INSTALL.mac) ?? Promise.reject()).then(() => setCopied(true), () => setCopied(false)).finally(() => setStep("run")); }}>복사하고 다음으로</button>
        </>}
        <p className="sw-os">{win ? "맥을 쓰고 있나요?" : "윈도우를 쓰고 있나요?"} <button type="button" className="term-link" onClick={() => setOs(win ? "mac" : "windows")}>{win ? "맥 안내 보기" : "윈도우 안내 보기"}</button></p>
      </>}

      {step === "run" && (win ? <>
        <OpenFile />
        {waiting("설치가 끝나면 브라우저에 로그인 화면이 저절로 열려요.")}
        <div className="sw-row">{back}<button type="button" className="primary" onClick={() => setStep("login")}>로그인 화면이 열렸어요</button></div>
        {help(<>
          <OpenFileHelp />
        </>)}
      </> : <>
        <PasteLine copied={copied} />
        {waiting("1~2분 뒤 브라우저에 로그인 화면이 저절로 열려요.")}
        <div className="sw-row">{back}<button type="button" className="primary" onClick={() => setStep("login")}>로그인 화면이 열렸어요</button></div>
        {help(<>
          <PasteLineHelp />
        </>)}
      </>)}

      {step === "login" && <>
        <p>저절로 열린 달그락 화면에서 <b>허용</b>을 눌러요. 지금 이 화면과 <b>같은 계정</b>이어야 해요.</p>
        {waiting("허용하면 저절로 다음으로 넘어가요.")}
        <div className="sw-row">{back}</div>
        {help(<>
          <li><b>화면이 안 열려요.</b> 설치가 아직 끝나지 않았을 수 있어요. 1분쯤 기다려도 그대로면 설치 파일을 한 번 더 열어요.</li>
          <li><b>허용했는데 안 넘어가요.</b> 다른 달그락 계정으로 허용했을 수 있어요. 두 화면의 계정 이름이 같은지 확인해 주세요.</li>
          <li><b>시간이 지났다고 나와요.</b> 5분 안에 눌러야 해요. 컴퓨터에 뜬 창에서 <b>확인</b>을 누르면 다시 열려요.</li>
        </>)}
      </>}

      {step === "ai" && ais && seen && <AiPicker status={seen.place} ais={ais} onDone={() => setStep("done")} />}
      {step === "ai" && !ais && <>
        {seen?.place.computer?.home && seen.link === "login"
          ? <><p>달그락과 연결됐어요. 쓰는 AI를 골라 로그인해요.</p><AiLogin status={seen.place} onSetup={() => setStep("get")} /></>
          : !seen?.online ? <><p>달그락과 연결됐어요. 컴퓨터가 이어지면 쓸 AI를 골라요.</p><LateStart version={seen?.place.computer?.version} /></>
          : <p>달그락과 연결됐어요. 컴퓨터에 뜬 창에서 <b>예</b>를 누르고, 열리는 브라우저에서 <b>Claude</b>에 로그인해요.</p>}
        {waiting(seen?.online ? "로그인하면 저절로 넘어가요." : "컴퓨터와 잇고 있어요.")}
        {help(<>
          <li><b>창이 안 보여요.</b> 다른 창 뒤에 있을 수 있어요. 화면 아래 작업 표시줄(맥은 Dock)에서 <b>달그락 연결 앱</b> 창을 찾아 주세요.</li>
          <li><b>Claude 구독이 없어요.</b> 창에서 <b>아니요</b>를 누르면 ChatGPT 요금제로 연결할지 물어요. 둘 다 없으면 <b>내 계정 → AI 연결</b>에서 “웹에서 바로”를 골라 달그락 AI를 쓸 수 있어요.</li>
          <li><b>로그인했는데 안 넘어가요.</b> 1분쯤 걸릴 수 있어요.</li>
        </>)}
      </>}
    </div>
    <p className="sw-safe">비밀번호는 설치 창에 치지 않아요. 로그인은 브라우저에서만 해요.</p>
  </>);
}
