import type { LocalProject } from "./project-types";

// 리눅스 컴퓨터(라즈베리 파이)로 만드는 물건에서 화면·설정 묶음·AI 안내가 함께 읽는 사실.
//  - 랜선으로 잇는 설계인가(그러면 와이파이 단계가 없다)
//  - 달그락 자기 도우미(연결 앱, 1dyne/dalgrak-helper)를 돌리려는 물건인가
//  - 만든 프로그램을 기기에 넣는 길: 파일 하나(dalgeurak-setup.sh)
// 순수 계산만 둔다(화면도 읽는다).

type P = Partial<Pick<LocalProject, "name" | "idea" | "build" | "buildPlan" | "assembly" | "codeSpace" | "workspaceFiles" | "scope">>;

/** 라즈베리 파이(피코 말고)인가. 운영체제 넣기와 인터페이스 켜기의 명령을 달그락이 확인한 보드는 이것뿐이다 */
export const isRaspberryPi = (board: string): boolean => !/pico|피코|orange|banana|오렌지|바나나|radxa|rock\s*pi|jetson|beagle|odroid/i.test(board) && /raspberry|라즈베리|파이\s*(제로|[345])|\bpi\s*(zero|[345])\b|\bzero\s*2\b/i.test(board);
/** 이름만 봐도 리눅스가 도는 보드·작은 컴퓨터인가 */
export const looksLinuxBoard = (board: string): boolean => /jetson|젯슨|orange\s*pi|오렌지\s*파이|banana\s*pi|바나나\s*파이|radxa|rock\s*(pi|[345])\b|beagle\s*(bone|play|y)|비글|odroid|오드로이드|lattepanda|라떼\s*판다|미니\s*pc|mini\s*pc|\bn100\b|intel\s*nuc|raspberry\s*pi\s*os|coral\s*dev/i.test(board);

const LAN = /랜\s*(선|케이블)|이더넷|ethernet|\blan\b|\brj-?45\b|\bcat\s*\.?\s*[5-8]/i;
/** 랜 케이블 같은 부품 이름인가 */
export const isLanCable = (name: string) => LAN.test(name) && !/허브|스위치|공유기|모듈|카드|wi-?fi|와이파이/i.test(name);
/** 설계의 부품에 랜선이 있으면 유선으로 잇는 기기다 */
export function usesLan(project: P): boolean {
  return (project.buildPlan?.modules ?? []).some((m) => isLanCable(m.part))
    || (project.build?.blueprint.components ?? []).some((c) => isLanCable(`${c.valueOrModel} ${c.type}`))
    || (project.assembly?.parts ?? []).some((p) => isLanCable(p.label ?? ""));
}

const HELPER = /달그락[^.\n]{0,8}(터미널|도우미|연결\s*앱|헬퍼)|터미널\s*도우미|dalgrak-helper/i;
/** 달그락 연결 앱(터미널 도우미)을 돌려 두려고 만드는 기기인가. 사람의 아이디어와 설계에 적힌 하는 일만 본다 */
export function wantsHelper(project: P): boolean {
  return HELPER.test([project.name, project.idea, project.build?.blueprint.firmware?.behavior, ...(project.build?.blueprint.units ?? []).map((u) => u.firmware.behavior)].filter(Boolean).join("\n"));
}

/** 기기에서 돌릴 프로그램을 만들었는가(시작 뼈대는 아니다) */
export const deviceCodeMade = (project: P): boolean => spaceHasCode(project) || (project.workspaceFiles ?? []).some((f) => /\.py$/i.test(f.filename) && !!f.content?.trim());
/** 코드 작업 공간에 글자가 있는 코드가 있는가. 빈 main.py 하나만 있는 공간은 코드가 없는 것이다 */
export const spaceHasCode = (project: Pick<P, "codeSpace">): boolean => !!project.codeSpace && !(project.codeSpace.blank ?? (project.codeSpace.files > 0 && project.codeSpace.bytes < 8));

/** 기기에서 돌 프로그램이 하는 일 한 문장. 코드 맨 위의 설명에서 읽어 둔 것이라, 설명이 없는 코드면 없다 */
export const codeAboutOf = (project: Pick<P, "codeSpace">, unitId?: string): string | undefined => (unitId && project.codeSpace?.units?.[unitId]?.about) || project.codeSpace?.firmware.about || undefined;

