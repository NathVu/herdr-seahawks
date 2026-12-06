import { View, div, svg } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, setShared, checking, layout, settings } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

const FALLBACK_ROLES = {
  QB: { pos: "QB", num: 3, role: "Orchestrator", unit: "offense" },
  WR: { pos: "WR", num: 14, role: "Builder", unit: "offense" },
  RB: { pos: "RB", num: 24, role: "Runner / Fixer", unit: "offense" },
  TE: { pos: "TE", num: 88, role: "Architect", unit: "offense" },
  S: { pos: "S", num: 29, role: "Code Reviewer", unit: "defense" },
  CB: { pos: "CB", num: 25, role: "Tester / QA", unit: "defense" },
  LB: { pos: "LB", num: 54, role: "Monitor / Ops", unit: "defense" },
  OL: { pos: "OL", num: 71, role: "Helper / Blocker", unit: "offense" },
};

function slotFor(lead, sea, overrides) {
  if (lead?.terminal && sea.roster?.[lead.terminal]) return sea.roster[lead.terminal];
  const manual = (lead && (overrides?.[lead.pane] ?? overrides?.[lead.terminal])) || null;
  if (manual && FALLBACK_ROLES[manual]) return FALLBACK_ROLES[manual];
  if (lead?.program?.agent) return FALLBACK_ROLES.QB;
  return FALLBACK_ROLES.OL;
}

function label(tab, lead, slot) {
  const prog = lead?.program?.name;
  const fallback = lead?.program?.agent && slot?.role ? slot.role : (prog ?? "Terminal");
  const base = tab.named ? tab.name : fallback;
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

export default class SeahawksTabs extends View {
  init() {
    this.pressed = null;
    this.scroll = ScrollHandle.new();
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
    if (!checking()) {
      const wp = shared("workspace.panels");
      if (!Array.isArray(wp) || wp.length === 0) setShared("workspace.panels", ["files", "changes"]);
    }
  }

  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  render() {
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const sea = shared("seahawks.state") ?? {};
    const overrides = shared("seahawks.roles") ?? {};
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, lbl, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(lbl);

    const item = (c, i) => {
      const tabPanes = panes().filter(p => p.tab === c.id);
      const lead = tabPanes.find(p => p.program?.agent) ?? tabPanes[0];
      const slot = slotFor(lead, sea, overrides);
      const name = label(c, lead, slot);
      const hasBall = Boolean(sea.ballHolder && tabPanes.some(p => p.terminal === sea.ballHolder));
      const isDef = slot.unit === "defense";

      const posIcon = h_flex().flex_none().h(19).px(5).gap(3).items_center().rounded(4)
        .bg(hasBall ? "#69be28" : isDef ? "#32404d" : "#002244")
        .border(1).border_color(hasBall ? "#69be28" : isDef ? "#f5c54266" : "#a5acaf44")
        .when(hasBall, el => el.child(div().text_size(9.5).child("🏈")))
        .child(div().font_bold().text_size(9.5).text_color(hasBall ? "#00172e" : "#f0f4f8").child(`${slot.pos} #${slot.num}`));

      return h_flex().id(`tab-${c.id}`).relative().h(30).px(8).gap(7).rounded(7).items_center().flex_none().text_size(12)
        .when(i <= active, el => el.on_size_change((_size, cx) => { this.scroll.scroll_to_item(active); cx.notify(); }))
        .border(1).border_color(c.active ? "#69be2855" : t.border)
        .bg(c.active ? t.raised : t.surface)
        .text_color(c.active ? t.foreground : t.muted)
        .cursor_pointer()
        .hover(s => s.bg(t.hover))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(c.active, el => el.child(div().absolute().left(8).right(8).bottom(0).h(2).rounded(1).bg(t.accent)))
        .child(posIcon)
        .child(div().max_w(170).truncate().font_medium().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked", el => el.child(div().px(4).rounded(3).bg("#f5c54233").text_size(9).font_bold().text_color("#f5c542").child("FLAG")))
        .when(c.status === "done", el => el.child(div().px(4).rounded(3).bg("#69be2833").text_size(9).font_bold().text_color("#69be28").child(isDef ? "OK" : "TD")))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).hover(s => s.text_color(t.foreground)).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };

    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const panelsPref = shared("workspace.panels");
    const enabled = Array.isArray(panelsPref) && panelsPref.length > 0 ? panelsPref : ["files", "changes"];
    this.syncPanel(space, panel, body, enabled);
    const diff = shared("seahawks.diff") ?? {};
    const panelButton = (id, lbl, ic, countBadge) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex().id(`panel-${id}`).h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).border(1).border_color(on ? "#69be2866" : "#00000000")
        .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .when(id === "changes" && diff.count > 0, el => el.tooltip(`${diff.count} uncommitted files (+${diff.add ?? 0} −${diff.del ?? 0}) · ⌘⇧G`))
        .when(id === "files", el => el.tooltip("Toggle Files panel · ⌘⇧E"))
        .cursor_pointer().hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => {
          if (on) run("layout.hide", { id: "panel" });
          else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
        })
        .child(svg(ic).size(14))
        .child(lbl)
        .when(Boolean(countBadge), el => el.child(
          div().px(4).h(16).rounded(4).bg("#0d3a68").border(1).border_color("#69be2866")
            .flex().items_center().font_bold().text_size(9.5).text_color("#69be28").child(String(countBadge))
        ));
    };
    return h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(4).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel(e => this.wheel(e))
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(4).overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } })
        .children(shown.map(item)))
      .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg", null)))
      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg", diff.count > 0 ? diff.count : null)))
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/tabs/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
