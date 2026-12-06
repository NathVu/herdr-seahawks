# Seahawks — Lumen Field Theme & Layout for Herdr

![Seahawks](preview.png)

A custom Seattle Seahawks **Lumen Field** theme, layout, and mod suite for [Herdr](https://herdr.dev) that turns multi-agent coding sessions into an interactive football roster, field view, and side-by-side Markdown Playbook.

## Highlights

- **College Navy & Action Green Palette (`themes/seahawks.json`):** `#002244` canvas/terminal background, `#001933` chrome, `#69be28` Action Green highlights, `#a5acaf` Wolf Grey, and `#f5c542` penalty-flag yellow.
- **Lumen Field Agent Map (`mods/seahawks-field`):**
  - Renders each agent as an animated Seahawks pixel-art player positioned by state (`idle` / `blocked` / `working` / `done`), with Offense (`QB` Orchestrator, `WR` Builder, `RB` Runner/Fixer, `TE` Architect, `OL` Helper/Blocker) and Defense (`S` Code Reviewer, `CB` Tester/QA, `LB` Monitor/Ops) positions.
  - Shows a Referee throwing a yellow penalty flag beside any `blocked` agent, mini `OL` sprites for live `hc` child sub-agents, multi-ball parallel drives, touchdown tracking, animated football passes, a **Roster** list toggle, a **`PASS`** handoff dialog (`hc read` tail + `git diff --stat`), and a **`+ DRAFT`** preset launcher.
  - Persistent per-pane/terminal position overrides stored in `$HERDR_APP_HOME/seahawks-roles.json` via right-click or pane header badge click.
- **Playbook Markdown Viewer (`mods/seahawks-playbook`):**
  - Terminal link handler (`link_handlers` + `link.js`) intercepts Cmd/Ctrl-clicked `.md`, `.markdown`, and `.mdx` paths/`file://` links and opens them in a right-hand split pane.
  - Toggle open/collapse from any terminal header's **`PLAN`** button or **`⌘⇧M`**, browse agent & workspace plans in **`Plans`**, jump sections via **`§`**, and switch between live-reloading **`Read`** (`TextView.markdown`) and editable **`Source`** (`Editor`).
- **Seahawks Chrome (`seahawks-brand`, `seahawks-tabs`, `seahawks-pane`, `seahawks-status`, `seahawks-toast`):**
  - Position & jersey badges in tabs and pane headers, live elapsed turn timer (`DRIVING · 2m 15s`), last-sent clock badge (`⏱ 3:41 PM`), uncommitted git diff counters on the **`Changes`** panel and status bar, and Seahawks-themed toast alerts.

## Install

Copy `layouts/seahawks.*`, `themes/seahawks.json`, and `mods/seahawks-*` into your Herdr config directory (`~/.config/herdr-app`), optionally merge `keys.json` into `~/.config/herdr-app/keys.json`, and switch to `seahawks`:

```sh
./install.sh
herdr-app do layout.switch --name seahawks
```

Or run `herdr-app check ~/.config/herdr-app/mods/<name>` to verify each mod before switching.
