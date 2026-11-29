// 달그락 연결 앱(1dyne/dalgrak-helper)에 옮겨 넣을 "펌웨어 컴파일" 부분. MIT.
//
// 이 파일은 연결 앱 저장소에 접근하지 못한 세션이 vibe-forge 안에 써 둔 이식용 원본이다.
// 연결 앱의 OAuth 토큰과 서버 주소만 받으면 혼자 돈다. 바깥 세계(명령 실행, 내려받기,
// 파일)는 모두 deps로 받는다: 테스트는 가짜를 넣고, 연결 앱은 진짜(node:child_process 등)를 넣는다.
//
// 하는 일
//   1. 서버에 "컴파일할 것 있나요?"를 묻는다 (POST /api/helper/compile/next).
//   2. arduino-cli가 없으면 사람에게 한 줄로 알리고 직접 내려받는다. 사람이 명령을 칠 일이 없다.
//   3. 보드 지원 파일(코어)이 없으면 한 줄로 알리고 직접 설치한다.
//   4. 받은 소스를 임시 폴더에 쓰고 컴파일한다.
//   5. 결과 파일에 플래시 주소를 붙여 서버에 올린다(실패면 오류 글만). 서버는 그 사람의 브라우저로만 넘긴다.

/** arduino-cli 공식 내려받기 주소의 파일 이름 (https://arduino.github.io/arduino-cli/latest/installation/) */
export function arduinoCliAsset(platform, arch) {
  const os = platform === "win32" ? "Windows" : platform === "darwin" ? "macOS" : platform === "linux" ? "Linux" : null;
  if (!os) throw new Error(`이 운영체제(${platform})는 아직 지원하지 않아요`);
  const bits = arch === "arm64" ? "ARM64" : arch === "x64" ? "64bit" : arch === "ia32" && os !== "macOS" ? "32bit" : null;
  if (!bits) throw new Error(`이 CPU(${arch})는 아직 지원하지 않아요`);
  const ext = os === "Windows" ? "zip" : "tar.gz";
  const name = `arduino-cli_latest_${os}_${bits}.${ext}`;
  return { name, url: `https://downloads.arduino.cc/arduino-cli/${name}`, binary: os === "Windows" ? "arduino-cli.exe" : "arduino-cli" };
}

const urlArgs = (coreUrl) => coreUrl ? ["--additional-urls", coreUrl] : [];

/**
 * arduino-cli가 준비돼 있게 한다. 이미 있으면 그 경로를 돌려준다.
 * deps: { run(cmd, args) → {code, stdout, stderr}, download(url, file), extract(archive, dir), exists(path), join(...p), platform, arch, toolsDir, say(text) }
 */
export async function ensureArduinoCli(deps) {
  const asset = arduinoCliAsset(deps.platform, deps.arch);
  const cli = deps.join(deps.toolsDir, asset.binary);
  if (deps.exists(cli)) {
    const v = await deps.run(cli, ["version"]);
    if (v.code === 0) return cli;
  }
  await deps.say("펌웨어를 만들 도구(arduino-cli)가 없어서 처음 한 번 내려받고 있어요. 1~2분 걸려요.");
  const archive = deps.join(deps.toolsDir, asset.name);
  await deps.download(asset.url, archive);
  await deps.extract(archive, deps.toolsDir);
  const v = await deps.run(cli, ["version"]);
  if (v.code !== 0) throw new Error(`arduino-cli를 내려받았지만 실행되지 않아요: ${(v.stderr || v.stdout).slice(0, 200)}`);
  return cli;
}

/** 보드 지원 파일(코어)이 설치돼 있게 한다 */
export async function ensureCore(cli, job, deps) {
  const list = await deps.run(cli, ["core", "list", "--format", "json", ...urlArgs(job.coreUrl)]);
  const installed = list.code === 0 && coreInstalled(list.stdout, job.core);
  if (installed) return false;
  await deps.say(`보드 지원 파일(${job.core})이 없어서 처음 한 번 설치하고 있어요. 몇 분 걸려요.`);
  const idx = await deps.run(cli, ["core", "update-index", ...urlArgs(job.coreUrl)]);
  if (idx.code !== 0) throw new Error(`보드 목록을 받지 못했어요: ${(idx.stderr || idx.stdout).slice(0, 300)}`);
  const inst = await deps.run(cli, ["core", "install", job.core, ...urlArgs(job.coreUrl)]);
  if (inst.code !== 0) throw new Error(`보드 지원 파일을 설치하지 못했어요: ${(inst.stderr || inst.stdout).slice(0, 300)}`);
  return true;
}

/** `core list --format json`의 모양은 버전마다 조금 다르다(배열 또는 {platforms:[…]}) */
export function coreInstalled(stdout, core) {
  try {
    const parsed = JSON.parse(stdout || "null");
    const items = Array.isArray(parsed) ? parsed : parsed?.platforms ?? [];
    return items.some((p) => (p.id ?? p.ID) === core && (p.installed_version ?? p.installed ?? p.Installed));
  } catch { return false; }
}

