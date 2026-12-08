import { createHash, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isLocal, LAB_ROOT, loadConfig } from "./config";
import { cookieHeader, createAccount, operatorLogin } from "./dalgrak";

// 로컬 서버에서만: 연결 앱(1dyne/dalgrak-helper)이 붙을 시험 계정을 만들고, 브라우저 없이 달그락 로그인까지 끝내 둔다.
// 연결 앱이 브라우저에서 하는 것(OAuth 앱 등록 → 허용 → 토큰 받기)을 같은 주소로 그대로 한다.
// 계정마다 연결 앱의 설정 폴더(DALGRAK_HELPER_HOME)를 하나씩 만들어 그 안에 dalgrak.json을 둔다.
// AI 로그인(ChatGPT나 Claude Code)은 여기서 하지 않는다. 그것은 그 컴퓨터에 이미 되어 있는 것을 연결 앱이 쓴다.
//
//   LAB_APP_PASSWORD=… npx tsx tools/persona-lab/src/helper-local.ts --count 2 --home ~/dalgrak-lab
//
// 만든 것: <home>/acct-1 …, <home>/accounts.json(실험실이 읽는 계정 목록, 0600), 연결 앱을 켜는 명령(화면에 찍음).

const b64 = (buffer: Buffer) => buffer.toString("base64url");

export async function loginHelper(baseUrl: string, cookie: string): Promise<Record<string, unknown>> {
  const meta = await (await fetch(`${baseUrl}/.well-known/oauth-authorization-server`)).json() as { registration_endpoint: string; token_endpoint: string };
  const redirectUri = "http://127.0.0.1:1466/callback";
  // 주소는 서버가 알려 준 것의 경로만 쓰고 같은 서버로 부른다(로컬 서버가 https 주소를 알려 주는 경우가 있다)
  const here = (url: string) => `${baseUrl}${new URL(url).pathname}`;
  const client = await (await fetch(here(meta.registration_endpoint), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "달그락 연결 앱 (실험실)", redirect_uris: [redirectUri], token_endpoint_auth_method: "none" }) })).json() as { client_id: string };
  const verifier = b64(randomBytes(32)); const challenge = b64(createHash("sha256").update(verifier).digest()); const state = b64(randomBytes(16));
  const allow = await fetch(`${baseUrl}/api/oauth/authorize`, { method: "POST", headers: { cookie, origin: baseUrl, "content-type": "application/json" }, body: JSON.stringify({ client_id: client.client_id, redirect_uri: redirectUri, code_challenge: challenge, state, decision: "allow" }) });
  if (!allow.ok) throw new Error(`연결 허용이 안 됐어요(상태 ${allow.status}).`);
  const code = new URL(((await allow.json()) as { redirect: string }).redirect).searchParams.get("code");
  if (!code) throw new Error("허용 뒤에 코드를 받지 못했어요.");
  const tokenEndpoint = here(meta.token_endpoint);
  const tokens = await (await fetch(tokenEndpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id, code, redirect_uri: redirectUri, code_verifier: verifier }) })).json() as { access_token?: string; refresh_token?: string; expires_in?: number };
  if (!tokens.access_token) throw new Error("토큰을 받지 못했어요.");
  return { server: baseUrl, client_id: client.client_id, token_endpoint: tokenEndpoint, access_token: tokens.access_token, refresh_token: tokens.refresh_token ?? null, expires_in: tokens.expires_in ?? 3600, saved_at: new Date().toISOString() };
}

async function main() {
  const argv = process.argv.slice(2);
  const arg = (name: string, fallback: string) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback; };
  const count = Math.max(1, Number(arg("--count", "1")) || 1);
  const home = path.resolve(arg("--home", path.join(LAB_ROOT, "out", "helper-homes")).replace(/^~(?=\/)/, process.env.HOME ?? "~"));
  const config = loadConfig();
  if (!isLocal(config.baseUrl)) throw new Error("이 준비는 로컬 서버에서만 해요. 바깥 서버의 계정은 운영자 화면(/admin)에서 직접 만들고 연결 앱을 브라우저로 로그인해 주세요.");
  const operator = await operatorLogin(config);
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const accounts: Array<{ name: string; cookie: string; usageLog: string }> = [];
  const commands: string[] = [];
  for (let i = 1; i <= count; i++) {
    const account = await createAccount(config, operator, `실험실 연결 앱 ${i}`, false);
    const dir = path.join(home, `acct-${i}`); mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, "dalgrak.json");
    writeFileSync(file, JSON.stringify(await loginHelper(config.baseUrl, cookieHeader(account)), null, 2), { mode: 0o600 }); chmodSync(file, 0o600);
    const usageLog = path.join(dir, "usage.jsonl");
    accounts.push({ name: account.name, cookie: account.cookieValue, usageLog });
    commands.push(`DALGRAK_SERVER=${config.baseUrl} DALGRAK_HELPER_HOME=${dir} DALGRAK_KEYCHAIN=off DALGRAK_WORK_DIR=${path.join(dir, "work")} DALGRAK_CODING=off DALGRAK_COMPILE=off LAB_USAGE_LOG=${usageLog} DALGRAK_CLAUDE_BIN=${path.join(LAB_ROOT, "bin", "claude-usage-shim.mjs")} npx github:1dyne/dalgrak-helper`);
  }
  const list = path.join(home, "accounts.json");
  writeFileSync(list, JSON.stringify(accounts, null, 1), { mode: 0o600 }); chmodSync(list, 0o600);
  console.log(`계정 ${count}개를 만들고 달그락 로그인까지 해 두었어요. 계정 목록: ${list}`);
  console.log("아래 명령을 계정마다 터미널 하나씩에서 켜 주세요(창마다 '준비됐어요'가 떠야 해요):\n");
  for (const command of commands) console.log(`${command}\n`);
  console.log(`그다음: LAB_HELPER_ACCOUNTS_FILE=${list} LAB_APP_PASSWORD=… npx tsx tools/persona-lab/src/batch.ts --paths helper --concurrency ${count} …`);
  console.log("ChatGPT 요금제로 답하게 하려면 위 명령에서 DALGRAK_CLAUDE_BIN과 LAB_USAGE_LOG를 빼고, 처음 켤 때 뜨는 ChatGPT 로그인을 계정 폴더마다 한 번씩 해 주세요. 그 길의 토큰은 재지 못해요.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
