import { uploadGuideFor } from "./firmware-guide";
import type { BoardFlash } from "./firmware-flash";

// 펌웨어를 올리는 아주 쉬운 순서. 사람은 비개발자이고 도메인 지식이 없다.
// 모든 단계는 "지금 할 동작 하나(do) + 그렇게 하면 무엇이 보이는지(see)"로 쓴다.
// picture는 그림이 들어갈 자리의 설명이다. 그림이 생기기 전에도 무엇을 보여 줄지 글로 남긴다.

export type EasyStep = { id: string; do: string; see: string; picture: string; tip?: string };
export type Symptom = { id: string; symptom: string; next: string[] };

const CABLE: EasyStep = {
  id: "cable",
  do: "USB 데이터 케이블을 하나 골라요. 충전만 되는 케이블은 안 돼요. 휴대폰을 컴퓨터에 꽂았을 때 사진 폴더가 열리던 케이블이면 좋아요.",
  see: "케이블 한쪽은 컴퓨터에, 다른 쪽은 보드에 맞는 모양이에요.",
  picture: "그림 자리: 데이터 케이블과 충전 전용 케이블을 나란히 놓은 사진(충전 전용은 더 가늘고 짧은 경우가 많아요)",
  tip: "충전기에 딸려 온 케이블은 충전만 되고 데이터가 안 가는 경우가 많아요. 보드에 불은 켜지는데 컴퓨터가 못 알아보면 대부분 이 케이블 때문이에요."
};

const plug = (board: BoardFlash | null): EasyStep => ({
  id: "plug",
  do: board ? board.usbPlug : "보드의 USB 구멍에 케이블을 꽂고, 반대쪽을 컴퓨터에 꽂아요.",
  see: "보드의 작은 불(LED)이 켜져요. 컴퓨터에서 ‘띵’ 소리가 나기도 해요.",
  picture: `그림 자리: ${board?.boardName ?? "보드"}의 USB 구멍에 케이블을 꽂는 손`,
  tip: "USB 허브나 모니터의 USB 구멍보다 컴퓨터 본체의 구멍이 더 잘 돼요."
});

const pickPort = (board: BoardFlash | null): EasyStep => ({
  id: "port",
  do: "‘보드 연결하기’ 버튼을 누르면 브라우저가 작은 창을 띄워요. 목록에서 이름에 USB, CP210x, CH340, JTAG, usbmodem, usbserial 중 하나가 들어간 줄을 누르고 ‘연결’을 눌러요.",
  see: "창이 닫히고 화면에 ‘연결됐어요’가 보여요.",
  picture: "그림 자리: 크롬의 포트 선택 창. 고를 줄에 동그라미",
  tip: `목록이 비어 있으면 케이블을 바꿔 보세요. 어느 줄인지 모르겠으면 케이블을 뽑았다 꽂으면서 사라졌다 다시 생기는 줄을 고르면 돼요.${board?.chip === "esp32s3" ? " 이 보드는 ‘USB JTAG/serial debug unit’이라는 이름으로 보일 수 있어요." : ""}`
});

const boot = (board: BoardFlash): EasyStep | null => board.bootButton ? {
  id: "boot",
  do: `올리기가 ‘연결 중…’에서 30초 넘게 멈추면: ${board.bootButton.how}`,
  see: "진행 막대가 0%에서 움직이기 시작해요.",
  picture: `그림 자리: ${board.boardName}의 ${board.bootButton.name} 버튼 위치에 화살표`,
  tip: "처음부터 누를 필요는 없어요. 멈췄을 때만 해요."
} : null;

/** 이 화면에서 바로 올리는 길 */
export function webSteps(board: BoardFlash): EasyStep[] {
  return [
    CABLE,
    plug(board),
    { id: "compile", do: "‘펌웨어 만들기’ 버튼을 눌러요. 달그락이 펌웨어를 보드가 알아듣는 파일로 바꿔요. 아무것도 설치하지 않아도 돼요.", see: "‘준비됐어요’가 보일 때까지 기다려요. 보통 1분 안에 끝나요. 연결 앱을 켜 두었다면 내 컴퓨터에서 만들고, 처음 한 번은 도구를 내려받느라 몇 분 걸릴 수 있어요.", picture: "그림 자리: 진행 글이 바뀌는 화면" },
    pickPort(board),
    { id: "flash", do: "‘보드에 올리기’ 버튼을 눌러요. 다 될 때까지 케이블을 건드리지 않아요.", see: "진행 막대가 100%까지 차고 ‘다 올렸어요’가 보여요. 보통 30초~1분 걸려요.", picture: "그림 자리: 진행 막대가 차는 화면" },
    ...[boot(board)].filter((s): s is EasyStep => !!s),
    { id: "serial", do: "올리기가 끝나면 아래 시리얼 창이 저절로 열려요. 보드가 보내는 줄이 한 줄씩 나타나요.", see: "‘기대하는 줄’ 옆에 ✓가 하나씩 켜져요. 줄이 하나도 안 나오면 아래 ‘잘 안 되면’을 봐요.", picture: "그림 자리: 시리얼 창과 오른쪽의 ✓ 목록" },
    { id: "confirm", do: "보이는 것이 설명과 같으면 ‘기대대로 돼요’를, 다르면 ‘달라요’를 눌러요.", see: "테스트에 결과가 남아요. 저절로 통과 처리되지는 않아요. 눌러야 남아요.", picture: "그림 자리: 결과 버튼 세 개" }
  ];
}