const ESP_CHIPS = new Set(["esp32", "esp32s3", "esp32c3"]);

/**
 * 컴파일 결과 폴더에서 올릴 파일을 고르고 주소를 붙인다.
 * ESP32 계열: 부트로더·파티션·boot_app0·앱 (Arduino IDE가 올리는 네 파일과 같은 배치).
 * 그 밖: .hex 또는 .uf2 하나 (브라우저 올리기는 아직 안 하지만 컴파일 확인용).
 */
export function collectImages(job, outFiles, bootApp0Path) {
  const name = job.sketchName;
  const pick = (suffix) => outFiles.find((f) => f.endsWith(`${name}.ino${suffix}`));
  if (ESP_CHIPS.has(job.chip) && job.layout) {
    const app = pick(".bin");
    const boot = pick(".bootloader.bin");
    const parts = pick(".partitions.bin");
    if (!app || !boot || !parts) throw new Error("컴파일은 됐는데 결과 파일(.bin)을 찾지 못했어요");
    return [
      { file: boot, name: `${name}.ino.bootloader.bin`, offset: job.layout.bootloader },
      { file: parts, name: `${name}.ino.partitions.bin`, offset: job.layout.partitions },
      ...(bootApp0Path ? [{ file: bootApp0Path, name: "boot_app0.bin", offset: job.layout.bootApp0 }] : []),
      { file: app, name: `${name}.ino.bin`, offset: job.layout.app }
    ];
  }
  const one = pick(".hex") ?? pick(".uf2");
  if (!one) throw new Error("컴파일은 됐는데 결과 파일을 찾지 못했어요");
  return [{ file: one, name: one.split(/[\\/]/).pop(), offset: 0 }];
}

/**
 * 컴파일 한 건. deps: 위의 것 + { writeFile(path, text), readFile(path) → Uint8Array, listFiles(dir) → string[], mkdtemp() → dir, findBootApp0(core) → path|null }
 * 돌려주는 것: 서버의 POST /api/helper/compile/<id> result 모양 { ok, log, images:[{name, offset, base64}] }
 */
export async function compileOne(job, deps) {
  try {
    const cli = await ensureArduinoCli(deps);
    await ensureCore(cli, job, deps);
    await deps.say("펌웨어를 보드가 알아듣는 파일로 바꾸고 있어요(컴파일).");
    const work = await deps.mkdtemp();
    const sketchDir = deps.join(work, job.sketchName);
    for (const f of job.files) {
      if (!/^[A-Za-z0-9_.-]{1,80}$/.test(f.name)) throw new Error(`이상한 파일 이름이에요: ${f.name}`);
      await deps.writeFile(deps.join(sketchDir, f.name), f.content);
    }
    const out = deps.join(work, "out");
    const r = await deps.run(cli, ["compile", "--fqbn", job.fqbn, "--output-dir", out, ...urlArgs(job.coreUrl), sketchDir]);
    const log = `${r.stdout}\n${r.stderr}`.trim();
    if (r.code !== 0) return { ok: false, log, images: [] };
    const bootApp0 = ESP_CHIPS.has(job.chip) ? await deps.findBootApp0(job.core) : null;
    if (ESP_CHIPS.has(job.chip) && !bootApp0) await deps.say("boot_app0.bin을 찾지 못해 빼고 올려요. 처음 올리는 보드면 괜찮아요.");
    const images = collectImages(job, await deps.listFiles(out), bootApp0);
    const encoded = [];
    for (const img of images) encoded.push({ name: img.name, offset: img.offset, base64: Buffer.from(await deps.readFile(img.file)).toString("base64") });
    return { ok: true, log, images: encoded };
  } catch (error) {
    return { ok: false, log: `error: ${error instanceof Error ? error.message : String(error)}`, images: [] };
  }
}

/**
 * 연결 앱이 켜져 있는 동안 도는 컴파일 고리. 대화 고리(/api/helper/poll)와 따로 돈다.
 * api: { post(path, body) → json }  (연결 앱의 OAuth 토큰을 붙여 서버에 보내는 함수)
 */
export async function compileLoop(api, deps, { signal } = {}) {
  while (!signal?.aborted) {
    let job = null;
    try { job = (await api.post("/api/helper/compile/next", { wait: true }))?.job ?? null; }
    catch { await new Promise((r) => setTimeout(r, 5000)); continue; }
    if (!job) continue;
    const say = async (text) => { deps.log?.(text); await api.post(`/api/helper/compile/${job.id}`, { status: [text] }).catch(() => {}); };
    const result = await compileOne(job, { ...deps, say });
    await api.post(`/api/helper/compile/${job.id}`, { result }).catch((e) => deps.log?.(`결과를 올리지 못했어요: ${e?.message ?? e}`));
  }
}
