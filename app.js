{
// ---------- constants ----------
const DEVICES = [
  { id: "17pro", name: "iPhone 17, 17 Pro, 16 Pro", w: 1206, h: 2622 },
  { id: "17promax", name: "iPhone 17 Pro Max, 16 Pro Max", w: 1320, h: 2868 },
  { id: "air", name: "iPhone Air", w: 1260, h: 2736 },
  { id: "16", name: "iPhone 16, 15, 15 Pro", w: 1179, h: 2556 },
  { id: "16plus", name: "iPhone 16 Plus, 15 Plus, 15 Pro Max", w: 1290, h: 2796 },
  { id: "14", name: "iPhone 12, 13, 14", w: 1170, h: 2532 },
  { id: "mini", name: "iPhone 12 mini, 13 mini", w: 1080, h: 2340 },
  { id: "se", name: "iPhone SE", w: 750, h: 1334 },
];
const FONTS = [
  { id: "dmsans", name: "DM Sans", family: "DM Sans", weight: 400, style: "normal" },
  { id: "dmsans-m", name: "DM Sans medium", family: "DM Sans", weight: 500, style: "normal" },
  { id: "playfair-i", name: "Playfair italic", family: "Playfair Display", weight: 500, style: "italic" },
  { id: "mono", name: "Roboto Mono", family: "Roboto Mono", weight: 400, style: "normal" },
  { id: "archivo", name: "Archivo Black", family: "Archivo Black", weight: 400, style: "normal" },
  { id: "caveat", name: "Caveat (handwritten)", family: "Caveat", weight: 600, style: "normal" },
];
const ASPECTS = [
  ["", "Original"], ["1:1", "Square"], ["4:5", "4:5"], ["3:4", "3:4"], ["2:3", "2:3"],
  ["9:16", "Tall 9:16"], ["1:2", "Extra tall 1:2"], ["3:2", "Wide 3:2"], ["2:1", "Short 2:1"],
];
const BRAND = [["Midnight", "#1F2751"], ["Ivory", "#FAF7F0"], ["Linen", "#EEE9DF"], ["Charcoal", "#2A2A2D"], ["Driftwood", "#776E62"], ["Fog", "#C7CADB"]];
const swatches = (target) => `<span class="sw">${BRAND.map(([n, c]) => `<button type="button" data-sw="${target}" data-c="${c}" style="background:${c}" title="${n}" aria-label="${n}"></button>`).join("")}</span>`;
const SIZES = [["s", "Small"], ["m", "Medium"], ["l", "Large"], ["xl", "Huge"]];
const SIZE_CAP = { s: 0.11, m: 0.18, l: 0.28, xl: 0.5 };
const KEY = "lsm-state-v1";
const DEFAULT_SETTINGS = { device: "17pro", cols: 3, gap: 6, pad: 6, radius: 14, top: 0, bottom: 0, bg: "#1F2751", even: true, clock: true };
const NEW_TEXT = { text: "how it felt,\nnot how it looked", font: "dmsans", color: "#1F2751", bg: "#FAF7F0", align: "center", aspect: "1:1", size: "m" };

// ---------- state ----------
let S = { settings: { ...DEFAULT_SETTINGS }, items: [], boards: [], active: null, draft: { ...NEW_TEXT } };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || "null");
  if (saved) S = { ...S, ...saved, settings: { ...DEFAULT_SETTINGS, ...saved.settings }, draft: { ...NEW_TEXT, ...saved.draft } };
  if (!S.topFix) { S.settings.top = 0; S.topFix = 1; } // earlier versions kept the top clear by default
  if (!S.bottomFix) { S.settings.bottom = 0; S.bottomFix = 1; } // ...and the bottom
} catch (e) {}
// Fonts that are no longer offered (such as Instrument Serif) switch to DM Sans.
for (const t of [S.draft, ...S.items.filter((i) => i.kind === "text")])
  if (!FONTS.some((f) => f.id === t.font)) t.font = "dmsans";
let selected = null; // item id
const past = [], future = [];

const $ = (id) => document.getElementById(id);
// Where boards and images come from: the Cloudflare Worker named in config.js,
// or this same server when running locally with server.py.
const API = String(window.LSM_CONFIG?.apiBase || "").trim().replace(/\/+$/, "");
const imgUrl = (src) => API + "/img?u=" + encodeURIComponent(src);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const dev = () => DEVICES.find((d) => d.id === S.settings.device) || DEVICES[0];
const fontOf = (id) => FONTS.find((f) => f.id === id) || FONTS[0];

let saveT;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch (e) { // too big: keep settings and wallpaper, drop cached pin lists
      try { localStorage.setItem(KEY, JSON.stringify({ ...S, boards: S.boards.map((b) => ({ ...b, pins: [] })) })); } catch (e2) {}
    }
  }, 250);
}

