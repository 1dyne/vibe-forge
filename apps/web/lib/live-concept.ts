// 작동 목업: 달그락이 직접 짠 HTML·CSS·JS(three.js 포함)를 작업대에서 그대로 돌린다.
// 기본 도형 스케치로는 뚜껑이 어디서 열리는지, 불이 어떻게 켜지는지 보여 줄 수 없어서 만든 길이다.
// 코드는 격리된 틀에서만 돈다:
// - iframe sandbox="allow-scripts"만 준다(allow-same-origin 없음). 틀 안의 코드는 출처가 없어 쿠키·저장소·달그락 화면에 닿지 못한다.
// - 틀 안의 CSP로 바깥 주소를 모두 막는다. 읽을 수 있는 것은 이 사이트의 /vendor/three/ (three.js)뿐이다.
// 이 파일은 브라우저도 읽는다(node 모듈을 쓰지 않는다).

export const MAX_CONCEPT_HTML_CHARS = 300_000;

/** 받기 전에 걸러 낼 것. 어차피 틀 안에서 막히지만, 달그락이 바로 고치도록 이유를 돌려준다 */
export function liveHtmlProblems(html: string): string[] {
  const out: string[] = [];
  if (!html.trim()) out.push("html이 비어 있어요.");
  if (/(src|href)\s*=\s*["']\s*(https?:)?\/\//i.test(html) || /\bfrom\s+["']https?:\/\//i.test(html) || /\bimport\s*\(\s*["']https?:\/\//i.test(html)) out.push("바깥 주소(CDN 등)는 틀 안에서 막혀 있어요. three.js는 <script type=\"module\">에서 import * as THREE from 'three', 부가 기능은 'three/addons/controls/OrbitControls.js'처럼 불러요. 그 밖의 라이브러리는 코드를 직접 넣어요.");
  if (/\bfetch\s*\(|XMLHttpRequest|WebSocket\s*\(/.test(html)) out.push("틀 안에서는 네트워크 요청이 막혀 있어요. 필요한 값은 코드 안에 넣어 주세요.");
  return out;
}

const ERROR_CATCHER = `<script>(function(){function show(m){var d=document.getElementById('__dalgrak_err');if(!d){d=document.createElement('pre');d.id='__dalgrak_err';d.style.cssText='position:fixed;left:8px;right:8px;bottom:8px;margin:0;padding:8px 10px;background:#fff3f0;color:#a32a1c;border:1px solid #e9b4aa;border-radius:8px;font:12px/1.4 monospace;white-space:pre-wrap;z-index:99999;max-height:40%;overflow:auto';(document.body||document.documentElement).appendChild(d);}d.textContent='목업 코드에서 오류가 났어요. 달그락에게 이 글을 보내 주세요.\\n'+m;}window.addEventListener('error',function(e){show(String(e.message||e.error||'오류')+(e.lineno?' ('+e.lineno+'번째 줄)':''));});window.addEventListener('unhandledrejection',function(e){show(String(e.reason&&e.reason.message||e.reason||'오류'));});})();</script>`;

/** 격리된 틀에 넣을 문서. origin은 이 사이트의 주소(three.js를 읽을 곳) */
export function liveDocument(html: string, origin: string): string {
  const kit = `${origin}/vendor/three/`;
  const csp = `default-src 'none'; script-src 'unsafe-inline' ${kit}; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'`;
  const importMap = JSON.stringify({ imports: { three: `${kit}three.module.min.js`, "three/addons/": `${kit}addons/`, "three/examples/jsm/": `${kit}addons/` } });
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width,initial-scale=1"><script type="importmap">${importMap}</script>${ERROR_CATCHER}<style>html,body{margin:0;height:100%;font-family:system-ui,sans-serif}canvas{display:block}</style></head><body>${html}</body></html>`;
}
