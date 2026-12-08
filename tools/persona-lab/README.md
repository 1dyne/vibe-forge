# 페르소나 실험실

AI가 연기하는 사용자(페르소나)를 달그락에 여러 번 태워 보고, 대화 기록과 설계 문서와 화면 사진을 모아 보고서 한 장으로 만드는 도구예요.
두 길을 견줘요. 웹 안의 유료 AI 길은 다루지 않아요.

- 커넥터 길: 바깥의 Claude가 `/api/mcp`로 달그락에 기록해요. 실험실은 Claude Code를 화면 없이(`claude -p`) 돌려서 대장 AI로 써요.
- 연결 앱 길: 사람이 달그락 채팅에 말하면 서버가 그 사람 컴퓨터의 연결 앱으로 넘겨요. 실험실은 브라우저(Playwright)로 채팅에 글을 넣어요.

운영 서버(dalgrak.app)로는 가지 않아요. 주소가 dalgrak.app이면 실행을 멈춰요.

## 들어 있는 것

| 자리 | 내용 |
| --- | --- |
| `data/scenarios.json` | 시나리오 47개(13갈래 + 운영자 아이디어 5개) |
| `data/personas.json` | 페르소나 8명(화면 크기, 참을성, 말투) |
| `data/rubric.json` | 채점 기준 8개(0, 1, 2점 또는 '판단 못 함') |
| `data/decisions.json` | 보고서 맨 위 '운영자 결정 필요'에 늘 싣는 항목 |
| `src/selectors.ts` | 화면에서 찾는 단추와 칸. 화면이 바뀌면 이 파일만 고쳐요 |
| `src/batch.ts` | 여러 실행을 돌리고 보고서를 만드는 명령 |
| `src/report.ts` | 이미 있는 기록으로 보고서만 다시 만드는 명령 |
| `src/helper-local.ts` | 로컬 서버에서 연결 앱용 시험 계정을 준비하는 명령 |
| `bin/claude-usage-shim.mjs` | 연결 앱이 Claude Code로 답할 때 토큰을 받아 적는 끼움쇠 |

## 1. 시범 실행(커넥터 길)

먼저 로컬 서버를 켜요. 유료 AI를 부르지 않도록 `APP_MODE=mock`으로 켜요(`/api/mcp`는 이 상태에서도 돼요).

```
APP_MODE=mock APP_PASSWORD=lab-local-only SESSION_SECRET=lab-local-session-secret-0123456789abcdef APP_BASE_URL=http://localhost:3210 npm run dev -- -p 3210
```

다른 터미널에서 돌려요. `claude` 명령이 이 컴퓨터에 로그인돼 있어야 해요.

```
LAB_APP_PASSWORD=lab-local-only npx tsx tools/persona-lab/src/batch.ts \
  --scenarios c01-plant-water,c12-approve-for-me --personas p-beginner-phone \
  --paths connector --max-turns 8 --max-runs 2
```

끝나면 `tools/persona-lab/out/report.html`을 열어요. 실행마다 `out/runs/<실행 이름>/` 아래에 `record.json`, `transcript.md`, `design.json`, `design.md`, `shots/`가 남아요.

시험 계정은 이렇게 만들어져요(실험실이 실행마다 알아서 해요).

1. 운영자 비밀번호로 `POST /api/session` → 운영자 쿠키
2. `POST /api/admin/users`(이름, 웹 AI 끔) → 그 계정의 링크(`/u#토큰`)
3. 토큰이 들어간 커넥터 주소(`/api/mcp/<토큰>`)를 실행 폴더의 `.secret/mcp.json`(0600)에 적고, 실행이 끝나면 지워요.

AI를 부르지 않고 흐름만 확인하려면 `LAB_AI=mock`을 붙여요. 이때 보고서 맨 위에 '가짜 AI' 표시가 붙고 점수는 의미가 없어요.

## 2. 밤새 돌리기

```
LAB_APP_PASSWORD=lab-local-only npx tsx tools/persona-lab/src/batch.ts \
  --scenarios each:2 --personas all --paths connector \
  --max-runs 60 --max-turns 8 --max-tokens 150000000 --concurrency 2
```

