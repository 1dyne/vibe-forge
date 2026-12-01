#!/usr/bin/env node
// 검사기 3종(공개 저장소, MIT)의 TypeScript 소스를 packages/ 아래로 그대로 들여온다.
// 들여온 소스는 손으로 고치지 않는다. 고칠 것이 있으면 원래 저장소에 알리고, 고쳐진 커밋을 다시 가져온다.
//
//   node scripts/sync-checkers.mjs                       # packages/checkers.json에 적힌 커밋을 다시 가져온다
//   node scripts/sync-checkers.mjs wiring-lint <commit>  # 한 검사기를 다른 커밋(짧은 id도 됨) 또는 브랜치로 바꾼다
//   node scripts/sync-checkers.mjs <dir> <commit> <owner/repo>   # 새 검사기를 들인다
//
// git 의존성(npm install github:…)은 Docker 빌드에서 깨지기 쉬워 쓰지 않는다. 소스를 복사하고 출처를 적는다.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const manifestPath = path.join(root, "packages", "checkers.json");
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : { checkers: {} };

const [dirArg, refArg, repoArg] = process.argv.slice(2);
const targets = dirArg ? [dirArg] : Object.keys(manifest.checkers);
if (!targets.length) { console.error("usage: sync-checkers.mjs [<dir> <commit-or-branch> [owner/repo]]"); process.exit(1); }

const git = (args, cwd) => execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_LFS_SKIP_SMUDGE: "1" } }).toString().trim();
// 들여오는 것: 라이브러리 소스와 라이선스·문서. 시험(test/)과 예제(examples/)는 원래 저장소에 둔다.
const COPY = ["src", "LICENSE", "README.md", "CONTRACT.md", "THIRD_PARTY_NOTICES.md"];

for (const dir of targets) {
  const entry = manifest.checkers[dir] ?? {};
  const repo = repoArg ?? entry.repo;
  const ref = refArg ?? entry.commit;
  if (!repo || !ref) { console.error(`${dir}: 저장소(owner/repo)와 커밋을 알 수 없어요`); process.exit(1); }
  const tmp = mkdtempSync(path.join(tmpdir(), "sync-checker-"));
  try {
    git(["init", "-q"], tmp);
    git(["remote", "add", "origin", `https://github.com/${repo}.git`], tmp);
    if (/^[0-9a-f]{7,39}$/i.test(ref)) {
      // 짧은 커밋 id는 서버에서 바로 받을 수 없다: 브랜치들을 받아 와서 그 안에서 찾는다
      git(["fetch", "-q", "--depth", "200", "origin", "+refs/heads/*:refs/remotes/origin/*"], tmp);
      git(["checkout", "-q", git(["rev-parse", "--verify", `${ref}^{commit}`], tmp)], tmp);
    } else {
      git(["fetch", "-q", "--depth", "1", "origin", ref], tmp);
      git(["checkout", "-q", "FETCH_HEAD"], tmp);
    }
    const commit = git(["rev-parse", "HEAD"], tmp);
    const upstream = JSON.parse(readFileSync(path.join(tmp, "package.json"), "utf8"));
    const dest = path.join(root, "packages", dir);
    rmSync(dest, { recursive: true, force: true });
    for (const name of COPY) if (existsSync(path.join(tmp, name))) cpSync(path.join(tmp, name), path.join(dest, name), { recursive: true });
    const pkg = {
      name: `@dalgeurak/${dir}`,
      version: upstream.version,
      private: true,
      type: "module",
      license: upstream.license,
      description: `${upstream.name} ${upstream.version} — vendored from github.com/${repo}@${commit.slice(0, 7)} (see SOURCE.json). Do not edit by hand.`,
      exports: "./src/index.ts",
      sideEffects: false
    };
    writeFileSync(path.join(dest, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
    const source = { repo: `https://github.com/${repo}`, ref, commit, upstreamName: upstream.name, upstreamVersion: upstream.version, license: upstream.license, copied: COPY.filter((n) => existsSync(path.join(tmp, n))), syncedAt: new Date().toISOString().slice(0, 10) };
    writeFileSync(path.join(dest, "SOURCE.json"), JSON.stringify(source, null, 2) + "\n");
    manifest.checkers[dir] = { repo, commit, upstreamName: upstream.name, version: upstream.version };
    console.log(`${dir}: ${repo}@${commit.slice(0, 7)} (${upstream.name} ${upstream.version})`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
