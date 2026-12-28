// 달그락 터미널(연결 앱)이 "설치하고 나면 잊어도 되는가"를 진짜 연결 앱으로 처음부터 끝까지 돌린다.
//
// 가짜인 것은 둘뿐이다: Claude Code 자리의 작은 스크립트(로그인 여부와 느린 답을 파일로 바꾼다)와 브라우저 로그인
// (이 스크립트가 OAuth를 대신 돌아 연결 앱의 로그인 파일을 미리 만들어 둔다). 연결 앱은 실제 코드를 창 없이(뒤에서) 켠다.
//
// 보는 것
//   1. 켜지면 화면의 상태가 "연결됨"이 되고, 말을 보내면 답이 온다
//   2. 연결 앱이 죽으면 "다시 연결 중" → 감시자가 다시 켜서 "연결됨"
//   3. 답하는 중에 죽으면, 다시 켜진 뒤 화면에 "한 번 더 보내 주세요"가 바로 온다(15분을 기다리지 않는다)
//   4. Claude 로그인이 풀리면 "로그인 필요", 다시 로그인하면 "연결됨"
//   5. 웹 서버가 꺼졌다 켜져도 연결 앱이 스스로 다시 잇는다 (WEB_CMD를 줬을 때)
//   6. 새 버전이 나오면 "업데이트 중"을 거쳐 새 버전으로 "연결됨" (설치 폴더 모양으로 복사해 돌린다)
//   7. 화면에서 누른 부탁(함께 켜기는 하지 않는다: 이 컴퓨터의 시작 폴더를 건드리지 않게)과 코딩 권한의 허락 카드
//   8. 화면에서 끄면 바로 "꺼짐"이고, launch로 다시 켜면 "연결됨"이다
//
// 쓰는 법: 개발 서버를 APP_MODE=mock, APP_PASSWORD와 함께 띄우고
//   node tests/e2e/terminal-path.e2e.mjs http://localhost:3187 <APP_PASSWORD> <dalgrak-helper 저장소 폴더>
//   WEB_CMD=<서버를 켜는 스크립트> 를 주면 5번(서버 껐다 켜기)도 한다. SKIP_UPDATE=1 이면 6번을 건너뛴다.
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [base = "http://localhost:3187", password = process.env.APP_PASSWORD, helperRepo] = process.argv.slice(2);
if (!helperRepo || !existsSync(join(helperRepo, "bin", "dalgrak-helper.mjs"))) throw new Error("dalgrak-helper 저장소 폴더를 세 번째 인자로 주세요.");
const log = (...a) => console.log("•", ...a);
const must = (cond, msg) => { if (!cond) throw new Error(`실패: ${msg}`); log("확인:", msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = new URL(base).port;

// ── 계정과 연결 앱 로그인 ──
const form = new FormData(); form.set("password", password);
const login = await fetch(`${base}/api/session`, { method: "POST", body: form, redirect: "manual" });
const opCookie = login.headers.get("set-cookie")?.split(";", 1)[0];
must(login.status === 303 && opCookie, "운영자 로그인");
const invited = await (await fetch(`${base}/api/admin/users`, { method: "POST", headers: { cookie: opCookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ name: `터미널 e2e ${Date.now()}` }) })).json();
const dash = new URL(invited.dashboardUrl);
const linkToken = dash.hash ? dash.hash.slice(1) : dash.pathname.split("/").pop();
const userCookie = `dalgeurak_session=u.${linkToken}`;
const web = { cookie: userCookie, origin: base, "content-type": "application/json" };
const status = async () => { try { const r = await fetch(`${base}/api/helper/status`, { headers: web, signal: AbortSignal.timeout(8000) }); return r.ok ? await r.json() : { link: `http_${r.status}` }; } catch { return { link: "server_down" }; } };
/** 상태가 want가 될 때까지 기다리며, 그동안 본 상태를 차례로 돌려준다 */
async function until(want, ms, label) {
  const seen = []; const end = Date.now() + ms;
  while (Date.now() < end) {
    const s = await status();
    if (seen.at(-1) !== s.link) seen.push(s.link);
    if ((Array.isArray(want) ? want : [want]).includes(s.link)) { log(`확인: ${label} (${seen.join(" → ")})`); return { seen, status: s }; }
    await sleep(700);
  }
  throw new Error(`실패: ${label} — ${ms / 1000}초 안에 ${want}가 되지 않았어요 (${seen.join(" → ")})`);
}
must((await status()).link === "none", "연결 앱을 붙이기 전에는 표시가 없다 (none)");

const CALLBACK = "http://127.0.0.1:1466/callback";
const client = await (await fetch(`${base}/api/oauth/register`, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ client_name: "달그락 연결 앱", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" }) })).json();
const verifier = randomBytes(32).toString("base64url");
const allowed = await (await fetch(`${base}/api/oauth/authorize`, { method: "POST", headers: web, body: JSON.stringify({ client_id: client.client_id, redirect_uri: CALLBACK, code_challenge: createHash("sha256").update(verifier).digest("base64url"), state: "s", decision: "allow" }) })).json();
const tokens = await (await fetch(`${base}/api/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id, code: new URL(allowed.redirect).searchParams.get("code"), redirect_uri: CALLBACK, code_verifier: verifier }).toString() })).json();
must(tokens.access_token && tokens.refresh_token, "연결 앱 로그인(브라우저 대신 이 스크립트가 허용)");
must((await status()).link === "reconnecting", "방금 로그인했고 아직 인사가 없으면 곧 올 것으로 본다 (다시 연결 중)");

// ── 설치 폴더 모양으로 연결 앱을 놓는다: <root>/app, <root>/install.json ──
const work = mkdtempSync(join(tmpdir(), "dalgrak-terminal-e2e-"));
const root = join(work, "root"); const home = join(work, "home"); const fakeDir = join(work, "fake");
mkdirSync(home, { recursive: true }); mkdirSync(fakeDir, { recursive: true });
const copyApp = (to) => cpSync(helperRepo, to, { recursive: true, filter: (src) => !/(^|\/)(\.git|node_modules)(\/|$)/.test(src.slice(helperRepo.length)) });
copyApp(join(root, "app"));
const bin = join(root, "app", "bin", "dalgrak-helper.mjs");
const currentVersion = JSON.parse(readFileSync(join(root, "app", "package.json"), "utf8")).version;
writeFileSync(join(home, "dalgrak.json"), JSON.stringify({ server: base, client_id: client.client_id, token_endpoint: `${base}/api/oauth/token`, access_token: tokens.access_token, refresh_token: tokens.refresh_token, expires_in: tokens.expires_in ?? 3600, saved_at: new Date().toISOString() }), { mode: 0o600 });

// 가짜 Claude Code: 파일 signed-out이 있으면 로그인 안 됨, slow가 있으면 답이 30초 걸린다
const fakeClaude = join(fakeDir, "claude");
writeFileSync(fakeClaude, `#!/bin/bash
D="${fakeDir}"
if [ "$1" = "--version" ]; then echo "9.9.9 (Claude Code)"; exit 0; fi
if [ "$1" = "--help" ]; then echo "  --input-format <format>"; exit 0; fi
if [ "$1" = "auth" ] && [ "$2" = "status" ]; then if [ -f "$D/signed-out" ]; then echo '{"loggedIn":false}'; else echo '{"loggedIn":true}'; fi; exit 0; fi
cat >/dev/null
if [ -f "$D/signed-out" ]; then echo '{"type":"result","subtype":"error_during_execution","is_error":true,"result":"Invalid API key · Please run /login"}'; exit 1; fi
echo '{"type":"system","subtype":"init","session_id":"s"}'
echo '{"type":"stream_event","parent_tool_use_id":null,"event":{"type":"message_start"}}'
echo '{"type":"stream_event","parent_tool_use_id":null,"event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"안녕하세요. "}}}'
if [ -f "$D/slow" ]; then sleep 30; fi
echo '{"type":"stream_event","parent_tool_use_id":null,"event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"가짜 Claude예요."}}}'
echo '{"type":"result","subtype":"success","is_error":false,"result":"안녕하세요. 가짜 Claude예요.","session_id":"s","permission_denials":[]}'
`); chmodSync(fakeClaude, 0o755);

// 연결 앱은 공식 저장소에서만 새 버전을 받는다. 이름은 그대로 두고 받는 곳만 이 컴퓨터의 작은 서버로 돌린다
const OFFICIAL = "1dyne/dalgrak-helper";
// 새 버전을 내주는 작은 서버(GitHub 자리). 처음에는 지금 버전을 말한다
let offered = currentVersion; let tarball = null;
const updates = createServer((request, response) => {
  if (request.url === `/${OFFICIAL}/main/package.json`) return response.end(JSON.stringify({ version: offered }));
  if (request.url === `/${OFFICIAL}/tar.gz/main` && tarball) return response.end(readFileSync(tarball));
  response.writeHead(404).end();
});
await new Promise((resolve) => updates.listen(0, "127.0.0.1", resolve));
const updateBase = `http://127.0.0.1:${updates.address().port}`;
writeFileSync(join(root, "install.json"), JSON.stringify({ repo: OFFICIAL, ref: "main" }));

const env = { ...process.env, DALGRAK_HELPER_HOME: home, DALGRAK_SERVER: base, DALGRAK_KEYCHAIN: "off", DALGRAK_CLAUDE_BIN: fakeClaude, DALGRAK_BACKGROUND: "1", DALGRAK_COMPILE: "off", DALGRAK_AUTOSTART: "0", DALGRAK_UPDATE_RAW: updateBase, DALGRAK_UPDATE_CODELOAD: updateBase, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" };
const helper = (...args) => execFileSync(process.execPath, [bin, ...args], { env: { ...env, DALGRAK_BACKGROUND: "" }, encoding: "utf8" });
const run = () => JSON.parse(readFileSync(join(home, "run.json"), "utf8"));
const helperLog = () => { try { return readFileSync(join(home, "helper.log"), "utf8"); } catch { return ""; } };
let supervisor = null;
const startHelper = () => { supervisor = spawn(process.execPath, [bin, "start"], { env, stdio: "ignore", detached: true }); supervisor.unref(); };
const cleanup = () => { try { helper("stop"); } catch { /* 이미 꺼짐 */ } updates.close(); };
process.on("exit", cleanup);

async function say(text) {
  const r = await fetch(`${base}/api/helper/chat`, { method: "POST", headers: web, body: JSON.stringify({ text }) });
  const body = await r.json();
  if (!r.ok) throw new Error(`보내기 실패 ${r.status}: ${body.error}`);
  return body.jobId;
}
async function answerOf(jobId, ms = 60_000) {
  const events = []; let from = 0; const end = Date.now() + ms;
  while (Date.now() < end) {
    const r = await fetch(`${base}/api/helper/jobs/${jobId}?from=${from}`, { headers: web });
    if (!r.ok) return { events, finished: true, lost: r.status };
    const body = await r.json(); events.push(...body.events); from = body.next;
    if (body.finished) return { events, finished: true };
  }
  return { events, finished: false };
}

try {
  // 1. 켜기 → 연결됨 → 답
  startHelper();
  const first = await until("connected", 40_000, "1. 켜지면 연결됨");
  must(first.status.online && first.status.version === currentVersion, `화면에 연결 앱 버전 ${currentVersion}이 보인다`);
  must(run().background === true && run().child > 0, "뒤에서 도는 감시자와 자식이 run.json에 적혀 있다");
  const a1 = await answerOf(await say("안녕"));
  must(a1.events.at(-1)?.type === "done" && /가짜 Claude/.test(a1.events.at(-1).text), "말을 보내면 내 컴퓨터의 Claude Code(가짜)가 답한다");
  must(/이미 켜져 있어요/.test(helper("start")), "또 켜면 새로 켜지 않고 '이미 켜져 있어요'라고 한다");
  must(/켜져 있어요 \(뒤에서\) · 연결됨/.test(helper("status")), "status가 '켜져 있어요 (뒤에서) · 연결됨'을 보인다");

  // 2. 자식이 죽는다 → 감시자가 5초 뒤 다시 켠다 → 화면은 연결됨 그대로이거나 잠깐 다시 연결 중
  const before = run().child;
  process.kill(before, "SIGKILL");
  for (let i = 0; i < 60 && (run().child === before || !run().child); i++) await sleep(500);
  must(run().child && run().child !== before && run().pid === supervisor.pid, "2. 연결 앱이 죽으면 감시자가 자식만 새로 켠다");
  must(/멈췄어요\(코드 1\)/.test(helperLog()), "기록에 '멈췄어요 … 다시 켜요'가 남는다");
  const during = (await status()).link;
  must(during === "connected" || during === "reconnecting", `그사이 화면은 '꺼짐'이 아니다 (${during})`);
  // 다시 켜진 직후에 보낸 말도 새 연결 앱이 바로 맡아야 한다(꺼진 옛 연결 앱을 기다리지 않는다)
  await sleep(4000);
  const t2 = Date.now();
  const a2 = await answerOf(await say("다시 켜진 직후의 말"), 50_000);
  must(a2.events.at(-1)?.type === "done", `다시 켜진 직후에 보낸 말에 답이 온다 (${Math.round((Date.now() - t2) / 1000)}초)`);
  must(!/다른 연결 앱.*맡고 있어요/.test(helperLog()), "새로 켜진 연결 앱이 꺼진 옛것에게 일을 양보하지 않는다");

  // 3. 답하는 중에 죽는다 → 다시 켜지면 화면에 바로 알린다
  writeFileSync(join(fakeDir, "slow"), "");
  const slowJob = await say("오래 걸리는 일");
  await sleep(6000);
  must(JSON.parse(readFileSync(join(home, "inflight.json"), "utf8")).id === slowJob, "맡은 일의 번호를 적어 둔다 (말의 내용은 적지 않는다)");
  must(!/오래 걸리는 일/.test(readFileSync(join(home, "inflight.json"), "utf8")), "적어 둔 것에 말의 내용이 없다");
  const startedAt = Date.now();
  process.kill(run().child, "SIGKILL");
  rmSync(join(fakeDir, "slow"));
  const a3 = await answerOf(slowJob, 90_000);
  const last3 = a3.events.at(-1);
  must(last3?.type === "error" && last3.code === "helper_restarted", `3. 답하다 죽으면 다시 켜진 뒤 화면에 '한 번 더 보내 주세요'가 온다 (${Math.round((Date.now() - startedAt) / 1000)}초 뒤)`);
  await until("connected", 30_000, "3. 그 뒤 다시 연결됨");
  const a3b = await answerOf(await say("다시"));
  must(a3b.events.at(-1)?.type === "done", "다시 보내면 답이 온다");

  // 4. Claude 로그인이 풀린다 → 로그인 필요 → 다시 로그인 → 연결됨
  writeFileSync(join(fakeDir, "signed-out"), "");
  const a4 = await answerOf(await say("로그인이 풀린 뒤의 말"));
  must(a4.events.at(-1)?.type === "error" && a4.events.at(-1).code === "claude_signed_out", "4. 로그인이 풀리면 그 턴은 claude_signed_out으로 끝난다");
  await until("login", 60_000, "4. 화면의 상태가 로그인 필요로 바뀐다");
  rmSync(join(fakeDir, "signed-out"));
  await until("connected", 130_000, "4. 로그인하면 사람이 아무것도 누르지 않아도 연결됨으로 돌아온다");

  // 5. 웹 서버가 꺼졌다 켜진다
  if (process.env.WEB_CMD) {
    // 이 포트의 개발 서버만 끈다 (pgrep이 자기 자신을 잡지 않게 [d]로 적는다)
    for (const pid of execFileSync("bash", ["-c", `pgrep -f "next [d]ev apps/web -p ${port}" || true`], { encoding: "utf8" }).split("\n").filter(Boolean)) { try { process.kill(Number(pid), "SIGKILL"); } catch { /* 이미 꺼짐 */ } }
    for (const pid of execFileSync("bash", ["-c", `pgrep -f "[n]ext-server" || true`], { encoding: "utf8" }).split("\n").filter(Boolean)) { try { if (readFileSync(`/proc/${pid}/environ`, "utf8").includes(`localhost:${port}`)) process.kill(Number(pid), "SIGKILL"); } catch { /* 이미 꺼짐 */ } }
    await sleep(12_000);
    must(/닿지 않아요/.test(helperLog()), "5. 서버가 꺼지면 연결 앱은 끄지 않고 '닿지 않아요. 다시 연결하고 있어요'를 적는다");
    must(run().pid === supervisor.pid, "연결 앱은 그대로 켜져 있다");
    spawn("bash", ["-c", `nohup ${process.env.WEB_CMD} >> ${process.env.WEB_LOG ?? "/dev/null"} 2>&1 &`], { stdio: "ignore", detached: true }).unref();
    const back = await until("connected", 150_000, "5. 서버가 다시 켜지면 연결 앱이 스스로 다시 이어 연결됨");
    must(back.seen.includes("reconnecting") || back.seen.includes("server_down"), "그사이 화면은 다시 연결 중(또는 서버 꺼짐)이었다");
    const a5 = await answerOf(await say("서버가 돌아온 뒤"));
    must(a5.events.at(-1)?.type === "done", "서버가 돌아온 뒤에도 답이 온다");
    must(/다시 연결됐어요/.test(helperLog()), "기록에 '다시 연결됐어요'가 남는다");
  } else log("건너뜀: 5. 서버 껐다 켜기 (WEB_CMD 없음)");

  // 6. 새 버전 → 업데이트 중 → 새 버전으로 연결됨
  if (process.env.SKIP_UPDATE !== "1") {
    const next = currentVersion.replace(/(\d+)$/, (n) => String(Number(n) + 1));
    const src = join(work, "next"); copyApp(join(src, "r-main"));
    const pkg = JSON.parse(readFileSync(join(src, "r-main", "package.json"), "utf8")); pkg.version = next;
    writeFileSync(join(src, "r-main", "package.json"), JSON.stringify(pkg, null, 2));
    execFileSync("tar", ["-czf", join(src, "pkg.tar.gz"), "-C", src, "r-main"]);
    tarball = join(src, "pkg.tar.gz"); offered = next;
    // 확인 주기(6시간)를 기다리지 않게, 켜진 지 1분 뒤의 첫 확인에 걸리도록 다시 켠다
    helper("stop"); await sleep(1500); startHelper();
    await until("connected", 40_000, "6. (다시 켠 뒤 연결됨)");
    // 바꾸고 다시 켜지는 데 1초 남짓이라 '업데이트 중'은 화면에 스치듯 보이거나 보이지 않는다. 본 상태를 모두 적는다
    const seen = [];
    for (let i = 0; i < 400; i++) { const s = await status(); if (seen.at(-1) !== s.link) seen.push(s.link); if (s.version === next && s.link === "connected") break; await sleep(300); }
    log(`6. 새 버전으로 바뀌는 동안 화면의 상태: ${seen.join(" → ")}`);
    must(!seen.includes("off") && !seen.includes("login"), "그사이 화면에 꺼짐이나 로그인 필요가 뜨지 않는다");
    must((await status()).version === next, `화면에 보이는 버전이 ${currentVersion} → ${next}로 바뀌었다`);
    must(JSON.parse(readFileSync(join(root, "app", "package.json"), "utf8")).version === next && !existsSync(join(root, "app.old")), "설치 폴더의 앱이 새 버전으로 바뀌었고 옛 폴더는 지워졌다");
    const a6 = await answerOf(await say("새 버전에서"));
    must(a6.events.at(-1)?.type === "done", "새 버전에서도 답이 온다");
  } else log("건너뜀: 6. 새 버전으로 바꾸기 (SKIP_UPDATE=1)");

  // 7. 화면에서 코딩 권한을 켠다: 부탁만으로는 켜지지 않고, 허락 카드에 답해야 켜진다
  const control = (body, headers = web) => fetch(`${base}/api/helper/control`, { method: "POST", headers, body: JSON.stringify(body) });
  must((await control({ do: "wish", kind: "coding_on" }, { "content-type": "application/json", origin: base, authorization: `Bearer ${tokens.access_token}` })).status === 401, "7. 연결 앱의 증표로는 부탁할 수 없다");
  must((await control({ do: "wish", kind: "coding_on" })).ok, "로그인한 화면에서는 부탁할 수 있다");
  let ask = null;
  for (let i = 0; i < 40 && !ask; i++) { ask = (await (await fetch(`${base}/api/helper/asks`, { headers: web })).json()).asks[0]; await sleep(250); }
  must(ask?.kind === "coding", "허락 카드가 뜬다");
  must((await status()).coding !== "on", "허락하기 전에는 켜지지 않는다");
  await fetch(`${base}/api/helper/asks/${ask.id}`, { method: "POST", headers: web, body: JSON.stringify({ answer: "once" }) });
  let coding = null; const asked = Date.now();
  for (let i = 0; i < 40 && coding !== "on"; i++) { coding = (await status()).coding; await sleep(300); }
  must(coding === "on", `허락하면 켜지고 화면에 바로 보인다 (${((Date.now() - asked) / 1000).toFixed(1)}초)`);

  // 8. 화면에서 끄고, 다시 켠다
  const old = run().pid;
  await control({ do: "wish", kind: "stop" });
  await until("off", 15_000, "8. 화면에서 끄면 기다리지 않고 바로 꺼짐");
  for (let i = 0; i < 20; i++) { try { process.kill(old, 0); await sleep(300); } catch { break; } }
  must(/꺼져 있어요/.test(helper("status")), "status가 '꺼져 있어요'를 보인다");
  helper("launch", "--quiet");
  await until("connected", 30_000, "8. 창 없이 켜면(화면의 '켜기'가 하는 일) 다시 연결됨");
  const pid = run().pid; helper("launch", "--quiet");
  must(run().pid === pid, "또 켜도 하나뿐이다");
  must(/껐어요/.test(helper("stop")), "stop으로 끈다");
  log("모두 통과");
} catch (error) {
  console.error(String(error?.message ?? error));
  console.error("── 연결 앱 기록 (끝) ──\n" + helperLog().split("\n").slice(-25).join("\n"));
  process.exitCode = 1;
} finally { cleanup(); process.removeListener("exit", cleanup); }
