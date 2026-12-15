import { NextRequest, NextResponse } from "next/server";
import { installerOs, installerUrl, NODE_DOWNLOAD_PAGE } from "../../../../lib/node-installer";

export const dynamic = "force-dynamic";

// 연결 앱 준비 안내의 "Node.js 설치 파일 받기" 단추가 오는 곳. nodejs.org의 지금 LTS 설치 파일로 보낸다.
export async function GET(request: NextRequest) {
  const os = installerOs(request.nextUrl.searchParams.get("os"));
  return NextResponse.redirect(os ? await installerUrl(os) : NODE_DOWNLOAD_PAGE, 302);
}
