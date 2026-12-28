# 펌웨어 올리기 · 시리얼 창 · 쉬운 안내 (2차 개편 O4)

> 기준: 2026-11-29. 이 환경에는 실물 보드가 없고 arduino-cli 내려받기가 막혀 있어서, 실물 업로드와 실제 컴파일은 확인하지 못했다. 확인한 것과 못 한 것을 아래에 나눠 적는다.

## '펌웨어' 자리 (2026-12-28 더함)

사람이 펌웨어를 찾는 곳은 하나다. 만들기 맨 위의 '펌웨어' 줄, 문서의 첫 단추, 대장의 말 속 '펌웨어' 단추, 주소의 `?open=firmware`가 모두 같은 자리(`app/firmware-shelf.tsx`)를 연다. 만들기의 '코드 올리기' 단계도 같은 카드(`app/device-firmware.tsx` → `upload-card.tsx`)와 같은 진행(`app/upload-run.ts`)을 쓴다.

- **보드 하나에 한 줄**(`lib/firmware-devices.ts`): 이름, 상태(만드는 중·준비됨·올림·안 됨), 단추 하나. 브라우저가 올리는 보드는 '올리기', 아니면 '받기'와 다음 할 일. '파일 받기'에는 올릴 파일(ESP32는 0x0부터 이어 붙인 한 파일)과 그대로 열리는 스케치 폴더가 있다(`GET /api/projects/[id]/firmware/sketch`).
- **번호는 달그락이 넣는다**(`numberFiles`, `lib/unit-number.ts`): 컴파일하거나 내려줄 사본에만 `UNIT_INDEX`나 같은 이름의 상수(`NODE_ID`)를 적는다. 저장된 코드는 그대로다. 코드가 번호를 읽지 않으면 화면이 알린다.
- **쓰기 전에 어느 보드인지 본다**: 장치가 여럿이면 포트를 늘 고른다. 보드를 한 번 껐다 켜서 첫 줄(`fw=0.1.0 pod unit=1`)을 읽고(`lib/board-identity.ts`, 3.5초), 다른 장치면 "지금 이 보드: 포드 1번"으로 멈춘다. 보드가 말하지 않으면 방금 그 포트에 무엇을 올렸는지로 묻는다. 둘 다 모르면 막지 못한다. 칩이 다르면 쓰기 직전에 멈춘다(`chipMatches`).
- **컴파일 → 올림 → 켜짐 확인**이 끝난 뒤에도 남는다. 올린 뒤 보드를 다시 켜고 14초까지 읽어 설명서와 맞춘다(`lib/boot-check.ts`). USB가 새로 잡히는 보드(S3·C3)는 같은 제조사·제품 번호의 포트가 하나일 때만 이어 읽는다. 답이 없으면 "올렸지만 보드의 답은 못 받았어요"와 눈으로 볼 것, '다시 확인'을 보인다.
- 결과는 올린 기록의 `check`에 남는다(보드가 보낸 줄은 저장하지 않는다). 화면에서 올린 단계는 '됐어요'나 '다음'을 눌러야 끝난다(`flashHeld`). `check`가 없는 예전 기록은 예전처럼 끝난 것으로 본다.
- 실물 보드로는 확인하지 못했다: 리셋 신호, S3·C3의 USB 재연결, 켜짐 줄 읽기.
- 만들기 맨 위에는 '펌웨어' 한 줄이 있고, 전원 끄는 법을 아직 안 정했으면 그 옆에 한 줄로 접혀 선다(`AskCard`의 `fold`). 누르거나 알림에서 오면 그 자리에서 펼친다. 정하기 전까지 막는 것(빌드 시작·회로 확정)은 그대로다.

## 사람에게 보이는 것

작업대 → 파일 → **테스트**를 열면 맨 위에 "펌웨어 올리기" 화면이 있다.

