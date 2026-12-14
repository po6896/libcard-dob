// 図書館カードバトルのデッキオリジナルボーナス(DOB)の集計。
// ワールドは実行中に URL を組み立てられないので、札ごとに焼き込んだ URL を 1 本ずつ GET で叩いて数える。
//   /d          デッキを 1 つ数える(勝負が終わった時に 1 回)
//   /c/<8桁>    その札がデッキに入っていたことを数える(札の名前は送らず、ワールド側で作った 8 桁の印)
//   /stats.json 直近 DAYS 日の、札ごとの採用率。GitHub の定時処理がこれを Pages へ写し、全員はそちらを読む
// 見る人の IP は残さない。日ごとに替わる塩で混ぜた印を、1 日の回数の上限に使うだけで、2 日で消す。
import cards from "./cards.json";

const DAYS = 14, CAP = 200, KEEP_HITS = 2, KEEP_COUNTS = 30;
const known = new Set(cards);

function today(offset = 0) {
  return new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);
}

async function visitor(ip, day, salt) {
  const data = new TextEncoder().encode(`${salt}|${day}|${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const plain = (body, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/plain", "cache-control": "no-store" } });

async function count(request, env, card) {
  const day = today();
  const who = await visitor(request.headers.get("CF-Connecting-IP") || "", day, env.SALT || "");
  const row = await env.DB.prepare(
    "INSERT INTO hits(who,day,n) VALUES(?1,?2,1) ON CONFLICT(who,day) DO UPDATE SET n=n+1 RETURNING n"
  ).bind(who, day).first();
  if (row.n > CAP) return plain("ok");
  if (card === null)
    await env.DB.prepare("INSERT INTO decks(day,n) VALUES(?1,1) ON CONFLICT(day) DO UPDATE SET n=n+1").bind(day).run();
  else
    await env.DB.prepare(
      "INSERT INTO cards(day,card,n) VALUES(?1,?2,1) ON CONFLICT(day,card) DO UPDATE SET n=n+1"
    ).bind(day, card).run();
  return plain("ok");
}

async function stats(env) {
  const since = today(DAYS - 1);
  const decks = (await env.DB.prepare("SELECT COALESCE(SUM(n),0) AS n FROM decks WHERE day>=?1").bind(since).first()).n;
  const rows = (await env.DB.prepare("SELECT card,SUM(n) AS n FROM cards WHERE day>=?1 GROUP BY card").bind(since).all()).results;
  const rate = {};
  for (const r of rows) if (decks > 0) rate[r.card] = Math.min(1, Math.round((r.n / decks) * 10000) / 10000);
  const body = JSON.stringify({ v: 1, updated: new Date().toISOString(), days: DAYS, decks, rate });
  return new Response(body, { headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

export default {
  async fetch(request, env) {
    if (request.method !== "GET") return plain("method", 405);
    const path = new URL(request.url).pathname;
    if (path === "/stats.json") return stats(env);
    if (path === "/d") return count(request, env, null);
    const m = path.match(/^\/c\/([0-9a-f]{8})$/);
    if (m && known.has(m[1])) return count(request, env, m[1]);
    return plain("not found", 404);
  },
  async scheduled(event, env) {
    await env.DB.prepare("DELETE FROM hits WHERE day<?1").bind(today(KEEP_HITS - 1)).run();
    await env.DB.prepare("DELETE FROM cards WHERE day<?1").bind(today(KEEP_COUNTS - 1)).run();
    await env.DB.prepare("DELETE FROM decks WHERE day<?1").bind(today(KEEP_COUNTS - 1)).run();
  },
};
