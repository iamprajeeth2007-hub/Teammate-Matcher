import csv, io
from fastapi import APIRouter, Body, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from typing import Literal
from ..core.auth import User, current_user, require_organizer
from ..core.config import settings
from ..algorithms.team_formation import generate_teams, build_team_result, score_team
from ..services.ai import gemini
from ..services.matching.engine import ProjectReq, score_all
from .deps import load_people, rate_limit, skill_index

router = APIRouter(prefix="/api")

@router.get("/health")
def health(): return {"ok": True, "gemini_configured": bool(settings.gemini_api_key), "supabase_configured": bool(settings.supabase_url)}

# ── AI project analysis ─────────────────────────────────────────────
class AnalyzeIn(BaseModel):
    text: str = Field(min_length=20, max_length=6000)

class RecommendIn(AnalyzeIn):
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=50)

class ProjectRecommendationIn(BaseModel):
    text: str = Field(default="", max_length=6000)

@router.post("/projects/analyze")
def analyze(body: AnalyzeIn, u: User = Depends(current_user)):
    rate_limit(u.id); idx = skill_index(u.db)
    out = gemini.analyse(body.text, [s["name"] for s in idx.by_id.values()])
    return _normalise_analysis(out, idx)

# ── Candidate discovery / recommendations ───────────────────────────
def _normalise_analysis(out, idx):
    result = out.model_dump()
    unrecognised = []
    for field in ("required_skills", "optional_skills"):
        known, unknown = [], []
        for skill in result[field]:
            resolved = idx.resolve(skill["name"])
            item = {**skill, "name": resolved["name"] if resolved else skill["name"], "skill_id": resolved["id"] if resolved else None}
            (known if resolved else unknown).append(item)
        result[field] = known
        unrecognised.extend({**item, "optional": field == "optional_skills"} for item in unknown)
    result["unrecognised_skills"] = unrecognised
    return result

def _analysis_req(result, title: str = "", description: str = "", category: str = "", weekly_hours: int | None = None):
    return ProjectReq(
        title=title, description=description, category=category or result["project_category"],
        skills={item["name"]: float(item["importance"]) for item in result["required_skills"]},
        optional_skills={item["name"]: float(item["importance"]) for item in result["optional_skills"]},
        roles=result["recommended_roles"], keywords=result["keywords"],
        preferred_interests=result["preferred_interests"],
        experience_preferences=result["experience_preferences"] or result["preferred_experience"],
        weekly_hours=weekly_hours,
    )

def _project_req(u: User, pid: str, idx):
    p = u.db.get("projects", select="*,project_requirements(skill_id,importance,skills(name))", id=f"eq.{pid}")
    if not p or p[0]["owner_id"] != u.id: raise HTTPException(404, "Project not found")
    p = p[0]
    return p, ProjectReq(title=p["title"], description=f"{p.get('short_description') or ''} {p.get('description') or ''}", category=p.get("category") or "",
        skills={idx.by_id[r["skill_id"]]["name"]: float(r["importance"]) for r in p.get("project_requirements", []) if r["skill_id"] in idx.by_id},
        roles=p.get("required_roles") or [], keywords=p.get("keywords") or [], weekly_hours=p.get("weekly_commitment"))

@router.get("/projects/{pid}/requirements")
def project_requirements(pid: str, u: User = Depends(current_user)):
    idx = skill_index(u.db); project, req = _project_req(u, pid, idx)
    return {
        "project_id": project["id"], "title": project["title"], "category": project.get("category"),
        "required_roles": req.roles, "keywords": req.keywords, "weekly_commitment": req.weekly_hours,
        "required_skills": [
            {"skill_id": item["skill_id"], "name": idx.by_id[item["skill_id"]]["name"], "importance": item["importance"]}
            for item in project.get("project_requirements", []) if item["skill_id"] in idx.by_id
        ],
    }

def _project_recommendations(u: User, pid: str, req: ProjectReq, page: int, page_size: int):
    members = {m["student_id"] for m in u.db.get("project_members", select="student_id", project_id=f"eq.{pid}")}
    cands, _ = load_people(u.db, idx=skill_index(u.db))
    cands = [c for c in cands if c.id != u.id and c.id not in members]
    ranked = score_all(req, cands); total = len(ranked); start = (page - 1) * page_size
    return {"total": total, "page": page, "page_size": page_size, "total_pages": (total + page_size - 1) // page_size,
            "items": ranked[start:start + page_size]}

@router.get("/projects/{pid}/recommendations")
def recommendations(pid: str, page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=50), u: User = Depends(current_user)):
    idx = skill_index(u.db); project, req = _project_req(u, pid, idx)
    return _project_recommendations(u, project["id"], req, page, page_size)