1. 화면이 스스로 길을 고르고 이유를 말한다 (`decideFlashPath`, `lib/firmware-shared.ts`).
   - **이 화면에서**: 크롬·엣지 PC + ESP32 계열 보드 + Arduino 펌웨어(.ino)가 있고, 컴파일을 맡을 곳(켜져 있는 연결 앱 또는 서버 컴파일)이 있을 때. 아무것도 설치하지 않은 사람은 서버 컴파일로 간다(아래 "연결 앱 없이").
   - **Arduino IDE 길**: 휴대폰, 사파리·파이어폭스, ESP32가 아닌 보드, 펌웨어 없음, 컴파일을 맡을 곳이 없음(서버 컴파일이 꺼져 있거나 그 보드의 지원 파일이 서버에 없고 연결 앱도 꺼짐). 이유마다 쉬운 말과 "가장 먼저 할 것" 하나를 보여 준다. 연결 앱을 켜면 10초 안에 화면이 바뀐다.
2. 단계마다 "지금 할 동작 하나 + 그러면 보이는 것 + 그림 자리"(`lib/firmware-steps.ts`). 케이블(충전 전용 함정), 꽂는 구멍, 포트 선택 창에서 고를 줄, 부트 버튼(보드별), 증상별 다음 행동. 그 단계의 버튼은 그 단계 안에 있다.
3. ① 펌웨어 만들기 → 달그락이 쓴 코드(코드 작업 공간)가 있으면 서버가 그 최신 코드를 컴파일하고, 없으면 켜져 있는 연결 앱이 한다. 연결 앱의 도구가 멈추거나 1분 안에 대답하지 않으면 같은 화면에서 서버가 이어받고, 하루 동안 서버가 먼저 한다. 도구가 멈춘 것은 코드 오류로 기록하지 않는다(`toolFault`). 실패하면 오류를 쉬운 말로(파일·줄, 할 일), 원래 글은 접어 둔다.
4. ② 보드 연결하기 → 브라우저의 포트 선택 창. ③ 보드에 올리기 → esptool-js로 진행 막대.
5. 다 올리면 **시리얼 창**이 저절로 열린다. 줄마다 펌웨어 설명의 뜻(정상 ✓ / 주의 △ / 고장 ⚠️ + 할 일)을 붙인다. 명령을 보낼 수 있다(예: `log 2`).
6. 테스트 계획의 기대 줄(`expect.serial`)마다 "✓ 이 줄이 나왔어요 / … 아직 안 나왔어요". **통과는 자동이 아니다.** 사람이 "기대대로 돼요 / 달라요 / 모르겠어요"를 눌러야 근거(대조 결과 + 마지막 줄들)와 함께 테스트 결과로 남는다.
7. 옆에 "이 펌웨어가 하는 일"(켜면 일어나는 일, 줄의 뜻, 정상, 고장 신호).
   올리기가 실패하면 영어 오류 대신 할 일을 보여 준다(`lib/upload-trouble.ts`): 포트를 다른 곳이 쓰는 중, 보드를 못 찾음, 부트 버튼, 선이 빠짐, 권한. '다시 올리기'는 만들어 둔 파일을 그대로 써서 다시 컴파일하지 않는다. 원래 글은 접어 두고, 대화에는 사람의 말로 올리지 않는다(AI는 `get_project`의 `firmware.lastFailure`로 읽는다).
   포트는 한 번에 한 곳만 열 수 있어서, 올리기 전에 이 화면의 시리얼 창을 닫고(`releasePort`) 연결 앱에게도 비켜 달라고 한다(`POST /api/helper/port` → `compile/next`의 `portBusyMs`, 90초).
8. 올린 버전과 시각이 프로젝트에 남는다(`LocalProject.firmware.flashes`). IDE 길에서는 "IDE로 올렸어요"로 남긴다.

## 장치가 여럿인 설계 (2026-12-07 더함)

