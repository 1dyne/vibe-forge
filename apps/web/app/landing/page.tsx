import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { viewerFromCookie } from "../../lib/viewer";
import LandingView from "./landing-view";
import "../css/landing.css";

export const dynamic = "force-dynamic";

const DESCRIPTION = "만들고 싶은 걸 말하면 3D 완성품 모습, 조립 순서, 부품 목록이 담긴 조립 설명서가 나와요. 하드웨어가 처음이어도 부품을 사서 따라 하면 물건이 돼요.";

export const metadata: Metadata = {
  title: "달그락 대장간 · 만들고 싶은 걸 말하면 조립 설명서가 나와요",
  description: DESCRIPTION,
  openGraph: { title: "달그락 대장간", description: DESCRIPTION, siteName: "달그락 대장간", type: "website", locale: "ko_KR" }
};

// dalgrak.app의 첫 화면(로그인하지 않은 사람). proxy.ts가 "/"를 여기로 다시 쓴다.
// 로그인한 사람이 이 주소를 직접 열면 대장간으로 보낸다.
export default async function LandingPage() {
  if (await viewerFromCookie((await cookies()).get("dalgeurak_session")?.value)) redirect("/");
  return <LandingView />;
}
