import type { BuildBlueprint, DataContract, LocalProject } from "./project-types";
import { contractHeader, jsonStart, pairContractMarkdown } from "./contract";
import { codeNames, constantOf, isLineFormat, isStructFormat, lineType, structLayout } from "./contract-kinds";
import { aiFit, fitText, interfaceLabel, knownInterface, linuxOf, PLACEMENT_LABEL, VERIFIED_PACKAGES, type AiSetup, type LinuxSetup } from "./unit-setup";
import { codeLang, knownRole, platformLabel, roleLabel } from "./firmware-kinds";
import { codeAboutOf, isRaspberryPi, SETUP_FILE, setupStepName, wantsHelper } from "./linux-device";
import { contractsOfUnit, EXTERNAL_LABEL, hasUnits, linksOf, linkLabel, partnerName, unitDir, unitsOf, uploadLabel, type DesignUnit } from "./units";

// 리눅스 장치(라즈베리파이)의 설정 묶음. 서버가 장치마다 만들어 작업대에 둔다.
//
// 원칙
//  - 명령은 공식 문서에서 확인한 것만 쓴다. 확인하지 못한 것은 명령으로 넣지 않고 "확인 필요"로 남긴다.
//  - 비밀번호·토큰은 파일에 넣지 않는다. 사용자가 채울 자리와 넣는 방법만 둔다.
//
// 출처: Raspberry Pi 공식 문서의 원본 저장소 github.com/raspberrypi/documentation
//       (확인한 판: dca9d9cedacc285d6376b89a3079dfea04a304d2, 2026-12-02 · 확인한 날 2026-12-07).
//       웹 문서(www.raspberrypi.com/documentation)는 이 저장소에서 만들어진다. 아래 주석의 경로는 저장소의 documentation/asciidoc/ 아래다.
//       웹 문서 쪽은 자동으로 읽는 프로그램을 막아서(사람 확인 화면) 서버에서 열어 보지 못했다. 그래서 같은 글의 원본인 저장소를 판 번호까지 적어 출처로 쓴다.
//       2026-12-07에 아래 SOURCES의 파일을 그 판에서 다시 내려받아 명령 글자를 하나씩 맞춰 봤다.

export const DOCS_REPO = "https://github.com/raspberrypi/documentation";
export const DOCS_COMMIT = "dca9d9cedacc285d6376b89a3079dfea04a304d2";
export const DOCS_CHECKED = "2026-12-07";
const src = (file: string) => `${DOCS_REPO}/blob/${DOCS_COMMIT}/documentation/asciidoc/${file}`;
/** 묶음이 기대는 공식 문서와 거기서 확인한 것 */
export const SOURCES = {
  imager: { file: "computers/imager/os-customisation.adoc", fact: "Imager의 Customisation 탭: Hostname, Localisation, User, Wi-Fi, Remote access(Enable SSH · password/public key authentication), Raspberry Pi Connect. 기기와 운영체제에 따라 Interfaces & Features 탭(I2C·SPI·1-Wire·serial)이 보인다" },
  headless: { file: "computers/getting-started/configuring.adoc", fact: "미리 설정한 기기는 첫 부팅에 바로 네트워크에 붙고 ssh username@hostname.local 로 접속" },
  mdns: { file: "computers/remote-access/find-your-ip-address.adoc", fact: "ping <hostname>.local (mDNS)" },
  ssh: { file: "computers/remote-access/ssh.adoc", fact: "ssh <username>@<ip address>, ssh-keygen, ssh-copy-id" },
  scp: { file: "computers/remote-access/scp.adoc", fact: "scp myfile.txt <username>@<pi_ip_address>:" },
  apt: { file: "computers/os/updating.adoc", fact: "sudo apt update, sudo apt full-upgrade, sudo apt install -y <package-name>" },
  interfaces: { file: "computers/configuration/interfaces.adoc", fact: "sudo raspi-config → 3 Interface Options → I4 SPI / I5 I2C / I6 Serial Port, 바꾼 뒤 다시 시작. 기본 UART는 /dev/serial0. 모든 UART는 3.3V" },
  gpio: { file: "computers/raspberry-pi/gpio-on-raspberry-pi.adoc", fact: "GPIO 핀은 3.3V로 동작하고 5V를 견디지 못한다" },
  gpiozero: { file: "computers/os/using-gpio.adoc", fact: "from gpiozero import LED, Button" },
  venv: { file: "computers/os/using-python.adoc", fact: "pip는 가상 환경 안에서만. python -m venv <env-name>, --system-site-packages" },
  picamera2: { file: "accessories/camera/libcamera-python.adoc", fact: "sudo apt install -y python3-picamera2 --no-install-recommends, from picamera2 import Picamera2, Picamera2().start()" },
  rpicam: { file: "accessories/camera/rpicam-jpeg.adoc", fact: "rpicam-jpeg --output test.jpg, rpicam-hello --list-cameras" },
  connect: { file: "computers/configuration/interfaces.adoc", fact: "rpi-connect on" }
} as const;
const cite = (key: keyof typeof SOURCES) => src(SOURCES[key].file);

export type BundleFile = { name: string; label: string; content: string; mimeType: string };
const md = "text/markdown; charset=utf-8";
const txt = "text/plain; charset=utf-8";
const one = (t: string) => t.replace(/[\r\n]+/g, " ");
const ident = (t: string) => t.replace(/[^A-Za-z0-9_]/g, "_").replace(/^([0-9])/, "_$1").toUpperCase() || "SIGNAL";

/** 이 장치가 서비스·폴더 이름에 쓰는 짧은 이름 */
const slug = (unit: DesignUnit) => unit.id.replace(/_/g, "-");
const serviceName = (unit: DesignUnit) => `dalgeurak-${slug(unit)}.service`;
const APP_DIR = "dalgeurak";
const isPi = (unit: DesignUnit) => isRaspberryPi(unit.board);
/** 라즈베리 파이가 아닌 보드의 파일마다 붙이는 말. 확인하지 않은 명령을 확인된 것처럼 적지 않는다 */
const otherNote = (unit: DesignUnit) => `${one(unit.board)}의 방법은 달그락이 확인하지 않았어요. 제조사 공식 문서에서 찾아 해요`;

/** 라즈베리 파이가 아닌 보드: 이름과 순서만 말하고, 보드마다 다른 것은 공식 문서에서 찾게 한다 */
function osGuideOther(unit: DesignUnit, linux: LinuxSetup, folder: string): string {
  return `# ${unit.name} · 운영체제 준비 (첫 부팅 전)

확인 필요: ${otherNote(unit)}. 아래는 어느 리눅스 보드에서나 같은 순서만 적었어요.

## 1. 제조사 문서에서 찾을 것
- [ ] 이 보드에 맞는 운영체제 파일과 내려받는 곳. 데비안이나 우분투 계열이면 설정 파일(\`${SETUP_FILE}\`)을 그대로 쓸 수 있어요.
- [ ] 운영체제를 넣는 곳(microSD 카드, eMMC, SSD)과 넣는 프로그램
- [ ] 전원의 전압·전류와 꽂는 단자
- [ ] 첫 부팅 때 화면과 키보드가 필요한지
${linux.interfaces.length ? `- [ ] 켜는 방법: ${linux.interfaces.map((i) => interfaceLabel(i)).join(", ")}\n` : ""}
## 2. 처음 켤 때 정할 값
| 항목 | 넣을 값 |
|---|---|
| 기기 이름(hostname) | \`${linux.hostname}\` |
| 사용자 이름·비밀번호 | **직접 정해요**. 이 파일에는 적지 않아요 |
| 네트워크 | ${linux.wifi ? "집 와이파이. 이름과 비밀번호는 **직접 넣어요**" : "랜선"} |
| 원격 접속(SSH) | 켜요 · ${linux.sshAuth === "public_key" ? "열쇠로 들어가요" : "비밀번호로 들어가요"} |

다음은 \`${folder}02-원격-접속-점검표.md\`를 따라가요.
`;
}

