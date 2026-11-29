import { describe, expect, it } from "vitest";
// @ts-expect-error 연결 앱에 옮길 이식용 원본(.mjs, 타입 없음)
import { arduinoCliAsset, collectImages, compileOne, coreInstalled, ensureArduinoCli, ensureCore } from "../docs/helper-compile/compile.mjs";
import { BOARD_FLASH } from "../apps/web/lib/firmware-shared";

// 연결 앱 쪽 컴파일 고리. arduino-cli와 내려받기·파일은 가짜로 세운다. 실제 arduino-cli 실행은 확인하지 않는다.
type Run = { code: number; stdout: string; stderr: string };
const esp = BOARD_FLASH["m5stack-atoms3-lite"];
const job = { id: "j1", projectId: "p1", fqbn: esp.fqbn, core: esp.core, coreUrl: esp.coreUrl, chip: esp.chip, layout: esp.layout, sketchName: "sam", files: [{ name: "sam.ino", content: "void setup(){}" }, { name: "config.h", content: "#pragma once" }] };

function fakeDeps(opts: { hasCli?: boolean; coreList?: string; compile?: Run } = {}) {
  const calls: string[][] = [];
  const said: string[] = [];
  const files = new Map<string, string | Uint8Array>();
  let cliReady = !!opts.hasCli;
  const deps = {
    platform: "darwin", arch: "arm64", toolsDir: "/t",
    join: (...p: string[]) => p.join("/"),
    exists: (p: string) => p === "/t/arduino-cli" && cliReady,
    run: async (cmd: string, args: string[]): Promise<Run> => {
      calls.push([cmd, ...args]);
      if (args[0] === "version") return { code: cliReady ? 0 : 1, stdout: "arduino-cli 1.x", stderr: "" };
      if (args[0] === "core" && args[1] === "list") return { code: 0, stdout: opts.coreList ?? "[]", stderr: "" };
      if (args[0] === "compile") {
        const out = args[args.indexOf("--output-dir") + 1];
        if ((opts.compile?.code ?? 0) === 0) for (const s of [".bin", ".bootloader.bin", ".partitions.bin", ".elf"]) files.set(`${out}/sam.ino${s}`, new Uint8Array([1, 2, 3]));
        return opts.compile ?? { code: 0, stdout: "Sketch uses 3 bytes", stderr: "" };
      }
      return { code: 0, stdout: "", stderr: "" };
    },
    download: async (url: string, file: string) => { calls.push(["download", url, file]); },
    extract: async () => { cliReady = true; },
    say: async (t: string) => { said.push(t); },
    mkdtemp: async () => "/w",
    writeFile: async (p: string, c: string) => { files.set(p, c); },
    readFile: async (p: string) => files.get(p) as Uint8Array,
    listFiles: async (dir: string) => [...files.keys()].filter((k) => k.startsWith(dir + "/")),
    findBootApp0: async () => { files.set("/core/boot_app0.bin", new Uint8Array([9])); return "/core/boot_app0.bin"; }
  };
  return { deps, calls, said, files };
}

describe("연결 앱의 컴파일", () => {
  it("운영체제마다 arduino-cli 공식 파일 이름을 고른다", () => {
    expect(arduinoCliAsset("darwin", "arm64").name).toBe("arduino-cli_latest_macOS_ARM64.tar.gz");
    expect(arduinoCliAsset("win32", "x64")).toMatchObject({ name: "arduino-cli_latest_Windows_64bit.zip", binary: "arduino-cli.exe" });
    expect(arduinoCliAsset("linux", "x64").url).toBe("https://downloads.arduino.cc/arduino-cli/arduino-cli_latest_Linux_64bit.tar.gz");
    expect(() => arduinoCliAsset("aix", "x64")).toThrow(/운영체제/);
  });

  it("arduino-cli가 없으면 한 줄로 알리고 내려받는다. 있으면 건드리지 않는다", async () => {
    const a = fakeDeps();
    expect(await ensureArduinoCli(a.deps)).toBe("/t/arduino-cli");
    expect(a.said[0]).toContain("처음 한 번 내려받고");
    expect(a.calls.some((c) => c[0] === "download")).toBe(true);
    const b = fakeDeps({ hasCli: true });
    await ensureArduinoCli(b.deps);
    expect(b.said).toEqual([]);
    expect(b.calls.some((c) => c[0] === "download")).toBe(false);
  });

  it("코어가 없으면 보드 매니저 주소로 설치하고, 있으면 넘어간다", async () => {
    const a = fakeDeps({ hasCli: true });
    expect(await ensureCore("/t/arduino-cli", job, a.deps)).toBe(true);
    expect(a.calls.find((c) => c[1] === "core" && c[2] === "install")).toEqual(["/t/arduino-cli", "core", "install", "esp32:esp32", "--additional-urls", esp.coreUrl]);
    const b = fakeDeps({ hasCli: true, coreList: JSON.stringify({ platforms: [{ id: "esp32:esp32", installed_version: "3.3.0" }] }) });
    expect(await ensureCore("/t/arduino-cli", job, b.deps)).toBe(false);
    expect(coreInstalled("[{\"id\":\"arduino:avr\",\"installed_version\":\"1.8.6\"}]", "esp32:esp32")).toBe(false);
    expect(coreInstalled("not json", "esp32:esp32")).toBe(false);
  });

  it("ESP32-S3이면 네 파일에 S3 주소를 붙여 돌려준다", async () => {
    const a = fakeDeps({ hasCli: true, coreList: JSON.stringify([{ id: "esp32:esp32", installed_version: "3.3.0" }]) });
    const r = await compileOne(job, a.deps);
    expect(r.ok).toBe(true);
    expect(r.images.map((i: { name: string; offset: number }) => [i.name, i.offset])).toEqual([["sam.ino.bootloader.bin", 0], ["sam.ino.partitions.bin", 0x8000], ["boot_app0.bin", 0xe000], ["sam.ino.bin", 0x10000]]);
    expect(a.calls.find((c) => c[1] === "compile")).toEqual(["/t/arduino-cli", "compile", "--fqbn", esp.fqbn, "--output-dir", "/w/out", "--additional-urls", esp.coreUrl, "/w/sam"]);
    expect([...a.files.keys()]).toContain("/w/sam/config.h");
  });

  it("컴파일이 실패하면 오류 글만 올리고, 이상한 파일 이름은 쓰지 않는다", async () => {
    const a = fakeDeps({ hasCli: true, coreList: "[{\"id\":\"esp32:esp32\",\"installed_version\":\"3\"}]", compile: { code: 1, stdout: "", stderr: "sam.ino:3:1: error: 'x' was not declared in this scope" } });
    expect(await compileOne(job, a.deps)).toMatchObject({ ok: false, images: [], log: expect.stringContaining("was not declared") });
    const b = fakeDeps({ hasCli: true, coreList: "[{\"id\":\"esp32:esp32\",\"installed_version\":\"3\"}]" });
    expect((await compileOne({ ...job, files: [{ name: "../../evil.sh", content: "x" }] }, b.deps)).log).toContain("이상한 파일 이름");
  });

  it("ESP32가 아니면 .hex 하나를 0번지로", () => {
    expect(collectImages({ ...job, chip: "avr", layout: null }, ["/o/sam.ino.hex", "/o/sam.ino.elf"], null)).toEqual([{ file: "/o/sam.ino.hex", name: "sam.ino.hex", offset: 0 }]);
  });
});
