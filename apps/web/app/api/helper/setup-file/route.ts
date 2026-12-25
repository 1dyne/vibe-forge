import { SETUP_FILE_NAME, SETUP_MAC_ZIP, setupBat } from "../../../../lib/helper-setup";
import { setupCommandZip } from "../../../../lib/helper-setup-file";

// 설치 마법사의 "설치 파일 받기". 윈도우는 .bat, 맥(?os=mac)은 실행 권한을 살린 ZIP 안의 .command.
// 사람마다 다른 값이나 비밀은 들어 있지 않다. 로그인은 켠 뒤 브라우저에서 한다.
export function GET(request?: Request) {
  const mac = !!request && new URL(request.url).searchParams.get("os") === "mac";
  const headers = { "content-type": mac ? "application/zip" : "application/octet-stream", "content-disposition": `attachment; filename="${mac ? SETUP_MAC_ZIP : SETUP_FILE_NAME}"`, "cache-control": "no-store", "x-content-type-options": "nosniff" };
  return mac ? new Response(setupCommandZip() as BodyInit, { headers }) : new Response(setupBat(), { headers });
}
