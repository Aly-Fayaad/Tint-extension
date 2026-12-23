# Tint

A lightweight Chrome (Manifest V3) extension that recolors any website with luminance-preserving OKLCH computed-style remapping. Themes are saved per site and applied automatically on every visit — no CSS required, zero external network requests, and zero analytics.

<img width="1281" height="855" alt="image" src="https://github.com/user-attachments/assets/3116cd50-6de5-4c35-b15d-854edf2536b0" />


## Install & Run

1. Build the extension:
   ```bash
   npm install
   npm run build
   ```
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `dist/`.
3. Open any website and click the **Tint** icon (or press `Alt+Shift+D`) to toggle and customize.

Commands: `npm test` (Vitest) · `npm run typecheck` · `npm run build`

## How It Works

Instead of blanket rules like `div { background: #111 }`, Tint reads each element's computed colors, converts them to OKLCH, maps backgrounds/text/accents/borders onto the theme's ramps, enforces WCAG contrast (`4.5:1` / `3:1` for large text), and applies reusable `data-tint-*` attributes inside a single `<style id="tint-style">` (plus `adoptedStyleSheets` for open Shadow DOM).

- `chrome.storage.sync` stores per-site themes and global settings; `chrome.storage.local` caches pre-paint colors to avoid white flashes at `document_start`.
- Media (`img`, `video`, `canvas`, `picture`) and elements with `background-image` are left untouched (with optional image brightness dimming from `80%` to `100%`).
- `Alt+Shift+D` toggles the theme on the active site.

## Permissions

- `storage` — persist per-site themes, settings, and the pre-paint cache.
- `activeTab` — read the active tab's URL/favicon and apply live updates.
- `scripting` — inject the content script into tabs open before install.
- `<all_urls>` content script & `commands` key — auto-apply themes at `document_start` and bind `Alt+Shift+D`.

## Limitations

- **Restricted pages & PDFs**: Chrome blocks extensions on `chrome://`, the Chrome Web Store, New Tab pages, and built-in PDF viewers. Tint shows a notice in the popup for these.
- **Closed Shadow DOM & cross-origin CSS**: Open shadow roots and same-origin iframes are supported, but `closed` shadow roots cannot be accessed and cross-origin stylesheets cannot have `:root` CSS variables read via `cssRules`.
- **Gradients & background images**: Elements with `background-image` (URLs or CSS gradients) are intentionally skipped to preserve artwork and textures, which can leave some gradient banners or cards bright.
- **`:hover` / `:focus` states**: Computed styles capture an element's current state, so pure CSS pseudo-class color rules (without CSS variables or class/style mutations) aren't rewritten ahead of time.
- **Very dynamic or huge SPAs**: To keep pages responsive, DOM mutation sweeps cap descendant scans at 400 elements per mutated subtree, so massive single-batch DOM insertions may briefly miss deeply nested nodes until updated.
- **Already-dark detection**: Auto-applied global themes skip pages whose computed `body`/`html` lightness is below `0.25`; toggle Tint on manually in the popup to override.
- **Pre-paint timing**: The early theme cache loads asynchronously via `chrome.storage.local`, which is very fast (a few ms) but can still briefly flicker on ultra-fast cached local pages.
- **Sync storage limits**: `chrome.storage.sync` enforces Chrome's per-account quota (~100 KB total), which fits hundreds of sites comfortably but isn't unlimited.
- **Single-level undo**: The popup keeps one undo step for the current session only.
