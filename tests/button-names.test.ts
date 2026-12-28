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
const SCREEN = [...walk(join(web, "app"), /\.tsx$/), join(web, "lib", "forge-tabs.ts"), join(web, "lib", "calls.ts"), join(web, "lib", "pcb-handoff.ts")].map((f) => readFileSync(f, "utf8")).join("\n");
// 달그락 화면의 단추가 아닌 것: 브라우저·운영체제·다른 프로그램의 단추
const OUTSIDE = new Set(["허용", "설치", "연결", "열기", "지도"]);
const PRESS = /['‘"]([^'’"\n:,(){}=]{1,20})['’"](?:을|를|만)?\s?(?:눌러|누르|누른|누를)/g;

function named(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of SPEAKERS) for (const m of readFileSync(file, "utf8").matchAll(PRESS)) found.set(m[1], [...(found.get(m[1]) ?? []), file.slice(web.length + 1)]);
  return found;
}

// 단추만이 아니다. 대장이 "'설계 정리'에서 볼 수 있어요", "작업대의 '파일'에 있어요"처럼 문서·탭·카드의 이름을 말하면
// 그 이름도 화면에 그대로 있어야 한다(이름이 다르면 사람은 그곳을 찾지 못한다). 코드의 주석은 사람에게 가는 말이 아니라 뺀다.
const PLACE = /(?:화면(?:의| 옆의| 위의| 아래의)?|작업대(?:의)?|탭(?:의)?|대시보드(?:의)?|메뉴(?:의)?)\s?['‘"]([^'’"\n:,(){}=]{2,20})['’"]|['‘]([^'’"\n:,(){}=]{2,20})['’]\s?(?:탭|문서|화면|카드|메뉴|칸)(?:에서|에|을|를|으로|로|이|가|은|는)/g;
const spoken = (file: string) => readFileSync(file, "utf8").split("\n").filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).map((line) => line.replace(/\s\/\/ .*$/, "")).join("\n");
function places(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of SPEAKERS) for (const m of spoken(file).matchAll(PLACE)) { const name = (m[1] ?? m[2]).replace(/^[^0-9A-Za-z가-힣]+\s*/, ""); found.set(name, [...(found.get(name) ?? []), file.slice(web.length + 1)]); }
  return found;
}

describe("대장이 말하는 문서·탭·카드의 이름", () => {
  it("화면에 그대로 있다", () => {
    const all = places();
    expect(all.size).toBeGreaterThan(20);
    const missing = [...all].filter(([name]) => !SCREEN.includes(name)).map(([name, files]) => `'${name}' ← ${[...new Set(files)].join(", ")}`);
    expect(missing).toEqual([]);
  });
  it("자주 말하는 이름이 들어 있다", () => {
    const all = places();
    for (const name of ["설계 정리", "조립 가이드", "조 장바구니", "외형 파일"]) expect(all.has(name), name).toBe(true);
  });
});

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
