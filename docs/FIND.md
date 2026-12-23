# 내 도깨비불 찾기 (`/find`) 운영 메모

달그락 대장간의 공개 온보딩·바이럴 페이지. 기획과 화면 기준은 [`FIND-HANDOFF.md`](./FIND-HANDOFF.md)와 [`find-prototype.html`](./find-prototype.html).

## 주소

| 주소 | 내용 | 로그인 |
|---|---|---|
| `/` (대표 주소, 로그인 전) | 짧은 소개(`app/landing`): 한 줄 설명과 버튼 둘(달그락 대장간 기다리기 → `/find/early`, 비슷한 작품 찾아보기 → `/find`) → 세 걸음 → 설명서 예시 → 되는 것/안 되는 것 → 질문 셋 | 필요 없음 |
| `/find` | 마을이 닫혀 있는 동안(`VILLAGE_OPEN=false`): 한 줄을 적으면 비슷한 공개 작품만 찾아 준다(`lib/find/search.ts`의 주제 표). 마을을 열면 아래의 도깨비불 찾기로 돌아간다 | — |
| `/find/early` | 메일만 받는 신청 화면. 응원하기·일해라 단추와 다인 소개가 있다(현장 QR도 여기로 온다). 명단은 `/admin/find`에 쌓이고, 같은 화면의 '기다리는 사람들에게 메일 보내기'로 보낸다 | — |
| `/find/unsubscribe` | 보낸 메일의 '메일 그만 받기' 링크 | — |
| `/find` | 시작 → 판별 → 장작 → 공개(이런 식으로 만들어져요) → "내 아이디어의 조립 설명서 받아 보기" → 대장간 주소의 `/join?seed=…&entry=…` | 필요 없음 |
| `/instruction?p=<id>` | "내 조립 설명서"(가입 직후 받는 한 장, 영문 Instruction): 3D 완성품 + 조립 미리보기 + 부품 목록·어림 비용 + "이대로 만들게요"(회로·3D 승인과 대장간 입장을 차례로)/"바꾸고 싶어요"(대장간). 설계가 아직이면 기다림 화면 | 필요 |
| `/find/about` | 예전 소개 자리. 쪽지(`?seed=`)가 있으면 가입 화면으로, 없으면 `/landing`으로 넘어간다 | — |
| `/f/:id` | 친구가 공유한 도깨비불 + "나도 찾기". `?ref=코드`가 붙으면 추천으로 기록 | 필요 없음 |
| `/f/:id/og.png`, `/find/og.png` | 카톡·SNS 미리보기 이미지(2:1) | 필요 없음 |
| `/f/:id/card.png` | 저장·스토리용 카드(9:16) | 필요 없음 |
| `/f/:id` (대장간) | 주민의 대장간: 아이디어가 쌓일수록 변하는 3D 방(화로·선반·설계도·작업대·공구 걸이·장작더미·진열대·우체통), 장작·나도 갖고 싶어·정해진 말·이웃 | 필요 없음 (행동은 내 대장간이 있어야) |
| `/find/village` | 걷는 3D 달그락 마을: 광장(본관)과 다섯 마을, 집 외형·기척·마을 연출. 규칙은 [`FIND-WORLD.md`](./FIND-WORLD.md). `?house=<id|me>` 그 집 앞에서, `?at=<마을id>` 그 마을 문 앞에서 시작 | 내 대장간 + 오픈 알림 이메일 (없으면 마을 문 앞 화면) |
| `/find/map` | 본관 게시판: 공사 게이지, 이번 주 갖고 싶은 발명품, 소식판, 본관 기와, 공사 계획판 (마을 지도는 3D 마을 안 지형도) | 위와 같음 |
| `/find/world`, `/find/village/:골목` | 예전 주소. `/find/village`로 넘어간다 | — |
| `/find/village/:theme-:seq` | 골목 지도(집 외형: 굴뚝 불·창문 불·깃발, 이웃 끈, 빈 터) | 필요 없음 |
| `/find/home` · `/find/neighbors` · `/find/dex` · `/find/random` | 내 집 · 이웃 · 도감 · 아무 집이나 | 필요 없음 |
| `/admin/find` | 지표, 대기 명단(삭제·CSV·쿠폰), 우체통(상태·답장·노션 동기화), 소식판, 공사 계획판, 신고된 집 | 운영자만 |

## 환경 변수

| 이름 | 설명 |
|---|---|
| `DATABASE_URL` (또는 `DATABASE_URL_WEB`) | Postgres. 없으면 `.data/find.json`에 저장(로컬 전용 — 재배포하면 사라짐). 표는 처음 요청 때 자동으로 만들어진다(`apps/web/lib/find/store.ts`) |
| `FIND_HOSTS` | 온보딩 전용 도메인(쉼표로 여러 개). 이 도메인의 `/`는 바로 `/find`를 보여준다. 대표 주소(`APP_BASE_URL`)의 `/`는 로그인 전이면 설명형 첫 화면이다. 두 입구는 `entry`(main/find)로 나눠 세고 `/admin/find#entries`에서 본다 |
| `FIND_COUPON_TEXT` | 메밀묵(추천) 안내 끝에 붙는 쿠폰 문구. 비어 있으면 쿠폰 얘기를 숨긴다 |
| `FIND_REFERRAL_BOOST` | 추천 1명당 앞당길 순번(기본 3) |
| `FIND_FUEL_BOOST` | 내 대장간이 받은 장작 1개당 앞당길 순번(기본 1) |
| `FIND_ALLEY_CAPACITY` | 골목(이름 없는 배치 단위)당 터 수(기본 100) |
| `FIND_HALL_GOAL` | 본관 완공에 필요한 마을 장작 수(기본 1000, 25%마다 한 단계) |
| `FIND_FLAG_WANTS` | 집에 깃발이 서는 "나도 갖고 싶어" 수(기본 5) |
| `FIND_PLAN_MAX` | 공사 계획판 후보 하나에 넣을 수 있는 장작 수(기본 3) |
| `NOTION_TOKEN` | 우체통 → 노션 '달그락 우체통' 연동(없으면 앱에만 쌓였다가 넣으면 옮겨짐). `NOTION_MAILBOX_DS_ID`로 데이터 소스 변경 가능 |

## 바꿀 때 보는 곳

- **장작 키워드·문장 규칙·불 규칙**: `apps/web/lib/find/chips.ts` (`ROOTS`, `FOLLOW`, `FIRE`)
- **하드/소프트·안전 판별**: `apps/web/lib/find/classify.ts`. 지금은 규칙 기반. AI로 바꿀 땐 `analyzeFind()`가 같은 모양(HANDOFF §4)을 돌려주면 화면은 그대로 쓴다
- **닮은 프로젝트 DB**: `apps/web/lib/find/projects.json`. 이미지는 `apps/web/public/find/projects/`에 직접 두고, 라이선스가 CC BY·BY-SA·CC0·MIT·GPL 등 재게시 허용일 때만 보여준다(NC·ND·표기 없음은 링크만). 일치율 공식은 `projects.ts`의 `matchScore()`
- **캐릭터**: 원본 시트는 `asset/dokkaebi/`. 바꾸면 `python3 scripts/build-dokkaebi-sprites.py`로 웹용 스트립과 공유 카드용 색 변형을 다시 만든다
- **카톡 미리보기 캐시**: 카톡은 이미지 주소 기준으로 캐시한다. 대표 이미지를 바꾸면 `app/find/page.tsx`의 `og.png?v=` 숫자를 올린다
