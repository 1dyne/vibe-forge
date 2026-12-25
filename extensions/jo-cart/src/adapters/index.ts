import { shopOf, type ShopId } from "../../../../apps/web/lib/cart-shops";
import { devicemart } from "./devicemart";
import { dongshin } from "./dongshin";
import { eleparts } from "./eleparts";
import { naver } from "./naver";
import type { ShopAdapter } from "./types";

export const ADAPTERS: Partial<Record<ShopId, ShopAdapter>> = { naver, devicemart, eleparts, dongshin };

/** 이 주소의 상품을 담을 어댑터. 조가 담을 수 없는 주소면 null */
export function adapterFor(url: string): ShopAdapter | null {
  const match = shopOf(url);
  return match?.mode === "cart" ? ADAPTERS[match.shop] ?? null : null;
}
