import httpx
import pytest
from fastapi.testclient import TestClient

from app.api.deps import load_people
from app.api.routes import _project_req
from app.core.auth import User, current_user
from app.core.supa import Supa
from app.main import app
from app.services.matching.normalize import SkillIndex
from fastapi import HTTPException


SKILLS = [
    {"id": "react-id", "name": "React", "slug": "react", "category": "Frontend", "aliases": []},
    {"id": "python-id", "name": "Python", "slug": "python", "category": "Backend", "aliases": []},
]

PROFILES = [
    {"id": "self", "role": "student", "full_name": "Current User"},
    {"id": "alice", "role": "student", "full_name": "Alice", "college": "Uni", "department": "CS",
     "location": "Remote", "bio": "Frontend builder", "preferred_roles": ["Frontend Developer"], "availability_hours": 12},
    {"id": "ben", "role": "student", "full_name": "Ben", "college": "Uni", "department": "IS",
     "location": "Campus", "bio": "Backend builder", "preferred_roles": ["Backend Developer"], "availability_hours": 8},
    {"id": "cara", "role": "student", "full_name": "Cara", "college": "Other", "department": "CS",
     "location": "Remote", "bio": "Full stack healthcare builder", "preferred_roles": ["Full-Stack Developer"], "availability_hours": 20},
]


class DiscoveryDB:
    def get(self, table, **params):
        if table == "skills":
            return SKILLS
        if table == "projects":
            return [{
                "id": "project-1", "owner_id": "owner", "title": "Health app",
                "project_requirements": [{"skill_id": "react-id", "importance": 0.8}],
            }]
        raise AssertionError(table)

    def get_all(self, table, **params):
        if table == "profiles":
            return PROFILES
        if table == "student_skills":
            return [
                {"student_id": "alice", "skill_id": "react-id", "proficiency": "advanced"},
                {"student_id": "ben", "skill_id": "python-id", "proficiency": "intermediate"},
                {"student_id": "cara", "skill_id": "react-id", "proficiency": "advanced"},
                {"student_id": "cara", "skill_id": "python-id", "proficiency": "intermediate"},
            ]
        if table == "student_interests":
            return [
                {"student_id": "alice", "interests": {"name": "Healthcare"}},
                {"student_id": "ben", "interests": {"name": "AI"}},
                {"student_id": "cara", "interests": {"name": "Healthcare"}},
            ]
        if table == "student_experience":
            return [
                {"student_id": "alice", "title": "Health UI", "description": "Patient app", "tech": ["React"], "year": 2025, "url": None},
                {"student_id": "ben", "title": "API service", "description": "Data API", "tech": ["Python"], "year": 2024, "url": None},
                {"student_id": "cara", "title": "Healthcare web app", "description": "Patient portal", "tech": ["React", "Python"], "year": 2025, "url": "https://example.test"},
            ]
        raise AssertionError(table)


@pytest.fixture
def client():
    app.dependency_overrides[current_user] = lambda: User(id="self", token="test", db=DiscoveryDB())
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_load_people_builds_all_profiles_and_related_data():
    candidates, students = load_people(DiscoveryDB())
    assert len(candidates) == 4
    cara = next(candidate for candidate in candidates if candidate.id == "cara")
    assert cara.skills == {"React": "advanced", "Python": "intermediate"}
    assert cara.interests == ["Healthcare"]
    assert cara.experience[0]["title"] == "Healthcare web app"
    assert cara.experience[0]["year"] == 2025
    assert len(students) == 4


def test_discovery_defaults_to_students_without_a_search_term(client):
    response = client.get("/api/students/discover")
    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 3
    assert {item["student_id"] for item in body["items"]} == {"alice", "ben", "cara"}
    assert body["total_pages"] == 1


