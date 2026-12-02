# 랜딩·온보딩·가입 화면 캡처 (P2, 2026-12-02)

개발 서버(`APP_MODE=mock`, `FIND_HOSTS=find.localhost`, 구글 키는 가짜, 메일 설정 없음) + Playwright로 찍었다. 데스크톱 1440×900, 휴대폰 390×844.

| 파일 | 내용 |
|---|---|
| `01-landing-first-screen-*` | 로그인하지 않은 사람의 `/` 첫 화면(설명형). 휴대폰에서 주 버튼 아래 끝이 374px(화면 844px 안) |
| `02-landing-full-*` | 첫 화면 전체(아래로 고정되는 버튼은 숨기고 찍음) |
| `10`~`17-onboard-*` | 첫 화면 → "내 아이디어로 해 보기" → 온보딩 처음부터 끝(이런 식으로 만들어져요 → 내 아이디어의 회로를 받아 보기) |
| `*-findhost-*` | `find.localhost`(온보딩 먼저 입구)로 들어온 같은 흐름. 가입은 대장간 주소로 넘어가며 `entry=find`가 붙는다 |
| `20-join-from-onboarding-*` | 온보딩에서 넘어온 가입 화면(아이디어 쪽지가 보이고, 메일 설정이 없어 구글만) |
| `21-join-kakao-iphone`, `22-…-full` | 카카오톡 앱 속 브라우저 흉내(사용자 에이전트). "크롬이나 사파리에서 열어 주세요", 기본 브라우저로 열기, 주소 복사가 가장 먼저 |
| `21-join-instagram-android` | 인스타그램(안드로이드) 흉내. "크롬으로 열기"(intent 주소) |
| `21-join-normal-phone` | 일반 휴대폰 브라우저 |
| `30-welcome-claiming-*`, `31-first-project-arrival-*` | 가입을 마친 뒤(구글에서 돌아온 상태를 흉내) 아이디어가 첫 프로젝트로 만들어지고 그 프로젝트로 바로 떨어지는 장면 |
| `40-admin-entry-funnel` | `/admin/find#entries` 입구별 흐름(숫자는 위 스크립트가 만든 시험 데이터) |

첫 화면의 사만다 저울 그림(`apps/web/public/landing/sam-*.webp`)은 `apps/web/lib/bench/sam-seed.json`을 로컬 대장간에 넣고 작업대의 `circuit-plan.md`(실제 부품 배치도)와 조립 가이드(3D 작업대)를 2배율로 잘라 왔다. 완성(v1)과 문제 기록 그림은 `docs/qa-ui-stills/desk-15-completed-panel.jpg`(실제 대장간 화면)에서 잘랐다.

확인하지 못한 것: 실제 카카오톡 앱에서 `kakaotalk://web/openExternal` 주소가 기본 브라우저를 여는지, 실제 구글 가입(가짜 키라 구글 화면까지는 가지 않음), 사파리·파이어폭스, 다크 모드.
