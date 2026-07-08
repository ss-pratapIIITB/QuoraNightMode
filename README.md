# Nocturne — Night Mode for the Web

A generic, soothing night mode for **any** page. Nocturne gives you a **warm dark
reading mode** and an independent **blue-light / warmth control**, so late-night
browsing is easy on the eyes without the harsh, washed-out look of naive dark
modes.

It began life as a one-site Quora hack; it is now a universal engine.

![icon](icons/icon128.png)

## What makes it different

Most "dark mode" extensions flip the whole page with `filter: invert()`. That's
fast but it wrecks photos, logos, gradients and already-dark sites. Nocturne
instead **reads the colors a site actually declares and rewrites each one**:

- **Backgrounds** are darkened, **text** is lightened, and **hue is preserved**,
  so brand colors and syntax highlighting still look like themselves.
- **Images, SVGs, videos and gradients are never inverted** — they render as
  authored (photos can be gently dimmed if you like).
- **Already-dark sites are detected** and left dark instead of being blown out.
- **Warmth is a real color-temperature layer** — baked into the dark palette and
  also available as a standalone blue-light slider for pages you keep light.

This design was chosen after surveying 100+ real sites: only ~35% ship any dark
mode, 74% use inline styles (which defeat naive stylesheet injection), 67% embed
inline SVGs and 44% use background-images (which naive inversion breaks), and
~46% already have dark regions somewhere. The rewrite-the-colors approach is what
holds up across that spread.

## Modes

| Mode | What it does | Good for |
|------|--------------|----------|
| **Warm dark** | Full color-transform dark theme with amber warmth | Night reading |
| **Blue-light only** | No inversion — just a warm/dim overlay over the page as-is | Bright pages you want to keep light |
| **Off** | Nothing | Per-site opt-out |

Set a global default, override per-site from the popup (Auto / Dark / Warm /
Off), and optionally **auto-enable on a night schedule**.

## Install (unpacked)

1. Clone this repo.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select this folder.
5. Pin the moon icon. Click it to choose modes and adjust warmth/brightness.
   Hotkey **Alt+Shift+N** cycles dark → warm → off.

No build step — it's plain JS/CSS. The icons are already committed; regenerate
them with `npm run icons` if you tweak the design.

## How it works

```
manifest.json            MV3, content scripts at document_start, <all_urls>
src/content/fouc.js      Flash-of-white guard painted before first paint
src/engine/color.js      Pure color math: parse any CSS color → dark/warm transform
src/engine/css.js        The engine: stylesheet + inline + CSS-var rewriting,
                         gradient/shadow handling, shadow-DOM, MutationObserver,
                         warm/dim overlay
src/common/settings.js   Settings model (global + per-site + schedule)
src/content/content.js   Orchestrator: resolve mode, apply, stay in sync
src/background/          Service worker: cross-origin CSS fetch + hotkey toggle
src/popup/ src/options/  UI
```

Cross-origin `<link>` stylesheets can't be read from the page (CORS on
`cssRules`), so the service worker refetches their text and the engine themes
them too.

## Development & testing

The correctness-critical color and value-rewriting logic is pure and unit-tested
under Node — no browser needed:

```
npm test
```

For end-to-end visual checks, load the extension and open `test/fixture.html`
(via a `file://` URL or any local server). It exercises the hard cases: inline
styles, gradients, inline SVG, CSS custom properties, form controls, shadow DOM,
and a node inserted after load.

## Known limitations (roadmap)

- `@layer` and `@container` rules are themed best-effort.
- Canvas/WebGL content isn't recolored (only optionally dimmed).
- Very large SPAs rebuild on a debounce; extreme DOM churn may lag briefly.
- A per-site "static override CSS" slot for hand-tuning is planned.