회로(submit_circuit)에 `units`를 적은 설계는 코드가 올라가는 장치마다 따로 올린다. 구조는 `lib/units.ts`, 리눅스 장치의 설정 묶음은 `lib/units-linux.ts`.

- **장치 고르기**: 장치가 둘 이상이면 화면 맨 위에 장치 단추가 나온다(이름, 보드, 올렸는지). 고른 장치의 보드와 그 장치 폴더(`units/<id>/`)의 코드만 쓴다. 컴파일 요청(`/api/helper/compile`)과 올린 기록(`/api/projects/[id]/firmware`)에 `unitId`가 함께 간다. 장치를 고르지 않은 요청은 거절한다.
- **같은 장치 여러 대**: 코드는 한 벌이고 `unit_config.h`의 `UNIT_INDEX`는 올리거나 내려줄 때 달그락이 그 한 대의 번호로 넣는다(`instance`). 화면에서 어느 한 대인지 고르고, 기록에는 `instance`가 남는다. 한 대마다 올렸는지가 목록으로 보인다.
- **Arduino가 아닌 장치**(리눅스 컴퓨터, 파이썬 보드): 이 화면에서 바로 올리지 않는다. 작업대에 있는 그 장치의 파일 목록(설정 묶음 포함)과 올리는 방법을 보여 주고, 사람이 "옮겨서 실행했어요"를 누르면 `method: "copy"`로 기록한다.
- **AI 도구**: `set_firmware_notes`와 `record_firmware_flash`에 `unitId`(여러 대면 `instance`)를 넣는다. 장치가 여럿인데 빠지면 거절한다.
- 보드가 하나뿐이고 `units`가 없는 예전 설계는 화면도 기록도 예전 그대로다.
- 실물로 확인하지 못한 것: 장치별 올리기 전체(보드가 없다), 리눅스 설정 묶음의 스크립트를 실제 라즈베리 파이에서 돌려 보는 것. 스크립트는 `bash -n`과 `python3 -m py_compile`로 문법만 확인했다.

## 구조

| 자리 | 파일 |
|---|---|
| 보드 표, 길 판단, 기대 줄 대조 (서버·브라우저 공용) | `apps/web/lib/firmware-shared.ts` |
| 컴파일 우체통, 소스 고르기, 컴파일 오류 쉬운 말 (서버) | `apps/web/lib/firmware-flash.ts` |
| 펌웨어 설명·올린 기록 타입과 검사 | `apps/web/lib/firmware-notes.ts` |
| 쉬운 안내 단계·증상 | `apps/web/lib/firmware-steps.ts` |
| 브라우저 올리기(esptool-js)·시리얼 읽기/쓰기 | `apps/web/lib/esp-flasher.ts` |
| 화면 | `apps/web/app/firmware-flash.tsx`, `app/css/firmware.css` (테스트 탭 `plan-views.tsx`에 끼움) |
| 에이전트 도구 | `apps/web/lib/tools/firmware-tools.ts`: `set_firmware_notes`, `record_firmware_flash` |
| 연결 앱 쪽 컴파일(이식용 원본) | `docs/helper-compile/compile.mjs` |

중심 파일에는 최소만 더했다: `project-types.ts`에 `firmware?` 한 줄, `mcp-tools.ts`에 도구 등록·안내·`get_project`의 `firmware` 요약 몇 줄. `next.config.ts`의 `Permissions-Policy`를 `serial=()` → `serial=(self)`로 바꿨다(안 바꾸면 Web Serial이 막힌다).

## 컴파일 우체통 (서버 ↔ 연결 앱)

서버는 컴파일하지 않고 AI도 부르지 않는다. 대화 우체통(`helper-relay.ts`)과 같은 방식이고, **메모리에만** 있다(서버 한 대 전제).

