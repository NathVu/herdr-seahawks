import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout, settings, hc, exec, knownAgents, checking, appHome, readTextFile, writeTextFile } from "herdr";
import { ROLES, ROLE_BY_ID, assignRoster } from "./roles.js";
import { drawPlayer, drawFootball, drawRef, rosterBadge } from "./player.js";
import { drawField } from "./field.js";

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

const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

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

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== (l?.terminal ?? l?.address) && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}

const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };

export default class SeahawksField extends View {
  init(_props, cx) {
    this.rolesFile = `${appHome()}/seahawks-roles.json`;

    if (props()?.rolePicker) {
      this.handle = cx.focus_handle();
      this.handle.focus();
      cx.spawn(async (cx) => {
        if (!shared("seahawks.roles")) await this.loadRoles(cx);
      });
      return;
    }

    if (props()?.passModal) {
      const p = props() ?? {};
      const list = agents();
      const foc = focused()?.terminal;
      this.fromAddr = p.from ?? list.find((a) => a.address === foc)?.address ?? list[0]?.address ?? null;
      this.toAddr = p.to ?? list.find((a) => a.address !== this.fromAddr)?.address ?? list[0]?.address ?? null;
      this.includeContext = false;
      this.includeDiff = false;
      this.sending = false;
      this.passError = null;
      this.playInput = InputState.new({ placeholder: "Call play / task to pass (e.g. Review changes or run tests)" });
      this.playInput.on("submit", (_e, cx) => this.submitPass(cx));
      this.handle = cx.focus_handle();
      this.handle.focus();
      this.playInput.focus();
      if (!checking()) cx.timer.after(80, () => this.playInput.focus());
      return;
    }

    if (props()?.draftModal) {
      this.draftRole = "WR";
      this.draftAgents = [
        { key: "antigravity", name: "Antigravity", run: ["agy"], installed: true },
        { key: "claude", name: "Claude Code", run: ["claude"], installed: true },
        { key: "codex", name: "Codex", run: ["codex", "--no-daemon"], installed: true },
      ];
      this.draftAgentKey = "antigravity";
      this.draftInput = InputState.new({ placeholder: "Optional kickoff prompt (leave blank to open tab ready)…" });
      this.draftInput.on("submit", (_e, cx) => this.submitDraft(cx));
      this.handle = cx.focus_handle();
      this.handle.focus();
      this.draftInput.focus();
      if (!checking()) {
        cx.timer.after(80, () => this.draftInput.focus());
        const sp = spaces().find((s) => s.active);
        cx.spawn(async (cx) => {
          const allKnown = await knownAgents({ on: sp?.machine ?? null }).catch(() => null);
          if (Array.isArray(allKnown)) {
            const installed = allKnown.filter((a) => a.installed && Array.isArray(a.run) && a.run.length);
            if (installed.length) {
              this.draftAgents = installed;
              if (!installed.some((a) => a.key === this.draftAgentKey)) {
                this.draftAgentKey = installed.find((a) => a.key === "antigravity")?.key ?? installed[0].key;
              }
              cx.notify();
            }
          }
        });
      }
      return;
    }

    this.viewMode = localStorage.getItem("seahawks.view") === "roster" ? "roster" : "field";
    this.folded = new Set();
    this.size = { width: 268, height: 400 };

    try { this.changed = JSON.parse(localStorage.getItem("seahawks.changed") ?? "{}"); } catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};

    try {
      const td = JSON.parse(localStorage.getItem("seahawks.td") ?? "null");
      this.td = td && td.day === dayKey() ? td : { day: dayKey(), count: 0 };
    } catch {
      this.td = { day: dayKey(), count: 0 };
    }

    this.ballHolder = localStorage.getItem("seahawks.ball") || null;
    this.activePass = null;
    this.passInFlight = false;
    this.playLog = "Huddle ready · Click player to pass, right-click to set role";

    if (checking()) return;

    this.loadRoles(cx);
    cx.timer.every(5000, (cx) => this.loadRoles(cx));

