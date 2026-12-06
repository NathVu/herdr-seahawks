import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme } from "herdr";

const LEVELS = {
  error: { tag: "TURNOVER", color: "#f26d7d", bg: "#f26d7d24" },
  warning: { tag: "FLAG", color: "#f5c542", bg: "#f5c54224" },
  success: { tag: "TOUCHDOWN", color: "#69be28", bg: "#69be2824" },
  info: { tag: "PLAYBOOK", color: "#5aa9e6", bg: "#5aa9e624" },
};

export default class SeahawksToast extends View {
  render() {
    const t = theme();
    const p = props() ?? {};
    const lvl = LEVELS[p.level] ?? LEVELS.info;
    return h_flex()
      .id("seahawks-toast")
      .size_full()
      .px(12)
      .py(8)
      .gap(10)
      .items_center()
      .rounded(8)
      .bg("#001933")
      .border(1.5)
      .border_color(lvl.color + "88")
      .cursor_pointer()
      .hover(s => s.bg("#002244"))
      .on_click(() => {
        if (p.action?.name) run(p.action.name, p.action.args ?? {});
        closeOverlay(p.overlay);
      })
      .child(p.icon
        ? image(p.icon).size(18).flex_none()
        : div().px(6).py(2).rounded(4).bg(lvl.bg).border(1).border_color(lvl.color + "66")
            .font_bold().text_size(9).text_color(lvl.color).child(lvl.tag))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().truncate().font_bold().text_size(12).text_color(t.foreground).child(p.title ?? ""))
        .when(Boolean(p.body), el => el.child(div().truncate().text_size(10.5).text_color(t.muted).child(p.body ?? ""))));
  }
}
