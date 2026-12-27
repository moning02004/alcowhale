"""DB 접속: 바깥에 이미 있는 PostgreSQL 을 DATABASE_URL 하나로 쓴다.

  DATABASE_URL=postgres://user:password@db.example.com:5432/alcowhale?sslmode=require
  비밀번호의 @ : / 는 %40 %3A %2F 로 적는다. 쿼리(sslmode, connect_timeout …)는 psycopg 옵션으로 넘긴다.
"""
from urllib.parse import parse_qsl, unquote, urlsplit

from django.core.exceptions import ImproperlyConfigured

POSTGRES_SCHEMES = {"postgres", "postgresql", "pgsql"}
# 워커마다 미리 열어 둔 접속을 돌려 쓴다 (ASGI 에서는 CONN_MAX_AGE 대신 풀)
POOL = {"min_size": 1, "max_size": 4}


def parse_database_url(url: str) -> dict:
    parts = urlsplit(url.strip())
    if parts.scheme not in POSTGRES_SCHEMES:
        raise ImproperlyConfigured("DATABASE_URL 은 postgres://user:password@host:5432/db 형식이어야 합니다.")
    if not parts.hostname:
        raise ImproperlyConfigured("DATABASE_URL 에 호스트가 없습니다.")
    try:
        port = parts.port
    except ValueError:
        raise ImproperlyConfigured("DATABASE_URL 의 포트가 숫자가 아닙니다.") from None
    name = unquote(parts.path.lstrip("/"))
    return {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": name or unquote(parts.username or ""),
        "USER": unquote(parts.username or ""),
        "PASSWORD": unquote(parts.password or ""),
        "HOST": parts.hostname,
        "PORT": str(port) if port else "",
        "OPTIONS": {**dict(parse_qsl(parts.query)), "pool": POOL},
    }
