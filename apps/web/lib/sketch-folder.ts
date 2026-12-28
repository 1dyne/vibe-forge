import { makeZip } from "./code-space/zip";

/**
 * 그대로 열리는 스케치 폴더. Arduino는 폴더 이름과 .ino 이름이 같아야 연다.
 * 작업 공간 전체를 zip으로 주었더니 어느 것을 열지 몰랐다. 그 한 대의 폴더 하나만, 번호를 넣어 준다.
 */
export function sketchFolder(files: Array<{ name: string; content: string }>, sketchName: string | null, tag: string): { name: string; zip: Buffer } {
  const clean = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^[^A-Za-z0-9]+|_+$/g, "").slice(0, 50) || "firmware";
  const main = sketchName ? sketchName.replace(/\.ino$/i, "") : null, folder = clean([main ?? "firmware", tag].filter(Boolean).join("_"));
  return { name: folder, zip: makeZip(files.map((f) => ({ path: `${folder}/${main && f.name === `${main}.ino` ? `${folder}.ino` : f.name}`, content: f.content }))) };
}
