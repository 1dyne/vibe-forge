const baseUrl = process.argv[2] ?? process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!process.env.APP_PASSWORD) throw new Error("APP_PASSWORD is required for the authenticated smoke test");

const form = new FormData();
form.set("password", process.env.APP_PASSWORD);
const login = await fetch(`${baseUrl}/api/session`, { method: "POST", body: form, redirect: "manual" });
if (login.status !== 303) throw new Error(`login failed with ${login.status}`);
const cookie = login.headers.get("set-cookie")?.split(";", 1)[0];
if (!cookie) throw new Error("login did not return a session cookie");

// 프로젝트는 대화(/api/helper/chat)나 온보딩에서 만든다. 여기서는 운영자 로그인과 목록 읽기만 확인한다.
const listResponse = await fetch(`${baseUrl}/api/projects`, { headers: { cookie } });
const listBody = await listResponse.json();
if (!listResponse.ok || !Array.isArray(listBody.projects)) throw new Error(`project list failed: ${listResponse.status}`);

console.log(JSON.stringify({ ok: true, login: true, projects: listBody.projects.length }));
