import type { Metadata } from "next";
import { headers } from "next/headers";
import { COUPON_TEXT, FIND_DESCRIPTION, FIND_TITLE, siteOrigin } from "../../lib/find/site";
import { VILLAGE_OPEN } from "../../lib/find/village-open";
import FindFlow from "./find-flow";
import FindProjects from "./find-projects";
import "./fonts";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const origin = await siteOrigin();
  // 카톡 미리보기는 2:1. 이미지 주소가 바뀌어야 카톡 캐시가 갱신되므로 버전을 붙인다.
  const image = `${origin}/find/og.png?v=2`;
  return {
    title: FIND_TITLE,
    description: FIND_DESCRIPTION,
    metadataBase: new URL(origin),
    alternates: { canonical: `${origin}/find` },
    openGraph: { title: FIND_TITLE, description: FIND_DESCRIPTION, url: `${origin}/find`, siteName: "달그락 대장간", type: "website", locale: "ko_KR", images: [{ url: image, width: 1200, height: 600, alt: "달그락 대장간: 내 아이디어, 누가 이미 만들었을까?" }] },
    twitter: { card: "summary_large_image", title: FIND_TITLE, description: FIND_DESCRIPTION, images: [image] }
  };
}

// 온보딩 전용 주소(FIND_HOSTS)로 들어왔는지: 두 입구(설명 먼저 / 온보딩 먼저)를 나눠 세는 데 쓴다.
async function onFindHost() {
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(":")[0].toLowerCase();
  return (process.env.FIND_HOSTS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean).includes(host);
}

export default async function FindPage() {
  // 가입은 대장간 주소에서 한다(온보딩이 다른 주소에서 열려 있어도 그쪽으로 보낸다. 로그인 쿠키가 거기 있다).
  const joinBase = (process.env.APP_BASE_URL ?? "").replace(/\/+$/, "");
  // 마을이 닫혀 있는 동안은 도깨비불·내 대장간을 새로 만들지 않고, 비슷한 공개 작품 찾기만 보여 준다.
  if (!VILLAGE_OPEN) return <FindProjects findHost={await onFindHost()} home={`${joinBase}/landing`} />;
  return <FindFlow couponText={COUPON_TEXT} findHost={await onFindHost()} joinBase={joinBase} />;
}
