import type { DataContract } from "../project-types";

// 기기 쪽 최소 예제(알림 받기 · 데이터 보내기). 서버가 만들어 작업대에 둔다.
// - 열쇠는 비워 둔다. 사람이 달그락 화면에서 한 번 본 열쇠를 자기 기기에만 넣는다.
// - TLS 검증을 끄지 않는다. ESP32는 서버의 루트 인증서를 넣어야 돌고, 비어 있으면 연결하지 않는다.
// 생성 코드라 실제 보드에서 돌려 본 것은 아니다(파일 머리말에 그렇게 적는다).

export const EXAMPLE_FILES = { esp32: "dalgrak_device_esp32.ino", linux: "dalgrak_device_linux.py", secrets: "dalgrak_secrets.h" } as const;

const cstr = (text: string) => text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]/g, "");
const pystr = (text: string) => JSON.stringify(text.replace(/[\r\n]/g, ""));
const hostOf = (origin: string) => { try { return new URL(origin).host; } catch { return "dalgrak.app"; } };

function sampleLine(contract: Pick<DataContract, "messages"> | null | undefined): string | null {
  return contract?.messages.find((m) => m.direction === "device_to_app")?.example ?? null;
}

export function esp32Example(origin: string, contract?: Pick<DataContract, "messages"> | null): string {
  const host = hostOf(origin);
  const sample = sampleLine(contract);
  return `// 달그락 대장간 기기 예제 (ESP32 · 아두이노)
// 하는 일: 30초마다 새 알림을 묻고(없으면 본문 없이 304), 받은 알림을 시리얼로 보여 준 뒤 읽음 처리해요.${sample ? "\n//         10초마다 데이터 약속에 맞는 줄을 보내요." : ""}
// 달그락이 만든 예제예요. 실제 보드에서 돌려 확인한 코드는 아니니 처음에는 시리얼 창을 보며 확인해 주세요.
//
// Wi-Fi 이름·비밀번호·기기 열쇠는 이 파일에 적지 않아요.
// - 달그락의 '보드에 올리기' 화면에서 올릴 때 칸에 넣어요. 그 값은 내 브라우저에서만 펌웨어에 들어가고,
//   달그락 서버와 AI는 보지 못해요. (dalgrak_secrets.h는 달그락이 컴파일할 때 넣어 줘요.)
// - 기기 열쇠: 달그락 '기기 데이터' 화면에서 기기를 만들 때 한 번만 보이는 열쇠예요.
//   기기를 잃어버리면 같은 화면에서 '끊기'를 누르세요. 그 열쇠는 바로 쓸 수 없게 돼요.
// 채울 곳 한 군데: ROOT_CA (비밀 값이 아니에요)
// - ROOT_CA: ${host} 의 루트 인증서(PEM)예요. 컴퓨터 브라우저에서 https://${host} 를 열고
//   주소창의 자물쇠 → 인증서 → 맨 위(루트) 인증서를 PEM으로 내보내 붙여 넣어요.
//   비워 두면 연결하지 않아요. 인증서 확인을 끄는 코드(setInsecure)는 쓰지 않아요.
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>

#include "dalgrak_secrets.h"   // 올릴 때 화면의 칸에 넣은 값이 들어와요

String WIFI_SSID, WIFI_PASS, DEVICE_KEY;   // setup()에서 읽어요. 코드에 값을 적지 마세요
const char* ROOT_CA    = "";   // 채워 주세요 (-----BEGIN CERTIFICATE----- 로 시작)

const char* API = "${cstr(origin)}/api/device/v1";
const unsigned long ASK_EVERY_MS = 30000;   // 1분에 60번까지 물을 수 있어요
${sample ? "const unsigned long SEND_EVERY_MS = 10000;\n" : ""}
WiFiClientSecure tls;
String etag = "";          // 지난번 응답의 표. 그대로면 서버가 304로 답해요
unsigned long lastSeq = 0; // 여기까지 읽었어요
unsigned long askedAt = 0${sample ? ", sentAt = 0" : ""};

bool ready() { return WIFI_SSID.length() > 0 && DEVICE_KEY.length() > 0 && strlen(ROOT_CA) > 0; }

// 알림 한 줄: 순번, 종류, 중요도, 색(RRGGBB), 아이콘, 시각, 제목, 프로젝트 (탭으로 나눔)
void showNotice(const String& line) {
  int at = 0; String part[8];
  for (int i = 0; i < 8; i++) { int tab = line.indexOf('\\t', at); part[i] = tab < 0 ? line.substring(at) : line.substring(at, tab); if (tab < 0) break; at = tab + 1; }
  unsigned long seq = strtoul(part[0].c_str(), nullptr, 10);
  if (seq > lastSeq) lastSeq = seq;
  long color = strtol(part[3].c_str(), nullptr, 16);   // LED를 달았으면 이 색으로 켜요
  Serial.printf("[%s/%s] %s (%s) 색 #%06lX\\n", part[1].c_str(), part[2].c_str(), part[6].c_str(), part[7].c_str(), color);
}

void askNotices() {
  HTTPClient http;
  // 작은 메모리에 맞게: 한 번에 3건, 본문 1024바이트까지
  if (!http.begin(tls, String(API) + "/notifications?fmt=text&limit=3&max_bytes=1024")) return;
  http.addHeader("Authorization", String("Bearer ") + DEVICE_KEY);
  if (etag.length()) http.addHeader("If-None-Match", etag);
  const char* keep[] = { "ETag", "Retry-After" };
  http.collectHeaders(keep, 2);
  int code = http.GET();
  if (code == 200) {
    etag = http.header("ETag");
    String body = http.getString();
    int from = 0; unsigned long before = lastSeq;
    while (from < (int)body.length()) {
      int nl = body.indexOf('\\n', from); if (nl < 0) nl = body.length();
      String line = body.substring(from, nl); from = nl + 1;
      if (line.length() && line[0] != '#') showNotice(line);
    }
    if (lastSeq > before) markRead();
  } else if (code == 401) {
    Serial.println("열쇠가 맞지 않거나 끊긴 기기예요. 달그락 화면에서 확인해 주세요.");
  } else if (code == 429) {
    Serial.println("너무 자주 물었어요. 잠시 쉬어요.");
    delay(http.header("Retry-After").toInt() * 1000UL);
  } else if (code != 304) {
    Serial.printf("알림을 받지 못했어요: %d\\n", code);
  }
  http.end();
}

void markRead() {
  HTTPClient http;
  if (!http.begin(tls, String(API) + "/notifications/read?upTo=" + String(lastSeq))) return;
  http.addHeader("Authorization", String("Bearer ") + DEVICE_KEY);
  http.POST("");
  http.end();
}
${sample ? `
// 데이터 약속에 맞는 한 줄을 보내요. 여러 줄이면 줄바꿈으로 이어 붙여요(한 번에 100줄, 16KB까지).
void sendLine(const String& line) {
  HTTPClient http;
  if (!http.begin(tls, String(API) + "/data")) return;
  http.addHeader("Authorization", String("Bearer ") + DEVICE_KEY);
  http.addHeader("Content-Type", "text/plain");
  int code = http.POST(line);
  if (code != 200) Serial.printf("받아 주지 않았어요 (%d): %s\\n", code, http.getString().c_str());   // 틀린 줄은 이유가 함께 와요
  http.end();
}
` : ""}
void setup() {
  Serial.begin(115200);
  WIFI_SSID = dgkWifiSsid(); WIFI_PASS = dgkWifiPass(); DEVICE_KEY = dgkDeviceKey();
  if (!ready()) { Serial.println("Wi-Fi 값이나 기기 열쇠, ROOT_CA가 비어 있어요. 달그락 화면에서 올릴 때 칸에 넣어 주세요. 비어 있으면 연결하지 않아요."); return; }
  tls.setCACert(ROOT_CA);   // 서버 인증서를 확인해요
  WiFi.begin(WIFI_SSID.c_str(), WIFI_PASS.c_str());
  while (WiFi.status() != WL_CONNECTED) { delay(500); Serial.print("."); }
  Serial.println("\\nWi-Fi 연결됨");
}

void loop() {
  if (!ready() || WiFi.status() != WL_CONNECTED) { delay(1000); return; }
  unsigned long now = millis();
  if (askedAt == 0 || now - askedAt >= ASK_EVERY_MS) { askedAt = now; askNotices(); }
${sample ? `  if (now - sentAt >= SEND_EVERY_MS) { sentAt = now; sendLine("${cstr(sample)}"); }   // 약속의 예시 줄이에요. 실제 값으로 바꿔 주세요\n` : ""}  delay(50);
}
`;
}

export function linuxExample(origin: string, contract?: Pick<DataContract, "messages"> | null): string {
  const sample = sampleLine(contract);
  return `#!/usr/bin/env python3
