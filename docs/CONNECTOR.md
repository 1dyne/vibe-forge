# 달그락 대장간 · Claude 커넥터

달그락 대장간을 각자 구독 중인 Claude에서 쓰는 방법입니다. 대화와 설계는 각자의 Claude가 하고, 달그락 대장간 서버는 결과를 저장하고 대시보드로 보여줍니다. 참여자의 대화에는 운영자의 API 비용이 들지 않습니다.

## 구조

```
각자의 Claude (claude.ai 채팅·프로젝트, Claude Code)
   │  MCP 도구 호출 (프로젝트 생성·브레인스토밍 기록·회로 제출·팀 대화 기록 …)
   ▼
달그락 대장간 서버  /api/mcp  (OAuth 로그인; 예전 형식 /api/mcp/<토큰>도 동작)
   │  같은 저장소, 같은 단계 규칙
   ▼
웹 대시보드  /login (이메일·구글)   ← 회로·3D 확인, 승인, 구매·측정 기록, 프로젝트 삭제
```

- 승인 세 가지(회로 방향, 3D 목업, 대장간 입장)는 MCP 도구에 없습니다. 사람이 대시보드에서만 누를 수 있습니다.
- 회로를 제출하면 서버가 배선·펌웨어(.ino)·규칙 검사를 웹 앱과 같은 로직으로 만듭니다. 결정론적 검사 실패는 Claude의 검토로 덮이지 않습니다.
- 회로가 승인된 뒤에는 Claude가 대화만으로 설계를 바꿀 수 없습니다. 사용자가 대시보드에서 “다시 논의”를 눌러야 합니다.
- 참여자는 자기 프로젝트만 봅니다. 운영자(비밀번호 로그인)는 자기 프로젝트만 보고, 참여자 기록은 각자의 링크로만 열리게 암호화돼 있어 볼 수 없습니다 ([`SECURITY.md`](SECURITY.md)).

## 작업 중인 프로젝트 고정 (Claude 프로젝트)

claude.ai 커넥터는 계정 단위라서, 어떤 Claude 프로젝트가 어떤 달그락 프로젝트인지는 **Claude 프로젝트 지침**으로 고정합니다.

- 대시보드 왼쪽 아래 **🔗 Claude 연결**에 그 프로젝트용 지침 문구(달그락 프로젝트 ID 포함)가 있습니다. Claude 프로젝트 지침에 붙여넣으면 그 Claude 프로젝트의 모든 대화가 이 달그락 프로젝트에만 쌓입니다.
- `create_project` 결과에도 같은 문구가 나오고, Claude가 붙여넣으라고 안내합니다.
- Claude는 ID를 모르면 추측하지 않고 목록을 보여주며 묻고, 요청하지 않으면 새 프로젝트를 만들지 않습니다.

## 검색과 부품 출처

Claude 채팅에서 대화하면 Claude의 웹 검색으로 부품, 데이터시트, 가격을 찾을 수 있습니다. 찾은 것은 `record_part_source`로 부품마다 출처 링크, 가격, 확인 날짜가 남고, 대시보드 부품목록에 함께 보입니다. 가격과 재고는 검색 시점 기준이며 구매 전 확인이 필요합니다. 웹 앱 안의 AI 대화에는 검색이 없습니다.

## 소프트웨어 개발 연결 (Claude Code · Codex)

1. 대시보드 **💻 개발 연결**에서 개발 경험 체크리스트(코딩 경험, 쓸 도구, 컴퓨터, 설치된 것)를 채웁니다. Claude가 대화로 물어보고 `set_dev_profile`로 저장할 수도 있습니다.
2. Claude에게 “SW 명세서 만들어줘”라고 하면 SW 달그락이 어떤 코드가 왜 필요한지, 어떤 도구를 쓰는지 경험 수준에 맞춰 설명하고 `write_dev_spec`으로 `SPEC.md`, `CLAUDE.md`(Claude Code용), `AGENTS.md`(Codex용)를 만듭니다. 승인된 회로의 보드·핀 정보가 자동으로 들어갑니다.
3. 💻 개발 연결 화면에 체크리스트에 맞춘 설치 순서, 연결 명령어(Claude Code는 `claude mcp add --transport http dalgeurak <주소>`), 첫 프롬프트가 나옵니다.
4. Claude Code나 Codex가 연결되면 “Claude Code 연결됨 · 마지막 활동”이 표시되고, 구현 중인 Claude가 `log_dev_progress`로 남긴 진행 상황과 하드웨어 확인 요청이 대시보드에 쌓입니다.
5. Codex의 원격 MCP 연결은 버전에 따라 다를 수 있습니다. 안 되더라도 `AGENTS.md`만으로 작업은 진행됩니다.

