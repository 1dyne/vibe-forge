import type { Metadata } from "next";
import { siteOrigin } from "../../lib/find/site";
import HiView from "./hi-view";

const TITLE = "안녕하세요, 달그락 대장간이에요";
const DESCRIPTION = "만들고 싶은 걸 말하면, 나만의 조립 설명서가 나와요. 첫 베타테스터를 찾고 있어요.";

export async function generateMetadata(): Promise<Metadata> {
  return { metadataBase: new URL(await siteOrigin()), title: TITLE, description: DESCRIPTION, openGraph: { title: TITLE, description: DESCRIPTION, url: "/hi", images: ["/characters/idle.png"], locale: "ko_KR", type: "website" }, robots: { index: false } };
}

// 현장에서 QR로 여는 한 장짜리 소개: 달그락 → 영상 → 요즘 만드는 것 → 만든 사람 → 베타테스트 신청.
// 본 서비스로 들어가는 단추는 두지 않는다. 사진·영상·인스타는 profile.ts 에서 바꾼다.
export default function HiPage() {
  return <HiView />;
}