"""달그락 대장간 기기 예제 (리눅스 미니컴퓨터 · 파이썬 3, 추가 설치 없음)

하는 일: 알림을 오래 물고 받는 길(SSE)로 받아 화면에 보여 주고 읽음 처리해요.
        연결이 끊기면 마지막으로 받은 자리부터 다시 붙어요.${sample ? "\n        --send 로 부르면 데이터 약속에 맞는 줄을 보내요." : ""}
달그락이 만든 예제예요. 실제 기기에서 돌려 확인한 코드는 아니니 처음에는 출력을 보며 확인해 주세요.

열쇠 넣는 법 (코드에 적지 않아요):
  mkdir -p ~/.config/dalgrak && chmod 700 ~/.config/dalgrak
  nano ~/.config/dalgrak/device.key      # 달그락 화면에서 한 번 본 열쇠(dgk_…)를 붙여 넣어요
  chmod 600 ~/.config/dalgrak/device.key
기기를 잃어버리면 달그락 '기기 데이터' 화면에서 '끊기'를 누르세요. 그 열쇠는 바로 쓸 수 없게 돼요.
TLS 인증서는 파이썬 기본 설정대로 확인해요. 확인을 끄는 설정은 쓰지 않아요.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request

API = ${pystr(`${origin}/api/device/v1`)}
KEY_FILE = os.path.expanduser("~/.config/dalgrak/device.key")


def device_key():
    key = os.environ.get("DALGRAK_DEVICE_KEY", "").strip()
    if not key and os.path.exists(KEY_FILE):
        with open(KEY_FILE, encoding="utf-8") as handle:
            key = handle.read().strip()
    if not key:
        sys.exit("열쇠가 없어요. " + KEY_FILE + " 에 넣어 주세요.")
    return key


def call(path, data=None, headers=None, timeout=20):
    request = urllib.request.Request(API + path, data=data, method="POST" if data is not None else "GET")
    request.add_header("Authorization", "Bearer " + device_key())
    for name, value in (headers or {}).items():
        request.add_header(name, value)
    return urllib.request.urlopen(request, timeout=timeout)  # https: 인증서를 확인해요


def show(notice):
    # k 종류, t 제목, p 프로젝트, lv 중요도(info·warn·urgent), c 색(RRGGBB), i 아이콘
    print("[{k}/{lv}] {t} ({p}) 색 #{c}".format(**notice), flush=True)


def mark_read(seq):
    call("/notifications/read", data=json.dumps({"upTo": seq}).encode(), headers={"Content-Type": "application/json"}).close()


def listen():
    last = None
    while True:
        try:
            headers = {"Accept": "text/event-stream"}
            if last is not None:
                headers["Last-Event-ID"] = str(last)
            with call("/notifications/stream", headers=headers, timeout=60) as stream:
                event, data = None, ""
                for raw in stream:
                    line = raw.decode("utf-8").rstrip("\\n")
                    if line.startswith("id:"):
                        last = int(line[3:].strip())
                    elif line.startswith("event:"):
                        event = line[6:].strip()
                    elif line.startswith("data:"):
                        data += line[5:].strip()
                    elif line == "":
                        if event == "notice" and data:
                            show(json.loads(data))
                            mark_read(last)
                        event, data = None, ""
        except urllib.error.HTTPError as error:
            if error.code == 401:
                sys.exit("열쇠가 맞지 않거나 끊긴 기기예요. 달그락 화면에서 확인해 주세요.")
            time.sleep(int(error.headers.get("Retry-After", "10")))
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            time.sleep(5)  # 서버가 4분 30초마다 닫아요. 잠시 뒤 이어 붙어요


def send(lines):
    """데이터 약속에 맞는 줄을 보내요. 한 번에 100줄, 16KB까지. 틀린 줄은 이유가 함께 와요."""
    try:
        with call("/data", data="\\n".join(lines).encode(), headers={"Content-Type": "text/plain"}) as response:
            print(json.loads(response.read()))
    except urllib.error.HTTPError as error:
        print("받아 주지 않았어요:", error.code, error.read().decode("utf-8", "replace"))


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--send":
        send(sys.argv[2:] or [${sample ? pystr(sample) : '"여기에 약속에 맞는 줄"'}])
    else:
        listen()
`;
}
