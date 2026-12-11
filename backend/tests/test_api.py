import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.services.ai import gemini
from app.services.matching.engine import ProjectReq, Candidate, score_all
from app.services.matching.normalize import SkillIndex

c = TestClient(app)
SK = [{"id": "1", "name": "React", "slug": "react", "category": "Frontend", "aliases": ["reactjs", "react.js"]}]

def test_health(): assert c.get("/api/health").json()["ok"]
def test_requires_auth():
    for path in ("/api/students/discover", "/api/matching-sessions/x"): assert c.get(path).status_code == 401
    assert c.post("/api/projects/analyze", json={"text": "x" * 30}).status_code == 401
def test_skill_normalisation():
    i = SkillIndex(SK)
    assert {i.canonical(n) for n in ("React", "ReactJS", "React.js", "reactjs")} == {"React"}
def test_matching_is_deterministic_and_explainable():
    req = ProjectReq(title="Expense app", skills={"React": 0.9, "Python": 0.5}, roles=["Frontend Developer"])
    cs = [Candidate(id="a", skills={"React": "advanced"}, preferred_roles=["Frontend"], availability_hours=10),
          Candidate(id="b", skills={"Python": "beginner"}, availability_hours=2)]
    r1, r2 = score_all(req, cs), score_all(req, cs)
    assert r1 == r2 and r1[0]["student_id"] == "a" and r1[0]["missing_skills"] == ["Python"] and "explanation" in r1[0] and r1[0]["score"] > r1[1]["score"]

def test_optional_skills_interests_and_role_categories_reach_match_output():
    req = ProjectReq(
        skills={"Python": 1.0}, optional_skills={"React": 0.5},
        roles=["Frontend Developer"], preferred_interests=["Healthcare"],
        experience_preferences=["patient portal"],
    )
    candidate = Candidate(
        id="a", skills={"Python": "advanced", "React": "intermediate"},
        preferred_roles=["Frontend"], interests=["Healthcare"],
        experience=[{"title": "Patient portal", "description": "", "tech": ["React"]}],
    )
    result = score_all(req, [candidate])[0]
    assert result["matching_skills"] == ["Python", "React"]
    assert result["matching_interests"] == ["Healthcare"]
    assert result["matching_roles"] == ["Frontend"]
    assert result["relevant_experience"] == ["Patient portal"]
    assert result["breakdown"]["skills"] == 1.0
def test_gemini_missing_key(monkeypatch):
    monkeypatch.setattr(gemini.settings, "gemini_api_key", "")
    with pytest.raises(Exception) as e: gemini.analyse("a project idea about tracking expenses", [])
    assert "503" in str(e.value) or getattr(e.value, "status_code", 0) == 503
def test_gemini_output_validated(monkeypatch):
    monkeypatch.setattr(gemini.settings, "gemini_api_key", "k")
    class R:
        status_code = 200
        def json(self): return {"candidates": [{"content": {"parts": [{"text": '{"project_category":"AI","keywords":["a"],"required_skills":[{"name":"React","importance":0.9}],"recommended_roles":["Frontend Developer"],"suggested_team_size":4}'}]}}]}
    monkeypatch.setattr(gemini.httpx, "post", lambda *a, **k: R())
    out = gemini.analyse("Build an expense tracker with predictions", ["React"])
    assert out.required_skills[0].name == "React" and out.suggested_team_size == 4
    assert out.optional_skills == [] and out.preferred_interests == []

def test_gemini_retries_and_reports_rate_limit(monkeypatch):
    monkeypatch.setattr(gemini.settings, "gemini_api_key", "k")
    monkeypatch.setattr(gemini.time, "sleep", lambda s: None)
    class R:
        status_code = 429
    monkeypatch.setattr(gemini.httpx, "post", lambda *a, **k: R())
    with pytest.raises(Exception) as e: gemini.analyse("Build a healthcare matching platform", [])
    assert getattr(e.value, "status_code", 0) == 429
def test_gemini_invalid_output_retries_then_502(monkeypatch):
    monkeypatch.setattr(gemini.settings, "gemini_api_key", "k"); monkeypatch.setattr(gemini.time, "sleep", lambda s: None)
    class R:
        status_code = 200
        def json(self): return {"candidates": [{"content": {"parts": [{"text": "not json"}]}}]}
    monkeypatch.setattr(gemini.httpx, "post", lambda *a, **k: R())
    with pytest.raises(Exception) as e: gemini.analyse("Build an expense tracker with predictions", [])
    assert getattr(e.value, "status_code", 0) == 502
