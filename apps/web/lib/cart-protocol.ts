import type { ShopId, ShopMode } from "./cart-shops";

// 달그락 화면과 '조 장바구니' 확장 프로그램이 주고받는 말.
// 이 파일은 양쪽이 같이 쓴다(확장 프로그램은 빌드할 때 이 파일을 그대로 묶는다). 순수한 타입과 상수만 둔다.
//
// 화면 → 확장: window.postMessage({ from: PAGE, ... })   확장 → 화면: window.postMessage({ from: EXT, ... })
// 확장 프로그램의 다리(content script)는 달그락 주소에서만 돌고, 같은 창·같은 출처의 메시지만 받는다.

export const CART_PROTOCOL = 1;
export const PAGE = "dalgrak-page";
export const EXT = "jo-cart";

export type CartOutcome = "added" | "needs_option" | "sold_out" | "failed" | "opened";
export const CART_OUTCOME_LABEL: Record<CartOutcome, string> = {
  added: "담음",
  needs_option: "옵션 선택",
  sold_out: "품절",
  failed: "실패",
  opened: "링크 열림"
};

export type CartItem = {
  /** 설계의 부품 열쇠 (이름으로 묶은 것. 구매 장부와 같은 열쇠) */
  key: string;
  name: string;
  /** 이 상품이 채우는 회로 부품 번호들 (회로가 있을 때) */
  refs: string[];
  url: string;
  /** 상품 이름 (찾아 둔 때의 제목) */
  title: string;
  /** 장바구니에 넣을 수 */
  qty: number;
  /** 고를 옵션 값. 페이지의 옵션 칸 순서대로. 없으면 빈 배열 */
  options: string[];
  seller?: string;
};

export type CartJob = {
  id: string;
  projectId: string;
  shop: ShopId;
  shopName: string;
  mode: ShopMode;
  items: CartItem[];
};

export type CartItemResult = { key: string; url: string; outcome: CartOutcome; reason?: string; at: string };

export type CartPause = { kind: "login" | "captcha"; message: string };
export type CartRunState = {
  /** confirm: 목록을 받았고, 사람이 확장 프로그램의 창에서 '담기'를 누르기를 기다린다(그 전에는 아무 탭도 열지 않는다) */
  phase: "idle" | "confirm" | "running" | "paused" | "done" | "stopped";
  jobId: string | null;
  projectId: string | null;
  shop: ShopId | null;
  shopName: string;
  /** 지금 담는 것의 순번(0부터) */
  index: number;
  total: number;
  current: string;
  results: CartItemResult[];
  pause?: CartPause;
};
export const IDLE_STATE: CartRunState = { phase: "idle", jobId: null, projectId: null, shop: null, shopName: "", index: 0, total: 0, current: "", results: [] };

export type ExtStatus = {
  version: string;
  protocol: number;
  /** 설치할 때 '조는 대신 담아 두는 도우미예요'에 동의했는가 */
  consent: boolean;
  /** 꺼 두지 않았는가 */
  enabled: boolean;
  /** 조가 담을 수 있는 가게 */
  shops: ShopId[];
  state: CartRunState;
};

export type PageMessage =
  | { from: typeof PAGE; type: "hello" }
  | { from: typeof PAGE; type: "start"; job: CartJob }
  | { from: typeof PAGE; type: "stop" }
  | { from: typeof PAGE; type: "resume" }
  | { from: typeof PAGE; type: "consent" };

export type ExtMessage =
  | { from: typeof EXT; type: "status"; status: ExtStatus }
  | { from: typeof EXT; type: "refused"; reason: "consent" | "disabled" | "busy" | "invalid"; message: string };

export const REFUSED_TEXT: Record<Extract<ExtMessage, { type: "refused" }>["reason"], string> = {
  consent: "동의 필요",
  disabled: "꺼져 있음",
  busy: "담는 중",
  invalid: "주소 오류"
};
