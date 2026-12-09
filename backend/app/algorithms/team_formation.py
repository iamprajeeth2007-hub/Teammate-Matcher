"""Global classroom team optimisation (OR-Tools CP-SAT). All students are optimised together; nobody is silently dropped.
The reported team score is computed by `score_team`, a plain deterministic formula whose parts are returned for explanation."""
from dataclasses import dataclass, field
from math import ceil
from statistics import mean, median, pstdev
from ortools.sat.python import cp_model

LEVEL = {"beginner": 1, "intermediate": 2, "advanced": 3}
WEIGHTS = {  # metric weights per strategy (sum to 1)
    "balanced": dict(coverage=.35, diversity=.15, roles=.20, interests=.05, experience=.15, availability=.10),
    "interest": dict(coverage=.15, diversity=.05, roles=.10, interests=.45, experience=.10, availability=.15),
    "hybrid":   dict(coverage=.30, diversity=.10, roles=.15, interests=.20, experience=.15, availability=.10),
}

@dataclass
class Student:
    id: str
    name: str = ""
    skills: dict[str, int] = field(default_factory=dict)      # canonical skill -> 1..3
    cats: dict[str, int] = field(default_factory=dict)        # skill category -> best level 1..3
    roles: set[str] = field(default_factory=set)              # preferred roles (category names)
    interests: set[str] = field(default_factory=set)
    exp: int = 0
    hours: int | None = None

def plan_sizes(n: int, size: int, policy: str):
    """-> (teams, lo, hi, assigned_total)"""
    if n == 0: return 0, 0, 0, 0
    k, r = divmod(n, size)
    if k == 0: return 1, n, n, n
    if r == 0: return k, size, size, n
    if r * 2 >= size or r > k:
        t = k + 1; return t, n // t, ceil(n / t), n
    if policy == "unassigned": return k, size, size, k * size
    return k, size, size + 1, n

def score_team(members: list[Student], universe: list[str], size: int, global_exp: float, strategy: str) -> dict:
    W = WEIGHTS[strategy]; m = len(members)
    if m == 0: return {"score": 0.0, "metrics": {}, "weights": W}
    cap = max(1, min(len(universe), size))
    covered = {c for c in universe if any(s.cats.get(c, 0) >= 2 for s in members)}
    coverage = min(len(covered), cap) / cap
    allsk = [k for s in members for k in s.skills]
    diversity = len(set(allsk)) / len(allsk) if allsk else 0.0
    roles = {r for s in members for r in s.roles} & set(universe)
    role_cov = min(len(roles), cap) / cap
    cnt: dict[str, int] = {}
    for s in members:
        for i in s.interests: cnt[i] = cnt.get(i, 0) + 1
    shared = [i for i, c in cnt.items() if c >= 2]
    interests = min(1.0, len(shared) / 3)
    exp_bal = max(0.0, 1 - abs(mean(s.exp for s in members) - global_exp) / max(global_exp, 1.0))
    hrs = [s.hours for s in members if s.hours is not None]
    if len(hrs) >= 2:
        med = median(hrs); avail = sum(1 for h in hrs if abs(h - med) <= 0.5 * max(med, 1)) / len(hrs)
    else: avail = 0.5
    dup = sum(max(0, sum(1 for s in members if s.cats.get(c, 0) >= 2) - 2) for c in universe) / m
    metrics = dict(coverage=coverage, diversity=diversity, roles=role_cov, interests=interests, experience=exp_bal, availability=avail)
    raw = sum(W[k] * v for k, v in metrics.items()) - 0.10 * min(dup, 1.0)
    return {"score": round(max(0.0, min(1.0, raw)) * 100, 1),
            "metrics": {k: round(v, 3) for k, v in metrics.items()}, "weights": W, "duplication_penalty": round(0.10 * min(dup, 1.0), 3),
            "covered_categories": sorted(covered), "missing_categories": sorted(set(universe) - covered)[:6], "shared_interests": sorted(shared)}

def _label_roles(members: list[Student]) -> dict[str, str]:
    used: set[str] = set(); out = {}
    for s in sorted(members, key=lambda s: (-max(s.cats.values(), default=0), s.id)):
        cs = sorted(s.cats, key=lambda c: (-s.cats[c], c in used, c))
        pick = next((c for c in cs if c not in used), cs[0] if cs else None)
        out[s.id] = pick or "Generalist"
        if pick: used.add(pick)
    return out

def build_team_result(groups: list[list[Student]], universe, size, strategy, g_exp):
    teams = []
    for i, g in enumerate(groups, 1):
        sc = score_team(g, universe, size, g_exp, strategy); labels = _label_roles(g)
        teams.append({"name": f"Team {i}", "position": i, "score": sc["score"], "breakdown": sc,
                      "members": [{"student_id": s.id, "role_label": labels[s.id]} for s in g]})
    return teams

