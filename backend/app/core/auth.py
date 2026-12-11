import httpx
from dataclasses import dataclass
from fastapi import Depends, Header, HTTPException
from .config import settings
from .supa import Supa

@dataclass
class User:
    id: str
    token: str
    db: Supa

def current_user(authorization: str = Header(default="")) -> User:
    """Verifies the Supabase access token with Supabase Auth. The user id comes from the verified token, never from the client body."""
    if not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Missing bearer token")
    if not settings.supabase_url or not settings.supabase_anon_key:
        raise HTTPException(503, "Supabase authentication is not configured on the server")
    token = authorization[7:]
    try:
        r = httpx.get(f"{settings.supabase_url.rstrip('/')}/auth/v1/user", headers={"apikey": settings.supabase_anon_key, "Authorization": f"Bearer {token}"}, timeout=10)
    except httpx.HTTPError:
        raise HTTPException(503, "Auth service unreachable")
    if r.status_code != 200:
        raise HTTPException(401, "Invalid or expired session")
    try:
        user_id = r.json()["id"]
    except (ValueError, KeyError, TypeError):
        raise HTTPException(502, "Supabase returned an invalid authentication response")
    return User(id=user_id, token=token, db=Supa(token))

def require_organizer(u: User = Depends(current_user)) -> User:
    p = u.db.get("profiles", select="role", id=f"eq.{u.id}")
    if not p or p[0]["role"] != "organizer":
        raise HTTPException(403, "Organizer account required")
    return u
