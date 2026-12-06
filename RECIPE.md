# Seahawks

A Seattle Seahawks **Lumen Field** multi-agent layout and theme (`#002244` College Navy, `#69be28` Action Green, `#a5acaf` Wolf Grey, `#f5c542` Gold) featuring a live animated football field agent map, functional Offense/Defense agent roles, ball-passing task handoffs, Referee penalty-flag alerts, pane turn timers, git diff status counters, and a split-right Markdown Playbook viewer.

![Seahawks](preview.png)

## What you see

- **Palette (`themes/seahawks.json`):** `#001224` `canvas`, `#001933` `chrome`, `#002244` `background`, `#072d54` `surface`, `#0d3a68` `raised`, `#69be28` `accent` / `solid` / `working`, `#f5c542` `blocked`, `#a5acaf` `muted` / `idle`.
- **Left Sidebar (`284px`, collapsible to `76px` on macOS / `44px` elsewhere):**
  - **Brand header (`46px`, `seahawks-brand`):** Pixel hawk emblem, `SEAHAWKS 12` badge, `Lumen Field` subtitle, quick-switcher trigger, and sidebar collapse button.
  - **Spaces list (`132px`, shipped `spaces` mod):** Compact space rows.
  - **Lumen Field (`seahawks-field`):** Green striped football field with `SEATTLE 12` and `END ZONE` boxes, drive state pill (`HUDDLE`, `DRIVING`, `NO-HUDDLE · N`), daily touchdown counter, `PASS`, `+ DRAFT`, and `ROSTER`/`FIELD` toggle buttons, plus animated pixel players grouped horizontally inside yardage bands and a bottom play-log strip.
  - **Footer (`64px`, `seahawks-brand` with `{ "footer": true }`):** Settings and Add machine buttons.
- **Main Area:**
  - **Tab Bar (`42px`, `seahawks-tabs`):** Tabs showing jersey badge (`🏈 POS #NUM`), title, spinner / `FLAG` / `TD` badge, `+` new-menu trigger, `Files` button, and `Changes` button with uncommitted file count pill.
  - **Work Body (`padding: 8`, `gap: 8`):** Active tab's panes (`10px` radius, `1px` border, `accent` focus outline, `28px` top `seahawks-pane` header showing role badge, `🏈 BALL` / `⚡ ROUTE` chip, `⏱ HH:MM` last-sent clock, `DRIVING · duration` / `READY` / `AUDIBLE!` / `TOUCHDOWN!` chip, and `📋 PLAN` toggle) plus the toggleable right drawer (`368px`, resizable `280px–900px`) stacking shipped `files` and `changes`.
  - **Status Bar (`28px`, `seahawks-status`):** `SEAHAWKS 12TH MAN` pill, machine/branch indicators, roster count, ball holder & sent time, touchdown tally, clickable `🚩 FLAG` jumper, clickable `N Δ +add −del` git summary pill, `🏈 PASS BALL`, and command palette hint.
- **Toast & Playbook (`seahawks-toast`, `seahawks-playbook`):** Seahawks-badged notifications (`PLAYBOOK`, `TOUCHDOWN`, `FLAG`, `TURNOVER`) and a split-right Markdown reader/editor with `📚 Plans` discovery, `§` heading outline bar, `● LIVE` auto-reload badge, and `Read` / `Source` modes.

## How it behaves

- **Agent states on Field & Pane Header:**
  - `idle` → Top band (`0.22`), breathing loop animation, pane chip `READY`, field banner `HUDDLE` when no agent works.
  - `working` → Mid-lower band (`0.60`), running leg/arm loop, spinner + live elapsed timer (`DRIVING · 1m 24s` or `AUDITING · …` for defense roles); multiple working agents spawn separate footballs (`NO-HUDDLE`).
  - `blocked` → Mid-upper band (`0.43`), Referee sprite (`drawRef`) tossing a flashing yellow penalty flag beside the player, `AUDIBLE!` / `REVIEW FLAG!` chip, and clickable `🚩 FLAG` badge in status bar.
  - `done` → Goal-line band (`0.84`), green jersey with rising confetti (`TOUCHDOWN!` / `PLAY CLEARED!`), incrementing daily touchdowns in `localStorage` (`seahawks.td`) when transitioning from `working`.
