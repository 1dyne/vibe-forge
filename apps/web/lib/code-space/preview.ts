// 작업 공간의 웹 파일(HTML·JS·CSS)을 미리보기용 한 문서로 묶는다. 순수 함수(서버·브라우저 공용).
//
// 미리보기는 달그락 화면 안의 가둔 틀(iframe sandbox="allow-scripts", srcdoc)에서 돈다.
// - sandbox에 allow-same-origin이 없어서 틀 안의 출처는 "없는 출처"다: 달그락의 쿠키·localStorage·IndexedDB에 닿지 못하고,
//   달그락 API를 불러도 로그인 쿠키가 따라가지 않는다. 맨 위 창을 다른 곳으로 보내거나 새 창·폼 전송도 못 한다.
// - 문서 맨 앞의 CSP(PREVIEW_CSP)로 바깥과의 통신을 막는다: 외부 스크립트·스타일·그림·fetch 없음.
//   열어 둔 것은 내 컴퓨터(localhost)의 http·ws와, 암호화된 웹소켓(wss)뿐이다.
// - 기기(Web Serial·Web Bluetooth·WebUSB) 권한은 틀에 주지 않는다. 틀 안의 코드는 그 API를 직접 부를 수 없다.
//   대신 바깥의 달그락 화면이 사람이 고른 시리얼 포트를 열고, 줄 단위 글만 postMessage로 주고받는다(BRIDGE_SHIM).
//   그래서 미리보기 코드는 "기기가 보낸 줄"과 "기기로 보낼 줄"만 다룬다.

export const PREVIEW_CSP = [
  "default-src 'none'", "script-src 'unsafe-inline' blob:", "style-src 'unsafe-inline'", "img-src data: blob:", "font-src data:", "media-src data: blob:",
  "connect-src ws://localhost:* ws://127.0.0.1:* http://localhost:* http://127.0.0.1:* wss:", "form-action 'none'", "base-uri 'none'", "frame-src 'none'", "worker-src blob:"
].join("; ");
/** 미리보기 틀의 sandbox 값. allow-same-origin·allow-top-navigation·allow-popups·allow-forms를 주지 않는다 */
export const PREVIEW_SANDBOX = "allow-scripts";
/** 미리보기 틀에 주는 기기 권한: 없음 (allow 속성으로 명시적으로 끈다) */
export const PREVIEW_ALLOW = "serial 'none'; bluetooth 'none'; usb 'none'; hid 'none'; camera 'none'; microphone 'none'; geolocation 'none'";

export const DEVICE_SCRIPT = "dalgrak-device.js";

/** 틀 안에 넣는 다리. window.dalgrak.serial로 기기의 줄을 받고 보낸다. console과 오류도 바깥으로 알린다 */
export const BRIDGE_SHIM = `(function(){
  var listeners=[],statusListeners=[],state={connected:false,preview:true};
  function post(m){m.source="dalgrak-preview";try{parent.postMessage(m,"*")}catch(e){}}
  window.dalgrak={preview:true,serial:{
    onLine:function(cb){listeners.push(cb);return function(){listeners=listeners.filter(function(x){return x!==cb})}},
    onStatus:function(cb){statusListeners.push(cb);cb(state.connected)},
    send:function(line){post({type:"serial-send",line:String(line).slice(0,2000)})},
    connect:function(){post({type:"serial-connect"})},
    get connected(){return state.connected}
  }};
  window.addEventListener("message",function(e){var m=e.data;if(!m||m.source!=="dalgrak-host")return;
    if(m.type==="serial-line")listeners.slice().forEach(function(cb){try{cb(String(m.line))}catch(err){post({type:"log",level:"error",text:String(err)})}});
    if(m.type==="serial-status"){state.connected=!!m.connected;statusListeners.slice().forEach(function(cb){try{cb(state.connected)}catch(err){}})}
  });
  ["log","info","warn","error"].forEach(function(level){var orig=console[level];console[level]=function(){try{post({type:"log",level:level,text:Array.prototype.map.call(arguments,function(a){try{return typeof a==="string"?a:JSON.stringify(a)}catch(e){return String(a)}}).join(" ").slice(0,2000)})}catch(e){}orig.apply(console,arguments)}});
  window.addEventListener("error",function(e){post({type:"log",level:"error",text:(e.message||"오류")+(e.lineno?" ("+e.lineno+"번째 줄)":"")})});
  window.addEventListener("unhandledrejection",function(e){post({type:"log",level:"error",text:"처리되지 않은 오류: "+String(e.reason&&e.reason.message||e.reason)})});
  post({type:"ready"});
})();`;

