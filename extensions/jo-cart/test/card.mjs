// 달그락 화면의 조 장바구니 카드(/cart/<프로젝트 ID>)를 진짜 개발 서버에서 열고, 확장 프로그램과 가짜 가게로 담아 본다.
//   CART_URL=http://localhost:3000/cart/<id> CART_COOKIE=<dalgeurak_session 값> node test/card.mjs
// 개발 서버(localhost:3000)와 부품 링크가 든 프로젝트가 미리 있어야 한다. 그래서 이 시험은 손으로 돌린다.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startFake, waitFor } from "./fake.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const { CART_URL, CART_COOKIE } = process.env;
if (!CART_URL || !CART_COOKIE) throw new Error("CART_URL 과 CART_COOKIE 가 필요해요");
const { context, seen, close } = await startFake({ keepLocalhost: true });
const shot = (page, name) => page.screenshot({ path: path.join(here, `card-${name}.png`), fullPage: true });
try {
  await context.addCookies([{ name: "dalgeurak_session", value: CART_COOKIE, url: new URL(CART_URL).origin }]);
  const onboarding = await waitFor(() => context.pages().find((p) => p.url().includes("onboarding.html")), "안내 화면");
  const page = await context.newPage();
  await page.goto(CART_URL);
  await page.waitForSelector("section[aria-label='조 장바구니']");
  await page.getByText("처음 한 번 동의가 필요해요.").waitFor();
  await shot(page, "1-consent");
  await onboarding.waitForSelector("body[data-ready]");
  await onboarding.click("#agree");
  await page.bringToFront();
  const go = page.getByRole("button", { name: "담기" });
  await go.waitFor();
  await shot(page, "2-ready");
  await go.click();
  // 조의 확인 창에서 목록을 보고 사람이 누른다
  const ask = await waitFor(async () => { const p = context.pages().find((x) => x.url().includes("confirm.html")); if (!p) return null; await p.waitForSelector("body[data-ready]"); return p; }, "확인 창");
  await page.getByText("조 창에서 확인").waitFor();
  await ask.click("#go");
  await page.getByText("담는 중").first().waitFor();
  await shot(page, "3-running");
  await waitFor(async () => (await page.locator("li", { hasText: "진동 모터" }).getByText("품절").count()) > 0, "담기 끝");
  await page.waitForTimeout(1500);
  await shot(page, "4-done");
  console.log("가짜 가게가 받은 것:", JSON.stringify(seen.cart));
  assert.deepEqual(seen.cart, [{ id: "1002", qty: "1", opt: "5V (+500원)|핀헤더 포함" }, { id: "1001", qty: "2", opt: "" }]);
  assert.deepEqual(seen.buy, []);
  // 새로 열어도 결과가 남아 있다(서버에 적혔다)
  await page.reload();
  await page.locator("li", { hasText: "XIAO ESP32C3" }).getByText("담음").waitFor();
  // 품절인 것을 다른 상품으로 바꿔 담았다고 알린다
  const row = page.locator("li", { hasText: "진동 모터" });
  await row.getByRole("button", { name: "상품 바꿈" }).click();
  await row.getByPlaceholder("바꾼 상품 주소").fill("https://smartstore.naver.com/teststore/products/1001");
  await row.getByRole("button", { name: "저장" }).click();
  await row.getByText("확인 중").waitFor();
  await shot(page, "5-swapped");
  console.log("통과: 카드가 확장 프로그램을 알아보고, 담고, 결과를 적고, 바꾼 상품을 받는다");
} finally {
  await close();
}
