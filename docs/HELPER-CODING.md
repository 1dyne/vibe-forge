# 연결 앱의 코드 작업: 웹 쪽 계약

연결 앱([`1dyne/dalgrak-helper`](https://github.com/1dyne/dalgrak-helper))은 사용자 컴퓨터의 Claude Code·Codex로 **프로젝트 작업 폴더**에서 코드를 만들고, 컴파일하고, 보드에 올리고, 리눅스 기기에 설치합니다. 이 문서는 그 일을 웹(이 저장소)이 받아 주는 쪽의 약속입니다. 대화 중계의 기본 흐름은 `docs/HELPER.md`, 펌웨어 컴파일은 `docs/FIRMWARE-FLASH.md`에 있습니다.

원칙 세 가지.

- **허락은 사람만 합니다.** 코딩 권한, 명령 실행, 보드 올리기, 기기 설치는 사람이 두 곳 가운데 한 곳에서 허락합니다: 사용자 컴퓨터의 연결 앱 창, 또는 달그락 화면(로그인한 본인). 화면의 답은 브라우저 로그인으로만 받고, 연결 앱의 증표나 AI의 도구로는 답할 수 없습니다(`/api/helper/asks`). 화면에서 허락하지 못하게 하려면 연결 앱을 `DALGRAK_WEB_APPROVAL=off`로 켭니다. 이 길 때문에 서버가 뚫리면 가짜 허락도 보낼 수 있습니다(연결 앱의 `SECURITY.md`).
- **명령 원문은 저장하지 않습니다.** 그 턴 동안 화면에 보여 주고(서버 메모리), 프로젝트 기록에는 좁은 요약만 남깁니다.
- **모르는 값은 null입니다.** 보드의 컴파일 정보를 지어내지 않습니다.

## 1. 경로

| 경로 | 누가 | 하는 일 |
|---|---|---|
| `POST /api/helper/poll` | 연결 앱 | 인사(hello)와 일 받기. 응답과 일에 `features`가 붙습니다 |
| `POST /api/helper/workspace` | 연결 앱 | 작업 폴더에 내려놓을 SW 작업 파일과 보드 목록 |
| `POST /api/helper/jobs/[id]` | 연결 앱 | 사건 올리기 (`delta` `status` `done` `error` `activity` `approval`) |
| `GET /api/helper/jobs/[id]?from=N` | 화면 | 사건 읽기. `lastEventAt`·`now`가 함께 옵니다 |
| `GET /api/helper/status` | 화면 | 연결 상태. `coding`(코딩 권한), `computer`·`computers`·`takeover`(어느 컴퓨터인가)가 함께 옵니다 |
| `POST /api/helper/control` | 화면 | 컴퓨터 고르기(`choose`), 이어받음 알림 닫기(`dismiss`), 부탁(`wish`). 브라우저 로그인만 받습니다 |

연결 앱이 부르는 경로는 모두 같은 로그인입니다(`lib/helper-auth.ts`: 커넥터와 같은 OAuth 토큰, 그 사람의 기록만 열 수 있는 열쇠). 화면이 부르는 경로는 브라우저 로그인입니다. 브라우저 로그인으로는 사건을 올릴 수 없습니다(401).

### 기능 알림 (`features`)

`/api/helper/poll`의 응답 맨 위와 `job` 안에 `features: ["activity", "approval", "coding", …]`가 있습니다(`lib/helper-relay.ts`의 `HELPER_FEATURES`). 연결 앱은 여기 있는 것만 보냅니다. 옛 서버는 모르는 사건이나 모르는 인사 항목을 400으로 거절하기 때문입니다.

- `activity`: `activity` 사건을 받습니다.
- `approval`: `approval` 사건을 받습니다.
- `coding`: 인사(hello)에 `coding`을 실을 수 있습니다.
- `approval_web`: 물음을 화면에 띄우고 답을 받습니다(`/api/helper/asks`).
- `home`: 인사에 `home: { id, name, autostart, ai, installed, bye? }`를 실을 수 있고, 응답에 `wish: { id, kind }`가 올 수 있습니다(3장의 '화면에서 누른 부탁').
- `lanes`: 여러 일을 함께 합니다. 인사에 `lanes`를 실을 수 있습니다(4장의 '나란히 하기').

## 2. `POST /api/helper/workspace`

요청 `{ "projectId": "<uuid>" }`. 그 밖의 항목이 있으면 400입니다.

응답

```json
{
  "files": [{ "filename": "SPEC.md", "content": "…" }],
  "boards": [{ "name": "ESP32 DevKit V1", "id": "esp32-devkit-v1", "ref": "U1", "kind": "mcu",
               "fqbn": "esp32:esp32:esp32", "core": "esp32:esp32", "coreUrl": "https://…", "coreVersion": "3.3.13", "baud": 115200 }],
  "skipped": [{ "filename": "CLAUDE.md", "why": "파일 하나의 상한(200,000바이트)을 넘어요" }]
}
```

- `files`: `write_dev_spec`이 만든 `SPEC.md`·`CLAUDE.md`·`AGENTS.md`(SW 달그락의 작업 파일 가운데 가장 나중 것)와, 데이터 약속이 있으면 `contract.h`·`contract.ts`·`CONTRACT.md`. 데이터 약속 파일은 저장해 둔 사본이 아니라 지금의 약속에서 새로 만듭니다. 만든 것이 없으면 빈 배열입니다.
- `boards`: 회로의 부품 가운데 부품 카드가 보드인 것. 컴파일 정보(`fqbn` `core` `coreUrl` `coreVersion` `baud`)는 `lib/firmware-shared.ts`의 `BOARD_FLASH` 표에 있는 보드만 채우고, 나머지는 `null`입니다. `kind`는 카드의 플랫폼이 리눅스면 `linux`, 아니면 `mcu`. 카드로 보드를 하나도 찾지 못했으면 설계도의 보드 이름 하나를 `id: null`, 컴파일 정보 전부 `null`로 알립니다. 회로가 없으면 빈 배열이고, 그때 연결 앱은 자기 표로 보드를 찾습니다.
- `skipped`: 상한 때문에 뺀 파일과 이유. 말없이 빼지 않습니다. 연결 앱은 이 항목을 읽어 빠진 파일과 이유를 사용자에게 알립니다(연결 앱 저장소의 vibe-coding 브랜치).

상한 (`lib/helper-workspace.ts`의 `WORKSPACE_LIMITS`): 파일 30개, 파일 하나 200,000바이트(연결 앱이 받는 상한과 같음), 합계 1,000,000바이트, 보드 8개. 파일 이름은 연결 앱이 받는 모양(`^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$`)만 보냅니다.

거절: 로그인 없음 401, 모양 틀림 400, 없는 프로젝트와 남의 프로젝트는 똑같이 404, 너무 잦으면 429(다른 도구 호출과 같은 한도).

## 3. 사건

`POST /api/helper/jobs/[id]`의 `{ "events": [...] }`(한 번에 50개까지).

### `activity`

```json
{ "type": "activity",
  "commands": [{ "command": "arduino-cli version", "by": "ai" }],
  "ops": [{ "op": "bench_compile", "ok": true, "summary": "컴파일: …" }],
  "denied": [{ "what": "rm -rf build", "why": "사용자가 허락하지 않았어요" }],
  "files": ["firmware/esp32/esp32.ino"],
  "removed": [] }
```

- 받을 때는 넉넉히 받고(글 4,000자, 목록 500·2,000개) 담을 때 자릅니다. 길이 하나 때문에 묶음 전체를 거절하면 그 안의 답의 끝(`done`)까지 버려져 화면이 끝없이 기다리기 때문입니다.
- 담는 상한(`lib/helper-activity.ts`의 `ACTIVITY_LIMITS`, 연결 앱의 `activityData`와 같은 숫자): 명령 60개 × 300자, 한 일 40개 × 300자, 하지 않은 것 20개(무엇 300자, 왜 200자), 바뀐 파일 200개, 지워진 파일 100개, 경로 300자.
- 한 턴에 5번까지 받고, 마지막 것을 그 턴의 것으로 봅니다.
- `activity`를 받은 턴에서는 `done` 글의 끝에 붙은 같은 목록(연결 앱의 `activityText`)을 서버가 떼어 냅니다(`stripActivityReport`). 화면에 같은 것이 두 번 보이지 않고, 명령 원문이 기록에 남지 않습니다. `activity`를 보내지 않는 옛 연결 앱의 답은 그대로 둡니다.

**저장 범위.** 프로젝트 기록(그 턴의 답 메시지의 `work`)에는 이것만 남습니다.

| 남기는 것 | 남기지 않는 것 |
|---|---|
| 명령 개수, 하지 않은 것 개수 | 명령 원문 |
| 연결 앱이 스스로 적은 한 일 요약 20개(200자) | 하지 않은 것의 원문과 이유 |
| 바뀐 파일 이름 30개와 전체 개수, 지워진 파일 개수 | 지워진 파일 이름, 30개를 넘는 파일 이름 |

이유: 달그락은 대화 원문을 저장하지 않는 것이 원칙이고, 명령 줄에는 토큰이나 비밀번호 같은 비밀값이 섞일 수 있습니다(`curl -H "Authorization: …"`). "하지 않은 것"의 원문도 대개 명령 줄입니다. 한 일 요약은 연결 앱이 정해진 틀로 적은 글(컴파일, 올리기, 시리얼 읽기, 기기 설치)이라 남깁니다. 자세한 목록은 그 턴이 끝난 화면에서만 볼 수 있고(브라우저 메모리), 새로 고치면 요약만 보입니다. 서버 메모리의 사건은 일이 정리될 때 함께 사라집니다.

남는 한계: 한 일 요약에는 SSH 주소(`pi@raspberrypi.local`)와 시리얼 포트 이름이 들어갑니다. 연결 앱이 `log_dev_progress`로 남기는 진행 기록에도 같은 글이 들어갑니다.

### `approval`

```json
{ "type": "approval", "state": "waiting", "kind": "upload", "label": "firmware/esp32 → /dev/ttyUSB0" }
```

- `state`: `waiting`(사람의 대답을 기다림. `web: true`가 있으면 화면에도 허락 단추가 떠 있음) 또는 결과 `allowed` `denied` `no_answer` `no_window`.
- `kind`: `coding` `command` `upload` `library` `device` `network`. 모르는 값은 `other`로 받습니다.
- `label`: 무엇을 묻는지 한 줄. 300자에서 자릅니다. 기록에 저장하지 않습니다.
- 화면은 마지막 `approval`이 `waiting`인 동안 "연결 앱 창에서 확인을 기다리고 있어요"를 보여 주고, 결과가 오거나 턴이 끝나면 지웁니다.
- `kind: "coding"`의 결과 `allowed`·`denied`는 코딩 권한 상태(켜짐·꺼짐)로도 기억합니다.
- 이 사건은 알림일 뿐입니다. 화면의 허락 단추는 따로 온 물음(`/api/helper/asks`)에 답합니다.
- Codex가 작업 중에 묻는 권한 물음도 연결 앱이 같은 길(자기 창과 화면)로 사람에게 묻습니다.

`approval`을 보내지 않는 예전 연결 앱은 진행 글(`status`)로 알아봅니다: "컴퓨터의 연결 앱 창에서"로 시작하는 진행 글이 오면 기다림 표시를 켜고, 다음 진행 글이나 답 글이 오면 끕니다.

### 코딩 권한 상태 (인사의 `coding`)

`/api/helper/poll`의 인사에 `coding: "on" | "off" | "ask"`를 실을 수 있습니다. `ask`는 아직 묻지 않음(처음 코드 작업 때 묻는다)입니다. 화면은 입력창 아래에 "코딩 권한: 켜짐 / 꺼짐 / 아직 안 물음"을 보여 주고, 연결 앱이 알려 주지 않으면 "확인하지 못함"이라고 적습니다.

### 화면에서 누른 부탁 (`wish`)

사람이 화면에서 연결 앱의 설정을 바꾸는 길입니다. 이름은 정해져 있습니다(`WISH_KINDS`): `coding_on` `coding_off` `autostart_on` `autostart_off` `login_claude` `login_chatgpt` `stop`. 명령이나 경로는 실을 수 없습니다.

- 올리는 곳은 `POST /api/helper/control`뿐이고, 브라우저 로그인과 출처(origin)를 봅니다. 연결 앱의 증표로는 401이고 AI의 도구에는 없습니다.
- 그 컴퓨터의 다음 인사 응답에 한 번만 실립니다. 1분 안에 가져가지 않으면 버립니다. 붙들고 있던 인사는 바로 깨웁니다.
- `coding_on`은 켜지 않고 **묻게 합니다.** 연결 앱이 처음 물을 때와 같은 물음(`/api/helper/asks`, 자기 창)을 띄우고, 사람이 허락해야 켜집니다. 그 컴퓨터에 `DALGRAK_WEB_APPROVAL=off`가 있으면 그 컴퓨터의 창에서만 답할 수 있습니다.
- `home`을 싣지 않는 옛 연결 앱에는 건네지 않습니다(409, `code: "old"`).

### `done`

글은 20,000자까지 담습니다(`DONE_MAX_CHARS`, 연결 앱이 자르는 길이와 같음). 60,000자까지는 거절하지 않고 잘라 담습니다. 한 일 목록은 `activity`로 받으므로 글의 한도를 늘리지 않았습니다.

## 4. 긴 턴

코드 작업 턴은 연결 앱에서 최대 60분입니다(`claude-code.mjs`의 `CODING_TIMEOUT_MS`). Codex로 하는 코드 작업 턴도 60분입니다.

- **소식이 올 때마다 연장.** 일의 유효 시간은 마지막 사건에서 15분입니다(`JOB_IDLE_MS`). `status`·`activity`·`approval`·`delta` 어느 것이든 오면 다시 셉니다.
- **절대 상한 75분**(`JOB_MAX_MS`). 연결 앱의 60분에, 턴을 열 때 코딩 권한을 묻는 시간(5분)과 설계 내려놓기·닫을 때의 기록을 더한 여유 15분입니다. 소식이 계속 와도 넘기지 않습니다.
- 15분 동안 소식이 없으면 "연결 앱에서 오랫동안 소식이 없어 멈췄어요", 절대 상한을 넘기면 "일을 나누어 다시 말해 주세요"를 화면에 알립니다(`error`, `code: "timeout"`).
- 화면은 30초 넘게 조용하거나 2분 넘게 걸리면 "N분째 하고 있어요 · 마지막 소식 N분 전"을 보여 줍니다. 5분 넘게 조용하면 연결 앱 창을 확인하라고 알립니다. 시각은 서버 시계끼리 뺀 값(`now - lastEventAt`)이라 기기 시계가 틀려도 맞습니다.

### 나란히 하기 (`lanes`)

달그락이 펌웨어를 쓰는 동안 사람은 조립하며 대장에게 묻습니다. 연결 앱은 사람의 말에 답하는 자리 하나와 뒤에서 하는 일 둘을 함께 돌립니다.

- **약속.** 연결 앱은 응답의 `features`에 `lanes`가 있을 때만 인사에 `lanes: { background: 2, running: [일의 id…] }`를 싣고, 일하는 동안에도 계속 인사합니다. 첫 인사는 이름표 없이 `wait: false`로 기능만 알아봅니다. 한쪽이라도 옛것이면 지금까지처럼 한 번에 하나만 합니다.
- **사람이 먼저.** 사람의 말은 줄의 맨 앞에 서고, 뒤의 일 때문에 "바빠요"로 거절하지 않습니다. 같은 프로젝트의 같은 방은 한 번에 하나입니다. 뒤의 일은 서버(`hasRoom`)와 연결 앱(`createLanes`)이 각각 둘까지로 막습니다.
- **맡기기.** 만들기 단계에서 대장이 카드를 맡기면(`set_work_board`, `update_work_card`의 `start: true`) 담당 달그락이 뒤에서 바로 시작하고, 대장은 기다리지 않고 "시작·대기·시작하지 못한 까닭"을 받습니다. 사람이 자동 진행을 끈 프로젝트(`auto.on === false`)에서는 시작하지 않습니다. 켜거나 끈 적이 없으면 대장이 부른 카드와 지금 조립에 필요한 펌웨어·앱 카드만 시작합니다(`lib/card-rank.ts`). 웹 AI와 옛 연결 앱에서는 저절로 시작하지 않습니다.
- **대장의 턴에서는 넘깁니다.** 사람의 말에 답하는 턴에서 대장이 `open_workspace`를 부르면 연결 앱이 `POST /api/helper/handoff { jobId, reason, title?, owner? }`로 먼저 묻습니다. `handed: true`면 폴더를 열지 않고 돌려받은 글만 전합니다. `handed: false`이거나 옛 서버(404)면 지금까지처럼 그 턴에서 폴더를 엽니다. 서버의 `code_write`·`code_edit`·`code_remove`·`code_compile`도 같은 규칙으로 넘어갑니다(`lib/handoff.ts`). 뒤에서 하는 일, 웹 안의 AI, 커넥터는 그대로 직접 합니다.
- **담당.** 대장이 카드에 적은 담당을 서버가 파일·장치·일의 이름으로 확인하고, 분명히 어긋난 것만 고칩니다(`lib/card-owner.ts`). 담당을 정하려고 AI를 부르지 않습니다.
- **같은 폴더.** 담당 달그락들은 한 프로젝트의 작업 폴더에서 함께 일합니다(HW는 펌웨어, SW는 앱). 두 방이 같은 코드를 만질 카드는 서버가 앞의 것이 끝난 뒤에 맡깁니다(`lib/dispatcher.ts`의 `sameCode`). 대장은 어느 파일이든 만질 수 있어 폴더가 모두 비었을 때만 직접 고치고, 아니면 기다리지 않고 대화로 답하며 누가 쓰고 있는지 말합니다. 연결 앱 0.8.3까지는 폴더를 한 일만 씁니다. 컴파일 도구와 보드 포트도 한 번에 하나씩 씁니다.
- **돌아오는 일의 추가 칸.** 뒤의 일은 `background: true`, `card`. 사람의 말은 `now`(지금 상황 한 장)와 `delegate`.
- **대화에 남는 것.** 뒤의 일이 끝나면 한 줄(`outcome`)만 보이고, 하는 동안의 말은 그 줄에 접힙니다. 대장의 다음 턴에는 결과가 실립니다.

### 바로 답하기 (`now`)

만들기 단계의 사람 말에는 서버가 '지금 상황'(지금 단계의 부품·선·도구, 다음 단계, 뒤에서 하는 일, 방금 끝난 일. 6,000자까지, `lib/now-brief.ts`)을 붙입니다. 그래서 대장은 `get_project`를 읽지 않고 먼저 답합니다. 연결 앱은 작업 폴더도 열지 않고 답을 시작하고, 파일이나 명령이 필요하면 AI가 `open_workspace`를 불러 그때 엽니다. 더 필요한 것은 `get_project`의 `only`로 그 자리만 읽습니다.

### 끊긴 답

화면은 `GET /api/helper/status`의 `turns`(지금 도는 사람의 말, `askId`)를 보고 어느 기기에서든 그 답에 이어 붙습니다. 말하다가 멈추면 그때까지의 글이 까닭(`cut`)과 함께 물은 말 아래에 남습니다(`lib/turn-save.ts`).

## 5. 올린 기록 (`record_firmware_flash`)

`method`를 받습니다: `ide`(사람이 직접 올렸다고 말함, 기본) 또는 `helper`(연결 앱이 이 컴퓨터에서 올리고 사람이 연결 앱 창이나 달그락 화면에서 허락함). 기록의 `method`는 `web`·`ide`·`helper` 셋이고, 화면의 "마지막으로 올린 것"에 "연결 앱이 내 컴퓨터에서 (연결 앱 창에서 허락)"으로 보입니다. `method`를 보내지 않는 예전 연결 앱은 `note`가 "연결 앱이 이 컴퓨터에서 올렸어요"로 시작하므로 그것으로 `helper`로 적습니다.

## 6. 연결 앱 쪽에 반영된 것

아래 다섯 가지는 연결 앱 저장소의 vibe-coding 브랜치에 들어가 있습니다. 웹은 이것을 보내지 않는 예전 연결 앱과도 그대로 맞물립니다.

1. `approval` 사건 보내기. 묻기 직전에 `{ type: "approval", state: "waiting", kind, label }`을, 대답 뒤에 결과를 보냅니다. `job.features`에 `approval`이 있을 때만 보냅니다.
2. 인사에 `coding` 싣기. 응답의 `features`에 `coding`이 있는 것을 본 뒤부터 싣습니다(옛 서버는 모르는 항목을 400으로 거절합니다).
3. `record_firmware_flash`에 `method: "helper"` 보내기. 도구 목록의 입력 모양에 `method`가 있을 때만 싣습니다.
4. `job.features`에 `activity`가 있으면 답의 끝에 목록 글을 붙이지 않습니다. 20,000자 한도를 답에 온전히 씁니다. 붙여 보내는 예전 연결 앱의 답은 서버가 떼어 냅니다.
5. 긴 침묵에 소식 보내기. 컴파일이나 기기 설치가 오래 걸리는 동안 진행 글을 보내 서버가 멈춘 것으로 보지 않게 합니다(4장의 15분).

함께 들어간 것: `skipped` 읽기(2장), Codex의 권한 물음을 연결 앱 창으로 옮기기(3장), Codex 코드 작업 턴 60분(4장).

이 문서는 웹 쪽 약속입니다. 연결 앱의 코드는 이 저장소에 없으므로, 위 내용은 여기 테스트로 확인하지 않습니다.

## 7. 코드와 테스트

- `apps/web/lib/helper-workspace.ts`, `apps/web/app/api/helper/workspace/route.ts`
- `apps/web/lib/helper-activity.ts`(사건의 모양, 상한, 요약, 목록 글 떼어 내기)
- `apps/web/lib/helper-relay.ts`(유효 시간, 기능 알림, 코딩 권한 상태)
- `apps/web/app/helper-work.tsx`(한 일 접힘 상자, 기다림·마지막 소식 표시), `apps/web/app/helper-composer.tsx`
- `tests/helper-coding.test.ts`

## 그림으로 외형 만들기 (`shape3d`)

`features`에 `shape3d`가 더해졌어요. 인사의 `shape3d` 칸, 일 종류 `shape3d`, 사건 `{ type: "shape3d", ... }`, 취소(`cancel: true`), 올리기 길은 `docs/SHAPE3D.md`에 적었어요.