// Undo history covers the wallpaper items and layout settings.
function snapshot() { return JSON.stringify({ items: S.items, settings: S.settings }); }
function commit(mutate) {
  past.push(snapshot());
  if (past.length > 150) past.shift();
  future.length = 0;
  mutate();
  changed();
}
function restore(json) {
  const o = JSON.parse(json);
  S.items = o.items; S.settings = o.settings;
  if (!S.items.some((i) => i.id === selected)) selected = null;
  selRendered = null;
  syncLayoutControls();
  changed();
}
function undo() { if (past.length) { future.push(snapshot()); restore(past.pop()); } }
function redo() { if (future.length) { past.push(snapshot()); restore(future.pop()); } }
$("undo").onclick = undo;
$("redo").onclick = redo;
function changed() {
  save();
  $("undo").disabled = !past.length;
  $("redo").disabled = !future.length;
  $("startOver").disabled = !S.items.length;
  renderSel();
  renderTrayMarks();
  draw();
}

// ---------- images ----------
const imgs = new Map();
function img(src) {
  let rec = imgs.get(src);
  if (!rec) {
    const el = new Image();
    rec = { el, ok: false };
    el.onload = () => { rec.ok = true; draw(); };
    el.crossOrigin = "anonymous"; // lets the export read images served by the Worker
    el.src = imgUrl(src);
    imgs.set(src, rec);
  }
  return rec;
}
const thumb = (src) => src.replace(/\/(736x|564x|474x|originals)\//, "/236x/");

// ---------- layout ----------
function ratio(item) { // height / width
  if (item.aspect) { const [w, h] = item.aspect.split(":").map(Number); return h / w; }
  if (item.kind === "pin") return item.h / item.w;
  return 1;
}
function layout(W, H) {
  const s = S.settings, u = W / 393; // design in iPhone points
  const pad = s.pad * u, gap = s.gap * u, n = s.cols;
  const colW = (W - pad * 2 - gap * (n - 1)) / n;
  const top = s.top ? H * s.top / 100 + pad : 0, // 0 = photos run to the very top edge
    limit = s.bottom ? H - H * s.bottom / 100 - pad : H; // 0 = photos run to the very bottom edge
  const ys = Array(n).fill(top), cols = Array.from({ length: n }, () => []);
  const rects = [];
  S.items.forEach((item, i) => {
    let c = 0;
    for (let k = 1; k < n; k++) if (ys[k] < ys[c] - 0.5) c = k;
    const r = { i, id: item.id, x: pad + c * (colW + gap), y: ys[c], w: colW, h: colW * ratio(item), col: c };
    ys[c] += r.h + gap;
    rects.push(r); cols[c].push(r);
  });
  // Tiles keep their own shape. With "even bottom", the tile crossing the bottom
  // line is cropped to it (never stretched); a tiny sliver is dropped instead.
  const bottom = s.even ? limit : H;
  for (const r of rects) {
    if (r.y >= bottom) r.hide = true;
    else if (s.even && r.y + r.h > bottom) {
      if (bottom - r.y < colW * 0.15) r.hide = true; else r.h = bottom - r.y;
    }
  }
  const full = ys.every((y) => y - gap >= bottom - 1);
  const shown = rects.filter((r) => !r.hide);
  const hidden = rects.length - shown.length;
  return { rects: shown, hidden, colW, u, full };
}

// ---------- text fitting ----------
const mctx = document.createElement("canvas").getContext("2d");
function wrap(ctx, text, maxW) {
  const out = [];
  for (const para of String(text).split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(""); continue; }
    let line = words[0];
    if (ctx.measureText(line).width > maxW) return null;
    for (const w of words.slice(1)) {
      if (ctx.measureText(w).width > maxW) return null;
      const t = line + " " + w;
      if (ctx.measureText(t).width <= maxW) line = t; else { out.push(line); line = w; }
    }
    out.push(line);
  }
  return out;
}
function fit(item, w, h, colW) {
  const f = fontOf(item.font), padX = w * 0.12, padY = Math.min(h, w) * 0.12;
  const maxW = w - padX * 2, maxH = h - padY * 2, lh = 1.15;
  let lo = 6, hi = Math.max(8, colW * (SIZE_CAP[item.size] || SIZE_CAP.m)), best = { size: lo, lines: [item.text] };
  for (let k = 0; k < 18; k++) {
    const mid = (lo + hi) / 2;
    mctx.font = `${f.style} ${f.weight} ${mid}px "${f.family}"`;
    const lines = wrap(mctx, item.text, maxW);
    if (lines && lines.length * mid * lh <= maxH) { best = { size: mid, lines }; lo = mid; } else hi = mid;
  }
  return { ...best, f, lh, padX };
}

