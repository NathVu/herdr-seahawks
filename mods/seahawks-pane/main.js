import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, agents, props, run, theme, home, layout, shared, spaces, openOverlay, window, checking } from "herdr";

function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter(child => !child.hidden);
    children = [visible.find(child => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

function clockTime(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, "0");
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m} ${ap}`;
}

function relAge(ms) {
  if (!ms) return "";
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}

function formatDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m < 60) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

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

function fallbackRole(p, overrides) {
  const manual = overrides?.[p.pane] ?? overrides?.[p.terminal];
  if (manual && FALLBACK_ROLES[manual]) return FALLBACK_ROLES[manual];
  if (p.program?.agent) return FALLBACK_ROLES.QB;
  return FALLBACK_ROLES.OL;
}

export default class SeahawksPane extends View {
  init(_props, cx) {
    this.hovered = false;
    this.liveWorking = false;
    if (checking()) return;
    cx.timer.every(1000, (cx) => {
      if (window()?.visible === false) return;
      if (this.liveWorking) cx.notify();
    });
  }

  me() { return panes().find((p) => p.pane === props()?.pane); }

  button(t, id, icon, command, args, tip) {
    return div().id(id).p(4).rounded(4).text_color(t.dim).cursor_pointer().tooltip(tip)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); run(command, args); })
      .child(svg(`mods/pane/${icon}.svg`).size(13));
  }

  render() {
    const t = theme();
    const p = this.me();
    if (!p) return div();
    const pane = p.pane;
    const ag = p.terminal ? agents().find((a) => a.address === p.terminal || a.pane === pane) : null;
    const st = ag?.status ?? p.status;
    const isPlaybook = p.mod === "seahawks-playbook";
    const sea = shared("seahawks.state") ?? {};
    const pb = isPlaybook ? shared(`seahawks.playbook.${p.tab}`) : null;
    const overrides = shared("seahawks.roles") ?? {};
    const slot = (p.terminal && sea.roster?.[p.terminal]) || fallbackRole(p, overrides);
    const hasBall = Boolean(p.terminal && sea.ballHolder === p.terminal);
    const multiDrive = !hasBall && st === "working";
    const isDef = slot.unit === "defense";
    const name = isPlaybook
      ? ""
      : (p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "shell");
    const bottom = paneFrame(layout())?.header?.position === "bottom";
    const existingPb = p.terminal ? panes().find((x) => x.mod === "seahawks-playbook" && x.tab === p.tab) : null;
    const ownerSpace = p.terminal ? spaces().find((s) => s.tabs?.some((tb) => tb.id === p.tab)) : null;
    const ownerTab = ownerSpace?.tabs?.find((tb) => tb.id === p.tab) ?? null;
    const sentAt = p.terminal ? (sea.sentTimes?.[p.terminal] || ownerTab?.working_since || ownerTab?.changed_at || null) : null;
    const workingSince = st === "working" ? (ownerTab?.working_since || sentAt || Date.now()) : null;
    this.liveWorking = !isPlaybook && st === "working";

    const helmetBadge = isPlaybook
      ? h_flex().id(`badge-${pane}`).flex_none().h(20).px(7).gap(5).items_center().rounded(5)
          .bg("#0d3a68").border(1).border_color("#69be28")
          .child(div().w(6).h(6).rounded_full().bg("#69be28"))
          .child(div().font_bold().text_size(10).text_color("#69be28").child("PLAYBOOK"))
      : h_flex().id(`badge-${pane}`).flex_none().h(21).px(6).gap(5).items_center().rounded(5)
          .cursor_pointer()
          .tooltip(`${slot.pos} #${slot.num} · ${slot.role} · Click to change position`)
          .bg(hasBall ? "#69be2830" : isDef ? "#32404d" : "#0d3a68")
          .border(1).border_color(hasBall ? "#69be28" : isDef ? "#f5c54266" : "#a5acaf44")
          .hover(s => s.bg("#12487d"))
          .on_click((_e, cx) => {
            cx.stop_propagation();
            openOverlay({ mod: "seahawks-field", kind: "popup", frame: "none", width: 265, height: 390, props: { rolePicker: true, address: p.terminal, pane, name } });
          })
          .child(div().w(6).h(6).rounded_full().bg(hasBall ? "#69be28" : isDef ? "#f5c542" : "#a5acaf"))
          .child(div().font_bold().text_size(10).text_color(hasBall ? "#69be28" : "#f0f4f8").child(`${slot.pos} #${slot.num}`))
          .child(div().text_size(9.5).text_color(t.muted).child(slot.role));

    const chip = (text, color, bg, iconEl) => h_flex().flex_none().h(20).px(7).gap(5).items_center().rounded(5)
      .bg(bg).border(1).border_color(color + "66")
      .when(Boolean(iconEl), el => el.child(iconEl))
      .child(div().font_bold().text_size(9.5).text_color(color).child(text));

    const statusChip = isPlaybook
      ? null
      : st === "working"
        ? chip(`${isDef ? "AUDITING" : "DRIVING"}${workingSince ? ` · ${formatDuration(Date.now() - workingSince)}` : ""}`, "#69be28", "#69be2822", svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color("#69be28").spin(900))
        : st === "blocked"
          ? chip(isDef ? "REVIEW FLAG!" : "AUDIBLE!", "#f5c542", "#f5c54226")
          : st === "done"
            ? chip(isDef ? "PLAY CLEARED!" : "TOUCHDOWN!", "#69be28", "#69be2826")
            : p.program?.agent
              ? chip("READY", "#a5acaf", "#a5acaf1a")
              : null;

    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .bg(t.chrome)
      .when(bottom, el => el.border_t(1))
      .when(!bottom, el => el.border_b(1))
      .border_color(hasBall ? "#69be2855" : t.border)
      .text_size(12)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .child(helmetBadge)
      .when(hasBall, el => el.child(chip("🏈 BALL", "#00172e", "#69be28")))
      .when(multiDrive, el => el.child(chip("⚡ ROUTE", "#69be28", "#69be2818")))
      .child(div().flex_none().truncate().max_w(220).font_semibold().text_color(t.foreground).child(name))
      .child(div().flex_1().truncate().text_size(11).text_color(t.dim).child(isPlaybook ? "" : folder(p.cwd)))
      .when(Boolean(sentAt) && !isPlaybook, el => el.child(
        div().flex_none().px(6).h(19).rounded(4).flex().items_center().bg("#001933").border(1).border_color("#a5acaf33")
          .text_size(9.5).text_color("#a5acaf")
          .tooltip(`Last message sent: ${clockTime(sentAt)} (${relAge(sentAt)})`)
          .child(`⏱ ${clockTime(sentAt)}`)
      ))
      .when(Boolean(statusChip), el => el.child(statusChip))
      .when(Boolean(p.terminal), el => el.child(
        div().id(`ph-plan-${pane}`).px(6).h(20).rounded(4).flex().items_center().cursor_pointer()
          .bg(existingPb ? "#69be2830" : "#0d3a68").border(1).border_color("#69be2866")
          .text_size(10).font_bold().text_color("#69be28")
          .tooltip(existingPb ? "Collapse Playbook pane" : "Open plans / markdown pane to the right")
          .hover(s => s.bg("#12487d"))
          .on_click((_e, cx) => {
            cx.stop_propagation();
            if (existingPb) {
              run("pane.close", { pane: existingPb.pane });
            } else {
              run("pane.split", {
                direction: "right",
                pane,
                mod: "seahawks-playbook",
                props: {
                  cwd: p.cwd,
                  on: ownerSpace?.machine ?? null,
                  tab: p.tab,
                  lastFile: shared(`seahawks.playbook.${p.tab}`)?.file ?? null,
                  autoPick: true,
                },
              });
            }
          })
          .child("📋 PLAN")
      ))
      .when(this.hovered, el => el
        .when(Boolean(p.terminal), el2 => el2.child(div().id(`ph-pass-${pane}`).px(6).h(20).rounded(4).flex().items_center().cursor_pointer()
          .bg("#69be2822").border(1).border_color("#69be2855").text_size(10).font_bold().text_color("#69be28")
          .tooltip("Pass the ball (send task) to another player")
          .hover(s => s.bg("#69be2844"))
          .on_click((_e, cx) => {
            cx.stop_propagation();
            openOverlay({ mod: "seahawks-field", kind: "dialog", frame: "none", width: 460, height: 375, props: { passModal: true, from: p.terminal } });
          })
          .child("🏈 PASS")))
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }, "Split right"))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }, "Split down"))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }, p.zoomed ? "Unzoom" : "Zoom"))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane }, "Close pane")));
  }
}
