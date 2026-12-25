import type { Metadata } from "next";
import PlanPanel from "../plan-panel";

// 요금만 따로 보는 화면(휴대폰에서 바로 열 수 있게). 내 계정 창의 "요금" 탭과 같은 내용이다.
export const metadata: Metadata = { title: "요금 · 달그락 대장간" };

export default function PlanPage() {
  return <main className="plan-page">
    <header><a href="/" aria-label="대장간으로 돌아가기">←</a><h1>요금</h1></header>
    <PlanPanel standalone />
  </main>;
}
