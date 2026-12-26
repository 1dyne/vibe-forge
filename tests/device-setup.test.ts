// 리눅스 기기에 넣는 설정 파일 하나(dalgeurak-setup.sh). 바깥 사람이 받은 파일 이름과 명령이 달랐고, 만든 코드가 아니라 뼈대가 들어 있었다.
// 여기서는 파일을 실제로 bash로 돌린다: 관리자 명령과 패키지 설치만 흉내 낸다.
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { deviceCodeMade, linuxDeviceNote, SETUP_FILE, usesLan } from "../apps/web/lib/linux-device";
import type { LocalProject } from "../apps/web/lib/project-types";
import { wheelZooms } from "../apps/web/lib/scene-wheel";
import { codeMakeText, codeMaking } from "../apps/web/lib/turn-cost";
import { unitsOf } from "../apps/web/lib/units";
import { setupFile } from "../apps/web/lib/units-linux";
import fixture from "./computer-pi5.fixture.json";

const box = (over: Record<string, unknown> = {}) => ({ ...JSON.parse(JSON.stringify(fixture).replaceAll("터미널 도우미", "사진 보관함")), ...over }) as unknown as LocalProject;
const unit = unitsOf(box().build!.blueprint)[0];
const root = mkdtempSync(join(tmpdir(), "setup-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** 가짜 관리자 명령으로 한 번 돌린다. /etc에 쓰는 것은 임시 폴더로 간다 */
function runIn(name: string, script: string) {
  const home = join(root, name), bin = join(home, ".bin"), etc = join(home, "etc");
  mkdirSync(bin, { recursive: true }); mkdirSync(etc);
  const stub = (cmd: string, body: string) => { writeFileSync(join(bin, cmd), `#!/bin/bash\n${body}\n`); chmodSync(join(bin, cmd), 0o755); };
  stub("sudo", `echo "sudo $*" >> "$HOME/log"; case "$1" in tee) shift; cat > "$HOME/etc/$(basename "$1")";; esac`);
  stub("sleep", ":");
  stub("systemctl", `echo "systemctl $*" >> "$HOME/log"; [ -f "$HOME/up" ]`);
  stub("python3", `mkdir -p "\${@: -1}/bin"; printf '#!/bin/bash\\necho "pip $*" >> "$HOME/log"\\n' > "\${@: -1}/bin/pip"; chmod +x "\${@: -1}/bin/pip"`);
  writeFileSync(join(home, SETUP_FILE), script); writeFileSync(join(home, "up"), "");
  const env = { ...process.env, HOME: home, USER: "home", PATH: `${bin}:${process.env.PATH}` };
  const go = (...args: string[]) => spawnSync("bash", [SETUP_FILE, ...args], { cwd: home, env, encoding: "utf8", timeout: 30_000 });
  return { home, go, log: () => readFileSync(join(home, "log"), "utf8"), etc };
}

describe("설정 파일 하나", () => {
  const code = [
    { path: "firmware/main.py", content: "import os\nprint(\"it's on $HOME\")\n# DALGEURAK_END_1\n" },
    { path: "firmware/requirements.txt", content: "requests\n" },
    { path: "firmware/setup-extra.sh", content: "touch \"$HOME/extra\"\n" }
  ];
  it("한 번 돌리면 만든 코드가 그대로 풀리고, 서비스가 그 코드를 띄우고, 맨 끝에 '다 됐어요'가 나온다. status는 '돌고 있어요'", () => {
    const r = runIn("made", setupFile(box(), unit, code));
    const out = r.go();
    expect(out.stderr).toBe("");
    expect(out.status).toBe(0);
    expect(out.stdout.trim().split("\n").at(-1)).toContain("다 됐어요");
    expect(readFileSync(join(r.home, "dalgeurak/code/firmware/main.py"), "utf8")).toBe(code[0].content);
    expect(existsSync(join(r.home, "extra"))).toBe(true);
    expect(r.log()).toMatch(/pip .*-r .*requirements\.txt/);
    const service = execFileSync("bash", ["-c", `cat ${r.etc}/*.service`], { encoding: "utf8" });
    expect(service).toMatch(/ExecStart=.*env\/bin\/python -u .*code\/firmware\/main\.py/);
    const status = r.go("status");
    expect(status.status).toBe(0); expect(status.stdout).toContain("돌고 있어요");
    // 다시 돌려도 사람이 채운 비밀 값은 남는다
    writeFileSync(join(r.home, "dalgeurak/secrets.env"), "MINE=1\n"); expect(r.go().status).toBe(0);
    expect(readFileSync(join(r.home, "dalgeurak/secrets.env"), "utf8")).toBe("MINE=1\n");
    // 꺼져 있으면 그렇다고 말한다
    rmSync(join(r.home, "up")); expect(r.go("status").stdout).toContain("아직 돌지 않아요");
  });
  it("예전에 만든 코드(자기 설치 스크립트가 있는 것)는 그 스크립트를 부른다", () => {
    const r = runIn("legacy", setupFile(box(), unit, [{ path: "firmware/main.py", content: "print(1)\n" }, { path: "pi/install.sh", content: "echo ran >> \"$HOME/legacy\"\nsudo cp helper.service /etc/systemd/system/helper.service\n" }]));
    const out = r.go();
    expect(out.status).toBe(0); expect(existsSync(join(r.home, "legacy"))).toBe(true); expect(out.stdout).toContain("돌고 있어요: helper.service");
  });
});

describe("코드를 만드는 동안의 카드", () => {
  const at = (s: number) => new Date(Date.UTC(2026, 11, 26, 10, 0, s)).toISOString();
  const said = { role: "user", text: codeMakeText(true), createdAt: at(0) };
  it("첫 파일이 생겨도 턴이 끝날 때까지 '만드는 중'이다", () => {
    expect(codeMaking({ messages: [said], codeSpace: { createdAt: at(15) } }, true)).toBe(true);
    expect(codeMaking({ messages: [said], codeSpace: { createdAt: at(15) } }, false)).toBe(false);
    // 코드가 있던 프로젝트에서 다른 말을 하는 동안에는 그대로 둔다
    expect(codeMaking({ messages: [said, { role: "user", text: "고마워요", createdAt: at(300) }], codeSpace: { createdAt: at(15) } }, true)).toBe(false);
  });
  it("리눅스 기기의 코드 만들기는 설치 문서를 따로 만들지 말라고 한다", () => {
    expect(codeMakeText(true)).toMatch(/README는 만들지 마세요/); expect(codeMakeText(true)).toContain("정하지 않은 채 끝내지 마세요");
    expect(deviceCodeMade(box())).toBe(false); expect(usesLan(box())).toBe(false);
    expect(linuxDeviceNote({ idea: "브레드보드에 LED를 켜고 싶어요" })).toBe("");
    expect(linuxDeviceNote({ idea: "라즈베리 파이로 사진 보관함" })).toContain(SETUP_FILE);
  });
});

describe("그림 위의 마우스 바퀴", () => {
  const wheel = (over = {}) => ({ ctrlKey: false, metaKey: false, ...over });
  it("그냥 굴리면 페이지가 구르고, Ctrl·⌘나 그림을 누른 뒤·크게 보기에서만 확대한다", () => {
    expect(wheelZooms(wheel(), { picked: false, big: false })).toBe(false);
    expect(wheelZooms(wheel({ ctrlKey: true }), { picked: false, big: false })).toBe(true);
    expect(wheelZooms(wheel({ metaKey: true }), { picked: false, big: false })).toBe(true);
    expect(wheelZooms(wheel(), { picked: true, big: false })).toBe(true);
    expect(wheelZooms(wheel(), { picked: false, big: true })).toBe(true);
  });
});