// ---------- drawing ----------
const cv = $("cv"), ctx = cv.getContext("2d");
let drag = null; // {id, x, y, target, moved, ox, oy}

function paint(c, W, H, opts) {
  const s = S.settings, L = layout(W, H);
  c.fillStyle = s.bg; c.fillRect(0, 0, W, H);
  const rad = s.radius * L.u;
  for (const r of L.rects) {
    const item = S.items[r.i];
    if (opts.preview && drag?.moved && drag.id === r.id) {
      c.save(); c.globalAlpha = 0.25; tile(c, item, r, rad, L.colW); c.restore();
      continue;
    }
    tile(c, item, r, rad, L.colW);
    if (opts.preview && (r.id === selected || drag?.target === r.id)) {
      c.save(); c.lineWidth = 4 * L.u; c.strokeStyle = drag?.target === r.id ? "#C7CADB" : "#FAF7F0";
      c.beginPath(); c.roundRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2, rad); c.stroke(); c.restore();
    }
  }
  if (!S.items.length && opts.preview) {
    c.fillStyle = "rgba(255,255,255,.55)"; c.textAlign = "center";
    c.font = `400 ${18 * L.u}px "DM Sans", system-ui, sans-serif`;
    c.fillText("Load a board, then click pins", W / 2, H * 0.55);
    c.fillText("or add a text card", W / 2, H * 0.55 + 26 * L.u);
  }
  if (opts.preview && s.clock) overlay(c, W, H, L.u);
  if (opts.preview && drag?.moved) {
    const r = L.rects.find((q) => q.id === drag.id);
    if (r) {
      c.save(); c.globalAlpha = 0.9; c.shadowColor = "rgba(0,0,0,.5)"; c.shadowBlur = 30 * L.u;
      const g = { ...r, x: drag.x - drag.ox, y: drag.y - drag.oy };
      tile(c, S.items[r.i], g, rad, L.colW); c.restore();
    }
  }
  return L;
}

function tile(c, item, r, rad, colW) {
  c.save();
  c.beginPath(); c.roundRect(r.x, r.y, r.w, r.h, rad); c.clip();
  if (item.kind === "pin") {
    const im = img(item.src);
    c.fillStyle = item.color || "#444"; c.fillRect(r.x, r.y, r.w, r.h);
    if (im.ok) { // cover-crop, centred
      const iw = im.el.naturalWidth, ih = im.el.naturalHeight;
      const sc = Math.max(r.w / iw, r.h / ih), dw = iw * sc, dh = ih * sc;
      c.drawImage(im.el, r.x + (r.w - dw) / 2, r.y + (r.h - dh) / 2, dw, dh);
    }
  } else {
    c.fillStyle = item.bg; c.fillRect(r.x, r.y, r.w, r.h);
    const t = fit(item, r.w, r.h, colW);
    c.fillStyle = item.color;
    c.font = `${t.f.style} ${t.f.weight} ${t.size}px "${t.f.family}"`;
    c.textBaseline = "middle";
    c.textAlign = item.align;
    const x = item.align === "left" ? r.x + t.padX : item.align === "right" ? r.x + r.w - t.padX : r.x + r.w / 2;
    const lineH = t.size * t.lh, y0 = r.y + r.h / 2 - (t.lines.length - 1) * lineH / 2;
    t.lines.forEach((ln, k) => c.fillText(ln, x, y0 + k * lineH));
  }
  c.restore();
}

function overlay(c, W, H, u) {
  const now = new Date();
  c.save();
  c.fillStyle = "#000"; c.beginPath(); c.roundRect(W / 2 - 63 * u, 11 * u, 126 * u, 37 * u, 19 * u); c.fill();
  c.fillStyle = "rgba(255,255,255,.95)"; c.textAlign = "center"; c.textBaseline = "alphabetic";
  c.shadowColor = "rgba(0,0,0,.35)"; c.shadowBlur = 12 * u;
  c.font = `600 ${19 * u}px -apple-system, system-ui, sans-serif`;
  c.fillText(now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }), W / 2, 92 * u);
  c.font = `700 ${96 * u}px -apple-system, "SF Pro Rounded", system-ui, sans-serif`;
  const hh = now.getHours() % 12 || 12, mm = String(now.getMinutes()).padStart(2, "0");
  c.fillText(`${hh}:${mm}`, W / 2, 184 * u);
  c.shadowBlur = 0;
  for (const x of [72 * u, W - 72 * u]) {
    c.fillStyle = "rgba(40,40,40,.55)"; c.beginPath(); c.arc(x, H - 92 * u, 25 * u, 0, Math.PI * 2); c.fill();
  }
  c.fillStyle = "rgba(255,255,255,.9)"; c.beginPath(); c.roundRect(W / 2 - 70 * u, H - 13 * u, 140 * u, 5 * u, 3 * u); c.fill();
  c.restore();
}

