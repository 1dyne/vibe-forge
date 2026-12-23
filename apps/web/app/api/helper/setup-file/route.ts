import { SETUP_FILE_NAME, setupBat } from "../../../../lib/helper-setup";

// 설치 마법사의 "설치 파일 받기"(윈도우). 사람마다 다른 값이나 비밀은 들어 있지 않다. 로그인은 켠 뒤 브라우저에서 한다.
export function GET() {
  return new Response(setupBat(), { headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${SETUP_FILE_NAME}"`, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
