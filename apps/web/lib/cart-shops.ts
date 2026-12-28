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

export type ShopMatch = { shop: ShopId; name: string; mode: ShopMode; seller?: string; host: string; /** 해외 가게 */ overseas?: true };

/** 주소가 어느 가게의 것인지. http(s)가 아니면 null. 모르는 가게는 other(링크만) */
export function shopOf(raw: string): ShopMatch | null {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  const shop = SHOPS.find((s) => s.hosts.includes(host));
  if (!shop) return { shop: "other", name: overseasShop(raw)?.name ?? host.replace(/^www\./, ""), mode: "link", host, ...(isOverseasUrl(raw) ? { overseas: true as const } : {}) };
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
// 그것을 국내 가게처럼 보이면 안 된다. 해외 가게도 살 곳이지만 화면에 '해외'라고 적고, 국내 가게가 있으면 그쪽이 먼저다.
// 사람이 체크리스트에서 "국내에서만 살게요"를 골랐으면 해외 주소는 자료로만 남는다(lib/parts-list.ts의 partsList).
const KOREAN_HOSTS = /(^|\.)(naver\.(com|me)|coupang\.com|gmarket\.co\.kr|auction\.co\.kr|11st\.co\.kr|ssg\.com|danawa\.com|interpark\.com|tmon\.co\.kr|wemakeprice\.com|mechasolution\.com|icbanq\.com|ic114\.com|artrobot\.co\.kr|vctec\.co\.kr|daiso(mall)?\.co\.kr)$/;
/** 국내에서 사는 가게의 주소인가 (.kr 이거나 아는 국내 쇼핑몰) */
export function isKoreanShopUrl(raw: string): boolean {
  let host: string;
  try { const url = new URL(raw); if (url.protocol !== "https:" && url.protocol !== "http:") return false; host = url.hostname.toLowerCase(); } catch { return false; }
  return /\.kr$/.test(host) || KOREAN_HOSTS.test(host) || SHOPS.some((s) => s.hosts.includes(host));
}

/** 상품 주소가 분명한 해외 가게. 값이 없어도 살 곳으로 받는다 */
const OVERSEAS_SHOPS: Array<{ host: RegExp; name: string; product?: RegExp }> = [
  { host: /(^|\.)aliexpress\.(com|us)$/, name: "알리익스프레스", product: /\/item\// },
  { host: /(^|\.)digikey\.[a-z.]+$/, name: "디지키", product: /\/products\/detail\// },
  { host: /(^|\.)mouser\.[a-z.]+$/, name: "마우저", product: /\/ProductDetail\//i },
  { host: /(^|\.)amazon\.[a-z.]+$/, name: "아마존", product: /\/(dp|gp\/product)\// },
  { host: /(^|\.)ebay\.[a-z.]+$/, name: "이베이", product: /\/itm\// },
  { host: /(^|\.)(taobao|tmall)\.com$/, name: "타오바오", product: /\/item/ },
  { host: /(^|\.)lcsc\.com$/, name: "LCSC", product: /\/product-detail\// },
  { host: /^(www\.)?adafruit\.com$/, name: "에이다프루트", product: /^\/product\/\d+/ },
  { host: /^(www\.)?sparkfun\.com$/, name: "스파크펀", product: /^\/(products\/\d+|[a-z0-9-]+\.html)/ },
  { host: /^(www\.)?seeedstudio\.com$/, name: "시드 스튜디오", product: /\.html$/ },
  { host: /^(www\.)?pololu\.com$/, name: "폴로루", product: /^\/product\/\d+/ },
  { host: /^shop\.m5stack\.com$/, name: "엠파이브스택", product: /\/products\// }
];
const overseasShop = (raw: string) => { try { const u = new URL(raw), host = u.hostname.toLowerCase(); return OVERSEAS_SHOPS.find((s) => s.host.test(host) && (!s.product || s.product.test(u.pathname))) ?? null; } catch { return null; } };
/** 해외 가게의 주소인가 (http/https이고 국내 가게가 아니다) */
export const isOverseasUrl = (raw: string): boolean => /^https?:\/\//i.test(raw) && !isKoreanShopUrl(raw);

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
  if (known || overseasShop(raw)) return "shop";
  if (DOC_HOST.test(host) || DOC_PATH.test(url.pathname)) return "doc";
  return price && /\d/.test(price) ? "shop" : "unknown";
}
/** 장바구니와 준비 화면이 '살 곳'으로 쓰는 출처인가 (자료로 남긴 것과 가게가 아닌 주소는 뺀다) */
// '살 곳'을 고르는 규칙은 이것 하나다: 자료로 남긴 것이 아니고, 상품 주소다. 해외 가게도 된다. 준비 화면·장바구니·값 읽기가 모두 이것을 쓴다
export const isShopSource = (source: { url: string; price?: string | null; doc?: boolean }): boolean => !source.doc && sourceKind(source.url, source.price) === "shop";
/** 살 곳 하나를 고를 때의 차례: 국내 가게가 먼저, 없으면 해외 가게 */
export const pickShopSource = <T extends { url: string; price?: string | null; doc?: boolean }>(sources: T[]): T | null => { const shops = sources.filter(isShopSource); return shops.find((s) => !isOverseasUrl(s.url)) ?? shops[0] ?? null; };

// ── 상품을 못 찾았을 때: 가게의 검색 쪽으로 ─────────────────────────────────
// 대장이 상품 하나의 주소를 찾지 못한 부품(검색 횟수가 다 찼거나, 가게가 검색에 안 잡혔거나)은
// 설계도가 적은 가게(whereToBuy)의 검색 쪽을 서버가 만들어 준다. 상품을 찾은 것이 아니므로 '가게에서 찾기'라고 부른다.
// 주소 모양을 확인한 가게만 넣는다. 모르는 가게는 네이버 쇼핑 검색으로 간다.
const SHOP_SEARCH: Array<{ id: ShopId; name: string; text: RegExp; url: (q: string) => string }> = [
  { id: "devicemart", name: "디바이스마트", text: /디바이스\s*마트|devicemart/i, url: (q) => `https://www.devicemart.co.kr/goods/search?keyword_log_flag=Y&search_text=${q}` },
  { id: "mechasolution", name: "메카솔루션", text: /메카\s*솔루션|mechasolution/i, url: (q) => `https://mechasolution.com/goods/goods_search.php?keyword=${q}` },
  { id: "eleparts", name: "엘레파츠", text: /엘레파츠|eleparts/i, url: (q) => `https://www.eleparts.co.kr/goods/search?searchWord=${q}` },
  { id: "coupang", name: "쿠팡", text: /쿠팡|coupang/i, url: (q) => `https://www.coupang.com/np/search?q=${q}` }
];
export type ShopSearch = { shop: ShopId; /** 단추에 쓰는 가게 이름 */ name: string; url: string; /** "디바이스마트에서 찾기" */ label: string };
/**
 * 이 부품을 찾아볼 가게의 검색 쪽. where = 설계도가 적은 살 곳("디바이스마트 또는 쿠팡"), keyword = 가게 검색창에 넣을 낱말.
 * 적힌 가게 가운데 맨 앞의 것을 쓴다. 아는 가게가 없으면 네이버 쇼핑.
 */
export function shopSearch(where: string | null | undefined, keyword: string): ShopSearch {
  const q = encodeURIComponent(keyword.trim());
  const text = where ?? "";
  const hit = SHOP_SEARCH.map((s) => ({ s, at: text.search(s.text) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at)[0]?.s;
  if (hit) return { shop: hit.id, name: hit.name, url: hit.url(q), label: `${hit.name}에서 찾기` };
  return { shop: "naver", name: "네이버", url: `https://search.shopping.naver.com/search/all?query=${q}`, label: "네이버에서 찾기" };
}