```
화면   POST /api/helper/compile            {projectId} → {jobId, version, board, files}
연결 앱 POST /api/helper/compile/next       (20초 붙들기) → {job: {id, fqbn, core, coreUrl, chip, layout, sketchName, files[]}}
연결 앱 POST /api/helper/compile/<id>       {status: ["…"]}  진행 글
연결 앱 POST /api/helper/compile/<id>       {result: {ok, log, images: [{name, offset, base64}]}}
화면   GET  /api/helper/compile/<id>?from=n  진행 글, 결과(쉬운 말 problems, 파일 크기·sha256)
화면   GET  /api/helper/compile/<id>/binary  바이너리 — 한 번 주면 서버에서 지운다
화면   POST /api/projects/<id>/firmware     {action:"flash", method, ok, version, sha256} 올린 기록
```

- 제한: 파일 5개, 파일당 4MB, 합 6MB(본문은 base64라 읽기 전에 Content-Length로 거른다), 일 10분, 끝난 결과 5분. 한 사람에 한 번에 하나.
- 바이너리는 프로젝트에 저장하지 않는다. 올린 기록에는 앱 이미지의 sha256만 남는다.
- 연결 앱은 대화 고리와 따로 컴파일 고리를 돈다(답을 만드는 중에도 컴파일할 수 있게).
- ESP32 계열 배치: 부트로더 0x1000(ESP32) / 0x0(S3·C3), 파티션 0x8000, boot_app0 0xe000, 앱 0x10000.

## 연결 앱 없이: 서버가 컴파일 (2026-12-25 더함)

아무것도 설치하지 않은 사람도 이 화면에서 만들고 올릴 수 있게, "펌웨어 만들기"(`POST /api/helper/compile`)가 연결 앱이 꺼져 있으면 서버 컴파일로 간다. 서버 컴파일 자체(컴파일 워커, 가두기, 줄 세우기, 상한, 라이브러리 허용 목록, 이미지)는 전부터 있던 것이고 `docs/CODE-WORKSPACE.md` 5장에 있다. 여기서 더한 것은 이 화면을 그 길에 이은 것이다.

| 상황 | 누가 컴파일하나 |
|---|---|
| 연결 앱이 켜져 있음 | 연결 앱(예전 그대로. 응답의 `by: "helper"`) |
| 연결 앱이 꺼져 있고 서버 컴파일을 쓸 수 있음 | 서버(`by: "server"`). `lib/code-space/compile.ts`의 `startFlashCompile` |
| 둘 다 안 됨 | 409 `offline`(예전 그대로) → 화면은 Arduino IDE 길 |

