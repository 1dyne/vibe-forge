// 작동 목업: 달그락이 직접 짠 HTML·CSS·JS(three.js 포함)를 작업대에서 그대로 돌린다.
// 기본 도형 스케치로는 뚜껑이 어디서 열리는지, 불이 어떻게 켜지는지 보여 줄 수 없어서 만든 길이다.
// 기준: 클로드가 아티팩트로 만들던 목업 문서를 고치지 않고 넣어도 그대로 돌아야 한다.
// - 온전한 문서(<!DOCTYPE html>…)도, <body> 안에 들어갈 조각도 받는다.
// - three.js를 CDN 주소로 불러도 이 사이트의 /vendor/three/ 로 바꿔 읽는다(바깥으로 나가지 않는다).
// 코드는 격리된 틀에서만 돈다:
// - iframe sandbox="allow-scripts"만 준다(allow-same-origin 없음). 틀 안의 코드는 출처가 없어 쿠키·저장소·달그락 화면에 닿지 못한다.
// - 틀 안의 CSP로 바깥 주소를 모두 막는다. 정책은 받은 문서와 상관없이 언제나 문서의 맨 앞에 온다. 읽을 수 있는 것은 이 사이트의 /vendor/three/ (three.js)뿐이다.
// 이 파일은 브라우저도 읽는다(node 모듈을 쓰지 않는다).

export const MAX_CONCEPT_HTML_CHARS = 300_000;

const KIT = "/vendor/three/";
/** 흔한 CDN의 three.js 주소를 이 사이트의 것으로 바꾼다. 판(버전)은 이 사이트에 놓인 것 하나다 */
const CDN_THREE = /https?:\/\/(?:cdn\.jsdelivr\.net\/npm|unpkg\.com|esm\.sh|cdn\.skypack\.dev|ga\.jspm\.io\/npm:|cdnjs\.cloudflare\.com\/ajax\/libs)\/three(?:\.js)?[@/][^/"'\s]*\/?/gi;
export function localizeThree(html: string, origin = ""): string {
  const kit = `${origin}${KIT}`;
  return html.replace(CDN_THREE, "\u0000")
    .replace(/\u0000(?:build\/)?three(?:\.module)?(?:\.min)?\.js/g, `${kit}three.module.min.js`)
    .replace(/\u0000examples\/jsm\//g, `${kit}addons/`)
    // 주소가 패키지 이름에서 끝난 것(esm.sh/three@0.160.0 등)
    .replace(/\u0000(?=["'])/g, `${kit}three.module.min.js`)
    .replace(/\u0000/g, kit);
}

/** 받기 전에 걸러 낼 것. 어차피 틀 안에서 막히지만, 달그락이 바로 고치도록 이유를 돌려준다 */
export function liveHtmlProblems(input: string): string[] {
  const out: string[] = [];
  if (!input.trim()) out.push("html이 비어 있어요.");
  const html = localizeThree(input);
  // 글꼴·스타일시트 링크는 막혀도 기본 글꼴로 보이므로 그냥 둔다. 스크립트가 바깥에서 오는 것만 돌려보낸다.
  if (/<script[^>]+src\s*=\s*["']\s*(https?:)?\/\//i.test(html) || /\bfrom\s+["']https?:\/\//i.test(html) || /\bimport\s*\(?\s*["']https?:\/\//i.test(html) || /"https?:\/\/[^"]+"\s*[,}]/.test(html.match(/<script[^>]+importmap[^>]*>([\s\S]*?)<\/script>/i)?.[1] ?? "")) out.push("three.js가 아닌 바깥 스크립트(CDN)는 틀 안에서 막혀 있어요. three.js와 그 부가 기능(three/addons/…)은 그대로 쓸 수 있고, 그 밖의 라이브러리는 코드를 직접 넣어 주세요.");
  if (/\bfetch\s*\(|XMLHttpRequest|WebSocket\s*\(/.test(html)) out.push("틀 안에서는 네트워크 요청이 막혀 있어요. 필요한 값은 코드 안에 넣어 주세요.");
  return out;
}

/** 오류를 틀 안에 보이고, 칸이 접혀 크기가 0이 된 때의 resize는 목업에 넘기지 않는다(0으로 나눠 카메라가 깨지면 다시 펴도 빈 화면이다) */
const ERROR_CATCHER = `<script>(function(){window.addEventListener('resize',function(e){if(!innerWidth||!innerHeight)e.stopImmediatePropagation();},true);function show(m){var d=document.getElementById('__dalgrak_err');if(!d){d=document.createElement('pre');d.id='__dalgrak_err';d.style.cssText='position:fixed;left:8px;right:8px;bottom:8px;margin:0;padding:8px 10px;background:#fff3f0;color:#a32a1c;border:1px solid #e9b4aa;border-radius:8px;font:12px/1.4 monospace;white-space:pre-wrap;z-index:99999;max-height:40%;overflow:auto';(document.body||document.documentElement).appendChild(d);}d.textContent='목업 코드에서 오류가 났어요. 달그락에게 이 글을 보내 주세요.\\n'+m;}window.addEventListener('error',function(e){show(String(e.message||e.error||'오류')+(e.lineno?' ('+e.lineno+'번째 줄)':''));});window.addEventListener('unhandledrejection',function(e){show(String(e.reason&&e.reason.message||e.reason||'오류'));});})();</script>`;

/** 격리된 틀에 넣을 문서. origin은 이 사이트의 주소(three.js를 읽을 곳) */
export function liveDocument(input: string, origin: string): string {
  const kit = `${origin}${KIT}`;
  // 휴대폰에는 마우스가 없다: "마우스로 끌어"는 "끌어"로 보인다
  const html = localizeThree(input, origin).replace(/마우스로\s+(?=끌|드래그)/g, "");
  const csp = `default-src 'none'; script-src 'unsafe-inline' ${kit}; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'`;
  const importMap = /<script[^>]+type\s*=\s*["']importmap["']/i.test(html) ? "" : `<script type="importmap">${JSON.stringify({ imports: { three: `${kit}three.module.min.js`, "three/addons/": `${kit}addons/`, "three/examples/jsm/": `${kit}addons/` } })}</script>`;
  // 정책은 달그락의 코드보다 먼저 와야 한다. 받은 문서에서 <head>를 찾아 끼워 넣지 않는다:
  // 주석 안의 <head>나 <head> 앞의 <script>로 정책을 건너뛸 수 있었다. 문서가 무엇이든 맨 앞에 붙인다.
  // 맨 앞의 <meta>는 브라우저가 스스로 만든 <head>에 들어가고, 뒤에 오는 <html>·<head> 태그는 그 위에 합쳐진다.
  const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">${importMap}${ERROR_CATCHER}`;
  if (/^\s*(<!doctype[^>]*>\s*)?<html[\s>]/i.test(html)) return `<!doctype html>${head}${html.replace(/^\s*<!doctype[^>]*>/i, "")}`;
  return `<!doctype html><html lang="ko"><head>${head}<meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;font-family:system-ui,sans-serif}canvas{display:block}</style></head><body>${html}</body></html>`;
}
