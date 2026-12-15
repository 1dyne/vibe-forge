// 연결 앱은 Node.js가 있어야 켜진다. 처음인 사람이 nodejs.org에서 어느 단추를 눌러야 할지 헤매지 않게,
// 달그락이 지금의 LTS 설치 파일 주소를 골라 바로 내려받게 한다. 파일은 nodejs.org가 내주고, 달그락은 주소만 고른다.

export type InstallerOs = "mac" | "windows";
type Release = { version?: unknown; lts?: unknown; files?: unknown };

const DIST = "https://nodejs.org/dist";
/** 목록을 읽지 못했을 때 보내는 곳(사람이 직접 고르는 공식 내려받기 화면) */
export const NODE_DOWNLOAD_PAGE = "https://nodejs.org/ko/download";
const NEEDS: Record<InstallerOs, string> = { mac: "osx-x64-pkg", windows: "win-x64-msi" };

export const installerOs = (value: string | null): InstallerOs | null => value === "mac" || value === "windows" ? value : null;

/** 공개 목록(index.json, 최신이 먼저)에서 가장 새 LTS의 설치 파일 주소. 없으면 null */
export function pickInstaller(releases: unknown, os: InstallerOs): string | null {
  if (!Array.isArray(releases)) return null;
  const hit = (releases as Release[]).find((r) => !!r && !!r.lts && typeof r.version === "string" && /^v\d+\.\d+\.\d+$/.test(r.version) && Array.isArray(r.files) && r.files.includes(NEEDS[os]));
  if (!hit) return null;
  const v = hit.version as string;
  // 맥 .pkg는 인텔·애플 실리콘 공용이다. 윈도우는 x64 .msi(ARM 윈도우에서도 돌아간다).
  return os === "mac" ? `${DIST}/${v}/node-${v}.pkg` : `${DIST}/${v}/node-${v}-x64.msi`;
}

let cache: { at: number; releases: unknown } | null = null;
const KEEP_MS = 6 * 60 * 60 * 1000;

export async function installerUrl(os: InstallerOs, now = Date.now()): Promise<string> {
  if (!cache || now - cache.at > KEEP_MS) {
    try {
      const response = await fetch(`${DIST}/index.json`, { signal: AbortSignal.timeout(5000) });
      if (response.ok) cache = { at: now, releases: await response.json() };
    } catch { /* 아래에서 옛 목록이나 공식 화면으로 보낸다 */ }
  }
  return pickInstaller(cache?.releases, os) ?? NODE_DOWNLOAD_PAGE;
}
