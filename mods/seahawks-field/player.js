import { div } from "gpui-kit";
import { h_flex } from "gpui-base";

// Pixel football with white laces and optional primary Action Green halo.
export function drawFootball(size = 16, { primary = true, still = false } = {}) {
  const s = size / 16;
  const px = (v) => v * s;
  const r = (x, y, w, h, c) => div().absolute().left(px(x)).top(px(y)).w(px(w)).h(px(h)).bg(c);
  return div().relative().w(px(18)).h(px(12)).flex_none()
    .when(primary, (el) => {
      const halo = r(-1, -1, 20, 14, "#69be2844").rounded(4);
      return el.child(still ? halo : halo.loop("opacity", { from: 0.25, to: 0.85, period: 900, easing: "ease-in-out" }));
    })
    .child(r(3, 1, 12, 10, "#8f491f"))
    .child(r(1, 3, 16, 6, "#8f491f"))
    .child(r(4, 2, 10, 2, "#b56534"))
    .child(r(3, 8, 12, 2, "#633012"))
    .child(r(3, 3, 2, 6, "#f4f7fa"))
    .child(r(13, 3, 2, 6, "#f4f7fa"))
    .child(r(6, 5, 6, 1.5, "#f4f7fa"))
    .child(r(7, 4, 1.2, 3.5, "#f4f7fa"))
    .child(r(9, 4, 1.2, 3.5, "#f4f7fa"))
    .child(r(11, 4, 1.2, 3.5, "#f4f7fa"));
}

// Seahawks player sprite built from rectangles with native GPUI .loop() animations.
// Offense wears College Navy/Action Green; Defense (S, CB, LB) wears Wolf Grey/Navy with Action Green accents!
export function drawPlayer(height, { status = "idle", num = 12, unit = "offense", hasBall = false, hasOptionBall = false, still = false } = {}) {
  const s = height / 44;
  const px = (v) => v * s;
  const r = (x, y, w, h, c) => div().absolute().left(px(x)).top(px(y)).w(px(w)).h(px(h)).bg(c);
  const motion = (el, prop, policy) => (still ? el : el.loop(prop, policy));

  const working = status === "working";
  const blocked = status === "blocked";
  const done = status === "done";
  const isDef = unit === "defense";

  const jersey = done
    ? "#69be28"
    : isDef
      ? (working ? "#435361" : "#32404d")
      : (working ? (hasBall ? "#002244" : "#0e3b68") : "#1d354f");
  const shoulder = isDef ? (working || done ? "#69be28" : "#002244") : (working || done ? "#69be28" : "#a5acaf");
  const numColor = done ? "#00172e" : working ? "#69be28" : "#f4f7fa";

  let leftArm = r(2, 19, 5, 11, jersey);
  let rightArm = r(29, 19, 5, 11, jersey);
  if (working) {
    leftArm = motion(r(2, 19, 5, 11, jersey), "top", { from: px(18), to: px(22), period: 260, easing: "ease-in-out" });
    rightArm = motion(r(29, 19, 5, 11, jersey), "top", { from: px(22), to: px(18), period: 260, easing: "ease-in-out" });
  } else if (blocked) {
    rightArm = motion(r(29, 8, 5, 14, "#f5c542"), "top", { from: px(6), to: px(12), period: 360, easing: "ease-in-out" });
  } else if (done) {
    leftArm = motion(r(2, 7, 5, 13, shoulder), "top", { from: px(5), to: px(10), period: 320, easing: "ease-in-out" });
    rightArm = motion(r(29, 7, 5, 13, shoulder), "top", { from: px(10), to: px(5), period: 320, easing: "ease-in-out" });
  }

  const helmet = [
    r(8, 2, 20, 14, "#002244"),
    r(10, 0, 16, 3, "#002244"),
    r(16, 0, 4, 10, isDef ? "#a5acaf" : "#69be28"),
    r(11, 10, 14, 5, "#a5acaf"),
    r(13, 11, 10, 2, "#0a1929"),
    r(13, 14, 10, 1.5, "#d8e1e8"),
  ];

  const torso = [
    r(7, 17, 22, 16, jersey),
    r(6, 17, 24, 4, shoulder),
    r(8, 17, 20, 1, "#ffffff33"),
    div().absolute().left(px(7)).top(px(21)).w(px(22)).h(px(11)).flex().items_center().justify_center()
      .font_bold().text_size(Math.max(8, Math.round(px(9)))).text_color(numColor).child(String(num)),
  ];

  const pantsColor = isDef ? "#002244" : "#a5acaf";
  const legs = [
    working
      ? motion(r(10, 33, 6, 9, pantsColor), "top", { from: px(32), to: px(35), period: 260, easing: "ease-in-out" })
      : r(10, 33, 6, 9, pantsColor),
    working
      ? motion(r(20, 33, 6, 9, pantsColor), "top", { from: px(35), to: px(32), period: 260, easing: "ease-in-out" })
      : r(20, 33, 6, 9, pantsColor),
    r(9, 40, 7, 3, "#002244"),
    r(20, 40, 7, 3, "#002244"),
    r(9, 42, 7, 1.5, "#69be28"),
    r(20, 42, 7, 1.5, "#69be28"),
  ];

  let body = div().absolute().left(0).top(0).w(px(36)).h(px(44))
    .children(legs)
    .child(leftArm)
    .child(rightArm)
    .children(torso)
    .children(helmet);

  if (done) {
    body = motion(body, "top", { from: 0, to: px(-5), period: 360, easing: "ease-in-out" });
  } else if (working) {
    body = motion(body, "top", { from: 0, to: px(-2), period: 440, easing: "ease-in-out" });
  } else {
    body = motion(body, "top", { from: 0, to: px(1.5), period: 1400, easing: "ease-in-out" });
  }

  return div().relative().flex_none().w(px(36)).h(px(44))
    .when(hasBall, (el) => el.child(
      motion(div().absolute().left(px(1)).top(px(2)).w(px(34)).h(px(40)).rounded(8).border(1.5).border_color("#69be28"),
        "opacity", { from: 0.35, to: 1, period: 800, easing: "ease-in-out" })
    ))
    .child(body)
    .when(hasBall || hasOptionBall, (el) => el.child(
      div().absolute().left(px(21)).top(px(21)).child(drawFootball(Math.max(11, Math.round(height * 0.32)), { primary: hasBall, still }))
    ))
    .when(done && !still, (el) => el.children(
      [["#69be28", 4, 800], ["#f4f7fa", 16, 1050], ["#69be28", 27, 920]].map(([c, x, p], i) =>
        motion(r(x, -6, 3, 3, c), "top", { from: px(-8 - i * 2), to: px(18), period: p, easing: "linear" })
      )
    ));
}