/** 묶음을 내려받아 내 컴퓨터에서 열 때 쓰는 같은 API(진짜 Web Serial). 크롬·엣지 PC에서 돈다 */
export const DEVICE_SCRIPT_SOURCE = `// 달그락 대장간이 넣은 파일이에요. 달그락의 미리보기에서는 달그락 화면이 기기와 이어 주고,
// 내려받아 내 컴퓨터에서 열 때는 이 파일이 브라우저의 Web Serial로 같은 일을 해요(크롬·엣지 PC).
// 쓰는 법: dalgrak.serial.onLine(function(line){ ... });  dalgrak.serial.send("log 2");  dalgrak.serial.connect();
// connect()는 버튼을 눌렀을 때처럼 사람이 직접 한 동작 안에서 불러야 포트 선택 창이 떠요.
(function(){
  if (window.dalgrak && window.dalgrak.preview) return;
  var listeners=[],statusListeners=[],port=null,writer=null,connected=false;
  function setStatus(v){connected=v;statusListeners.forEach(function(cb){cb(v)})}
  async function connect(baud){
    if(!navigator.serial){alert("이 브라우저는 USB 시리얼을 쓸 수 없어요. 크롬이나 엣지(PC)로 열어 주세요.");return}
    port=await navigator.serial.requestPort();await port.open({baudRate:baud||115200});setStatus(true);
    writer=port.writable.getWriter();var reader=port.readable.getReader(),decoder=new TextDecoder(),buffer="";
    try{for(;;){var r=await reader.read();if(r.done)break;buffer+=decoder.decode(r.value,{stream:true});var parts=buffer.split(/\\r?\\n/);buffer=parts.pop();parts.forEach(function(line){if(line.trim())listeners.forEach(function(cb){cb(line)})})}}
    finally{setStatus(false)}
  }
  window.dalgrak={preview:false,serial:{
    onLine:function(cb){listeners.push(cb)},onStatus:function(cb){statusListeners.push(cb);cb(connected)},
    send:function(line){if(writer)writer.write(new TextEncoder().encode(String(line)+"\\n"))},
    connect:connect,get connected(){return connected}
  }};
})();
`;

export type PreviewFile = { path: string; content: string };
export type PreviewBundle = { html: string; entry: string; inlined: string[]; missing: string[]; notes: string[] };

const dirOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "");
function resolve(from: string, ref: string): string | null {
  if (/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref)) return null;
  const clean = ref.split(/[?#]/)[0];
  const parts = (clean.startsWith("/") ? clean.slice(1) : dirOf(from) + clean).split("/");
  const out: string[] = [];
  for (const part of parts) { if (part === "." || part === "") continue; if (part === "..") { if (!out.length) return null; out.pop(); } else out.push(part); }
  return out.join("/");
}
const escapeScript = (code: string) => code.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
const escapeStyle = (css: string) => css.replace(/<\/style/gi, "<\\/style");
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"))?.slice(1).find((v) => v !== undefined) ?? null;

/** 미리보기로 열 수 있는 HTML 파일들. web/index.html이 맨 앞 */
export function previewEntries(files: Array<{ path: string }>): string[] {
  const score = (p: string) => (p === "web/index.html" ? 0 : /(^|\/)index\.html?$/i.test(p) ? 1 : p.startsWith("web/") ? 2 : 3);
  return files.map((f) => f.path).filter((p) => /\.html?$/i.test(p)).sort((a, b) => score(a) - score(b) || a.localeCompare(b));
}

/** HTML 하나와 그것이 부르는 작업 공간 안의 CSS·JS·SVG를 한 문서로 묶는다 */
export function buildPreview(files: PreviewFile[], entryPath?: string): PreviewBundle | null {
  const entry = entryPath && files.some((f) => f.path === entryPath) ? entryPath : previewEntries(files)[0];
  const page = files.find((f) => f.path === entry);
  if (!page) return null;
  const byPath = new Map(files.map((f) => [f.path, f.content]));
  const inlined: string[] = [];
  const missing: string[] = [];
  const notes: string[] = [];
  const modules: Record<string, string> = {};
  const moduleEntries: string[] = [];

  function addModule(path: string) {
    if (path in modules) return;
    const source = byPath.get(path);
    if (source === undefined) { if (!missing.includes(path)) missing.push(path); return; }
    modules[path] = source;
    inlined.push(path);
    for (const m of source.matchAll(/(?:import|export)\s[^'"`;]*?from\s*["']([^"']+)["']|import\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
      const ref = m[1] ?? m[2] ?? m[3];
      if (!/^\.{0,2}\//.test(ref)) { if (!notes.includes(`‘${ref}’ 같은 바깥 패키지는 미리보기에서 불러올 수 없어요.`)) notes.push(`‘${ref}’ 같은 바깥 패키지는 미리보기에서 불러올 수 없어요.`); continue; }
      const target = resolve(path, ref);
      if (target && /\.ts$/i.test(target)) notes.push(`${target}: 브라우저는 .ts 파일을 그대로 돌리지 못해요. 브라우저용 코드는 .js로 써 주세요.`);
      else if (target) addModule(target);
    }
  }

  let html = page.content;
  html = html.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/rel\s*=\s*["']?stylesheet/i.test(tag)) return /rel\s*=\s*["']?(icon|preload|modulepreload|manifest)/i.test(tag) ? "" : tag;
    const href = attr(tag, "href");
    const target = href ? resolve(entry, href) : null;
    if (!target) { notes.push(`바깥 스타일(${(href ?? "").slice(0, 60)})은 미리보기에서 불러오지 않아요.`); return ""; }
    const css = byPath.get(target);
    if (css === undefined) { missing.push(target); return ""; }
    inlined.push(target);
    return `<style data-from="${target}">\n${escapeStyle(css)}\n</style>`;
  });
  html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (tag, attrs: string, body: string) => {
    const src = attr(`<script${attrs}>`, "src");
    const isModule = /type\s*=\s*["']?module/i.test(attrs);
    if (!src) {
      if (isModule && /\bfrom\s*["']\.{0,2}\/|import\s*["']\.{0,2}\//.test(body)) { const name = `${entry}#inline${moduleEntries.length}`; byPath.set(name, body); addModule(name); moduleEntries.push(name); return ""; }
      return tag;
    }
    const target = resolve(entry, src);
    if (!target) { notes.push(`바깥 스크립트(${src.slice(0, 60)})는 미리보기에서 불러오지 않아요. 필요한 코드는 작업 공간에 파일로 넣어 주세요.`); return ""; }
    if (target.split("/").pop() === DEVICE_SCRIPT) return "";
    if (/\.ts$/i.test(target)) { notes.push(`${target}: 브라우저는 .ts 파일을 그대로 돌리지 못해요. 브라우저용 코드는 .js로 써 주세요.`); return ""; }
    if (isModule) { addModule(target); if (target in modules) moduleEntries.push(target); return ""; }
    const code = byPath.get(target);
    if (code === undefined) { missing.push(target); return ""; }
    inlined.push(target);
    return `<script data-from="${target}">\n${escapeScript(code)}\n</script>`;
  });
  html = html.replace(/(<img\b[^>]*?\ssrc\s*=\s*)(["'])([^"']+)\2/gi, (whole, head: string, quote: string, src: string) => {
    const target = resolve(entry, src);
    const svg = target && /\.svg$/i.test(target) ? byPath.get(target) : undefined;
    if (svg === undefined) return whole;
    inlined.push(target!);
    return `${head}${quote}data:image/svg+xml;utf8,${encodeURIComponent(svg)}${quote}`;
  });
  // 틀 안에서 CSP를 느슨하게 바꾸지 못하게, 문서가 가진 CSP meta와 base는 뺀다
  html = html.replace(/<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy[^>]*>/gi, "").replace(/<base\b[^>]*>/gi, "");

  const loader = moduleEntries.length ? `<script>(function(){
  var sources=${escapeScript(JSON.stringify(modules))},entries=${escapeScript(JSON.stringify(moduleEntries))},urls={},busy={};
  function dir(p){p=p.split("#")[0];return p.indexOf("/")>=0?p.slice(0,p.lastIndexOf("/")+1):""}
  function resolve(from,ref){var parts=(dir(from)+ref).split("/"),out=[];parts.forEach(function(x){if(x==="."||x==="")return;if(x==="..")out.pop();else out.push(x)});return out.join("/")}
  function url(path){
    if(urls[path])return urls[path];
    if(busy[path]||!(path in sources))return null;
    busy[path]=true;
    var code=sources[path].replace(/((?:import|export)\\s[^'"\`;]*?from\\s*|import\\s*|import\\(\\s*)(["'])(\\.{0,2}\\/[^"']+)\\2/g,function(all,head,q,ref){var u=url(resolve(path,ref));return u?head+q+u+q:all});
    urls[path]=URL.createObjectURL(new Blob([code],{type:"text/javascript"}));
    return urls[path];
  }
  entries.reduce(function(chain,path){return chain.then(function(){var u=url(path);return u?import(u):null})},Promise.resolve()).catch(function(e){console.error("스크립트를 불러오지 못했어요: "+(e&&e.message||e))});
})();</script>` : "";

  const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}"><script>${BRIDGE_SHIM}</script>`;
  if (/<head\b[^>]*>/i.test(html)) html = html.replace(/<head\b[^>]*>/i, (m) => `${m}${head}`);
  else if (/<html\b[^>]*>/i.test(html)) html = html.replace(/<html\b[^>]*>/i, (m) => `${m}<head>${head}</head>`);
  else html = `<!doctype html><html><head>${head}</head><body>${html}</body></html>`;
  if (loader) html = /<\/body\s*>/i.test(html) ? html.replace(/<\/body\s*>/i, `${loader}</body>`) : `${html}${loader}`;
  for (const path of missing) notes.push(`${path} 파일이 작업 공간에 없어요.`);
  return { html, entry, inlined: [...new Set(inlined)], missing, notes: [...new Set(notes)] };
}