function remoteChecklistOther(unit: DesignUnit, linux: LinuxSetup): string {
  return `# ${unit.name} · 원격 접속 점검표

위에서부터 하나씩 해 보고, 안 되는 줄에서 멈춰 그 줄을 대장에게 그대로 알려 주세요.
\`<사용자이름>\`은 운영체제를 넣을 때 정한 이름으로 바꿔 넣어요.

- [ ] **1. 기기가 네트워크에 보이나요?** \`ping ${linux.hostname}.local\`. 답이 없으면 공유기 관리 화면에서 주소(IP)를 찾아 이름 대신 써요. 이름으로 찾기가 꺼진 운영체제도 있어요.
- [ ] **2. 원격으로 들어가지나요?** \`ssh <사용자이름>@${linux.hostname}.local\`. 안 되면 화면과 키보드를 꽂고 SSH가 켜졌는지 봐요.
- [ ] **3. 설정 파일을 기기로 옮겨요.** 내 컴퓨터에서: \`scp ${SETUP_FILE} <사용자이름>@${linux.hostname}.local:\`
- [ ] **4. 설정 파일을 한 번 돌려요.** 기기에서: \`bash ${SETUP_FILE}\`. 맨 끝에 "다 됐어요"가 보이면 돼요.
${linux.interfaces.map((i) => `- [ ] **${interfaceLabel(i)}:** 확인 필요. 켜는 방법을 제조사 문서에서 찾아 켜요.\n`).join("")}- [ ] **껐다 켜도 스스로 도나요?** \`sudo reboot\` 뒤에 \`bash ${SETUP_FILE} status\`. "돌고 있어요"가 보이면 돼요.

확인 필요: ${otherNote(unit)}.
`;
}

function osGuide(unit: DesignUnit, linux: LinuxSetup, folder: string, helper: boolean): string {
  if (!isPi(unit)) return osGuideOther(unit, linux, folder);
  return `# ${unit.name} · 운영체제 준비 (첫 부팅 전)

${unit.board}에 넣을 저장 장치(마이크로 SD 카드)에 운영체제를 굽는 순서예요. 공식 도구인 Raspberry Pi Imager를 써요.
Imager가 운영체제를 구울 때 아래 값을 미리 넣어 두면, 모니터와 키보드 없이도 첫 부팅부터 원격으로 들어갈 수 있어요.

## 1. Imager에서 고를 것
1. 기기: ${unit.board}
2. 운영체제: ${helper ? "Raspberry Pi OS (64-bit). 이름에 Lite가 없는 것이에요. 달그락 연결 앱은 바탕 화면에서 로그인해요" : "Raspberry Pi OS Lite (64-bit). 화면을 달 기기면 Lite가 아닌 Raspberry Pi OS (64-bit)"}
3. 저장 장치: 꽂은 SD 카드
4. 저장 장치를 고르면 **Customisation(사전 설정)** 탭이 열려요. 아래 표대로 채워요.

## 2. 사전 설정에 넣을 값

| 탭 | 넣을 값 | 메모 |
|---|---|---|
| Hostname | \`${linux.hostname}\` | 영문·숫자·하이픈만 써요. 같은 공유기에 붙은 노트북에서 \`${linux.hostname}.local\`로 찾아요 |
| Localisation | 사는 곳의 수도 | 시간대·키보드·와이파이 나라 설정이 함께 정해져요 |
| User | 사용자 이름: **직접 정해요** · 비밀번호: **직접 정해요** | 이 파일에는 적지 않아요. 비밀번호는 다른 곳에서 쓰지 않는 것으로, 비밀번호 관리 앱에 적어 두세요 |
| Wi-Fi | ${linux.wifi ? "집 공유기의 이름(SSID)과 비밀번호: **직접 넣어요**" : "쓰지 않아요(유선으로 이어요)"} | 이 파일에는 적지 않아요 |
| Remote access | Enable SSH 켜기 → ${linux.sshAuth === "public_key" ? "**Use public key authentication**" : "**Use password authentication**"} | ${linux.sshAuth === "public_key" ? "내 컴퓨터의 공개 열쇠를 붙여 넣어요. 열쇠가 없으면 아래 3번으로 먼저 만들어요. 비밀번호 없이 열쇠로만 들어가서 더 안전해요" : "위에서 정한 사용자 이름과 비밀번호로 들어가요. 열쇠로 바꾸는 법은 점검표의 끝에 있어요"} |
| Raspberry Pi Connect | 필요하면 켜요 | 브라우저로 화면과 터미널에 들어가는 공식 서비스예요. 계정 연결이 필요해요 |
${linux.interfaces.some((i) => i !== "camera" && knownInterface(i)) ? `| Interfaces & Features | ${linux.interfaces.filter((i) => i !== "camera" && knownInterface(i)).map((i) => interfaceLabel(i)).join(", ")} 켜기 | 기기와 운영체제에 따라 이 탭이 안 보일 수 있어요. 안 보이면 첫 부팅 뒤에 \`sudo raspi-config\`로 켜요(점검표에 있어요) |\n` : ""}
${linux.sshAuth === "public_key" ? `## 3. 공개 열쇠가 없을 때 (내 컴퓨터에서 한 번)
\`\`\`
ssh-keygen
\`\`\`
묻는 말에는 Enter를 눌러 기본값으로 둬요. 만들어진 두 파일 가운데 이름이 \`.pub\`로 끝나는 것이 공개 열쇠예요. 이것만 Imager에 붙여 넣어요.
\`.pub\`가 없는 파일은 비밀 열쇠예요. 어디에도 붙여 넣거나 보내지 않아요.

` : ""}## ${linux.sshAuth === "public_key" ? 4 : 3}. 굽고 처음 켜기
1. Imager에서 쓰기를 끝내고 SD 카드를 ${unit.board}에 꽂아요.
2. 전원을 넣고 2~3분 기다려요(첫 부팅은 오래 걸려요).
3. 다음은 \`${folder}02-원격-접속-점검표.md\`를 따라가요.

## 출처
- Imager 사전 설정 항목: ${cite("imager")}
- 미리 설정한 기기의 첫 부팅과 접속: ${cite("headless")}
- 열쇠 만들기: ${cite("ssh")}
- 확인한 날: ${DOCS_CHECKED}. 화면의 글자는 Imager 판에 따라 조금 다를 수 있어요.
`;
}

