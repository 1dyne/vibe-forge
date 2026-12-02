import { redirect } from "next/navigation";
import { readSeed } from "../../../lib/find/seed";

export const dynamic = "force-dynamic";

// 예전의 "달그락 대장간이 뭐예요?" 자리. 소개는 이제 대장간 첫 화면(설명형, /landing)이 맡고,
// 온보딩에서 아이디어 쪽지(?seed=)를 들고 온 사람은 바로 가입 화면으로 간다(가입하면 그 아이디어가 첫 프로젝트).
// 마을 문 앞의 "달그락 대장간이 뭐야?" 같은 예전 링크가 이 주소를 가리킨다.
export default async function About({ searchParams }: { searchParams: Promise<{ seed?: string }> }) {
  const token = (await searchParams).seed ?? null;
  const base = (process.env.APP_BASE_URL ?? "").replace(/\/+$/, "");
  if (token && readSeed(token)) redirect(`${base}/join?${new URLSearchParams({ seed: token, entry: "find" })}`);
  redirect(`${base}/landing`);
}
