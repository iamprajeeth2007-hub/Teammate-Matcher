import random
from app.algorithms.team_formation import Student, generate_teams, plan_sizes, score_team

CATS = ["Frontend", "Backend", "AI/ML", "Data", "Mobile", "Design", "DevOps", "Embedded", "Product"]
INTERESTS = ["AI", "Health", "EdTech", "FinTech", "Gaming", "Robotics"]

def cohort(n, seed=1):
    r = random.Random(seed); out = []
    for i in range(n):
        p = r.choice(CATS); s2 = r.choice(CATS)
        out.append(Student(id=f"s{i:03d}", skills={f"{p}-skill": 3, f"{s2}-skill": 2}, cats={p: 3, s2: max(2, 0) if s2 != p else 3},
                           roles={p}, interests=set(r.sample(INTERESTS, 2)), exp=r.randint(0, 3), hours=r.randint(4, 15)))
    return out

def check(res, n, size):
    ids = [m["student_id"] for t in res["teams"] for m in t["members"]] + [u["student_id"] for u in res["unassigned"]]
    assert len(ids) == n and len(set(ids)) == n, "every student exactly once (assigned or listed unassigned)"

def test_60_students_5_per_team():
    res = generate_teams(cohort(60), 5, seconds=6)
    assert len(res["teams"]) == 12 and not res["unassigned"]
    assert all(len(t["members"]) == 5 for t in res["teams"]); check(res, 60, 5)

def test_62_students_distribute():
    res = generate_teams(cohort(62), 5, seconds=6); check(res, 62, 5)
    assert len(res["teams"]) == 12 and not res["unassigned"]
    assert sorted(len(t["members"]) for t in res["teams"]) == [5] * 10 + [6] * 2

def test_62_students_leave_remainder_unassigned():
    res = generate_teams(cohort(62), 5, remainder_policy="unassigned", seconds=6); check(res, 62, 5)
    assert len(res["teams"]) == 12 and len(res["unassigned"]) == 2 and all(len(t["members"]) == 5 for t in res["teams"])

def test_exclusions_and_incomplete_profiles():
    c = cohort(20); c[0] = Student(id="s000"); c[1] = Student(id="s001")   # empty profiles still get assigned
    res = generate_teams(c, 4, excluded={"s019"}, seconds=3); check(res, 20, 4)
    assert any(u["student_id"] == "s019" and "Excluded" in u["reason"] for u in res["unassigned"])
    assigned = {m["student_id"] for t in res["teams"] for m in t["members"]}
    assert {"s000", "s001"} <= assigned

def test_too_few_students():
    res = generate_teams(cohort(1), 5); assert res["teams"] == [] and len(res["unassigned"]) == 1
    res = generate_teams(cohort(3), 5); check(res, 3, 5); assert len(res["teams"]) == 1

def test_deterministic():
    a = generate_teams(cohort(30), 5, seconds=3); b = generate_teams(cohort(30), 5, seconds=3)
    assert [[m["student_id"] for m in t["members"]] for t in a["teams"]] == [[m["student_id"] for m in t["members"]] for t in b["teams"]]

def test_optimised_beats_naive_sort_split():
    c = cohort(60, seed=7); res = generate_teams(c, 5, strategy="balanced", seconds=8)
    naive = sorted(c, key=lambda s: (max(s.cats, key=s.cats.get), s.id))                     # clustered by speciality
    uni = res["universe"]; g = sum(s.exp for s in c) / 60
    naive_avg = sum(score_team(naive[i:i + 5], uni, 5, g, "balanced")["score"] for i in range(0, 60, 5)) / 12
    assert res["metrics"]["avg_score"] > naive_avg + 10

def test_previous_teammates_avoided():
    c = cohort(20, seed=3); first = generate_teams(c, 4, seconds=3)
    pairs = {frozenset((a["student_id"], b["student_id"])) for t in first["teams"] for a in t["members"] for b in t["members"] if a["student_id"] < b["student_id"]}
    second = generate_teams(c, 4, previous_pairs=pairs, seconds=8)
    repeated = sum(1 for t in second["teams"] for a in t["members"] for b in t["members"] if a["student_id"] < b["student_id"] and frozenset((a["student_id"], b["student_id"])) in pairs)
    assert repeated == 0

def test_scores_are_defined_metrics_not_random():
    s = cohort(5); a = score_team(s, CATS, 5, 1.5, "hybrid"); b = score_team(s, CATS, 5, 1.5, "hybrid")
    assert a == b and 0 <= a["score"] <= 100 and set(a["metrics"]) == set(a["weights"])

def test_plan_sizes():
    assert plan_sizes(60, 5, "distribute") == (12, 5, 5, 60)
    assert plan_sizes(62, 5, "distribute") == (12, 5, 6, 62)
    assert plan_sizes(63, 5, "distribute")[0] == 13
