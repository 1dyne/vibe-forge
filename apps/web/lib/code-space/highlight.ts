// 코드 화면의 가벼운 문법 색. 서버·브라우저 공용 순수 함수.
// 제대로 된 문법 분석이 아니다: 주석·문자열·숫자·예약어·전처리 줄만 가려서 눈에 걸리게 한다.
// 줄 단위로 돌고, 여러 줄 주석(/* */, <!-- -->) 안인지만 다음 줄로 넘긴다.

export type TokenKind = "plain" | "comment" | "string" | "number" | "keyword" | "pre" | "tag";
export type Token = { kind: TokenKind; text: string };
export type Lang = "c" | "js" | "py" | "html" | "css" | "md" | "text";

export function langOf(path: string): Lang {
  const ext = path.toLowerCase().split(".").pop() ?? "";
  if (["ino", "h", "hpp", "c", "cc", "cpp"].includes(ext)) return "c";
  if (["js", "mjs", "cjs", "ts", "tsx", "jsx", "json"].includes(ext)) return "js";
  if (ext === "py") return "py";
  if (["html", "htm", "svg", "xml"].includes(ext)) return "html";
  if (ext === "css") return "css";
  if (ext === "md") return "md";
  return "text";
}

const WORDS: Record<"c" | "js" | "py", Set<string>> = {
  c: new Set("void int long short char float double bool unsigned signed const static volatile struct class enum union typedef if else for while do switch case default break continue return true false nullptr NULL uint8_t uint16_t uint32_t int8_t int16_t int32_t size_t String byte auto namespace using public private protected new delete sizeof inline extern HIGH LOW INPUT OUTPUT INPUT_PULLUP".split(" ")),
  js: new Set("const let var function return if else for while do switch case default break continue new delete typeof instanceof in of class extends import export from async await try catch finally throw true false null undefined this super yield type interface".split(" ")),
  py: new Set("def return if elif else for while in not and or is None True False import from as class try except finally raise with lambda pass break continue global yield async await".split(" "))
};

function push(out: Token[], kind: TokenKind, text: string) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.kind === kind) last.text += text;
  else out.push({ kind, text });
}

function codeLine(line: string, lang: "c" | "js" | "py" | "css", inBlock: boolean): { tokens: Token[]; inBlock: boolean } {
  const out: Token[] = [];
  let i = 0;
  if (lang === "c" && !inBlock && /^\s*#\s*[a-z]+/.test(line)) {
    const cut = line.indexOf("//");
    push(out, "pre", cut >= 0 ? line.slice(0, cut) : line);
    if (cut >= 0) push(out, "comment", line.slice(cut));
    return { tokens: out, inBlock: false };
  }
  const blockComments = lang !== "py";
  while (i < line.length) {
    if (inBlock) {
      const end = line.indexOf("*/", i);
      if (end < 0) { push(out, "comment", line.slice(i)); return { tokens: out, inBlock: true }; }
      push(out, "comment", line.slice(i, end + 2)); i = end + 2; inBlock = false; continue;
    }
    const ch = line[i];
    const two = line.slice(i, i + 2);
    if (blockComments && two === "/*") { push(out, "comment", two); i += 2; inBlock = true; continue; }
    if ((lang === "c" || lang === "js") && two === "//") { push(out, "comment", line.slice(i)); break; }
    if (lang === "py" && ch === "#") { push(out, "comment", line.slice(i)); break; }
    if (ch === '"' || ch === "'" || (lang === "js" && ch === "`")) {
      let j = i + 1;
      while (j < line.length && line[j] !== ch) j += line[j] === "\\" ? 2 : 1;
      push(out, "string", line.slice(i, Math.min(line.length, j + 1))); i = j + 1; continue;
    }
    if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z_$]/.test(line[i - 1]))) {
      const m = line.slice(i).match(/^(0x[0-9a-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?[a-zA-Z%]*)/)!;
      push(out, "number", m[0]); i += m[0].length; continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      const m = line.slice(i).match(/^[A-Za-z_$][A-Za-z0-9_$]*/)!;
      push(out, lang !== "css" && WORDS[lang].has(m[0]) ? "keyword" : "plain", m[0]); i += m[0].length; continue;
    }
    push(out, "plain", ch); i += 1;
  }
  return { tokens: out, inBlock };
}

function htmlLine(line: string, inBlock: boolean): { tokens: Token[]; inBlock: boolean } {
  const out: Token[] = [];
  let i = 0;
  while (i < line.length) {
    if (inBlock) {
      const end = line.indexOf("-->", i);
      if (end < 0) { push(out, "comment", line.slice(i)); return { tokens: out, inBlock: true }; }
      push(out, "comment", line.slice(i, end + 3)); i = end + 3; inBlock = false; continue;
    }
    if (line.startsWith("<!--", i)) { push(out, "comment", "<!--"); i += 4; inBlock = true; continue; }
    if (line[i] === "<") {
      const end = line.indexOf(">", i);
      const tag = line.slice(i, end < 0 ? line.length : end + 1);
      // 꼬리표 안의 따옴표 글만 문자열 색으로
      let last = 0;
      for (const m of tag.matchAll(/"[^"]*"|'[^']*'/g)) { push(out, "tag", tag.slice(last, m.index)); push(out, "string", m[0]); last = m.index! + m[0].length; }
      push(out, "tag", tag.slice(last));
      i += tag.length; continue;
    }
    const next = line.indexOf("<", i);
    push(out, "plain", line.slice(i, next < 0 ? line.length : next)); i = next < 0 ? line.length : next;
  }
  return { tokens: out, inBlock };
}

/** 글 전체를 줄마다 색 조각으로 나눈다 */
export function highlight(content: string, lang: Lang): Token[][] {
  const lines = content.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  let inBlock = false;
  return lines.map((line) => {
    // 아주 긴 줄(묶은 코드)은 색을 입히지 않는다
    if (lang === "text" || line.length > 2000) return [{ kind: "plain", text: line }];
    if (lang === "md") return [{ kind: /^\s*#{1,6}\s/.test(line) ? "keyword" : /^\s*```/.test(line) ? "pre" : "plain", text: line }];
    const result = lang === "html" ? htmlLine(line, inBlock) : codeLine(line, lang, inBlock);
    inBlock = result.inBlock;
    return result.tokens.length ? result.tokens : [{ kind: "plain", text: "" }];
  });
}
