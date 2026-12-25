#!/bin/sh
# 펌웨어 컴파일에 쓰는 툴체인을 이미지에 미리 넣는다.
# 컴파일하는 동안에는 아무것도 내려받지 않으므로, 쓸 보드 지원 파일(코어)과 라이브러리는 모두 여기서 받아 둔다.
#
#   sh install-toolchain.sh "avr esp32 rp2040"      # 고를 수 있는 것: avr, esp32, rp2040, rp2040-mbed
#
# 부르는 곳: services/compile-worker/Dockerfile(컴파일 워커), 저장소 뿌리의 Dockerfile(웹 서버에서 직접 컴파일할 때만).
# 같은 폴더의 libraries.txt(미리 설치할 라이브러리 허용 목록)와 boards.txt(코어를 미리 만들어 둘 보드)를 읽는다.
# 크기와 시간은 docs/CODE-WORKSPACE.md 5장에 적어 두었다(esp32가 약 3.9GB로 대부분이다).
set -eu
WANT="${1:-}"
[ -n "$WANT" ] || { echo "툴체인을 넣지 않아요(CODE_TOOLCHAIN이 비어 있음). 서버 컴파일은 꺼진 채로 떠요."; exit 0; }
HERE="$(cd "$(dirname "$0")" && pwd)"
TC="${CODE_COMPILE_TOOLCHAIN_DIR:-/opt/dalgrak-toolchain}"
CLI_VERSION="${ARDUINO_CLI_VERSION:-1.6.0}"
ESP32_VERSION="${ESP32_CORE_VERSION:-3.3.13}"
AVR_VERSION="${AVR_CORE_VERSION:-1.8.8}"
RP2040_VERSION="${RP2040_CORE_VERSION:-6.4.0}"
MBED_RP2040_VERSION="${MBED_RP2040_CORE_VERSION:-4.6.0}"
case "$(uname -m)" in x86_64) ARCH=64bit ;; aarch64) ARCH=ARM64 ;; *) echo "지원하지 않는 CPU: $(uname -m)"; exit 1 ;; esac

