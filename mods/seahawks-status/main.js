import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, panes, focused, layout, theme, run, window, keys, shared, setShared, openOverlay, nextCommand, exec, checking } from "herdr";

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

const GIT_SUMMARY_SCRIPT = `
git --no-optional-locks -c core.fsmonitor=false rev-parse --is-inside-work-tree >/dev/null 2>&1 || exit 0
git --no-optional-locks -c core.fsmonitor=false status --porcelain=v1 2>/dev/null | wc -l | tr -d ' '
git --no-optional-locks -c core.fsmonitor=false diff --numstat 2>/dev/null
git --no-optional-locks -c core.fsmonitor=false diff --cached --numstat 2>/dev/null
`;

export default class SeahawksStatus extends View {
  init(_props, cx) {
    this.diff = { key: "", count: 0, add: 0, del: 0 };
    this.pollingDiff = false;
    if (checking()) return;

    cx.spawn(async (cx) => {
      for (;;) {
        const cmd = await nextCommand();
        if (cmd === "toggle_playbook") this.togglePlaybook();
        else if (cmd === "toggle_changes") this.togglePanel("changes");
        else if (cmd === "toggle_files") this.togglePanel("files");
        cx.notify();
      }
    });

    this.pollDiff(cx);
    cx.timer.every(4000, (cx) => {
      if (window()?.visible === false) return;
      this.pollDiff(cx);
    });
  }

  togglePanel(child) {
    const root = layout();
    const panel = findNode(root, "panel");
    const body = findNode(root, "panel-body");
    if (!panel || !body) return;
    if (!panel.hidden && body.active === child) {
      run("layout.hide", { id: "panel" });
    } else {
      run("layout.select", { stack: "panel-body", child });
      run("layout.show", { id: "panel" });
    }
  }

  togglePlaybook() {
    const f = focused();
    const allPanes = panes();
    const sp = spaces().find((s) => s.active);
    const tabId = f?.tab ?? sp?.tabs?.find((t) => t.selected || t.active)?.id ?? null;
    if (!tabId) return;
    const existingPb = allPanes.find((p) => p.mod === "seahawks-playbook" && p.tab === tabId);
    if (existingPb) {
      run("pane.close", { pane: existingPb.pane });
      return;
    }
    const targetPane = allPanes.find((p) => p.pane === f?.pane && p.terminal)
      ?? allPanes.find((p) => p.tab === tabId && p.terminal);
    if (!targetPane) return;
    const ownerSpace = spaces().find((s) => s.tabs?.some((tb) => tb.id === tabId));
    run("pane.split", {
      direction: "right",
      pane: targetPane.pane,
      mod: "seahawks-playbook",
      props: {
        cwd: targetPane.cwd,
        on: ownerSpace?.machine ?? null,
        tab: tabId,
        lastFile: shared(`seahawks.playbook.${tabId}`)?.file ?? null,
        autoPick: true,
      },
    });
  }

  targetRepo() {
    const sp = spaces().find((s) => s.active);
    const f = focused();
    const fp = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
    const cwd = (fp?.terminal ? fp.cwd : null) || f?.cwd || sp?.folder || null;
    const on = f?.pane === null && f?.terminal?.includes("/") ? f.terminal.split("/")[0] : sp?.machine ?? null;
    return { cwd, on, key: `${on ?? ""}:${cwd ?? ""}` };
  }

