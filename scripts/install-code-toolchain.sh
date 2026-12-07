#!/bin/sh
# 서버 컴파일에 쓰는 툴체인을 이미지에 미리 넣는다(Dockerfile의 CODE_TOOLCHAIN 빌드 인자가 부른다).
# 컴파일하는 동안에는 네트워크가 없으므로, 쓸 보드 지원 파일은 모두 여기서 받아 둔다.
#
#   sh scripts/install-code-toolchain.sh "avr esp32"         # 고를 수 있는 것: avr, esp32, rp2040
#
# 크기와 시간은 docs/CODE-WORKSPACE.md 5장에 적어 두었다(esp32가 약 3.9GB로 대부분이다).
set -eu
WANT="${1:-}"
[ -n "$WANT" ] || { echo "툴체인을 넣지 않아요(CODE_TOOLCHAIN이 비어 있음). 서버 컴파일은 꺼진 채로 떠요."; exit 0; }
TC="${CODE_COMPILE_TOOLCHAIN_DIR:-/opt/dalgrak-toolchain}"
CLI_VERSION="${ARDUINO_CLI_VERSION:-1.6.0}"
ESP32_VERSION="${ESP32_CORE_VERSION:-3.3.13}"
AVR_VERSION="${AVR_CORE_VERSION:-1.8.8}"
case "$(uname -m)" in x86_64) ARCH=64bit ;; aarch64) ARCH=ARM64 ;; *) echo "지원하지 않는 CPU: $(uname -m)"; exit 1 ;; esac

apt-get update
# util-linux: 가둘 때 쓰는 unshare·setpriv·prlimit. python3: esp32 코어의 일부 도구가 쓴다.
apt-get install -y --no-install-recommends ca-certificates curl util-linux python3
rm -rf /var/lib/apt/lists/*

mkdir -p "$TC/bin" "$TC/data" "$TC/user" /tmp/tc-dl
curl -fsSL "https://downloads.arduino.cc/arduino-cli/arduino-cli_${CLI_VERSION}_Linux_${ARCH}.tar.gz" | tar -xz -C "$TC/bin" arduino-cli
export ARDUINO_DIRECTORIES_DATA="$TC/data" ARDUINO_DIRECTORIES_USER="$TC/user" ARDUINO_DIRECTORIES_DOWNLOADS=/tmp/tc-dl
URLS=""
for chip in $WANT; do case "$chip" in
  esp32) URLS="$URLS,https://espressif.github.io/arduino-esp32/package_esp32_index.json" ;;
  rp2040) URLS="$URLS,https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json" ;;
esac; done
export ARDUINO_BOARD_MANAGER_ADDITIONAL_URLS="${URLS#,}"
"$TC/bin/arduino-cli" core update-index
for chip in $WANT; do case "$chip" in
  avr) "$TC/bin/arduino-cli" core install "arduino:avr@${AVR_VERSION}" ;;
  esp32) "$TC/bin/arduino-cli" core install "esp32:esp32@${ESP32_VERSION}" ;;
  rp2040) "$TC/bin/arduino-cli" core install rp2040:rp2040 ;;
  *) echo "모르는 종류: $chip (avr, esp32, rp2040 가운데 골라 주세요)"; exit 1 ;;
esac; done
# 내려받은 묶음은 지운다(설치된 것만 남긴다). 가둔 안에서는 누구나 읽기만 한다.
rm -rf /tmp/tc-dl "$TC/data/tmp"
chmod -R a+rX "$TC"
"$TC/bin/arduino-cli" core list
du -sh "$TC"