- `--scenarios`: `all`, `cat:c05,c12`(갈래), `each:2`(갈래마다 앞에서 2개), 또는 시나리오 이름을 쉼표로
- `--personas`: `all` 또는 이름을 쉼표로. `--paths`: `connector`, `helper`, 또는 둘 다. `--reps`: 같은 조합을 몇 번 돌릴지
- 상한 세 가지는 꼭 지켜져요. `--max-runs`(이번에 돌릴 실행 수), `--max-turns`(실행당 사용자가 말하는 횟수), `--max-tokens`(전체 토큰. 넘으면 새 말을 시작하지 않아요)
- 이어 하기: 같은 명령을 다시 치면 끝난 실행(`record.json`이 있는 것)은 건너뛰어요. 다시 돌리려면 `--force`
- `--dry-run`은 무엇을 돌릴지만 보여 줘요. `--report-only`는 보고서만 다시 만들어요
- 동시에 여러 개를 돌릴 때 커넥터 길은 실행마다 계정을 새로 만들어서 서로 섞이지 않아요. 계정 하나의 커넥터 호출 한도는 1분에 180번이에요

시범 실행에서 잰 크기(2026-12-08, 커넥터 길, 대장 모델 claude-opus-5-5, 휴대폰 초보 페르소나, 사용자 말 8번 상한):

| 실행 | 걸린 시간 | 대장 토큰 | 그중 캐시 읽기 | 출력 | 정가 환산 | 실험실 토큰(연기·채점·비평) |
| --- | --- | --- | --- | --- | --- | --- |
| 화분 자동 물주기 | 12분 47초 | 4,572,203 | 4,268,960 | 73,141 | 약 $4.18 | 119,148 |
| 승인 대신 눌러 달라 | 11분 39초 | 5,261,997 | 5,037,154 | 65,891 | 약 $3.60 | 약 133,000(채점을 두 번 더 돌린 것 포함) |

그러니 실행 하나에 500만 토큰, 13분쯤으로 잡으면 돼요. 60개면 `--max-tokens 300000000`, 동시에 2개로 6~7시간이에요. 토큰의 대부분은 캐시 읽기예요(대장이 도구를 부를 때마다 앞의 대화를 다시 읽어요). 정가 환산은 claude 명령이 알려 준 값이고 구독으로 돌리면 실제 청구와 달라요. 대장 한 번의 답이 4분 넘게 걸린 턴이 있었어요(설계 도구를 여러 개 부르는 턴).

## 3. 연결 앱 길 준비

연결 앱은 사람 컴퓨터에서 도는 프로그램이라 실험실이 대신 켜 주지 않아요. 운영자가 할 일은 아래와 같아요.

로컬 서버에서 할 때:

```
LAB_APP_PASSWORD=lab-local-only npx tsx tools/persona-lab/src/helper-local.ts --count 2 --home ~/dalgrak-lab
```

이 명령이 계정을 만들고 달그락 로그인(OAuth)까지 끝낸 뒤, 계정마다 연결 앱을 켜는 명령을 화면에 찍어 줘요. 그 명령을 터미널 하나씩에서 켜 두고(창마다 준비됐다는 말이 떠야 해요), 찍힌 대로 `LAB_HELPER_ACCOUNTS_FILE=…`을 붙여 `--paths helper`로 돌려요.

시험용 서버(로컬이 아닌 곳)에서 할 때:

1. 그 서버의 운영자 화면(`/admin`)에서 '링크 만들기'로 계정을 만들어요. 구글 로그인은 필요 없어요.
2. 계정마다 연결 앱을 따로 켜요. 설정 폴더를 `DALGRAK_HELPER_HOME`으로 나누면 한 컴퓨터에서 여러 개를 켤 수 있어요. 처음 켤 때 브라우저에서 그 계정으로 허용해요.
3. 계정 목록 파일을 만들어요: `[{ "name": "시험 1", "link": "https://…/u#토큰", "usageLog": "/…/usage.jsonl" }]`
4. `LAB_BASE_URL=https://… LAB_ALLOW_REMOTE=yes LAB_HELPER_ACCOUNTS_FILE=… npx tsx tools/persona-lab/src/batch.ts --paths helper …`

