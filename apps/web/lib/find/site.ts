import { headers } from "next/headers";

// 공유 미리보기(og:url, og:image)는 절대 주소여야 한다. 도메인을 바꿔도 따라가도록 요청 호스트로 만든다.
export async function siteOrigin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return process.env.APP_BASE_URL || "http://localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto.split(",")[0]}://${host}`;
}

export const FIND_TITLE = "한 줄 적으면 설계도가 나와요 · 달그락 대장간";
export const FIND_DESCRIPTION = "만들고 싶은 것이나 요즘 귀찮은 일을 적으면, 달그락과 조가 3D 조립 그림과 회로도, 살 것을 바로 보여 줘요.";
export const COUPON_TEXT = process.env.FIND_COUPON_TEXT?.trim() || null;