/** 제품의 이름 하나. 카드와 바탕화면 아이콘이 같은 이름을 쓴다(1dyne/dalgrak-helper README의 이름) */
export const HELPER_NAME = "달그락 연결 앱";
/** 만들기에서 기기에 넣는 단계의 이름. 글이 이 단계를 가리킬 때는 이 이름만 쓴다 */
export const HELPER_STEP = "달그락 연결 앱 깔기", SETUP_STEP = "설정 넣기";
export const setupStepName = (project: P): string => (wantsHelper(project) ? HELPER_STEP : SETUP_STEP);

/** 만든 프로그램과 설정을 담은 파일 하나. 내려받는 이름과 명령에 적는 이름이 이 값 하나다 */
export const SETUP_FILE = "dalgeurak-setup.sh";
/** 작업대 주소에서 그 파일을 가리키는 id */
export const setupItemId = (unitId: string) => `setup:${unitId}`;

// ── 달그락 연결 앱(터미널 도우미) ─────────────────────────────────────────
// 설치와 저절로 켜기는 글자 창(SSH)에서 끝난다(2026-12-26에 리눅스에서 돌려 봤다). 로그인만 바탕 화면에서 한다: 바탕화면의 '달그락 연결 앱' 아이콘을 누른다.
// 2026-12-26에 1dyne/dalgrak-helper main(b5c5b3b)의 install/install.sh와 로그인 코드를 읽고 적었다.
//  - 설치 한 줄은 맥과 리눅스(arm64 포함)가 같다. Node.js를 스스로 받고 관리자 권한을 쓰지 않는다.
//  - 로그인은 그 컴퓨터 안의 브라우저로 한다(127.0.0.1로 돌아온다). 글자 창만 있는 Lite에서는 끝낼 수 없다.
//  - 저절로 켜기는 바탕 화면에 로그인할 때 켜지는 방식이다(~/.config/autostart). systemd 서비스는 없다.
export const HELPER_LINUX_INSTALL = "curl -fsSL https://raw.githubusercontent.com/1dyne/dalgrak-helper/main/install/install.sh | DALGRAK_OWN_NODE=1 DALGRAK_INSTALL_ONLY=1 bash";
const HELPER_RUN = 'PATH="$HOME/.dalgrak-helper/node/bin:$PATH" node ~/.dalgrak-helper/app/bin/dalgrak-helper.mjs';
export const HELPER_LINUX_AUTOSTART = `${HELPER_RUN} autostart on`;
export const HELPER_LINUX_START = HELPER_RUN;
export const HELPER_LINUX_STATUS = `${HELPER_RUN} status`;
/** 연결 앱을 쓰는 데 필요한 계정과 까닭. 필요한 것 목록과 단계 카드가 같은 글을 쓴다. 로그인 차례 그대로 (1dyne/dalgrak-helper README) */
export const HELPER_ACCOUNTS = [
  { name: "Raspberry Pi 계정", why: "모니터 없이 노트북에서 기기의 바탕 화면을 봐요.", note: "무료예요. 단계 안에서 만들어요. 모니터를 한 번 꽂아 쓰면 없어도 돼요." },
  { name: "달그락 계정", why: "지금 쓰는 이 계정에 기기를 이어요.", note: "이미 있어요." },
  { name: "ChatGPT 계정", why: "기기의 달그락 연결 앱이 내 ChatGPT 요금제로 답해요.", note: "Plus·Pro 같은 유료 요금제가 있어야 해요. 없으면 이 기기는 답하지 못해요. 요금은 OpenAI가 정하고, 달그락 잔액과 따로 나가요. 기기 없이 달그락 화면에서 달그락 잔액으로는 계속 쓸 수 있어요." }
];

