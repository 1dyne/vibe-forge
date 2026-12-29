// 시험용 가짜 Cloudflare. 공식 문서(Direct Uploads)의 순서와 규칙을 지키지 않으면 거절한다.
export const FAKE_TOKEN = "fake-cloudflare-token-for-tests-000000";
export function fakeCloudflare() {
  const FIRST = { id: "a".repeat(32), name: "가짜 계정" };
  const state = { accounts: [{ ...FIRST }], sites: new Map(), kept: new Map(), waiting: new Map(), subdomain: null, n: 0 };
  const reset = () => { state.accounts.splice(0, 9, { ...FIRST }); state.sites.clear(); state.kept.clear(); state.waiting.clear(); state.subdomain = null; };
  async function handle(req, res) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const url = new URL(req.url, "http://x"), p = url.pathname.replace("/client/v4", ""), bearer = (req.headers.authorization ?? "").replace("Bearer ", "");
    const send = (status, result, code, message) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(code ? { success: false, result: null, errors: [{ code, message }] } : { success: true, result, errors: null })); };
    const body = () => new Response(Buffer.concat(chunks), { headers: { "content-type": req.headers["content-type"] } });
    const upload = /^\/accounts\/\w{32}\/workers\/assets\/upload$/.test(p);
    if (upload ? !state.waiting.has(bearer) : bearer !== FAKE_TOKEN) return send(401, null, 10000, "Authentication error");
    if (p === "/accounts") return send(200, state.accounts);
    if (upload) {
      if (url.searchParams.get("base64") !== "true") return send(400, null, 1, "base64");
      const wait = state.waiting.get(bearer);
      for (const [hash, file] of await body().formData()) { if (!wait.left.has(hash)) return send(400, null, 2, "unknown hash"); state.kept.set(hash, { body: Buffer.from(await file.text(), "base64"), type: file.type }); wait.left.delete(hash); }
      if (wait.left.size) return send(202, {});
      state.waiting.set(`done-${bearer}`, { manifest: wait.manifest, left: new Set(), done: true }); return send(201, { jwt: `done-${bearer}` });
    }
    if (p.endsWith("/workers/subdomain")) { if (req.method === "PUT") state.subdomain = (await body().json()).subdomain; return state.subdomain ? send(200, { subdomain: state.subdomain }) : send(404, null, 10007, "no subdomain"); }
    if (p.endsWith("/workers/scripts")) return send(200, [...state.sites.keys()].map((id) => ({ id })));
    const [, name, rest] = /\/workers\/scripts\/([\w-]+)(?:\/([\w-]+))?$/.exec(p) ?? [];
    if (!name) return send(404, null, 7003, "no route");
    if (rest === "assets-upload-session") {
      const { manifest } = await body().json();
      for (const [file, { hash, size }] of Object.entries(manifest)) if (!file.startsWith("/") || !/^([0-9a-f]{2}){1,16}$/.test(hash) || !(size > 0)) return send(400, null, 10304, "bad manifest");
      const left = [...new Set(Object.values(manifest).map((m) => m.hash))].filter((h) => !state.kept.has(h)); const jwt = `jwt-${++state.n}`; state.waiting.set(jwt, { manifest, left: new Set(left), done: !left.length });
      return send(200, { jwt, buckets: left.length ? [left.slice(0, 2), left.slice(2)].filter((b) => b.length) : [] });
    }
    if (rest === "subdomain") { state.sites.get(name).enabled = (await body().json()).enabled; return send(200, { enabled: true }); }
    if (req.method === "DELETE") return state.sites.delete(name) ? send(200, null) : send(404, null, 10007, "none");
    if (req.method === "PUT") {
      const meta = JSON.parse((await body().formData()).get("metadata")); const wait = state.waiting.get(meta.assets?.jwt);
      if (!wait?.done || meta.main_module) return send(400, null, 3, "no completion token");
      state.sites.set(name, { enabled: false, headers: meta.assets.config._headers, files: Object.fromEntries(Object.entries(wait.manifest).map(([f, m]) => [f, state.kept.get(m.hash).body.toString("utf8")])), raw: Object.fromEntries(Object.entries(wait.manifest).map(([f, m]) => [f, state.kept.get(m.hash)])) }); return send(200, { id: name });
    }
    return send(405, null, 4, "method");
  }
  return { handle: (req, res) => void handle(req, res).catch((e) => { res.writeHead(500); res.end(JSON.stringify({ success: false, errors: [{ code: 5, message: String(e) }] })); }), reset, get accounts() { return state.accounts; }, get sites() { return state.sites; } };
}
