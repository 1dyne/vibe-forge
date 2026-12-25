import type { Metadata } from "next";
import DemoBuild from "./demo-build";

export const metadata: Metadata = { title: "만들기 화면 보기", robots: { index: false } };

type Props = { searchParams: Promise<{ at?: string; theme?: string; stuck?: string; minutes?: string; blocked?: string }> };

// 만들기 화면 조각을 눈으로 확인하는 자리. 보기 프로젝트(자세 밴드)로만 움직이고 아무것도 저장하지 않는다.
// ?at=5 다섯 단계를 끝낸 모습 · ?stuck=bridge 그 단계에서 막힌 모습 · ?theme=dark · ?minutes=60 · ?blocked=1
export default async function DemoBuildGuidePage({ searchParams }: Props) {
  const q = await searchParams;
  return <DemoBuild at={Math.max(0, Math.min(99, Number(q.at) || 0))} theme={q.theme === "dark" ? "dark" : q.theme === "light" ? "light" : undefined} stuck={q.stuck ?? null} minutes={Number(q.minutes) || null} blocked={q.blocked === "1"} />;
}
