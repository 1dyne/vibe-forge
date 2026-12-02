import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { viewerFromCookie } from "../../lib/viewer";
import LandingView from "./landing-view";
import "../css/landing.css";

export const dynamic = "force-dynamic";

const DESCRIPTION = "하드웨어를 몰라도 아이디어를 넣으면 회로도와 따라 할 조립 순서가 나와요. 부품을 사서 따라 하면 물건이 돼요.";

export const metadata: Metadata = {
  title: "달그락 대장간 · 아이디어를 넣으면 회로도와 따라 할 순서가 나와요",
  description: DESCRIPTION,
  openGraph: { title: "달그락 대장간", description: DESCRIPTION, siteName: "달그락 대장간", type: "website", locale: "ko_KR" }
};

// dalgrak.app의 첫 화면(로그인하지 않은 사람). proxy.ts가 "/"를 여기로 다시 쓴다.
// 로그인한 사람이 이 주소를 직접 열면 대장간으로 보낸다.
export default async function LandingPage() {
  if (await viewerFromCookie((await cookies()).get("dalgeurak_session")?.value)) redirect("/");
  return <LandingView />;
}
