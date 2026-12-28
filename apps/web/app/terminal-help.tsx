"use client";
import { useEffect, useState } from "react";
import type React from "react";
import SetupWizard from "./setup-wizard";
import { CopyLine, SearchPicture, WindowPicture, detect, type Os } from "./terminal-parts";

// 터미널에 한 줄을 붙여넣어야 할 때의 안내(Claude Code 설치·로그인 등).
// 연결 앱을 켜는 줄이면 터미널 안내 대신 설치 마법사(setup-wizard.tsx)를 연다.
// 그림은 실제 화면을 찍은 것이 아니라 생김새를 알려주는 그림이다(컴퓨터마다 조금씩 다르다).

export default function TerminalHelp({ command, onClose }: { command: string; onClose: () => void }) {
  return command.includes("dalgrak-helper") ? <SetupWizard onClose={onClose} /> : <TerminalGuide command={command} onClose={onClose} />;
}

function TerminalGuide({ command, onClose }: { command: string; onClose: () => void }) {
  const [os, setOs] = useState<Os>("windows");
  useEffect(() => { setOs(detect()); const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc); }, [onClose]);
  const win = os === "windows";
  const terminalSteps = (line: string, note: React.ReactNode) => <>
    <li><b>검색창 열기</b>{win ? <> 키보드의 <kbd>⊞ Win</kbd> 키를 누르거나, 화면 아래 작업 표시줄의 돋보기(검색)를 눌러요.</> : <> 키보드에서 <kbd>⌘ Command</kbd> + <kbd>Space</kbd>를 함께 눌러요. 화면 가운데에 검색창(Spotlight)이 떠요.</>}</li>
    <li><b>{win ? "cmd" : "터미널"}</b>{win ? "라고" : "이라고"} 치고, 맨 위에 나온 <b>{win ? "명령 프롬프트" : "터미널"}</b>{win ? "를" : "을"} 눌러 열어요.{win ? " 한글 상태라면 한/영 키를 눌러 영어로 바꿔요. PowerShell이 아니라 명령 프롬프트예요." : " 영어로 terminal이라고 쳐도 돼요. 글자만 보이는 창이 열려요."}<SearchPicture os={os} /></li>
    <li>아래 줄을 <b>복사</b>해서, 열린 창을 한 번 누른 뒤 붙여넣고(<kbd>{win ? "Ctrl" : "⌘"}</kbd> + <kbd>V</kbd>) <kbd>Enter</kbd>를 눌러요.<CopyLine text={line} /><WindowPicture os={os} command={line} />
      {note && <small>{note}</small>}</li>
  </>;
  return <div className="modal-backdrop" onClick={onClose}>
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
}