if [ "${SKIP_APT:-}" != "1" ]; then
  apt-get update
  # util-linux: 가둘 때 쓰는 unshare·setpriv·prlimit. python3: esp32·rp2040 코어의 일부 도구가 쓴다.
  apt-get install -y --no-install-recommends ca-certificates curl util-linux python3
  rm -rf /var/lib/apt/lists/*
fi

DL="$(mktemp -d)"
mkdir -p "$TC/bin" "$TC/data" "$TC/user/libraries" "$TC/cache"
curl -fsSL "https://downloads.arduino.cc/arduino-cli/arduino-cli_${CLI_VERSION}_Linux_${ARCH}.tar.gz" | tar -xz -C "$TC/bin" arduino-cli
export ARDUINO_DIRECTORIES_DATA="$TC/data" ARDUINO_DIRECTORIES_USER="$TC/user" ARDUINO_DIRECTORIES_DOWNLOADS="$DL" ARDUINO_UPDATER_ENABLE_NOTIFICATION=false
CLI="$TC/bin/arduino-cli"
URLS=""
for chip in $WANT; do case "$chip" in
  # 색인 주소가 막힌 곳에서는 ESP32_INDEX_URL로 같은 파일의 다른 주소(또는 file://)를 줄 수 있다
  esp32) URLS="$URLS ${ESP32_INDEX_URL:-https://espressif.github.io/arduino-esp32/package_esp32_index.json}" ;;
  # GitHub 릴리스 주소는 arduino-cli가 받다가 404로 끊길 때가 있다. curl로 여러 번 시도해 받아 두고 그 파일을 가리킨다
  rp2040) curl -fsSL --retry 5 --retry-all-errors --retry-delay 3 -o "$TC/data/package_rp2040_index.json" \
      "https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json"
    URLS="$URLS file://$TC/data/package_rp2040_index.json" ;;
esac; done
# 빈 값으로 두면 arduino-cli가 "Invalid URL"로 멈춘다. 더할 색인이 있을 때만 넣는다
# 주소 여러 개는 빈칸으로 나눈다. 쉼표로 이으면 arduino-cli가 한 주소로 읽어 404가 난다
[ -z "$URLS" ] || export ARDUINO_BOARD_MANAGER_ADDITIONAL_URLS="${URLS# }"
"$CLI" core update-index
for chip in $WANT; do case "$chip" in
  avr) "$CLI" core install "arduino:avr@${AVR_VERSION}" ;;
  esp32) "$CLI" core install "esp32:esp32@${ESP32_VERSION}" ;;
  # 달그락의 Pico 보드 표(rp2040:rp2040:rpipico)가 쓰는 코어
  rp2040) "$CLI" core install "rp2040:rp2040${RP2040_VERSION:+@$RP2040_VERSION}" ;;
  # Arduino가 만든 Pico 코어. 달그락의 보드 표는 쓰지 않는다(색인이 막힌 곳에서 확인용으로 쓴 것)
  rp2040-mbed) "$CLI" core install "arduino:mbed_rp2040@${MBED_RP2040_VERSION}" ;;
  *) echo "모르는 종류: $chip (avr, esp32, rp2040, rp2040-mbed 가운데 골라 주세요)"; exit 1 ;;
esac; done

# 라이브러리: 허용 목록(libraries.txt)에 적힌 것만, 적힌 버전 그대로. 딸린 라이브러리를 알아서 더 받지 않는다(--no-deps).
if [ -f "$HERE/libraries.txt" ] && [ "${SKIP_LIBRARIES:-}" != "1" ]; then
  "$CLI" lib update-index
  grep -v '^[[:space:]]*#' "$HERE/libraries.txt" | grep -v '^[[:space:]]*$' | while IFS= read -r lib; do
    "$CLI" lib install --no-deps "$lib"
  done
fi

# 코어를 미리 만들어 둔다(boards.txt의 보드마다 빈 스케치를 한 번 컴파일). 사용자 코드가 들어가지 않는 부분(core.a)만 남기고,
# 컴파일할 때는 읽기만 한다. 실패해도 설치는 계속한다(없으면 그 보드의 컴파일이 조금 느릴 뿐이다).
if [ -f "$HERE/boards.txt" ] && [ "${SKIP_PREBUILD:-}" != "1" ]; then
  SK="$DL/warm"; mkdir -p "$SK"
  printf 'void setup() {}\nvoid loop() {}\n' > "$SK/warm.ino"
  INSTALLED="$("$CLI" core list | awk 'NR>1 {print $1}')"
  grep -v '^[[:space:]]*#' "$HERE/boards.txt" | grep -v '^[[:space:]]*$' | while IFS= read -r fqbn; do
    core="$(echo "$fqbn" | cut -d: -f1,2)"
    echo "$INSTALLED" | grep -qx "$core" || { echo "건너뜀(코어 없음): $fqbn"; continue; }
    if ARDUINO_BUILD_CACHE_PATH="$TC/cache" HOME="$DL" "$CLI" compile --fqbn "$fqbn" "$SK" >"$DL/warm.log" 2>&1; then echo "코어를 미리 만들었어요: $fqbn"; else echo "경고: 코어를 미리 만들지 못했어요: $fqbn"; tail -5 "$DL/warm.log"; fi
  done
  rm -rf "$TC/cache/sketches"
fi

# 내려받은 묶음은 지운다(설치된 것만 남긴다). 컴파일할 때는 누구나 읽기만 한다.
rm -rf "$DL" "$TC/data/tmp"
chmod -R a+rX,go-w "$TC"
"$CLI" core list
"$CLI" lib list || true
ls "$TC/cache/cores" 2>/dev/null || true
du -sh "$TC"
