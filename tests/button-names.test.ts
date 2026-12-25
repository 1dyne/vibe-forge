import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// 대장이 "'○○'을 눌러 주세요"라고 말하는데 화면에 그 이름의 단추가 없으면 사람은 멈춘다.
// 달그락에게 주는 지시문과 화면이 대신 적는 말에서 '…'을 누르라고 한 이름을 모두 모아, 화면 코드에 그 글자가 그대로 있는지 본다.
const web = join(__dirname, "..", "apps", "web");
const walk = (dir: string, ext: RegExp): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  if (statSync(path).isDirectory()) return name === "node_modules" || name.startsWith(".") ? [] : walk(path, ext);
  return ext.test(name) ? [path] : [];
});
/** 사람에게 가는 말이 들어 있는 곳: 지시문, 도구의 답, 연습 모드의 답, 화면이 대신 적는 말 */
const SPEAKERS = [...walk(join(web, "lib"), /\.ts$/), ...walk(join(web, "app", "api"), /\.ts$/)];
/** 단추가 사는 곳 */
const SCREEN = [...walk(join(web, "app"), /\.tsx$/), join(web, "lib", "forge-tabs.ts"), join(web, "lib", "calls.ts")].map((f) => readFileSync(f, "utf8")).join("\n");
// 달그락 화면의 단추가 아닌 것: 브라우저·운영체제·다른 프로그램의 단추
const OUTSIDE = new Set(["허용", "설치", "연결", "열기", "지도"]);
const PRESS = /['‘"]([^'’"\n:,(){}=]{1,20})['’"](?:을|를|만)?\s?(?:눌러|누르|누른|누를)/g;

function named(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of SPEAKERS) for (const m of readFileSync(file, "utf8").matchAll(PRESS)) found.set(m[1], [...(found.get(m[1]) ?? []), file.slice(web.length + 1)]);
  return found;
}

describe("대장이 누르라고 하는 단추", () => {
  it("이름이 화면에 그대로 있다", () => {
    const missing = [...named()].filter(([name]) => !OUTSIDE.has(name) && !SCREEN.includes(name)).map(([name, files]) => `'${name}' ← ${[...new Set(files)].join(", ")}`);
    expect(missing).toEqual([]);
  });
  it("두 관문의 이름은 '설계 받기'와 '빌드 시작'이다", () => {
    const names = named();
    expect(names.has("설계 받기")).toBe(true);
    expect(names.has("빌드 시작")).toBe(true);
    for (const text of ["설계 받기", "빌드 시작", "다 주문했어요", "다 받았어요", "다 만들었어요", "막혔어요"]) expect(SCREEN, text).toContain(text);
  });
  it("고치는 길의 단추: '다음 버전', '수정안 확인', '승인'이 화면에 있고 대장이 그 이름으로 말한다", () => {
    const names = named();
    expect(names.has("다음 버전")).toBe(true);
    expect(names.has("승인")).toBe(true);
    expect(readFileSync(join(web, "app", "forge-tabs.tsx"), "utf8")).toContain("다음 버전</button>");
    const card = readFileSync(join(web, "app", "proposal-card.tsx"), "utf8");
    for (const name of ["PROPOSAL_CALL", "PROPOSAL_APPROVE", "PROPOSAL_TALK"]) expect(card, name).toContain(`{${name}}`);
    const revision = readFileSync(join(web, "lib", "revision.ts"), "utf8");
    expect(revision).toContain('PROPOSAL_APPROVE = "승인"');
    // '수정안 확인'은 부름의 이름이다(lib/calls.ts가 lib/revision.ts의 PROPOSAL_CALL을 쓴다)
    expect(readFileSync(join(web, "lib", "calls.ts"), "utf8")).toContain("PROPOSAL_CALL");
    expect(readFileSync(join(web, "lib", "revision.ts"), "utf8")).toContain('PROPOSAL_CALL = "수정안 확인"');
    // 없는 자리를 말하지 않는다
    const gone = /작업대의 ['‘]수정안['’]|['‘]v\d 시작['’](?:을|를)?\s?(?:눌러|누르)/;
    expect(SPEAKERS.filter((f) => gone.test(readFileSync(f, "utf8"))).map((f) => f.slice(web.length + 1))).toEqual([]);
  });
  it("없어진 단추를 누르라고 하지 않는다", () => {
    const stale = /['‘](회로 승인|3D 승인|3D 목업 승인|목업 승인|대장간 입장|대장간 들어가기)['’](?:을|를|은|는|만)?\s?(?:눌러|누르|누른|누를|버튼|단추)/;
    const hits = SPEAKERS.filter((f) => stale.test(readFileSync(f, "utf8"))).map((f) => f.slice(web.length + 1));
    expect(hits).toEqual([]);
  });
});
