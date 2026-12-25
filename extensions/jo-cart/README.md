# 조 장바구니

달그락 대장간이 고른 부품을 가게 장바구니에 대신 담아 두는 크롬 확장 프로그램(Manifest V3)이에요.
조는 담기만 해요. 결제·주문은 하지 않고, 로그인도 대신하지 않아요.

> **확인하지 못한 것부터**
> - 진짜 네이버 페이지에서 한 번도 돌려 보지 못했어요(개발 환경에서 네이버 접속과 로그인이 안 돼요). `src/adapters/naver.ts`의 선택자와 문구는 추정이에요.
> - 네이버 이용약관과 자동화 탐지가 이런 동작을 허용하는지 확인하지 못했어요. 스토어에 올리기 전에 약관을 확인해야 해요. 탐지를 피하는 장치는 넣지 않았고, 넣지 않아요.
> - 크롬 웹 스토어 심사도 받아 보지 않았어요.

## 빌드

저장소 루트에서 `npm install`을 한 뒤(esbuild를 루트의 것으로 써요):

```
cd extensions/jo-cart
node build.mjs --dev   # dist/ : localhost:3000 의 달그락 화면도 받는 개발용
node build.mjs         # dist/ : dalgrak.app 만 받는 스토어용
node build.mjs --zip   # jo-cart-<버전>.zip : 크롬 웹 스토어에 올리는 파일
```

## 크롬에 올려 보기

1. `node build.mjs --dev`
2. 크롬 주소창에 `chrome://extensions` → 오른쪽 위 **개발자 모드** 켜기 → **압축해제된 확장 프로그램을 로드합니다** → `extensions/jo-cart/dist` 고르기
3. 안내 화면이 열리면 **동의**
4. 달그락 화면(`http://localhost:3000` 또는 `https://dalgrak.app`)을 새로 고침
5. 프로젝트의 `준비하기 탭(`/?p=<프로젝트 ID>&tab=prepare`)에서 **담기**. 부품에 네이버 상품 링크(`record_part_source`)가 있어야 해요.

프로젝트 없이 상품 하나만 바로 시험하려면, 달그락 화면에서 개발자 도구 콘솔에 붙여 넣어요(주소만 바꿔서):

```js
window.postMessage({ from: "dalgrak-page", type: "start", job: { id: "t1", projectId: "t", shop: "naver", shopName: "네이버", mode: "cart",
  items: [{ key: "n:test", name: "시험 상품", refs: [], url: "https://smartstore.naver.com/<스토어>/products/<번호>", title: "", qty: 1, options: [] }] } }, location.origin);
```

목록을 보내면 조의 확인 창이 열려요. 거기서 **담기**를 눌러야 시작해요. 결과는 확장 프로그램 아이콘을 누르면 보여요(담음 / 옵션 선택 / 품절 / 실패 + 이유).

## 구조

```
달그락 화면 (app/jo-cart-card.tsx)
   │ window.postMessage  (apps/web/lib/cart-protocol.ts)
   ▼
src/bridge.ts      달그락 주소에서만 도는 다리. 메시지만 넘겨요
   │ chrome.runtime.sendMessage
   ▼
src/background.ts  일꾼. 목록을 다시 검사하고, 상품을 하나씩 열어 담고, 결과를 저장해요
   │ chrome.tabs.sendMessage
   ▼
src/shop.ts        가게 페이지의 손. 일꾼이 시킬 때만 움직여요
   └ src/adapters/<가게>.ts   그 가게에서 무엇을 찾아 누르는지 (가게마다 한 파일)
