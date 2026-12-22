# Lock screen maker

Make iPhone lock screen wallpapers from your public Pinterest boards. Pins are laid out in a
Pinterest-style grid, you can add text cards, drag tiles around to rearrange them, and export a
PNG at your phone's exact screen size.

The app has two parts:

- **The page** (`index.html`, `app.js`, `config.js` and the icons). It's hosted on GitHub Pages.
- **The board service** (`worker/worker.js`). It fetches Pinterest boards and images for the page.
  It runs as a free Cloudflare Worker. On a Mac, `server.py` can do the same job instead.

## One-time setup

### 1. Board service on Cloudflare (free)

1. Sign up or sign in at <https://dash.cloudflare.com>.
2. Open **Workers & Pages** → **Create** → **Create Worker** (the "Hello World" starter is fine).
   Name it `lockscreen` and click **Deploy**.
3. Click **Edit code**, delete everything in the editor, paste in the whole of `worker/worker.js`,
   then click **Deploy**.
4. Copy the Worker's address. It looks like `https://lockscreen.YOUR-NAME.workers.dev`.
5. Check it: open `https://lockscreen.YOUR-NAME.workers.dev/api/board?url=YOUR-PINTEREST-NAME/BOARD-NAME`.
   You should see a page of text listing pins. If you see an error mentioning Pinterest, Pinterest
   may be blocking Cloudflare. Running `server.py` on your Mac still works.

### 2. The page on GitHub Pages (free, public repository)

1. Sign up or sign in at <https://github.com>.
2. Create a new repository named `lockscreen-maker`. Make it **Public**, which free GitHub Pages
   requires.
3. On the new repository's page, click **uploading an existing file**. Drag in everything in this
   folder, including the `worker` folder, then click **Commit changes**.
4. Open `config.js` on GitHub, click the pencil to edit, and paste your Worker address into
   `apiBase`, for example `apiBase: "https://lockscreen.YOUR-NAME.workers.dev",`. Commit.
5. Go to **Settings** → **Pages**. Under "Build and deployment", choose **Deploy from a branch**,
   branch **main**, folder **/ (root)**, then **Save**.
6. After a minute or two, the app is at `https://YOUR-GITHUB-NAME.github.io/lockscreen-maker/`.

### 3. On your iPhone

Open that address in **Safari**, tap **Share** → **Add to Home Screen**. It opens like an app.
To save a wallpaper, tap **Export PNG** → **Save to Photos** → **Save Image**. Then set it in
Settings → Wallpaper.

## Running it on a Mac instead

Double-click `Start Lock Screen Maker.command`, or run `python3 server.py`. Leave `apiBase`
empty in `config.js` to use the Mac server.

## Branding

Styled after the Elena Monroe Photography brand guide:
- **Colours:** Midnight, Ivory, Linen, Charcoal, Driftwood and Fog.
- **Type:** DM Sans and Roboto Mono (no Instrument Serif).
- **Logo:** the wordmark in `logo.svg`.

The brand colours are also one-tap swatches for text cards and the wallpaper background.
The palette lives at the top of the `<style>` in `index.html`. The name and logo file are set
in `config.js`.

## Notes

- Board loading uses Pinterest's public board feeds, not an official API. If Pinterest changes
  them, loading can break until the code is updated.
- Your wallpapers and loaded boards are saved in the browser on each device, not online.