function remoteChecklist(unit: DesignUnit, linux: LinuxSetup, folder: string, helper: boolean): string {
  if (!isPi(unit)) return remoteChecklistOther(unit, linux);
  return `# ${unit.name} · 원격 접속 점검표

위에서부터 하나씩 해 보고, 안 되는 줄에서 멈춰 그 줄을 대장에게 그대로 알려 주세요.
\`<사용자이름>\`은 Imager에서 직접 정한 이름으로 바꿔 넣어요.

- [ ] **1. 기기가 네트워크에 보이나요?** 내 컴퓨터의 터미널에서:
  \`\`\`
  ping ${linux.hostname}.local
  \`\`\`
  답이 오면 돼요. 안 오면 공유기 관리 화면에서 기기의 주소(IP)를 찾아 이름 대신 써요.
- [ ] **2. 원격으로 들어가지나요?**
  \`\`\`
  ssh <사용자이름>@${linux.hostname}.local
  \`\`\`
  처음에는 "이 기기를 믿을까요?"를 물어요. yes를 쳐요.${linux.sshAuth === "public_key" ? " 비밀번호를 묻지 않고 들어가지면 열쇠가 맞은 거예요." : " Imager에서 정한 비밀번호를 쳐요."}
${helper ? `- [ ] **3. 달그락 연결 앱을 깔아요.** 달그락 화면의 만들기 탭 '달그락 연결 앱 깔기' 단계를 그대로 따라 해요.
` : `- [ ] **3. 설정 파일을 기기로 옮겨요.** 달그락 화면의 만들기 탭 '설정 넣기' 단계에서 \`${SETUP_FILE}\`를 받아요. 내 컴퓨터에서, 그 파일이 있는 폴더 안에서:
  \`\`\`
  scp ${SETUP_FILE} <사용자이름>@${linux.hostname}.local:
  \`\`\`
- [ ] **4. 설정 파일을 한 번 돌려요.** 기기에 들어간 터미널에서:
  \`\`\`
  bash ${SETUP_FILE}
  \`\`\`
  맨 끝에 "다 됐어요"가 보이면 돼요.
`}${linux.interfaces.length ? `- [ ] **인터페이스를 켜요:** ${linux.interfaces.filter((i) => i !== "camera" && knownInterface(i)).map((i) => interfaceLabel(i)).join(", ") || "켤 것이 없어요"}. \`sudo raspi-config\` → \`3 Interface Options\`에서 켜고 다시 시작해요.${linux.interfaces.includes("camera") ? " 카메라는 따로 켜지 않아요. 케이블을 꽂고 다시 시작하면 스스로 찾아요." : ""}${linux.interfaces.some((i) => !knownInterface(i)) ? ` 확인 필요: ${linux.interfaces.filter((i) => !knownInterface(i)).join(", ")}은(는) 켜는 방법을 달그락이 확인하지 않았어요. 공식 문서에서 찾아 켜요.` : ""}\n` : ""}${linux.interfaces.includes("camera") ? `- [ ] **카메라가 보이나요?**
  \`\`\`
  rpicam-hello --list-cameras
  rpicam-jpeg --output test.jpg
  \`\`\`
  목록에 카메라가 나오고 test.jpg가 생기면 돼요.
` : ""}${helper ? `- [ ] **껐다 켜도 스스로 이어지나요?** \`sudo reboot\` 뒤 2~3분 기다렸다가, 달그락 화면에서 연결이 다시 '연결됨'이 되는지 봐요.
` : `- [ ] **프로그램이 도나요?**
  \`\`\`
  bash ${SETUP_FILE} status
  \`\`\`
  "돌고 있어요"가 보이면 돼요.
- [ ] **껐다 켜도 스스로 도나요?** \`sudo reboot\` 뒤 2~3분 기다렸다가 다시 들어가 위 줄을 한 번 더 봐요.
`}- [ ] **나중에 더 안전하게(안 해도 돼요): 비밀번호 대신 열쇠로 들어가기.** 내 컴퓨터에서 \`ssh-keygen\`을 치고 Enter만 눌러 열쇠를 만들어요. 맥과 리눅스는 이어서 \`ssh-copy-id <사용자이름>@${linux.hostname}.local\`을 쳐요. 그다음부터는 비밀번호를 묻지 않아요. 윈도우에는 이 명령이 없으니 달그락에게 물어봐요.
- [ ] **집 밖에서도 들어가야 하나요?** 공유기의 포트를 열지 않아요. Raspberry Pi Connect(\`rpi-connect on\`)나 사설망 앱을 쓰는 길을 달그락과 정해요.

## 출처
- 이름으로 찾기(mDNS): ${cite("mdns")}
- 원격 접속: ${cite("ssh")} · 파일 옮기기: ${cite("scp")}
- 인터페이스 켜기와 Raspberry Pi Connect: ${cite("interfaces")}
- 카메라 확인: ${cite("rpicam")}
- 이 파일이 있는 폴더: \`${folder || "(작업대 맨 위)"}\`
`;
}

const APT_GUARD = `if ! command -v apt >/dev/null 2>&1; then echo "이 리눅스에는 apt가 없어요. 패키지를 까는 방법을 달그락과 다시 정해요."; exit 1; fi
`;
function setupScript(unit: DesignUnit, linux: LinuxSetup): string {
  const pkgs = linux.packages;
  const pi = isPi(unit);
  const manual = linux.interfaces.filter((i) => i !== "camera" || !pi);
  const menu: Record<string, string> = { i2c: "I5 I2C", spi: "I4 SPI", serial: "I6 Serial Port" };
  return `#!/bin/bash
# ${one(unit.name)} · 첫 부팅 뒤 한 번 돌리는 설정 스크립트 (달그락 대장간이 만든 파일)
# 쓰는 법: 원격 접속으로 기기에 들어가서  bash first-boot-setup.sh
# 비밀번호·토큰은 이 파일에 없어요. 아래 "직접 할 일"에서 사용자가 넣어요.
#
${pi ? "" : `# 확인 필요: ${otherNote(unit)}. 이 스크립트는 apt가 있는 리눅스(데비안·우분투 계열)에서만 돌아요.
# 아래 출처는 Raspberry Pi 문서예요. 이 보드에서 돌려 본 것이 아니에요.
`}# 출처(확인한 날 ${DOCS_CHECKED}):
#   패키지 갱신·설치  ${cite("apt")}
#   파이썬 가상 환경  ${cite("venv")}
${pi ? `#   인터페이스 켜기   ${cite("interfaces")}
#   카메라            ${cite("picamera2")}
` : ""}# mkdir·cp·chmod·sed·tee 같은 줄은 리눅스 어디에나 있는 기본 명령이에요.
set -e
${pi ? "" : APT_GUARD}
echo "[1/5] 패키지 목록을 새로 받아요"
sudo apt update
# 전체 업그레이드는 오래 걸리고 중간에 물어보는 것이 있어서 자동으로 하지 않아요.
# 공식 문서가 권하는 명령: sudo apt full-upgrade  (하기 전에 중요한 파일을 따로 보관해요)

echo "[2/5] 필요한 패키지를 설치해요"
${pkgs.length ? pkgs.map((p) => p === "python3-picamera2"
    ? "sudo apt install -y python3-picamera2 --no-install-recommends"
    : `sudo apt install -y ${p}${VERIFIED_PACKAGES[p] ? "" : "  # 확인 필요: 이 패키지 이름은 달그락이 공식 문서에서 확인하지 못했어요. 설치 전에 이름을 확인해 주세요"}`).join("\n") : "# 설치할 패키지가 없어요"}

echo "[3/5] 프로그램 폴더와 파이썬 가상 환경을 만들어요"
mkdir -p "$HOME/${APP_DIR}"
cp dalgeurak_app.py "$HOME/${APP_DIR}/"
ls contract_*.py >/dev/null 2>&1 && cp contract_*.py "$HOME/${APP_DIR}/"
# 시스템에 깔린 패키지${pi ? "(gpiozero, picamera2)" : ""}를 그대로 쓰도록 --system-site-packages를 붙여요
${pi ? "python" : "python3"} -m venv --system-site-packages "$HOME/${APP_DIR}/env"
if [ ! -f "$HOME/${APP_DIR}/secrets.env" ]; then
  cp secrets.env.example "$HOME/${APP_DIR}/secrets.env"
  chmod 600 "$HOME/${APP_DIR}/secrets.env"
fi

echo "[4/5] 켜지면 자동으로 도는 서비스를 등록해요"
${linux.autostart ? `# 확인 필요: 서비스 파일을 두는 자리(/etc/systemd/system)와 daemon-reload는 systemd 공식 문서(systemd.unit, systemctl)의 내용이에요.
# Raspberry Pi 공식 문서에는 systemctl enable·restart 예만 있어요. 처음이면 달그락과 함께 한 줄씩 확인하고 돌려요.
sed "s|__USER__|$USER|g; s|__HOME__|$HOME|g" ${serviceName(unit)} | sudo tee /etc/systemd/system/${serviceName(unit)} >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable ${serviceName(unit)}
sudo systemctl restart ${serviceName(unit)}` : "# 자동 실행을 쓰지 않기로 했어요. 직접 돌릴 때:  $HOME/" + APP_DIR + "/env/bin/python $HOME/" + APP_DIR + "/dalgeurak_app.py"}

echo "[5/5] 끝났어요. 아래는 직접 할 일이에요"
cat <<'TODO'
────────────────────────────────────────
직접 할 일
${manual.length ? manual.map((i, n) => !pi || !knownInterface(i) ? `${n + 1}. ${interfaceLabel(i)} 켜기: 확인 필요. 켜는 방법을 달그락이 확인하지 않았어요. 공식 문서에서 찾아 켜요` : `${n + 1}. ${interfaceLabel(i)} 켜기: sudo raspi-config → 3 Interface Options → ${menu[i]}${i === "serial" ? " (로그인 셸은 '아니오', 시리얼 포트 하드웨어는 '예')" : ""}`).join("\n") : "- 켤 인터페이스가 없어요."}
${pi && linux.interfaces.includes("camera") ? "- 카메라는 켜는 설정이 따로 없어요. 케이블을 꽂고 다시 시작한 뒤  rpicam-hello --list-cameras  로 확인해요." : ""}
- 비밀 값 넣기: nano ~/${APP_DIR}/secrets.env  (이 파일은 기기 밖으로 보내지 않아요)
- 다 했으면 다시 시작: sudo reboot
확인 필요: 인터페이스를 명령 한 줄로 켜는 방법은 공식 문서에서 확인하지 못해 이 스크립트에 넣지 않았어요.
────────────────────────────────────────
TODO
`;
}

