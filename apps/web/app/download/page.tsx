import type { Metadata } from "next";
import { headers } from "next/headers";
import { handheldAgent, setupOs } from "../../lib/helper-setup";
import DownloadView from "./download-view";

// 연결 앱을 로그인 없이 받는 곳. 링크 하나로 "이걸 받으세요"라고 알려 줄 수 있게 한다.
// 계정과 컴퓨터를 잇는 것은 설치한 뒤의 '허용'이라, 이 화면은 누구인지 묻지도 보지도 않는다.

export const metadata: Metadata = {
  title: "내 AI로 쓰기 · 달그락 대장간",
  description: "내 ChatGPT·Claude 요금제로 달그락 대장간을 써요. 설치 파일을 받아 한 번만 열면 돼요.",
  openGraph: { title: "내 AI로 쓰기 · 달그락 대장간", description: "설치 파일을 받아 한 번만 열면 돼요.", siteName: "달그락 대장간", type: "website", locale: "ko_KR" }
};

export default async function DownloadPage() {
  // 컴퓨터 종류를 서버에서 먼저 가려, 다른 컴퓨터의 안내가 잠깐 보였다 바뀌지 않게 한다
  const agent = (await headers()).get("user-agent") ?? "";
  return <DownloadView startOs={setupOs(agent)} startHandheld={handheldAgent(agent)} />;
}