```

- 화면 → 확장: `hello` `start(job)` `stop` `resume` `consent` / 확장 → 화면: `status` `refused(consent|disabled|busy|invalid)`
- `start`는 바로 시작하지 않아요. 일꾼이 목록을 `confirm` 상태로 적고 확인 창(`confirm.html`)을 열어요. 창에는 부품 이름, 상품 제목, 판매자, 호스트, 수량이 보이고, 사람이 **담기**를 눌러야 `running`이 돼요. 승인(`approve`)은 확장 프로그램 자신의 화면에서 온 것만 받아서, 달그락 화면의 스크립트는 스스로 시작할 수 없어요. 창을 닫거나 취소하면 목록을 버려요.
- 여는 주소는 아는 가게(`apps/web/lib/cart-shops.ts`의 호스트 표)의 https 주소뿐이에요. 달그락 화면도 그런 주소만 보내고(`jobForExtension`), 일꾼도 받을 때와 열기 직전에 다시 봐요. 모르는 주소가 하나라도 섞이면 목록을 통째로 거절해요(`invalid`). 모르는 가게의 상품은 달그락 화면의 평범한 링크로만 남아요.
- 진행 상황은 `chrome.storage.local`에만 있어요. 밖으로 보내는 것은 달그락 화면에 돌려주는 결과뿐이에요.
- 한 번에 하나씩 담고, 상품 사이에 1.8초 쉬어요. 로그인·보안 확인이 나오면 멈추고 그 탭을 앞으로 가져와요. 사람이 끝내면 이어서 해요.
- 담았거나 품절인 탭은 닫고, 사람이 손봐야 하는 탭(옵션 선택, 실패)은 열어 둬요.

## 권한

`build.mjs`가 가게 표(`apps/web/lib/cart-shops.ts`)에서 만들어요.

- `storage`
- 호스트: 조가 담는 가게(`smartstore.naver.com`, `brand.naver.com`과 모바일 주소)와 달그락(`dalgrak.app`). 개발용 빌드만 `localhost:3000`이 더 들어가요.
- `tabs` 권한은 없어요. 조가 연 탭만 다뤄요.

## 가게 더하기

1. `apps/web/lib/cart-shops.ts`에 주소 규칙을 넣고 `mode: "cart"`로 바꿔요.
2. `src/adapters/<가게>.ts`에 `naver.ts`처럼 그 가게의 선택자와 순서를 적어요.
3. `src/adapters/index.ts`에 올려요.

디바이스마트·엘레파츠·동신전자는 지금 링크만 열어요(`mode: "link"`). 동신전자는 쇼핑몰 주소를 확인하지 못해서 비어 있어요.

## 시험

```
node build.mjs --dev && node test/e2e.mjs     # 확장 프로그램 끝에서 끝 (1분 남짓)
npx vitest run tests/jo-cart.test.ts          # 저장소 루트에서: 가게 묶기, 어댑터의 판단, API, 도구
npx tsc --noEmit -p extensions/jo-cart        # 저장소 루트에서: 타입 검사
```

`test/e2e.mjs`는 확장 프로그램을 진짜 크로미움에 올리고, 모든 주소를 가짜 서버(`test/fake.mjs`, `test/fixtures/`)로 돌려서 시험해요.
가짜 가게 페이지는 **우리가 추정한 스마트스토어 모양**이에요. 그래서 이 시험은 흐름(동의, 거절, 담기, 옵션, 수량, 품절, 로그인에서 멈췄다 잇기, 보안 확인, 끄기, 구매 단추를 안 누르는지)은 확인하지만, 진짜 네이버에서 되는지는 확인하지 못해요.

`test/card.mjs`는 달그락 개발 서버의 `/cart/<id>` 화면과 붙여 보는 시험이에요(서버와 프로젝트가 있어야 해서 손으로 돌려요).

## 알려진 한계

- 진짜 페이지에서 선택자가 안 맞으면 `실패: 담기 단추 없음` 같은 이유로 멈춰요. 추측해서 누르지 않아요.
- 페이지가 브라우저 알림창(`alert`)을 띄우면 조는 글을 읽지 못해요. 그 탭을 앞으로 가져오고 멈춰요.
- 직접 글을 적는 옵션(각인 문구 등)은 고르지 못해요 → `옵션 선택`.
- 수량은 99개까지, 한 번에 40종까지.
- 네이버 쇼핑의 가격 비교·검색 주소는 담지 못하고 링크로만 다뤄요.
