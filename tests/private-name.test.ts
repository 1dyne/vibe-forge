import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import seed from "../apps/web/lib/bench/sam-seed.json";
import { samKit } from "../apps/web/lib/bench/sam-kit";

// 예시로 넣는 재고 저울 시드와 연습 키트는 사람 화면에 그대로 보인다(연습 모드의 '조립 설명서 받기', 3D 조립 키트).
// 내부에서만 부르는 기기 이름이 그 글에 섞여 나가지 않게 지킨다. 파일 이름(sam-seed.json 등)은 화면에 나오지 않으므로 보지 않는다.
const PRIVATE = /사만다|samantha/i;
const ROOT = join(__dirname, "..");
const SHIPPED = ["apps/web/lib", "apps/web/app", "apps/web/public", "apps/web/assets", "packages", "services", "extensions", "plugin"];
const TEXT = /\.(ts|tsx|mts|js|mjs|cjs|json|md|txt|html|css|svg|sh|ya?ml)$/;

function files(dir: string): string[] {
  let entries: string[];
  try { entries = readdirSync(dir); } catch { return []; }
  return entries.flatMap((name) => {
    if (name === "node_modules" || name === ".next" || name === "dist") return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : TEXT.test(name) ? [path] : [];
  });
}

describe("내부 기기 이름이 사람에게 보이는 글에 없다", () => {
  it("시드의 모든 도구 입력(프로젝트에 그대로 들어가는 글)", () => {
    const hits: string[] = [];
    const walk = (value: unknown, path: string) => {
      if (typeof value === "string") { if (PRIVATE.test(value)) hits.push(`${path}: ${value.slice(0, 60)}`); }
      else if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${path}[${i}]`));
      else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, `${path}.${k}`);
    };
    walk(seed, "seed");
    expect(hits).toEqual([]);
  });

  it("연습 키트의 제목과 단계 글", () => {
    expect(JSON.stringify(samKit())).not.toMatch(PRIVATE);
  });

  it("서비스에 실리는 파일 어디에도(코드·시드·문구·확장 프로그램)", () => {
    const hits = SHIPPED.flatMap((dir) => files(join(ROOT, dir))).filter((path) => PRIVATE.test(readFileSync(path, "utf8"))).map((path) => relative(ROOT, path));
    expect(hits).toEqual([]);
  });
});