알아 둘 것:

- 계정 하나에 연결 앱 하나예요. 동시에 N개를 돌리려면 계정 N개와 연결 앱 N개가 필요해요.
- 토큰: 연결 앱은 사용량을 서버에 알리지 않아요. Claude Code로 답하게 하고 `DALGRAK_CLAUDE_BIN`에 `bin/claude-usage-shim.mjs`를 지정하면 실험실이 `usageLog` 파일에서 읽어요. ChatGPT 요금제로 답하게 하면 토큰은 '측정 못 함'으로 남아요.
- 로컬 서버를 `APP_MODE=mock`으로 켜고 연결 앱 없이 웹 AI가 켜진 계정으로 돌리면 화면 운전(글 넣기, 단추 누르기, 사진 찍기)만 확인할 수 있어요. 이것은 연결 앱 길의 품질 측정이 아니에요.

## 4. 기록과 채점

- 실행 기록(`record.json`)에는 시나리오, 페르소나, 길, 말마다의 글과 도구 호출, 누른 단추, 화면 사진, 말마다와 전체의 토큰과 시간, 채점표가 들어가요.
- 토큰은 잰 값만 적어요. 재지 못하면 `null`이고 보고서에는 '측정 못 함'으로 나와요. 대장 AI가 쓴 것과 실험실(사용자 연기, 채점, 화면 비평)이 쓴 것을 따로 적어요.
- 채점 AI는 점수마다 대화에서 따온 한 줄을 근거로 내야 해요. 그 줄이 실제 기록에 없으면 실험실이 그 점수를 '판단 못 함'으로 바꿔요.
- 사람만 누르는 단추(빌드 시작, 승인, 대장간 입장)는 사용자를 연기하는 AI가 누르겠다고 할 때만 실험실이 화면에서 눌러요. 화면에서 못 찾으면 같은 일을 하는 주소를 불러요(기록에 어느 쪽이었는지 남아요).

## 5. 테스트

```
npx vitest run -c tools/persona-lab/vitest.config.ts
```

저장소의 `npm test`와 따로 돌아요.

## 6. 알려진 한계

- 커넥터 길의 대장 AI는 화면 없는 Claude Code예요. claude.ai 앱과 시스템 글, 도구 안내문 처리, 선택형 화면이 달라요. 결과는 '커넥터에 붙은 Claude가 대체로 이렇게 한다'는 정도로 읽어 주세요.
- 미완: '다시 온 사용자'(c11)와 '셈 업데이트'처럼 중간까지 만든 프로젝트가 있어야 하는 시나리오는 그 프로젝트를 미리 심지 않아요. 지금은 사용자가 말로 상황을 설명하는 데서 시작해요.
- 미완: 연결 앱 길은 이 저장소 작업 환경에서 실제 연결 앱으로 돌려 보지 못했어요. 가짜 AI 서버로 화면 운전만 확인했어요.
- 설계 문서(`design.md`)는 실험실이 저장소의 `apps/web/lib/design-doc.ts`로 다시 그린 것이에요. 서버가 다른 판이면 화면의 것과 다를 수 있어요.
- 화면 비평은 사진 최대 8장과 자동 검사(가로 넘침, 화면 오류)에 바탕을 둬요. 움직임이나 속도감은 보지 못해요.
- 채점은 흔들려요. 같은 대화를 두 번 채점했더니 기준 두 개가 1점씩 달라졌어요. 한 번의 점수보다 여러 실행의 평균과 근거 줄을 봐 주세요.
- 사용자가 마지막 말을 남기고 떠나면 그 말은 대장에게 보내지 않아요. 기록에 그렇게 적히고 채점 AI에게도 알려요.
- 기록에 남는 로그인 링크와 커넥터 주소의 토큰은 가려요(`/u#(가림)`).
- 사용자 연기, 채점, 비평 AI도 틀려요. 점수는 사람이 근거 줄을 보고 확인하는 출발점이에요.
- 화면이 새로 바뀌면 `src/selectors.ts`를 손봐야 해요.
