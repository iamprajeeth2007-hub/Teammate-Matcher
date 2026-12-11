"""Thin PostgREST client. Every call carries the *user's* JWT so Postgres RLS is enforced — no service-role key needed."""
import re
import httpx
from fastapi import HTTPException
from .config import settings

class Supa:
    def __init__(self, token: str):
        self.h = {"apikey": settings.supabase_anon_key, "Authorization": f"Bearer {token}", "Content-Type": "application/json"}
        self.base = settings.supabase_url.rstrip("/") + "/rest/v1"

    def _check(self, r: httpx.Response):
        if r.status_code >= 400:
            try: msg = r.json().get("message", r.text)
            except Exception: msg = r.text
            raise HTTPException(403 if r.status_code in (401, 403) else 400, msg)
        return r.json() if r.content else None

    def get(self, table: str, **params):
        return self._check(httpx.get(f"{self.base}/{table}", headers=self.h, params=params, timeout=20))
    def get_all(self, table: str, page_size: int = 500, **params):
        """Read every visible row through bounded PostgREST range requests."""
        if page_size < 1:
            raise ValueError("page_size must be positive")
        rows = []
        offset = 0
        while True:
            headers = {**self.h, "Range-Unit": "items", "Range": f"{offset}-{offset + page_size - 1}"}
            try:
                response = httpx.get(f"{self.base}/{table}", headers=headers, params=params, timeout=30)
            except httpx.HTTPError:
                raise HTTPException(503, f"Supabase is unreachable while reading {table}")
            page = self._check(response)
            if not isinstance(page, list):
                raise HTTPException(502, f"Unexpected response while paging {table}")
            rows.extend(page)
            content_range = response.headers.get("Content-Range", "")
            match = re.fullmatch(r"(\d+)-(\d+)/(?:\d+|\*)", content_range)
            if match:
                next_offset = int(match.group(2)) + 1
                total = content_range.rsplit("/", 1)[-1]
                if total.isdecimal() and next_offset >= int(total):
                    break
                if next_offset <= offset:
                    raise HTTPException(502, f"Invalid pagination response while reading {table}")
                offset = next_offset
                if not page:
                    break
                continue
            if len(page) < page_size:
                break
            offset += len(page)
        return rows
    def post(self, table: str, rows, upsert=False):
        h = {**self.h, "Prefer": "return=representation" + (",resolution=merge-duplicates" if upsert else "")}
        return self._check(httpx.post(f"{self.base}/{table}", headers=h, json=rows, timeout=30))
    def patch(self, table: str, data: dict, **params):
        h = {**self.h, "Prefer": "return=representation"}
        return self._check(httpx.patch(f"{self.base}/{table}", headers=h, params=params, json=data, timeout=20))
    def delete(self, table: str, **params):
        return self._check(httpx.delete(f"{self.base}/{table}", headers=self.h, params=params, timeout=20))
    def rpc(self, fn: str, **args):
        return self._check(httpx.post(f"{self.base}/rpc/{fn}", headers=self.h, json=args, timeout=30))