let lastL = null, raf = 0;
function draw() {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    const d = dev();
    if (cv.width !== d.w || cv.height !== d.h) { cv.width = d.w; cv.height = d.h; }
    lastL = paint(ctx, d.w, d.h, { preview: true });
    $("hint").textContent = lastL.hidden
      ? `${lastL.hidden} tile${lastL.hidden > 1 ? "s don't" : " doesn't"} fit on screen. Drag tiles to reorder · click to select`
      : "Drag a tile onto another to move it there · click to select · Delete removes";
  });
}

// ---------- canvas interaction ----------
function pt(e) {
  const b = cv.getBoundingClientRect();
  return { x: (e.clientX - b.left) * cv.width / b.width, y: (e.clientY - b.top) * cv.height / b.height, scale: cv.width / b.width };
}
const hit = (p, exceptId) => lastL?.rects.slice().reverse().find((r) => r.id !== exceptId && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h);

cv.addEventListener("pointerdown", (e) => {
  const p = pt(e), r = hit(p);
  selected = r ? r.id : null;
  renderSel(); draw();
  if (!r) return;
  cv.setPointerCapture(e.pointerId);
  drag = { id: r.id, x: p.x, y: p.y, ox: p.x - r.x, oy: p.y - r.y, sx: p.x, sy: p.y, moved: false, target: null, scale: p.scale };
});
cv.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const p = pt(e);
  drag.x = p.x; drag.y = p.y;
  if (!drag.moved && Math.hypot(p.x - drag.sx, p.y - drag.sy) > 6 * drag.scale) { drag.moved = true; cv.classList.add("dragging"); }
  if (drag.moved) { drag.target = hit(p, drag.id)?.id || null; draw(); }
});
function endDrag() {
  if (!drag) return;
  const d = drag; drag = null; cv.classList.remove("dragging");
  if (d.moved && d.target) {
    commit(() => {
      const from = S.items.findIndex((i) => i.id === d.id), to = S.items.findIndex((i) => i.id === d.target);
      const [it] = S.items.splice(from, 1);
      S.items.splice(to, 0, it);
    });
  } else draw();
}
cv.addEventListener("pointerup", endDrag);
cv.addEventListener("pointercancel", () => { drag = null; cv.classList.remove("dragging"); draw(); });

addEventListener("keydown", (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (typing || !selected) return;
  if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeSel(); }
  if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); moveSel(-1); }
  if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); moveSel(1); }
  if (e.key === "Escape") { selected = null; renderSel(); draw(); }
});

// ---------- selection panel ----------
const selItem = () => S.items.find((i) => i.id === selected);
function removeSel() { const id = selected; selected = null; commit(() => { S.items = S.items.filter((i) => i.id !== id); }); }
function moveSel(d) {
  const i = S.items.findIndex((x) => x.id === selected), j = i + d;
  if (i < 0 || j < 0 || j >= S.items.length) return;
  commit(() => { [S.items[i], S.items[j]] = [S.items[j], S.items[i]]; });
}

function opts(list, val) { return list.map(([v, t]) => `<option value="${esc(v)}"${v === val ? " selected" : ""}>${esc(t)}</option>`).join(""); }
function textFields(prefix, t) {
  return `
  <label>Text<textarea id="${prefix}-text">${esc(t.text)}</textarea></label>
  <div class="grid2">
    <label>Font<select id="${prefix}-font">${opts(FONTS.map((f) => [f.id, f.name]), t.font)}</select></label>
    <label>Max size<select id="${prefix}-size">${opts(SIZES, t.size)}</select></label>
    <label>Align<select id="${prefix}-align">${opts([["left", "Left"], ["center", "Centre"], ["right", "Right"]], t.align)}</select></label>
    <label>Shape<select id="${prefix}-aspect">${opts(ASPECTS.slice(1), t.aspect)}</select></label>
  </div>
  <div class="colors">
    <label>Card <input type="color" id="${prefix}-bg" value="${esc(t.bg)}">${swatches(prefix + "-bg")}</label>
    <label>Text <input type="color" id="${prefix}-color" value="${esc(t.color)}">${swatches(prefix + "-color")}</label>
  </div>`;
}
function bindText(prefix, get, onChange) {
  for (const k of ["text", "font", "size", "align", "aspect", "bg", "color"]) {
    const el = $(`${prefix}-${k}`);
    el.addEventListener("focus", () => onChange(null)); // marks an undo point once per edit session
    el.addEventListener("input", () => { onChange(() => { get()[k] = el.value; }); if (k === "font") loadFont(get().font); });
  }
}
// Text edits on a selected card: one undo step per focused field, not per keystroke.
let editPushed = false;
function editSel(fn) {
  if (!fn) { editPushed = false; return; }
  if (!editPushed) { past.push(snapshot()); future.length = 0; editPushed = true; }
  fn(); save(); $("undo").disabled = false; draw();
}

