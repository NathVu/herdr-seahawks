// Seahawks functional football roles: Offense (build/orchestrate) + Defense (review/test/monitor).

export const ROLES = [
  {
    id: "QB",
    pos: "QB",
    title: "Orchestrator",
    unit: "offense",
    nums: [3, 7, 10, 8],
    color: "#69be28",
    match: /\b(orchestrat|coord|lead|manager|planner|plan|dispatch|chief|herdr|qb)\b/i,
    passPrompt: "Summarize progress and coordinate next plays",
  },
  {
    id: "WR",
    pos: "WR",
    title: "Builder",
    unit: "offense",
    nums: [14, 11, 16, 81],
    color: "#5aa9e6",
    match: /\b(build|builder|feat|feature|ui|frontend|implement|create|component|layout|mod|wr)\b/i,
    passPrompt: "Implement the next feature / changes",
  },
  {
    id: "RB",
    pos: "RB",
    title: "Runner / Fixer",
    unit: "offense",
    nums: [24, 9, 26, 32],
    color: "#7ec2f8",
    match: /\b(fix|fixer|runner|bug|refactor|patch|debug|migrate|perf|cleanup|script|rb)\b/i,
    passPrompt: "Fix the failing issue and clean up",
  },
  {
    id: "TE",
    pos: "TE",
    title: "Architect",
    unit: "offense",
    nums: [88, 87, 89, 84],
    color: "#56d4c8",
    match: /\b(arch|architect|design|schema|api|infra|system|spec|docs|rfc|te)\b/i,
    passPrompt: "Design the architecture / interface",
  },
  {
    id: "S",
    pos: "S",
    title: "Code Reviewer",
    unit: "defense",
    nums: [29, 31, 33, 20],
    color: "#f5c542",
    match: /\b(review|reviewer|audit|critique|inspect|diff|pr|security|sec|safety)\b/i,
    passPrompt: "Review the latest changes for bugs, edge cases, and style",
  },
  {
    id: "CB",
    pos: "CB",
    title: "Tester / QA",
    unit: "defense",
    nums: [25, 21, 27, 22],
    color: "#cbb2ff",
    match: /\b(test|tester|tests|qa|verify|e2e|playwright|vitest|pytest|jest|lint|check|cb)\b/i,
    passPrompt: "Run tests and verify everything passes",
  },
  {
    id: "LB",
    pos: "LB",
    title: "Monitor / Ops",
    unit: "defense",
    nums: [54, 50, 55, 58],
    color: "#a5acaf",
    match: /\b(watch|monitor|log|logs|deploy|ci|ops|daemon|server|tail|lb)\b/i,
    passPrompt: "Monitor logs and report any errors",
  },
  {
    id: "OL",
    pos: "OL",
    title: "Helper / Blocker",
    unit: "offense",
    nums: [71, 76, 68, 72],
    color: "#a5acaf",
    match: /\b(helper|blocker|sub|subagent|worker|assist|ol)\b/i,
    passPrompt: "Handle this supporting subtask",
  },
];

export const ROLE_BY_ID = Object.fromEntries(ROLES.map((r) => [r.id, r]));

// Default rotation when an agent has no manual override or keyword match,
// so multiple agents of the same program automatically spread into distinct roles.
const AUTO_ROTATION = ["QB", "WR", "RB", "S", "CB", "TE", "LB"];

export function inferRoleId(agent, labelsMap, usedAutoRoles) {
  const haystack = [
    agent.pane_name,
    labelsMap?.get(agent.address),
    agent.tab_name,
    agent.title,
    agent.space_name,
  ]
    .filter(Boolean)
    .join(" ");

  for (const role of ROLES) {
    if (role.match.test(haystack)) return role.id;
  }

  // Pick the first functional role not yet assigned on the team
  for (const id of AUTO_ROTATION) {
    if (!usedAutoRoles.has(id)) {
      usedAutoRoles.add(id);
      return id;
    }
  }
  return AUTO_ROTATION[usedAutoRoles.size % AUTO_ROTATION.length];
}

export function assignRoster(agentList, overrides = {}, labelsMap = null) {
  const usedNums = new Set();
  const usedAutoRoles = new Set();
  const counts = {};
  const roster = {};

  // First pass: register manual overrides so auto-assigned teammates don't collide with them
  const pickedRole = new Map();
  for (const a of agentList) {
    const manual = overrides?.[a.pane] ?? overrides?.[a.address];
    if (manual && ROLE_BY_ID[manual]) {
      pickedRole.set(a.address, manual);
      usedAutoRoles.add(manual);
    }
  }

  // Second pass: infer remaining agents and assign unique jersey numbers
  for (const a of agentList) {
    const roleId = pickedRole.get(a.address) ?? inferRoleId(a, labelsMap, usedAutoRoles);
    const spec = ROLE_BY_ID[roleId] ?? ROLES[0];
    const idx = counts[spec.id] ?? 0;
    counts[spec.id] = idx + 1;

    let num = spec.nums[idx % spec.nums.length];
    while (usedNums.has(num)) num = (num % 98) + 1;
    usedNums.add(num);

    roster[a.address] = {
      id: spec.id,
      pos: spec.pos,
      role: spec.title,
      unit: spec.unit,
      color: spec.color,
      num,
      manual: pickedRole.has(a.address),
      name: a.pane_name || labelsMap?.get(a.address) || a.program?.name || a.space_name || a.address,
    };
  }
  return roster;
}
