import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, type KeyObject } from "node:crypto";

// 기기 열쇠와 기기 상자.
//
// 기기는 사람의 로그인 열쇠를 갖지 않는다. 그래서 기기마다 따로 "상자"를 둔다.
// - 기기 열쇠(토큰)는 한 번만 보여 주고 서버에는 sha256 해시만 남는다.
// - 열쇠에서 씨앗 32바이트를 만들고, 씨앗에서 X25519 키 쌍을 만든다. 공개 키만 서버에 평문으로 남는다.
// - 알림과 기기가 보낸 값은 공개 키로 잠가서 저장한다(보낸 쪽도 다시 열 수 없다).
// - 여는 길은 둘: 기기가 열쇠를 들고 올 때(열쇠 → 씨앗), 주인이 로그인해서 볼 때(주인의 데이터 키로 잠근 씨앗 사본).
// 그래서 저장소·백업만으로는 알림 제목·프로젝트 이름·측정값이 열리지 않는다.

export const TOKEN_PREFIX = "dgk_";

export function newDeviceToken(): string {
  return `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
}

export const tokenHash = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

/** 기기 열쇠에서 그 기기의 씨앗을 만든다 */
export function seedFromToken(token: string, deviceId: string): Buffer {
  return Buffer.from(hkdfSync("sha256", token, "dalgeurak-device-v1", `device:${deviceId}`, 32));
}

// X25519 개인 키의 PKCS8 머리(RFC 8410). 뒤에 32바이트 씨앗이 붙는다.
const PKCS8_X25519 = Buffer.from("302e020100300506032b656e04220420", "hex");
const privateOf = (seed: Buffer): KeyObject => createPrivateKey({ key: Buffer.concat([PKCS8_X25519, seed]), format: "der", type: "pkcs8" });
const rawPublic = (key: KeyObject): Buffer => Buffer.from(key.export({ format: "der", type: "spki" })).subarray(-32);
const SPKI_X25519 = Buffer.from("302a300506032b656e032100", "hex");
const publicOf = (raw: Buffer): KeyObject => createPublicKey({ key: Buffer.concat([SPKI_X25519, raw]), format: "der", type: "spki" });

export function publicKeyOf(seed: Buffer): string {
  return rawPublic(createPublicKey(privateOf(seed))).toString("base64url");
}

const boxKey = (shared: Buffer, ephemeral: Buffer, recipient: Buffer) =>
  Buffer.from(hkdfSync("sha256", shared, Buffer.concat([ephemeral, recipient]), "dalgeurak-device-box-v1", 32));

/** 공개 키로 잠근다. 잠근 쪽은 다시 열 수 없다 */
export function sealTo(publicKey: string, value: unknown, label: string): string {
  const recipient = Buffer.from(publicKey, "base64url");
  const pair = generateKeyPairSync("x25519");
  const ephemeral = rawPublic(pair.publicKey);
  const key = boxKey(diffieHellman({ privateKey: pair.privateKey, publicKey: publicOf(recipient) }), ephemeral, recipient);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(label, "utf8"));
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return ["b1", ...[ephemeral, iv, cipher.getAuthTag(), body].map((part) => part.toString("base64url"))].join(".");
}

/** 씨앗으로 연다. 열 수 없으면 null */
export function openWith<T>(seed: Buffer, sealed: string, label: string): T | null {
  try {
    const [version, eph, iv, tag, body] = sealed.split(".");
    if (version !== "b1") return null;
    const ephemeral = Buffer.from(eph, "base64url");
    const mine = privateOf(seed);
    const recipient = rawPublic(createPublicKey(mine));
    const key = boxKey(diffieHellman({ privateKey: mine, publicKey: publicOf(ephemeral) }), ephemeral, recipient);
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    decipher.setAAD(Buffer.from(label, "utf8"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8")) as T;
  } catch {
    return null;
  }
}

/** 운영자 기기의 씨앗 사본을 잠그는 키. 운영자 로그인에는 데이터 키가 없어서 SESSION_SECRET에서 만든다 */
export function operatorKey(): Buffer | null {
  const secret = process.env.SESSION_SECRET;
  return secret ? Buffer.from(hkdfSync("sha256", secret, "dalgeurak-device-operator-v1", "owner:(operator)", 32)) : null;
}
