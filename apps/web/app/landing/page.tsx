import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { viewerFromCookie } from "../../lib/viewer";
import LandingView from "./landing-view";
import "../css/landing.css";

export const dynamic = "force-dynamic";

const DESCRIPTION = "하드웨어 아이디어를 말하면 대장·전자회로·기구설계·소프트웨어·제품 디자인 AI 에이전트가 일을 나눠 맡아 부품 목록, 회로와 핀 연결, 3D 모습, 조립 순서를 함께 만듭니다. 하드웨어가 처음이어도 브라우저에서 시작할 수 있습니다.";

export const metadata: Metadata = {
  title: "달그락 대장간 · 만들고 싶은 걸 말하면 하드웨어 작업대가 열립니다",
  description: DESCRIPTION,
  openGraph: { title: "달그락 대장간", description: DESCRIPTION, siteName: "달그락 대장간", type: "website", locale: "ko_KR" },
  twitter: { card: "summary", title: "달그락 대장간", description: DESCRIPTION }
};

// dalgrak.app의 첫 화면(로그인하지 않은 사람). proxy.ts가 "/"를 여기로 다시 쓴다.
// 로그인한 사람이 이 주소를 직접 열면 대장간으로 보낸다.
export default async function LandingPage() {
  if (await viewerFromCookie((await cookies()).get("dalgeurak_session")?.value)) redirect("/");
  return <LandingView />;
}
