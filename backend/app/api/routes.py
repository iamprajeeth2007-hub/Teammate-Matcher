import csv, io
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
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

@router.post("/projects/analyze")
def analyze(body: AnalyzeIn, u: User = Depends(current_user)):
    rate_limit(u.id); idx = skill_index(u.db)
    out = gemini.analyse(body.text, [s["name"] for s in idx.by_id.values()])
    skills, unknown = [], []
    for s in out.required_skills:                                  # normalise Gemini's names onto canonical skills
        r = idx.resolve(s.name)
        (skills if r else unknown).append({"name": r["name"] if r else s.name, "importance": s.importance, "is_technology": s.is_technology, "skill_id": r["id"] if r else None})
    res = out.model_dump(); res["required_skills"] = skills; res["unrecognised_skills"] = unknown
    return res

# ── Candidate discovery / recommendations ───────────────────────────
def _project_req(u: User, pid: str, idx):
    p = u.db.get("projects", select="*,project_requirements(skill_id,importance)", id=f"eq.{pid}")
    if not p or p[0]["owner_id"] != u.id: raise HTTPException(404, "Project not found")
    p = p[0]
    return p, ProjectReq(title=p["title"], description=f"{p.get('short_description') or ''} {p.get('description') or ''}", category=p.get("category") or "",
        skills={idx.by_id[r["skill_id"]]["name"]: float(r["importance"]) for r in p["project_requirements"] if r["skill_id"] in idx.by_id},
        roles=p.get("required_roles") or [], keywords=p.get("keywords") or [], weekly_hours=p.get("weekly_commitment"))

@router.get("/projects/{pid}/recommendations")
def recommendations(pid: str, limit: int = 20, u: User = Depends(current_user)):
    idx = skill_index(u.db); p, req = _project_req(u, pid, idx)
    members = {m["student_id"] for m in u.db.get("project_members", select="student_id", project_id=f"eq.{pid}")}
    cands, _ = load_people(u.db, idx=idx)
    cands = [c for c in cands if c.id != u.id and c.id not in members]
    return score_all(req, cands)[:min(limit, 50)]

@router.get("/students/discover")
def discover(q: str = "", skills: str = "", college: str = "", department: str = "", location: str = "", interest: str = "",
             project_id: str | None = None, page: int = 1, page_size: int = Query(12, le=50), u: User = Depends(current_user)):
    idx = skill_index(u.db); cands, _ = load_people(u.db, idx=idx)
    want = [idx.canonical(s) or s for s in skills.split(",") if s.strip()]
    def ok(c):
        if c.id == u.id: return False
        if q and q.lower() not in f"{c.name} {c.bio}".lower(): return False
        if college and college.lower() not in c.college.lower(): return False
        if department and department.lower() not in c.department.lower(): return False
        if location and location.lower() not in c.location.lower(): return False
        if interest and interest.lower() not in " ".join(c.interests).lower(): return False
        return all(s in c.skills for s in want)
    cands = [c for c in cands if ok(c)]
    if project_id: _, req = _project_req(u, project_id, idx)
    else: req = ProjectReq(skills={s: 1.0 for s in want}) if want else None
    if req and req.skills:
        scored = {r["student_id"]: r for r in score_all(req, cands)}; order = sorted(cands, key=lambda c: (-scored[c.id]["score"], c.id))
    else: scored = {}; order = sorted(cands, key=lambda c: c.name)
    total = len(order); page_items = order[(page - 1) * page_size: page * page_size]
    items = [{"student_id": c.id, "name": c.name, "college": c.college, "department": c.department, "location": c.location, "bio": c.bio,
              "skills": c.skills, "interests": c.interests, "experience_count": len(c.experience), "availability_hours": c.availability_hours,
              "match": scored.get(c.id)} for c in page_items]
    return {"total": total, "page": page, "page_size": page_size, "items": items}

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
