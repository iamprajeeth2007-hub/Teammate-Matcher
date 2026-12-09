"""Deterministic, explainable candidate-vs-project scoring. Same input -> same output. The score is a weighted fit
index (0-100), NOT a probability of success."""
from dataclasses import dataclass, field
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from .normalize import role_to_category

WEIGHTS = {"skills": 0.45, "text": 0.15, "interests": 0.10, "roles": 0.15, "availability": 0.05, "experience": 0.10}
PROF = {"beginner": 0.4, "intermediate": 0.7, "advanced": 1.0}

@dataclass
class ProjectReq:
    title: str = ""; description: str = ""; category: str = ""
    skills: dict[str, float] = field(default_factory=dict)       # canonical skill -> importance 0..1
    roles: list[str] = field(default_factory=list); keywords: list[str] = field(default_factory=list)
    weekly_hours: int | None = None

@dataclass
class Candidate:
    id: str; name: str = ""; bio: str = ""
    skills: dict[str, str] = field(default_factory=dict)        # canonical skill -> proficiency
    interests: list[str] = field(default_factory=list); preferred_roles: list[str] = field(default_factory=list)
    experience: list[dict] = field(default_factory=list); availability_hours: int | None = None
    college: str = ""; location: str = ""; department: str = ""

def _toks(xs): return {t for x in xs for t in x.lower().replace("/", " ").split() if len(t) > 2}

def score_all(req: ProjectReq, cands: list[Candidate]) -> list[dict]:
    if not cands: return []
    ptext = " ".join([req.title, req.description, req.category, " ".join(req.keywords), " ".join(req.skills)])
    ctexts = [" ".join([c.bio, " ".join(c.skills), " ".join(c.interests), " ".join(e.get("title", "") + " " + e.get("description", "") for e in c.experience)]) for c in cands]
    try:
        m = TfidfVectorizer(stop_words="english").fit_transform([ptext] + ctexts)
        sims = cosine_similarity(m[0:1], m[1:])[0]
    except ValueError:  # empty vocabulary
        sims = [0.0] * len(cands)
    total_imp = sum(req.skills.values()) or 1.0
    ptoks = _toks(req.keywords + [req.category])
    want_cats = {role_to_category(r) for r in req.roles} - {None}
    out = []
    for c, sim in zip(cands, sims):
        matched = {s: PROF[c.skills[s]] * imp for s, imp in req.skills.items() if s in c.skills}
        skill_sc = sum(matched.values()) / total_imp
        missing = [s for s in req.skills if s not in c.skills]
        itoks = _toks(c.interests)
        int_sc = min(1.0, len(ptoks & itoks) / 2) if ptoks else 0.0
        role_sc = (len(want_cats & {x for x in c.preferred_roles}) / len(want_cats)) if want_cats else 0.5
        avail = 0.5 if (c.availability_hours is None or not req.weekly_hours) else min(1.0, c.availability_hours / req.weekly_hours)
        rel_exp = [e["title"] for e in c.experience if set(map(str.lower, e.get("tech", []))) & {s.lower() for s in req.skills} or set(e.get("tech", [])) & want_cats]
        exp_sc = min(1.0, len(rel_exp) / 2)
        parts = {"skills": skill_sc, "text": float(sim), "interests": int_sc, "roles": role_sc, "availability": avail, "experience": exp_sc}
        score = round(100 * sum(WEIGHTS[k] * v for k, v in parts.items()), 1)
        best = max(matched, key=matched.get) if matched else None
        out.append({
            "student_id": c.id, "name": c.name, "college": c.college, "score": score,
            "matching_skills": sorted(matched), "missing_skills": missing, "relevant_experience": rel_exp,
            "breakdown": {k: round(v, 3) for k, v in parts.items()}, "weights": WEIGHTS,
            "suggested_contribution": (f"Could lead {best} work" + (f" and cover {', '.join(sorted(want_cats & set(c.preferred_roles)))}" if want_cats & set(c.preferred_roles) else "")) if best else "Can contribute general collaboration; no listed skills match yet",
            "explanation": f"Covers {len(matched)}/{len(req.skills)} required skills (skill fit {skill_sc:.0%}), text similarity {float(sim):.0%}, "
                           f"role fit {role_sc:.0%}, availability {avail:.0%}." + (f" Missing: {', '.join(missing)}." if missing else ""),
        })
    return sorted(out, key=lambda r: (-r["score"], r["student_id"]))
