import type { Metadata, Viewport } from "next";
import "@fontsource/noto-sans-kr/400.css";
import "@fontsource/noto-sans-kr/500.css";
import "@fontsource/noto-sans-kr/700.css";
import "@fontsource/jua/400.css";
import "./styles.css";
import "./css/forge-scene.css";
import "./css/files.css";
import "./css/learn.css";
import "./css/revision.css";
import "./css/verify.css";
import "./css/qa.css";
import "./css/scope.css";
import "./css/card-prompt.css";
import "./css/ink.css";
import "./css/intro.css";
import "./css/firmware.css";
import "./css/web-ai.css";
import "./css/code.css";
import "./css/chat-ui.css";
import "./css/mint.css";
import "./css/jo.css";
import "./css/desk.css";
import "./css/tabs.css";
import "./css/filament.css";
import "./css/spec.css";

// 본문 Noto Sans KR, 제목·이름표 Jua(굵은 먹선의 달그락 그림과 결을 맞춘 둥근 글꼴). 이름은 styles.css의 --font-sans, --font-display.
// 글꼴 파일은 패키지로 함께 들고 있다. 빌드할 때 구글에서 받아 오면(next/font/google) 연결이 끊긴 날 빌드가 통째로 멈춘다.

export const metadata: Metadata = {
  title: "달그락 대장간",
  description: "아이디어에서 실물 제작까지 함께 판단하는 제작 에이전트",
  // 아이콘은 app/favicon.ico · app/icon.png · app/apple-icon.png 파일 규약으로 자동 연결된다.
  // 여기에 icons를 직접 쓰면 그 자동 감지가 통째로 덮어써져 <link rel="icon">이 사라진다(탭 아이콘이 빈 문서로 보였던 원인).
  appleWebApp: { capable: true, title: "달그락" }
};

export const viewport: Viewport = { themeColor: "#94D2C9" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
