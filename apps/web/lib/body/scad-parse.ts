// 몸체 모양을 적는 글(OpenSCAD 문법)을 읽는 곳. 코드를 실행하지 않고 나무로만 바꾼다.
// 어떤 모양이든 적을 수 있게 하려는 것이라 정해진 틀이 없다: 변수·계산·함수·module·for·if를 그대로 읽는다.

/** 글에서 틀린 곳. 줄 번호와 함께 돌려준다 */
export class ShapeError extends Error {
  constructor(message: string, readonly line?: number) { super(line ? `${line}번째 줄: ${message}` : message); }
}

export type Expr = { line: number } & (
  | { t: "lit"; v: number | string | boolean | undefined }
  | { t: "var"; name: string }
  | { t: "un"; op: string; a: Expr } | { t: "bin"; op: string; a: Expr; b: Expr } | { t: "if"; c: Expr; a: Expr; b: Expr }
  | { t: "list"; items: Item[] } | { t: "range"; from: Expr; step?: Expr; to: Expr }
  | { t: "at"; a: Expr; i: Expr } | { t: "call"; name: string; args: Arg[] } | { t: "let"; args: Arg[]; body: Expr });
export type Arg = { name?: string; value: Expr };
export type Item = { t: "one"; e: Expr } | { t: "each"; e: Item } | { t: "for"; args: Arg[]; body: Item } | { t: "when"; c: Expr; a: Item; b?: Item } | { t: "let"; args: Arg[]; body: Item };
export type Param = { name: string; value?: Expr };
export type Stmt = { line: number } & (
  | { t: "set"; name: string; value: Expr }
  | { t: "module"; name: string; params: Param[]; body: Stmt[] } | { t: "function"; name: string; params: Param[]; body: Expr }
  | { t: "do"; name: string; args: Arg[]; kids: Stmt[] } | { t: "cond"; c: Expr; a: Stmt[]; b: Stmt[] } | { t: "block"; body: Stmt[] });

type Tok = { k: "num" | "str" | "id" | "op" | "end"; v: string; line: number };
const OPS = ["<=", ">=", "==", "!=", "&&", "||", "{", "}", "(", ")", "[", "]", ";", ",", "=", "+", "-", "*", "/", "%", "^", "<", ">", "!", "?", ":", ".", "#"];

function tokens(src: string): Tok[] {
  const out: Tok[] = []; let i = 0, line = 1;
  while (i < src.length) {
    const c = src[i];
    if (c === "\n") { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (src.startsWith("//", i)) { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (src.startsWith("/*", i)) { const end = src.indexOf("*/", i + 2); if (end < 0) throw new ShapeError("설명글(/*)이 닫히지 않았어요.", line); line += src.slice(i, end).split("\n").length - 1; i = end + 2; continue; }
    const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i, i + 40)); if (num) { out.push({ k: "num", v: num[0], line }); i += num[0].length; continue; }
    const id = /^\$?[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i, i + 80)); if (id) { out.push({ k: "id", v: id[0], line }); i += id[0].length; continue; }
    if (c === '"') { let j = i + 1, s = ""; while (j < src.length && src[j] !== '"') { if (src[j] === "\n") throw new ShapeError("글자열이 닫히지 않았어요.", line); if (src[j] === "\\") j++; s += src[j++] ?? ""; } if (j >= src.length) throw new ShapeError("글자열이 닫히지 않았어요.", line); out.push({ k: "str", v: s, line }); i = j + 1; continue; }
    const op = OPS.find((o) => src.startsWith(o, i)); if (!op) throw new ShapeError(`'${c}'는 쓸 수 없는 글자예요.`, line);
    out.push({ k: "op", v: op, line }); i += op.length;
  }
  out.push({ k: "end", v: "글의 끝", line });
  return out;
}

const LEVELS = [["||"], ["&&"], ["==", "!="], ["<", ">", "<=", ">="], ["+", "-"], ["*", "/", "%"]];