let selRendered = null;
function renderSel() {
  const it = selItem(), box = $("selbox");
  // The bar under the phone shows only while a tile is selected (it keeps its space so the phone doesn't jump).
  $("stagebar").style.visibility = it ? "visible" : "hidden";
  if (!it) { box.innerHTML = ""; selRendered = null; return; }
  if (selRendered === it.id + it.kind) { // keep focus while typing; just refresh shape select
    const a = $("sel-shape"); if (a) a.value = it.aspect || "";
    return;
  }
  selRendered = it.id + it.kind;
  box.innerHTML = `<div class="sel">
    <h2>Selected ${it.kind === "pin" ? "pin" : "text card"}</h2>
    ${it.kind === "text" ? textFields("sel", it) + saveForm("sel") : `<label>Shape<select id="sel-shape">${opts(ASPECTS, it.aspect || "")}</select></label>`}
    <div class="acts">
      <button class="btn sm" id="sel-up">← Earlier</button>
      <button class="btn sm" id="sel-down">Later →</button>
      <button class="btn sm" id="sel-dup">Duplicate</button>
      <button class="btn sm" id="sel-del">Remove</button>
    </div></div>`;
  if (it.kind === "text") { bindText("sel", selItem, editSel); bindSave("sel", selItem); }
  else $("sel-shape").addEventListener("change", (e) => commit(() => { selItem().aspect = e.target.value || null; }));
  $("sel-up").onclick = () => moveSel(-1);
  $("sel-down").onclick = () => moveSel(1);
  $("sel-del").onclick = removeSel;
  $("sel-dup").onclick = () => {
    const i = S.items.findIndex((x) => x.id === selected);
    const copy = { ...S.items[i], id: uid() };
    commit(() => S.items.splice(i + 1, 0, copy));
    selected = copy.id; renderSel(); draw();
  };
}

$("stRemove").onclick = removeSel;
$("stUp").onclick = () => moveSel(-1);
$("stDown").onclick = () => moveSel(1);

// ---------- saved text card library ----------
// Kept apart from the wallpaper, so Start over and Undo never touch it.
const LIB_KEY = "lsm-library-v1";
let library = [];
try { library = JSON.parse(localStorage.getItem(LIB_KEY) || "[]"); } catch (e) {}
let lastDeleted = null;
const saveLib = () => { try { localStorage.setItem(LIB_KEY, JSON.stringify(library)); } catch (e) {} };
const cardFields = (c) => ({ text: c.text, font: c.font, color: c.color, bg: c.bg, align: c.align, aspect: c.aspect, size: c.size });
const saveForm = (prefix) => `<div class="save">
    <label>Category<input type="text" id="${prefix}-cat" list="cats" placeholder="e.g. Quotes" autocomplete="off"></label>
    <button class="btn sm" type="button" id="${prefix}-save">Save card</button></div>`;
function bindSave(prefix, getCard) {
  $(`${prefix}-save`).onclick = () => {
    const cat = $(`${prefix}-cat`).value.trim() || "Saved";
    library.push({ id: uid(), category: cat, ...cardFields(getCard()) });
    saveLib(); renderLibrary();
    $(`${prefix}-save`).textContent = "Saved ✓";
    setTimeout(() => { const b = $(`${prefix}-save`); if (b) b.textContent = "Save card"; }, 1500);
  };
}
function renderLibrary() {
  const cats = [...new Set(library.map((c) => c.category))].sort((a, b) => a.localeCompare(b));
  $("cats").innerHTML = cats.map((c) => `<option value="${esc(c)}">`).join("");
  const undo = lastDeleted ? `<p class="note">Removed a saved card. <button class="btn sm" type="button" id="libUndo">Undo</button></p>` : "";
  $("library").innerHTML = undo + (library.length ? `<div class="lib">${cats.map((cat) => `<h3>${esc(cat)}</h3><div class="cards">${
    library.filter((c) => c.category === cat).map((c) => {
      const f = fontOf(c.font);
      return `<div class="card"><button type="button" data-lib="${esc(c.id)}" title="Add to wallpaper" style="background:${esc(c.bg)};color:${esc(c.color)};font-family:'${esc(f.family)}';font-style:${f.style};font-weight:${f.weight};text-align:${esc(c.align)}">${esc(c.text.slice(0, 60))}</button><button type="button" class="x" data-libdel="${esc(c.id)}" aria-label="Delete saved card">×</button></div>`;
    }).join("")}</div>`).join("")}</div>` : `<p class="note">Cards you save show up here, grouped by category. Tap one to add it to the wallpaper.</p>`);
  if (lastDeleted) $("libUndo").onclick = () => { library.splice(lastDeleted.at, 0, lastDeleted.card); lastDeleted = null; saveLib(); renderLibrary(); };
}
$("library").addEventListener("click", (e) => {
  const add = e.target.closest("[data-lib]"), del = e.target.closest("[data-libdel]");
  if (add) {
    const c = library.find((x) => x.id === add.dataset.lib); if (!c) return;
    const card = { id: uid(), kind: "text", ...cardFields(c) };
    loadFont(card.font);
    commit(() => S.items.push(card));
    selected = card.id; renderSel(); draw();
  }
  if (del) {
    const at = library.findIndex((x) => x.id === del.dataset.libdel); if (at < 0) return;
    lastDeleted = { at, card: library[at] };
    library.splice(at, 1); saveLib(); renderLibrary();
  }
});

