import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from "node:crypto";

// 웹 푸시를 보낸다 (RFC 8291 본문 암호화 + RFC 8292 VAPID). 라이브러리 없이 node:crypto 만 쓴다.
//
// 서버의 푸시 열쇠(VAPID)는 SESSION_SECRET 에서 만든다: 새 환경 변수를 넣지 않아도 배포한 그대로 움직이고,
// 서버를 여러 대 띄워도 같은 열쇠가 나온다. 서버 비밀값을 바꾸면 열쇠도 바뀌어 브라우저가 다시 구독한다
// (화면이 서버의 공개 열쇠와 자기 구독의 열쇠가 다르면 새로 구독한다).

const b64 = (data: Buffer | Uint8Array) => Buffer.from(data).toString("base64url");
const hkdf = (ikm: Buffer, salt: Buffer, info: Buffer, length: number) => Buffer.from(hkdfSync("sha256", ikm, salt, info, length));

export type PushKeys = { publicKey: string; privateKey: Buffer };
let cached: { secret: string; keys: PushKeys } | null = null;
export function vapidKeys(secret = process.env.SESSION_SECRET ?? ""): PushKeys | null {
  if (!secret) return null;
  if (cached?.secret === secret) return cached.keys;
  // P-256 의 개인 열쇠는 1 ≤ d < n 인 32바이트 수다. 해시가 그 밖으로 나올 일은 사실상 없지만(2^-32), 그러면 다음 것을 쓴다
  for (let i = 0; i < 4; i++) {
    const d = hkdf(Buffer.from(secret, "utf8"), Buffer.from("dalgeurak-push-v1"), Buffer.from(`vapid:${i}`), 32);
    try {
      const ecdh = createECDH("prime256v1");
      ecdh.setPrivateKey(d);
      cached = { secret, keys: { publicKey: b64(ecdh.getPublicKey()), privateKey: d } };
      return cached.keys;
    } catch { /* 다음 후보 */ }
  }
  return null;
}

/** 푸시 서비스가 요구하는 서명 토큰. aud 는 푸시 서비스의 주소(origin) */
export function vapidHeader(endpoint: string, keys: PushKeys, subject: string, now = Date.now()): string {
  const pub = Buffer.from(keys.publicKey, "base64url");
  const key = createPrivateKey({ format: "jwk", key: { kty: "EC", crv: "P-256", d: b64(keys.privateKey), x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33, 65)) } });
  const head = b64(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64(Buffer.from(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })));
  const signature = sign("sha256", Buffer.from(`${head}.${body}`), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${head}.${body}.${b64(signature)}, k=${keys.publicKey}`;
}

export type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };

/** 본문을 그 브라우저만 열 수 있게 잠근다 (aes128gcm, 레코드 하나) */
export function encryptPayload(subscription: Subscription, payload: string, fixed?: { salt: Buffer; privateKey: Buffer }): Buffer {
  const uaPublic = Buffer.from(subscription.keys.p256dh, "base64url");
  const auth = Buffer.from(subscription.keys.auth, "base64url");
  const ecdh = createECDH("prime256v1");
  if (fixed) ecdh.setPrivateKey(fixed.privateKey); else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const ikm = hkdf(shared, auth, Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]), 32);
  const salt = fixed?.salt ?? randomBytes(16);
  const cek = hkdf(ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload, "utf8"), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0); header.writeUInt32BE(4096, 16); header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, body]);
}

// 구독 주소는 브라우저가 준다. 서버가 아무 주소로나 요청을 보내지 않게, 알려진 푸시 서비스만 받는다
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /\.push\.apple\.com$/];
export function validEndpoint(endpoint: string): boolean {
  try { const u = new URL(endpoint); return u.protocol === "https:" && !u.username && !u.port && PUSH_HOSTS.some((h) => h.test(u.hostname)); } catch { return false; }
}

export type SendResult = "sent" | "gone" | "failed";
export async function sendPush(subscription: Subscription, payload: string, options: { subject: string; ttl?: number; topic?: string; fetcher?: typeof fetch } ): Promise<SendResult> {
  const keys = vapidKeys();
  if (!keys || !validEndpoint(subscription.endpoint)) return "failed";
  try {
    const response = await (options.fetcher ?? fetch)(subscription.endpoint, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
      headers: { "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: String(options.ttl ?? 86_400), urgency: "normal", authorization: vapidHeader(subscription.endpoint, keys, options.subject), ...(options.topic ? { topic: options.topic } : {}) },
      body: new Uint8Array(encryptPayload(subscription, payload))
    });
    // 404·410: 그 브라우저가 구독을 끊었다. 지워야 한다
    return response.ok ? "sent" : response.status === 404 || response.status === 410 ? "gone" : "failed";
  } catch { return "failed"; }
}
