#!/usr/bin/env python3
"""Lock screen maker: a tiny local server.

Serves the editor and fetches public Pinterest boards (pins + images) on its
behalf, since a browser page can't read Pinterest directly.

    python3 server.py          # http://localhost:8765 (this Mac only)
    python3 server.py --lan    # also reachable from your phone on the same Wi-Fi
"""
import json
import os
import re
import socket
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("PORT", "8765"))
ROOT = os.path.dirname(os.path.abspath(__file__))
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 "
      "(KHTML, like Gecko) Version/17.0 Safari/605.1.15")
MAX_PINS = 400

_img_cache = {}
_img_order = []
_cache_lock = threading.Lock()
IMG_CACHE_MAX = 600


def http_get(url, accept="*/*", extra=None, timeout=20):
    headers = {"User-Agent": UA, "Accept": accept}
    if extra:
        headers.update(extra)
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(), r.headers.get("Content-Type", ""), r.geturl()


def parse_board(text):
    """Return (username, board_slug) from a board URL, pin.it link or 'user/board'."""
    text = (text or "").strip()
    if not text:
        raise ValueError("Paste a board link first.")
    if re.match(r"^(https?://)?pin\.it/", text):
        url = text if text.startswith("http") else "https://" + text
        _, _, final = http_get(url, accept="text/html")
        text = final
    if "://" in text or text.startswith("www.") or "pinterest." in text.split("/")[0]:
        if "://" not in text:
            text = "https://" + text
        u = urllib.parse.urlparse(text)
        if "pinterest." not in u.netloc:
            raise ValueError("That doesn't look like a Pinterest link.")
        parts = [p for p in u.path.split("/") if p]
    else:
        parts = [p for p in text.split("/") if p]
    if len(parts) < 2 or parts[0] in ("pin", "search", "ideas"):
        raise ValueError("Use a board link, like pinterest.com/yourname/board-name")
    return parts[0], parts[1]


def pin_record(p):
    imgs = p.get("images") or {}
    best = imgs.get("736x") or imgs.get("564x") or imgs.get("474x") or imgs.get("orig") or imgs.get("236x")
    if not best or not best.get("url"):
        return None
    w, h = best.get("width") or 0, best.get("height") or 0
    if not w or not h:
        return None
    return {
        "id": str(p.get("id")),
        "src": best["url"],
        "w": w,
        "h": h,
        "color": p.get("dominant_color") or "#888888",
        "title": (p.get("title") or p.get("grid_title") or p.get("description") or "")[:140],
    }


def fetch_board(text):
    user, slug = parse_board(text)
    # 1) Widget endpoint: board id, name, and a first batch of pins.
    url = f"https://widgets.pinterest.com/v3/pidgets/boards/{urllib.parse.quote(user)}/{urllib.parse.quote(slug)}/pins/"
    try:
        body, _, _ = http_get(url, accept="application/json")
        data = json.loads(body).get("data") or {}
    except urllib.error.HTTPError as e:
        if e.code == 404:
            raise ValueError("Board not found. Is it public, and is the link right?")
        raise
    board = data.get("board") or {}
    pins, seen = [], set()

    def add(raw):
        rec = pin_record(raw)
        if rec and rec["id"] not in seen:
            seen.add(rec["id"])
            pins.append(rec)

    # 2) The board feed pages through everything; fall back to the widget batch.
    board_id = board.get("id")
    feed_ok = False
    if board_id:
        bookmark = None
        source = f"/{user}/{slug}/"
        try:
            for _ in range(30):
                opts = {"board_id": board_id, "board_url": source, "page_size": 50,
                        "field_set_key": "react_grid_pin"}
                if bookmark:
                    opts["bookmarks"] = [bookmark]
                q = urllib.parse.urlencode({"source_url": source,
                                            "data": json.dumps({"options": opts, "context": {}})})
                body, _, _ = http_get("https://www.pinterest.com/resource/BoardFeedResource/get/?" + q,
                                      accept="application/json",
                                      extra={"X-Pinterest-PWS-Handler": "www/[username]/[slug].js"})
                rr = json.loads(body).get("resource_response") or {}
                for raw in rr.get("data") or []:
                    if isinstance(raw, dict) and raw.get("type", "pin") == "pin":
                        add(raw)
                feed_ok = True
                bookmark = rr.get("bookmark")
                if not bookmark or bookmark == "-end-" or len(pins) >= MAX_PINS:
                    break
        except Exception as e:  # feed is unofficial; keep whatever we have
            print("board feed fell back:", e, file=sys.stderr)
    if not feed_ok or not pins:
        for raw in data.get("pins") or []:
            add(raw)
    if not pins:
        raise ValueError("No images found on that board.")
    return {
        "key": f"{user}/{slug}",
        "name": board.get("name") or slug.replace("-", " "),
        "user": user,
        "count": len(pins),
        "pins": pins[:MAX_PINS],
    }


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, fmt, *args):
        if "/img?" not in (args[0] if args else ""):
            sys.stderr.write("  " + fmt % args + "\n")

    def send_json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(u.query)
        if u.path == "/api/board":
            try:
                self.send_json(200, fetch_board(qs.get("url", [""])[0]))
            except ValueError as e:
                self.send_json(400, {"error": str(e)})
            except Exception as e:
                self.send_json(502, {"error": f"Couldn't reach Pinterest ({e})."})
            return
        if u.path == "/img":
            return self.proxy_image(qs.get("u", [""])[0])
        if u.path in ("/server.py",) or u.path.endswith(".command"):
            self.send_error(404)
            return
        return super().do_GET()

    def proxy_image(self, src):
        p = urllib.parse.urlparse(src)
        if p.scheme != "https" or p.netloc != "i.pinimg.com":
            self.send_error(400, "Only Pinterest images")
            return
        with _cache_lock:
            hit = _img_cache.get(src)
        if not hit:
            try:
                body, ctype, _ = http_get(src, accept="image/*")
            except Exception:
                self.send_error(502)
                return
            hit = (body, ctype or "image/jpeg")
            with _cache_lock:
                _img_cache[src] = hit
                _img_order.append(src)
                while len(_img_order) > IMG_CACHE_MAX:
                    _img_cache.pop(_img_order.pop(0), None)
        body, ctype = hit
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "public, max-age=604800")
        self.end_headers()
        self.wfile.write(body)


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except Exception:
        return None
    finally:
        s.close()


def main():
    lan = "--lan" in sys.argv
    host = "0.0.0.0" if lan else "127.0.0.1"
    srv = ThreadingHTTPServer((host, PORT), Handler)
    local = f"http://localhost:{PORT}"
    print(f"\n  Lock screen maker is running at {local}")
    if lan:
        ip = lan_ip()
        if ip:
            print(f"  On your iPhone (same Wi-Fi):    http://{ip}:{PORT}")
    print("  Press Ctrl+C to stop.\n")
    if "--no-open" not in sys.argv:
        threading.Timer(0.6, lambda: webbrowser.open(local)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
