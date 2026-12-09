import time
from collections import defaultdict, deque
from fastapi import HTTPException
from ..core.config import settings
from ..services.matching.normalize import SkillIndex
from ..algorithms.team_formation import Student, LEVEL
from ..services.matching.engine import Candidate

_hits: dict[str, deque] = defaultdict(deque)
def rate_limit(user_id: str):
    q = _hits[user_id]; now = time.time()
    while q and now - q[0] > 3600: q.popleft()
    if len(q) >= settings.ai_rate_limit_per_hour: raise HTTPException(429, "AI rate limit reached, try again later")
    q.append(now)

def skill_index(db) -> SkillIndex:
    return SkillIndex(db.get("skills", select="id,name,slug,category,aliases"))

def load_people(db, ids: list[str] | None = None, idx: SkillIndex | None = None):
    """Loads profiles + skills + interests + experience for the given students (RLS-checked) and builds both engine models."""
    idx = idx or skill_index(db)
    f = {"id": f"in.({','.join(ids)})"} if ids is not None else {}
    profs = db.get("profiles", select="*", role="eq.student", limit=2000, **f)
    key = {"student_id": f"in.({','.join(p['id'] for p in profs)})"} if ids is not None else {"limit": 20000}
    ss = db.get("student_skills", select="student_id,skill_id,proficiency", **key)
    si = db.get("student_interests", select="student_id,interests(name)", **key)
    se = db.get("student_experience", select="student_id,title,description,tech", **key)
    by = lambda rows: {p["id"]: [r for r in rows if r["student_id"] == p["id"]] for p in profs}
    ss, si, se = by(ss), by(si), by(se)
    cands, studs = [], []
    for p in profs:
        sk = {idx.by_id[r["skill_id"]]["name"]: r["proficiency"] for r in ss[p["id"]] if r["skill_id"] in idx.by_id}
        ints = [r["interests"]["name"] for r in si[p["id"]] if r.get("interests")]
        exps = [{"title": e["title"], "description": e.get("description") or "", "tech": e.get("tech") or []} for e in se[p["id"]]]
        cands.append(Candidate(id=p["id"], name=p["full_name"], bio=p.get("bio") or "", skills=sk, interests=ints, preferred_roles=p.get("preferred_roles") or [],
                               experience=exps, availability_hours=p.get("availability_hours"), college=p.get("college") or "", location=p.get("location") or "", department=p.get("department") or ""))
        cats: dict[str, int] = {}
        for n, lv in sk.items():
            c = idx.resolve(n)["category"]; cats[c] = max(cats.get(c, 0), LEVEL[lv])
        studs.append(Student(id=p["id"], name=p["full_name"], skills={n: LEVEL[v] for n, v in sk.items()}, cats=cats, roles=set(p.get("preferred_roles") or []),
                             interests=set(ints), exp=len(exps), hours=p.get("availability_hours")))
    return cands, studs
