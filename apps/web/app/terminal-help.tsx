"use client";
import { useEffect, useState } from "react";
import type React from "react";

// "연결 앱 처음 켜기" — 개발을 해 본 적 없는 사람이 Node.js 설치부터 "준비됐어요"까지 따라 할 수 있게,
// 무엇을 받아 무엇을 누르면 되는지를 순서대로 보여준다.
// 먼저 권하는 길은 한 줄 설치(HELPER_INSTALL)다. Node.js와 git이 없어도 되고 바탕화면 바로가기가 생긴다.
// 안 될 때의 길: 윈도우는 Node.js 설치 + ZIP을 받아 두 번 누르기, 맥은 Node.js 설치 + npx 한 줄(git은 맥이 설치 창을 띄운다).
// 그림은 실제 화면을 찍은 것이 아니라 생김새를 알려주는 그림이다(컴퓨터마다 조금씩 다르다).

type Os = "windows" | "mac";
const detect = (): Os => (typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? "mac" : "windows");

function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return <div className="copy-row"><code>{text}</code><button type="button" className="copy-button" onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>{copied ? "복사됨" : "복사"}</button></div>;
}

/** 검색해서 여는 모습 (그림) */
function SearchPicture({ os }: { os: Os }) {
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
function WindowPicture({ os, command }: { os: Os; command: string }) {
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

/** 연결 앱을 ZIP으로 받는 주소. 푼 폴더의 launch 안에 두 번 눌러 켜는 파일이 있다 */
/** 한 줄 설치: Node.js와 git이 없어도 필요한 것을 받아 켜고, 바탕화면에 바로가기를 만든다 (dalgrak-helper의 install/) */
export const HELPER_INSTALL: Record<Os, string> = {
  mac: "curl -fsSL https://raw.githubusercontent.com/1dyne/dalgrak-helper/main/install/install.sh | bash",
  windows: 'powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/1dyne/dalgrak-helper/main/install/install.ps1 | iex"',
};

export const HELPER_ZIP_URL = "https://github.com/1dyne/dalgrak-helper/archive/refs/heads/main.zip";

function NodeStep({ os }: { os: Os }) {
  const win = os === "windows";
  return <li><b>Node.js 설치하기 (처음 한 번)</b> 연결 앱을 돌리는 데 필요한 무료 프로그램이에요. 아래 단추로 설치 파일을 받아 두 번 누르고, 묻는 창마다 <b>{win ? "Next" : "계속"}</b>만 눌러 끝까지 가면 돼요. 바꿀 설정은 없어요.{win && " 중간에 나오는 체크 상자(Tools for Native Modules)는 비워 둬요."}
    <a className="th-get" href={`/api/helper/node-installer?os=${os}`}>Node.js 설치 파일 받기 ({win ? "윈도우" : "맥"}용)</a>
    <small>nodejs.org(공식)에서 내려받아요. 이미 설치했다면 건너뛰어요. 설치했는지 모르겠으면 일단 다음으로 가 보세요. 없으면 다음 단계에서 알려 줘요.</small>
  </li>;
}

function LoginSteps() {
  return <>
    <li><b>브라우저가 저절로 열리면 로그인하기</b> 먼저 <b>달그락 대장간</b>에 로그인하고 연결을 허용해요. 이어서 <b>ChatGPT</b>에 로그인하고 “ChatGPT 요금제 사용”을 허용해요. 지금 이 화면과 <b>같은 달그락 계정</b>이어야 해요.</li>
    <li><b>“준비됐어요”가 보이면 끝</b> 검은 창에 “준비됐어요”가 뜨면 이 화면으로 돌아오세요. 몇 초 안에 입력창이 열려요. <b>검은 창은 닫지 말고</b> 작게 줄여 두세요.</li>
  </>;
}

export default function TerminalHelp({ command, onClose }: { command: string; onClose: () => void }) {
  const [os, setOs] = useState<Os>("windows");
  useEffect(() => { setOs(detect()); const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc); }, [onClose]);
  const win = os === "windows";
  // 연결 앱을 켜는 줄이면 처음 준비 안내를, 다른 명령(Claude Code 로그인 등)이면 터미널 여는 법만 보여준다
  const setup = command.includes("dalgrak-helper");
  const npxNote = <>“Ok to proceed? (y)”라고 물으면 <kbd>y</kbd>를 치고 <kbd>Enter</kbd>를 눌러요.{!win && " ‘명령어 라인 개발자 도구’를 설치하겠냐는 창이 뜨면 ‘설치’를 누르고, 설치가 끝난 뒤 이 줄을 한 번 더 붙여넣어요."}</>;
  const terminalSteps = (line: string, note: React.ReactNode) => <>
    <li><b>검색창 열기</b>{win ? <> 키보드의 <kbd>⊞ Win</kbd> 키를 누르거나, 화면 아래 작업 표시줄의 돋보기(검색)를 눌러요.</> : <> 키보드에서 <kbd>⌘ Command</kbd> + <kbd>Space</kbd>를 함께 눌러요. 화면 가운데에 검색창(Spotlight)이 떠요.</>}</li>
    <li><b>{win ? "cmd" : "터미널"}</b>{win ? "라고" : "이라고"} 치고, 맨 위에 나온 <b>{win ? "명령 프롬프트" : "터미널"}</b>{win ? "를" : "을"} 눌러 열어요.{win ? " 한글 상태라면 한/영 키를 눌러 영어로 바꿔요. PowerShell이 아니라 명령 프롬프트예요." : " 영어로 terminal이라고 쳐도 돼요. 글자만 보이는 창이 열려요."}<SearchPicture os={os} /></li>
    <li>아래 줄을 <b>복사</b>해서, 열린 창을 한 번 누른 뒤 붙여넣고(<kbd>{win ? "Ctrl" : "⌘"}</kbd> + <kbd>V</kbd>) <kbd>Enter</kbd>를 눌러요.<CopyLine text={line} /><WindowPicture os={os} command={line} />
      {note && <small>{note}</small>}</li>
  </>;
  if (!setup) return <div className="modal-backdrop" onClick={onClose}>
    <section className="profile-modal terminal-help" role="dialog" aria-modal="true" aria-label="터미널 여는 법" onClick={(e) => e.stopPropagation()}>
      <header><h2>터미널이 뭐예요?</h2><button aria-label="닫기" onClick={onClose}>×</button></header>
      <p>컴퓨터에게 글자로 일을 시키는 창이에요. 글자만 보여서 낯설지만, 여기서는 <b>한 줄을 붙여넣고 Enter</b>만 누르면 돼요. 컴퓨터에 원래 들어 있어서 따로 설치하지 않아요.</p>
      <div className="th-tabs" role="tablist"><button role="tab" aria-selected={win} className={win ? "on" : ""} onClick={() => setOs("windows")}>윈도우</button><button role="tab" aria-selected={!win} className={!win ? "on" : ""} onClick={() => setOs("mac")}>맥</button></div>
      <ol className="th-steps">{terminalSteps(command, null)}</ol>
      <ul className="th-cautions">
        <li><b>비밀번호는 이 창에 치지 않아요.</b> 로그인은 항상 브라우저에서 해요.</li>
        <li><b>모르는 곳에서 받은 명령은 붙여넣지 마세요.</b> 달그락 화면에 적힌 줄만 쓰세요.</li>
        {win && <li><b>“스크립트를 실행할 수 없습니다”</b>라는 빨간 글씨가 나오면 PowerShell을 연 거예요. 닫고 <b>명령 프롬프트</b>(cmd)로 다시 해요.</li>}
      </ul>
    </section>
  </div>;
  return <div className="modal-backdrop" onClick={onClose}>
    <section className="profile-modal terminal-help" role="dialog" aria-modal="true" aria-label="연결 앱 처음 켜기" onClick={(e) => e.stopPropagation()}>
      <header><h2>연결 앱 처음 켜기</h2><button aria-label="닫기" onClick={onClose}>×</button></header>
      <p>내 ChatGPT·Claude 요금제로 달그락과 대화하게 해 주는 작은 프로그램이에요. <b>컴퓨터에서</b> 한 번만 준비하면 되고, 5분쯤 걸려요. 처음 해 보는 분도 아래 순서대로만 누르면 돼요.</p>
      <div className="th-tabs" role="tablist"><button role="tab" aria-selected={win} className={win ? "on" : ""} onClick={() => setOs("windows")}>윈도우</button><button role="tab" aria-selected={!win} className={!win ? "on" : ""} onClick={() => setOs("mac")}>맥</button></div>
      <ol className="th-steps">
        {terminalSteps(HELPER_INSTALL[os], <>글자가 올라가면서 필요한 것(Node.js)과 연결 앱을 알아서 받아요. 1~2분쯤 걸려요. 관리자 암호는 묻지 않아요.</>)}
        <LoginSteps />
      </ol>
      <p className="th-next"><b>다음부터는</b> 바탕화면에 생긴 <b>달그락 연결 앱</b>을 두 번 누르면 바로 켜져요. 로그인은 다시 묻지 않아요.</p>
      <details className="th-more"><summary>한 줄 설치가 안 될 때 (다른 방법)</summary>
        {win ? <ol className="th-steps">
          <NodeStep os={os} />
          <li><b>연결 앱 받아서 압축 풀기</b> 아래 단추로 받은 파일(dalgrak-helper-main.zip)을 <b>오른쪽 버튼으로 눌러 “압축 풀기”</b>(모두 추출)를 해요. 압축을 풀지 않고 안에서 바로 누르면 켜지지 않아요.
            <a className="th-get" href={HELPER_ZIP_URL}>연결 앱 받기 (ZIP)</a></li>
          <li><b>“달그락 연결 앱” 두 번 누르기</b> 푼 폴더 안의 <b>launch</b> 폴더를 열고 <b>달그락 연결 앱</b>(.bat) 파일을 두 번 눌러요. 검은 창이 열려요.
            <small>“Windows의 PC 보호” 같은 파란 경고가 뜨면 <b>추가 정보 → 실행</b>을 눌러요.</small></li>
        </ol> : <ol className="th-steps">
          <NodeStep os={os} />
          {terminalSteps(command, npxNote)}
        </ol>}
      </details>
      <h3>알아 둘 것</h3>
      <ul className="th-cautions">
        <li><b>창을 닫으면 꺼져요.</b> 달그락과 대화하는 동안에는 검은 창을 그대로 두세요. 꺼져도 기록과 설계는 그대로 남고, 다시 켜면 이어져요.</li>
        <li><b>비밀번호는 검은 창에 치지 않아요.</b> 로그인은 항상 브라우저에서 해요. 검은 창이 비밀번호를 치라고 하면 멈추고 물어보세요.</li>
        <li>글자가 줄줄 올라가거나 영어가 나와도 고장이 아니에요. <b>“준비됐어요”</b>가 보이면 된 거예요.</li>
        <li><b>모르는 곳에서 받은 명령은 붙여넣지 마세요.</b> 달그락 화면에 적힌 것만 쓰세요.</li>
        <li>막히면 화면에 보이는 글을 그대로 복사해 <a href="mailto:1dyne.official@gmail.com">1dyne.official@gmail.com</a>으로 보내 주세요.</li>
      </ul>
      <p className="muted"><small>그림은 생김새를 알려주는 그림이에요. 컴퓨터마다 색과 글자가 조금 달라요.</small></p>
    </section>
  </div>;
}
