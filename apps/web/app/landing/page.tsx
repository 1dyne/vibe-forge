import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { viewerFromCookie } from "../../lib/viewer";
import LandingView from "./landing-view";
import { FAQ } from "./faq";
import "../css/landing.css";

export const dynamic = "force-dynamic";

const DESCRIPTION = "만들고 싶은 물건을 이야기하면 AI 도깨비들이 부품 추천, 회로 설계, 3D 모델링부터 조립 설명서까지 준비합니다. 하드웨어와 코딩이 처음이어도 직접 만들어 보세요.";
const OG_TITLE = "이런 거 어디 안 파나? 없으면, 만들어 볼까요?";
const OG_DESCRIPTION = "당신의 아이디어를 들은 도깨비들이 설계부터 조립까지 함께합니다. 세상에 하나뿐인 물건을 만드는 곳, 달그락 대장간.";

export const metadata: Metadata = {
  title: "달그락 대장간 · 상상한 물건을 직접 만드는 AI 하드웨어 제작 플랫폼",
  description: DESCRIPTION,
  openGraph: { title: OG_TITLE, description: OG_DESCRIPTION, siteName: "달그락 대장간", type: "website", locale: "ko_KR" },
  twitter: { card: "summary", title: OG_TITLE, description: OG_DESCRIPTION }
};

// 검색 엔진과 AI가 읽는 구조화 데이터(schema.org). 자주 묻는 질문은 화면에 보이는 글과 같은 것을 쓴다.
const STRUCTURED = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "SoftwareApplication", name: "달그락 대장간", url: "https://dalgrak.app/", applicationCategory: "DesignApplication", operatingSystem: "Web", inLanguage: "ko", description: DESCRIPTION },
    { "@type": "FAQPage", mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }
  ]
};

// dalgrak.app의 첫 화면(로그인하지 않은 사람). proxy.ts가 "/"를 여기로 다시 쓴다.
// 로그인한 사람이 이 주소를 직접 열면 대장간으로 보낸다.
export default async function LandingPage() {
  if (await viewerFromCookie((await cookies()).get("dalgeurak_session")?.value)) redirect("/");
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED).replace(/</g, "\\u003c") }} />
    <LandingView />
  </>;
}
