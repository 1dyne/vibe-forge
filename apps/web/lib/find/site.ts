import { headers } from "next/headers";

// 공유 미리보기(og:url, og:image)는 절대 주소여야 한다. 도메인을 바꿔도 따라가도록 요청 호스트로 만든다.
export async function siteOrigin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return process.env.APP_BASE_URL || "http://localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto.split(",")[0]}://${host}`;
}

export const FIND_TITLE = "내 아이디어, 누가 이미 만들었을까? · 달그락 대장간";
export const FIND_DESCRIPTION = "만들고 싶은 것이나 요즘 귀찮은 일을 적으면, 다른 사람들이 만들어서 공개한 비슷한 작품을 찾아 드려요.";
export const COUPON_TEXT = process.env.FIND_COUPON_TEXT?.trim() || null;