export function parseShapes(src: string): Stmt[] {
  const list = tokens(src); let p = 0, depth = 0;
  const peek = (k = 0) => list[Math.min(p + k, list.length - 1)], is = (v: string, k = 0) => peek(k).v === v && (peek(k).k === "op" || peek(k).k === "id");
  const take = (v?: string): Tok => { const t = peek(); if (v !== undefined && !is(v)) throw new ShapeError(`'${v}' 자리에 '${t.v}' 글자가 있어요.`, t.line); p++; return t; };
  const name = (): string => { const t = peek(); if (t.k !== "id") throw new ShapeError(t.k === "end" ? "글이 중간에 끝났어요. 괄호와 ;를 확인해요." : `이름 자리에 '${t.v}' 글자가 있어요.`, t.line); p++; return t.v; };
  const deep = <T>(run: () => T): T => { if (++depth > 120) throw new ShapeError("괄호나 묶음이 너무 깊어요.", peek().line); try { return run(); } finally { depth--; } };

  const args = (): Arg[] => { take("("); const out: Arg[] = []; while (!is(")")) { if (peek().k === "id" && is("=", 1)) { const n = name(); take("="); out.push({ name: n, value: expr() }); } else out.push({ value: expr() }); if (!is(")")) take(","); } take(")"); return out; };
  const params = (): Param[] => { take("("); const out: Param[] = []; while (!is(")")) { const n = name(); if (is("=")) { take(); out.push({ name: n, value: expr() }); } else out.push({ name: n }); if (!is(")")) take(","); } take(")"); return out; };

  const expr = (): Expr => deep(() => { const line = peek().line; if (is("let") && is("(", 1)) { take(); const a = args(); return { t: "let", args: a, body: expr(), line }; } const c = level(0); if (!is("?")) return c; take(); const a = expr(); take(":"); return { t: "if", c, a, b: expr(), line }; });
  const level = (n: number): Expr => { if (n === LEVELS.length) return unary(); let a = level(n + 1); while (peek().k === "op" && LEVELS[n].includes(peek().v)) { const op = take(); a = { t: "bin", op: op.v, a, b: level(n + 1), line: op.line }; } return a; };
  const unary = (): Expr => deep(() => { const t = peek(); if (is("-") || is("+") || is("!")) { take(); return { t: "un", op: t.v, a: unary(), line: t.line }; } const a = post(); if (is("^")) { take(); return { t: "bin", op: "^", a, b: unary(), line: t.line }; } return a; });
  const post = (): Expr => { let a = atom(); for (;;) { const line = peek().line; if (is("[")) { take(); a = { t: "at", a, i: expr(), line }; take("]"); } else if (is(".")) { take(); const f = name(), i = ["x", "y", "z"].indexOf(f); if (i < 0) throw new ShapeError(`.${f}는 쓸 수 없어요. .x .y .z만 돼요.`, line); a = { t: "at", a, i: { t: "lit", v: i, line }, line }; } else return a; } };
  const atom = (): Expr => {
    const t = take(), line = t.line;
    if (t.k === "num") return { t: "lit", v: Number(t.v), line };
    if (t.k === "str") return { t: "lit", v: t.v, line };
    if (t.k === "id") { if (t.v === "true" || t.v === "false") return { t: "lit", v: t.v === "true", line }; if (t.v === "undef") return { t: "lit", v: undefined, line }; if (is("(")) return { t: "call", name: t.v, args: args(), line }; return { t: "var", name: t.v, line }; }
    if (t.k === "op" && t.v === "(") { const e = expr(); take(")"); return e; }
    if (t.k === "op" && t.v === "[") {
      if (is("]")) { take(); return { t: "list", items: [], line }; }
      const first = item();
      if (is(":")) { if (first.t !== "one") throw new ShapeError("범위는 [시작:끝]이나 [시작:간격:끝]으로 적어요.", line); take(); const b = expr(); if (is(":")) { take(); const c = expr(); take("]"); return { t: "range", from: first.e, step: b, to: c, line }; } take("]"); return { t: "range", from: first.e, to: b, line }; }
      const items = [first]; while (is(",")) { take(); if (is("]")) break; items.push(item()); } take("]"); return { t: "list", items, line };
    }
    throw new ShapeError(`여기에 '${t.v}'가 올 수 없어요.`, line);
  };
  const item = (): Item => deep(() => {
    if (is("for") && is("(", 1)) { take(); const a = args(); return { t: "for", args: a, body: item() }; }
    if (is("each")) { take(); return { t: "each", e: item() }; }
    if (is("if") && is("(", 1)) { take(); take("("); const c = expr(); take(")"); const a = item(); if (is("else")) { take(); return { t: "when", c, a, b: item() }; } return { t: "when", c, a }; }
    if (is("let") && is("(", 1)) { take(); const a = args(); return { t: "let", args: a, body: item() }; }
    if (is("(") && (is("for", 1) || is("if", 1) || is("each", 1))) { take(); const e = item(); take(")"); return e; }
    return { t: "one", e: expr() };
  });

  const body = (): Stmt[] => { if (is("{")) { take(); const out: Stmt[] = []; while (!is("}")) { if (peek().k === "end") throw new ShapeError("'}'가 빠졌어요.", peek().line); const s = stmt(); if (s) out.push(s); } take(); return out; } const s = stmt(); return s ? [s] : []; };
  const stmt = (): Stmt | null => deep(() => {
    const t = peek(), line = t.line;
    if (is(";")) { take(); return null; }
    if (is("{")) return { t: "block", body: body(), line };
    if (is("#") || is("%") || is("!") || is("*")) throw new ShapeError(`'${t.v}' 표시는 빼고 적어요.`, line);
    if (is("module")) { take(); const n = name(), ps = params(); return { t: "module", name: n, params: ps, body: body(), line }; }
    if (is("function")) { take(); const n = name(), ps = params(); take("="); const e = expr(); take(";"); return { t: "function", name: n, params: ps, body: e, line }; }
    if (is("if")) { take(); take("("); const c = expr(); take(")"); const a = body(); if (is("else")) { take(); return { t: "cond", c, a, b: body(), line }; } return { t: "cond", c, a, b: [], line }; }
    if (is("include") || is("use")) throw new ShapeError("다른 파일을 불러오는 include·use는 쓸 수 없어요. 필요한 module을 이 글에 함께 적어요.", line);
    const n = name();
    if (is("=")) { take(); const value = expr(); take(";"); return { t: "set", name: n, value, line }; }
    if (!is("(")) throw new ShapeError(`'${n}' 뒤에 '('나 '='가 와야 해요.`, line);
    const a = args(); if (is(";")) { take(); return { t: "do", name: n, args: a, kids: [], line }; }
    return { t: "do", name: n, args: a, kids: body(), line };
  });
  const out: Stmt[] = []; while (peek().k !== "end") { const s = stmt(); if (s) out.push(s); } return out;
}
