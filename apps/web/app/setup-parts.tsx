"use client";
import { HELPER_INSTALL, SETUP_FILE_NAME, SETUP_MAC_NAME, SETUP_MAC_URL, SETUP_MAC_ZIP } from "../lib/helper-setup";
import { CopyLine, SearchPicture, WindowPicture } from "./terminal-parts";

// 받은 파일을 여는 안내. 설치 마법사(setup-wizard.tsx)와 로그인 없이 열리는 설치 안내(download/)가 같은 것을 보인다.

// 윈도우는 서명하지 않은 파일을 열 때 둘 가운데 하나로 묻는다. 어느 것이 뜰지는 컴퓨터마다 다르다(실제 한글 윈도우에서는 흰 창이 떴다).

/** 흰 창: 파일 열기 - 보안 경고 (그림) */
function WarnWindow() {
  return <svg viewBox="0 0 360 150" role="img" aria-label="파일 열기 - 보안 경고 창에서 실행을 누르는 모습 (그림)" className="th-picture">
    <rect x="1" y="1" width="358" height="148" rx="8" fill="#fff" stroke="#8b9691" />
    <text x="14" y="22" fontSize="12" fill="#232323">파일 열기 - 보안 경고</text><path d="M1 32h358" stroke="#d5dbd8" />
    <text x="14" y="52" fontSize="12.5" fontWeight="700" fill="#1f4e8c">게시자를 확인하지 못했습니다.</text>
    <text x="14" y="76" fontSize="11.5" fill="#4f5c55">이름: {SETUP_FILE_NAME}</text><text x="14" y="94" fontSize="11.5" fill="#4f5c55">게시자: 알 수 없는 게시자</text>
    <text x="118" y="129" fontSize="12" fontWeight="700" fill="#9a5b00">이것을 눌러요 →</text>
    <rect x="212" y="111" width="64" height="26" rx="3" fill="#f3f3f3" stroke="#e0a100" strokeWidth="2.5" /><text x="223" y="128" fontSize="12" fill="#232323">실행(R)</text>
    <rect x="284" y="111" width="64" height="26" rx="3" fill="#f3f3f3" stroke="#b9c1bd" /><text x="304" y="128" fontSize="12" fill="#232323">취소</text>
  </svg>;
}

/** 파란 창: Windows의 PC 보호 (그림) */
function BlueWindow() {
  return <svg viewBox="0 0 360 132" role="img" aria-label="Windows의 PC 보호 창에서 추가 정보를 누르고 실행을 누르는 모습 (그림)" className="th-picture">
    <rect x="1" y="1" width="358" height="130" rx="8" fill="#1566b0" />
    <text x="18" y="30" fontSize="15" fontWeight="700" fill="#fff">Windows의 PC 보호</text>
    <rect x="14" y="46" width="78" height="24" rx="5" fill="none" stroke="#ffd479" strokeWidth="2" /><text x="22" y="63" fontSize="13" fill="#fff" textDecoration="underline">추가 정보</text>
    <text x="102" y="63" fontSize="12" fill="#ffd479">① 먼저 이것</text>
    <rect x="190" y="94" width="66" height="26" fill="#fff" stroke="#ffd479" strokeWidth="2" /><text x="211" y="111" fontSize="12" fill="#1566b0">실행</text>
    <text x="112" y="111" fontSize="12" fill="#ffd479">② 그다음 →</text>
    <rect x="272" y="94" width="74" height="26" fill="#3d85c4" /><text x="284" y="111" fontSize="12" fill="#fff">실행 안 함</text>
  </svg>;
}

/** 윈도우: 받은 파일 열기 */
export function OpenFile() {
  return <>
    <p>브라우저의 내려받기 목록이나 <b>다운로드</b> 폴더에서 <b>{SETUP_FILE_NAME}</b>을 두 번 눌러요. 톱니바퀴 그림이 맞아요.</p>
    <p>아직 서명하지 않은 파일이라 윈도우가 한 번 물어요. 둘 중 뜨는 창대로 해요.</p>
    <p><b>보안 경고</b> 창이면 <b>실행</b>을 눌러요.</p>
    <WarnWindow />
    <p><b>파란 창</b>이면 <b>추가 정보 → 실행</b>을 눌러요.</p>
    <BlueWindow />
    <p>검은 창이 열리고 글자가 올라가면 잘되고 있는 거예요. 1~2분쯤 걸리고, 다 되면 저절로 닫혀요.</p>
  </>;
}

/** 맥: 복사한 줄 붙여넣기. copied면 줄을 다시 보이지 않는다 */
export function PasteLine({ copied }: { copied: boolean }) {
  return <>
    {!copied && <CopyLine text={HELPER_INSTALL.mac} />}
    <ol className="th-steps">
      <li><kbd>⌘ Command</kbd> + <kbd>Space</kbd>를 함께 누르고 <b>터미널</b>이라고 친 뒤 <kbd>Enter</kbd>를 눌러요.<SearchPicture os="mac" /></li>
      <li>열린 창에서 <kbd>⌘ Command</kbd> + <kbd>V</kbd>, 그다음 <kbd>Enter</kbd>를 눌러요.<WindowPicture os="mac" command={HELPER_INSTALL.mac} /></li>
    </ol>
  </>;
}

/** 여는 자리에서 막혔을 때 (목록의 줄들) */
export const OpenFileHelp = () => <>
  <li><b>파일을 못 찾겠어요.</b> 키보드에서 <kbd>Ctrl</kbd> + <kbd>J</kbd>를 누르면 받은 파일이 보여요.</li>
  <li><b>브라우저가 파일을 막아요.</b> 받은 파일 옆의 <b>⋯</b>이나 화살표를 눌러 <b>유지</b>를 골라요.</li>
  <li><b>“설치하지 못했어요”나 “Setup did not finish”가 보여요.</b> 인터넷 연결을 확인하고 파일을 다시 두 번 눌러요. 회사·학교 컴퓨터는 설치를 막아 두었을 수 있어요.</li>
  <li><b>파일이 아예 안 열려요.</b> 시작 메뉴에서 <b>cmd</b>를 찾아 열고 아래 줄을 붙여넣은 뒤 <kbd>Enter</kbd>를 눌러도 똑같이 설치돼요.<CopyLine text={HELPER_INSTALL.windows} /></li>
</>;
export const PasteLineHelp = () => <>
  <li><b>붙여넣었는데 다른 글이 나와요.</b> 아래 줄을 다시 복사해 주세요.<CopyLine text={HELPER_INSTALL.mac} /></li>
  <li><b>아무 일도 안 일어나요.</b> 붙여넣은 뒤 <kbd>Enter</kbd>를 눌렀는지 확인해 주세요.</li>
  <li><b>“설치하지 못했어요”가 보여요.</b> 인터넷 연결을 확인하고 같은 줄을 한 번 더 붙여넣어요.</li>
  <li><b>터미널이 어려워요.</b> <a href={SETUP_MAC_URL} download={SETUP_MAC_ZIP}>설치 파일</a>을 받아 <b>{SETUP_MAC_NAME}</b>을 두 번 눌러도 돼요. 맥이 “확인할 수 없는 개발자”라며 막으면 <b>시스템 설정 → 개인정보 보호 및 보안</b> 맨 아래의 <b>그래도 열기</b>를 눌러요.</li>
</>;
