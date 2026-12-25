import { crc32 } from "node:zlib";
import { HELPER_INSTALL, SETUP_MAC_NAME } from "./helper-setup";

// 맥 설치 파일을 만든다. 서버에서만 쓴다(화면 쪽 묶음에 node:zlib이 들어가지 않게 lib/helper-setup.ts와 나눴다).

/** 맥 설치 파일. 한 줄 설치를 대신 쳐 준다. 안의 글은 영어뿐이다 */
export const setupCommand = (): string => ["#!/bin/bash", HELPER_INSTALL.mac, 'echo; read -n 1 -s -r -p "Press any key to close this window."', ""].join("\n");

/**
 * 파일 하나를 담은 ZIP(압축하지 않고 담기만 한다). 맥은 내려받은 파일에 실행 권한이 없어 두 번 눌러도 열리지 않는다.
 * ZIP 안에 실행 권한(0755)을 적어 두면 풀 때 그대로 살아난다.
 */
export function zipOne(name: string, content: string, mode = 0o755): Uint8Array {
  const file = Buffer.from(name, "utf8"); const data = Buffer.from(content, "utf8"); const sum = crc32(data);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8); local.writeUInt16LE(0, 10); local.writeUInt16LE(0x21, 12);
  local.writeUInt32LE(sum, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(file.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE((3 << 8) | 20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(0, 10); central.writeUInt16LE(0, 12); central.writeUInt16LE(0x21, 14);
  central.writeUInt32LE(sum, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(file.length, 28);
  // 유닉스 권한: 일반 파일(0100000) + mode
  central.writeUInt32LE(((0o100000 | mode) << 16) >>> 0, 38); central.writeUInt32LE(0, 42);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(central.length + file.length, 12); end.writeUInt32LE(local.length + file.length + data.length, 16);
  return new Uint8Array(Buffer.concat([local, file, data, central, file, end]));
}
export const setupCommandZip = (): Uint8Array => zipOne(SETUP_MAC_NAME, setupCommand());
