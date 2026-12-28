// 브라우저에서만 도는 부분: Web Serial로 보드에 펌웨어를 올리고(esptool-js, Apache-2.0),
// 올린 뒤 같은 포트로 시리얼 줄을 읽는다. 서버 코드에서 가져다 쓰지 않는다.
//
// 테스트: 실물 보드가 없는 환경에서는 Playwright가 navigator.serial을 가짜로 세우고,
// window.__dalgrakFlasher 자리에 가짜 올리기 함수를 넣어 화면 흐름만 돌린다. 이 자리가
// 비어 있으면(실사용) 언제나 esptool-js로 올린다. 실제 esptool 통신은 실물 확인 목록에 있다.

import { uploadTrouble } from "./upload-trouble";

/** 브라우저의 Web Serial 포트에서 이 화면이 쓰는 부분만 */
export type WebSerialPort = {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable?: WritableStream<Uint8Array> | null;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
};
type SerialApi = { requestPort(options?: { filters?: Array<{ usbVendorId: number }> }): Promise<WebSerialPort> };

export type FlashPart = { name: string; offset: number; data: Uint8Array };
export type FlashProgress = { part: number; parts: number; percent: number };
export type Flasher = (port: WebSerialPort, parts: FlashPart[], hooks: { progress: (p: FlashProgress) => void; log: (line: string) => void; /** 이 파일이 맞는 칩(lib/firmware-shared.ts의 chip). 다른 칩이면 쓰기 전에 멈춘다 */ expectChip?: string }) => Promise<{ chip: string }>;

/** 칩 이름 비교: 'ESP32-S3'와 'esp32s3'는 같다. 기대하는 칩을 모르면 막지 않는다 */
export const chipMatches = (expected: string | null | undefined, found: string): boolean => {
  const plain = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
  return !expected || !plain(expected).startsWith("esp32") || plain(expected) === plain(found);
};
export const wrongChip = (expected: string, found: string) => new Error(`wrong chip: expected ${expected}, found ${found}`);

export function serialApi(): SerialApi | null {
  if (typeof navigator === "undefined") return null;
  return (navigator as unknown as { serial?: SerialApi }).serial ?? null;
}