- **화면이 받는 것은 같다.** 서버가 컴파일한 결과도 같은 우체통에 넣으므로, 진행(`GET /api/helper/compile/<id>`), 오류(`result.problems`: 파일·줄·쉬운 말·할 일, `result.log`: 원래 글의 마지막 2만 자), 조각(`/binary`: 한 번만)을 연결 앱 때와 같은 주소·같은 모양으로 받는다. ESP32 계열의 조각은 `bootloader.bin`·`partitions.bin`·`boot_app0.bin`·`app.bin`이고 주소는 보드 표의 `layout` 그대로다.
- **길 고르기**: `GET /api/helper/status`에 `serverCompile: { available, cores }`가 더해졌다. 화면은 `serverCompiles(status.serverCompile, board)`로 "서버가 이 보드를 컴파일해 줄 수 있는가"를 보고 `decideFlashPath`의 `serverCompile`에 넣는다.
- **무엇을 컴파일하나**: 코드 작업 공간이 있고 거기에 그 장치의 `.ino`가 있으면 그것을 컴파일한다(사람과 AI가 고치는 최신 코드. 승인한 회로와 핀이 어긋나면 막는 것과 컴파일 기록도 코드 화면의 컴파일과 같다). 없으면 연결 앱에 건네던 것과 같은 묶음(`sketchFor`)을 쓴다. 연결 앱이 켜져 있을 때는 예전 그대로 `sketchFor`만 쓴다(아래 "남은 일").
- **제한**: 코드 화면의 컴파일·`code_compile`과 같은 장부를 쓴다. 계정당 한 번에 하나, 한 시간 12번·하루 60번(`CODE_COMPILE_PER_HOUR`/`_PER_DAY`). 넘으면 429와 기다릴 시간.
- **코드 탓이 아닌 실패**: 컴파일 서버가 바쁘거나 꺼졌을 때, 시간 상한을 넘겼을 때는 "코드에 고칠 곳이 있어요"가 아니라 그 이유와 할 일을 `problems`에 넣는다(`failCompile`). 바쁨·꺼짐은 횟수에 넣지 않는다. 아는 모양의 오류 줄이 하나도 없으면 "원래 오류 글 보기"를 열라고 안내한다(빈 목록으로 끝나지 않는다).
- **끄기**: 웹 서버의 `CODE_COMPILE=off`. 그러면 이 화면은 예전처럼 연결 앱이 있어야 한다.
- **보드**: 서버가 컴파일하는 보드는 보드 표(`BOARD_FLASH`)에 있는 것이고, 그 가운데 브라우저로 올릴 수 있는 것은 ESP32 계열(`browserFlash`)이다. 회로의 보드가 표에 없으면(NU40·NU87·Nu보드 등) "보드를 모른다"가 아니라 "‘…’ 보드는 아직 서버에서 컴파일해 올리지 못해요"라고 말한다(`unsupportedBoardName`·`unsupportedBoardText`). 보드를 더하려면 `BOARD_FLASH`에 한 줄(FQBN·코어·배치)을 넣고 `services/compile-worker/boards.txt`에 같은 FQBN을 적는다(테스트가 둘을 견준다). 새 코어면 `install-toolchain.sh`에도 넣는다.

확인한 것(이 작업 환경, 2026-12-25): `install-toolchain.sh`를 그대로 돌려(apt 줄만 건너뜀, `ESP32_INDEX_URL`로 색인 파일 위치만 바꿈) arduino-cli 1.6.0, `esp32:esp32` 3.3.13, 라이브러리 26개, 미리 만든 코어를 설치했다. 그 툴체인으로 사만다 저울 시드(ATOMS3 Lite, ESP32-S3)의 펌웨어를 이 화면의 길 그대로(만들기 → 진행 읽기 → 조각 받기) 돌려, `namespace` 수준(네트워크 막힘)에서 4.8초에 네 조각(부트로더 0x0 20000B, 파티션 0x8000, boot_app0 0xe000, 앱 0x10000 294784B)을 받았다. 고칠 곳이 있는 코드는 첫 오류가 파일·줄과 함께 왔다. 다시 해 보기: `DALGRAK_REAL_TOOLCHAIN=<툴체인 폴더> npx vitest run tests/firmware-routes.test.ts`. 확인하지 못한 것: 받은 조각을 실물 보드에 올리는 것(보드가 없다), 운영 서버(Railway)의 워커를 거친 이 길.

## 비밀 값은 올릴 때만 넣는다 (ESP32, 2026-12-25 더함)

Wi-Fi 비밀번호와 기기 열쇠를 소스에 적으면 코드 작업 공간에 남고, AI(모델 회사)와 컴파일하는 곳이 본다. 그래서 소스에는 값이 없는 빈자리만 두고, 값은 사람의 브라우저가 보드에 올리기 직전에 펌웨어에 써 넣는다.

| 단계 | 일어나는 일 | 값을 보는 곳 |
|---|---|---|
| 코드 | 펌웨어가 `#include "dalgrak_secrets.h"`를 넣고 `dgkWifiSsid()` · `dgkWifiPass()` · `dgkDeviceKey()`로 읽는다 | 없음 (값이 없다) |
| 컴파일 | 서버가 헤더를 넣어 준다. 헤더에는 길이가 정해진 자리표시(`@@DGK_SLOT:wifi_pass:####…`)만 있다 | 없음 |
| 올리기 | 화면의 "올릴 때 넣는 값" 칸에 적으면, 브라우저가 앱 이미지 사본의 그 자리에 값을 쓰고 검사 값과 SHA-256을 다시 맞춘 뒤 올린다 | 그 사람의 브라우저와 보드 |