    cx.timer.every(500, (cx) => {
      if (this.activePass && Date.now() >= this.activePass.until) {
        this.activePass = null;
        this.passInFlight = false;
        cx.notify();
      }
      const pending = shared("seahawks.pendingPass");
      if (pending && pending.at > (this.lastPendingAt ?? 0)) {
        this.lastPendingAt = pending.at;
        this.triggerPass(pending.from, pending.to, pending.note, cx);
      }
    });
  }

  close() {
    this.playInput?.release?.();
    this.playInput = null;
    this.draftInput?.release?.();
    this.draftInput = null;
  }

  async loadRoles(cx) {
    const raw = await readTextFile(this.rolesFile).catch(() => null);
    if (raw === this.rolesRaw) return;
    this.rolesRaw = raw;
    try {
      const parsed = JSON.parse(raw ?? "{}");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        setShared("seahawks.roles", parsed);
        cx.notify();
      }
    } catch {}
  }

  async setRoleOverride(key, roleId) {
    const current = { ...(shared("seahawks.roles") ?? {}) };
    if (roleId) current[key] = roleId;
    else delete current[key];
    setShared("seahawks.roles", current);
    const text = JSON.stringify(current, null, 2) + "\n";
    this.rolesRaw = text;
    const disk = await readTextFile(this.rolesFile).catch(() => null);
    await writeTextFile(this.rolesFile, text, disk).catch(() => {});
  }

  async submitPass(cx) {
    if (this.sending) return;
    const msg = this.playInput.value().trim();
    if (!msg) {
      this.passError = "Type a play or task to pass.";
      cx.notify();
      return;
    }
    if (!this.toAddr) {
      this.passError = "Pick a receiver player.";
      cx.notify();
      return;
    }
    this.sending = true;
    this.passError = null;
    cx.notify();
    try {
      let payload = msg;
      const sections = [];
      if (this.includeContext && this.fromAddr) {
        const readRes = await hc(["read", this.fromAddr, "--lines", "15"]).catch(() => null);
        const snippet = readRes?.stdout?.trim();
        if (snippet) sections.push(`[Handoff context from ${this.fromAddr}]:\n${snippet}`);
      }
      if (this.includeDiff) {
        const sp = spaces().find((s) => s.active);
        const refAddr = this.fromAddr ?? this.toAddr;
        const refPane = panes().find((p) => p.terminal === refAddr);
        const diffCwd = refPane?.cwd || focused()?.cwd || sp?.folder || null;
        if (diffCwd) {
          const statRes = await exec("sh", ["-c", "git --no-optional-locks status -sb 2>/dev/null; git --no-optional-locks diff --stat 2>/dev/null"], { cwd: diffCwd, on: sp?.machine ?? null }).catch(() => null);
          const diffOut = statRes?.stdout?.trim();
          if (diffOut) sections.push(`[Uncommitted diff summary in ${diffCwd}]:\n${diffOut}`);
        }
      }
      if (sections.length) payload = `${msg}\n\n${sections.join("\n\n")}`;
      const target = this.toAddr.includes("/") ? this.toAddr.split("/").pop() : this.toAddr;
      await hc(["send", target, payload]);
      setShared("seahawks.pendingPass", {
        from: this.fromAddr || this.toAddr,
        to: this.toAddr,
        note: msg.slice(0, 32),
        at: Date.now(),
      });
      const rec = agents().find((a) => a.address === this.toAddr);
      if (rec) run("pane.focus", { pane: rec.pane });
      closeOverlay(props()?.overlay);
    } catch (e) {
      this.passError = String(e?.message ?? e ?? "Could not send play");
      this.sending = false;
      cx.notify();
    }
  }

  submitDraft() {
    const spec = ROLE_BY_ID[this.draftRole] ?? ROLES[1];
    const ag = this.draftAgents.find((a) => a.key === this.draftAgentKey) ?? this.draftAgents[0];
    const sp = spaces().find((s) => s.active);
    const f = focused();
    const fp = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
    const folder = (fp?.terminal ? fp.cwd : null) || f?.cwd || sp?.folder || undefined;
    const task = this.draftInput?.value()?.trim();
    run("tab.new", {
      ...(sp?.id ? { space: sp.id } : {}),
      ...(folder ? { folder } : {}),
      argv: ag?.run ?? ["agy"],
      name: `${spec.pos} · ${spec.title}`,
      ...(task ? { task } : {}),
    });
    closeOverlay(props()?.overlay);
  }

  triggerPass(from, to, note, cx) {
    if (!to) return;
    const prev = from ?? this.ballHolder ?? to;
    this.ballHolder = to;
    try { localStorage.setItem("seahawks.ball", to); } catch {}
    if (prev !== to) {
      this.activePass = { from: prev, to, note, until: Date.now() + 1450 };
      this.passInFlight = false;
      cx.timer.after(20, (cx) => {
        if (this.activePass && this.activePass.to === to) {
          this.passInFlight = true;
          cx.notify();
        }
      });
    }
    cx.notify();
  }

  syncState(list, roster, now, cx) {
    let dirty = false;
    const tabsById = new Map(spaces().flatMap((s) => s.tabs || []).map((tb) => [tb.id, tb]));
    for (const a of list) {
      const tb = tabsById.get(a.tab);
      const prev = this.changed[a.address];
      const existingSentAt = prev?.sentAt ?? null;
      const startedNow = prev?.s !== "working" && a.status === "working";
      const inferredSentAt = startedNow
        ? (tb?.working_since || now)
        : (existingSentAt ?? (a.status === "working" ? (tb?.working_since || tb?.changed_at || now) : (tb?.working_since || tb?.changed_at || null)));

      if (prev?.s === a.status && existingSentAt === inferredSentAt) continue;
      const r = roster[a.address];
      if (prev && prev.s === "working" && (a.status === "done" || a.status === "idle")) {
        if (this.td.day !== dayKey()) this.td = { day: dayKey(), count: 0 };
        this.td.count += 1;
        try { localStorage.setItem("seahawks.td", JSON.stringify(this.td)); } catch {}
        this.playLog = r?.unit === "defense"
          ? `PLAY CLEARED: ${r.pos} #${r.num} (${r.role}) signed off!`
          : `TOUCHDOWN! ${r.pos} #${r.num} (${r.name}) scored!`;
      } else if (prev?.s !== a.status && a.status === "blocked") {
        this.playLog = r?.unit === "defense"
          ? `🚩 REVIEW FLAG: ${r.pos} #${r.num} (${r.role}) flagged play!`
          : `🚩 AUDIBLE: ${r.pos} #${r.num} needs you!`;
      }
      this.changed[a.address] = {
        s: a.status,
        at: prev?.s !== a.status ? now : (prev?.at ?? now),
        sentAt: inferredSentAt,
      };
      dirty = true;
    }
    if (dirty) {
      const live = new Set(list.map((a) => a.address));
      for (const k of Object.keys(this.changed)) if (!live.has(k) && now - this.changed[k].at > 30 * 86400000) delete this.changed[k];
      try { localStorage.setItem("seahawks.changed", JSON.stringify(this.changed)); } catch {}
    }

    const liveSet = new Set(list.map((a) => a.address));
    const focusedAgent = list.find((a) => a.focused);
    const workingAgents = list.filter((a) => a.status === "working");
    let nextHolder = this.ballHolder && liveSet.has(this.ballHolder) ? this.ballHolder : null;

    if (focusedAgent && focusedAgent.address !== this.lastFocusedAddr) {
      this.lastFocusedAddr = focusedAgent.address;
      nextHolder = focusedAgent.address;
    } else if (!nextHolder) {
      nextHolder = focusedAgent?.address ?? workingAgents[0]?.address ?? list[0]?.address ?? null;
    } else if (workingAgents.length > 0 && !workingAgents.some((a) => a.address === nextHolder)) {
      nextHolder = workingAgents[0].address;
    }

    if (nextHolder && nextHolder !== this.ballHolder) {
      const oldHolder = this.ballHolder;
      this.ballHolder = nextHolder;
      try { localStorage.setItem("seahawks.ball", nextHolder); } catch {}
      const fromSlot = oldHolder ? roster[oldHolder] : null;
      const toSlot = roster[nextHolder];
      if (fromSlot && toSlot && oldHolder !== nextHolder) {
        this.playLog = toSlot.unit === "defense"
          ? `REVIEW HANDOFF: ${fromSlot.pos} #${fromSlot.num} → ${toSlot.pos} #${toSlot.num} (${toSlot.role})`
          : `PASS COMPLETE: ${fromSlot.pos} #${fromSlot.num} → ${toSlot.pos} #${toSlot.num} (${toSlot.role})`;
        if (!checking()) {
          this.activePass = { from: oldHolder, to: nextHolder, until: now + 1450 };
          this.passInFlight = false;
          cx.timer.after(20, (cx) => {
            if (this.activePass && this.activePass.to === nextHolder) {
              this.passInFlight = true;
              cx.notify();
            }
          });
        }
      } else if (toSlot) {
        this.playLog = `${toSlot.pos} #${toSlot.num} (${toSlot.role}) takes the snap`;
      }
    } else if (!nextHolder) {
      this.ballHolder = null;
    }

    const nextShared = {
      ballHolder: this.ballHolder,
      touchdowns: this.td.day === dayKey() ? this.td.count : 0,
      roster,
      workingAddrs: workingAgents.map((a) => a.address),
      sentTimes: Object.fromEntries(list.map((a) => [a.address, this.changed[a.address]?.sentAt]).filter(([, v]) => Boolean(v))),
      playLog: this.playLog,
    };
    const prevShared = shared("seahawks.state");
    if (JSON.stringify(prevShared) !== JSON.stringify(nextShared)) {
      setShared("seahawks.state", nextShared);
    }
  }

  renderRolePicker(t) {
    const p = props() ?? {};
    const targetKey = p.pane || p.address;
    const overrides = shared("seahawks.roles") ?? {};
    const currentOverride = overrides[targetKey] ?? null;
    const sea = shared("seahawks.state") ?? {};
    const activeRole = (p.address && sea.roster?.[p.address]) || null;

    return v_flex()
      .id("seahawks-role-picker")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          closeOverlay(p.overlay);
          cx.stop_propagation();
        }
      })
      .size_full()
      .p(8)
      .gap(4)
      .rounded(8)
      .bg("#001933")
      .border(1.5)
      .border_color("#69be2888")
      .child(h_flex().px(6).pb(5).border_b(1).border_color(t.border).justify_between().items_center()
        .child(v_flex().gap(0)
          .child(div().font_bold().text_size(11).text_color("#f0f4f8").child("ASSIGN POSITION"))
          .when(Boolean(p.name || activeRole?.name), el => el.child(div().text_size(9.5).text_color(t.dim).truncate().child(p.name || activeRole?.name))))
        .child(div().id("rp-esc").px(5).py(1).rounded(4).bg("#072d54").text_size(9).font_bold().text_color(t.muted)
          .cursor_pointer().on_click(() => closeOverlay(p.overlay)).child("ESC")))
      .child(v_flex().gap(2)
        .child(h_flex().id("role-auto").h(26).px(8).rounded(5).items_center().justify_between().cursor_pointer()
          .bg(!currentOverride ? "#69be2822" : "#00000000")
          .hover(s => s.bg(t.hover))
          .on_click(() => {
            this.setRoleOverride(targetKey, null);
            closeOverlay(p.overlay);
          })
          .child(div().text_size(11).font_semibold().text_color(!currentOverride ? "#69be28" : t.muted).child("Auto-detect from title"))
          .when(!currentOverride, el => el.child(div().size(6).rounded_full().bg("#69be28"))))
        .children(ROLES.map((r) => {
          const picked = currentOverride === r.id || (!currentOverride && activeRole?.id === r.id);
          return h_flex().id(`role-${r.id}`).h(28).px(8).gap(8).rounded(5).items_center().justify_between().cursor_pointer()
            .bg(currentOverride === r.id ? "#69be2826" : "#00000000")
            .hover(s => s.bg(t.hover))
            .on_click(() => {
              this.setRoleOverride(targetKey, r.id);
              closeOverlay(p.overlay);
            })
            .child(h_flex().gap(7).items_center()
              .child(div().w(26).px(4).py(1).rounded(4).bg(r.unit === "defense" ? "#32404d" : "#0d3a68")
                .border(1).border_color(r.color + "66").text_center().font_bold().text_size(9.5).text_color(r.color).child(r.pos))
              .child(div().text_size(11.5).font_medium().text_color(picked ? t.foreground : t.muted).child(r.title)))
            .child(div().text_size(9).font_bold().text_color(r.unit === "defense" ? "#f5c542" : "#69be28")
              .child(r.unit === "defense" ? "DEF" : "OFF"));
        })))
      .when(Boolean(p.address), el => el.child(
        div().id("rp-pass").h(26).mt(2).rounded(5).bg("#69be28").flex().items_center().justify_center().cursor_pointer()
          .text_size(10.5).font_bold().text_color("#00172e").hover(s => s.bg("#7bd438"))
          .on_click(() => {
            const addr = p.address;
            closeOverlay(p.overlay);
            openOverlay({ mod: "seahawks-field", kind: "dialog", frame: "none", width: 460, height: 375, props: { passModal: true, to: addr } });
          })
          .child("🏈 Throw Pass to This Player")
      ));
  }

  renderPassModal(t) {
    const list = agents();
    const overrides = shared("seahawks.roles") ?? {};
    const roster = assignRoster(list, overrides);
    const toSpec = this.toAddr && roster[this.toAddr] ? ROLE_BY_ID[roster[this.toAddr].id] : null;

    const chip = (id, text, active, onClick) => div().id(id).px(8).py(4).rounded(6).cursor_pointer()
      .bg(active ? "#69be28" : "#072d54")
      .border(1).border_color(active ? "#69be28" : "#a5acaf33")
      .text_size(10).font_bold().text_color(active ? "#00172e" : "#f0f4f8")
      .hover((s) => s.bg(active ? "#78d134" : "#0d3a68"))
      .on_click(onClick).child(text);

    return v_flex()
      .id("seahawks-pass-modal")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          closeOverlay(props()?.overlay);
          cx.stop_propagation();
        }
      })
      .size_full()
      .p(14)
      .gap(9)
      .rounded(10)
      .bg("#001933")
      .border(1.5)
      .border_color("#69be2888")
      .child(h_flex().justify_between().items_center().pb(6).border_b(1).border_color(t.border)
        .child(h_flex().gap(7).items_center()
          .child(drawFootball(15, { primary: true, still: true }))
          .child(div().font_bold().text_size(13).text_color("#f0f4f8").child("CALL A PASS PLAY")))
        .child(div().id("pass-esc").px(7).py(2).rounded(4).bg("#072d54").border(1).border_color(t.border)
          .text_size(10).font_bold().text_color(t.muted).cursor_pointer().hover(s => s.text_color(t.foreground))
          .on_click(() => closeOverlay(props()?.overlay)).child("ESC")))
      .when(list.length === 0, (el) => el.child(div().py(20).text_size(12).text_color(t.muted)
        .child("No agents on the field yet. Start Claude, Codex, OpenCode, or another agent first!")))
      .when(list.length > 0, (el) => el
        .child(v_flex().gap(4)
          .child(div().text_size(10).font_bold().text_color(t.muted).child("PASSER (OPTIONAL CONTEXT)"))
          .child(h_flex().gap(5).flex_wrap().children(list.map((a) => {
            const r = roster[a.address];
            return chip(`from-${a.address}`, `${r.pos} #${r.num} (${r.role})`.slice(0, 24), this.fromAddr === a.address,
              (_e, cx) => { this.fromAddr = a.address; cx.notify(); });
          }))))
        .child(v_flex().gap(4)
          .child(div().text_size(10).font_bold().text_color("#69be28").child("RECEIVER (THROW PLAY TO)"))
          .child(h_flex().gap(5).flex_wrap().children(list.map((a) => {
            const r = roster[a.address];
            return chip(`to-${a.address}`, `${r.pos} #${r.num} (${r.role})`.slice(0, 24), this.toAddr === a.address,
              (_e, cx) => { this.toAddr = a.address; cx.notify(); });
          }))))
        .when(Boolean(toSpec?.passPrompt), (el) => el.child(h_flex().gap(6).items_center()
          .child(div().text_size(9.5).text_color(t.dim).child("Playbook:"))
          .child(div().id("quick-play").px(7).py(2).rounded(4).bg("#072d54").border(1).border_color(toSpec.color + "55")
            .cursor_pointer().text_size(10).text_color(toSpec.color).hover(s => s.bg("#0d3a68"))
            .on_click((_e, cx) => { this.playInput.set_value(toSpec.passPrompt); cx.notify(); })
            .child(`+ "${toSpec.passPrompt}"`))))
        .child(h_flex().id("toggle-ctx").gap(7).items_center().cursor_pointer().py(1)
          .on_click((_e, cx) => { this.includeContext = !this.includeContext; cx.notify(); })
          .child(div().size(14).rounded(3).border(1).border_color(this.includeContext ? "#69be28" : "#a5acaf66")
            .bg(this.includeContext ? "#69be28" : "#002244").flex().items_center().justify_center()
            .text_size(10).font_bold().text_color("#00172e").child(this.includeContext ? "✓" : ""))
          .child(div().text_size(11).text_color(t.muted).child("Attach last 15 lines from passer's terminal")))
        .child(h_flex().id("toggle-diff").gap(7).items_center().cursor_pointer().py(1)
          .on_click((_e, cx) => { this.includeDiff = !this.includeDiff; cx.notify(); })
          .child(div().size(14).rounded(3).border(1).border_color(this.includeDiff ? "#69be28" : "#a5acaf66")
            .bg(this.includeDiff ? "#69be28" : "#002244").flex().items_center().justify_center()
            .text_size(10).font_bold().text_color("#00172e").child(this.includeDiff ? "✓" : ""))
          .child(div().text_size(11).text_color(t.muted).child("Attach uncommitted git status & diff --stat")))
        .child(div().h(32).px(9).rounded(6).bg("#001224").border(1).border_color("#69be2866").flex().items_center()
          .child(Input.new(this.playInput).size_full().text_size(12).text_color(t.foreground)))
        .when(Boolean(this.passError), (e2) => e2.child(div().text_size(11).text_color("#f26d7d").child(this.passError)))
        .child(h_flex().justify_end().gap(8).pt(2)
          .child(div().id("pass-cancel").px(10).h(28).rounded(6).bg("#072d54").flex().items_center().cursor_pointer()
            .text_size(11).font_semibold().text_color(t.muted).hover(s => s.text_color(t.foreground))
            .on_click(() => closeOverlay(props()?.overlay)).child("Cancel"))
          .child(div().id("pass-throw").px(12).h(28).rounded(6).bg("#69be28").flex().items_center().cursor_pointer()
            .text_size(11).font_bold().text_color("#00172e").hover(s => s.bg("#7bd438"))
            .on_click((_e, cx) => this.submitPass(cx)).child(this.sending ? "Throwing..." : "🏈 Throw Pass"))));
  }

  renderDraftModal(t) {
    const spec = ROLE_BY_ID[this.draftRole] ?? ROLES[1];
    const chip = (id, text, active, accent, onClick) => div().id(id).px(8).py(4).rounded(6).cursor_pointer()
      .bg(active ? accent : "#072d54")
      .border(1).border_color(active ? accent : "#a5acaf33")
      .text_size(10).font_bold().text_color(active ? "#00172e" : "#f0f4f8")
      .hover((s) => s.bg(active ? accent : "#0d3a68"))
      .on_click(onClick).child(text);

    return v_flex()
      .id("seahawks-draft-modal")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          closeOverlay(props()?.overlay);
          cx.stop_propagation();
        }
      })
      .size_full()
      .p(14)
      .gap(10)
      .rounded(10)
      .bg("#001933")
      .border(1.5)
      .border_color("#69be2888")
      .child(h_flex().justify_between().items_center().pb(6).border_b(1).border_color(t.border)
        .child(div().font_bold().text_size(13).text_color("#f0f4f8").child("DRAFT NEW PLAYER"))
        .child(div().id("draft-esc").px(7).py(2).rounded(4).bg("#072d54").border(1).border_color(t.border)
          .text_size(10).font_bold().text_color(t.muted).cursor_pointer().hover(s => s.text_color(t.foreground))
          .on_click(() => closeOverlay(props()?.overlay)).child("ESC")))
      .child(v_flex().gap(5)
        .child(div().text_size(10).font_bold().text_color("#69be28").child("POSITION & ROLE"))
        .child(h_flex().gap(5).flex_wrap().children(ROLES.filter((r) => r.id !== "OL").map((r) =>
          chip(`draft-role-${r.id}`, `${r.pos} · ${r.title}`, this.draftRole === r.id, r.color, (_e, cx) => {
            this.draftRole = r.id;
            cx.notify();
          })
        ))))
      .child(v_flex().gap(5)
        .child(div().text_size(10).font_bold().text_color(t.muted).child("AGENT PROGRAM"))
        .child(h_flex().gap(5).flex_wrap().children(this.draftAgents.map((ag) =>
          chip(`draft-ag-${ag.key}`, ag.name, this.draftAgentKey === ag.key, "#69be28", (_e, cx) => {
            this.draftAgentKey = ag.key;
            cx.notify();
          })
        ))))
      .when(Boolean(spec?.passPrompt), (el) => el.child(h_flex().gap(6).items_center()
        .child(div().text_size(9.5).text_color(t.dim).child("Preset:"))
        .child(div().id("draft-preset").px(7).py(2).rounded(4).bg("#072d54").border(1).border_color(spec.color + "55")
          .cursor_pointer().text_size(10).text_color(spec.color).hover(s => s.bg("#0d3a68"))
          .on_click((_e, cx) => { this.draftInput.set_value(spec.passPrompt); cx.notify(); })
          .child(`+ "${spec.passPrompt}"`))))
      .child(div().h(32).px(9).rounded(6).bg("#001224").border(1).border_color("#69be2866").flex().items_center()
        .child(Input.new(this.draftInput).size_full().text_size(12).text_color(t.foreground)))
      .child(h_flex().justify_end().gap(8).pt(2)
        .child(div().id("draft-cancel").px(10).h(28).rounded(6).bg("#072d54").flex().items_center().cursor_pointer()
          .text_size(11).font_semibold().text_color(t.muted).hover(s => s.text_color(t.foreground))
          .on_click(() => closeOverlay(props()?.overlay)).child("Cancel"))
        .child(div().id("draft-launch").px(12).h(28).rounded(6).bg("#69be28").flex().items_center().cursor_pointer()
          .text_size(11).font_bold().text_color("#00172e").hover(s => s.bg("#7bd438"))
          .on_click(() => this.submitDraft()).child(`+ Draft ${spec.pos}`)));
  }

  tree(all, addr, lead = []) {
    const kids = all.filter((k) => k.parent === addr && k.state === "live");
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  renderRosterView(t, list, all, roster, shown, detail) {
    const statusPill = (st, unit) => {
      if (st === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color("#69be28").spin(900);
      if (st === "blocked") return div().px(5).h(17).rounded(4).bg("#f5c54228").text_size(9.5).font_bold().text_color("#f5c542").flex().items_center().child("FLAG");
      if (st === "done") return div().px(5).h(17).rounded(4).bg("#69be2828").text_size(9.5).font_bold().text_color("#69be28").flex().items_center().child(unit === "defense" ? "OK" : "TD");
      return div().size(7).rounded_full().border(1.5).border_color("#a5acaf");
    };

    const rows = list.flatMap((a) => {
      const slot = roster[a.address];
      const hasBall = this.ballHolder === a.address;
      const working = a.status === "working";
      const subs = this.tree(all, a.address);
      const name = detail.get(a.address) || a.space_name || slot.name;
      const mainRow = h_flex().id(`roster-${a.address}`).h(36).px(8).gap(7).rounded(7).items_center().cursor_pointer()
        .when(a.focused, (el) => el.bg(t.selected))
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          this.triggerPass(this.ballHolder, a.address, null, cx);
          run("pane.focus", { pane: a.pane });
        })
        .child(div().id(`rbadge-${a.address}`).cursor_pointer().tooltip("Click to change football position")
          .on_click((_e, cx) => {
            cx.stop_propagation();
            openOverlay({ mod: "seahawks-field", kind: "popup", frame: "none", width: 265, height: 390, props: { rolePicker: true, address: a.address, pane: a.pane, name } });
          })
          .child(rosterBadge(slot.pos, slot.num, hasBall, working, slot.unit)))
        .when(hasBall, (el) => el.child(div().text_size(11).child("🏈")))
        .when(!hasBall && working, (el) => el.child(div().text_size(10).text_color("#69be28").child("⚡")))
        .child(v_flex().flex_1().min_w(0).gap(0)
          .child(div().truncate().text_size(12).font_medium().text_color(t.foreground).child(name))
          .child(div().truncate().text_size(10).text_color(t.dim).child(`${slot.role} · ${a.space_name}`)))
        .child(statusPill(a.status, slot.unit));

      const subRows = this.folded.has(a.address) ? [] : subs.map((s) => {
        const k = s.t;
        const st = k.status === "error" ? "blocked" : k.status === "done" ? "idle" : k.status;
        return h_flex().id(`sub-${k.address}`).pl(28).pr(8).h(24).gap(6).items_center().rounded(6).cursor_pointer()
          .when(k.address === shown, (el) => el.bg(t.raised))
          .hover((st2) => st2.bg(t.hover))
          .on_click(() => run("terminal.peek", { terminal: k.address }))
          .child(div().text_size(9.5).font_bold().text_color("#a5acaf").child("OL"))
          .child(div().flex_1().truncate().text_size(11).text_color(t.muted).child(k.name || k.template || k.program?.name || k.address))
          .child(statusPill(st, "offense"));
      });
      return [mainRow, ...subRows];
    });

    return v_flex().id("roster-scroll").flex_1().min_h(0).px(8).py(6).gap(3).overflow_y_scrollbar().children(rows);
  }

  renderFieldView(t, list, all, roster, detail) {
    const sz = this.size ?? { width: 268, height: 380 };
    const W = Math.max(160, sz.width);
    const H = Math.max(180, sz.height);
    const workingCount = list.filter((a) => a.status === "working").length;
    const blockedCount = list.filter((a) => a.status === "blocked").length;
    const doneCount = list.filter((a) => a.status === "done").length;

    const { node: turfNode, endH, turfTop, turfH } = drawField(W, H, { workingCount, blockedCount, doneCount });

    const byStatus = { idle: [], blocked: [], working: [], done: [] };
    for (const a of list) (byStatus[a.status] ?? byStatus.idle).push(a);

    const playerH = list.length <= 4 ? 42 : list.length <= 8 ? 34 : 28;
    const playerW = Math.round((playerH * 36) / 44);
    const coords = new Map();

    const placeBand = (items, yFrac) => {
      const n = items.length;
      if (!n) return;
      const cols = Math.min(n, Math.max(1, Math.floor((W - 20) / (playerW + 24))));
      items.forEach((a, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const rowCount = Math.min(cols, n - row * cols);
        const spanW = W - 24;
        const xCenter = 12 + ((col + 0.5) * spanW) / rowCount;
        const x = Math.max(8, Math.min(W - playerW - 8, Math.round(xCenter - playerW / 2)));
        const yBase = turfTop + turfH * yFrac;
        const y = Math.max(endH + 4, Math.min(H - endH - playerH - 22, Math.round(yBase + row * (playerH + 22) - playerH / 2)));
        coords.set(a.address, { x, y, cx: x + playerW / 2, cy: y + playerH / 2 });
      });
    };

    placeBand(byStatus.idle, 0.22);
    placeBand(byStatus.blocked, 0.43);
    placeBand(byStatus.working, 0.60);
    placeBand(byStatus.done, 0.84);

    let passVisual = [];
    if (this.activePass) {
      const fromPos = coords.get(this.activePass.from);
      const toPos = coords.get(this.activePass.to);
      if (fromPos && toPos) {
        const steps = Math.max(4, Math.min(20, Math.floor(Math.hypot(toPos.cx - fromPos.cx, toPos.cy - fromPos.cy) / 10)));
        for (let k = 1; k < steps; k++) {
          const dx = fromPos.cx + ((toPos.cx - fromPos.cx) * k) / steps - 2;
          const dy = fromPos.cy + ((toPos.cy - fromPos.cy) * k) / steps - 2;
          passVisual.push(div().absolute().left(Math.round(dx)).top(Math.round(dy)).w(4).h(4).rounded(2).bg("#f4f7fa99"));
        }
        const bx = this.passInFlight ? toPos.cx - 9 : fromPos.cx - 9;
        const by = this.passInFlight ? toPos.cy - 6 : fromPos.cy - 6;
        passVisual.push(
          div().id("passing-ball").absolute().left(Math.round(bx)).top(Math.round(by))
            .transition("left", { duration: 600, easing: "ease-out" })
            .transition("top", { duration: 600, easing: "ease-out" })
            .child(drawFootball(18, { primary: true }))
        );
      }
    }

    const livePanes = panes();
    const players = list.map((a) => {
      const pos = coords.get(a.address);
      if (!pos) return null;
      const slot = roster[a.address];
      const hasBall = this.ballHolder === a.address;
      const hasOptionBall = !hasBall && a.status === "working";
      const labelTxt = detail.get(a.address) || a.space_name || slot.name;
      const parentTerm = all.find((t) => t.address === a.address);
      const threadCount = Number(parentTerm?.labels?.["agent.threads"] || 0) || 0;
      const subs = all.filter((k) => k.parent === a.address && k.state === "live");
      const normSubStatus = (k) => (k.status === "error" ? "blocked" : k.status === "done" ? "idle" : typeof k.status === "string" ? k.status : (k.status?.state ?? "idle"));
      const subItems = subs.map((k) => ({
        address: k.address,
        status: normSubStatus(k),
        label: clean(k.name) || k.address,
        hasPane: livePanes.some((p) => p.terminal === k.address),
      }));
      for (let t = subItems.length; t < threadCount; t++) {
        subItems.push({ address: null, status: "working", label: `Sub-agent #${t + 1}`, hasPane: false });
      }
      const shownSubs = subItems.slice(0, 3);
      const overflowSubs = Math.max(0, subItems.length - 3);
      const hasFlag = a.status === "blocked";
      const refH = Math.max(24, Math.round(playerH * 0.84));
      const subH = Math.max(18, Math.round(playerH * 0.56));
      const tagBg = a.focused ? "#69be28" : hasFlag ? "#f5c542" : hasBall ? "#0d3a68" : "#001933dd";
      const tagInk = a.focused || hasFlag ? "#00172e" : "#f0f4f8";
      const boxW = Math.min(W - 12, Math.max(116, playerW + 68 + (hasFlag ? 34 : 0) + shownSubs.length * 22 + (overflowSubs > 0 ? 24 : 0)));
      const boxLeft = Math.max(6, Math.min(W - boxW - 6, Math.round(pos.cx - boxW / 2)));

      const sentAt = this.changed[a.address]?.sentAt ?? null;
      const sentNote = sentAt ? ` · Last sent: ${clockTime(sentAt)} (${relAge(sentAt)})` : "";

      return v_flex()
        .id(`player-${a.address}`)
        .absolute()
        .left(boxLeft)
        .top(pos.y)
        .w(boxW)
        .items_center()
        .cursor_pointer()
        .tooltip(`${hasFlag ? "🚩 PENALTY FLAG · Needs attention · " : ""}${slot.pos} #${slot.num} · ${slot.role} (${labelTxt})${sentNote} · Left-click: pass & focus · Right-click: change role`)
        .on_click((_e, cx) => {
          this.triggerPass(this.ballHolder, a.address, null, cx);
          run("pane.focus", { pane: a.pane });
        })
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: "seahawks-field", kind: "popup", frame: "none", width: 265, height: 390, props: { rolePicker: true, address: a.address, pane: a.pane, name: labelTxt } });
        })
        .child(
          h_flex()
            .items_end()
            .justify_center()
            .gap(3)
            .when(hasFlag, (el) => el.child(
              div()
                .id(`ref-${a.address}`)
                .tooltip(`REF · Flag on the play! ${slot.pos} #${slot.num} needs your input`)
                .child(drawRef(refH))
            ))
            .child(drawPlayer(playerH, { status: a.status, num: slot.num, unit: slot.unit, hasBall, hasOptionBall }))
            .children(shownSubs.map((sub, j) => {
              const el = div()
                .id(`sub-${a.address}-${j}`)
                .cursor_pointer()
                .tooltip(`OL #${71 + j} · ${sub.label} (${sub.status})${sub.address ? sub.hasPane ? " · Click to focus" : " · Click to peek" : ""}`)
                .child(drawPlayer(subH, { status: sub.status, num: 71 + j, unit: "offense", hasOptionBall: sub.status === "working" }));
              return sub.address
                ? el.on_click((e, cx) => {
                    e?.stop_propagation?.();
                    cx?.stop_propagation?.();
                    run(sub.hasPane ? "pane.focus" : "terminal.peek", { terminal: sub.address });
                  })
                : el;
            }))
            .when(overflowSubs > 0, (el) => el.child(
              div().px(4).py(0.5).rounded(3).bg("#002244dd").border(1).border_color("#69be2866")
                .text_size(8).font_bold().text_color("#69be28").child(`+${overflowSubs}`)
            ))
        )
        .child(div().mt(1).max_w(boxW - 4).px(5).py(1).rounded(4).bg(tagBg)
          .border(1).border_color(hasBall ? "#69be28" : slot.unit === "defense" ? "#f5c54255" : "#a5acaf33")
          .text_size(9).font_bold().text_color(tagInk).truncate()
          .child(`${slot.pos} #${slot.num} · ${slot.role}`));
    }).filter(Boolean);

    return div()
      .id("field-canvas")
      .relative()
      .flex_1()
      .min_h(0)
      .overflow_hidden()
      .on_size_change((s, cx) => {
        const z = Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1;
        const w = s.width / z;
        const h = s.height / z;
        if (Math.abs(w - this.size.width) > 2 || Math.abs(h - this.size.height) > 2) {
          this.size = { width: w, height: h };
          cx.notify();
        }
      })
      .child(turfNode)
      .children(players)
      .children(passVisual)
      .when(list.length === 0, (el) => el.child(
        div().absolute().left(14).right(14).top(Math.round(H * 0.42)).p(10).rounded(8)
          .bg("#001933ee").border(1).border_color("#69be2855")
          .text_size(11.5).text_color("#f0f4f8")
          .child("Field is empty. Start an agent in any tab to draft them onto the Seahawks roster!")
      ));
  }

  render(cx) {
    const t = theme();
    if (props()?.rolePicker) return this.renderRolePicker(t);
    if (props()?.passModal) return this.renderPassModal(t);
    if (props()?.draftModal) return this.renderDraftModal(t);

    const collapsed = narrow();
    let list = agents();
    const all = terminals();
    const shown = focused()?.agent;
    const now = Date.now();

    const nested = new Set(collapsed ? [] : list.flatMap((a) => this.tree(all, a.address).map((s) => s.t.address)));
    list = list.filter((a) => a.pinned || !nested.has(a.address));

    const ordered = [...list].sort((x, y) => (RANK[y.status] ?? 0) - (RANK[x.status] ?? 0) || y.seq - x.seq);
    setAgentOrder(ordered.map((a) => a.address));

    const leads = leadPanes(panes());
    const tabs = new Map(spaces().flatMap((s) => s.tabs).map((tab) => [tab.id, tab]));
    const tabCounts = new Map();
    for (const a of ordered) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    const detail = new Map(ordered.map((a) => {
      const tab = tabs.get(a.tab);
      const many = tabCounts.get(a.tab) > 1;
      const lbl = tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab)) : (a.title || a.program?.name || "");
      return [a.address, /^\d+$/.test(lbl) ? (a.program?.name || a.space_name) : lbl];
    }));

    const overrides = shared("seahawks.roles") ?? {};
    // Assign roster in stable model order (`list`) so players keep their jersey # and position across status changes.
    const roster = assignRoster(list, overrides, detail);
    this.syncState(ordered, roster, now, cx);

    if (collapsed) {
      return v_flex().size_full().min_h(0).bg(t.chrome).border_t(1).border_color(t.border)
        .child(v_flex().id("ag-rail").flex_1().min_h(0).py(6).gap(4).overflow_y_scrollbar()
          .children(ordered.map((a) => {
            const slot = roster[a.address];
            const hasBall = this.ballHolder === a.address;
            return h_flex().id(`rail-${a.address}`).h(26).mx(6).px(4).rounded(6).items_center().justify_between()
              .bg(a.focused ? t.selected : "#00000000").cursor_pointer().hover(s => s.bg(t.hover))
              .tooltip(`${slot.pos} #${slot.num} · ${slot.role}`)
              .on_click((_e, cx) => {
                this.triggerPass(this.ballHolder, a.address, null, cx);
                run("pane.focus", { pane: a.pane });
              })
              .child(div().text_size(10.5).font_bold().text_color(hasBall ? "#69be28" : t.foreground).child(`#${slot.num}`))
              .child(div().size(6).rounded_full().bg(a.status === "blocked" ? "#f5c542" : a.status === "working" || a.status === "done" ? "#69be28" : "#a5acaf"));
          })))
        .child(h_flex().h(28).items_center().justify_center()
          .child(div().id("collapse").text_size(13).text_color(t.dim).cursor_pointer().hover(s => s.text_color(t.foreground))
            .on_click(toggleSidebar).child("»")));
    }

    const workingCount = ordered.filter((a) => a.status === "working").length;
    const tdCount = this.td.day === dayKey() ? this.td.count : 0;
    const driveBanner = workingCount > 1 ? `NO-HUDDLE · ${workingCount}` : workingCount === 1 ? "DRIVING" : "HUDDLE";

    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .child(h_flex().px(8).py(7).gap(4).flex_none().items_center().justify_between().bg("#00152b").border_b(1).border_color(t.border)
        .child(h_flex().gap(4).items_center().min_w(0)
          .child(div().px(5).py(1).rounded(4).bg(workingCount > 0 ? "#69be2828" : "#072d54")
            .border(1).border_color(workingCount > 0 ? "#69be2877" : t.border)
            .font_bold().text_size(9).text_color(workingCount > 0 ? "#69be28" : t.muted).child(driveBanner))
          .child(div().text_size(9.5).font_bold().text_color(t.dim).child(`${tdCount}TD`)))
        .child(h_flex().gap(4).flex_none().items_center()
          .when(ordered.length > 0, (el) => el.child(div().id("btn-pass-play").px(5).h(20).rounded(4).bg("#69be28").flex().items_center().cursor_pointer()
            .text_size(9.5).font_bold().text_color("#00172e").hover(s => s.bg("#7bd438"))
            .tooltip("Pass the ball (send task) to an agent")
            .on_click(() => openOverlay({ mod: "seahawks-field", kind: "dialog", frame: "none", width: 460, height: 375, props: { passModal: true } }))
            .child("PASS")))
          .child(div().id("btn-draft-player").px(5).h(20).rounded(4).bg("#072d54").border(1).border_color("#69be2866")
            .flex().items_center().cursor_pointer().text_size(9.5).font_bold().text_color("#69be28")
            .hover(s => s.bg("#0d3a68"))
            .tooltip("Draft a new player tab with a preset position & agent CLI")
            .on_click(() => openOverlay({ mod: "seahawks-field", kind: "dialog", frame: "none", width: 460, height: 360, props: { draftModal: true } }))
            .child("+ DRAFT"))
          .child(div().id("btn-view-mode").px(5).h(20).rounded(4).bg("#072d54").border(1).border_color(t.border)
            .flex().items_center().cursor_pointer().text_size(9.5).font_bold().text_color(t.muted)
            .hover(s => s.text_color(t.foreground))
            .on_click((_e, cx) => {
              this.viewMode = this.viewMode === "field" ? "roster" : "field";
              try { localStorage.setItem("seahawks.view", this.viewMode); } catch {}
              cx.notify();
            })
            .child(this.viewMode === "field" ? "ROSTER" : "FIELD"))))
      .child(this.viewMode === "field"
        ? this.renderFieldView(t, ordered, all, roster, detail)
        : this.renderRosterView(t, ordered, all, roster, shown, detail))
      .child(h_flex().h(22).px(10).gap(6).flex_none().items_center().bg("#00152b").border_t(1).border_color(t.border)
        .child(div().size(5).rounded_full().bg("#69be28"))
        .child(div().flex_1().truncate().text_size(9.5).font_semibold().text_color(t.muted).child(this.playLog)));
  }
}
