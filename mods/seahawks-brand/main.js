import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, run, props, window, shared, setShared, updates, layout } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 284) : window()?.platform === "macos" ? 76 : 44 });
}

export default class SeahawksBrand extends View {
  button(id, label, tip, action) {
    const t = theme();
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .text_color(t.muted).cursor_pointer().tooltip(tip)
      .hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(label);
  }

  render() {
    const t = theme();
    const collapsed = narrow();
    if (props()?.footer) {
      const row = (id, icon, label, dim, action) => h_flex().id(id).h(26).px(8).gap(9).items_center().rounded(7)
        .when(collapsed, el => el.relative().w(32).px(0).justify_center().tooltip(label))
        .text_color(dim ? t.dim : t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
        .on_click(action).child(svg(`mods/workspace-chrome/${icon}.svg`).size(14))
        .when(!collapsed, el => el.child(label));
      const ready = div().size(6).rounded_full().bg(t.accent);
      return v_flex().size_full().bg(t.chrome).border_t(1).border_color(t.border).px(8).pt(5).pb(6).gap(2).text_size(12.5)
        .when(collapsed, el => el.px(0).items_center())
        .child(row("settings", "settings", "Settings", false, () => run("app.settings"))
          .when(Boolean(updates().app.ready), el => el.child(collapsed ? ready.absolute().top(5).right(6) : ready)))
        .child(row("machine", "plus", "Add machine", true, () => run("mod.open", { name: "machine-add" })));
    }
    const hawkEmblem = div().relative().w(26).h(18).flex_none().rounded(4).bg("#002244").border(1).border_color("#69be2888")
      .child(div().absolute().left(3).top(4).w(14).h(3).bg("#a5acaf"))
      .child(div().absolute().left(14).top(5).w(7).h(2).bg("#69be28"))
      .child(div().absolute().left(5).top(7).w(15).h(4).bg("#002244"))
      .child(div().absolute().left(13).top(7).w(4).h(2).bg("#69be28"))
      .child(div().absolute().left(4).top(11).w(14).h(3).bg("#a5acaf"))
      .child(div().absolute().left(17).top(8).w(5).h(3).bg("#a5acaf"));

    return h_flex().size_full().bg(t.chrome).border_b(1).border_color(t.border).pl(collapsed ? 6 : 12).pr(8).gap(6).items_center()
      .when(window()?.platform === "macos" && !window()?.fullscreen && !collapsed, el => el.pl(76))
      .when(!collapsed, el => el.child(h_flex().flex_1().min_w(0).gap(7).items_center()
        .child(hawkEmblem)
        .child(v_flex().min_w(0).gap(0)
          .child(h_flex().gap(5).items_center()
            .child(div().font_bold().text_size(12).text_color(t.foreground).child("SEAHAWKS"))
            .child(div().px(4).py(0.5).rounded(3).bg("#69be2826").border(1).border_color("#69be2866").font_bold().text_size(8.5).text_color(t.accent).child("12")))
          .child(div().text_size(9.5).text_color(t.muted).truncate().child("Lumen Field")))))
      .when(!collapsed, el => el.child(this.button("search", svg("mods/workspace-chrome/search.svg").size(15), "Quick switcher", () => run("mod.open", { name: "picker" }))))
      .when(!(collapsed && window()?.platform === "macos"), el => el.child(this.button("sidebar-toggle", svg("mods/workspace-chrome/sidebar.svg").size(15), "Toggle sidebar", toggleSidebar)));
  }
}