// ---------- paste many prompts ----------
// Brand colour pairs that read well: [card, text].
const PAIRS = [["#1F2751", "#FAF7F0"], ["#FAF7F0", "#1F2751"], ["#EEE9DF", "#2A2A2D"], ["#2A2A2D", "#EEE9DF"], ["#776E62", "#FAF7F0"], ["#C7CADB", "#1F2751"]];
const BULK_SHAPES = ["1:1", "1:1", "4:5", "3:4", "3:2"];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const parsePrompts = (txt) => txt.split(/\r?\n/)
  .map((l) => l.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, "").replace(/^["“]|["”]$/g, "").trim())
  .filter(Boolean);
$("bulkMake").onclick = () => {
  const prompts = parsePrompts($("bulkText").value), msg = $("bulkMsg");
  if (!prompts.length) { msg.textContent = "Paste some prompts first, one per line."; return; }
  const pool = [...prompts].sort(() => Math.random() - 0.5);
  const mix = +$("bulkMix").value;
  const board = activeBoard();
  const used = new Set(S.items.map((i) => i.pin));
  const photos = mix && board ? board.pins.filter((p) => !used.has(p.id)).sort(() => Math.random() - 0.5) : [];
  const d = dev();
  if (layout(d.w, d.h).full) { msg.textContent = "The screen is already full. Tap Start over or remove some tiles first."; return; }
  let lastPair = null, made = 0, bulkPhotos = 0;
  const cards = [];
  commit(() => {
    let photosAdded = 0;
    while ((pool.length || photos.length) && !layout(d.w, d.h).full) {
      // Photos fill in once the prompts run out; otherwise pick by the chosen mix.
      if (photos.length && (!pool.length || Math.random() < mix)) { S.items.push(pinItem(photos.pop())); photosAdded++; continue; }
      let pair; do { pair = pick(PAIRS); } while (pair === lastPair);
      lastPair = pair;
      const card = { id: uid(), kind: "text", text: pool.pop(), font: pick(FONTS).id, bg: pair[0], color: pair[1], align: "center", aspect: pick(BULK_SHAPES), size: "m" };
      S.items.push(card); cards.push(card); made++;
    }
    bulkPhotos = photosAdded;
  });
  cards.forEach((c) => loadFont(c.font));
  const cat = $("bulkCat").value.trim();
  if (cat) { // save every prompt, including ones that didn't fit on this screen
    const extra = pool.map((text) => { const pr = pick(PAIRS); return { text, font: pick(FONTS).id, bg: pr[0], color: pr[1], align: "center", aspect: pick(BULK_SHAPES), size: "m" }; });
    library.push(...[...cards, ...extra].map((c) => ({ id: uid(), category: cat, ...cardFields(c) })));
    saveLib(); renderLibrary();
  }
  const left = pool.length;
  const noBoard = mix && !board;
  msg.textContent = `Made ${made} card${made === 1 ? "" : "s"}` + (bulkPhotos ? ` and added ${bulkPhotos} photo${bulkPhotos === 1 ? "" : "s"}` : "") +
    (left ? `. ${left} prompt${left === 1 ? "" : "s"} didn't fit, so tap again after Start over for a different mix.` :
      layout(d.w, d.h).full ? "." : ". The screen isn't full yet: paste more prompts, or load a board on the Pins tab and mix in photos.") +
    (cat ? ` Saved all ${prompts.length} to “${cat}”.` : "") +
    (noBoard ? " To mix in photos, load a board on the Pins tab first." : "");
};

// ---------- text card tab ----------
$("newText").innerHTML = textFields("new", S.draft);
bindText("new", () => S.draft, (fn) => { if (fn) { fn(); save(); } });
$("saveNew").innerHTML = saveForm("new");
bindSave("new", () => S.draft);
renderLibrary();
$("addText").onclick = () => {
  const card = { id: uid(), kind: "text", ...S.draft };
  loadFont(card.font);
  commit(() => S.items.push(card));
  selected = card.id; renderSel(); draw();
};
function loadFont(id) {
  const f = fontOf(id);
  document.fonts.load(`${f.style} ${f.weight} 40px "${f.family}"`).then(draw, () => {});
}