- **Clicks & Keyboard Shortcuts:**
  - Left-clicking a player throws an animated pass and runs `pane.focus`; right-clicking a player (or clicking a pane/roster position badge) opens `renderRolePicker()` (`265×390`) to override role per pane/terminal and persist `$HERDR_APP_HOME/seahawks-roles.json`.
  - Clicking **`📋 PLAN`** (or **`⌘⇧M`**) splits `seahawks-playbook` to the right or collapses it (`pane.close`); **`⌘+click`** on any `.md`/`.markdown`/`.mdx` terminal path or `file://` URL opens/updates `seahawks-playbook` in place via `link.js`.
  - **`⌘⇧G`** / **`⌘⇧E`** (or top-right `Changes` / `Files` buttons) toggle the right-hand diff/files drawer via `seahawks-status` `nextCommand()`; **`⌘⇧A`** opens a new `agy` tab.

## Built from

- **Layout:** `layouts/seahawks.json` (`preview: "layouts/seahawks.svg"`, `theme: "seahawks"`, `toast: "seahawks-toast"`, `link_handlers: ["seahawks-playbook"]`).
- **Theme:** `themes/seahawks.json`.
- **Mods & Shipped Dependencies:**
  - Uses shipped `spaces`, `files`, `changes`, `new-menu`, `picker`, `machine-add`, `menu`, and `mods/workspace-chrome/*.svg` / `mods/pane/*.svg` / `mods/files/file.svg` / `mods/changes/changes.svg` icons.
  - Custom mods: `seahawks-brand`, `seahawks-field` (`main.js`, `field.js`, `player.js`, `roles.js`), `seahawks-pane`, `seahawks-playbook` (`main.js`, `link.js`), `seahawks-status`, `seahawks-tabs`, `seahawks-toast`.
- **Herdr APIs & External Tools:** Uses `agents()`, `terminals()`, `panes()`, `spaces()`, `focused()`, `layout()`, `theme()`, `settings()`, `shared()`/`setShared()`, `setAgentOrder()`, `openOverlay()`/`closeOverlay()`, `nextCommand()`, `readTextFile()`/`writeTextFile()`, `watchFolder()`, `knownAgents()`, `checking()`, `run()`, `hc` (`read`, `send`), and `exec` (`sh`, `git` read-only status/diff, `open`/`xdg-open` for external links).

## Watch out

- Guard side effects, timers, `watchFolder()`, `exec`, and `hc` behind `if (checking()) return;` so `herdr-app check` executes cleanly without warnings.
- Never call `cx.notify()` synchronously inside `render(cx)`, and split large Markdown documents into section chunks (`splitMarkdownChunks`) with `.raw_html(false)` so `TextView.markdown` never drops long files.
- Keep `overflow_y_scrollbar()` out of auto-sizing `v_flex()` overlays like `renderRolePicker()` (`390px` fixed popup), or GPUI collapses the list to `0px`.
- When `shared("workspace.panels")` is `[]` (e.g. skipped onboarding), `seahawks-tabs` falls back to `["files", "changes"]` so diff and file buttons remain accessible.

## Done when

- `herdr-app check` passes with exit code `0` on `seahawks-brand`, `seahawks-field`, `seahawks-pane`, `seahawks-playbook`, `seahawks-status`, `seahawks-tabs`, and `seahawks-toast`.
- `herdr-app do layout.switch --name seahawks` succeeds and `herdr-app status` reports `"layout": "seahawks"` and `"errors": []`.
- Visual inspection of `preview.png` shows the Lumen Field sidebar, tab position pills, pane timer/status bar, and Playbook Markdown viewer aligned cleanly with zero clipping.
