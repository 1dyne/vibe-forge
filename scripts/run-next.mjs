import { spawn } from "node:child_process";
import path from "node:path";

try {
  process.loadEnvFile(path.resolve(".env.local"));
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

const command = process.argv[2];
if (!new Set(["dev", "build", "start"]).has(command)) throw new Error("usage: run-next.mjs <dev|build|start> [...args]");
// 작동 목업(스케치의 html)이 격리된 틀 안에서 불러 쓰는 three.js를 public/vendor/three에 놓는다.
// 틀 안의 코드는 바깥 주소를 못 열고, 이 폴더만 import 'three' / 'three/addons/…'로 읽는다 (lib/live-concept.ts).
if (command !== "start") {
  const { cpSync, mkdirSync, existsSync, statSync } = await import("node:fs");
  const from = path.resolve("node_modules/three");
  const to = path.resolve("apps/web/public/vendor/three");
  if (existsSync(from)) {
    mkdirSync(path.join(to, "addons"), { recursive: true });
    for (const f of ["three.module.min.js", "three.core.min.js"]) cpSync(path.join(from, "build", f), path.join(to, f));
    // 부가 기능은 통째로 놓는다(후처리·셰이더·로더 포함). 클로드가 아티팩트에서 쓰던 것을 그대로 쓸 수 있어야 한다.
    // libs의 큰 묶음(draco·basis·ammo 등, 9MB)만 빼고 작은 것(fflate·lil-gui·tween·stats)은 넣는다.
    const jsm = path.join(from, "examples/jsm");
    cpSync(jsm, path.join(to, "addons"), { recursive: true, filter: (src) => { const rel = path.relative(jsm, src); if (!rel.startsWith("libs")) return true; if (rel === "libs") return true; return !rel.slice(5).includes(path.sep) && statSync(src).isFile() && statSync(src).size < 200_000; } });
  }
}
const nextBin = path.resolve("node_modules/next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, command, "apps/web", ...process.argv.slice(3)], {
  cwd: process.cwd(),
  env: process.env,
  stdio: "inherit"
});

// 배포가 바뀔 때 Railway가 보내는 종료 신호(SIGTERM)는 정상 종료다. 자식(next)에게 넘기고 0으로 끝내야
// "Deploy Crashed" 메일이 가지 않는다 (예전엔 신호를 그대로 되던져서 npm이 실패로 보고했다).
let stopping = false;
for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => { stopping = true; child.kill(sig); });
}
child.on("exit", (code, signal) => {
  if (stopping) { process.exitCode = 0; return; }
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code ?? 1;
});