// Pixel-art football Referee throwing a bright yellow penalty flag when an agent needs attention.
export function drawRef(height = 32, { still = false } = {}) {
  const s = height / 44;
  const px = (v) => v * s;
  const r = (x, y, w, h, c) => div().absolute().left(px(x)).top(px(y)).w(px(w)).h(px(h)).bg(c);
  const motion = (el, prop, policy) => (still ? el : el.loop(prop, policy));

  const cap = [
    r(11, 2, 14, 6, "#f4f7fa"),
    r(9, 7, 18, 2.5, "#0d131a"),
    r(11, 9.5, 14, 5.5, "#d8c29d"),
    r(14, 11.5, 3, 2, "#0d131a"),
    r(20, 11.5, 3, 2, "#0d131a"),
    r(17, 14.5, 3, 2, "#a5acaf"),
  ];

  // Classic black-and-white vertical striped zebra shirt
  const shirt = [
    r(8, 16, 20, 15, "#f4f7fa"),
    r(9, 16, 3, 15, "#101720"),
    r(15, 16, 3, 15, "#101720"),
    r(21, 16, 3, 15, "#101720"),
    r(26, 16, 2, 15, "#101720"),
    r(8, 29, 20, 2, "#0d131a"),
  ];

  const pantsAndShoes = [
    r(10, 31, 6, 9, "#101720"),
    r(20, 31, 6, 9, "#101720"),
    r(10, 31, 1.5, 8, "#f4f7fa"),
    r(24.5, 31, 1.5, 8, "#f4f7fa"),
    r(9, 39, 7, 3.5, "#090e14"),
    r(20, 39, 7, 3.5, "#090e14"),
  ];

  // Left arm calling foul, right arm waving/throwing the penalty flag high
  const leftArm = r(3, 17, 5, 10, "#101720");
  const rightArm = motion(
    div().absolute().left(px(28)).top(px(6)).w(px(13)).h(px(15))
      .child(div().absolute().left(0).top(px(4)).w(px(4.5)).h(px(10)).bg("#f4f7fa"))
      .child(div().absolute().left(px(1)).top(px(4)).w(px(2)).h(px(10)).bg("#101720"))
      // Yellow penalty flag in raised hand
      .child(div().absolute().left(px(1)).top(px(0)).w(px(3)).h(px(5)).bg("#f4f7fa"))
      .child(div().absolute().left(px(3.5)).top(px(-1)).w(px(9)).h(px(7)).rounded(1).bg("#f5c542"))
      .child(div().absolute().left(px(5)).top(px(5)).w(px(6)).h(px(4)).bg("#e0a816")),
    "top",
    { from: px(4), to: px(10), period: 340, easing: "ease-in-out" }
  );

  // Tossed penalty flag flashing on the turf beside the referee
  const turfFlag = motion(
    div().absolute().left(px(-6)).top(px(34)).w(px(12)).h(px(9))
      .child(div().absolute().left(px(3)).top(0).w(px(3)).h(px(3)).rounded(1.5).bg("#f4f7fa"))
      .child(div().absolute().left(0).top(px(2.5)).w(px(11)).h(px(5.5)).rounded(1.5).bg("#f5c542")),
    "opacity",
    { from: 0.45, to: 1, period: 480, easing: "ease-in-out" }
  );

  const body = motion(
    div().absolute().left(0).top(0).w(px(36)).h(px(44))
      .children(pantsAndShoes)
      .child(leftArm)
      .child(rightArm)
      .children(shirt)
      .children(cap),
    "top",
    { from: 0, to: px(-2), period: 380, easing: "ease-in-out" }
  );

  return div().relative().flex_none().w(px(40)).h(px(44))
    .child(turfFlag)
    .child(body);
}

export function rosterBadge(pos, num, hasBall, working, unit = "offense") {
  const isDef = unit === "defense";
  return h_flex().flex_none().h(19).px(5).gap(3).items_center().rounded(4)
    .bg(hasBall ? "#69be28" : working ? "#69be2826" : isDef ? "#32404d" : "#0d3a68")
    .border(1).border_color(hasBall ? "#69be28" : isDef ? "#f5c54255" : working ? "#69be2866" : "#a5acaf33")
    .child(div().font_bold().text_size(9).text_color(hasBall ? "#00172e" : working ? "#69be28" : "#f0f4f8").child(`${pos} #${num}`));
}
