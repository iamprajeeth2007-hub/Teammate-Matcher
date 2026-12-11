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
    optional_skills: dict[str, float] = field(default_factory=dict)
    roles: list[str] = field(default_factory=list); keywords: list[str] = field(default_factory=list)
    preferred_interests: list[str] = field(default_factory=list)
    experience_preferences: list[str] = field(default_factory=list)
    weekly_hours: int | None = None

@dataclass
class Candidate:
    id: str; name: str = ""; bio: str = ""
    skills: dict[str, str] = field(default_factory=dict)        # canonical skill -> proficiency
    interests: list[str] = field(default_factory=list); preferred_roles: list[str] = field(default_factory=list)
    experience: list[dict] = field(default_factory=list); availability_hours: int | None = None
    college: str = ""; location: str = ""; department: str = ""; avatar_url: str | None = None

def _toks(xs): return {t for x in xs for t in x.lower().replace("/", " ").split() if len(t) > 2}

def score_all(req: ProjectReq, cands: list[Candidate]) -> list[dict]:
    if not cands: return []
    ptext = " ".join([req.title, req.description, req.category, " ".join(req.keywords), " ".join(req.skills), " ".join(req.optional_skills)])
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
        optional_matched = {s: PROF[c.skills[s]] * imp for s, imp in req.optional_skills.items() if s in c.skills}
        skill_sc = min(1.0, (sum(matched.values()) + 0.2 * sum(optional_matched.values())) / total_imp)
        missing = [s for s in req.skills if s not in c.skills]
        optional_missing = [s for s in req.optional_skills if s not in c.skills]
        interest_map = {value.casefold(): value for value in c.interests}
        requested_interests = {value.casefold() for value in req.preferred_interests}
        matching_interests = sorted(interest_map[key] for key in requested_interests if key in interest_map)
        if requested_interests:
            int_sc = len(matching_interests) / len(requested_interests)
        else:
            itoks = _toks(c.interests)
            int_sc = min(1.0, len(ptoks & itoks) / 2) if ptoks else 0.0
            matching_interests = sorted(value for value in c.interests if _toks([value]) & ptoks)
        candidate_cats = {role_to_category(role) or role for role in c.preferred_roles}
        role_matches = sorted(want_cats & candidate_cats)
        role_sc = (len(want_cats & candidate_cats) / len(want_cats)) if want_cats else 0.5
        avail = 0.5 if (c.availability_hours is None or not req.weekly_hours) else min(1.0, c.availability_hours / req.weekly_hours)
        preferred_exp = {value.casefold() for value in req.experience_preferences}
        rel_exp = [
            e["title"] for e in c.experience
            if (
                any(value in " ".join([e.get("title", ""), e.get("description", ""), *e.get("tech", [])]).casefold() for value in preferred_exp)
                if preferred_exp else
                bool(set(map(str.lower, e.get("tech", []))) & {s.lower() for s in req.skills})
                or bool(set(e.get("tech", [])) & want_cats)
            )
        ]
        exp_sc = min(1.0, len(rel_exp) / 2)
        parts = {"skills": skill_sc, "text": float(sim), "interests": int_sc, "roles": role_sc, "availability": avail, "experience": exp_sc}
        score = round(100 * sum(WEIGHTS[k] * v for k, v in parts.items()), 1)
        all_matched = {**matched, **optional_matched}
        best = max(all_matched, key=all_matched.get) if all_matched else None
        out.append({
            "student_id": c.id, "name": c.name, "avatar_url": c.avatar_url, "college": c.college,
            "department": c.department, "location": c.location, "bio": c.bio,
            "skills": c.skills, "interests": c.interests, "experience": c.experience,
            "experience_count": len(c.experience), "availability_hours": c.availability_hours, "score": score,
            "matching_skills": sorted(all_matched), "missing_skills": missing,
            "matching_optional_skills": sorted(optional_matched), "missing_optional_skills": optional_missing,
            "matching_interests": matching_interests,
            "missing_interests": sorted(value for value in req.preferred_interests if value.casefold() not in interest_map),
            "matching_roles": role_matches, "relevant_experience": rel_exp,
            "breakdown": {k: round(v, 3) for k, v in parts.items()}, "weights": WEIGHTS,
            "suggested_contribution": (f"Could lead {best} work" + (f" and cover {', '.join(role_matches)}" if role_matches else "")) if best else "Can contribute general collaboration; no listed skills match yet",
            "explanation": f"Covers {len(matched)}/{len(req.skills)} required skills (skill fit {skill_sc:.0%}), text similarity {float(sim):.0%}, "
                           f"interest fit {int_sc:.0%}, role fit {role_sc:.0%}, availability {avail:.0%}."
                           + (f" Missing: {', '.join(missing)}." if missing else ""),
        })
    return sorted(out, key=lambda r: (-r["score"], r["student_id"]))