- 코드: `apps/web/lib/device/secret-slots.ts` (헤더 만들기, 빈자리 찾기·채우기, ESP32 이미지의 검사 값), `apps/web/app/firmware-secrets.tsx` (칸), `apps/web/app/firmware-flash.tsx` (올리기 직전에 채우기).
- 자리: Wi-Fi 이름 48바이트, Wi-Fi 비밀번호 80바이트, 기기 열쇠 128바이트(끝의 0 포함). 비워 둔 자리는 0으로 비우고 펌웨어는 빈 글로 읽는다.
- ESP32 앱 이미지는 조각마다의 내용을 XOR한 검사 값(1바이트)과, 붙어 있으면 SHA-256(32바이트)을 부트로더가 켤 때 확인한다. 값을 쓴 뒤 둘 다 다시 계산한다. 이미지가 깨져 있거나 빈자리가 조각 밖에 있으면 채우지 않고 멈춘다(반쯤 고친 펌웨어를 올리지 않는다).
- 값은 화면의 메모리에만 있다. 서버로 보내지 않고, 저장하지 않고, 화면을 닫으면 사라진다. 올린 기록의 지문(sha256)은 값을 넣기 전 이미지의 것이다(지문으로 값을 짐작하지 못하게).
- 사람이 `secrets.h`(또는 `arduino_secrets.h`)에 값을 직접 적었어도: AI가 읽는 길(code_read · code_search · code_edit의 차이 · code_history)에서는 문자열 값이 가려지고, 컴파일하는 곳(서버 워커와 연결 앱)으로 보낼 때도 값이 지워진다(`secrets.example.h`가 있으면 그 내용으로). 가렸으면 "컴파일에 넣지 않았어요"라는 줄이 진행 글과 AI의 결과에 붙는다.
- AI의 지침(`lib/tools/code-tools.ts`, `lib/tools/device-tools.ts`): 비밀 값을 코드에 적지 않고, 대화에 적어 달라고 하지 않는다. 사람이 대화에 적었으면 쓰지 말고 바꾸라고 안내한다.
- Arduino IDE로 올리는 길: 빈자리가 그대로라 값이 비어 있다. 내려받는 묶음과 작업대 예제에는 같은 헤더가 들어 있어 컴파일은 된다. 이 길에서 값을 넣는 방법은 아직 없다(남은 일).
- 한계: (1) 실제 보드에서 확인하지 않았다. 검사 값과 SHA-256 계산은 흉내 낸 이미지로만 확인했다(`tests/secret-slots.test.ts`). 실물 확인 목록에 더했다. (2) 플래시 암호화나 보안 부팅을 켠 보드는 이 방법으로 값을 넣을 수 없다(달그락의 보드 설정은 둘 다 쓰지 않는다). (3) 값은 보드의 플래시에 평문으로 있다. 보드를 손에 넣은 사람은 읽을 수 있으니, 잃어버리면 '기기 데이터'에서 끊고 Wi-Fi 비밀번호를 바꾼다. (4) 사람이 작업 공간의 다른 파일(.ino 등)에 값을 직접 적는 것까지는 막지 못한다.

## 연결 앱(`1dyne/dalgrak-helper`)에 할 일

이 세션은 연결 앱 저장소를 붙이지 못했다(저장소 추가 권한이 거절됨). 그래서 연결 앱 쪽은 **이식용 원본**을 `docs/helper-compile/compile.mjs`에 쓰고 `tests/helper-compile.test.ts`로 시험했다. 옮길 때:

