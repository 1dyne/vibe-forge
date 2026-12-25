import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

// 조 장바구니는 프로젝트의 '준비하기' 탭에 있다. 예전 주소(/cart/<프로젝트 ID>)로 온 사람은 그리로 보낸다.
export default async function CartPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/?p=${encodeURIComponent(id)}&tab=prepare`);
}