/** Arduino IDE로 올리는 길 (크롬·엣지가 아니거나, 연결 앱이 꺼졌거나, ESP32가 아닌 보드) */
export function ideSteps(catalogId: string | undefined, board: BoardFlash | null, o: { /** 코드가 작업 공간에 있다: 파일 여러 개가 한 폴더에 함께 있어야 한다 */ folder?: boolean } = {}): EasyStep[] {
  const g = uploadGuideFor(catalogId);
  const steps: EasyStep[] = [
    { id: "install", do: "arduino.cc/en/software 에서 Arduino IDE를 내려받아 설치하고 열어요.", see: "왼쪽에 아이콘 줄이 있고 가운데에 setup, loop가 적힌 창이 열려요.", picture: "그림 자리: Arduino IDE 첫 화면" }
  ];
  if (g?.managerUrl) steps.push({ id: "manager-url", do: `메뉴의 파일 → 기본 설정(맥은 Arduino IDE → 설정)을 열고, ‘추가 보드 관리자 URL’ 칸에 아래 주소를 붙여 넣고 확인을 눌러요: ${g.managerUrl}`, see: "창이 닫혀요. 아래쪽에 무언가 내려받는 글이 잠깐 보여요.", picture: "그림 자리: 기본 설정 창의 ‘추가 보드 관리자 URL’ 칸" });
  if (g) steps.push({ id: "core", do: `왼쪽 두 번째 아이콘(보드 관리자)을 누르고 검색칸에 “${g.package.split(" ")[0]}”를 쳐서 ‘${g.package}’의 설치 버튼을 눌러요.`, see: "‘설치됨(INSTALLED)’ 글자가 보여요. 몇 분 걸릴 수 있어요.", picture: "그림 자리: 보드 관리자에서 설치 버튼" });
  if (g?.library) steps.push({ id: "library", do: `왼쪽 책 모양 아이콘(라이브러리 관리자)을 누르고 “${g.library}”를 찾아 설치 버튼을 눌러요. 함께 설치할지 물으면 ‘모두 설치(INSTALL ALL)’를 눌러요.`, see: "‘설치됨(INSTALLED)’ 글자가 보여요.", picture: "그림 자리: 라이브러리 관리자" });
  steps.push(CABLE, plug(board));
  if (g) steps.push({ id: "select", do: `위쪽 메뉴에서 ${g.select} 를 차례로 골라요.`, see: "창 위쪽의 보드 이름 칸에 고른 보드가 보여요.", picture: "그림 자리: 도구 메뉴의 보드 고르기" });
  steps.push({ id: "port", do: `도구 → 포트에서 보드를 골라요. ${g?.port ?? ""}`.trim(), see: "포트 옆에 체크 표시가 생겨요.", picture: "그림 자리: 도구 → 포트 메뉴", tip: "어느 것인지 모르면 케이블을 뽑았다 꽂으면서 생겼다 사라지는 것을 골라요." });
  if (o.folder) steps.push({ id: "paste", do: "컴퓨터에서 만들기 탭의 ‘코드 보기’를 열어 ‘묶음 내려받기 (zip)’를 받고 압축을 풀어요. firmware 폴더 안의 .ino 파일을 두 번 눌러요. 옆의 파일도 함께 쓰니 폴더째 둬요.", see: "IDE 창에 달그락이 만든 코드가 보이고, 위쪽에 파일 이름이 여러 개 보여요.", picture: "그림 자리: 압축을 푼 firmware 폴더" });
  else steps.push({ id: "paste", do: "달그락 ‘파일’에서 펌웨어(.ino)를 열어 내용을 모두 복사하고, IDE 창의 글을 모두 지운 뒤 붙여 넣어요.", see: "IDE 창에 달그락이 만든 코드가 보여요.", picture: "그림 자리: 코드를 붙여 넣은 IDE" });
  steps.push({ id: "upload", do: "위쪽의 오른쪽 화살표(→, 업로드) 버튼을 눌러요.", see: "아래쪽에 글이 쭉 올라가다가 ‘업로드 완료(Done uploading)’ 또는 ‘Hard resetting’이 보여요.", picture: "그림 자리: 업로드 버튼에 동그라미" });
  if (board?.bootButton) steps.push({ id: "boot", do: `아래쪽에 ‘Connecting……’이 계속 찍히면: ${board.bootButton.how}`, see: "‘Writing at …’ 줄이 올라가기 시작해요.", picture: `그림 자리: ${board.boardName}의 ${board.bootButton.name} 버튼` });
  steps.push({ id: "monitor", do: `오른쪽 위의 돋보기 아이콘(시리얼 모니터)을 누르고, 아래쪽 속도 칸을 ${board?.baud ?? 115200} baud로 맞춰요.`, see: "보드가 보내는 줄이 한 줄씩 나와요. 아래 ‘기대하는 줄’과 같은지 봐요.", picture: "그림 자리: 시리얼 모니터와 속도 칸" });
  steps.push({ id: "confirm", do: "시리얼 모니터의 줄을 복사해 이 화면의 테스트 칸에 붙여 넣고, 같으면 ‘기대대로 돼요’를 눌러요.", see: "테스트에 결과가 남아요. 그다음 ‘IDE로 올렸어요’를 누르면 올린 기록이 남아요.", picture: "그림 자리: 테스트 칸에 붙여 넣기" });
  return steps;
}