def test_discovery_supports_any_and_all_skill_matching(client):
    any_match = client.get("/api/students/discover", params={"skills": "React,Python", "skill_mode": "ANY"})
    all_match = client.get("/api/students/discover", params={"skills": "React,Python", "skill_mode": "ALL"})
    assert {item["student_id"] for item in any_match.json()["items"]} == {"alice", "ben", "cara"}
    assert [item["student_id"] for item in all_match.json()["items"]] == ["cara"]

def test_discovery_filters_by_skill_proficiency(client):
    advanced = client.get("/api/students/discover", params={"experience_level": "advanced"})
    intermediate = client.get("/api/students/discover", params={"experience_level": "intermediate"})
    assert {item["student_id"] for item in advanced.json()["items"]} == {"alice", "cara"}
    assert {item["student_id"] for item in intermediate.json()["items"]} == {"ben", "cara"}

def test_discovery_combines_filters_and_paginates(client):
    response = client.get("/api/students/discover", params={
        "q": "Cara", "skills": "React", "college": "Other", "department": "CS",
        "interest": "Healthcare", "experience": "healthcare", "availability_min": 10,
        "availability_max": 20, "preferred_roles": "Full-Stack Developer", "page_size": 1,
    })
    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["student_id"] == "cara"

def test_discovery_supports_multiple_dynamic_filter_values(client):
    response = client.get("/api/students/discover", params={
        "college": "Uni,Other", "department": "CS,IS", "location": "Remote,Campus",
        "preferred_roles": "Frontend Developer,Backend Developer,Full-Stack Developer", "page_size": 5,
    })
    assert response.status_code == 200
    assert {item["student_id"] for item in response.json()["items"]} == {"alice", "ben", "cara"}


def test_discovery_skill_filters_exclude_other_candidates(client):
    first = client.get("/api/students/discover", params={"page_size": 1, "sort_by": "name", "sort_order": "asc"}).json()
    second = client.get("/api/students/discover", params={"page": 2, "page_size": 1, "sort_by": "name", "sort_order": "asc"}).json()
    assert first["total"] == 3 and first["has_next"]
    assert second["page"] == 2 and second["items"][0]["name"] == "Ben"


def test_discovery_returns_dynamic_filter_options(client):
    filters = client.get("/api/students/filters")
    assert filters.status_code == 200
    assert filters.json()["skills"] == ["Python", "React"]
    assert filters.json()["interests"] == ["AI", "Healthcare"]
    assert filters.json()["colleges"] == ["Other", "Uni"]
    assert filters.json()["locations"] == ["Campus", "Remote"]


def test_project_requirements_are_only_visible_to_the_owner():
    index = SkillIndex(SKILLS)
    project, requirements = _project_req(User(id="owner", token="test", db=DiscoveryDB()), "project-1", index)
    assert project["id"] == "project-1"
    assert requirements.skills == {"React": 0.8}
    with pytest.raises(HTTPException) as error:
        _project_req(User(id="another-user", token="test", db=DiscoveryDB()), "project-1", index)
    assert error.value.status_code == 404


def test_invalid_availability_range_returns_useful_error(client):
    response = client.get("/api/students/discover", params={"availability_min": 20, "availability_max": 10})
    assert response.status_code == 422
    assert "availability_min" in response.json()["detail"]


def test_supa_get_all_follows_postgrest_ranges(monkeypatch):
    requests = []
    pages = [
        httpx.Response(200, json=[{"id": 1}, {"id": 2}], headers={"Content-Range": "0-1/3"}),
        httpx.Response(200, json=[{"id": 3}], headers={"Content-Range": "2-2/3"}),
    ]

    def get(url, headers, **kwargs):
        requests.append(headers["Range"])
        response = pages.pop(0)
        return httpx.Response(response.status_code, json=response.json(), headers=response.headers, request=httpx.Request("GET", url))

    monkeypatch.setattr("app.core.supa.httpx.get", get)
    db = Supa("token")
    assert db.get_all("profiles", page_size=2, role="eq.student") == [{"id": 1}, {"id": 2}, {"id": 3}]
    assert requests == ["0-1", "2-3"]
