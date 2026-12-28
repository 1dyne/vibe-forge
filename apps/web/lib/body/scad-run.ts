import { loadKernel } from "../mockup-stl";
import { parseShapes, ShapeError, type Arg, type Expr, type Item, type Param, type Stmt } from "./scad-parse";

// 읽은 글(scad-parse.ts)로 실제 덩어리를 만드는 곳(서버 전용). 형상 계산은 manifold-3d가 한다.
// 글은 정해진 말만 할 수 있다: 파일·네트워크·코드 실행에 닿는 길이 없다. 단계 수·삼각형 수·시간을 세어 끝나지 않는 글을 멈춘다.

export { ShapeError } from "./scad-parse";
/* eslint-disable @typescript-eslint/no-explicit-any */
export type Solid3 = any;
type Flat2 = any;
export const SHAPE_LIMITS = { sourceChars: 60_000, steps: 400_000, listItems: 20_000, solids: 6_000, triangles: 400_000, ms: 15_000, depth: 150 } as const;

type Range = { range: true; from: number; step: number; to: number };
type Value = number | string | boolean | undefined | Value[] | Range;
type Geo = { d: 3; s: Solid3 } | { d: 2; s: Flat2 };
type Fn = { params: Param[]; body: Expr; scope: Scope }; type Mod = { params: Param[]; body: Stmt[]; scope: Scope };
class Scope { vars = new Map<string, Value>(); fns = new Map<string, Fn>(); mods = new Map<string, Mod>(); kids?: { list: Stmt[]; scope: Scope }; constructor(readonly up?: Scope, /** 부른 쪽: $로 시작하는 값과 children()은 부른 쪽을 따라간다 */ readonly caller?: Scope) {} }

export type ShapeRun = {
  /** 글에 있는 module을 불러 한 덩어리로 만든다. 끝나면 dispose를 부른다 */ solid: (module: string) => Solid3;
  /** 글이 정한 값(맨 바깥의 변수) */ numbers: Record<string, number>; said: string[]; dispose: () => void;
};

const isRange = (v: Value): v is Range => typeof v === "object" && !Array.isArray(v) && v !== null;
const truthy = (v: Value) => (Array.isArray(v) ? v.length > 0 : isRange(v) ? true : !!v);
const show = (v: Value): string => (v === undefined ? "undef" : typeof v === "string" ? `"${v}"` : Array.isArray(v) ? `[${v.slice(0, 12).map(show).join(", ")}]` : isRange(v) ? `[${v.from}:${v.step}:${v.to}]` : String(v));
const same = (a: Value, b: Value): boolean => (Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((x, i) => same(x, b[i])) : a === b);
const R = Math.PI / 180;
/** 각도는 도로 받는다. 90도의 배수는 오차 없이 떨어지게 한다 */
const trig = (f: (x: number) => number) => (d: number) => { const v = f(d * R); return Math.abs(v) < 1e-12 ? 0 : Math.abs(Math.abs(v) - 1) < 1e-12 ? Math.sign(v) : v; };
const MATH: Record<string, (...n: number[]) => number> = { sin: trig(Math.sin), cos: trig(Math.cos), tan: (d) => Math.tan(d * R), asin: (x) => Math.asin(x) / R, acos: (x) => Math.acos(x) / R, atan: (x) => Math.atan(x) / R, atan2: (y, x) => Math.atan2(y, x) / R, sqrt: Math.sqrt, pow: Math.pow, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign, exp: Math.exp, ln: Math.log, log: Math.log10 };

/** 원통을 이루는 면의 수. $fn이 있으면 그 수, 없으면 $fa·$fs(기본 4도·0.4mm) */
const DEFAULTS: Array<[string, number]> = [["$fn", 0], ["$fa", 4], ["$fs", 0.4]];
/** OpenSCAD에서 그대로 열 때 앞에 붙이는 말: 면의 수가 같아진다 */
export const SCAD_HEAD = "$fa = 4; $fs = 0.4;\n";