function serviceFile(unit: DesignUnit): string {
  return `# ${one(unit.name)} · 켜지면 프로그램을 자동으로 띄우는 서비스 (달그락 대장간이 만든 파일)
# first-boot-setup.sh가 __USER__와 __HOME__을 실제 값으로 바꿔 /etc/systemd/system/${serviceName(unit)} 에 넣어요.
#
# 확인 필요: 이 파일의 항목(Unit·Service·Install, Restart, EnvironmentFile)은 systemd의 것이에요.
# Raspberry Pi 공식 문서에는 서비스 파일을 쓰는 법이 없어서, systemd 공식 문서(systemd.service, systemd.exec)로 확인해 주세요.
# 비밀 값은 여기에 적지 않아요. EnvironmentFile이 가리키는 secrets.env에만 둬요.
[Unit]
Description=Dalgeurak ${slug(unit)} app
After=network-online.target
Wants=network-online.target

[Service]
User=__USER__
WorkingDirectory=__HOME__/${APP_DIR}
EnvironmentFile=__HOME__/${APP_DIR}/secrets.env
ExecStart=__HOME__/${APP_DIR}/env/bin/python __HOME__/${APP_DIR}/dalgeurak_app.py
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
`;
}

function secretsExample(unit: DesignUnit, linux: LinuxSetup, ai: AiSetup | undefined): string {
  const slots = [...linux.secrets];
  if (ai?.kind === "coding_agent" && !slots.some((s) => /KEY|TOKEN/.test(s.name))) slots.push({ name: "AGENT_API_KEY", purpose: "코딩 에이전트가 쓰는 계정 열쇠", how: "그 서비스의 계정 화면에서 이 기기 전용으로, 권한이 가장 좁은 열쇠를 새로 만들어 넣어요. 기기를 잃어버리면 그 열쇠만 바로 지워요." });
  return `# ${one(unit.name)} · 비밀 값을 넣는 자리 (달그락 대장간이 만든 파일)
# 이 파일에는 값이 없어요. 기기 안의 ~/${APP_DIR}/secrets.env 에만 사용자가 직접 넣어요.
# 값을 달그락 대화나 작업대 파일, 코드 저장소에 붙여 넣지 않아요.
# 넣는 법: 기기에 원격으로 들어가서  nano ~/${APP_DIR}/secrets.env
# 한 줄에 하나씩  이름=값  으로 적어요(따옴표 없이).
${slots.length ? slots.map((s) => `\n# ${one(s.purpose)}\n# 넣는 방법: ${one(s.how)}\n${s.name}=`).join("\n") : "\n# 지금은 넣을 비밀 값이 없어요. 생기면 대장에게 말해요. 이름과 넣는 방법을 여기에 적어 드려요."}
`;
}

/** 파이썬에서 쓰는 데이터 약속: 한 줄 읽기와 만들기. 형식 규칙은 lib/contract.ts의 검사와 같다 */
export function contractPy(c: DataContract, blueprint: BuildBlueprint | null | undefined): string {
  const table = c.messages.map(({ id, direction, prefix, fields }) => ({ id, direction, prefix, fields: fields.map((f) => ({ name: f.name, type: isLineFormat(c.format) ? lineType(f.type) ?? f.type : f.type })) }));
  const [a, b] = c.between ?? ["device", "app"];
  if (!isLineFormat(c.format)) return otherPy(c, blueprint);
  // 이름표가 t가 아닌 JSON 줄(시작 글자가 {"type":"state" 같은 것)만 따로 적는다
  const tags = c.format === "json" ? Object.fromEntries(c.messages.flatMap((m) => { const { tag } = jsonStart(m); return tag?.key === "t" && tag.value === m.id ? [] : [[m.id, tag ? { [tag.key]: tag.value } : {}]]; })) : {};
  return `# 데이터 약속: ${one(partnerName(blueprint, a))} ↔ ${one(partnerName(blueprint, b))} (달그락 대장간이 만든 파일. 손으로 고치지 말고 약속을 고쳐 다시 받아요)
# 방식: ${c.transport}${c.baud ? ` · ${c.baud}bps` : ""} · 형식: ${c.format} · 한 줄 = 메시지 하나
# device_to_app = ${one(partnerName(blueprint, a))} → ${one(partnerName(blueprint, b))}, app_to_device = 그 반대
import json

BAUD = ${c.baud ?? "None"}
FORMAT = ${JSON.stringify(c.format)}
MESSAGES = json.loads(${JSON.stringify(JSON.stringify(table))})


def _cast(kind, raw):
    if kind == "int":
        return int(raw)
    if kind == "float":
        return float(raw)
    if kind == "bool":
        return raw in ("1", "true", True, 1)
    return raw


def parse_line(raw, direction=None):
    """한 줄을 읽어 {"id": ..., 값들}로 돌려줘요. 약속에 없는 줄은 None."""
    line = raw.strip()
    found = None
    for m in MESSAGES:
        if direction and m["direction"] != direction:
            continue
        if line.startswith(m["prefix"]) and (found is None or len(m["prefix"]) > len(found["prefix"])):
            found = m
    if found is None:
        return None
    values = {}
    try:
        if FORMAT == "json":
            data = json.loads(line)
            for f in found["fields"]:
                values[f["name"]] = data[f["name"]]
        elif FORMAT == "csv":
            rest = line[len(found["prefix"]):].lstrip(",").split(",")
            for f, item in zip(found["fields"], rest):
                values[f["name"]] = _cast(f["type"], item.strip())
        else:
            for part in line.split(";"):
                key, _, item = part.partition("=")
                values[key.strip()] = item.strip()
            for f in found["fields"]:
                values[f["name"]] = _cast(f["type"], values[f["name"]])
    except (KeyError, ValueError):
        return None
    values["id"] = found["id"]
    return values


def make_line(message_id, **values):
    """약속대로 한 줄을 만들어요(줄바꿈 포함)."""
    m = next(x for x in MESSAGES if x["id"] == message_id)
    def text(f):
        v = values[f["name"]]
        return ("1" if v else "0") if f["type"] == "bool" else str(v)
    if FORMAT == "json":
        body = ${Object.keys(tags).length ? `dict(json.loads(${JSON.stringify(JSON.stringify(tags))}).get(message_id, {"t": message_id}))` : `{"t": message_id}`}
        body.update({f["name"]: values[f["name"]] for f in m["fields"]})
        return json.dumps(body, separators=(",", ":")) + "\\n"
    if FORMAT == "csv":
        return ",".join([m["prefix"]] + [text(f) for f in m["fields"]]) + "\\n"
    return ";".join(f["name"] + "=" + text(f) for f in m["fields"]) + "\\n"
`;
}

/** 줄 형식이 아닌 약속의 파이썬 코드. struct는 바이트를 읽고 만들고, 모르는 형식은 약속만 적는다 */
function otherPy(c: DataContract, blueprint: BuildBlueprint | null | undefined): string {
  const [a, b] = c.between ?? ["device", "app"];
  const text = (t: string | undefined) => (t ?? "").split(/\r?\n/).filter((l) => l.trim()).map((l) => `# ${l}`).join("\n");
  const head = `# 데이터 약속: ${one(partnerName(blueprint, a))} ↔ ${one(partnerName(blueprint, b))} (달그락 대장간이 만든 파일. 손으로 고치지 말고 약속을 고쳐 다시 받아요)
# 방식: ${one(c.transport)}${c.baud ? ` · ${c.baud}bps` : ""} · 형식: ${one(c.format)}
# device_to_app = ${one(partnerName(blueprint, a))} → ${one(partnerName(blueprint, b))}, app_to_device = 그 반대
${c.description ? `${text(c.description)}\n` : ""}${c.messages.map((m) => `# ${m.id} (${m.direction}): ${one(m.description)}${m.channel ? ` · 자리 ${one(m.channel)}` : ""} · ${one(m.fields.map((f) => `${f.name}(${f.type})`).join(", ")) || "값 없음"}${m.example ? ` · 예: ${one(m.example)}` : ""}`).join("\n")}
`;
  if (!isStructFormat(c.format)) return `${head}# 달그락이 모르는 형식이라 읽고 만드는 코드는 만들지 않았어요. 위의 약속대로 직접 써요.\n`;
  const blocks = c.messages.map((m) => {
    const layout = structLayout(m);
    if (!layout) return `# ${m.id}: 크기를 모르는 값이 있어 읽고 만드는 코드를 만들지 않았어요`;
    const names = codeNames(m.fields);
    const fmt = `<${layout.fields.map(({ type }) => `${type.count > 1 || type.kind === "char" ? type.count : ""}${type.py}`).join("")}`;
    let at = 0;
    const reads = layout.fields.map(({ field, type }) => {
      const span = type.kind === "char" ? 1 : type.count; const from = at; at += span;
      return `${JSON.stringify(field.name)}: ${type.kind === "char" ? `v[${from}].split(b"\\0")[0].decode("utf-8", "replace")` : span > 1 ? `list(v[${from}:${at}])` : `v[${from}]`}`;
    });
    const fixed = layout.fields.flatMap(({ field }) => { const v = constantOf(field); return v === null ? [] : [`v[${JSON.stringify(field.name)}] != ${v}`]; });
    const args = layout.fields.flatMap(({ field }, i) => (constantOf(field) === null ? [names[i]] : []));
    const puts = layout.fields.map(({ field, type }, i) => { const v = constantOf(field); return v !== null ? String(v) : type.kind === "char" ? `${names[i]}.encode("utf-8")` : type.count > 1 ? `*${names[i]}` : names[i]; });
    return `def parse_${m.id}(data):
    """바이트 ${layout.bytes}개를 읽어 값들로. 크기나 늘 같은 값이 다르면 None."""
    if len(data) != ${layout.bytes}:
        return None
    v = struct.unpack("${fmt}", data)
    v = {${reads.join(", ")}}
${fixed.length ? `    if ${fixed.join(" or ")}:\n        return None\n` : ""}    return v


def make_${m.id}(${args.join(", ")}):
    """${m.id}의 바이트 ${layout.bytes}개를 만들어요."""
    return struct.pack("${fmt}", ${puts.join(", ")})`;
  });
  return `${head}import struct\n\n\n${blocks.join("\n\n\n")}\n`;
}

