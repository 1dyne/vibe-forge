// 브라우저에서만 도는 부분: Web Serial로 보드에 펌웨어를 올리고(esptool-js, Apache-2.0),
// 올린 뒤 같은 포트로 시리얼 줄을 읽는다. 서버 코드에서 가져다 쓰지 않는다.
//
// 테스트: 실물 보드가 없는 환경에서는 Playwright가 navigator.serial을 가짜로 세우고,
// window.__dalgrakFlasher 자리에 가짜 올리기 함수를 넣어 화면 흐름만 돌린다. 이 자리가
// 비어 있으면(실사용) 언제나 esptool-js로 올린다. 실제 esptool 통신은 실물 확인 목록에 있다.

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
export type Flasher = (port: WebSerialPort, parts: FlashPart[], hooks: { progress: (p: FlashProgress) => void; log: (line: string) => void }) => Promise<{ chip: string }>;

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
export async function pickPort(): Promise<WebSerialPort | null> {
  const api = serialApi();
  if (!api) return null;
  // 앞서 허락해 둔 보드가 하나뿐이면 묻지 않고 그 보드를 쓴다
  try { const known = await (api as unknown as { getPorts?: () => Promise<WebSerialPort[]> }).getPorts?.(); if (known?.length === 1) return known[0]; } catch { /* 고르는 창으로 간다 */ }
  try { return await api.requestPort(); } catch { return null; }
}

const esptoolFlasher: Flasher = async (port, parts, hooks) => {
  const { ESPLoader, Transport } = await import("esptool-js");
  const transport = new Transport(port as never, false);
  const terminal = { clean: () => {}, write: (d: string) => hooks.log(d), writeLine: (d: string) => hooks.log(d) };
  const loader = new ESPLoader({ transport, baudrate: 460800, romBaudrate: 115200, terminal });
  try {
    const chip = await loader.main();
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

export function flasher(): Flasher {
  const fake = typeof window !== "undefined" ? (window as unknown as { __dalgrakFlasher?: Flasher }).__dalgrakFlasher : undefined;
  return fake ?? esptoolFlasher;
}

export const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export type SerialSession = { close: () => Promise<void>; send: (line: string) => Promise<void> };

/** 포트를 열고 줄 단위로 읽는다. send로 한 줄을 보낼 수 있다(펌웨어 명령, 예: "log 2"). close로 닫는다 */
export async function readLines(port: WebSerialPort, baud: number, onLine: (line: string) => void, onEnd: (error: string | null) => void): Promise<SerialSession> {
  await port.open({ baudRate: baud });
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
  return {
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
    }
  };
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data as unknown as ArrayBuffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
