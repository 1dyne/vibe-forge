// 조 장바구니가 아는 가게. 화면(가게별로 묶기)과 확장 프로그램(어느 주소를 열어도 되는지)이 같이 읽는다.
//
// mode
//   cart = 조가 상품 페이지에서 장바구니에 담는다 (확장 프로그램의 adapters/<id>.ts 에 그 가게의 순서가 있다)
//   link = 조가 담지 못한다. 상품 링크만 열어 준다
// 주소를 읽는 규칙만 여기에 둔다. 페이지 안에서 무엇을 누르는지는 확장 프로그램의 어댑터에만 있다.

export type ShopId = "naver" | "devicemart" | "eleparts" | "dongshin" | "other";
export type ShopMode = "cart" | "link";
export type ShopInfo = {
  id: ShopId;
  name: string;
  mode: ShopMode;
  /** 이 가게의 호스트 이름 (정확히 같은 것만) */
  hosts: string[];
  /** 상품 주소인가. 아니면 가게는 알아도 조가 담지 않는다(검색 결과, 가격 비교 등) */
  product: (url: URL) => boolean;
  /** 같은 가게 안의 판매자 (네이버의 스토어 이름). 배송이 판매자마다 따로다 */
  seller?: (url: URL) => string | undefined;
};

const NAVER_STORE = /^\/([^/]+)\/products\/(\d+)\/?$/;

export const SHOPS: ShopInfo[] = [
  {
    id: "naver", name: "네이버", mode: "cart",
    hosts: ["smartstore.naver.com", "m.smartstore.naver.com", "brand.naver.com", "m.brand.naver.com"],
    product: (url) => NAVER_STORE.test(url.pathname),
    seller: (url) => { const m = NAVER_STORE.exec(url.pathname); return m ? decodeURIComponent(m[1]) : undefined; }
  },
  { id: "devicemart", name: "디바이스마트", mode: "link", hosts: ["www.devicemart.co.kr", "devicemart.co.kr", "m.devicemart.co.kr"], product: (url) => /^\/goods\/view/.test(url.pathname) },
  { id: "eleparts", name: "엘레파츠", mode: "link", hosts: ["www.eleparts.co.kr", "eleparts.co.kr", "m.eleparts.co.kr"], product: (url) => /^\/goods\/view/.test(url.pathname) },
  // 동신전자: 쇼핑몰 주소를 확인하지 못해서 비워 둔다. 주소가 정해지면 hosts 만 채우면 된다.
  { id: "dongshin", name: "동신전자", mode: "link", hosts: [], product: () => true }
];

export const shopById = (id: ShopId): ShopInfo | undefined => SHOPS.find((s) => s.id === id);

export type ShopMatch = { shop: ShopId; name: string; mode: ShopMode; seller?: string; host: string };

/** 주소가 어느 가게의 것인지. http(s)가 아니면 null. 모르는 가게는 other(링크만) */
export function shopOf(raw: string): ShopMatch | null {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  const shop = SHOPS.find((s) => s.hosts.includes(host));
  if (!shop) return { shop: "other", name: host.replace(/^www\./, ""), mode: "link", host };
  // 아는 가게라도 상품 주소가 아니면(또는 https가 아니면) 담지 않고 링크로만 다룬다
  const mode: ShopMode = shop.mode === "cart" && url.protocol === "https:" && shop.product(url) ? "cart" : "link";
  const seller = shop.seller?.(url);
  return { shop: shop.id, name: shop.name, mode, host, ...(seller ? { seller } : {}) };
}

/**
 * 확장 프로그램이 열어도 되는 주소: 아는 가게(위 표의 호스트)의 https 주소만.
 * 모르는 주소는 확장 프로그램에 보내지 않고, 확장 프로그램도 받지 않는다. 화면의 평범한 링크로만 남는다.
 */
export function isKnownShopUrl(raw: string): boolean {
  const match = shopOf(raw);
  if (!match || match.shop === "other") return false;
  try { return new URL(raw).protocol === "https:"; } catch { return false; }
}

/** 확장 프로그램이 이 주소를 열어 담아도 되는가 */
export const canAutoCart = (raw: string): boolean => shopOf(raw)?.mode === "cart";

// ── 사는 곳과 값 ─────────────────────────────────────────────────────────────
// 찾아 둔 자료(sources)에는 치수를 확인한 해외 판매 페이지나 데이터시트도 섞여 있다.
// 그것을 사람이 고른 가게처럼 보이면 안 된다. 살 곳으로 보이는 것은 국내 가게의 주소뿐이다(사람이 직접 바꿔 담은 상품은 그대로).
const KOREAN_HOSTS = /(^|\.)(naver\.(com|me)|coupang\.com|gmarket\.co\.kr|auction\.co\.kr|11st\.co\.kr|ssg\.com|danawa\.com|interpark\.com|tmon\.co\.kr|wemakeprice\.com|mechasolution\.com|icbanq\.com|ic114\.com|artrobot\.co\.kr|vctec\.co\.kr|daiso(mall)?\.co\.kr)$/;
/** 국내에서 사는 가게의 주소인가 (.kr 이거나 아는 국내 쇼핑몰) */
export function isKoreanShopUrl(raw: string): boolean {
  let host: string;
  try { const url = new URL(raw); if (url.protocol !== "https:" && url.protocol !== "http:") return false; host = url.hostname.toLowerCase(); } catch { return false; }
  return /\.kr$/.test(host) || KOREAN_HOSTS.test(host) || SHOPS.some((s) => s.hosts.includes(host));
}

/**
 * 값 글에서 원화 값 하나를 읽는다. "14,700원 (2026-12-25 확인)" → 14700, "약 1.5만 원" → 15000, "₩3,300" → 3300.
 * 날짜·수량·모델 번호의 숫자를 값에 붙이지 않는다. 다른 나라 돈이거나($, AUD, USD, 엔, 위안) 읽을 수 없으면 null(값 모름).
 */
export function priceKRW(text: string | null | undefined): number | null {
  if (!text) return null;
  // 날짜(2026-12-25, 2026.12.25, 12/25)와 시각은 값이 아니다
  const t = text.replace(/\d{4}\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2}\s*일?/g, " ").replace(/\d{1,2}\s*월\s*\d{1,2}\s*일/g, " ").replace(/\d{1,2}:\d{2}/g, " ");
  if (/\$|USD|AUD|EUR|€|£|¥|JPY|CNY|달러|유로|엔\b|위안/i.test(t)) return null;
  const ok = (n: number) => (Number.isFinite(n) && n >= 10 && n <= 50_000_000 ? Math.round(n) : null);
  const num = (s: string) => Number(s.replace(/,/g, ""));
  const man = /(\d+(?:\.\d+)?)\s*만\s*(\d{1,4})?\s*원/.exec(t);
  if (man) return ok(Number(man[1]) * 10000 + (man[2] ? Number(man[2]) : 0));
  const won = /(\d{1,3}(?:,\d{3})+|\d+)\s*원/.exec(t) ?? /(?:₩|KRW)\s*(\d{1,3}(?:,\d{3})+|\d+)/i.exec(t);
  if (won) return ok(num(won[1]));
  // 단위가 없으면 글 전체가 숫자 하나일 때만 값으로 본다
  const bare = /^\s*(?:약\s*)?(\d{1,3}(?:,\d{3})+|\d+)\s*$/.exec(t);
  return bare ? ok(num(bare[1])) : null;
}
