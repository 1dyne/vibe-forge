import { classifyLine, type FirmwareNotes } from "./firmware-notes";
import { expectPattern } from "./firmware-shared";

// 올린 뒤 "정말 켜졌나"를 보드의 말로 확인한다. 브라우저의 시리얼 포트만 쓰고, 화면은 모른다(테스트가 가짜 포트로 돌린다).
//
// 올리기가 끝났다는 것은 파일이 건너갔다는 뜻일 뿐이다. 사람은 "올라가긴 한 건지" 알 수 없었다.
// 그래서 보드를 한 번 껐다 켜고, 켜질 때 찍는 줄을 설명서(firmwareNotes)와 맞춰 본다.
// 답이 없으면 없다고 그대로 말한다. 확인된 척하지 않는다.

/** seen 확인됨 · old 다른 버전이 돈다 · other 다른 한 대의 번호다 · fault 고장 신호 · download 올리기 대기에 멈춤 · spoke 줄은 나왔지만 설명서에 없다 · silent 답이 없다 · port 포트를 다시 골라야 한다 */
export type BootState = "seen" | "old" | "other" | "fault" | "download" | "spoke" | "silent" | "port";
export type BootVerdict = { state: BootState; line: string | null; version: string | null; /** 고장 신호의 뜻과 할 일(설명서의 말) */ note?: string };
export type BootExpect = { notes?: FirmwareNotes; /** 올린 버전 */ version: string | null; /** 같은 장치 여러 대일 때 이 한 대 */ instance?: string | null; instances?: string[] };

const VERSION = /(?:\b(?:fw|firmware|version|ver)\s*[=:]?\s*|\bv)(\d+\.\d+(?:\.\d+)?[\w-]*)/i;
// 칩이 켜지며 스스로 찍는 줄. 우리 코드가 돈다는 증거가 아니다
const ROM = /^(ets |ESP-ROM|Build:|rst:|SPIWP|mode:|load:|entry |configsip|clk_drv|Saved PC|\[\s*\d+\]\[[EWIDV]\])/i;
const DOWNLOAD = /waiting for download/i;

/** 받은 줄들로 판정한다. 아직 모르면 null (더 기다린다) */
export function judgeBoot(lines: string[], expect: BootExpect): BootVerdict | null {
  let plain: string | null = null, normal: string | null = null;
  for (const line of lines) {
    if (DOWNLOAD.test(line)) return { state: "download", line, version: null };
    if (!line.trim() || ROM.test(line.trim())) continue;
    const known = classifyLine(expect.notes, line, expectPattern);
    // 고장 신호는 버전이 맞아도 먼저 말한다. 켜졌다고만 하면 사람은 다 된 줄 안다
    if (known?.kind === "fault") return { state: "fault", line, version: VERSION.exec(line)?.[1] ?? null, note: [known.meaning, known.next].filter(Boolean).join(" ") };
    const unit = /\bunit\s*=\s*([\w-]+)/i.exec(line)?.[1];
    if (unit && expect.instance && unit !== expect.instance && expect.instances?.includes(unit)) return { state: "other", line, version: null };
    const version = VERSION.exec(line)?.[1] ?? null;
    if (version && expect.version) return { state: version === expect.version ? "seen" : "old", line, version };
    if (known?.kind === "normal") normal ??= line; else plain ??= line;
  }
  return normal ? { state: "seen", line: normal, version: null } : plain ? { state: "spoke", line: plain, version: null } : null;
}