1. `compile.mjs`를 연결 앱에 넣고, 켜질 때 `compileLoop(api, deps)`를 대화 고리와 함께 돌린다.
2. `deps`에 진짜를 넣는다: `run`(child_process.spawn), `download`(fetch → 파일), `extract`(tar/zip 풀기), `toolsDir`(예: `~/.dalgrak/tools`), `findBootApp0`(arduino-cli 데이터 폴더의 `packages/esp32/hardware/esp32/*/tools/partitions/boot_app0.bin`), `mkdtemp`, `writeFile`(폴더 만들기 포함), `readFile`, `listFiles`.
3. `say`는 연결 앱 창에도 한 줄로 찍는다("펌웨어를 만들 도구(arduino-cli)가 없어서 처음 한 번 내려받고 있어요. 1~2분 걸려요.").
4. 라이브러리(`#include <HX711.h>` 같은 것)는 자동 설치하지 않는다. 이름이 같은 다른 라이브러리를 잘못 설치할 수 있어서다. 지금은 화면이 "라이브러리가 없어요 → 달그락에게 알려 주세요"로 안내한다. 자동 설치를 하려면 펌웨어 설명에 라이브러리 이름·버전을 구조로 받는 것부터 정해야 한다.

## 확인한 것 (이 환경, 2026-11-29)

- `npx tsc --noEmit` 통과, `npx vitest run` 51개 파일·401개 통과(9개 건너뜀: Postgres 등 이 환경에 없는 것이 필요한 기존 테스트)(새 테스트: `firmware-flash`, `firmware-routes`, `helper-compile`).
- 단위: 우체통 왕복·남의 일 못 가져감·한 번만 받기·크기/개수/주소/이름 제한, 컴파일 오류 쉬운 말, 기대 줄 대조(숫자·`<무엇>` 자리), 길 판단 5가지, 소스 고르기·버전 읽기, 펌웨어 설명 검사, 쉬운 안내의 모든 단계가 동작·보이는 것·그림 자리를 가짐.
- 경로: 사만다 시드(ATOMS3 Lite)로 화면 → 서버 → 가짜 연결 앱 → 화면(바이너리 한 번) → 올린 기록, 413 거절, 도구 두 개.
- 화면(Playwright, `tests/e2e/firmware-flash.e2e.mjs`): 가짜 시리얼 포트와 가짜 연결 앱으로 21가지 확인 — 연결 앱 꺼짐/사파리/휴대폰이면 IDE 길과 이유, 크롬이면 이 화면 길, 컴파일 오류 쉬운 말, 다시 만들기, 바이너리를 주소대로 올리기에 넘김, 시리얼 줄에 뜻 붙이기, 기대 줄 나옴/아직, 명령 보내기, 누르기 전에는 결과 없음, 누르면 근거와 함께 남음, 버전 기록.

## 실물 확인 목록 (사람이 보드로 해야 함)

아래는 이 환경에서 확인할 수 없었다. 하나씩 해 보고 결과를 적어 주세요.