const contractPyName = (c: DataContract) => `contract_${(c.between ?? ["device", "app"]).join("_")}.py`;

function appProgram(project: LocalProject, unit: DesignUnit, linux: LinuxSetup, ai: AiSetup | undefined): string {
  const blueprint = project.build!.blueprint;
  const links = linksOf(blueprint).filter((l) => l.from === unit.id || l.to === unit.id);
  const serialLinks = links.filter((l) => l.kind === "uart" || l.kind === "usb");
  const contracts = contractsOfUnit(project, unit.id);
  const pi = isPi(unit);
  const camera = pi && linux.interfaces.includes("camera");
  const pins = unit.firmware.pinAssignments;
  const gpioKinds = !pi ? [] : [...new Set(pins.map((p) => p.role === "digital_input" ? "Button" : p.role === "digital_output" ? "LED" : p.role === "pwm_output" ? "PWMLED" : p.role === "servo" ? "AngularServo" : null).filter(Boolean) as string[])];
  const L: string[] = [
    "#!/usr/bin/env python3",
    `# ${one(unit.name)} · 프로젝트 프로그램의 시작 코드 (달그락 대장간이 만든 파일)`,
    `# 하는 일: ${one(unit.firmware.behavior)}`,
    "# 이 파일은 뼈대예요. 켜지면 서비스가 이 파일을 띄워요. 실제 동작은 소프트웨어 명세(SPEC.md)를 따라 채워요.",
    "# 비밀 값은 코드에 적지 않아요. 서비스가 secrets.env에서 읽어 환경 변수로 넘겨줘요(os.environ).",
    "#",
    ...(pi ? [`# 출처(확인한 날 ${DOCS_CHECKED}):`] : []),
    ...(pi ? [`#   GPIO(gpiozero)  ${cite("gpiozero")}`] : [`# 확인 필요: ${otherNote(unit)}. 핀과 카메라를 쓰는 코드는 넣지 않았어요.`]),
    ...(camera ? [`#   카메라(Picamera2)  ${cite("picamera2")}`] : []),
    ...(pi && serialLinks.length ? [`#   시리얼 포트  ${cite("interfaces")}`] : []),
    "import os",
    "import time",
    ...(gpioKinds.length ? [`from gpiozero import ${gpioKinds.join(", ")}`] : []),
    ...(camera ? ["from picamera2 import Picamera2"] : []),
    ...(serialLinks.length ? ["", "# 확인 필요: 시리얼 통신은 pyserial(import serial)을 쓰는데, 설치 방법(패키지 이름)을 공식 문서에서 확인하지 못했어요.", "# 설치한 뒤 아래 줄의 주석을 풀어요.", "# import serial"] : []),
    ...contracts.map((c) => `import ${contractPyName(c).replace(/\.py$/, "")} as ${`contract_${(c.between ?? []).find((x) => x !== unit.id) ?? "peer"}`}`),
    ""
  ];
  if (pins.length) {
    L.push(pi ? "# ── 핀 (BCM 번호) ──" : "# ── 핀 (설계에 적은 번호) ──");
    for (const p of pins) {
      const n = ident(p.symbol);
      if (!pi) L.push(`# ${n}: ${p.pin}번 핀 · ${one(roleLabel(p.role))}`);
      else if (p.role === "digital_input") L.push(`${n} = Button(${p.pin})  # 내부 풀업`);
      else if (p.role === "digital_output") L.push(`${n} = LED(${p.pin})`);
      else if (p.role === "pwm_output") L.push(`${n} = PWMLED(${p.pin})`);
      else if (p.role === "servo") L.push(`${n} = AngularServo(${p.pin}, min_angle=0, max_angle=180)`);
      else if (!knownRole(p.role)) L.push(`# ${n}: ${p.pin}번 핀 · 쓰임 '${one(p.role)}'. 이 쓰임의 코드는 달그락이 만들지 못해서 직접 써요.`);
      else L.push(`# ${n}: 라즈베리파이에는 아날로그 입력이 없어요. ADC 칩이 필요해요.`);
    }
    L.push("");
  }
  if (camera) {
    L.push("# ── 카메라 ──", "camera = Picamera2()", "camera.start()", "", "", "def take_photo(path):", "    \"\"\"사진 한 장을 path에 저장해요.\"\"\"", "    # 확인 필요: capture_file은 Picamera2 설명서(공식 문서가 가리키는 Picamera2 manual)의 함수예요. 달그락은 이 줄을 실물에서 돌려 보지 않았어요.", "    camera.capture_file(path)", "", "");
  }
  for (const l of serialLinks) {
    const peer = l.from === unit.id ? l.to : l.from;
    const c = contracts.find((x) => x.between?.includes(peer));
    const port = l.kind === "uart" ? (pi ? "/dev/serial0" : "/dev/ttyS0") : "/dev/ttyACM0";
    L.push(`# ── ${one(partnerName(blueprint, peer))}와 통신 (${linkLabel(l.kind)}) ──`,
      l.kind === "uart" && !pi ? "# 확인 필요: 이 보드의 시리얼 포트 이름과 핀의 전압은 제조사 문서에서 확인해 바꿔요. 아래 이름은 자리만 잡아 둔 것이에요." : l.kind === "uart" ? "# 기본 UART는 /dev/serial0 이에요(공식 문서). 라즈베리파이의 UART는 3.3V라서 5V 보드와는 레벨 변환을 거쳐 이어요." : "# 확인 필요: USB로 꽂은 보드의 포트 이름은 보드마다 달라요(/dev/ttyACM0 또는 /dev/ttyUSB0). 꽂은 뒤  ls /dev/tty*  로 확인해 바꿔요.",
      `PORT_${ident(peer)} = "${port}"`,
      `BAUD_${ident(peer)} = ${c?.baud ?? 115200}${c ? "" : "  # 데이터 약속(set_data_contract의 between)을 정하면 그 속도를 따라요"}`,
      "",
      "",
      `def open_${peer}():`,
      "    \"\"\"포트를 열어요. import serial의 주석을 푼 뒤에 써요.\"\"\"",
      `    return serial.Serial(PORT_${ident(peer)}, BAUD_${ident(peer)}, timeout=1)  # noqa: F821`,
      "", "");
  }
  if (ai) {
    L.push("# ── 기기에서 돌리는 AI ──", `# 구성: ${PLACEMENT_LABEL[ai.placement]}`, `# 실행 프로그램: ${ai.runtime ? `${one(ai.runtime.name)} (${ai.runtime.docs.url})` : "아직 정하지 않았어요"}`, "# 부르는 코드는 여기에 넣지 않았어요. 실행 프로그램의 공식 문서를 따라 SPEC.md의 순서로 채워요.", ...(ai.placement === "lan_pc" ? ["AI_HOST = os.environ.get(\"AI_HOST\", \"\")  # 같은 네트워크의 PC 주소. secrets.env에 넣어요"] : []), "");
  }
  L.push("", "def main():", `    print("${slug(unit)} start")`, "    while True:");
  for (const step of unit.firmware.loopSteps) L.push(`        # ${one(step)}`);
  for (const c of contracts) { const peer = (c.between ?? []).find((x) => x !== unit.id) ?? "peer"; L.push(`        # ${one(partnerName(blueprint, peer))}에게서 온 줄 읽기: contract_${peer}.parse_line(line) · 보낼 줄 만들기: contract_${peer}.make_line("<메시지 id>", ...)`); }
  L.push("        time.sleep(0.05)", "", "", "if __name__ == \"__main__\":", "    main()", "");
  return L.join("\n");
}

