# 랜딩·온보딩·가입 화면 캡처 (P2, 2026-12-02)

개발 서버(`APP_MODE=mock`, `FIND_HOSTS=find.localhost`, 구글 키는 가짜, 메일 설정 없음) + Playwright로 찍었다. 데스크톱 1440×900, 휴대폰 390×844.

| 파일 | 내용 |
|---|---|
| `01-landing-first-screen-*` | 로그인하지 않은 사람의 `/` 첫 화면(설명형). 휴대폰에서 주 버튼 아래 끝이 374px(화면 844px 안) |
| `02-landing-full-*` | 첫 화면 전체(아래로 고정되는 버튼은 숨기고 찍음) |
| `10`~`17-onboard-*` | 첫 화면 → "내 아이디어의 조립 설명서 받아 보기" → 온보딩 처음부터 끝(이런 식으로 만들어져요 → 내 아이디어의 조립 설명서 받아 보기) |
| `*-findhost-*` | `find.localhost`(온보딩 먼저 입구)로 들어온 같은 흐름. 가입은 대장간 주소로 넘어가며 `entry=find`가 붙는다 |
| `20-join-from-onboarding-*` | 온보딩에서 넘어온 가입 화면(아이디어 쪽지가 보이고, 메일 설정이 없어 구글만) |
| `21-join-kakao-iphone`, `22-…-full` | 카카오톡 앱 속 브라우저 흉내(사용자 에이전트). "크롬이나 사파리에서 열어 주세요", 기본 브라우저로 열기, 주소 복사가 가장 먼저 |
| `21-join-instagram-android` | 인스타그램(안드로이드) 흉내. "크롬으로 열기"(intent 주소) |
| `21-join-normal-phone` | 일반 휴대폰 브라우저 |
| `30-welcome-claiming-*`, `31-instruction-waiting-*` | 가입을 마친 뒤(구글에서 돌아온 상태를 흉내) 아이디어가 첫 프로젝트로 만들어지고 "내 조립 설명서"로 떨어진다. 설계가 아직 없어(mock, P1 전) 기다림 화면: 단계별로 무엇을 하는 중인지 |
| `50-instruction-top-*`, `51-instruction-full-*` | "내 조립 설명서"(`/instruction?p=`): 사만다 시드 프로젝트로 채운 한 장. 3D 완성품, 3D 작업대 조립 미리보기(읽기 전용, 저절로 넘어감), 부품 목록과 어림 비용, 설계 검사 요약, "이대로 만들게요"/"바꾸고 싶어요" |
| `52-instruction-build-as-is-arrival-desktop` | "이대로 만들게요"를 누른 뒤: 회로 승인 → 3D 승인 → 대장간 입장이 차례로 되고 대장간(workshop)에 도착 |
| `53-instruction-start-*` | P1을 합친 뒤의 가입 뒤 도착: "내 조립 설명서 받기"(대장간 카드와 같은 시작 요청, `instruction:true`). 누가 만들고 얼마가 드는지 먼저 보여 준다. 저절로 시작하지 않는다 |
| `54-instruction-making-*` | 누른 뒤 기다림: P1의 `instructionState()` 다섯 조각(완성품 모양 → 설계도와 어림 비용 → 회로 → 하우징 → 조립 가이드)이 차례로 찬다(mock 모델이 사만다 시드를 넣는다) |
| `55-instruction-complete-*`, `56-…-full-*` | 다섯 조각이 다 찬 한 장. 가정한 것 접힘 목록 |
| `56-instruction-confirm-*` | "이대로 만들게요"를 누르면 한 번 더: 무엇을 승인하는지(회로 승인 → 3D 승인 → 대장간 입장) |
| `57-after-build-*` | 승인하고 시작하기 → 대장간(phase workshop) |
| `57-after-change-*` | "바꾸고 싶어요" → 대장간(phase circuit, 승인 안 함). 작업대의 완성품 3D가 열린 채로, 대장 방에 "어디를 바꾸고 싶은지 말해 주세요…" 첫 안내. 새 계정이라 대장간의 첫 방문 둘러보기(1/5)가 위에 뜬다 |
| `59-instruction-priced-*` | 부품 값이 있는 경우(시험 데이터): 줄마다 어림값, 처음 한 번 사는 도구·소모품, 가진 부품은 "가지고 있어요"로 합계에서 뺌, 넣은 예산과 견줌 |
| `59-instruction-assumptions-*` | "달그락이 이렇게 가정했어요 — 다르면 ‘바꾸고 싶어요’" (P1의 instructionState 가정 목록) |
| `58-instruction-blocked-*` | 막힌 경우(하우징·조립 가이드가 빠짐): "여기까지 만들었어요" 띠, "이대로 만들게요"가 꺼지고 이유가 보인다. 값이 하나도 없어 부품은 한 줄 안내. 휴대폰·낮은 화면에서는 두 버튼이 아래 띠로 늘 보인다 |
| `58-instruction-partial-*` | 3D를 그릴 회로도 없이 멈춘 경우: 여기까지 만든 조각과 남은 조각, 대장간에서 이어서 만들기 |
| `40-admin-entry-funnel` | `/admin/find#entries` 입구별 흐름(숫자는 위 스크립트가 만든 시험 데이터) |

첫 화면 맨 위 그림(`sam-instruction.webp`)은 위 "내 조립 설명서" 화면을 2배율로 찍은 것이다. 아래 예시의 사만다 저울 그림(`apps/web/public/landing/sam-*.webp`)은 `apps/web/lib/bench/sam-seed.json`을 로컬 대장간에 넣고 작업대의 `circuit-plan.md`(실제 부품 배치도)와 조립 가이드(3D 작업대)를 2배율로 잘라 왔다. 완성(v1)과 문제 기록 그림은 `docs/qa-ui-stills/desk-15-completed-panel.jpg`(실제 대장간 화면)에서 잘랐다.

확인하지 못한 것: 실제 카카오톡 앱에서 `kakaotalk://web/openExternal` 주소가 기본 브라우저를 여는지, 실제 구글 가입(가짜 키라 구글 화면까지는 가지 않음), 사파리·파이어폭스, 다크 모드.
