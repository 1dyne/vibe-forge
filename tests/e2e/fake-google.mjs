// 서버가 구글에 묻는 두 주소만 가짜로 답한다. 개발 서버를 NODE_OPTIONS="--import ./tests/e2e/fake-google.mjs" 로 띄울 때만 쓴다.
// 계정은 code에 담긴 이메일이다.
const real = globalThis.fetch;
const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input);
  if (url.startsWith("https://oauth2.googleapis.com/token")) return json({ access_token: new URLSearchParams(String(init.body)).get("code") });
  if (url.startsWith("https://openidconnect.googleapis.com/")) { const email = new Headers(init.headers).get("authorization").slice(7); return json({ sub: `fake-${email}`, email, email_verified: true, name: "연습" }); }
  return real(input, init);
};
