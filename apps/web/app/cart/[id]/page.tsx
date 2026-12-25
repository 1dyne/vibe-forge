import type { Metadata } from "next";
import JoCartCard from "../../jo-cart-card";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "조 장바구니 · 달그락 대장간" };

// 조 장바구니만 따로 여는 화면(/cart/<프로젝트 ID>). 작업 화면에 카드를 놓기 전에도 써 볼 수 있게 둔다.
// 로그인한 사람만 보고(proxy가 막는다), 목록은 /api/projects/<id>/cart 가 자기 프로젝트일 때만 준다.
export default async function CartPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <main style={{ maxWidth: 520, margin: "0 auto", padding: "16px 12px" }}><JoCartCard projectId={id} /></main>;
}
