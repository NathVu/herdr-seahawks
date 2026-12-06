import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, TextView, Editor, EditorState, ScrollHandle } from "gpui-base";
import {
  props,
  theme,
  settings,
  shared,
  setShared,
  spaces,
  focused,
  exec,
  readTextFile,
  writeTextFile,
  watchFolder,
  home,
  window,
  checking,
  nextCommand,
} from "herdr";

const MD_RE = /\.(md|markdown|mdx)$/i;
const PLAN_NAME_RE = /(?:^|\/)(?:plan|implementation_plan|walkthrough|task|todo|spec|roadmap|runbook|architecture)[^/]*\.(?:md|markdown|mdx)$/i;

function basename(path) {
  const parts = String(path || "").split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || "Playbook";
}

function dirname(path) {
  if (!path) return "";
  const idx = path.lastIndexOf("/");
  return idx > 0 ? path.slice(0, idx) : "/";
}

function shortPath(path, h = home()) {
  if (!path) return "";
  if (h && path === h) return "~";
  if (h && path.startsWith(h + "/")) return "~" + path.slice(h.length);
  return path;
}

function relTime(epochSec) {
  if (!epochSec) return "";
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - epochSec);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

// Split long Markdown documents into section chunks so TextView never silently drops large docs.
function splitMarkdownChunks(md, maxChars = 1400) {
  const text = String(md || "").trim();
  if (!text) return ["_Empty markdown file_"];
  if (text.length <= maxChars) return [text];

  const lines = text.split("\n");
  const chunks = [];
  let buf = [];
  let len = 0;
  let inFence = false;

  const flush = () => {
    const joined = buf.join("\n").trim();
    if (joined) chunks.push(joined);
    buf = [];
    len = 0;
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const isHeading = !inFence && /^#{1,3}\s/.test(line);
    const isBlankBreak = !inFence && line.trim() === "";
    if ((isHeading && len > 180) || (isBlankBreak && len >= maxChars)) {
      flush();
      if (isBlankBreak) continue;
    }
    buf.push(line);
    len += line.length + 1;
    if (!inFence && len >= maxChars * 1.4 && !/^\s*[-*+]|\d+\./.test(line)) {
      flush();
    }
  }
  flush();
  return chunks.length ? chunks : ["_Empty markdown file_"];
}

