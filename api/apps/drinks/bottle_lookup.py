"""웹에서 병 사진을 찾아 병 모양·색만 읽는다 (술장에 그릴 drink.bottle).

1. ddgs(키 없는 DuckDuckGo 검색, 펭집사와 같은 방식)로 '<원어 이름> bottle' 이미지를 찾는다.
   공식 API 가 아니라 막히거나 바뀔 수 있다. 계속 실패하면 ddgs 를 먼저 올려 볼 것.
2. 검색이 주는 작은 미리보기(Bing 이 만든 썸네일)만 몇 장 받는다. 원본 사이트에는 가지 않는다.
3. 비전 모델에 보여 주고 정해 둔 모양 목록(bottle.SHAPES)에서 고르고 색을 읽게 한다.
4. 사진은 저장하지 않고 버린다. 남는 것은 {shape, glass, cap, liquid, label, src:"web"} 뿐이다.
"""
import io
import logging
import time
import urllib.parse

import requests
from django.conf import settings
from django.db import close_old_connections, transaction
from PIL import Image

from apps import ai
from apps.drinks.models import Drink

log = logging.getLogger(__name__)
THUMB_HOSTS = (".mm.bing.net",)   # 검색 결과의 썸네일만 (아무 주소나 받지 않게)
MAX_BYTES = 1_500_000
MAX_IMAGES = 4


def query_for(d: Drink) -> str:
    name = d.name_original or d.name
    if d.vintage and str(d.vintage) not in name:
        name = f"{name} {d.vintage}"
    return f"{name} bottle"


def search_thumbnails(query: str) -> list[str]:
    from ddgs import DDGS  # 처음 쓸 때만 불러온다
    rows = []
    for attempt in range(3):  # 연달아 찾으면 잠깐 막히곤 해서 쉬었다 다시
        try:
            rows = DDGS(timeout=10).images(query, max_results=10)
            break
        except Exception as e:  # 막힘·바뀜·네트워크
            log.warning("병 사진 검색 실패 %s번째 (%s): %s", attempt + 1, query, e.__class__.__name__)
            time.sleep(2 + attempt * 3)
    out = []
    for r in rows or []:
        u = urllib.parse.urlparse(r.get("thumbnail") or "")
        if u.scheme == "https" and (u.hostname or "").endswith(THUMB_HOSTS):
            out.append(r["thumbnail"])
    return out


def fetch_jpeg(url: str) -> bytes | None:
    """썸네일 하나 → 512px 이하 JPEG (그림이 아니면 None)"""
    try:
        with requests.get(url, timeout=8, stream=True, allow_redirects=False, headers={"User-Agent": "Mozilla/5.0"}) as r:
            if r.status_code != 200 or not r.headers.get("content-type", "").startswith("image/"):
                return None
            data = r.raw.read(MAX_BYTES + 1, decode_content=True)
        if len(data) > MAX_BYTES:
            return None
        im = Image.open(io.BytesIO(data))
        im.thumbnail((512, 512))
        buf = io.BytesIO()
        im.convert("RGB").save(buf, "JPEG", quality=85)
        return buf.getvalue()
    except Exception:
        return None


def lookup(d: Drink) -> dict:
    """찾아서 읽은 병 ({} = 못 찾음). AIError 는 그대로 올린다"""
    images = []
    for url in search_thumbnails(query_for(d)):
        if (jpg := fetch_jpeg(url)) is not None:
            images.append(jpg)
        if len(images) >= MAX_IMAGES:
            break
    if not images:
        return {}
    found = ai.read_bottle(images, d.name_original or d.name)
    return {**found, "src": "web"} if found.get("shape") else {}


def wanted(d: Drink) -> bool:
    """찾을 만한가: 켜져 있고, 아직 웹·사람 병이 아닐 때"""
    return ai.enabled() and getattr(settings, "BOTTLE_LOOKUP", True) and (d.bottle or {}).get("src") not in ("web", "user")


def run(drink_id: int, force: bool = False) -> None:
    close_old_connections()
    try:
        d = Drink.objects.filter(id=drink_id, pending=False).first()
        if d is None or (not force and (d.bottle or {}).get("src") in ("web", "user")):
            return
        try:
            found = lookup(d)
        except ai.AIError as e:
            log.warning("병 모양 읽기 실패 %s: %s", drink_id, e)
            return
        except Exception:
            log.exception("병 찾기 %s 실패", drink_id)
            return
        if found:
            # 그새 사람이 고쳤으면 두고, 아니면 바꾼다
            Drink.objects.filter(id=drink_id).exclude(bottle__src="user").update(bottle=found)
    finally:
        close_old_connections()


def queue(drink_id: int, force: bool = False) -> None:
    """요청·분석이 끝난 뒤 뒤에서 찾는다 (AI 가 꺼져 있거나 BOTTLE_LOOKUP=0 이면 하지 않음)"""
    if not ai.enabled() or not getattr(settings, "BOTTLE_LOOKUP", True):
        return
    if getattr(settings, "ANALYSIS_INLINE", False):  # 테스트
        transaction.on_commit(lambda: run(drink_id, force))
        return
    from apps.drinks.jobs import pool
    transaction.on_commit(lambda: pool().submit(run, drink_id, force))