## 부품 카드 · 규칙 검사 · 조립도 (v0.3)

- **부품 카드** (`apps/web/lib/parts/catalog.ts`): 보드와 부품의 전압, 로직 전압, 인터페이스, I2C 주소, 핀(이름·역할·위치), 치수, 경고, 출처, 확인 날짜. 확인하지 못한 값은 `null`(확인 필요)로 둔다. Claude는 `find_part_cards`로 찾아 `catalogId`를 쓴다.
- **규칙 엔진** (`apps/web/lib/parts/rules.ts`): 서버 코드가 공급 전압·신호 전압 불일치, 전류 합계, 모터의 보드 전원 직결, 핀 중복·역할 오류, I2C 주소 충돌, GND 미연결, LED 직렬 저항 누락, 카드에 없는 부품을 판정한다. `blocked`는 회로·3D 승인, 대장간 입장, 조립 진행을 막는다.
- **문제 카드** (`apps/web/lib/parts/trouble-cards.ts`): 부품·보드 조건으로 단계에 자동으로 붙는다. 정상 범위는 출처가 있을 때만 숫자로 두고, 대시보드에서 측정값을 넣으면 바로 정상/범위 밖을 판정해 결과를 보낸다.
- **실제 부품 조립도**: Wokwi Elements(MIT)로 UNO, Nano, ESP32 DevKit V1, LED, 저항, 버튼, SG90, SSD1306, 부저, 가변저항을 실제 모양으로 그리고, 카드의 핀 위치에 선을 잇는다. 전원은 빨강, GND는 검정. 렌더러가 없는 부품(XIAO, Pico, NU40 DK, FSR, Round Display)은 사각형 "대체 표시"와 안내가 나온다.
- **더 잘게 보기** (`expand_assembly_step`): beginner/micro 세부 단계. 회로에 없는 부품·핀·연결, 회로에 없는 저항값, 계산되지 않은 선 길이는 저장하지 않는다. 회로나 단계가 바뀌면 stale로 표시된다. 대시보드에서 요청하면 `pendingRequests`로 Claude에게 간다.
- **진행 단계와 실시간 작업**: 대시보드에 8단계 진행 체크리스트(설계도 안에 보드 선택 STEP 0~5)와, Claude가 `report_progress`로 보내는 현재 작업 계획·생각 요약, 최근 활동이 보인다.
- **플랫폼**: 라즈베리파이(리눅스)는 .ino 대신 Python(gpiozero) `main.py`, 피코는 MicroPython `main.py`(요청 시 Arduino).
- **단계 되돌리기** (`reset_project_stage`): 완성품 형태부터 또는 설계도부터 다시.

## 운영자: 참여자 초대 (가입 방식은 [`OPERATIONS.md`](OPERATIONS.md))

1. 비밀번호로 로그인 → 왼쪽 아래 **참여자 관리** (`/admin`).
2. 이름을 넣고 **링크 만들기**. 커넥터 주소와 대시보드 링크가 한 번만 표시되니 바로 전달합니다.
3. “웹 안의 AI 대화도 허용”을 켜면 그 참여자는 웹 안의 AI(달그락 AI)도 쓸 수 있습니다(운영자 API 비용, 참여자 잔액에서 뺌). 링크로 초대할 때는 기본이 꺼져 있고, 스스로 가입한 계정은 켜진 채로 시작합니다. 자세한 것은 [`WEB-AI.md`](WEB-AI.md).
4. **링크 중지**를 누르면 그 참여자의 커넥터와 대시보드가 즉시 막힙니다.

