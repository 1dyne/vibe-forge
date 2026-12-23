import type { Metadata } from "next";
import "../fonts";
import EarlyForm from "./early-form";

export const metadata: Metadata = {
  title: "대장간 기다리기 · 달그락 대장간",
  description: "만들고 싶은 걸 말하면 부품, 회로, 조립 설명서까지 같이 만드는 달그락 대장간. 메일을 남기면 열릴 때 먼저 알려 드려요.",
  robots: { index: false }
};

// 대장간 기다리기: 메일만 받는 한 장짜리 화면. 랜딩과 첫 설계도의 단추가 여기로 온다.
// 명단은 /find 신청과 같은 곳(find_waitlist)에 쌓이고 /admin/find 에서 보고 CSV로 내려받는다.
export default function EarlyPage() {
  return <EarlyForm />;
}
