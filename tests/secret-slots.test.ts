import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { SECRET_SLOTS, SlotError, checkSecret, espChecksum, fillSlots, findSlots, isSecretsFile, maskSecretLiterals, parseEspImage, secretsHeader, stripSketchSecrets } from "../apps/web/lib/device/secret-slots";
import { esp32Example } from "../apps/web/lib/device/examples";
import { sketchFromSpace } from "../apps/web/lib/code-space/compile";
import { emptySpace, writeFile } from "../apps/web/lib/code-space/ops";

// 올릴 때만 채우는 비밀 값: 소스와 컴파일된 펌웨어에는 빈자리만 있고, 값은 브라우저가 올리기 직전에 써 넣는다.

const enc = (t: string) => new TextEncoder().encode(t);
const has = (hay: Uint8Array, needle: string) => Buffer.from(hay).includes(Buffer.from(needle));
/** 헤더가 선언하는 빈자리 글(컴파일러가 .rodata에 그대로 넣는 바이트) */
const blanks = () => [...secretsHeader().matchAll(/dgk_slot_(\w+)\[(\d+)\][^=]*= "([^"]+)";/g)].map((m) => ({ id: m[1], size: Number(m[2]), text: m[3] }));

/** ESP32 앱 이미지를 흉내 낸다: 머리 24바이트, 조각들, 16바이트 경계의 검사 값, (있으면) SHA-256 */
function espImage(segments: Uint8Array[], hashed = true): Uint8Array {
  const head = new Uint8Array(24); head[0] = 0xe9; head[1] = segments.length; head[23] = hashed ? 1 : 0;
  const parts: Uint8Array[] = [head];
  let sum = 0xef, at = 24;
  for (const [i, data] of segments.entries()) {
    const h = new Uint8Array(8); new DataView(h.buffer).setUint32(0, 0x3f400020 + i * 0x10000, true); new DataView(h.buffer).setUint32(4, data.length, true);
    parts.push(h, data); at += 8 + data.length;
    for (const b of data) sum ^= b;
  }
  const pad = new Uint8Array(16 - (at % 16)); pad[pad.length - 1] = sum;
  parts.push(pad);
  const body = Buffer.concat(parts);
  return new Uint8Array(hashed ? Buffer.concat([body, createHash("sha256").update(body).digest()]) : body);
}
/** 부트로더가 켤 때 하는 확인을 따로 다시 한다 */
function boots(image: Uint8Array): boolean {
  const p = parseEspImage(image);
  if (!p || espChecksum(image, p) !== image[p.checksumAt]) return false;
  return p.hashAt === null || Buffer.from(image.slice(p.hashAt, p.hashAt + 32)).equals(createHash("sha256").update(image.slice(0, p.hashAt)).digest());
}
/** 빈자리 세 개가 든 .rodata 조각 */
function rodata(): Uint8Array {
  const chunks: Uint8Array[] = [enc("hello world\0")];
  for (const b of blanks()) { const slot = new Uint8Array(b.size); slot.set(enc(b.text)); chunks.push(slot, enc("between\0")); }
  return new Uint8Array(Buffer.concat(chunks));
}
const code = () => new Uint8Array(4096).map((_, i) => (i * 37) & 0xff);

