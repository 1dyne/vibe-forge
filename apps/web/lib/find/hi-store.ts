import { databaseUrl, db, newId, readData, serial, writeData } from "./store";

// /hi(현장에서 QR로 여는 소개 화면)의 저장소: 베타테스트 신청과 콕 찌르기 횟수.
// 베타 신청은 오픈 알림 명단(find_waitlist)과 받는 목적이 달라서 따로 둔다.
export type BetaRecord = { id: string; email: string; idea: string | null; createdAt: string };
const POKE = "hi_poke";
const pg = () => Boolean(databaseUrl());

let ready: Promise<void> | null = null;
async function table() {
  const pool = await db();
  ready ??= pool.query("CREATE TABLE IF NOT EXISTS hi_beta (id text PRIMARY KEY, email text NOT NULL UNIQUE, idea text, created_at timestamptz NOT NULL DEFAULT now())").then(() => undefined).catch((error) => { ready = null; throw error; });
  await ready;
  return pool;
}

/** 같은 메일로 다시 신청하면 한 줄로 두고, 새로 적은 '만들고 싶은 것'이 있으면 그걸로 바꾼다 */
export async function joinBeta(email: string, idea: string | null): Promise<void> {
  const mail = email.trim().toLowerCase();
  if (pg()) {
    await (await table()).query("INSERT INTO hi_beta (id, email, idea) VALUES ($1,$2,$3) ON CONFLICT (email) DO UPDATE SET idea = COALESCE(EXCLUDED.idea, hi_beta.idea)", [newId(8), mail, idea]);
    return;
  }
  await serial(async () => {
    const d = await readData();
    const list = ((d.social ??= {}).hiBeta ??= []) as BetaRecord[];
    const mine = list.find((b) => b.email === mail);
    if (mine) mine.idea = idea ?? mine.idea;
    else list.push({ id: newId(8), email: mail, idea, createdAt: new Date().toISOString() });
    await writeData(d);
  });
}
/** 최근 신청이 먼저 */
export async function listBeta(): Promise<BetaRecord[]> {
  if (pg()) {
    const { rows } = await (await table()).query("SELECT * FROM hi_beta ORDER BY created_at DESC");
    return rows.map((r) => ({ id: r.id, email: r.email, idea: r.idea ?? null, createdAt: new Date(r.created_at).toISOString() }));
  }
  return serial(async () => ([...((await readData()).social?.hiBeta ?? [])] as BetaRecord[]).reverse());
}
export async function removeBeta(id: string): Promise<boolean> {
  if (pg()) return ((await (await table()).query("DELETE FROM hi_beta WHERE id = $1", [id])).rowCount ?? 0) > 0;
  return serial(async () => {
    const d = await readData();
    const list = (d.social?.hiBeta ?? []) as BetaRecord[];
    if (!list.some((b) => b.id === id)) return false;
    d.social!.hiBeta = list.filter((b) => b.id !== id);
    await writeData(d);
    return true;
  });
}

export async function pokeCount(): Promise<number> {
  if (pg()) return Number((await (await db()).query("SELECT value FROM find_meta WHERE key = $1", [POKE])).rows[0]?.value ?? 0);
  return serial(async () => Number((await readData()).meta?.[POKE] ?? 0));
}
/** 여럿이 한꺼번에 눌러도 빠지지 않게 저장소 안에서 더한다. 더한 뒤의 전체 횟수를 돌려준다 */
export async function addPokes(n: number): Promise<number> {
  if (pg()) return Number((await (await db()).query("INSERT INTO find_meta (key, value) VALUES ($1, $2::text) ON CONFLICT (key) DO UPDATE SET value = (find_meta.value::bigint + $2::bigint)::text RETURNING value", [POKE, String(n)])).rows[0].value);
  return serial(async () => {
    const d = await readData();
    const total = Number(d.meta?.[POKE] ?? 0) + n;
    (d.meta ??= {})[POKE] = String(total);
    await writeData(d);
    return total;
  });
}