| # | 할 것 | 확인할 것 |
|---|---|---|
| 1 | 연결 앱에 `compile.mjs`를 넣고 arduino-cli 없는 컴퓨터(맥·윈도 각각)에서 ① 펌웨어 만들기 | 사람이 명령을 치지 않고 arduino-cli와 esp32 코어가 설치되는지, 걸린 시간, 안내 글 |
| 2 | 내려받기 주소 `downloads.arduino.cc/arduino-cli/arduino-cli_latest_<OS>_<ARCH>` | 맥 ARM64·인텔, 윈도 64bit에서 파일 이름이 맞는지 (이 환경은 그 호스트가 막혀 확인 못 함) |
| 3 | 사만다 펌웨어로 ATOMS3 Lite 컴파일 | FQBN `esp32:esp32:m5stack_atoms3:CDCOnBoot=cdc,PartitionScheme=default_8MB`가 받아지는지 (보드 id·옵션 이름은 boards.txt 기억에 기댄 값) |
| 4 | XIAO ESP32S3, ESP32 DevKit V1도 같은 방식으로 | FQBN `esp32:esp32:XIAO_ESP32S3:CDCOnBoot=cdc`, `esp32:esp32:esp32` |
| 5 | 크롬에서 ③ 보드에 올리기 (ATOMS3 Lite) | esptool-js가 붙는지, 옆면 버튼 2초 누르기가 필요한지, 진행 막대, 다 올린 뒤 새 펌웨어로 시작하는지(짧게 리셋 필요?) |
| 6 | 같은 것을 ESP32 DevKit V1에서 | ‘연결 중…’에서 BOOT 버튼이 필요한지, 주소 0x1000 부트로더가 맞는지 |
| 7 | boot_app0.bin을 뺀 경우와 넣은 경우 | 예전에 OTA를 쓴 보드에서 새 앱으로 부팅되는지 |
| 8 | 올린 직후 시리얼 창 | 저절로 열리는지, 115200에서 줄이 나오는지, USB CDC 보드가 리셋 뒤 포트를 다시 잡아야 하는지 |
| 9 | 시리얼 창에서 `log 2` 보내기 | 펌웨어가 줄 끝 `\n`을 받아들이는지(`\r\n`이 필요한 펌웨어가 있는지) |
| 10 | 윈도에서 포트 선택 창 | 목록에 보이는 이름(CP210x, CH340, USB JTAG/serial debug unit)이 안내와 같은지 |
| 11 | 충전 전용 케이블로 일부러 해 보기 | 화면의 ‘포트 선택 창이 비어 있어요’ 안내로 스스로 풀 수 있는지 |
| 12 | 엣지 브라우저 | 크롬과 같이 되는지 |
| 13 | 그림 자리 | 사진·그림을 찍어 넣기(지금은 "그림 자리: …" 글만 있음) |
| 14 | XIAO ESP32C3: 브라우저로 올리기 (2026-12-28 켬, **실물로는 아직 확인 전**). ESP32-C3 SuperMini: 서버 컴파일 뒤 묶음을 받아 Arduino IDE로 올리기 | FQBN `esp32:esp32:XIAO_ESP32C3`, `esp32:esp32:nologo_esp32c3_super_mini`가 받아지는지(boards.txt 3.3.13에서 읽은 값), USB 시리얼이 옵션 없이 켜져 있는지. XIAO는 부트로더 0x0으로 켰다. SuperMini는 실물로 확인한 뒤 `BOARD_FLASH`의 `browserFlash`·`layout`을 켠다 |

- [ ] (비밀 값) ESP32 DevKit과 XIAO ESP32S3에서: `dalgrak_secrets.h`를 쓰는 펌웨어를 만들고, 칸에 Wi-Fi 값을 넣어 올린 뒤 부팅되고(시리얼에 `invalid checksum`·`SHA-256 comparison failed`가 없어야 한다) Wi-Fi에 붙는지. 칸을 비우고 올리면 "값을 넣지 않았어요"가 나오는지.

## 남은 일

- 연결 앱 저장소에 컴파일 고리를 옮기고 같은 브랜치(`o4-web-flash`)로 올리기 — 권한을 받은 세션이 해야 한다.
- 그림 자리의 실제 그림.
- 서버를 여러 대로 늘리면 컴파일 우체통도 대화 우체통과 함께 Postgres/Redis로 옮긴다.
- Arduino 이외 펌웨어(MicroPython `main.py`)는 이 화면에서 다루지 않는다. 피코·UNO·나노는 IDE 길로 간다.
- 연결 앱이 켜져 있을 때 이 화면이 컴파일하는 것은 `sketchFor`(작업 파일의 `.ino`)이고, 서버가 컴파일할 때는 코드 작업 공간이 있으면 그쪽이다. 코드 작업 공간에서 고친 뒤 연결 앱 길로 만들면 고치기 전 코드가 컴파일될 수 있다. 연결 앱 길도 코드 작업 공간을 먼저 보게 맞출지 정해야 한다.
