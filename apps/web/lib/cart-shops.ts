// 조 장바구니가 아는 가게. 화면(가게별로 묶기)과 확장 프로그램(어느 주소를 열어도 되는지)이 같이 읽는다.
//
// mode
//   cart = 조가 상품 페이지에서 장바구니에 담는다 (확장 프로그램의 adapters/<id>.ts 에 그 가게의 순서가 있다)
//   link = 조가 담지 못한다. 상품 링크만 열어 준다
// 주소를 읽는 규칙만 여기에 둔다. 페이지 안에서 무엇을 누르는지는 확장 프로그램의 어댑터에만 있다.

export type ShopId = "naver" | "devicemart" | "eleparts" | "icbanq" | "mechasolution" | "coupang" | "dongshin" | "other";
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
  { id: "icbanq", name: "아이씨뱅큐", mode: "link", hosts: ["www.icbanq.com", "icbanq.com", "m.icbanq.com"], product: () => true },
  { id: "mechasolution", name: "메카솔루션", mode: "link", hosts: ["mechasolution.com", "www.mechasolution.com", "m.mechasolution.com"], product: () => true },
  { id: "coupang", name: "쿠팡", mode: "link", hosts: ["www.coupang.com", "m.coupang.com"], product: (url) => /^\/v[pm]\/products\//.test(url.pathname) },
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

/** 웹 검색을 가게로 좁힐 때 쓰는 호스트(www·m. 없이). 설계 받기 턴의 검색은 이 가게들에서만 한다 */
export const SHOP_SEARCH_DOMAINS: string[] = [...new Set(SHOPS.flatMap((s) => s.hosts).map((h) => h.replace(/^(www|m)\./, "")))];

// 가게가 아니라 설명서·자료를 두는 곳. 여기 주소는 '살 곳'으로 받지 않는다
const DOC_HOST = /^(docs?|wiki|learn|datasheets?|documentation|support|forum|community|blog|files|cdn|raw)\.|(^|\.)(github\.com|githubusercontent\.com|github\.io|readthedocs\.io|wikipedia\.org|arduino\.cc|espressif\.com|adafruit\.com\/product-files|instructables\.com|hackster\.io|youtube\.com|youtu\.be|tistory\.com|blog\.naver\.com|cafe\.naver\.com|search\.shopping\.naver\.com|search\.naver\.com|google\.com)$/;
const DOC_PATH = /\.pdf($|\?)|\/(docs?|wiki|datasheets?|document|manual|getting[-_]?started|tutorials?|learn|blog)(\/|$)/i;
const SEARCH_PATH = /[?&](q|query|keyword|search|searchword|kwd)=|\/search(\/|\?|$)/i;

export type SourceKind = "shop" | "doc" | "search" | "unknown";
/**
 * 이 주소가 '살 곳'인가. shop = 아는 가게의 주소이거나, 모르는 곳이라도 값이 적힌 상품 주소.
 * doc = 설명서·자료(데이터시트, 위키, 제조사 문서). search = 검색 결과 쪽(상품 하나가 아니다). unknown = 값도 없고 가게인지 알 수 없다.
 */
export function sourceKind(raw: string, price?: string | null): SourceKind {
  let url: URL;
  try { url = new URL(raw); } catch { return "unknown"; }
  const host = url.hostname.toLowerCase();
  const known = SHOPS.some((s) => s.hosts.includes(host));
  if (SEARCH_PATH.test(url.pathname + url.search)) return "search";
  if (known) return "shop";
  if (DOC_HOST.test(host) || DOC_PATH.test(url.pathname)) return "doc";
  return price && /\d/.test(price) ? "shop" : "unknown";
}
/** 장바구니와 준비 화면이 '살 곳'으로 쓰는 출처인가 (자료로 남긴 것과 가게가 아닌 주소는 뺀다) */
export const isShopSource = (source: { url: string; price?: string | null; doc?: boolean }): boolean => !source.doc && sourceKind(source.url, source.price) === "shop";
