import { panes, focused, spaces, run, shared, setShared, openOverlay, home } from "herdr";

const MD_RE = /\.(md|markdown|mdx)$/i;

function stripLocationSuffix(raw) {
  return raw
    .replace(/#[^#]*$/, "")
    .replace(/:\d+(?::\d+)?$/, "");
}

function decodeFileUri(raw) {
  if (!raw.startsWith("file://")) return raw;
  let rest = raw.slice("file://".length);
  if (rest.startsWith("localhost/")) rest = rest.slice("localhost".length);
  else if (!rest.startsWith("/")) return null;
  try {
    return decodeURIComponent(rest);
  } catch {
    return rest;
  }
}

function resolveMarkdownPath(link, source) {
  if (!link) return null;
  if (link.kind !== "file" && !(link.kind === "url" && String(link.url || "").startsWith("file://"))) {
    return null;
  }

  let candidate = link.kind === "file" ? link.path : null;
  const rawInput = link.kind === "file" ? link.raw : link.url;
  if (!candidate && rawInput) {
    let raw = rawInput.trim().replace(/^['"`]|['"`]$/g, "");
    if (raw.startsWith("file://")) {
      raw = decodeFileUri(raw);
      if (!raw) return null;
    }
    raw = stripLocationSuffix(raw);
    if (raw.startsWith("~/")) {
      const h = home();
      if (h) raw = `${h.replace(/\/+$/, "")}/${raw.slice(2)}`;
    } else if (!raw.startsWith("/") && source?.cwd) {
      raw = `${source.cwd.replace(/\/+$/, "")}/${raw.replace(/^\.\//, "")}`;
    }
    candidate = raw;
  }

  if (candidate) candidate = stripLocationSuffix(candidate);
  if (!candidate || !MD_RE.test(candidate)) return null;
  return { file: candidate, line: link.line ?? null };
}

function basename(path) {
  const parts = String(path || "").split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || path || "Playbook";
}

function pushRecent(entry) {
  const prev = Array.isArray(shared("seahawks.playbook.recent")) ? shared("seahawks.playbook.recent") : [];
  const next = [entry, ...prev.filter((item) => !(item?.file === entry.file && (item?.on ?? null) === (entry.on ?? null)))].slice(0, 15);
  setShared("seahawks.playbook.recent", next);
}

export async function handleLink({ link, source }) {
  const target = resolveMarkdownPath(link, source);
  if (!target) return "pass";

  const allPanes = panes();
  const activeSpaceTab = spaces().find((s) => s.active)?.tabs?.find((t) => t.selected)?.id;
  const tabId = source?.tab ?? focused()?.tab ?? activeSpaceTab ?? "global";
  const prevSeq = Number(shared(`seahawks.playbook.${tabId}`)?.seq) || 0;
  const title = basename(target.file);
  const payload = {
    file: target.file,
    on: source?.machine ?? null,
    cwd: source?.cwd ?? null,
    line: target.line,
    title,
    tab: tabId,
    seq: Math.max(Date.now(), prevSeq + 1),
  };

  pushRecent({ file: target.file, on: source?.machine ?? null, title, ts: payload.seq });
  setShared(`seahawks.playbook.${tabId}`, payload);

  const existing = allPanes.find((p) => p.mod === "seahawks-playbook" && p.tab === tabId);
  if (existing) {
    run("pane.focus", { pane: existing.pane });
    return "handled";
  }

  const srcPane = (source?.pane && allPanes.some((p) => p.pane === source.pane))
    ? source.pane
    : (focused()?.pane ?? allPanes.find((p) => p.tab === tabId)?.pane ?? null);

  if (srcPane) {
    run("pane.split", {
      direction: "right",
      pane: srcPane,
      mod: "seahawks-playbook",
      props: payload,
    });
  } else {
    openOverlay({
      mod: "seahawks-playbook",
      kind: "window",
      key: "seahawks-playbook",
      width: 760,
      height: 640,
      props: payload,
    });
  }

  return "handled";
}