function aiGuide(project: LocalProject, unit: DesignUnit, ai: AiSetup): string {
  const fit = aiFit(project, unit, ai);
  const other: AiSetup = { ...ai, placement: ai.placement === "on_device" ? "lan_pc" : "on_device" };
  return `# ${unit.name} · 기기에서 돌리는 AI

**무엇을 하나요:** ${ai.purpose}

## 고른 구성: ${PLACEMENT_LABEL[ai.placement]}
${fitText(fit)}

## 다른 구성: ${PLACEMENT_LABEL[other.placement]}
${fitText(aiFit(project, unit, other))}

값이 없어 판정하지 않은 줄은 통과가 아니에요. 적힌 곳에서 값을 확인한 뒤에 정해요.

## 실행 프로그램
${ai.runtime ? `- ${ai.runtime.name}: [${ai.runtime.docs.title}](${ai.runtime.docs.url}) (${ai.runtime.docs.checkedAt} 확인)${ai.runtime.note ? `\n- ${ai.runtime.note}` : ""}\n- 설치와 실행 명령은 위 공식 문서를 그대로 따라요. 달그락 서버는 이 프로그램의 명령을 확인하지 않았어요.` : "- 아직 정하지 않았어요. 사용자와 정한 뒤 공식 문서 링크를 남겨요."}
${ai.model ? `\n## 모델\n- ${ai.model.name}: 필요한 메모리 ${ai.model.ramNeededMb != null ? `${ai.model.ramNeededMb.toLocaleString("ko-KR")}MB` : "확인하지 못함"}, 저장 공간 ${ai.model.storageNeededMb != null ? `${ai.model.storageNeededMb.toLocaleString("ko-KR")}MB` : "확인하지 못함"}${ai.model.source ? ` · 출처 [${ai.model.source.title}](${ai.model.source.url}) (${ai.model.source.checkedAt} 확인)` : " · 출처 없음"}` : ""}
${ai.host ? `\n## PC와 기기\n- PC: ${ai.host.name}\n- 주고받는 길: ${ai.host.talksVia}\n- PC가 꺼져 있을 때 기기가 어떻게 되는지를 명세(SPEC.md)에 꼭 적어요.` : ""}
${ai.memory ? `\n## 기억 구조\n- 저장하는 곳: ${ai.memory.store}\n${ai.memory.keeps.map((k) => `- 남기는 것: ${k}`).join("\n")}\n- 얼마나 오래: ${ai.memory.retention}` : ""}
${ai.remote ? `\n## 원격 조종\n- 들어오는 길: ${ai.remote.how}\n- 할 수 있는 범위: ${ai.remote.scope}\n- 계정 열쇠는 secrets.env에만 두고, 기기를 잃어버리면 그 열쇠부터 지워요.` : ""}
`;
}

/** 리눅스 장치 하나의 설정 묶음 */
export function linuxBundle(project: LocalProject, unit: DesignUnit): BundleFile[] {
  const blueprint = project.build?.blueprint;
  if (!blueprint || unit.platform !== "linux") return [];
  const linux = linuxOf(project, unit);
  const ai = project.unitSetup?.[unit.id]?.ai;
  const folder = bundleDir(blueprint, unit);
  const files: BundleFile[] = [
    { name: "01-OS-준비.md", label: "운영체제 준비", content: osGuide(unit, linux, folder, wantsHelper(project)), mimeType: md },
    { name: "02-원격-접속-점검표.md", label: "원격 접속 점검표", content: remoteChecklist(unit, linux, folder, wantsHelper(project)), mimeType: md },
    { name: "first-boot-setup.sh", label: "첫 설정 스크립트", content: setupScript(unit, linux), mimeType: txt },
    { name: serviceName(unit), label: "자동 실행 서비스", content: serviceFile(unit), mimeType: txt },
    { name: "dalgeurak_app.py", label: "프로그램 시작 코드", content: appProgram(project, unit, linux, ai), mimeType: txt },
    { name: "secrets.env.example", label: "비밀 값 넣는 자리", content: secretsExample(unit, linux, ai), mimeType: txt }
  ];
  if (ai) files.push({ name: "03-AI-구성.md", label: "기기에서 돌리는 AI", content: aiGuide(project, unit, ai), mimeType: md });
  return files;
}

/** 설정 파일에 담을 파일 하나. path는 코드 작업 공간의 경로 */
export type SetupSource = { path: string; content: string };
const EXTRA = "setup-extra.sh";
const INSTALLER = /(^|\/)(install|setup|first-boot-setup)\.sh$/;
const GENERATED = /(^|\/)(01-OS-준비\.md|02-원격-접속-점검표\.md|first-boot-setup\.sh|dalgeurak-[a-z0-9-]+\.service|secrets\.env\.example)$/;

/**
 * 만든 프로그램과 설정을 모두 담은 파일 하나(dalgeurak-setup.sh). 기기로 옮겨 한 번 돌리면 끝난다.
 * 파일을 여러 개 받아 폴더를 맞추거나 묶음을 풀 일이 없다. 같은 파일에 status를 붙이면 도는지 알려 준다.
 *  - 시작 파일은 main.py(없으면 dalgeurak_app.py). 서버가 늘 같은 방법으로 띄운다.
 *  - 코드에 자기 설치 스크립트(install.sh)가 있으면 그것을 부른다: 예전에 만든 코드도 같은 길로 들어간다.
 */
export function setupFile(project: LocalProject, unit: DesignUnit, code: SetupSource[]): string {
  const blueprint = project.build!.blueprint;
  const linux = linuxOf(project, unit);
  const dir = hasUnits(blueprint) ? unitDir(blueprint, unit) : "";
  const starter = linuxBundle(project, unit).find((f) => f.name === "dalgeurak_app.py")!.content;
  // 장치 폴더에 서버가 넣어 둔 안내·예전 스크립트는 싣지 않는다(이 파일이 그 일을 한다)
  const given = (dir ? code.filter((f) => f.path.startsWith(dir) && !GENERATED.test(f.path)).map((f) => ({ ...f, path: f.path.slice(dir.length) })) : code).filter((f) => !/(^|\/)\.\.(\/|$)|^\//.test(f.path) && (!!f.content.trim() || !/\.py$/.test(f.path) || /__init__\.py$/.test(f.path)));
  // 달그락 화면에서 읽는 안내(작업 공간의 README·명세서)와, 핀을 쓰지 않는 기기의 빈 핀 파일은 기기로 옮길 것이 아니다. 코드가 부르는 파일은 남긴다
  const called = (stem: string) => given.some((f) => /\.(py|sh)$/.test(f.path) && !f.path.endsWith(`${stem}.py`) && f.content.includes(stem));
  const mine = given.filter((f) => !(/(^|\/)README\.md$/.test(f.path) && /^# .* · 코드 작업 공간\s*$/m.test(f.content)) && f.path !== "SPEC.md" && !(/(^|\/)dalgrak_pins\.py$/.test(f.path) && !/^PIN_\w+\s*=/m.test(f.content) && !called("dalgrak_pins")));
  const mains = mine.filter((f) => /(^|\/)main\.py$/.test(f.path)).sort((a, b) => Number(b.path.startsWith("firmware/")) - Number(a.path.startsWith("firmware/")) || a.path.length - b.path.length);
  const app = mine.find((f) => /(^|\/)dalgeurak_app\.py$/.test(f.path));
  const pys = mine.filter((f) => /\.py$/.test(f.path) && !/(^|\/)(contract_\w+|dalgrak_pins)\.py$/.test(f.path));
  const entry = (app && app.content !== starter ? app : mains[0] ?? app ?? (pys.length === 1 ? pys[0] : undefined))?.path ?? null;
  const files = entry ? mine : [...mine, { path: "dalgeurak_app.py", content: starter }];
  const main = entry ?? "dalgeurak_app.py";
  const home = main.includes("/") ? main.slice(0, main.lastIndexOf("/") + 1) : "";
  const has = (path: string) => files.some((f) => f.path === path);
  const own = has(`${home}${EXTRA}`) ? undefined : files.find((f) => INSTALLER.test(f.path));
  const named = own ? [...new Set(files.flatMap((f) => [...(/([\w@-]+\.service)$/.exec(f.path)?.slice(1) ?? []), ...(f === own ? [...f.content.matchAll(/([\w@-]+\.service)\b/g)].map((m) => m[1]) : [])]))].filter((n) => !/^(network|multi-user|default|ssh|sshd|systemd)/.test(n)) : [];
  const services = named.length ? named : [serviceName(unit)];
  const secrets = secretsExample(unit, linux, project.unitSetup?.[unit.id]?.ai);
  const quote = (t: string) => `'${t.replace(/'/g, "'\\''")}'`;
  const put = (target: string, content: string, n: number) => {
    let end = `DALGEURAK_END_${n}`;
    while (content.includes(end)) end += "_";
    return `put ${target} <<'${end}'\n${content.replace(/\r\n?/g, "\n").replace(/\n$/, "")}\n${end}`;
  };
  const about = codeAboutOf(project, unit.id);
  return `#!/bin/bash
# ${one(unit.name)} · 설정 파일 (달그락 대장간이 만든 파일)
#   bash ${SETUP_FILE}          프로그램을 깔고, 켜질 때마다 저절로 돌게 해요. 다시 돌려도 괜찮아요
#   bash ${SETUP_FILE} status   지금 돌고 있는지 봐요
${isPi(unit) ? "" : `# 확인 필요: ${otherNote(unit)}. 이 파일은 apt와 systemd가 있는 리눅스(데비안·우분투 계열)에서만 돌아요
`}${about ? `# 하는 일: ${one(about)}\n` : ""}# 프로그램이 놓이는 곳: 기기 안의 ~/${APP_DIR}/code
# 비밀번호와 토큰은 이 파일에 없어요. 기기 안의 ~/${APP_DIR}/secrets.env에만 직접 넣어요.
${isPi(unit) ? `# 출처(확인한 날 ${DOCS_CHECKED}): 패키지 설치 ${cite("apt")} · 파이썬 가상 환경 ${cite("venv")}
` : ""}set -e