export function isMobile(): boolean {
  if (typeof navigator === "undefined") return false;
  const data = (navigator as unknown as { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (data && typeof data.mobile === "boolean") return data.mobile;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

/** 브라우저가 띄우는 포트 선택 창. 사람이 고르지 않고 닫으면 null */
export async function pickPort({ ask = false }: { /** 장치가 여럿이면 늘 고르게 한다: 앞서 쓴 보드에 조용히 올리면 다른 보드의 코드가 들어간다 */ ask?: boolean } = {}): Promise<WebSerialPort | null> {
  const api = serialApi();
  if (!api) return null;
  // 앞서 허락해 둔 보드가 하나뿐이면 묻지 않고 그 보드를 쓴다
  if (!ask) try { const known = await (api as unknown as { getPorts?: () => Promise<WebSerialPort[]> }).getPorts?.(); if (known?.length === 1) return known[0]; } catch { /* 고르는 창으로 간다 */ }
  try { return await api.requestPort(); } catch { return null; }
}

const esptoolFlasher: Flasher = async (port, parts, hooks) => {
  const { ESPLoader, Transport } = await import("esptool-js");
  const transport = new Transport(port as never, false);
  const terminal = { clean: () => {}, write: (d: string) => hooks.log(d), writeLine: (d: string) => hooks.log(d) };
  const loader = new ESPLoader({ transport, baudrate: 460800, romBaudrate: 115200, terminal });
  try {
    const chip = await loader.main();
    // 수신기 코드를 포드에 올리는 일이 없게, 한 바이트도 쓰기 전에 꽂힌 보드의 칩을 본다
    const found = (loader.chip as { CHIP_NAME?: string } | undefined)?.CHIP_NAME ?? "";
    if (found && hooks.expectChip && !chipMatches(hooks.expectChip, found)) { await loader.after("hard_reset").catch(() => {}); throw wrongChip(hooks.expectChip, found); }
    await loader.writeFlash({
      fileArray: parts.map((p) => ({ data: p.data, address: p.offset })),
      flashMode: "keep", flashFreq: "keep", flashSize: "keep", eraseAll: false, compress: true,
      reportProgress: (index, written, total) => hooks.progress({ part: index + 1, parts: parts.length, percent: total ? Math.round((written / total) * 100) : 0 })
    });
    await loader.after("hard_reset");
    return { chip };
  } finally {
    await transport.disconnect().catch(() => {});
  }
};

// ─── 포트는 한 번에 한 곳만 연다 ─────────────────────────────────────
// 이 화면의 시리얼 창이나 보정 카드가 같은 포트를 열어 둔 채 올리기를 누르면 "Failed to open serial port"가 난다.
// 그래서 연 자리를 적어 두고, 올리거나 다시 열기 전에 이 화면의 것은 스스로 닫고 연결 앱에게는 비켜 달라고 한다.
const held = new Map<WebSerialPort, () => Promise<void>>();
/** 이 화면이 연 포트를 닫는다 */
export async function releasePort(port: WebSerialPort): Promise<void> { const close = held.get(port); held.delete(port); await close?.().catch(() => {}); }
/** 이 컴퓨터의 연결 앱에게 포트를 놓아 달라고 한다. 연결 앱이 없으면 기다리지 않는다 */
async function askHelperRelease(): Promise<void> {
  const r = await fetch("/api/helper/port", { method: "POST" }).catch(() => null);
  const j = r?.ok ? await r.json().catch(() => null) : null;
  if (j?.helper) await new Promise((done) => setTimeout(done, 1200));
}
const canNotOpen = (error: unknown) => uploadTrouble(error).kind === "port_busy";

/** 올린다. 포트를 연 곳이 있으면 비우고, 그래도 못 열면 한 번만 더 해 본다(막 닫힌 포트는 잠깐 뒤에 열린다) */
export const flasher = (): Flasher => async (port, parts, hooks) => {
  const fake = typeof window !== "undefined" ? (window as unknown as { __dalgrakFlasher?: Flasher }).__dalgrakFlasher : undefined;
  const run = fake ?? esptoolFlasher;
  await releasePort(port);
  await askHelperRelease();
  try { return await run(port, parts, hooks); }
  catch (error) {
    if (!canNotOpen(error)) throw error;
    await port.close().catch(() => {});
    await new Promise((done) => setTimeout(done, 1000));
    return run(port, parts, hooks);
  }
};

export { fromBase64 } from "./base64";

export type SerialSession = { close: () => Promise<void>; send: (line: string) => Promise<void> };

/** 포트를 열고 줄 단위로 읽는다. send로 한 줄을 보낼 수 있다(펌웨어 명령, 예: "log 2"). close로 닫는다 */
export async function readLines(port: WebSerialPort, baud: number, onLine: (line: string) => void, onEnd: (error: string | null) => void): Promise<SerialSession> {
  await releasePort(port);
  try { await port.open({ baudRate: baud }); }
  catch (error) { if (!canNotOpen(error)) throw error; await askHelperRelease(); await port.open({ baudRate: baud }); }
  const reader = port.readable!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let stopped = false;
  (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split(/\r?\n/);
        buffer = parts.pop() ?? "";
        for (const line of parts) if (line.trim()) onLine(line.replace(/\r/g, ""));
        if (buffer.length > 2000) { onLine(buffer); buffer = ""; }
      }
      onEnd(null);
    } catch (error) {
      onEnd(stopped ? null : error instanceof Error ? error.message : "읽기가 끊겼어요");
    }
  })();
  const encoder = new TextEncoder();
  const session: SerialSession = {
    send: async (line: string) => {
      if (!port.writable) throw new Error("이 포트는 보낼 수 없어요");
      const writer = port.writable.getWriter();
      try { await writer.write(encoder.encode(`${line}\n`)); } finally { writer.releaseLock(); }
    },
    close: async () => {
      stopped = true;
      await reader.cancel().catch(() => {});
      reader.releaseLock();
      await port.close().catch(() => {});
      if (held.get(port) === session.close) held.delete(port);
    }
  };
  held.set(port, session.close);
  return session;
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data as unknown as ArrayBuffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
