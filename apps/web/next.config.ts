import path from "node:path";
import type { NextConfig } from "next";

// Baseline browser protections. serial=(self): 테스트 화면이 이 사이트 안에서만 Web Serial로 보드에 펌웨어를 올린다.
// microphone=(self): 채팅창의 받아쓰기와 음성 대화. camera=(self): 만들기 화면의 실시간 대화.
// frame-ancestors/X-Frame-Options stop another
// site from framing the dashboard to trick someone into pressing an approval
// button; no-referrer keeps personal links out of Referer headers.
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), serial=(self)" },
  ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : [])
];

const config: NextConfig = {
  devIndicators: false,
  // Railway 테스트 환경은 개발 서버로 뜬다. 그 주소에서 온 요청을 막지 않게 한다 (운영 빌드에는 영향 없음).
  allowedDevOrigins: ["*.up.railway.app"],
  poweredByHeader: false,
  // WASM을 스스로 읽는 패키지라 묶지 않고 그대로 쓴다.
  serverExternalPackages: ["manifold-3d"],
  // 전개도 PDF·SVG에 넣는 글꼴 파일. 서버가 실행 중에 읽으므로 서버 묶음(파일 추적)에 넣는다 (lib/unfold-font.ts)
  outputFileTracingIncludes: { "/api/projects/\\[id\\]/workbench/\\[itemId\\]": ["./assets/fonts/**/*"] },
  experimental: {
    externalDir: true,
    // 사진 20장과 PDF를 한 번에 받는다. 기본값(10MB)이면 그보다 큰 요청의 본문이 잘려 대화가 실패한다.
    proxyClientMaxBodySize: "40mb"
  },
  turbopack: {
    rules: {
      // 들여온 검사기 소스의 "./x.js" 상대 경로를 ./x.ts로 찾게 한다 (checker-import-loader.cjs, 소스는 그대로)
      "*.ts": {
        condition: { path: /^packages\/(wiring-lint|print-check|tolerance)\/src\// },
        loaders: [path.join(__dirname, "checker-import-loader.cjs")],
        as: "*.ts"
      }
    }
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/u/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Cache-Control", value: "no-store" }] },
      { source: "/u", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Cache-Control", value: "no-store" }] },
      { source: "/api/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      // 작동 목업의 격리된 틀(출처가 없는 iframe)이 three.js 모듈을 읽을 수 있게 한다. 공개 라이브러리 파일뿐이다.
      // 사용자가 자기 주소에 올린 웹 앱이 기본 사람 몸 파일을 불러올 수 있게 한다. 공개 파일뿐이다.
      { source: "/assets/human/:path*", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }, { key: "Cross-Origin-Resource-Policy", value: "cross-origin" }] },
      { source: "/vendor/three/:path*", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }, { key: "Cross-Origin-Resource-Policy", value: "cross-origin" }, { key: "Cache-Control", value: "public, max-age=86400" }] }
    ];
  }
};

export default config;