/** 확인에 쓰는 포트의 부분. 브라우저의 SerialPort */
export type BootPort = {
  open(o: { baudRate: number }): Promise<void>; close(): Promise<void>; readable: ReadableStream<Uint8Array> | null;
  setSignals?(s: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>; getInfo?(): { usbVendorId?: number; usbProductId?: number };
};
export type BootTiming = { /** 모두 합쳐 기다리는 시간 */ total: number; /** 버전 없는 정상 줄을 본 뒤 버전 줄을 더 기다리는 시간 */ settle: number; /** 포트를 다시 찾는 간격 */ retry: number };
const TIMING: BootTiming = { total: 14_000, settle: 2_500, retry: 400 };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * 보드를 껐다 켜고(칩의 리셋 신호) 켜질 때의 줄을 읽는다.
 * USB가 칩에 바로 붙은 보드(S3·C3)는 리셋하면 USB가 잠깐 사라졌다 새로 잡힌다: 읽기가 끊기면 실패로 보지 않고,
 * 허락받은 포트 가운데 같은 보드를 다시 찾아 이어 읽는다. 다시 찾은 뒤에는 또 리셋하지 않는다(끝없이 돌지 않게).
 */
export async function checkBoot(first: BootPort, options: BootExpect & { baud: number; onLine?: (line: string) => void; /** 지금 꽂혀 있고 허락받은 포트들 */ ports: () => Promise<BootPort[]>; timing?: Partial<BootTiming>; /** 그만 읽는다 */ stop?: () => boolean }): Promise<BootVerdict & { port: BootPort | null }> {
  const time = { ...TIMING, ...options.timing }, until = Date.now() + time.total, lines: string[] = [], want = first.getInfo?.();
  let port: BootPort = first, pulsed = false, opened = false, soft: number | null = null;
  const verdict = () => judgeBoot(lines, options);
  /** 버전까지 본 것처럼 더 볼 것이 없는가 */
  const settled = () => { const v = verdict(); if (!v) return false; if (v.version || ["fault", "other", "download", "old"].includes(v.state)) return true; soft ??= Date.now(); return v.state === "seen" && Date.now() - soft >= time.settle; };
  const over = () => Date.now() >= until || !!options.stop?.() || settled();
  while (!over()) {
    try { await port.open({ baudRate: options.baud }); }
    catch {
      await sleep(time.retry);
      // 새로 잡힌 포트를 찾는다. 다른 보드도 꽂혀 있을 수 있어 제조사·제품 번호가 같은 것만, 하나로 가려질 때만 쓴다
      const now = await options.ports().catch(() => [] as BootPort[]), same = now.filter((p) => { const i = p.getInfo?.(); return i?.usbVendorId === want?.usbVendorId && i?.usbProductId === want?.usbProductId; });
      if (!now.includes(port) && same.length === 1) port = same[0];
      continue;
    }
    opened = true;
    if (!pulsed) {
      pulsed = true;
      // 리셋만 한다. 두 신호가 같은 값으로 끝나야 올리기 대기로 들어가지 않는다
      try { await port.setSignals?.({ dataTerminalReady: false, requestToSend: true }); await sleep(120); await port.setSignals?.({ dataTerminalReady: true, requestToSend: true }); } catch { /* 리셋하며 USB가 끊긴 것일 수 있다. 아래에서 이어 읽는다 */ }
    }
    const reader = port.readable?.getReader(), decoder = new TextDecoder();
    let buffer = "";
    if (reader) {
      let ended = false;
      const pump = (async () => { try { for (;;) { const { value, done } = await reader.read(); if (done) break; buffer += decoder.decode(value, { stream: true }); const parts = buffer.split(/\r?\n/); buffer = (parts.pop() ?? "").slice(-2000); for (const l of parts) { const line = l.replace(/[^\t\x20-\x7e\u00a0-\uffff]/g, "").trim(); if (line) { lines.push(line); options.onLine?.(line); } } } } catch { /* 끊김: 포트를 다시 찾는다 */ } ended = true; })();
      while (!ended && !over()) await sleep(Math.min(100, time.retry));
      await reader.cancel().catch(() => {}); await pump; try { reader.releaseLock(); } catch { /* 이미 풀렸다 */ }
    }
    await port.close().catch(() => {});
    if (!over()) await sleep(time.retry);
  }
  const v = verdict();
  return { ...(v ?? { state: opened ? "silent" : "port", line: null, version: null }), port: opened ? port : null };
}