  pollDiff(cx) {
    if (checking() || this.pollingDiff) return;
    const loc = this.targetRepo();
    if (!loc.cwd) {
      if (this.diff.count !== 0 || this.diff.key !== loc.key) {
        this.diff = { key: loc.key, count: 0, add: 0, del: 0 };
        setShared("seahawks.diff", this.diff);
        cx.notify();
      }
      return;
    }
    this.pollingDiff = true;
    cx.spawn(async (cx) => {
      try {
        const res = await exec("sh", ["-c", GIT_SUMMARY_SCRIPT], { cwd: loc.cwd, on: loc.on });
        const lines = (res?.stdout ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
        const count = lines.length ? (Number(lines[0]) || 0) : 0;
        let add = 0;
        let del = 0;
        for (let i = 1; i < lines.length; i++) {
          const m = lines[i].match(/^(\d+)\s+(\d+)\s+/);
          if (m) {
            add += Number(m[1]) || 0;
            del += Number(m[2]) || 0;
          }
        }
        const prev = this.diff;
        if (prev.key !== loc.key || prev.count !== count || prev.add !== add || prev.del !== del) {
          this.diff = { key: loc.key, count, add, del };
          setShared("seahawks.diff", this.diff);
          cx.notify();
        }
      } catch {
        // Ignore transient git failure outside repos
      } finally {
        this.pollingDiff = false;
      }
    });
  }

  hint() {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    const key = parts && parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
    return key ? `${key} commands` : "commands";
  }

  render(cx) {
    const loc = this.targetRepo();
    if (!checking() && loc.key !== this.diff.key) this.pollDiff(cx);
    const t = theme();
    const space = spaces().find(s => s.active);
    const list = agents();
    const working = list.filter(a => a.status === "working").length;
    const blocked = list.filter(a => a.status === "blocked").length;
    const sea = shared("seahawks.state") ?? {};
    const tds = sea.touchdowns ?? 0;
    const holderSlot = sea.ballHolder ? sea.roster?.[sea.ballHolder] : null;
    const holderSent = sea.ballHolder ? sea.sentTimes?.[sea.ballHolder] : null;
    const formatClock = (ms) => {
      if (!ms) return "";
      const d = new Date(ms);
      let h = d.getHours();
      const m = String(d.getMinutes()).padStart(2, "0");
      const ap = h >= 12 ? "PM" : "AM";
      return `${h % 12 || 12}:${m} ${ap}`;
    };
    const label = (icon, text) => h_flex().gap(5).items_center().child(svg(`mods/workspace-chrome/${icon}.svg`).size(12.5)).child(text);

    return h_flex().size_full().px(12).gap(12).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11).text_color(t.muted)
      .child(h_flex().px(7).h(19).rounded(4).bg("#002244").border(1).border_color("#69be28").items_center().gap(5)
        .child(div().font_bold().text_size(10).text_color("#69be28").child("SEAHAWKS"))
        .child(div().text_size(9.5).text_color("#a5acaf").child("12TH MAN")))
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), el => el.child(label("branch", space.branch)))
      .child(div().text_color(t.dim).child(`${list.length} ON ROSTER`))
      .when(working > 0, el => el.child(h_flex().gap(5).items_center()
        .child(div().size(6).rounded_full().bg("#69be28"))
        .child(div().font_semibold().text_color("#69be28").child(working > 1 ? `NO-HUDDLE · ${working} BALLS` : "1 DRIVE"))))
      .when(Boolean(holderSlot), el => el.child(div().text_size(10.5).text_color("#f0f4f8").child(`🏈 ${holderSlot.pos} #${holderSlot.num} ${holderSlot.role ?? ""}`.trim())))
      .when(Boolean(holderSent), el => el.child(div().text_size(10).text_color(t.dim).child(`Sent ${formatClock(holderSent)}`)))
      .when(tds > 0, el => el.child(div().px(5).h(18).rounded(4).bg("#69be2822").flex().items_center().font_bold().text_size(10).text_color("#69be28").child(`${tds} TD${tds === 1 ? "" : "s"}`)))
      .when(blocked > 0, el => el.child(div().id("status-flags").px(6).h(18).rounded(4).bg("#f5c54228").border(1).border_color("#f5c54288")
        .flex().items_center().cursor_pointer().font_bold().text_size(10).text_color("#f5c542")
        .tooltip("Jump to flagged agent")
        .on_click(() => {
          const target = list.find(a => a.status === "blocked");
          if (target) run("pane.focus", { pane: target.pane });
        })
        .child(`🚩 ${blocked} FLAG${blocked === 1 ? "" : "S"}`)))
      .child(div().flex_1())
      .when(this.diff.count > 0, el => el.child(
        div().id("status-diff").px(7).h(19).rounded(4).bg("#0d3a68").border(1).border_color("#5aa9e655")
          .flex().items_center().cursor_pointer().text_size(10).font_semibold().text_color("#a5acaf")
          .tooltip(`${this.diff.count} uncommitted files (+${this.diff.add} −${this.diff.del}) · Click or ⌘⇧G to toggle Changes`)
          .hover(s => s.bg("#12487d").text_color("#f0f4f8"))
          .on_click(() => this.togglePanel("changes"))
          .child(`${this.diff.count} Δ  +${this.diff.add} −${this.diff.del}`)
      ))
      .when(list.length > 0, el => el.child(div().id("status-pass").px(8).h(20).rounded(5).bg("#69be2822").border(1).border_color("#69be2866")
        .flex().items_center().cursor_pointer().font_bold().text_size(10).text_color("#69be28")
        .hover(s => s.bg("#69be2844"))
        .on_click(() => openOverlay({ mod: "seahawks-field", kind: "dialog", frame: "none", width: 460, height: 375, props: { passModal: true } }))
        .child("🏈 PASS BALL")))
      .child(div().id("palette").px(6).h(20).rounded(4).flex().items_center().cursor_pointer().text_color(t.dim)
        .hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("app.palette")).child(this.hint()));
  }
}
