// Lock screen maker: Cloudflare Worker.
// Does what server.py does on a Mac: fetches public Pinterest boards and their
// images, so the page on GitHub Pages (or a phone) can use them.
//
//   GET /api/board?url=<board link>   -> { key, name, user, count, pins: [...] }
//   GET /img?u=<i.pinimg.com url>      -> the image, with CORS so it can be exported
//
// Paste this whole file into a new Worker in the Cloudflare dashboard.

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const MAX_PINS = 400;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (url.pathname === "/api/board") {
      try {
        return json(200, await fetchBoard(url.searchParams.get("url") || ""));
      } catch (e) {
        return json(e.userFacing ? 400 : 502, { error: e.userFacing ? e.message : `Couldn't reach Pinterest (${e.message}).` });
      }
    }
    if (url.pathname === "/img") return proxyImage(url.searchParams.get("u") || "", request, ctx);
    if (url.pathname === "/") return json(200, { ok: true, service: "lock screen maker" });
    return new Response("Not found", { status: 404, headers: CORS });
  },
};

function json(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function userError(msg) {
  const e = new Error(msg);
  e.userFacing = true;
  return e;
}

async function get(url, accept, extra = {}) {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: accept, ...extra }, redirect: "follow" });
  return r;
}

async function parseBoard(text) {
  text = text.trim();
  if (!text) throw userError("Paste a board link first.");
  if (/^(https?:\/\/)?pin\.it\//.test(text)) {
    const r = await get(text.startsWith("http") ? text : "https://" + text, "text/html");
    text = r.url;
  }
  let parts;
  if (text.includes("://") || text.startsWith("www.") || text.split("/")[0].includes("pinterest.")) {
    const u = new URL(text.includes("://") ? text : "https://" + text);
    if (!u.hostname.includes("pinterest.")) throw userError("That doesn't look like a Pinterest link.");
    parts = u.pathname.split("/").filter(Boolean);
  } else {
    parts = text.split("/").filter(Boolean);
  }
  if (parts.length < 2 || ["pin", "search", "ideas"].includes(parts[0]))
    throw userError("Use a board link, like pinterest.com/yourname/board-name");
  return [decodeURIComponent(parts[0]), decodeURIComponent(parts[1])];
}

function pinRecord(p) {
  const imgs = p.images || {};
  const best = imgs["736x"] || imgs["564x"] || imgs["474x"] || imgs.orig || imgs["236x"];
  if (!best || !best.url || !best.width || !best.height) return null;
  return {
    id: String(p.id),
    src: best.url,
    w: best.width,
    h: best.height,
    color: p.dominant_color || "#888888",
    title: String(p.title || p.grid_title || p.description || "").slice(0, 140),
  };
}

async function fetchBoard(text) {
  const [user, slug] = await parseBoard(text);
  const r = await get(`https://widgets.pinterest.com/v3/pidgets/boards/${encodeURIComponent(user)}/${encodeURIComponent(slug)}/pins/`, "application/json");
  if (r.status === 404) throw userError("Board not found. Is it public, and is the link right?");
  if (!r.ok) throw new Error(`Pinterest answered ${r.status}`);
  const data = (await r.json()).data || {};
  const board = data.board || {};
  const pins = [], seen = new Set();
  const add = (raw) => {
    const rec = pinRecord(raw);
    if (rec && !seen.has(rec.id)) { seen.add(rec.id); pins.push(rec); }
  };

  let feedOk = false;
  if (board.id) {
    const source = `/${user}/${slug}/`;
    let bookmark = null;
    try {
      for (let page = 0; page < 30; page++) {
        const options = { board_id: board.id, board_url: source, page_size: 50, field_set_key: "react_grid_pin" };
        if (bookmark) options.bookmarks = [bookmark];
        const q = new URLSearchParams({ source_url: source, data: JSON.stringify({ options, context: {} }) });
        const fr = await get("https://www.pinterest.com/resource/BoardFeedResource/get/?" + q, "application/json",
          { "X-Pinterest-PWS-Handler": "www/[username]/[slug].js" });
        if (!fr.ok) break;
        const rr = (await fr.json()).resource_response || {};
        for (const raw of rr.data || []) if (raw && (raw.type || "pin") === "pin") add(raw);
        feedOk = true;
        bookmark = rr.bookmark;
        if (!bookmark || bookmark === "-end-" || pins.length >= MAX_PINS) break;
      }
    } catch (e) { /* the feed is unofficial; keep what we have */ }
  }
  if (!feedOk || !pins.length) for (const raw of data.pins || []) add(raw);
  if (!pins.length) throw userError("No images found on that board.");
  return {
    key: `${user}/${slug}`,
    name: board.name || slug.replace(/-/g, " "),
    user,
    count: Math.min(pins.length, MAX_PINS),
    pins: pins.slice(0, MAX_PINS),
  };
}

async function proxyImage(src, request, ctx) {
  let u;
  try { u = new URL(src); } catch { return new Response("Bad image link", { status: 400, headers: CORS }); }
  if (u.protocol !== "https:" || u.hostname !== "i.pinimg.com")
    return new Response("Only Pinterest images", { status: 400, headers: CORS });
  const cache = caches.default;
  const key = new Request(new URL(request.url).toString());
  const hit = await cache.match(key);
  if (hit) return hit;
  const r = await get(u.toString(), "image/*");
  if (!r.ok) return new Response("Image unavailable", { status: 502, headers: CORS });
  const res = new Response(r.body, {
    headers: {
      ...CORS,
      "Content-Type": r.headers.get("Content-Type") || "image/jpeg",
      "Cache-Control": "public, max-age=604800",
    },
  });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}