/** 증상별 다음 행동. 보드 안내의 오류 표에 공통 증상을 더한다 */
export function symptoms(catalogId: string | undefined, board: BoardFlash | null): Symptom[] {
  const list: Symptom[] = [
    { id: "no-port", symptom: "포트 선택 창이 비어 있어요 / 보드가 안 보여요", next: ["케이블을 다른 것으로 바꿔요(충전 전용 케이블이 가장 흔한 원인이에요).", "컴퓨터 본체의 다른 USB 구멍에 꽂아요.", "윈도라면 보드의 USB 칩(CP210x 또는 CH340) 드라이버를 설치해요."] },
    { id: "busy", symptom: "‘포트를 열 수 없어요’ / ‘이미 사용 중’", next: ["Arduino IDE의 시리얼 모니터나 다른 탭에서 이 보드를 쓰고 있으면 닫아요.", "케이블을 뽑았다 다시 꽂고 다시 연결해요."] },
    { id: "stuck", symptom: "‘연결 중…’에서 멈춰요", next: board?.bootButton ? [board.bootButton.how, "그래도 안 되면 케이블을 뽑았다 꽂고 처음부터 다시 해요."] : ["케이블을 뽑았다 꽂고 다시 해요."] },
    { id: "compile", symptom: "‘펌웨어 만들기’가 실패해요", next: ["화면의 쉬운 설명을 읽고, 오류 글을 그대로 달그락에게 보내 주세요. 코드를 고쳐 드려요.", "처음이면 연결 앱이 도구를 내려받는 중일 수 있어요. 연결 앱 창의 글을 봐 주세요."] },
    { id: "silent", symptom: "올렸는데 시리얼 창에 아무것도 안 나와요", next: [board?.silentHint ?? "리셋 버튼을 한 번 짧게 눌러요.", `시리얼 속도가 ${board?.baud ?? 115200}인지 확인해요.`] },
    { id: "garbled", symptom: "시리얼 창에 깨진 글자(�, ⸮)가 나와요", next: ["시리얼 속도가 펌웨어와 달라요. 속도 칸을 바꿔 봐요(115200 → 9600 순서로)."] }
  ];
  for (const e of uploadGuideFor(catalogId)?.errors ?? []) {
    if (!list.some((s) => s.symptom.includes(e.symptom.slice(0, 6)))) list.push({ id: `guide-${list.length}`, symptom: e.symptom, next: [e.fix] });
  }
  return list;
}

/** 코드를 만들기(돈을 내기) 전에 보여 줄 큰 줄거리: 무엇이 있어야 하고, 몇 단계이고, 얼마나 걸리는지. 숫자는 실제 순서(ideSteps)에서 센다 */
const OUTLINE: Array<[string, string]> = [["install", "프로그램 깔기"], ["core", "보드 파일(내 보드를 알아보게 하는 파일) 받기"], ["library", "화면 파일(화면에 글을 쓰게 하는 파일) 받기"], ["plug", "케이블 꽂기"], ["select", "보드 고르기"], ["paste", "코드 넣기"], ["upload", "올리기"]];
export type UploadOutline = { needs: string[]; steps: string[]; count: number; time: string; noComputer: string };
export function uploadOutline(catalogId: string | undefined, here: boolean): UploadOutline {
  if (here) return { needs: ["컴퓨터(크롬·엣지)", "USB 데이터 케이블"], steps: ["케이블 꽂기", "보드 고르기", "올리기"], count: 3, time: "10분쯤", noComputer: "휴대폰으로는 못 올려요. 컴퓨터가 없으면 빌려서 이 주소를 열어요." };
  const steps = ideSteps(catalogId, null), ids = new Set(steps.map((s) => s.id));
  return { needs: ["컴퓨터(윈도·맥)", "USB 데이터 케이블", "인터넷"], steps: OUTLINE.filter(([id]) => ids.has(id)).map(([, name]) => name), count: steps.length, time: "올리기 10분쯤, 처음 한 번은 프로그램 깔기 30분쯤을 더 잡아요(어림)", noComputer: "휴대폰으로는 못 올려요. 컴퓨터가 없으면 프로그램을 깔아도 되는 컴퓨터를 빌려야 해요." };
}