## 참여자: claude.ai에서 쓰기

1. claude.ai → 설정 → 커넥터 → **커스텀 커넥터 추가** → 공개 커넥터 주소(`…/api/mcp`)를 붙여넣고 이름을 “달그락 대장간”으로 저장 → **연결** → 뜨는 창에서 내 계정(이메일 또는 구글)으로 로그인하고 **허용**.
2. 새 대화의 + 메뉴에서 달그락 대장간을 켭니다.
3. “달그락 대장간으로 ○○를 만들고 싶어. 프로젝트로 시작해줘.”
4. 대시보드(서비스 주소에 로그인)를 휴대폰이나 PC에서 열어둡니다. Claude가 기록하는 내용이 8초마다 자동으로 반영됩니다.

## 참여자: Claude Code에서 쓰기

```bash
# 가장 간단한 방법 (추가 후 Claude Code에서 /mcp → dalgeurak → Authenticate)
claude mcp add --transport http dalgeurak "https://<서버>/api/mcp"

# 또는 사용 규칙 스킬까지 함께 (플러그인)
export DALGEURAK_CONNECTOR_URL="<받은 커넥터 주소>"
claude
/plugin marketplace add 1dyne/vibe-forge
/plugin install dalgeurak-forge@dalgeurak
```

## MCP 도구

| 도구 | 하는 일 |
|---|---|
| `dalgeurak_guide` | 단계·역할·기록 규칙 |
| `list_projects` · `get_project` | 내 프로젝트와 현재 상태, 다음 할 일 |
| `create_project` | 아이디어로 새 프로젝트 |
| `record_brainstorm` | 브레인스토밍 한 턴 기록 (설계 슬롯·할 일 갱신) |
| `set_maker_profile` | 핵심 동작·보유 도구·펌웨어 경험 |
| `submit_circuit` | 첫 목업 회로 + 분리된 검토 제출 → 배선·펌웨어·규칙 검사 생성 |
| `set_team` | 함께할 달그락(HW·SW·ME·ID) |
| `log_team_turn` | 대장간 팀 대화 한 턴, 작업 파일 저장 |
| `record_task_result` · `set_purchase_status` | 사용자가 한 측정·실행 결과, 부품 구매 상태 |
| `record_part_source` | 웹 검색·링크로 찾은 부품 출처, 가격(검색 시점), 확인 날짜 |
| `set_dev_profile` | 개발 경험 체크리스트 |
| `set_sw_brief` | 앱 맡기는 법(내 요청대로 · 알아서)과 사용자가 한 말 |
| `write_dev_spec` | SW 명세서 → SPEC.md · CLAUDE.md · AGENTS.md |
| `log_dev_progress` | Claude Code·Codex에서 구현 진행·막힌 점·하드웨어 확인 요청 |

## 한계

- 웹 앱 안의 AI 대화에는 검색이 없습니다. 검색은 Claude 채팅에서 하고 출처를 기록합니다.
- 웹 화면이 사용자 컴퓨터의 Claude Code·Codex를 직접 조종하지는 않습니다. 설치·연결 안내와 명세서를 주고, 연결된 뒤의 진행 기록을 보여줍니다.
- 3D는 치수 기반 회전 목업(OpenSCAD)이며 정밀 CAD·STL 검증은 별도입니다.
- Claude가 만든 파일(STL, 3MF, DXF, PDF, zip 등)은 `put_project_file`로 프로젝트에 넘깁니다. 프로젝트의 자세히 보기 > 파일에서 내려받습니다.
- 이미지 첨부는 웹 채팅에서만 저장됩니다. Claude에 올린 이미지는 Claude가 읽고 내용을 기록합니다.
- 저장소는 서버 볼륨의 JSON 파일입니다. 강연 규모(수십 명)는 충분하지만, 대규모 공개 전에는 Postgres 연결이 필요합니다.