// ---------- boards ----------
function activeBoard() { return S.boards.find((b) => b.key === S.active); }
function renderBoards() {
  $("boards").innerHTML = S.boards.map((b) => `<span class="chip${b.key === S.active ? " on" : ""}">
    <button data-show="${esc(b.key)}">${esc(b.name)} · ${b.count}</button><button data-del="${esc(b.key)}" aria-label="Remove ${esc(b.name)}">×</button></span>`).join("");
  renderTray();
}
function renderTray() {
  const b = activeBoard();
  $("trayActs").hidden = !b?.pins?.length;
  if (b && !b.pins?.length) { // pin list was dropped from storage; fetch again
    $("tray").innerHTML = `<p class="note">Reloading this board…</p>`;
    loadBoard(b.key, true);
    return;
  }
  $("tray").innerHTML = (b?.pins || []).map((p) =>
    `<button data-pin="${esc(p.id)}" title="${esc(p.title)}" style="aspect-ratio:${p.w}/${p.h};background:${esc(p.color)}"><img loading="lazy" alt="" src="${esc(imgUrl(thumb(p.src)))}"></button>`).join("");
  renderTrayMarks();
}
function renderTrayMarks() {
  const used = new Set(S.items.filter((i) => i.kind === "pin").map((i) => i.pin));
  for (const el of $("tray").querySelectorAll("[data-pin]")) {
    const on = used.has(el.dataset.pin);
    el.classList.toggle("used", on);
    el.setAttribute("aria-pressed", on);
  }
}
const pinItem = (p) => ({ id: uid(), kind: "pin", pin: p.id, src: p.src, w: p.w, h: p.h, color: p.color, aspect: null });

async function loadBoard(url, quiet) {
  const msg = $("boardMsg");
  if (!quiet) { msg.textContent = "Loading board…"; msg.classList.remove("err"); }
  $("loadBtn").disabled = true;
  try {
    const r = await fetch(API + "/api/board?url=" + encodeURIComponent(url));
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || "Couldn't load that board.");
    S.boards = S.boards.filter((b) => b.key !== d.key);
    S.boards.push({ key: d.key, name: d.name, count: d.count, pins: d.pins });
    S.active = d.key;
    msg.textContent = `Loaded ${d.count} pins from “${d.name}”. Click a pin to add it, and click it again to take it off.`;
    $("boardUrl").value = "";
    save(); renderBoards();
  } catch (e) {
    msg.textContent = !/fetch|load failed|network/i.test(e.message) ? e.message
      : API ? "Couldn't reach the board service. Check the Worker address in config.js."
      : location.hostname.endsWith("github.io") ? "No board service set yet. Add your Worker address to config.js."
      : "The local server isn't running. Start it with the Start file.";
    msg.classList.add("err");
  } finally { $("loadBtn").disabled = false; }
}
$("boardForm").addEventListener("submit", (e) => { e.preventDefault(); if ($("boardUrl").value.trim()) loadBoard($("boardUrl").value); });
$("boards").addEventListener("click", (e) => {
  const show = e.target.closest("[data-show]"), del = e.target.closest("[data-del]");
  if (show) { S.active = show.dataset.show; save(); renderBoards(); }
  if (del) {
    S.boards = S.boards.filter((b) => b.key !== del.dataset.del);
    if (S.active === del.dataset.del) S.active = S.boards[0]?.key || null;
    save(); renderBoards();
  }
});
$("tray").addEventListener("click", (e) => {
  const el = e.target.closest("[data-pin]"); if (!el) return;
  const id = el.dataset.pin;
  // A checked pin is already on the wallpaper: clicking it again takes it off.
  if (S.items.some((i) => i.pin === id)) {
    if (S.items.some((i) => i.pin === id && i.id === selected)) selected = null;
    commit(() => { S.items = S.items.filter((i) => i.pin !== id); });
    return;
  }
  const p = activeBoard().pins.find((x) => x.id === id);
  commit(() => S.items.push(pinItem(p)));
});
$("addRandom").onclick = () => { // add random unused pins until every column reaches the bottom
  const used = new Set(S.items.map((i) => i.pin));
  const pool = activeBoard().pins.filter((p) => !used.has(p.id)).sort(() => Math.random() - 0.5);
  const d = dev();
  if (layout(d.w, d.h).full || !pool.length) return;
  commit(() => {
    while (pool.length && !layout(d.w, d.h).full) S.items.push(pinItem(pool.pop()));
  });
};
$("addAll").onclick = () => {
  const used = new Set(S.items.map((i) => i.pin));
  commit(() => S.items.push(...activeBoard().pins.filter((p) => !used.has(p.id)).map(pinItem)));
};

