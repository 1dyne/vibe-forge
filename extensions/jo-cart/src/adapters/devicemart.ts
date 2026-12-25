import type { ShopAdapter } from "./types";

// 디바이스마트: 아직 담는 순서를 만들지 않았다. 조는 상품 링크만 열어 주고 담는 것은 사람이 한다.
// 담기를 만들려면 lib/cart-shops.ts 에서 mode 를 "cart" 로 바꾸고, 여기에 naver.ts 처럼 이 가게의 선택자와 순서를 적는다.
export const devicemart: ShopAdapter = {
  id: "devicemart",
  async addToCart() { return { outcome: "opened" }; }
};
