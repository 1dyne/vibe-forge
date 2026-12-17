import type { Metadata } from "next";
import { cookies } from "next/headers";
import { SESSION_COOKIE, viewerFromCookie } from "../../lib/viewer";
import Shell from "./shell";
import "./village.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "달그락 마을", description: "필요한 것이 있는 사람과 만드는 사람이 만나는 곳. 만든 것을 올리고, 소원 연등을 걸고, 같이 만들 사람을 찾아요.", robots: { index: false } };

// 달그락 마을. 로그인한 참여자에게 열린다(proxy.ts가 로그인하지 않은 사람을 로그인으로 보낸다).
// 운영자 비밀번호 로그인은 마을에 이름이 없으므로 안내만 보여 준다(운영 화면은 /admin/village).
export default async function VillageLayout({ children }: { children: React.ReactNode }) {
  const viewer = await viewerFromCookie((await cookies()).get(SESSION_COOKIE)?.value);
  if (viewer?.kind !== "user") {
    return <main className="village v-solo"><section className="v-card v-gate">
      <img src="/village/sprites/dalgrak-wave-still.webp" alt="" width={120} height={120} />
      <h1>달그락 마을은 참여자 계정으로 들어와요</h1>
      <p>지금은 운영자 로그인이에요. 마을에서는 글을 쓰는 사람마다 이름이 있어야 해서, 참여자 계정으로 로그인한 뒤 들어와 주세요. 신고와 부품사 표시는 운영 화면에서 해요.</p>
      <p><a className="v-btn" href="/admin/village">마을 운영 화면</a> <a className="v-btn is-ghost" href="/">대장간으로</a></p>
    </section></main>;
  }
  return <Shell>{children}</Shell>;
}
