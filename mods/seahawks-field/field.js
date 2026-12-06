import { div } from "gpui-kit";
import { h_flex } from "gpui-base";

// Lumen Field turf & markings drawn natively with GPUI rectangles.
export function drawField(W, H, { workingCount = 0, blockedCount = 0, doneCount = 0 } = {}) {
  const endH = Math.max(22, Math.min(30, Math.round(H * 0.11)));
  const turfTop = endH;
  const turfH = Math.max(60, H - endH * 2);
  const stripes = 10;
  const stripeH = turfH / stripes;
  const yardLabels = ["10", "20", "30", "40", "50", "40", "30", "20", "10"];

  const layers = [];

  // Top Endzone (SEATTLE / 12TH MAN)
  layers.push(
    div().absolute().left(0).top(0).w(W).h(endH).bg("#002244")
      .child(div().absolute().left(0).right(0).bottom(0).h(2).bg("#69be28"))
      .child(h_flex().size_full().items_center().justify_center().gap(6)
        .child(div().font_bold().text_size(9.5).text_color("#a5acaf").child("SEATTLE"))
        .child(div().px(4).py(0.5).rounded(2).bg("#69be2822").font_bold().text_size(8.5).text_color("#69be28").child("12")))
  );

  // Turf alternating grass bands
  for (let i = 0; i < stripes; i++) {
    const y = Math.round(turfTop + i * stripeH);
    const h = Math.ceil(stripeH) + 1;
    layers.push(div().absolute().left(0).top(y).w(W).h(h).bg(i % 2 === 0 ? "#134728" : "#175430"));
  }

  // Midfield 50-yard Seahawks crest mark
  const midY = turfTop + turfH / 2;
  layers.push(
    div().absolute().left(Math.round(W / 2 - 22)).top(Math.round(midY - 12)).w(44).h(24).rounded(6)
      .bg("#002244aa").border(1.5).border_color("#69be2877")
      .flex().items_center().justify_center()
      .child(div().font_bold().text_size(11).text_color("#69be28aa").child("12"))
  );

  // Yard lines + hash marks + yard numbers
  for (let i = 1; i < stripes; i++) {
    const y = Math.round(turfTop + i * stripeH);
    const is50 = i === 5;
    layers.push(div().absolute().left(4).top(y).w(W - 8).h(is50 ? 2 : 1).bg(is50 ? "#ffffff66" : "#ffffff28"));
    // Hash marks
    layers.push(div().absolute().left(Math.round(W * 0.34)).top(y - 2).w(4).h(1).bg("#ffffff33"));
    layers.push(div().absolute().left(Math.round(W * 0.66) - 4).top(y - 2).w(4).h(1).bg("#ffffff33"));
    if (W >= 180 && yardLabels[i - 1]) {
      layers.push(div().absolute().left(8).top(y - 9).text_size(7.5).font_bold().text_color("#ffffff40").child(yardLabels[i - 1]));
      layers.push(div().absolute().right(8).top(y - 9).text_size(7.5).font_bold().text_color("#ffffff40").child(yardLabels[i - 1]));
    }
  }

  // Sidelines
  layers.push(div().absolute().left(0).top(0).w(3).h(H).bg("#f4f7fa44"));
  layers.push(div().absolute().right(0).top(0).w(3).h(H).bg("#f4f7fa44"));

  // Bottom Endzone (TOUCHDOWN)
  const tdFlash = doneCount > 0;
  const tdZone = div().absolute().left(0).top(H - endH).w(W).h(endH).bg("#002244")
    .child(div().absolute().left(0).right(0).top(0).h(2).bg("#69be28"))
    .child(h_flex().size_full().items_center().justify_center().gap(6)
      .child(div().font_bold().text_size(9.5).text_color(tdFlash ? "#69be28" : "#a5acaf").child(tdFlash ? "★ TOUCHDOWN ★" : "END ZONE")));
  layers.push(tdZone);

  // Subtle stadium light vignette when active
  if (workingCount > 0) {
    layers.push(div().absolute().left(0).top(0).w(W).h(2).bg("#69be2888"));
  }
  if (blockedCount > 0) {
    layers.push(div().absolute().left(0).bottom(0).w(W).h(2).bg("#f5c542aa"));
  }

  return {
    node: div().absolute().left(0).top(0).w(W).h(H).overflow_hidden().children(layers),
    endH,
    turfTop,
    turfH,
  };
}