def generate_teams(students: list[Student], size: int, strategy="hybrid", remainder_policy="distribute",
                   excluded: set[str] | None = None, previous_pairs: set[frozenset] | None = None,
                   seconds: float = 8.0, seed: int = 35) -> dict:
    excluded = excluded or set(); previous_pairs = previous_pairs or set()
    pool = sorted([s for s in students if s.id not in excluded], key=lambda s: s.id)
    unassigned = [{"student_id": s.id, "reason": "Excluded by organizer"} for s in students if s.id in excluded]
    if size < 2: raise ValueError("team size must be at least 2")
    T, lo, hi, assigned_total = plan_sizes(len(pool), size, remainder_policy)
    universe = sorted({c for s in pool for c, l in s.cats.items() if l >= 2})
    g_exp = mean(s.exp for s in pool) if pool else 0.0
    if T == 0 or len(pool) < 2:
        unassigned += [{"student_id": s.id, "reason": "Not enough students to form a team"} for s in pool]
        return {"teams": [], "unassigned": unassigned, "metrics": {"solver": "none", "teams": 0}, "universe": universe}

    N = len(pool); m = cp_model.CpModel()
    x = {(i, t): m.NewBoolVar(f"x{i}_{t}") for i in range(N) for t in range(T)}
    all_assigned = assigned_total == N
    for i in range(N):
        m.Add(sum(x[i, t] for t in range(T)) == 1) if all_assigned else m.Add(sum(x[i, t] for t in range(T)) <= 1)
    for t in range(T):
        sz = sum(x[i, t] for i in range(N)); m.Add(sz >= lo); m.Add(sz <= hi)
    if not all_assigned: m.Add(sum(x.values()) == assigned_total)

    W = {k: int(v * 100) for k, v in WEIGHTS[strategy].items()}
    obj = []
    for t in range(T):
        for c in universe:
            has2 = [x[i, t] for i in range(N) if pool[i].cats.get(c, 0) >= 2]
            has3 = [x[i, t] for i in range(N) if pool[i].cats.get(c, 0) >= 3]
            wants = [x[i, t] for i in range(N) if c in pool[i].roles]
            y = m.NewBoolVar(""); m.Add(y <= sum(has2)); obj.append(W["coverage"] * 10 * y)
            if has3: a = m.NewBoolVar(""); m.Add(a <= sum(has3)); obj.append(W["coverage"] * 3 * a)
            z = m.NewBoolVar(""); m.Add(z <= sum(wants)); obj.append(W["roles"] * 10 * z)
            d = m.NewIntVar(0, hi, ""); m.Add(d >= sum(has2) - 2); obj.append(-8 * d)       # duplication penalty
        for ik in {i for s in pool for i in s.interests}:
            holders = [x[i, t] for i in range(N) if ik in pool[i].interests]
            if len(holders) < 2: continue
            sv = m.NewIntVar(0, 2, ""); m.Add(2 * sv <= sum(holders)); obj.append(W["interests"] * 3 * sv)
    for key, wgt in (("exp", W["experience"]), ("hrs", W["availability"])):
        vals = [(s.exp if key == "exp" else (s.hours if s.hours is not None else 8)) for s in pool]
        tot = [sum(vals[i] * x[i, t] for i in range(N)) for t in range(T)]
        hi_v, lo_v = m.NewIntVar(0, sum(vals), ""), m.NewIntVar(0, sum(vals), "")
        for t in range(T): m.Add(hi_v >= tot[t]); m.Add(lo_v <= tot[t])
        obj.append(-wgt * (hi_v - lo_v))
    idx = {s.id: i for i, s in enumerate(pool)}
    for pair in previous_pairs:
        a, b = (idx.get(p) for p in pair)
        if a is None or b is None: continue
        for t in range(T):
            v = m.NewBoolVar(""); m.Add(v >= x[a, t] + x[b, t] - 1); obj.append(-5000 * v)
    m.Maximize(sum(obj))

    # greedy snake-draft hint so the solver starts from a sensible solution
    order = sorted(range(N), key=lambda i: (-sum(pool[i].skills.values()), pool[i].id)); hint = {}
    for n, i in enumerate(order):
        r = n % (2 * T); hint[i] = r if r < T else 2 * T - 1 - r
    for i in range(N):
        for t in range(T): m.AddHint(x[i, t], 1 if hint[i] == t else 0)

    solver = cp_model.CpSolver(); solver.parameters.max_deterministic_time = seconds; solver.parameters.max_time_in_seconds = seconds * 6
    solver.parameters.num_workers = 1; solver.parameters.random_seed = seed
    status = solver.Solve(m)
    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        groups = [[pool[i] for i in range(N) if solver.Value(x[i, t])] for t in range(T)]
        placed = {s.id for g in groups for s in g}; solver_name = solver.StatusName(status)
    else:  # defensive fallback: greedy draft (still assigns everyone it can)
        groups = [[] for _ in range(T)]
        for i in order[:assigned_total]: groups[hint[i]].append(pool[i])
        placed = {s.id for g in groups for s in g}; solver_name = "FALLBACK_GREEDY"
    unassigned += [{"student_id": s.id, "reason": f"Remainder: {len(pool)} students do not fill {T} teams of {size}"} for s in pool if s.id not in placed]
    teams = build_team_result(groups, universe, size, strategy, g_exp)
    sc = [t["score"] for t in teams]
    return {"teams": teams, "unassigned": unassigned, "universe": universe,
            "metrics": {"solver": solver_name, "teams": T, "team_size_range": [min(map(len, groups)), max(map(len, groups))],
                        "avg_score": round(mean(sc), 1), "min_score": min(sc), "max_score": max(sc), "score_std": round(pstdev(sc), 2) if len(sc) > 1 else 0.0,
                        "students_assigned": len(placed), "students_unassigned": len(unassigned)}}