/** 설계·코드 턴에 붙이는 사실: 달그락 연결 앱을 돌리는 기기 */
export const HELPER_DEVICE_NOTE = [
  "# 달그락 터미널 도우미(연결 앱)를 돌리는 기기 — 확인된 사실",
  "이 프로젝트의 '터미널 도우미'는 달그락의 연결 앱(1dyne/dalgrak-helper)이다. 새로 만들거나 이름을 지어내지 않고, 시작 명령이 '정해지지 않았다'고 끝내지 않는다.",
  `- 설치(원격 글자 창에서 한 줄. 바탕화면에 '달그락 연결 앱' 아이콘이 생긴다): ${HELPER_LINUX_INSTALL}`,
  `- 다시 켜기: ${HELPER_LINUX_START} · 저절로 켜기: ${HELPER_LINUX_AUTOSTART}`,
  "- 운영체제는 바탕 화면이 있는 Raspberry Pi OS (64-bit)로 정한다. Lite는 안 된다: 로그인을 그 기기의 브라우저로 하고, 저절로 켜기도 바탕 화면에 로그인할 때 켜지는 방식이다. systemd 서비스로 띄우지 않는다.",
  "- 화면을 달지 않아도 된다: 노트북에서 Raspberry Pi Connect의 화면 공유로 그 바탕 화면에 들어가 '달그락 연결 앱' 아이콘을 누르고 달그락과 AI에 로그인한다.",
  "- 설치 순서는 만들기 탭의 '달그락 연결 앱 깔기' 단계부터 로그인까지 이미 있다. 이 일에는 따로 만들 코드가 없으니, 코드가 필요하다고 하거나 다른 문서의 순서로 보내지 않는다. 사람이 다른 기능도 원했을 때만 그 기능의 코드를 만든다.",
  "- 사람에게는 '달그락 연결 앱'이라고만 부른다('도우미'·'터미널 도우미'로 부르지 않는다).",
  "- 필요한 계정은 셋이다: Raspberry Pi(무료), 달그락, ChatGPT 유료 요금제(Plus·Pro). 설계에서 미리 말한다. ChatGPT 유료 요금제가 없으면 이 기기는 답하지 못한다.",
  "- 라즈베리 파이 실물에서 달그락이 확인한 길은 아직 아니라고 한 번 말한다."
].join("\n");

/** 설계·코드 턴에 붙이는 사실: 리눅스 기기에서 돌릴 프로그램의 약속 */
export const LINUX_CODE_NOTE = [
  "# 리눅스 기기의 프로그램 — 넣는 길은 하나",
  `사람은 만들기 탭 '설정 넣기'에서 파일 하나(${SETUP_FILE})를 받아 기기로 옮겨 한 번 돌린다. 서버가 코드 작업 공간의 파일로 그 파일을 만든다: 파일 풀기, 가상 환경, 패키지, 켜질 때 자동 실행, 도는지 보기까지.`,
  "- 프로그램의 시작 파일은 firmware/main.py 하나다(장치를 따로 적은 설계는 그 장치 폴더의 main.py나 dalgeurak_app.py). 서버가 늘 `python 시작파일`로 띄운다. 다른 것을 띄워야 하면 시작 파일이 띄운다.",
  "- 시작 파일의 맨 위 설명(#)에 이 프로그램이 무엇을 얼마마다 하고 어디에 남기는지 해요체 한 문장으로 적는다. 만들기의 넣는 단계에 그대로 나온다.",
  "- 파이썬 패키지는 시작 파일과 같은 폴더의 requirements.txt에, apt 패키지는 set_unit_setup의 linux.packages에 적는다. 그 밖에 설치할 때 한 번 할 일은 같은 폴더의 setup-extra.sh에 적는다(서버가 만든 파일이 부른다. 묻는 말 없이 끝나야 한다).",
  "- 설치 스크립트(install.sh), 서비스 파일(.service), 설치 순서를 적은 README를 따로 만들지 않는다. 길이 둘이 된다.",
  "- 시작 명령이나 돌릴 프로그램을 '아직 못 정했다'고 남긴 채 끝내지 않는다. 공식 설치 방법을 확인하지 못한 프로그램이면 그것이 필요하다고 설계에서 먼저 말하고, 확인된 것으로 되는 데까지를 만든다.",
  "- 비밀번호·토큰은 코드에 넣지 않는다. 환경 변수로 읽고, 자리는 set_unit_setup의 linux.secrets에 적는다."
].join("\n");

/** 이 프로젝트의 턴에 붙일 리눅스 기기의 사실. 해당이 없으면 빈 글 */
export function linuxDeviceNote(project: P | null | undefined): string {
  if (!project) return "";
  const blueprint = project.build?.blueprint;
  const linux = !!blueprint && (blueprint.firmware?.platform === "linux" || (blueprint.units ?? []).some((u) => u.platform === "linux"));
  const pi = linux || /라즈베리\s*파이(?!\s*피코)|raspberry\s*pi(?!\s*pico)|리눅스|미니\s*pc/i.test(`${project.name ?? ""} ${project.idea ?? ""}`);
  return [wantsHelper(project) ? HELPER_DEVICE_NOTE : "", linux || (pi && !wantsHelper(project)) ? LINUX_CODE_NOTE : ""].filter(Boolean).join("\n\n");
}