APP="$HOME/${APP_DIR}"
CODE="$APP/code"
SERVICES=(${services.map(quote).join(" ")})

state() {
  local bad=0 s
  for s in "\${SERVICES[@]}"; do
    if systemctl is-active --quiet "$s" || systemctl --user is-active --quiet "$s" 2>/dev/null; then
      echo "돌고 있어요: $s"
    else
      bad=1
      echo "아직 돌지 않아요: $s"
      sudo journalctl -u "$s" -n 20 --no-pager 2>/dev/null || true
    fi
  done
  return $bad
}

if [ "$1" = "status" ]; then
  if state; then exit 0; else echo "위의 글을 그대로 복사해 대장에게 붙여 주세요."; exit 1; fi
fi

put() { mkdir -p "$(dirname "$1")"; cat > "$1"; }

${isPi(unit) ? "" : APT_GUARD}echo "[1/4] 필요한 것을 설치해요. 몇 분 걸려요"
sudo apt update
sudo apt install -y ${["python3-venv", ...linux.packages.filter((p) => p !== "python3-venv" && p !== "python3-picamera2")].join(" ")}
${linux.packages.includes("python3-picamera2") ? "sudo apt install -y python3-picamera2 --no-install-recommends\n" : ""}
echo "[2/4] 프로그램 파일을 풀어요"
mkdir -p "$CODE"
${files.map((f, i) => put(`"$CODE"/${quote(f.path)}`, f.content, i + 1)).join("\n")}
if [ ! -f "$APP/secrets.env" ]; then
${put('"$APP/secrets.env"', secrets, 0)}
  chmod 600 "$APP/secrets.env"
fi

${own ? `echo "[3/4] 프로그램에 들어 있는 설치 순서를 돌려요"
( cd "$CODE/$(dirname ${quote(own.path)})" && bash "$(basename ${quote(own.path)})" )

echo "[4/4] 켜질 때마다 저절로 돌게 해요"
sudo systemctl daemon-reload
for s in "\${SERVICES[@]}"; do
  [ -f "/etc/systemd/system/$s" ] && { sudo systemctl enable "$s"; sudo systemctl restart "$s"; } || true
done` : `echo "[3/4] 파이썬 패키지를 준비해요"
python3 -m venv --system-site-packages "$APP/env"
${has(`${home}requirements.txt`) ? `"$APP/env/bin/pip" install -r "$CODE"/${quote(`${home}requirements.txt`)}` : "# 더 깔 파이썬 패키지가 없어요"}
${has(`${home}${EXTRA}`) ? `( cd "$CODE"/${quote(home || ".")} && bash ${EXTRA} )` : "# 따로 할 설치가 없어요"}

echo "[4/4] 켜질 때마다 저절로 돌게 해요"
sudo tee /etc/systemd/system/${serviceName(unit)} >/dev/null <<UNIT
[Unit]
Description=Dalgeurak ${slug(unit)} app
After=network-online.target
Wants=network-online.target

[Service]
User=$USER
WorkingDirectory=$CODE/${home}
EnvironmentFile=$APP/secrets.env
ExecStart=$APP/env/bin/python -u $CODE/${main}
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl ${linux.autostart ? "enable" : "disable"} ${serviceName(unit)}
sudo systemctl restart ${serviceName(unit)}`}

sleep 5
echo "────────────────────────────"
if state; then
  echo "다 됐어요"