export async function runShapes(source: string, opts: { /** import("이름")이 읽는 메시 */ meshes?: Map<string, { positions: ArrayLike<number>; indices: ArrayLike<number> }>; ms?: number } = {}): Promise<ShapeRun> {
  if (source.length > SHAPE_LIMITS.sourceChars) throw new ShapeError(`글이 너무 길어요. ${SHAPE_LIMITS.sourceChars.toLocaleString("ko-KR")}자까지예요.`);
  const ast = parseShapes(source), { Manifold: M, CrossSection: C, Mesh } = await loadKernel();
  const pool = new Set<any>(), said: string[] = [], until = Date.now() + (opts.ms ?? SHAPE_LIMITS.ms); let steps = 0, made = 0, faces = 0, depth = 0;
  const own = <T>(x: T): T => { pool.add(x); return x; };
  const tick = (line: number) => { if (++steps > SHAPE_LIMITS.steps) throw new ShapeError("계산이 끝나지 않아요. for의 범위를 줄여요.", line); if (steps % 512 === 0 && Date.now() > until) throw new ShapeError("계산이 너무 오래 걸려요. 반복이나 $fn을 줄여요.", line); };
  /** 새 덩어리: 바로 계산시켜 시간과 삼각형을 센다 */
  const keep = (g: Geo, line: number, name: string): Geo => {
    own(g.s); if (++made > SHAPE_LIMITS.solids) throw new ShapeError(`도형이 너무 많아요. ${SHAPE_LIMITS.solids}개까지예요.`, line);
    if (g.d === 3) { const bad = g.s.status(); if (bad !== "NoError") throw new ShapeError(`${name}: 모양을 만들지 못했어요. 크기와 점의 순서를 확인해요.`, line); const tris = g.s.numTri(); if (tris > SHAPE_LIMITS.triangles || (faces += tris) > SHAPE_LIMITS.triangles * 10) throw new ShapeError(`${name}: 면이 너무 잘아요. $fn을 줄여요.`, line); }
    if (Date.now() > until) throw new ShapeError(`${name}: 계산이 너무 오래 걸려요. 반복이나 $fn을 줄여요.`, line);
    return g;
  };

  const find = <T>(s: Scope | undefined, get: (s: Scope) => T | undefined): T | undefined => { for (let x = s; x; x = x.up) { const v = get(x); if (v !== undefined) return v; } return undefined; };
  const special = (s: Scope, name: string): Value => { for (let x: Scope | undefined = s; x; ) { if (x.vars.has(name)) return x.vars.get(name); x = x.caller ?? x.up; } return undefined; };
  const variable = (s: Scope, name: string, line: number): Value => {
    if (name === "PI") return Math.PI; if (name[0] === "$") return special(s, name);
    for (let x: Scope | undefined = s; x; x = x.up) if (x.vars.has(name)) return x.vars.get(name);
    throw new ShapeError(`'${name}'라는 값이 없어요.`, line);
  };
  const num = (v: Value, what: string, line: number): number => { if (typeof v !== "number" || !Number.isFinite(v)) throw new ShapeError(`${what}: 숫자가 와야 하는데 ${show(v)}가 왔어요.`, line); return v; };

  // ── 값 ──
  const arith = (op: string, a: Value, b: Value, line: number): Value => {
    if (typeof a === "number" && typeof b === "number") return op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : op === "/" ? a / b : op === "%" ? a % b : a ** b;
    if ((op === "+" || op === "-") && Array.isArray(a) && Array.isArray(b)) return a.slice(0, b.length).map((x, i) => arith(op, x, b[i], line));
    if ((op === "*" || op === "/") && Array.isArray(a) && typeof b === "number") return a.map((x) => arith(op, x, b, line));
    if (op === "*" && typeof a === "number" && Array.isArray(b)) return b.map((x) => arith(op, a, x, line));
    if (op === "*" && Array.isArray(a) && Array.isArray(b)) { if (Array.isArray(a[0])) return a.map((row) => arith("*", row, b, line)); if (Array.isArray(b[0])) return (b[0] as Value[]).map((_, k) => arith("*", a, b.map((row) => (row as Value[])[k]), line)); return a.reduce<number>((n, x, i) => n + num(x, "곱하는 값", line) * num(b[i], "곱하는 값", line), 0); }
    throw new ShapeError(`${show(a)} ${op} ${show(b)}는 계산할 수 없어요.`, line);
  };
  const values = (v: Value, line: number): Value[] => {
    if (Array.isArray(v)) return v; if (!isRange(v)) return [v];
    const n = Math.floor((v.to - v.from) / v.step + 1e-9) + 1; if (!(n > 0)) return []; if (n > SHAPE_LIMITS.listItems) throw new ShapeError(`반복이 ${n}번이라 너무 많아요.`, line);
    return Array.from({ length: n }, (_, i) => v.from + v.step * i);
  };
  const child = (s: Scope, args: Arg[]): Scope => { const x = new Scope(s, s); for (const a of args) if (a.name) x.vars.set(a.name, ev(a.value, x)); return x; };
  const loop = (args: Arg[], s: Scope, line: number, run: (s: Scope) => void, i = 0): void => {
    if (i === args.length) return run(s); const a = args[i]; if (!a.name) throw new ShapeError("for는 for (i = [0:3])처럼 적어요.", line);
    for (const v of values(ev(a.value, s), line)) { tick(line); const x = new Scope(s, s); x.vars.set(a.name, v); loop(args, x, line, run, i + 1); }
  };
  const gather = (it: Item, s: Scope, out: Value[], line: number): void => {
    if (out.length > SHAPE_LIMITS.listItems) throw new ShapeError("목록이 너무 길어요.", line);
    if (it.t === "one") out.push(ev(it.e, s)); else if (it.t === "each") { const got: Value[] = []; gather(it.e, s, got, line); for (const v of got) out.push(...values(v, line)); }
    else if (it.t === "for") loop(it.args, s, line, (x) => gather(it.body, x, out, line)); else if (it.t === "when") { if (truthy(ev(it.c, s))) gather(it.a, s, out, line); else if (it.b) gather(it.b, s, out, line); } else gather(it.body, child(s, it.args), out, line);
  };
  /** 부르는 값을 이름 붙은 자리에 넣는다 */
  const bind = (params: Param[], args: Arg[], at: Scope, home: Scope, line: number, what: string): Scope => {
    const x = new Scope(home, at); let i = 0;
    for (const p of params) if (p.value) x.vars.set(p.name, ev(p.value, x)); else x.vars.set(p.name, undefined);
    for (const a of args) { const v = ev(a.value, at); if (a.name) { if (a.name[0] !== "$" && !params.some((p) => p.name === a.name)) throw new ShapeError(`${what}에는 '${a.name}'라는 값이 없어요.`, line); x.vars.set(a.name, v); } else { const p = params[i++]; if (!p) throw new ShapeError(`${what}에 준 값이 너무 많아요.`, line); x.vars.set(p.name, v); } }
    return x;
  };
  function ev(e: Expr, s: Scope): Value {
    tick(e.line);
    switch (e.t) {
      case "lit": return e.v; case "var": return variable(s, e.name, e.line);
      case "un": { const a = ev(e.a, s); return e.op === "!" ? !truthy(a) : e.op === "-" ? arith("*", a, -1, e.line) : a; }
      case "bin": {
        if (e.op === "&&") return truthy(ev(e.a, s)) && truthy(ev(e.b, s)); if (e.op === "||") return truthy(ev(e.a, s)) || truthy(ev(e.b, s));
        const a = ev(e.a, s), b = ev(e.b, s); if (e.op === "==") return same(a, b); if (e.op === "!=") return !same(a, b);
        if (["<", ">", "<=", ">="].includes(e.op)) { const x = num(a, "견주는 값", e.line), y = num(b, "견주는 값", e.line); return e.op === "<" ? x < y : e.op === ">" ? x > y : e.op === "<=" ? x <= y : x >= y; }
        return arith(e.op, a, b, e.line);
      }
      case "if": return truthy(ev(e.c, s)) ? ev(e.a, s) : ev(e.b, s);
      case "list": { const out: Value[] = []; for (const it of e.items) gather(it, s, out, e.line); return out; }
      case "range": { const step = e.step ? num(ev(e.step, s), "간격", e.line) : 1; if (!step) throw new ShapeError("간격이 0이에요.", e.line); return { range: true, from: num(ev(e.from, s), "시작", e.line), step, to: num(ev(e.to, s), "끝", e.line) }; }
      case "at": { const a = ev(e.a, s), i = ev(e.i, s); return Array.isArray(a) && typeof i === "number" ? a[Math.floor(i)] : typeof a === "string" && typeof i === "number" ? a[Math.floor(i)] : undefined; }
      case "let": return ev(e.body, child(s, e.args));
      case "call": return call(e.name, e.args, s, e.line);
    }
  }
  function call(name: string, args: Arg[], s: Scope, line: number): Value {
    const f = find(s, (x) => x.fns.get(name));
    if (f) { if (++depth > SHAPE_LIMITS.depth) throw new ShapeError(`함수 ${name}: 자기를 끝없이 불러요.`, line); try { return ev(f.body, bind(f.params, args, s, f.scope, line, name)); } finally { depth--; } }
    const v = args.map((a) => ev(a.value, s));
    if (name in MATH) return MATH[name](...v.map((x) => num(x, `${name}에 준 값`, line)));
    switch (name) {
      case "min": case "max": { const all = (Array.isArray(v[0]) ? v[0] : v).map((x) => num(x, `${name}에 준 값`, line)); return name === "min" ? Math.min(...all) : Math.max(...all); }
      case "len": return Array.isArray(v[0]) || typeof v[0] === "string" ? v[0].length : undefined;
      case "concat": return v.flatMap((x) => (Array.isArray(x) ? x : [x])); case "norm": return Math.hypot(...(v[0] as number[]));
      case "cross": { const [a, b] = v as number[][]; return a.length === 2 ? a[0] * b[1] - a[1] * b[0] : [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
      case "str": return v.map((x) => (typeof x === "string" ? x : show(x))).join(""); case "is_undef": return v[0] === undefined; case "is_num": return typeof v[0] === "number"; case "is_list": return Array.isArray(v[0]); case "is_string": return typeof v[0] === "string"; case "is_bool": return typeof v[0] === "boolean";
      case "lookup": { const key = num(v[0], "찾는 값", line), t = [...(v[1] as number[][])].sort((a, b) => a[0] - b[0]); if (key <= t[0][0]) return t[0][1]; for (let i = 1; i < t.length; i++) if (key <= t[i][0]) return t[i - 1][1] + ((t[i][1] - t[i - 1][1]) * (key - t[i - 1][0])) / (t[i][0] - t[i - 1][0]); return t[t.length - 1][1]; }
    }
    throw new ShapeError(`'${name}'라는 함수가 없어요.`, line);
  }

  // ── 도형 ──
  /** 한 묶음의 값·함수·module을 먼저 읽고(뒤에 적은 값이 앞의 값을 대신한다), 도형을 차례로 만든다 */
  const define = (body: Stmt[], s: Scope) => {
    const last = new Map<string, Expr>(); for (const x of body) { if (x.t === "set") last.set(x.name, x.value); else if (x.t === "function") s.fns.set(x.name, { params: x.params, body: x.body, scope: s }); else if (x.t === "module") s.mods.set(x.name, { params: x.params, body: x.body, scope: s }); }
    for (const [name, value] of last) s.vars.set(name, ev(value, s));
  };
  const build = (body: Stmt[], s: Scope): Geo[] => body.flatMap((x) => make(x, s));
  const inside = (body: Stmt[], s: Scope): Geo[] => { const x = new Scope(s, s); define(body, x); return build(body, x); };
  const join = (list: Geo[], line: number, name = "union"): Geo | null => {
    if (!list.length) return null; if (list.length === 1) return list[0]; const d = list[0].d; if (list.some((g) => g.d !== d)) throw new ShapeError(`${name}: 평면 도형과 입체를 섞을 수 없어요. 평면은 linear_extrude로 세워요.`, line);
    return keep({ d, s: (d === 3 ? M : C).union(list.map((g) => g.s)) } as Geo, line, name);
  };
  const segments = (s: Scope, r: number): number => { const fn = Number(special(s, "$fn") ?? 0), fa = Number(special(s, "$fa") ?? 4), fs = Number(special(s, "$fs") ?? 0.4); return Math.min(256, fn >= 3 ? Math.floor(fn) : Math.ceil(Math.max(Math.min(360 / Math.max(fa, 0.5), (2 * Math.PI * r) / Math.max(fs, 0.05)), 5))); };
  const ring = (r: number, n: number) => Array.from({ length: n }, (_, i): [number, number] => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]);

  function make(x: Stmt, s: Scope): Geo[] {
    tick(x.line); const line = x.line;
    if (x.t === "set" || x.t === "function" || x.t === "module") return [];
    if (x.t === "block") return inside(x.body, s);
    if (x.t === "cond") return inside(truthy(ev(x.c, s)) ? x.a : x.b, s);
    const { name, kids } = x, mod = find(s, (y) => y.mods.get(name));
    if (mod) { if (++depth > SHAPE_LIMITS.depth) throw new ShapeError(`module ${name}: 자기를 끝없이 불러요.`, line); try { const y = bind(mod.params, x.args, s, mod.scope, line, name); y.kids = { list: kids.filter((k) => k.t !== "set" && k.t !== "module" && k.t !== "function"), scope: s }; y.vars.set("$children", y.kids.list.length); define(mod.body, y); const g = join(build(mod.body, y), line, name); return g ? [g] : []; } finally { depth--; } }
    if (name === "children") { let y: Scope | undefined = s; while (y && !y.kids) y = y.up; if (!y?.kids) return []; const { list, scope } = y.kids, i = x.args.length ? ev(x.args[0].value, s) : undefined, pick = i === undefined ? list : values(i, line).map((k) => list[Number(k)]).filter(Boolean); /* 부른 자리의 $값을 이어 준다 */ const z = new Scope(scope, s); return build(pick, z); }
    if (name === "for" || name === "intersection_for") { const each: Geo[] = []; loop(x.args, s, line, (y) => { const g = inside(kids, y); if (name === "for") each.push(...g); else { const one = join(g, line); if (one) each.push(one); } }); if (name === "for" || !each.length) return each; return [keep({ d: each[0].d, s: (each[0].d === 3 ? M : C).intersection(each.map((g) => g.s)) } as Geo, line, name)]; }
    if (name === "let") return inside(kids, child(s, x.args));
    if (name === "echo") { if (said.length < 40) said.push(x.args.map((a) => `${a.name ? `${a.name} = ` : ""}${show(ev(a.value, s))}`).join(", ")); return inside(kids, s); }
    if (name === "assert") { if (!truthy(ev(x.args[0].value, s))) throw new ShapeError(`조건이 맞지 않아요${x.args[1] ? `: ${String(ev(x.args[1].value, s))}` : "."}`, line); return inside(kids, s); }

    // 이름으로 준 값과 차례로 준 값
    const given = new Map<string, Value>(), order: Value[] = [], local = new Scope(s, s); for (const a of x.args) { const v = ev(a.value, s); if (!a.name) order.push(v); else { given.set(a.name, v); if (a.name[0] === "$") local.vars.set(a.name, v); } }
    const arg = (key: string, i = -1): Value => (given.has(key) ? given.get(key) : i >= 0 ? order[i] : undefined), n = (v: Value, what: string) => num(v, `${name}의 ${what}`, line);
    const vec = (v: Value, size: number, fill: number, what: string): number[] => (typeof v === "number" ? Array(size).fill(n(v, what)) : Array.isArray(v) ? Array.from({ length: size }, (_, i) => (v[i] === undefined ? fill : n(v[i], what))) : (() => { throw new ShapeError(`${name}의 ${what}: ${show(v)}는 쓸 수 없어요.`, line); })());
    const pos = (v: number, what: string) => { if (!(v > 0)) throw new ShapeError(`${name}의 ${what}: ${v}는 안 돼요. 0보다 커야 해요.`, line); return v; };
    const radius = (r: string, d: string, i: number): number | undefined => (given.has(d) ? n(given.get(d), d) / 2 : arg(r, i) !== undefined ? n(arg(r, i), r) : undefined);
    const solid = (sh: Solid3): Geo[] => [keep({ d: 3, s: sh }, line, name)], flat = (sh: Flat2): Geo[] => [keep({ d: 2, s: sh }, line, name)];
    const inner = () => inside(kids, local), whole = (d?: 2 | 3): Geo | null => { const g = join(inner(), line, name); if (g && d && g.d !== d) throw new ShapeError(d === 2 ? `${name} 안에는 평면 도형(square·circle·polygon)이 와야 해요.` : `${name} 안에는 입체가 와야 해요.`, line); return g; };

    switch (name) {
      case "cube": { const z = vec(arg("size", 0) ?? 1, 3, 1, "크기"); z.forEach((v) => pos(v, "크기")); return solid(M.cube(z, truthy(arg("center", 1)))); }
      case "sphere": { const r = pos(radius("r", "d", 0) ?? 1, "반지름"); return solid(M.sphere(r, Math.max(8, segments(local, r)))); }
      case "cylinder": {
        const h = pos(n(arg("h", 0) ?? 1, "높이"), "높이"), r = radius("r", "d", -1), r1 = radius("r1", "d1", 1) ?? r ?? 1, r2 = radius("r2", "d2", 2) ?? r ?? (order.length > 1 ? r1 : 1); if (r1 < 0 || r2 < 0 || !(r1 + r2 > 0)) throw new ShapeError("cylinder의 반지름이 0보다 작아요.", line);
        const seg = segments(local, Math.max(r1, r2)), up = r1 >= r2, big = Math.max(r1, r2), small = Math.min(r1, r2); let g = own(M.extrude([ring(big, seg)], h, 0, 0, [small / big, small / big])); if (!up) g = own(own(g.mirror([0, 0, 1])).translate([0, 0, h])); return solid(truthy(arg("center", 3)) ? g.translate([0, 0, -h / 2]) : g.translate([0, 0, 0]));
      }
      case "polyhedron": { const pts = (arg("points", 0) as number[][]) ?? [], faces = ((arg("faces", 1) ?? arg("triangles")) as number[][]) ?? [], tri = faces.flatMap((f) => f.slice(2).flatMap((_, i) => [f[0], f[i + 2], f[i + 1]])); if (!pts.length || !tri.length || tri.some((i) => !pts[i])) throw new ShapeError("polyhedron의 점이나 면이 비었거나 번호가 어긋났어요.", line); try { return solid(new M(new Mesh({ numProp: 3, vertProperties: new Float32Array(pts.flat()), triVerts: new Uint32Array(tri) }))); } catch (e) { if (e instanceof ShapeError) throw e; throw new ShapeError("polyhedron의 면이 닫혀 있지 않아요. 모든 모서리를 두 면이 나눠 가져야 해요.", line); } }
      case "import": { const key = String(arg("file", 0) ?? ""), m = opts.meshes?.get(key); if (!m) throw new ShapeError(`import("${key}")를 찾지 못했어요. 올린 파일은 import("upload/파일id")로 불러요.`, line); try { const mesh = new Mesh({ numProp: 3, vertProperties: new Float32Array(m.positions), triVerts: new Uint32Array(m.indices) }); mesh.merge(); return solid(new M(mesh)); } catch (e) { if (e instanceof ShapeError) throw e; throw new ShapeError("올린 파일이 닫힌 덩어리가 아니라 깎거나 붙일 수 없어요.", line); } }
      case "square": { const z = vec(arg("size", 0) ?? 1, 2, 1, "크기"); z.forEach((v) => pos(v, "크기")); return flat(C.square(z, truthy(arg("center", 1)))); }
      case "circle": { const r = pos(radius("r", "d", 0) ?? 1, "반지름"); return flat(new C([ring(r, segments(local, r))])); }
      case "polygon": { const pts = arg("points", 0) as number[][], paths = arg("paths", 1) as number[][] | undefined; if (!Array.isArray(pts) || pts.length < 3) throw new ShapeError("polygon에는 점이 셋 넘게 있어야 해요.", line); pts.forEach((q) => vec(q, 2, 0, "점")); return flat(new C(paths ? paths.map((w) => w.map((i) => pts[i])) : [pts], "EvenOdd")); }
      case "text": throw new ShapeError("글자(text)는 아직 새길 수 없어요. polygon으로 그리거나 빼요.", line);
      case "union": case "render": case "group": case "color": { const g = whole(); return g ? [g] : []; }
      case "difference": case "intersection": {
        // 첫 묶음에서 나머지를 뺀다. 묶음은 적은 문장 하나씩이다
        const y = new Scope(local, local); define(kids, y); const groups = kids.filter((k) => k.t !== "set" && k.t !== "module" && k.t !== "function").map((k) => join(make(k, y), k.line)), [first, ...rest] = groups; if (!first) return []; const others = rest.filter((g): g is Geo => !!g); if (others.some((g) => g.d !== first.d)) throw new ShapeError(`${name}: 평면 도형과 입체를 섞을 수 없어요.`, line); if (name === "intersection" && others.length < rest.length) return []; if (!others.length) return [first];
        const K = first.d === 3 ? M : C; return [keep({ d: first.d, s: (name === "difference" ? K.difference : K.intersection)([first.s, ...others.map((g) => g.s)]) } as Geo, line, name)];
      }
      case "hull": { const list = inner(); if (!list.length) return []; const d = list[0].d; if (list.some((g) => g.d !== d)) throw new ShapeError("hull: 평면 도형과 입체를 섞을 수 없어요.", line); return [keep({ d, s: (d === 3 ? M : C).hull(list.map((g) => g.s)) } as Geo, line, name)]; }
      case "minkowski": { const y = new Scope(local, local); define(kids, y); const list = kids.map((k) => join(make(k, y), k.line)).filter((g): g is Geo => !!g); if (list.some((g) => g.d !== 3)) throw new ShapeError("minkowski는 입체에만 써요. 평면은 offset을 써요.", line); return list.length ? [list.reduce((a, b) => { const convex = [a, b].every((g) => own(g.s.hull()).volume() - g.s.volume() < 1e-3 * g.s.volume()); if (!convex && a.s.numTri() * b.s.numTri() > 120_000) throw new ShapeError("minkowski: 모양이 복잡해 너무 오래 걸려요. $fn을 줄이거나 hull·offset으로 둥글려요.", line); return keep({ d: 3, s: a.s.minkowskiSum(b.s) }, line, name); })] : []; }
      case "translate": case "rotate": case "scale": case "mirror": case "resize": case "multmatrix": {
        const g = whole(); if (!g) return []; const v = order[0] ?? given.get(name === "rotate" ? "a" : name === "resize" ? "newsize" : name === "multmatrix" ? "m" : "v");
        if (name === "translate") return [keep({ d: g.d, s: g.s.translate(vec(v, g.d, 0, "거리")) } as Geo, line, name)];
        if (name === "scale") { const k = vec(v, g.d, 1, "비율"); k.forEach((q) => { if (!q) throw new ShapeError("scale의 비율이 0이에요.", line); }); return [keep({ d: g.d, s: g.s.scale(k) } as Geo, line, name)]; }
        if (name === "mirror") return [keep({ d: g.d, s: g.s.mirror(vec(v, g.d, 0, "방향")) } as Geo, line, name)];
        if (name === "resize") { const want = vec(v, g.d, 0, "크기"), b = g.d === 3 ? g.s.boundingBox() : g.s.bounds(), k = want.map((w, i) => (w > 0 ? w / (b.max[i] - b.min[i]) : 1)); return [keep({ d: g.d, s: g.s.scale(k) } as Geo, line, name)]; }
        if (name === "multmatrix") { if (g.d !== 3 || !Array.isArray(v)) throw new ShapeError("multmatrix는 입체에 4×4 표로 써요.", line); const m = v as number[][]; return [keep({ d: 3, s: g.s.transform([0, 1, 2, 3].flatMap((c) => [0, 1, 2, 3].map((r) => m[r]?.[c] ?? (r === c ? 1 : 0)))) }, line, name)]; }
        const axis = order[1] ?? given.get("v");
        if (g.d === 2) return [keep({ d: 2, s: g.s.rotate(Array.isArray(v) ? n(v[2] ?? 0, "각도") : n(v ?? 0, "각도")) }, line, name)];
        if (typeof v === "number" && Array.isArray(axis)) { const [a, b, c] = vec(axis, 3, 0, "축"), l = Math.hypot(a, b, c); if (!l) throw new ShapeError("rotate의 축이 비었어요.", line); return [keep({ d: 3, s: g.s.transform(turnMatrix([a / l, b / l, c / l], v)) }, line, name)]; }
        return [keep({ d: 3, s: g.s.rotate(typeof v === "number" ? [0, 0, v] : vec(v ?? 0, 3, 0, "각도")) }, line, name)];
      }
      case "linear_extrude": { const g = whole(2); if (!g) return []; const h = pos(n(arg("height", 0) ?? arg("h") ?? 1, "높이"), "높이"), twist = n(arg("twist") ?? 0, "twist"), k = vec(arg("scale") ?? 1, 2, 1, "scale"), slices = arg("slices") === undefined ? Math.ceil(Math.abs(twist) / 5) : n(arg("slices"), "slices"); return solid(M.extrude(g.s, h, Math.min(200, Math.max(0, slices - 1)), -twist, k, truthy(arg("center")))); }
      case "rotate_extrude": { const g = whole(2); if (!g) return []; const b = g.s.bounds(), deg = n(arg("angle", 0) ?? 360, "각도"); if (b.min[0] < -1e-6) throw new ShapeError("rotate_extrude: 평면 도형이 x=0의 오른쪽에 있어야 해요.", line); const r = M.revolve(g.s, Math.max(8, segments(local, Math.max(b.max[0], 0.1))), Math.min(360, Math.abs(deg))); return solid(deg < 0 ? own(r).rotate([0, 0, deg]) : r); }
      case "offset": { const g = whole(2); if (!g) return []; const r = arg("r", 0), delta = arg("delta"); const by = n(r ?? delta ?? 1, "거리"); return flat(g.s.offset(by, r !== undefined || delta === undefined ? "Round" : truthy(arg("chamfer")) ? "Square" : "Miter", 4, Math.max(12, segments(local, Math.abs(by))))); }
      case "projection": { const g = whole(3); return g ? flat(truthy(arg("cut")) ? g.s.slice(0) : g.s.project()) : []; }
    }
    throw new ShapeError(`'${name}'라는 도형이 없어요. 이름을 확인하거나 module로 만들어요.`, line);
  }

  const top = new Scope(); for (const [k, v] of DEFAULTS) top.vars.set(k, v);
  const drop = () => { for (const x of pool) { try { x.delete(); } catch { /* 이미 지웠다 */ } } pool.clear(); };
  const guard = <T>(run: () => T): T => { try { return run(); } catch (e) { drop(); if (e instanceof ShapeError) throw e; if (e instanceof RangeError) throw new ShapeError("묶음이 너무 깊거나 목록이 너무 길어요."); throw new ShapeError("모양을 만들지 못했어요. 도형의 크기를 확인해요."); } };
  guard(() => define(ast, top));
  return {
    solid: (module) => guard(() => { if (!top.mods.has(module)) throw new ShapeError(`글에 module ${module}()이 없어요.`); const g = make({ t: "do", name: module, args: [], kids: [], line: ast.find((x) => x.t === "module" && x.name === module)?.line ?? 1 }, top)[0]; if (!g || g.d !== 3 || g.s.isEmpty()) throw new ShapeError(`module ${module}()에서 나온 입체가 없어요.`); return g.s; }),
    numbers: Object.fromEntries([...top.vars].filter(([k, v]) => k[0] !== "$" && typeof v === "number" && Number.isFinite(v))) as Record<string, number>, said, dispose: drop
  };
}

/** 원점을 지나는 축(단위 벡터) 둘레로 deg만큼 돌리는 표(세로 줄 차례) */
export function turnMatrix([a, b, c]: number[], deg: number, at: number[] = [0, 0, 0]): number[] {
  const co = Math.cos(deg * R), si = Math.sin(deg * R), t = 1 - co, m = [[t * a * a + co, t * a * b - si * c, t * a * c + si * b], [t * a * b + si * c, t * b * b + co, t * b * c - si * a], [t * a * c - si * b, t * b * c + si * a, t * c * c + co]];
  const move = m.map((row, i) => at[i] - (row[0] * at[0] + row[1] * at[1] + row[2] * at[2]));
  return [0, 1, 2].flatMap((col) => [m[0][col], m[1][col], m[2][col], 0]).concat([move[0], move[1], move[2], 1]);
}
