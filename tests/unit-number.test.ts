import { describe, expect, it } from "vitest";
import { numberFiles } from "../apps/web/lib/unit-number";
import { instanceConfig, type DesignUnit } from "../apps/web/lib/units";

const unit = (settings: (i: number) => Record<string, string> = () => ({})) => ({ id: "pod", name: "포드", count: 3, platform: "arduino", instances: [1, 2, 3].map((i) => ({ id: String(i), label: `${i}번`, settings: settings(i) })) }) as unknown as DesignUnit;
const text = (r: ReturnType<typeof numberFiles>, name: string) => r.files.find((f) => f.name === name)!.content;

describe("올릴 때 한 대의 번호 넣기", () => {
  it("번호표를 쓰는 코드: UNIT_INDEX가 그 한 대의 것이 되고, 받은 파일은 그대로다", () => {
    const u = unit(), config = instanceConfig(u)!, files = [{ name: "pod.ino", content: '#include "unit_config.h"\nvoid setup(){ Serial.println(UNIT.id); }' }, config], r = numberFiles(files, u, "3");
    expect(r.set).toBe(true); expect(text(r, "unit_config.h")).toMatch(/#define UNIT_INDEX 2\b/); expect(config.content).toMatch(/#define UNIT_INDEX 0\b/); expect(numberFiles(r.files, u, "1").files.find((f) => f.name === "unit_config.h")!.content).toMatch(/UNIT_INDEX 0\b/);
  });
  it("값을 직접 적은 코드(NODE_ID): 그 값만 바꾸고 따옴표를 지킨다", () => {
    const u = unit((i) => ({ NODE_ID: String(i), SPOT: i === 2 ? "무릎" : "발목" })), r = numberFiles([{ name: "pod.ino", content: '#define NODE_ID 1  // 번호\nstatic const char* SPOT = "발목";\n#define NODE_ID_MAX 9\nint x = NODE_ID;' }], u, "2");
    expect(r.set).toBe(true); expect(text(r, "pod.ino")).toBe('#define NODE_ID 2  // 번호\nstatic const char* SPOT = "무릎";\n#define NODE_ID_MAX 9\nint x = NODE_ID;');
    expect(text(numberFiles([{ name: "a.h", content: "constexpr uint8_t NODE_ID = 1;" }], u, "3"), "a.h")).toBe("constexpr uint8_t NODE_ID = 3;");
  });
  it("코드가 번호를 받지 않으면 들어갔다고 하지 않는다", () => {
    const u = unit(), r = numberFiles([{ name: "pod.ino", content: "#define NODE_ID 1\n// UNIT을 쓰지 않는다\nvoid loop(){}" }, instanceConfig(u)!], u, "2");
    expect(r.set).toBe(false); expect(text(r, "pod.ino")).toContain("#define NODE_ID 1\n");
  });
  it("한 대뿐이거나 어느 대인지 모르면 손대지 않는다", () => {
    const files = [{ name: "a.ino", content: "#define UNIT_INDEX 0\nint a = UNIT_INDEX;" }];
    for (const [u, one] of [[null, "1"], [unit(), null], [unit(), "9"], [{ ...unit(), count: 1 }, "1"]] as const) expect(numberFiles(files, u, one)).toEqual({ files, set: null });
  });
  it("파이썬 보드의 번호 파일에도 같은 방법으로 넣는다", () => {
    const r = numberFiles([{ name: "main.py", content: "from unit_config import UNIT\nprint(UNIT)" }, { name: "unit_config.py", content: "# 번호\nUNIT_INDEX = 0\n" }], unit(), "3");
    expect(r.set).toBe(true); expect(text(r, "unit_config.py")).toBe("# 번호\nUNIT_INDEX = 2\n");
  });
});
