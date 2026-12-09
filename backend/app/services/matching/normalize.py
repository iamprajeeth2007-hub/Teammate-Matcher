import re

def _key(s: str) -> str:
    return re.sub(r"[^a-z0-9+#/ ]", "", s.lower().replace(".", "")).strip()

class SkillIndex:
    """Maps any alias (React, ReactJS, React.js) to one canonical skill."""
    def __init__(self, skills: list[dict]):
        self.by_id = {s["id"]: s for s in skills}
        self.map: dict[str, dict] = {}
        for s in skills:
            for k in [s["name"], s["slug"], *s.get("aliases", [])]:
                self.map[_key(k)] = s
    def resolve(self, name: str) -> dict | None:
        return self.map.get(_key(name))
    def canonical(self, name: str) -> str | None:
        s = self.resolve(name); return s["name"] if s else None

ROLE_CATEGORY = [("frontend", "Frontend"), ("front-end", "Frontend"), ("front end", "Frontend"), ("web", "Frontend"), ("backend", "Backend"), ("back-end", "Backend"),
    ("full", "Backend"), ("ml", "AI/ML"), ("machine", "AI/ML"), ("ai", "AI/ML"), ("data", "Data"), ("mobile", "Mobile"), ("flutter", "Mobile"), ("android", "Mobile"),
    ("design", "Design"), ("ux", "Design"), ("ui", "Design"), ("devops", "DevOps"), ("cloud", "DevOps"), ("embedded", "Embedded"), ("iot", "Embedded"),
    ("hardware", "Embedded"), ("product", "Product"), ("manager", "Product"), ("writer", "Product")]

def role_to_category(role: str) -> str | None:
    r = role.lower()
    for k, c in ROLE_CATEGORY:
        if k in r: return c
    return None
