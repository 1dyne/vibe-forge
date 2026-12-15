import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { viewerFromCookie } from "../../lib/viewer";
import LandingView from "./landing-view";
import { FAQ } from "./faq";
import "../css/landing.css";

export const dynamic = "force-dynamic";

const DESCRIPTION = "앱으로는 해결되지 않는 불편을 직접 만들어 해결합니다. 아이디어를 넣으면 AI 에이전트 다섯이 부품 목록, 회로와 핀 연결, 3D 모습, 조립 순서를 조립 설명서 한 장으로 정리합니다. 하드웨어가 처음이어도 됩니다.";

export const metadata: Metadata = {
  title: "달그락 대장간 · 아이디어를 넣으면 조립 설명서가 나옵니다",
  description: DESCRIPTION,
  openGraph: { title: "달그락 대장간", description: DESCRIPTION, siteName: "달그락 대장간", type: "website", locale: "ko_KR" },
  twitter: { card: "summary", title: "달그락 대장간", description: DESCRIPTION }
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
