import type { Metadata } from "next";
import InstructionView from "./instruction-view";
import "../css/instruction.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "내 조립 설명서 · 달그락 대장간" };

// 가입 직후 받는 한 장(영문 이름 Instruction): 3D 완성품 + 조립 미리보기 + 부품 목록과 어림 비용 + 두 갈래 버튼.
// 대장간 전체 작업 화면보다 가볍다. 로그인한 사람만 본다(proxy가 막는다).
export default async function InstructionPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const { p } = await searchParams;
  return <InstructionView projectId={p ?? null} />;
}
