import type { CompiledImage } from "./compile-follow";
import type { BoardFlash } from "./firmware-shared";

/**
 * 내려받을 한 파일로 만든다. ESP32 계열은 조각이 넷이라 주소를 알아야 올릴 수 있다: 처음(0x0)부터 이어 붙여
 * "0x0에 올리기" 하나로 끝나게 한다. 빈자리는 지운 플래시와 같은 0xFF다. 다른 보드는 나온 파일 그대로.
 */
export function oneFile(images: CompiledImage[], board: Pick<BoardFlash, "chip"> | null, name: string): { name: string; data: Uint8Array } | null {
  if (!images.length) return null;
  if (!board?.chip.startsWith("esp32") || images.length === 1) { const main = images.at(-1)!; return { name: `${name}${/\.[a-z0-9]+$/i.exec(main.name)?.[0] ?? ".bin"}`, data: main.data }; }
  const data = new Uint8Array(Math.max(...images.map((i) => i.offset + i.data.length))).fill(0xff);
  for (const i of images) data.set(i.data, i.offset);
  return { name: `${name}.bin`, data };
}