function extractOutline(chunks) {
  const out = [];
  chunks.forEach((chunk, chunkIdx) => {
    let inFence = false;
    for (const line of chunk.split("\n")) {
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      const m = line.match(/^(#{1,3})\s+(.+?)\s*#*$/);
      if (m) {
        out.push({ level: m[1].length, title: m[2].replace(/`/g, ""), chunkIdx });
      }
    }
  });
  return out;
}

function resolveInnerLink(url, currentFile, cwd) {
  if (!url) return null;
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) return { external: trimmed };
  if (trimmed.startsWith("#")) return null;

  let path = trimmed;
  if (path.startsWith("file://")) {
    let rest = path.slice("file://".length);
    if (rest.startsWith("localhost/")) rest = rest.slice("localhost".length);
    else if (!rest.startsWith("/")) return { external: trimmed };
    try {
      path = decodeURIComponent(rest);
    } catch {
      path = rest;
    }
  }

  path = path.replace(/#[^#]*$/, "").replace(/:\d+(?::\d+)?$/, "");
  if (path.startsWith("~/")) {
    const h = home();
    if (h) path = `${h.replace(/\/+$/, "")}/${path.slice(2)}`;
  } else if (!path.startsWith("/")) {
    const base = currentFile ? dirname(currentFile) : cwd;
    if (base) path = `${base.replace(/\/+$/, "")}/${path.replace(/^\.\//, "")}`;
  }

  if (MD_RE.test(path)) return { markdown: path };
  return { external: trimmed };
}

function pushRecent(entry) {
  const prev = Array.isArray(shared("seahawks.playbook.recent")) ? shared("seahawks.playbook.recent") : [];
  const next = [entry, ...prev.filter((item) => !(item?.file === entry.file && (item?.on ?? null) === (entry.on ?? null)))].slice(0, 15);
  setShared("seahawks.playbook.recent", next);
}

const DISCOVER_SCRIPT = `
CWD="$1"
H="$2"
stat_emit() {
  local group="$1" p="$2" m=""
  [ -f "$p" ] || return
  m=$(stat -f "%m" "$p" 2>/dev/null || stat -c "%Y" "$p" 2>/dev/null || echo 0)
  printf "%s\\t%s\\t%s\\n" "$m" "$group" "$p"
}
if [ -n "$H" ] && [ -d "$H/.gemini/antigravity-cli/brain" ]; then
  find "$H/.gemini/antigravity-cli/brain" -maxdepth 2 -type f \\( -iname "*.md" -o -iname "*.markdown" \\) ! -path "*/.system_generated/*" ! -path "*/.user_uploaded/*" 2>/dev/null | head -n 40 | while IFS= read -r p; do stat_emit "agent" "$p"; done
fi
if [ -n "$H" ] && [ -d "$H/.claude/plans" ]; then
  find "$H/.claude/plans" -maxdepth 2 -type f \\( -iname "*.md" -o -iname "*.markdown" \\) 2>/dev/null | head -n 30 | while IFS= read -r p; do stat_emit "agent" "$p"; done
fi
if [ -n "$CWD" ] && [ -d "$CWD" ]; then
  find "$CWD" -maxdepth 3 \\( -name .git -o -name node_modules -o -name target -o -name dist -o -name build -o -name .next -o -name .venv \\) -prune -o -type f \\( -iname "*.md" -o -iname "*.markdown" \\) -print 2>/dev/null | head -n 60 | while IFS= read -r p; do stat_emit "workspace" "$p"; done
fi
`;

export default class SeahawksPlaybook extends View {
  init(initialProps, cx) {
    let rawProps = props() ?? initialProps ?? {};
    if (typeof rawProps === "string") {
      try { rawProps = JSON.parse(rawProps); } catch { rawProps = {}; }
    }
    this.h = cx.focus_handle();
    this.uid = Math.random().toString(36).slice(2, 8);
    this.loadSeq = 0;
    this.file = rawProps?.file ?? null;
    this.on = rawProps?.on ?? null;
    this.cwd = rawProps?.cwd ?? null;
    this.tab = rawProps?.tab ?? null;
    const initTabId = this.activeTabId();
    const existingSharedSeq = Number(shared(`seahawks.playbook.${initTabId}`)?.seq) || 0;
    this.lastSeq = rawProps?.seq ? Number(rawProps.seq) : existingSharedSeq;
    this.mode = "read";
    this.showShelf = !this.file;
    this.showOutline = false;
    this.scroll = ScrollHandle.new();
    this.content = "";
    this.savedContent = "";
    this.loading = false;
    this.error = null;
    this.notice = null;
    this.history = [];
    this.plans = [];
    this.discovering = false;
    this.watch = null;
    this.watchDir = null;
    this.editor = null;
    this.viewW = 0;

    if (checking()) return;

    cx.spawn(async (cx) => {
      for (;;) {
        const cmd = await nextCommand();
        if (cmd === "focus") {
          this.h.focus();
          cx.notify();
        }
      }
    });

    cx.timer.every(200, (cx) => {
      if (window()?.visible === false) return;
      this.syncShared(cx);
    });

    cx.timer.every(1500, (cx) => {
      if (window()?.visible === false) return;
      if (this.file && !this.isDirty() && !this.loading) {
        this.reloadQuiet(cx);
      }
    });

    if (this.file) {
      this.openFile(this.file, { on: this.on, recordHistory: false, publish: true }, cx);
    } else if (rawProps?.autoPick) {
      if (rawProps?.lastFile) {
        cx.spawn(async (cx) => {
          const exists = await readTextFile(rawProps.lastFile, { on: this.on }).catch(() => null);
          if (exists !== null && !this.file) {
            this.openFile(rawProps.lastFile, { on: this.on, recordHistory: false, publish: true }, cx);
            this.refreshPlans(cx, { autoOpenLatest: false });
          } else {
            this.refreshPlans(cx, { autoOpenLatest: true });
          }
        });
      } else {
        this.refreshPlans(cx, { autoOpenLatest: true });
      }
    } else {
      this.refreshPlans(cx, { autoOpenLatest: false });
    }
  }

  close() {
    this.watch?.cancel?.();
    this.watch = null;
    this.editor?.release?.();
    this.editor = null;
  }

  activeTabId() {
    if (this.tab) return this.tab;
    const f = focused();
    if (f?.tab) return f.tab;
    return spaces().find((s) => s.active)?.tabs?.find((t) => t.selected)?.id ?? "global";
  }

  isDirty() {
    if (this.mode !== "source" || !this.editor) return false;
    return this.editor.value() !== this.savedContent;
  }

  rebuildEditor() {
    this.editor?.release?.();
    this.editor = null;
    if (this.mode !== "source" || !this.file) return;
    const t = theme();
    const s = settings();
    this.editor = EditorState.new({
      language: "markdown",
      readonly: false,
      value: this.content || "",
      font_family: s?.font_family ?? "Menlo",
      syntax: {
        heading: "#69be28",
        strong: "#f5c542",
        emphasis: "#a5acaf",
        code: t.ansi6 ?? "#38bdf8",
        quote: t.muted,
        list: "#69be28",
        link: t.ansi4 ?? "#60a5fa",
        keyword: t.ansi5 ?? "#c084fc",
        comment: t.dim,
      },
    });
  }

  startWatch(filePath, cx) {
    if (checking() || this.on || !filePath) {
      this.watch?.cancel?.();
      this.watch = null;
      this.watchDir = null;
      return;
    }
    const dir = dirname(filePath);
    if (!dir || dir === this.watchDir) return;
    this.watch?.cancel?.();
    this.watchDir = dir;
    const targetDir = dir;
    cx.spawn(async (cx) => {
      try {
        while (this.watchDir === targetDir && this.file && !this.on) {
          const w = watchFolder(targetDir);
          this.watch = w;
          const changed = await w;
          if (this.watchDir !== targetDir) break;
          if (changed.length && this.file && !this.isDirty()) {
            await this.reloadQuiet(cx);
          }
        }
      } catch {
        if (this.watchDir === targetDir) {
          this.watch = null;
          this.watchDir = null;
        }
      }
    });
  }

  async reloadQuiet(cx) {
    if (!this.file || checking()) return;
    try {
      const text = await readTextFile(this.file, { on: this.on });
      if (text === null || text === this.savedContent) return;
      this.content = text;
      this.savedContent = text;
      this.error = null;
      if (this.mode === "source") this.rebuildEditor();
      cx.notify();
    } catch {
      // Ignore transient atomic-write read errors while an agent updates the plan
    }
  }

  openFile(filePath, opts, cx) {
    if (!filePath || checking()) return;
    const { on = this.on, recordHistory = true, publish = true, notice = null, fromRender = false } = opts ?? {};
    if (recordHistory && this.file && this.file !== filePath) {
      this.history = [...this.history.slice(-14), { file: this.file, on: this.on }];
    }
    this.file = filePath;
    this.on = on ?? null;
    this.loading = true;
    this.error = null;
    this.notice = notice;
    this.showShelf = false;

    const tabId = this.activeTabId();
    const title = basename(filePath);
    if (!fromRender) {
      pushRecent({ file: filePath, on: this.on, title, ts: Date.now() });
    }
    if (publish && !fromRender) {
      const prevSeq = Number(shared(`seahawks.playbook.${tabId}`)?.seq) || 0;
      this.lastSeq = Math.max(Date.now(), prevSeq + 1, (this.lastSeq || 0) + 1);
      setShared(`seahawks.playbook.${tabId}`, {
        file: filePath,
        on: this.on,
        cwd: this.cwd,
        title,
        seq: this.lastSeq,
      });
    }

    this.startWatch(filePath, cx);
    if (!fromRender) cx.notify();

    const loadingTarget = filePath;
    const reqId = (this.loadSeq = (this.loadSeq || 0) + 1);
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(loadingTarget, { on: this.on });
        if (this.loadSeq !== reqId || this.file !== loadingTarget) return;
        if (text === null) {
          this.error = `File not found: ${shortPath(loadingTarget)}`;
          this.content = "";
          this.savedContent = "";
        } else if (text.includes("\0")) {
          this.error = "Binary file cannot be rendered as Markdown.";
          this.content = "";
          this.savedContent = "";
        } else {
          this.content = text;
          this.savedContent = text;
          this.error = null;
          if (this.mode === "source") this.rebuildEditor();
        }
      } catch (e) {
        if (this.loadSeq === reqId && this.file === loadingTarget) {
          this.error = `Could not read ${shortPath(loadingTarget)}: ${String(e)}`;
        }
      } finally {
        if (this.loadSeq === reqId && this.file === loadingTarget) {
          this.loading = false;
          cx.notify();
        }
      }
    });
  }

  refreshPlans(cx, { autoOpenLatest = false } = {}) {
    if (checking() || this.discovering) return;
    this.discovering = true;
    cx.notify();

    const cwd = this.cwd ?? focused()?.cwd ?? spaces().find((s) => s.active)?.folder ?? "";
    const h = home() ?? "";
    cx.spawn(async (cx) => {
      try {
        const res = await exec("sh", ["-c", DISCOVER_SCRIPT, "seahawks-plans", cwd, h], { on: this.on });
        const seen = new Set();
        const items = [];
        for (const line of (res?.stdout ?? "").split("\n")) {
          if (!line.trim()) continue;
          const [mtimeStr, group, ...rest] = line.split("\t");
          const path = rest.join("\t").trim();
          if (!path || seen.has(path)) continue;
          seen.add(path);
          const mtime = Number(mtimeStr) || 0;
          items.push({ path, name: basename(path), group, mtime });
        }
        items.sort((a, b) => b.mtime - a.mtime);
        this.plans = items.slice(0, 35);

        if (autoOpenLatest && !this.file && this.plans.length > 0) {
          const homeDir = home()?.replace(/\/+$/, "");
          const wsCwd = this.cwd && this.cwd.replace(/\/+$/, "") !== homeDir ? this.cwd : null;
          const wsPlan = wsCwd ? this.plans.find((p) => p.group === "workspace" && PLAN_NAME_RE.test(p.path)) : null;
          const agentPlan = this.plans.find((p) => p.group === "agent") ?? null;
          const newest = (wsPlan && (!agentPlan || wsPlan.mtime >= agentPlan.mtime - 300))
            ? wsPlan
            : (agentPlan ?? this.plans[0]);
          this.openFile(newest.path, {
            on: this.on,
            recordHistory: false,
            publish: true,
            notice: `Auto-loaded ${newest === wsPlan ? "workspace" : "latest"} plan (${relTime(newest.mtime) || "recent"})`,
          }, cx);
        }
      } catch {
        // Non-fatal: user can still Cmd+click any markdown path
      } finally {
        this.discovering = false;
        cx.notify();
      }
    });
  }

  saveSource(cx) {
    if (checking() || !this.file || !this.editor) return;
    const text = this.editor.value();
    cx.spawn(async (cx) => {
      try {
        await writeTextFile(this.file, text, { on: this.on });
        this.content = text;
        this.savedContent = text;
        this.notice = "Saved changes";
      } catch (e) {
        this.error = `Save failed: ${String(e)}`;
      } finally {
        cx.notify();
      }
    });
  }

  toggleMode(nextMode, cx) {
    if (this.mode === nextMode) return;
    if (this.mode === "source" && this.editor) {
      this.content = this.editor.value();
    }
    this.mode = nextMode;
    if (nextMode === "source") {
      this.rebuildEditor();
    } else {
      this.editor?.release?.();
      this.editor = null;
    }
    cx.notify();
  }

  syncShared(cx) {
    const tabId = this.activeTabId();
    const incoming = shared(`seahawks.playbook.${tabId}`);
    if (incoming?.file && incoming?.seq && incoming.seq > this.lastSeq) {
      this.lastSeq = incoming.seq;
      if (incoming.cwd) this.cwd = incoming.cwd;
      this.openFile(incoming.file, { on: incoming.on ?? null, recordHistory: true, publish: false, fromRender: true }, cx);
    }
  }

  renderPlanRow(t, item, badge, badgeColor, cx) {
    const active = item.path === this.file;
    return h_flex()
      .id(`pb-item-${item.path}`)
      .px(10)
      .py(7)
      .gap(8)
      .items_center()
      .rounded(7)
      .cursor_pointer()
      .bg(active ? "#0d3a68" : t.chrome)
      .border(1)
      .border_color(active ? "#69be28" : t.border)
      .hover((s) => s.bg("#0d3a68"))
      .on_click((_e, cx) => this.openFile(item.path, { on: item.on ?? this.on, recordHistory: true, publish: true }, cx))
      .child(
        div().px(5).py(1).rounded(4).bg(badgeColor + "22").border(1).border_color(badgeColor + "66")
          .text_size(9).font_bold().text_color(badgeColor).child(badge)
      )
      .child(
        v_flex().flex_1().min_w(0).gap(1)
          .child(div().text_size(12).font_semibold().text_color(t.foreground).truncate().child(item.name || basename(item.path)))
          .child(div().text_size(10).text_color(t.dim).truncate().child(shortPath(item.path)))
      )
      .when(Boolean(item.mtime), (el) => el.child(div().text_size(10).text_color(t.muted).child(relTime(item.mtime))));
  }

  renderShelf(t, cx) {
    const recent = Array.isArray(shared("seahawks.playbook.recent")) ? shared("seahawks.playbook.recent") : [];
    const agentPlans = this.plans.filter((p) => p.group === "agent");
    const workspacePlans = this.plans.filter((p) => p.group === "workspace");

    return v_flex()
      .id(`pb-shelf-${this.uid}`)
      .w_full()
      .min_w(0)
      .flex_1()
      .min_h(0)
      .overflow_y_scrollbar()
      .p(14)
      .gap(12)
      .child(
        h_flex().items_center().justify_between()
          .child(
            v_flex().gap(2)
              .child(div().text_size(13).font_bold().text_color("#69be28").child("SEAHAWKS PLAYBOOK · PLANS & DOCS"))
              .child(div().text_size(11).text_color(t.muted).child("Cmd+click any .md link in a terminal to open it right beside the agent."))
          )
          .child(
            div().id("pb-scan-btn").px(8).py(4).rounded(5).cursor_pointer().bg("#0d3a68").border(1).border_color("#69be2866")
              .text_size(10).font_bold().text_color("#69be28")
              .hover((s) => s.bg("#12487d"))
              .on_click((_e, cx) => this.refreshPlans(cx, { autoOpenLatest: false }))
              .child(this.discovering ? "Scanning…" : "↻ Rescan")
          )
      )
      .when(agentPlans.length > 0, (el) => el.child(
        v_flex().gap(5)
          .child(div().text_size(10).font_bold().text_color("#a5acaf").child("AGENT PLANS (ANTIGRAVITY / CLAUDE)"))
          .children(agentPlans.slice(0, 10).map((item) => this.renderPlanRow(t, item, "PLAN", "#69be28", cx)))
      ))
      .when(workspacePlans.length > 0, (el) => el.child(
        v_flex().gap(5)
          .child(div().text_size(10).font_bold().text_color("#a5acaf").child("WORKSPACE MARKDOWN"))
          .children(workspacePlans.slice(0, 14).map((item) => this.renderPlanRow(t, item, "DOC", "#f5c542", cx)))
      ))
      .when(recent.length > 0, (el) => el.child(
        v_flex().gap(5)
          .child(div().text_size(10).font_bold().text_color("#a5acaf").child("RECENTLY OPENED"))
          .children(recent.slice(0, 8).map((item) => this.renderPlanRow(t, { path: item.file, name: item.title, on: item.on }, "RECENT", "#60a5fa", cx)))
      ))
      .when(!this.discovering && agentPlans.length === 0 && workspacePlans.length === 0 && recent.length === 0, (el) => el.child(
        div().p(14).rounded(8).bg(t.chrome).border(1).border_color(t.border).text_size(12).text_color(t.dim)
          .child("No plans found in this workspace yet. Cmd+click any .md path or plan link inside a terminal to open it here.")
      ));
  }

  render(cx) {
    const t = theme();
    const font = settings();
    const dirty = this.isDirty();

    const pillBtn = (id, label, active, color, onClick) =>
      div()
        .id(id)
        .flex_none()
        .h(22)
        .px(7)
        .rounded(5)
        .flex()
        .items_center()
        .cursor_pointer()
        .bg(active ? color + "28" : "#001933")
        .border(1)
        .border_color(active ? color : t.border)
        .text_size(10)
        .font_bold()
        .text_color(active ? color : t.muted)
        .hover((s) => s.bg("#0d3a68").text_color("#f0f4f8"))
        .on_click((_e, cx) => onClick(cx))
        .child(label);

    const wrapW = this.viewW > 40 ? Math.max(160, this.viewW - 10) : null;

    const chunks = !this.showShelf && !this.error && this.mode === "read" && (!this.loading || Boolean(this.content))
      ? splitMarkdownChunks(this.content)
      : [];
    const outline = chunks.length ? extractOutline(chunks) : [];

    return v_flex()
      .id(`seahawks-playbook-root-${this.uid}`)
      .track_focus(this.h)
      .size_full()
      .min_h(0)
      .bg(t.background)
      .text_color(t.foreground)
      .on_size_change((size, cx) => {
        const w = Math.round((size?.width ?? 0) / (font?.zoom || 1));
        if (w > 40 && Math.abs(w - (this.viewW || 0)) >= 2) {
          this.viewW = w;
          cx.notify();
        }
      })
      .child(
        h_flex()
          .h(38)
          .w_full()
          .min_w(0)
          .flex_none()
          .overflow_hidden()
          .px(10)
          .gap(6)
          .items_center()
          .bg(t.chrome)
          .border_b(1)
          .border_color(t.border)
          .when(this.history.length > 0 && !this.showShelf, (el) => el.child(
            div().id("pb-back").flex_none().w(22).h(22).rounded(5).flex().items_center().justify_center().cursor_pointer()
              .bg("#001933").border(1).border_color(t.border).text_color(t.muted).text_size(12)
              .tooltip("Back to previous document")
              .hover((s) => s.bg("#0d3a68").text_color("#69be28"))
              .on_click((_e, cx) => {
                const prev = this.history[this.history.length - 1];
                this.history = this.history.slice(0, -1);
                if (prev?.file) this.openFile(prev.file, { on: prev.on, recordHistory: false, publish: true }, cx);
              })
              .child("←")
          ))
          .child(pillBtn("pb-shelf-toggle", this.showShelf ? "📖 Doc" : "📚 Plans", this.showShelf, "#69be28", (cx) => {
            this.showShelf = !this.showShelf;
            if (this.showShelf) this.refreshPlans(cx, { autoOpenLatest: false });
            else cx.notify();
          }))
          .child(
            v_flex().flex_1().min_w(0).overflow_hidden()
              .child(div().w_full().text_size(12).font_semibold().text_color("#f0f4f8").truncate().child(this.file ? basename(this.file) : "Select a Plan"))
              .when(Boolean(this.file), (el) => el.child(div().w_full().text_size(10).text_color(t.dim).truncate().child(shortPath(this.file))))
          )
          .when(Boolean(this.file) && !this.on && !this.showShelf, (el) => el.child(
            h_flex().flex_none().px(5).py(2).gap(4).items_center().rounded(4).bg("#69be2818").border(1).border_color("#69be2844")
              .tooltip("Auto-reloading live changes from disk")
              .child(div().w(5).h(5).rounded_full().bg("#69be28"))
              .child(div().text_size(9).font_bold().text_color("#69be28").child("LIVE"))
          ))
          .when(Boolean(this.file), (el) => el
            .when(outline.length >= 2 && this.mode === "read", (el2) => el2.child(
              pillBtn("pb-outline", "§", this.showOutline && !this.showShelf, "#5aa9e6", (cx) => {
                this.showShelf = false;
                this.showOutline = !this.showOutline;
                cx.notify();
              }).tooltip("Toggle section outline")
            ))
            .child(pillBtn("pb-mode-read", "Read", this.mode === "read" && !this.showShelf, "#69be28", (cx) => {
              this.showShelf = false;
              this.toggleMode("read", cx);
            }))
            .child(pillBtn("pb-mode-src", "Source", this.mode === "source" && !this.showShelf, "#f5c542", (cx) => {
              this.showShelf = false;
              this.toggleMode("source", cx);
            }))
            .when(dirty, (el2) => el2.child(
              pillBtn("pb-save", "Save", true, "#69be28", (cx) => this.saveSource(cx))
            ))
            .child(
              div().id("pb-refresh").flex_none().w(22).h(22).rounded(5).flex().items_center().justify_center().cursor_pointer()
                .bg("#001933").border(1).border_color(t.border).text_color(t.muted).text_size(11)
                .tooltip("Reload from disk")
                .hover((s) => s.bg("#0d3a68").text_color("#69be28"))
                .on_click((_e, cx) => this.openFile(this.file, { on: this.on, recordHistory: false, publish: false }, cx))
                .child("↻")
            ))
      )
      .when(Boolean(this.notice) && !this.showShelf, (el) => el.child(
        h_flex().w_full().min_w(0).px(12).py(4).justify_between().items_center().bg("#0d3a68").border_b(1).border_color("#69be2844")
          .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color("#69be28").child(this.notice))
          .child(div().id("pb-dismiss-notice").flex_none().cursor_pointer().text_size(11).text_color(t.dim)
            .on_click((_e, cx) => { this.notice = null; cx.notify(); }).child("×"))
      ))
      .when(this.showOutline && outline.length >= 2 && !this.showShelf && this.mode === "read", (el) => el.child(
        h_flex().id(`pb-outline-bar-${this.uid}`).w_full().min_w(0).px(10).py(5).gap(5).items_center()
          .overflow_x_scrollbar().bg("#00152b").border_b(1).border_color(t.border)
          .children(outline.map((h, idx) =>
            div().id(`pb-toc-${idx}`).flex_none().px(7).py(2).rounded(4).cursor_pointer()
              .bg("#072d54").border(1).border_color(h.level === 1 ? "#69be2866" : "#a5acaf33")
              .text_size(10).font_semibold().text_color(h.level === 1 ? "#69be28" : t.muted)
              .hover((s) => s.bg("#0d3a68").text_color("#f0f4f8"))
              .on_click(() => {
                this.scroll.scroll_to_item(h.chunkIdx);
              })
              .child(h.title.length > 26 ? h.title.slice(0, 24) + "…" : h.title)
          ))
      ))
      .when(this.showShelf, (el) => el.child(this.renderShelf(t, cx)))
      .when(!this.showShelf && Boolean(this.error), (el) => el.child(
        v_flex().flex_1().w_full().min_w(0).p(18).gap(8)
          .child(div().text_size(13).font_semibold().text_color("#f5c542").child("Playbook could not open file"))
          .child(div().text_size(12).text_color(t.muted).child(this.error))
      ))
      .when(!this.showShelf && !this.error && this.loading && !this.content, (el) => el.child(
        div().flex_1().w_full().min_w(0).p(18).text_size(12).text_color(t.dim).child("Loading Playbook…")
      ))
      .when(!this.showShelf && !this.error && (!this.loading || Boolean(this.content)) && this.mode === "read", (el) => {
        const onLink = (url, cx) => {
          if (checking()) return;
          const resolved = resolveInnerLink(url, this.file, this.cwd);
          if (!resolved) return;
          if (resolved.markdown) {
            this.openFile(resolved.markdown, { on: this.on, recordHistory: true, publish: true }, cx);
          } else if (resolved.external) {
            exec(window()?.platform === "linux" ? "xdg-open" : "open", [resolved.external]);
          }
        };
        return el.child(
          v_flex()
            .id(`pb-markdown-scroll-${this.uid}`)
            .flex_1()
            .min_h(0)
            .overflow_y_scrollbar()
            .track_scroll(this.scroll)
            .px(16)
            .py(12)
            .gap(10)
            .text_size(Math.max(13, font?.font_size ?? 14))
            .text_color(t.foreground)
            .children(chunks.map((chunk, i) =>
              TextView.markdown(`pb-md-${this.uid}-${this.loadSeq}-${i}`, chunk)
                .raw_html(false)
                .selectable(true)
                .on_link_click(onLink)
            ))
        );
      })
      .when(!this.showShelf && !this.error && this.mode === "source" && Boolean(this.editor), (el) => el.child(
        Editor.new(this.editor)
          .font_family(font?.font_family ?? "Menlo")
          .text_size(font?.font_size ?? 13)
          .flex_1()
          .min_h(0)
      ));
  }
}