@router.post("/projects/{pid}/recommendations/analyze")
def analyze_project_recommendations(pid: str, body: ProjectRecommendationIn | None = Body(default=None),
                                    page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=50),
                                    u: User = Depends(current_user)):
    rate_limit(u.id); idx = skill_index(u.db); project, _ = _project_req(u, pid, idx)
    saved_description = " ".join(filter(None, [project.get("short_description"), project.get("description"), project.get("problem_statement")]))
    description = body.text.strip() if body and body.text.strip() else saved_description
    if len(description.strip()) < 20:
        raise HTTPException(422, "Add a project description of at least 20 characters before AI recommendations")
    analysis = _normalise_analysis(gemini.analyse(description, [s["name"] for s in idx.by_id.values()]), idx)
    req = _analysis_req(analysis, project["title"], description, project.get("category") or "", project.get("weekly_commitment"))
    return {"analysis": analysis, **_project_recommendations(u, project["id"], req, page, page_size)}

@router.post("/students/recommendations")
def natural_language_recommendations(body: RecommendIn, u: User = Depends(current_user)):
    rate_limit(u.id); idx = skill_index(u.db)
    analysis = _normalise_analysis(gemini.analyse(body.text, [s["name"] for s in idx.by_id.values()]), idx)
    req = _analysis_req(analysis, description=body.text)
    candidates, _ = load_people(u.db, idx=idx)
    ranked = score_all(req, [candidate for candidate in candidates if candidate.id != u.id])
    total = len(ranked); start = (body.page - 1) * body.page_size
    return {"analysis": analysis, "total": total, "page": body.page, "page_size": body.page_size,
            "total_pages": (total + body.page_size - 1) // body.page_size, "items": ranked[start:start + body.page_size]}

@router.get("/students/filters")
def discovery_filters(u: User = Depends(current_user)):
    idx = skill_index(u.db); candidates, _ = load_people(u.db, idx=idx)
    return {
        "skills": sorted({name for candidate in candidates for name in candidate.skills}, key=str.casefold),
        "interests": sorted({name for candidate in candidates for name in candidate.interests}, key=str.casefold),
        "colleges": sorted({candidate.college for candidate in candidates if candidate.college}, key=str.casefold),
        "departments": sorted({candidate.department for candidate in candidates if candidate.department}, key=str.casefold),
        "locations": sorted({candidate.location for candidate in candidates if candidate.location}, key=str.casefold),
        "preferred_roles": sorted({role for candidate in candidates for role in candidate.preferred_roles}, key=str.casefold),
    }

@router.get("/students/discover")
def discover(q: str = Query("", max_length=120), skills: str = "", skill_mode: Literal["ANY", "ALL"] = "ANY",
             experience_level: Literal["beginner", "intermediate", "advanced"] | None = None,
             college: str = "", department: str = "", location: str = "", interest: str = "", interests: str = "",
             experience: str = "", min_experience: int | None = Query(None, ge=0),
             availability_min: int | None = Query(None, ge=0, le=80), availability_max: int | None = Query(None, ge=0, le=80),
             preferred_roles: str = "", project_id: str | None = None,
             page: int = Query(1, ge=1), page_size: int = Query(12, ge=1, le=50),
             sort_by: Literal["match", "name", "availability", "experience"] = "match",
             sort_order: Literal["asc", "desc"] = "desc", u: User = Depends(current_user)):
    idx = skill_index(u.db); cands, _ = load_people(u.db, idx=idx)
    want = {idx.canonical(s.strip()) or s.strip() for s in skills.split(",") if s.strip()}
    wanted_interests = [s.strip().casefold() for s in interests.split(",") if s.strip()]
    wanted_roles = [s.strip().casefold() for s in preferred_roles.split(",") if s.strip()]
    wanted_colleges = [value.strip().casefold() for value in college.split(",") if value.strip()]
    wanted_departments = [value.strip().casefold() for value in department.split(",") if value.strip()]
    wanted_locations = [value.strip().casefold() for value in location.split(",") if value.strip()]
    if availability_min is not None and availability_max is not None and availability_min > availability_max:
        raise HTTPException(422, "availability_min must not exceed availability_max")
    def ok(c):
        if c.id == u.id: return False
        if q and q.lower() not in f"{c.name} {c.bio}".lower(): return False
        if wanted_colleges and not any(value in c.college.casefold() for value in wanted_colleges): return False
        if wanted_departments and not any(value in c.department.casefold() for value in wanted_departments): return False
        if wanted_locations and not any(value in c.location.casefold() for value in wanted_locations): return False
        if interest and interest.lower() not in " ".join(c.interests).lower(): return False
        candidate_skills = set(c.skills)
        if want and not (want <= candidate_skills if skill_mode == "ALL" else bool(want & candidate_skills)): return False
        if experience_level and experience_level not in c.skills.values(): return False
        candidate_interests = {value.casefold() for value in c.interests}
        if wanted_interests and not any(value in candidate_interests for value in wanted_interests): return False
        candidate_roles = {value.casefold() for value in c.preferred_roles}
        if wanted_roles and not any(value in candidate_roles for value in wanted_roles): return False
        if experience and not any(experience.casefold() in " ".join([e["title"], e["description"], *e["tech"]]).casefold() for e in c.experience): return False
        if min_experience is not None and len(c.experience) < min_experience: return False
        if availability_min is not None and (c.availability_hours is None or c.availability_hours < availability_min): return False
        if availability_max is not None and (c.availability_hours is None or c.availability_hours > availability_max): return False
        return True
    cands = [c for c in cands if ok(c)]
    if project_id: _, req = _project_req(u, project_id, idx)
    else: req = ProjectReq(skills={s: 1.0 for s in want}) if want else None
    if req and (req.skills or req.optional_skills):
        scored = {r["student_id"]: r for r in score_all(req, cands)}
    else: scored = {}
    if sort_by == "match":
        order = sorted(cands, key=lambda c: ((-scored[c.id]["score"] if sort_order == "desc" else scored[c.id]["score"]), c.id)) if scored else sorted(cands, key=lambda c: (c.name.casefold(), c.id))
    elif sort_by == "availability":
        known = [c for c in cands if c.availability_hours is not None]
        known.sort(key=lambda c: (c.availability_hours, c.id), reverse=sort_order == "desc")
        order = known + [c for c in cands if c.availability_hours is None]
    elif sort_by == "experience":
        order = sorted(cands, key=lambda c: (len(c.experience), c.id), reverse=sort_order == "desc")
    else:
        order = sorted(cands, key=lambda c: (c.name.casefold(), c.id), reverse=sort_order == "desc")
    total = len(order); page_items = order[(page - 1) * page_size: page * page_size]
    items = [{"student_id": c.id, "name": c.name, "avatar_url": c.avatar_url, "college": c.college, "department": c.department, "location": c.location, "bio": c.bio,
              "skills": c.skills, "interests": c.interests, "experience": c.experience, "experience_count": len(c.experience), "availability_hours": c.availability_hours,
              "match": scored.get(c.id)} for c in page_items]
    return {"total": total, "page": page, "page_size": page_size, "total_pages": (total + page_size - 1) // page_size,
            "has_next": page * page_size < total, "items": items}

# ── Classroom team generation ───────────────────────────────────────
class GenIn(BaseModel):
    strategy: str = Field("hybrid", pattern="^(balanced|interest|hybrid)$")
    team_size: int = Field(5, ge=2, le=12)
    avoid_previous: bool = False
    remainder_policy: str = Field("distribute", pattern="^(distribute|unassigned)$")

def _persist(u: User, session_id: str, classroom_id: str, result: dict):
    teams = result["teams"]
    if teams:
        rows = u.db.post("teams", [{"session_id": session_id, "classroom_id": classroom_id, "name": t["name"], "position": t["position"], "score": t["score"], "breakdown": t["breakdown"]} for t in teams])
        by_pos = {r["position"]: r["id"] for r in rows}
        u.db.post("team_members", [{"team_id": by_pos[t["position"]], "session_id": session_id, "student_id": m["student_id"], "role_label": m["role_label"]} for t in teams for m in t["members"]])

@router.post("/classrooms/{cid}/generate-teams")
def gen_teams(cid: str, body: GenIn, u: User = Depends(require_organizer)):
    cls = u.db.get("classrooms", select="id,organizer_id", id=f"eq.{cid}")
    if not cls or cls[0]["organizer_id"] != u.id: raise HTTPException(404, "Classroom not found")
    mem = u.db.get("classroom_members", select="student_id,excluded", classroom_id=f"eq.{cid}", limit=5000)
    if not mem: raise HTTPException(400, "This classroom has no students yet")
    excluded = {m["student_id"] for m in mem if m["excluded"]}
    _, studs = load_people(u.db, ids=[m["student_id"] for m in mem])
    prev = set()
    if body.avoid_previous:
        old = u.db.get("team_members", select="team_id,student_id,session_id,matching_sessions!inner(classroom_id)", **{"matching_sessions.classroom_id": f"eq.{cid}"}, limit=20000)
        g: dict[str, list[str]] = {}
        for r in old: g.setdefault(r["team_id"], []).append(r["student_id"])
        prev = {frozenset((a, b)) for ms in g.values() for a in ms for b in ms if a < b}
    res = generate_teams(studs, body.team_size, body.strategy, body.remainder_policy, excluded, prev, settings.solver_seconds)
    ses = u.db.post("matching_sessions", {"classroom_id": cid, "created_by": u.id, "strategy": body.strategy, "team_size": body.team_size, "avoid_previous": body.avoid_previous,
                                          "remainder_policy": body.remainder_policy, "metrics": {**res["metrics"], "universe": res["universe"]}, "unassigned": res["unassigned"]})[0]
    _persist(u, ses["id"], cid, res)
    return {"session_id": ses["id"], **res["metrics"]}

def _session_view(u: User, sid: str):
    s = u.db.get("matching_sessions", select="*", id=f"eq.{sid}")
    if not s: raise HTTPException(404, "Session not found")
    teams = u.db.get("teams", select="*,team_members(student_id,role_label,profiles(full_name,college,preferred_roles))", session_id=f"eq.{sid}", order="position")
    return s[0], teams

@router.get("/matching-sessions/{sid}")
def get_session(sid: str, u: User = Depends(current_user)):
    s, teams = _session_view(u, sid)
    names = {}
    ids = [x["student_id"] for x in s["unassigned"]]
    if ids: names = {p["id"]: p["full_name"] for p in u.db.get("profiles", select="id,full_name", id=f"in.({','.join(ids)})")}
    return {"session": s, "teams": teams, "unassigned": [{**x, "name": names.get(x["student_id"], "")} for x in s["unassigned"]]}

class MoveIn(BaseModel):
    student_id: str
    to_team_id: str | None = None      # None -> move to unassigned
    swap_with: str | None = None       # swap with this student instead of moving

@router.post("/matching-sessions/{sid}/edit")
def edit_session(sid: str, body: MoveIn, u: User = Depends(require_organizer)):
    s, teams = _session_view(u, sid)
    if s["status"] != "draft": raise HTTPException(400, "Only draft sessions can be edited")
    where = {m["student_id"]: t["id"] for t in teams for m in t["team_members"]}
    un = {x["student_id"]: x for x in s["unassigned"]}
    def detach(st):
        if st in where: u.db.delete("team_members", team_id=f"eq.{where[st]}", student_id=f"eq.{st}")
    def attach(st, tid, role=None): u.db.post("team_members", {"team_id": tid, "session_id": sid, "student_id": st, "role_label": role})
    if body.swap_with:
        a, b = body.student_id, body.swap_with
        if a not in where or b not in where: raise HTTPException(400, "Both students must be in teams")
        ta, tb = where[a], where[b]; detach(a); detach(b); attach(a, tb); attach(b, ta)
    else:
        cur = where.get(body.student_id)
        if cur is None and body.student_id not in un: raise HTTPException(404, "Student not in this session")
        if body.to_team_id:
            detach(body.student_id); attach(body.student_id, body.to_team_id); un.pop(body.student_id, None)
        elif cur:
            detach(body.student_id); un[body.student_id] = {"student_id": body.student_id, "reason": "Moved out by organizer"}
    u.db.patch("matching_sessions", {"unassigned": list(un.values())}, id=f"eq.{sid}")
    _rescore(u, sid, s)
    return get_session(sid, u)

def _rescore(u: User, sid: str, s: dict):
    _, teams = _session_view(u, sid)
    idx = skill_index(u.db); _, studs = load_people(u.db, ids=[m["student_id"] for t in teams for m in t["team_members"]] or ["00000000-0000-0000-0000-000000000000"], idx=idx)
    by = {x.id: x for x in studs}; uni = s["metrics"].get("universe", []); g = sum(x.exp for x in studs) / max(len(studs), 1)
    for t in teams:
        ms = [by[m["student_id"]] for m in t["team_members"] if m["student_id"] in by]
        sc = score_team(ms, uni, s["team_size"], g, s["strategy"])
        u.db.patch("teams", {"score": sc["score"], "breakdown": sc}, id=f"eq.{t['id']}")

@router.post("/matching-sessions/{sid}/publish")
def publish(sid: str, u: User = Depends(require_organizer)):
    u.db.rpc("publish_session", sid=sid); return {"ok": True}

@router.get("/matching-sessions/{sid}/export.csv")
def export_csv(sid: str, u: User = Depends(require_organizer)):
    s, teams = _session_view(u, sid); buf = io.StringIO(); w = csv.writer(buf)
    w.writerow(["team", "team_score", "student", "college", "role"])
    for t in teams:
        for m in t["team_members"]: w.writerow([t["name"], t["score"], m["profiles"]["full_name"], m["profiles"].get("college", ""), m["role_label"]])
    for x in s["unassigned"]: w.writerow(["UNASSIGNED", "", x["student_id"], "", x["reason"]])
    buf.seek(0)
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv", headers={"Content-Disposition": f"attachment; filename=teams-{sid[:8]}.csv"})