else
  echo "프로그램이 아직 돌지 않아요. 위의 글을 그대로 복사해 대장에게 붙여 주세요."
  exit 1
fi
`;
}

/** 설정 묶음이 놓이는 폴더. 장치를 따로 적지 않은 예전 회로는 linux-setup/ */
export const bundleDir = (blueprint: BuildBlueprint, unit: DesignUnit) => hasUnits(blueprint) ? unitDir(blueprint, unit) : "linux-setup/";

export type UnitFile = BundleFile & { id: string; unitId: string; unitName: string; filename: string };

/** 작업대에 두는 장치별 파일: 리눅스 설정 묶음과, 장치 쌍의 데이터 약속 코드 */
export function unitFiles(project: LocalProject | null): UnitFile[] {
  const blueprint = project?.build?.blueprint;
  if (!project || !blueprint) return [];
  const out: UnitFile[] = [];
  for (const unit of unitsOf(blueprint)) {
    const dir = unit.platform === "linux" ? bundleDir(blueprint, unit) : unitDir(blueprint, unit);
    const add = (f: BundleFile) => out.push({ ...f, id: `unit:${unit.id}:${f.name}`, unitId: unit.id, unitName: unit.name, filename: `${dir}${f.name}` });
    for (const f of linuxBundle(project, unit)) add(f);
    for (const c of contractsOfUnit(project, unit.id)) {
      const peer = (c.between ?? []).find((x) => x !== unit.id) ?? "peer";
      const peerName = peer === "peer" ? `다른 ${unit.name}` : EXTERNAL_LABEL[peer] ?? partnerName(blueprint, peer);
      if (unit.platform === "arduino") add({ name: `contract_${peer}.h`, label: `${peerName}와의 데이터 약속 코드`, content: contractHeader(fromSide(c, unit.id), { name: `${project.name} · ${unit.name} ↔ ${peerName}` }, `contract_${peer}`), mimeType: txt });
      else if (codeLang(unit.platform) === "c" && isStructFormat(c.format)) add({ name: `contract_${peer}.hpp`, label: `${peerName}와의 데이터 약속 코드`, content: contractHeader(fromSide(c, unit.id), { name: `${project.name} · ${unit.name} ↔ ${peerName}` }, `contract_${peer}`).replace("#include <Arduino.h>", "#include <stdint.h>\n#include <string.h>"), mimeType: txt });
      else if (codeLang(unit.platform) !== "python") add({ name: `contract_${peer}.md`, label: `${peerName}와의 데이터 약속`, content: pairContractMarkdown(c, [partnerName(blueprint, c.between![0]), partnerName(blueprint, c.between![1])]), mimeType: "text/markdown; charset=utf-8" });
      else add({ name: contractPyName(c), label: `${peerName}와의 데이터 약속 코드`, content: contractPy(c, blueprint), mimeType: txt });
    }
  }
  return out;
}

/** 아두이노 헤더는 "보내는 쪽 = device_to_app"으로 만든다. 이 장치가 쌍의 둘째면 방향을 뒤집어 준다 */
export function fromSide(c: DataContract, unitId: string): DataContract {
  if (c.between?.[1] !== unitId) return c;
  return { ...c, messages: c.messages.map((m) => ({ ...m, direction: m.direction === "device_to_app" ? "app_to_device" : "device_to_app" })) };
}

/** SW 명세서(SPEC.md)에 들어가는 장치별 구성. 장치를 따로 적지 않은 보드 하나짜리 아두이노 설계는 빈 글 */
export function unitsSpecSection(project: LocalProject): string {
  const blueprint = project.build?.blueprint;
  if (!blueprint) return "";
  const units = unitsOf(blueprint);
  if (!hasUnits(blueprint) && !units.some((u) => u.platform === "linux" || project.unitSetup?.[u.id]?.ai)) return "";
  const links = linksOf(blueprint);
  const blocks = units.map((u) => {
    const setup = project.unitSetup?.[u.id];
    const lines = [
      `### ${u.name} (${u.id})${u.count > 1 ? ` · ${u.count}대` : ""}`,
      `- 보드: ${u.board} · 코드: ${platformLabel(u.platform)}`,
      `- 하는 일: ${u.firmware.behavior}`,
      `- 올리는 방법: ${uploadLabel(u.upload.method)}`,
      ...(u.firmware.pinAssignments.length ? [`- 핀(이 보드 기준): ${u.firmware.pinAssignments.map((p) => `${p.symbol}=${p.pin}`).join(", ")}`] : []),
      ...(u.count > 1 ? [`- 한 대마다 다른 값: ${u.instances.map((i) => `${i.label}(${Object.entries(i.settings).map(([k, v]) => `${k}=${v}`).join(", ")})`).join(" · ")}. 코드는 한 벌이고 unit_config 파일의 번호만 바꿔 올려요.`] : []),
      ...links.filter((l) => l.from === u.id || l.to === u.id).map((l) => { const peer = l.from === u.id ? l.to : l.from; return `- 연결: ${partnerName(blueprint, peer)} · ${linkLabel(l.kind)}${contractsOfUnit(project, u.id).some((c) => c.between?.includes(peer)) ? " · 데이터 약속 있음(작업대의 contract 파일만 써서 읽고 보내요)" : " · 데이터 약속 아직 없음"}`; })
    ];
    if (u.platform === "linux") {
      const linux = linuxOf(project, u);
      lines.push(`- 리눅스 설정: 호스트 이름 ${linux.hostname} · 켤 인터페이스 ${linux.interfaces.map((i) => interfaceLabel(i)).join(", ") || "없음"} · 패키지 ${linux.packages.join(", ") || "없음"} · 자동 실행 ${linux.autostart ? "켬" : "끔"}${setup?.linux ? "" : " (회로에서 읽은 기본값이에요)"}`,
        `- 설정 묶음: 작업대의 \`${bundleDir(blueprint, u)}\` 아래 안내를 따라요(01-OS-준비 → 02-원격-접속-점검표). 기기에 넣는 파일은 만들기 탭 '${setupStepName(project)}'에서 받는 ${SETUP_FILE} 하나예요. '확인 필요'가 적힌 줄은 확인된 것이 아니에요.`,
        "- 비밀번호·토큰은 코드와 저장소에 넣지 않아요. 기기 안의 secrets.env에만 사용자가 직접 넣어요.");
    }
    if (setup?.ai) {
      const ai = setup.ai;
      lines.push(`- 기기에서 돌리는 AI: ${ai.purpose}`, `  - 구성: ${PLACEMENT_LABEL[ai.placement]}`, `  - 실행 프로그램: ${ai.runtime ? `${ai.runtime.name} · 공식 문서 ${ai.runtime.docs.url} (${ai.runtime.docs.checkedAt} 확인). 설치와 실행은 이 문서를 그대로 따라요` : "아직 정하지 않았어요. 사용자와 정하고 공식 문서 링크를 남긴 뒤에 구현해요"}`,
        ...(ai.model ? [`  - 모델: ${ai.model.name}`] : []),
        ...(ai.memory ? [`  - 기억 구조: ${ai.memory.store}에 ${ai.memory.keeps.join(", ")} · ${ai.memory.retention}`] : []),
        ...(ai.remote ? [`  - 원격 조종: ${ai.remote.how} · 범위: ${ai.remote.scope}`] : []),
        ...(ai.host ? [`  - PC: ${ai.host.name} · ${ai.host.talksVia}`] : []),
        "  - 조건을 부품 카드 값과 견준 결과('판정 안 함'은 통과가 아니에요):", ...aiFit(project, u, ai).map((f) => `    - ${f.level === "ok" ? "맞아요" : f.level === "short" ? "모자라요" : "판정 안 함"} · ${f.text}`));
    }
    return lines.join("\n");
  });
  return `## 장치별 구성\n${hasUnits(blueprint) ? `이 프로젝트는 코드가 올라가는 장치가 ${units.length}가지예요. 장치마다 따로 만들고 혼자 확인한 뒤에 서로 이어요.\n\n` : ""}${blocks.join("\n\n")}\n`;
}