// ---------- layout tab ----------
$("device").innerHTML = DEVICES.map((d) => `<option value="${d.id}">${esc(d.name)} (${d.w}×${d.h})</option>`).join("");
const RANGES = { cols: "", gap: " pt", pad: " pt", radius: " pt", top: "%", bottom: "%" };
function syncLayoutControls() {
  const s = S.settings;
  $("device").value = s.device; $("bg").value = s.bg; $("even").checked = s.even; $("clock").checked = s.clock;
  for (const k in RANGES) { $(k).value = s[k]; $(k + "V").textContent = s[k] + RANGES[k]; }
}
let sliding = false;
for (const k in RANGES) {
  $(k).addEventListener("pointerdown", () => { sliding = false; });
  $(k).addEventListener("input", (e) => {
    const v = Number(e.target.value);
    if (!sliding) { past.push(snapshot()); future.length = 0; sliding = true; }
    S.settings[k] = v; $(k + "V").textContent = v + RANGES[k];
    save(); $("undo").disabled = false; draw();
  });
  $(k).addEventListener("change", () => { sliding = false; });
}
$("device").addEventListener("change", (e) => commit(() => { S.settings.device = e.target.value; }));
$("bg").addEventListener("input", (e) => { S.settings.bg = e.target.value; save(); draw(); });
$("even").addEventListener("change", (e) => commit(() => { S.settings.even = e.target.checked; }));
$("clock").addEventListener("change", (e) => { S.settings.clock = e.target.checked; save(); draw(); });
$("shuffle").onclick = () => commit(() => { S.items.sort(() => Math.random() - 0.5); });
const clearAll = () => { if (S.items.length) { selected = null; commit(() => { S.items = []; }); } };
$("clearAll").onclick = clearAll;
$("startOver").onclick = clearAll;

$("bgSw").outerHTML = swatches("bg");

// ---------- tabs ----------
document.querySelector(".tabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]"); if (!b) return;
  for (const t of document.querySelectorAll("[data-tab]")) t.setAttribute("aria-selected", t === b);
  for (const p of document.querySelectorAll(".pane")) p.classList.toggle("on", p.id === "pane-" + b.dataset.tab);
});

// ---------- export ----------
$("export").onclick = async () => {
  await document.fonts.ready;
  const pending = S.items.filter((i) => i.kind === "pin").map((i) => img(i.src)).filter((r) => !r.ok)
    .map((r) => new Promise((res) => { r.el.addEventListener("load", res, { once: true }); r.el.addEventListener("error", res, { once: true }); }));
  await Promise.all(pending);
  const d = dev(), c = document.createElement("canvas");
  c.width = d.w; c.height = d.h;
  paint(c.getContext("2d"), d.w, d.h, { preview: false });
  c.toBlob((blob) => {
    const url = URL.createObjectURL(blob);
    $("outImg").src = url; $("dl").href = url;
    const file = new File([blob], "lockscreen.png", { type: "image/png" });
    const canShare = !!navigator.canShare?.({ files: [file] });
    $("share").hidden = !canShare;
    $("share").onclick = () => navigator.share({ files: [file] }).catch(() => {});
    $("outNote").textContent = canShare
      ? `${d.w}×${d.h} PNG for ${d.name}. Tap Save to Photos, then choose Save Image. Set it from Settings → Wallpaper.`
      : `${d.w}×${d.h} PNG for ${d.name}. Download it and AirDrop it to your phone, then set it from Settings → Wallpaper.`;
    $("dlg").showModal();
  }, "image/png");
};
$("closeDlg").onclick = () => $("dlg").close();

// ---------- branding ----------
{
  const b = window.LSM_CONFIG?.brand || {};
  if (b.accent) document.documentElement.style.setProperty("--acc", b.accent);
  if (b.name || b.logo) {
    $("brand").innerHTML = (b.logo ? `<span class="logo" role="img" aria-label="${esc(b.name || "Logo")}"></span>` : `<span class="plain">${esc(b.name)}</span>`) + "<small>Lock screen studio</small>";
    document.title = `${b.name ? b.name + " · " : ""}Lock screen maker`;
  }
}

// Brand colour swatches set the colour field next to them.
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-sw]"); if (!b) return;
  const input = $(b.dataset.sw); if (!input) return;
  input.focus(); input.value = b.dataset.c.toLowerCase();
  input.dispatchEvent(new Event("input", { bubbles: true }));
});

// ---------- boot ----------
syncLayoutControls();
renderBoards();
for (const f of new Set(S.items.filter((i) => i.kind === "text").map((i) => i.font).concat(S.draft.font))) loadFont(f);
document.fonts.ready.then(draw);
changed();
setInterval(() => { if (S.settings.clock) draw(); }, 30000);
}