describe("올릴 때만 채우는 비밀 값", () => {
  it("헤더에는 값이 없고, 빈자리는 정해진 길이를 꼭 채운다", () => {
    const header = secretsHeader();
    expect(blanks().map((b) => b.id)).toEqual(SECRET_SLOTS.map((s) => s.id));
    for (const b of blanks()) expect(b.text.length).toBe(b.size - 1);
    // 컴파일러가 자리표시의 글자를 미리 계산하지 못하게 volatile로 둔다
    expect(header).toContain("static const volatile char dgk_slot_wifi_pass[80]");
    for (const name of ["dgkWifiSsid()", "dgkWifiPass()", "dgkDeviceKey()"]) expect(header).toContain(name);
    expect(header).not.toMatch(/dgk_[A-Za-z0-9]{20,}/);
  });

  it("예제 펌웨어는 값을 코드에 두지 않고 빈자리에서 읽는다", () => {
    const ino = esp32Example("https://dalgrak.app", null);
    expect(ino).toContain('#include "dalgrak_secrets.h"');
    expect(ino).toContain("WIFI_PASS = dgkWifiPass()");
    expect(ino).not.toMatch(/const char\*\s+(WIFI_SSID|WIFI_PASS|DEVICE_KEY)/);
  });

  it("브라우저에서 값을 써 넣으면 그 자리만 바뀌고, 켜질 때의 확인(검사 값·SHA-256)을 지난다", async () => {
    const image = espImage([code(), rodata(), code()]);
    expect(boots(image)).toBe(true);
    expect(findSlots(image).map((s) => s.id)).toEqual(["wifi_ssid", "wifi_pass", "device_key"]);
    const values = { wifi_ssid: "우리집 5G", wifi_pass: "p@ss word!123", device_key: "dgk_" + "a".repeat(43) };
    const before = image.slice();
    const { image: out, filled } = await fillSlots(image, values);
    expect(filled).toEqual(["wifi_ssid", "wifi_pass", "device_key"]);
    expect(image).toEqual(before);                       // 받은 묶음은 그대로다
    expect(out.length).toBe(image.length);
    expect(boots(out)).toBe(true);
    for (const v of Object.values(values)) { expect(has(out, v + "\0")).toBe(true); expect(has(image, v)).toBe(false); }
    expect(has(out, "@@DGK_SLOT:")).toBe(false);
    expect(findSlots(out)).toEqual([]);
    // 빈자리 밖의 바이트는 검사 값과 SHA-256 말고는 하나도 바뀌지 않았다
    const p = parseEspImage(image)!;
    const slotBytes = SECRET_SLOTS.reduce((n, s) => n + s.size, 0);
    let changed = 0; for (let i = 0; i < p.checksumAt; i++) if (image[i] !== out[i]) changed += 1;
    expect(changed).toBeLessThanOrEqual(slotBytes);
    expect(has(out, "hello world\0")).toBe(true); expect(has(out, "between\0")).toBe(true);
  });

  it("비워 둔 자리는 0으로 비우고, SHA-256이 없는 이미지와 같은 자리가 여러 번 있는 이미지도 된다", async () => {
    const plain = espImage([rodata(), rodata()], false);
    const { image: out, filled } = await fillSlots(plain, { wifi_ssid: "home" });
    expect(filled).toEqual(["wifi_ssid"]);
    expect(boots(out)).toBe(true);
    expect(has(out, "@@DGK_SLOT:")).toBe(false);
    expect(Buffer.from(out).toString("latin1").split("home\0").length - 1).toBe(2);
  });

  it("넣을 수 없으면 반쯤 고친 펌웨어를 내지 않고 이유를 말한다", async () => {
    const image = espImage([rodata()]);
    await expect(fillSlots(image, { wifi_pass: "x".repeat(64) })).rejects.toThrow(/63자/);
    await expect(fillSlots(image, { wifi_ssid: "가".repeat(11) })).rejects.toThrow(/32바이트/);
    await expect(fillSlots(image, { device_key: "sk-not-a-device-key" })).rejects.toThrow(/dgk_/);
    const broken = image.slice(); broken[40] ^= 0xff;
    await expect(fillSlots(broken, {})).rejects.toBeInstanceOf(SlotError);
    await expect(fillSlots(enc("not an image at all, just text @@DGK_SLOT:wifi_ssid:"), {})).rejects.toBeInstanceOf(SlotError);
    // 빈자리가 조각 밖(이미지 뒤에 덧붙은 곳)에 있으면 넣지 않는다
    const b = blanks()[0]; const tail = new Uint8Array(b.size); tail.set(enc(b.text));
    await expect(fillSlots(new Uint8Array(Buffer.concat([espImage([code()]), tail])), { wifi_ssid: "home" })).rejects.toThrow(/알 수 없는 곳/);
    expect(checkSecret(SECRET_SLOTS[1], "ok-password")).toBeNull();
  });

  it("secrets.h에 직접 적은 값은 컴파일하는 곳으로 가지 않는다", () => {
    expect(isSecretsFile("firmware/secrets.h")).toBe(true); expect(isSecretsFile("arduino_secrets.h")).toBe(true);
    expect(isSecretsFile("secrets.example.h")).toBe(false); expect(isSecretsFile("firmware/my_secrets_reader.cpp")).toBe(false);
    const real = '#pragma once\n#include "other.h"\n#define WIFI_SSID "MyHome"\n#define WIFI_PASS "hunter2-real"\nconst char* KEY = "dgk_realrealrealrealrealreal";\n';
    const masked = maskSecretLiterals(real);
    expect(masked).toBe('#pragma once\n#include "other.h"\n#define WIFI_SSID ""\n#define WIFI_PASS ""\nconst char* KEY = "";\n');

    const space = emptySpace();
    writeFile(space, "firmware/node.ino", '#include "secrets.h"\n#include "dalgrak_secrets.h"\nvoid setup(){}\nvoid loop(){}\n', "ai");
    writeFile(space, "firmware/secrets.h", real, "person");
    const sketch = sketchFromSpace(space)!;
    const sent = JSON.stringify(sketch.files);
    expect(sent).not.toContain("hunter2-real"); expect(sent).not.toContain("MyHome"); expect(sent).not.toContain("dgk_realreal");
    expect(sketch.masked).toEqual(["secrets.h"]);
    expect(sketch.files.find((f) => f.name === "dalgrak_secrets.h")!.content).toBe(secretsHeader());
    // 작업 공간의 파일은 그대로다(사람이 적은 것을 지우지 않는다)
    expect(space.files.find((f) => f.path === "firmware/secrets.h")!.content).toBe(real);

    // 예시 파일이 있으면 그 내용으로 컴파일한다. 누가 같은 이름의 헤더를 써 두어도 서버의 것으로 바꾼다
    const files = [{ name: "a.ino", content: '#include "secrets.h"\n#include <dalgrak_secrets.h>\n' }, { name: "secrets.h", content: real }, { name: "secrets.example.h", content: '#define WIFI_PASS "example"\n' }, { name: "dalgrak_secrets.h", content: "// 바꿔치기" }];
    expect(stripSketchSecrets(files)).toEqual(["secrets.h"]);
    expect(files.find((f) => f.name === "secrets.h")!.content).toBe('#define WIFI_PASS "example"\n');
    expect(files.find((f) => f.name === "dalgrak_secrets.h")!.content).toBe(secretsHeader());
  });
});
