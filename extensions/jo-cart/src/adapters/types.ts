import type { CartItem, CartOutcome } from "../../../../apps/web/lib/cart-protocol";
import type { ShopId } from "../../../../apps/web/lib/cart-shops";

// 가게 어댑터. 가게마다 다른 것(무엇을 찾아 무엇을 누르는지)은 전부 adapters/<가게>.ts 한 파일에 둔다.
// 새 가게를 더할 때: lib/cart-shops.ts 에 주소 규칙을 넣고(mode: "cart"), 여기 모양으로 파일 하나를 만들어 index.ts 에 올린다.

export type StepResult =
  | { outcome: CartOutcome; reason?: string }
  /** 로그인이나 보안 확인이 막고 있다. 조는 멈추고 사람에게 알린다 */
  | { wall: "login" | "captcha" };

export type PageTools = {
  doc: Document;
  wait: (ms: number) => Promise<void>;
  /** 값이 나올 때까지 기다린다. 끝내 안 나오면 null */
  until: <T>(probe: () => T | null | undefined | false, timeoutMs: number, everyMs?: number) => Promise<T | null>;
};

export interface ShopAdapter {
  id: ShopId;
  /** 상품 페이지 안에서: 옵션과 수량을 맞추고 장바구니에 담는다. 결제로 넘어가지 않는다 */
  addToCart(page: PageTools, item: CartItem): Promise<StepResult>;
}
