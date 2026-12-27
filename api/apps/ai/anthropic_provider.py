"""Claude 로 술 사진 알아보기·추천: 웹 검색(서버 도구) → record_drink / recommend_drinks 도구(strict)로 결과를 받는다.

- 웹 검색은 Anthropic 서버에서 돈다. 검색이 길어지면 stop_reason=pause_turn 으로 끊겨 오므로 그대로 이어 부른다.
- 결과는 strict 도구 입력으로 받아 스키마가 보장된다 (도구 강제 선택은 이 모델에서 막혀 있어 auto + 지시문).
- 키: ANTHROPIC_API_KEY (서버의 .env / Secret). 모델: ANTHROPIC_MODEL (기본 claude-opus-5-5).
"""
import base64
import logging

import anthropic
from django.conf import settings

from apps.ai.errors import AIError
from apps.ai.schema import DRINK_SCHEMA, INSTRUCTIONS, RECOMMEND_INSTRUCTIONS, RECOMMEND_SCHEMA

log = logging.getLogger(__name__)

RECORD_TOOL = {
    "name": "record_drink",
    "description": "알아낸 술 정보를 술장에 저장한다. 조사가 끝나면 마지막에 꼭 한 번 부른다.",
    "strict": True,
    "input_schema": DRINK_SCHEMA,
}
RECOMMEND_TOOL = {
    "name": "recommend_drinks",
    "description": "가족에게 추천할 술을 저장한다. 조사가 끝나면 마지막에 꼭 한 번 부른다.",
    "strict": True,
    "input_schema": RECOMMEND_SCHEMA,
}
MAX_TURNS = 8
FALLBACK_BETA = "server-side-fallback-2026-07-01"


def _client() -> anthropic.Anthropic:
    return anthropic.Anthropic(timeout=settings.AI_TIMEOUT_SECONDS, max_retries=2)


def _sources(content) -> list[dict]:
    """웹 검색 결과 블록에서 출처 (오류 결과는 목록이 아니라 객체로 온다)"""
    out, seen = [], set()
    for block in content:
        if getattr(block, "type", None) != "web_search_tool_result" or not isinstance(block.content, list):
            continue
        for r in block.content:
            url = getattr(r, "url", None)
            if url and url not in seen:
                seen.add(url)
                out.append({"title": (getattr(r, "title", "") or url)[:120], "url": url})
    return out


def analyze(image: bytes, media_type: str) -> tuple[dict, list[dict], str]:
    """(record_drink 입력, 출처, 실제로 답한 모델)"""
    content = [
        {"type": "image", "source": {"type": "base64", "media_type": media_type,
                                     "data": base64.standard_b64encode(image).decode()}},
        {"type": "text", "text": "이 술이 무엇인지 알아보고 record_drink 로 저장해 줘."},
    ]
    return _run(INSTRUCTIONS, content, RECORD_TOOL, "이 사진")


def read_bottle(images: list[bytes], name: str) -> tuple[dict, str]:
    """웹에서 찾은 병 사진들 → (병 모양·색, 모델)"""
    from apps.drinks import bottle
    tool = {"name": "record_bottle", "description": "고른 병 모양과 색을 저장한다.", "strict": True, "input_schema": bottle.SCHEMA}
    content = [{"type": "image", "source": {"type": "base64", "media_type": "image/jpeg",
                                            "data": base64.standard_b64encode(b).decode()}} for b in images]
    raw, _sources, model = _run(bottle.INSTRUCTIONS.format(name=name),
                                [*content, {"type": "text", "text": f"'{name}' 의 병을 record_bottle 로 저장해 줘."}],
                                tool, "병 사진")
    return raw, model


def recommend(context: str) -> tuple[dict, list[dict], str]:
    """(recommend_drinks 입력, 출처, 실제로 답한 모델)"""
    return _run(RECOMMEND_INSTRUCTIONS, context + "\n\n추천을 recommend_drinks 로 저장해 줘.", RECOMMEND_TOOL, "이 추천 요청")


def _run(system: str, content, tool: dict, subject: str) -> tuple[dict, list[dict], str]:
    """웹 검색을 곁들여 tool 이 한 번 불릴 때까지 대화를 잇는다"""
    client = _client()
    tools = [
        {"type": "web_search_20260318", "name": "web_search", "max_uses": settings.AI_WEB_SEARCH_MAX_USES,
         "user_location": {"type": "approximate", "country": "KR", "timezone": "Asia/Seoul"}},
        tool,
    ]
    messages: list[dict] = [{"role": "user", "content": content}]
    extra: dict = {}
    if settings.ANTHROPIC_FALLBACKS not in ("", "off", "none", "0", "false"):
        extra = {"betas": [FALLBACK_BETA], "fallbacks": "default"}

    sources: list[dict] = []
    container_id = None
    nudged = False
    for _ in range(MAX_TURNS):
        try:
            response = client.beta.messages.create(
                model=settings.ANTHROPIC_MODEL,
                max_tokens=16000,
                system=system,
                output_config={"effort": settings.AI_EFFORT},
                tools=tools,
                tool_choice={"type": "auto"},
                messages=messages,
                **({"container": container_id} if container_id else {}),
                **extra,
            )
        except anthropic.AuthenticationError:
            raise AIError("AI 키가 맞지 않아요 (ANTHROPIC_API_KEY).") from None
        except anthropic.RateLimitError:
            raise AIError("AI 사용량이 많아요. 잠시 뒤에 다시 해 주세요.") from None
        except anthropic.BadRequestError as e:
            log.warning("Claude 요청 거절: %s", e.message)
            raise AIError(f"AI 가 {subject}을 받지 못했어요.") from None
        except anthropic.APIStatusError as e:
            log.warning("Claude 오류 %s: %s", e.status_code, e.message)
            raise AIError("AI 서버에 문제가 있어요. 잠시 뒤에 다시 해 주세요.") from None
        except anthropic.APIConnectionError:
            raise AIError("AI 서버에 연결하지 못했어요.") from None

        sources += [s for s in _sources(response.content) if s not in sources]
        if getattr(response, "container", None):
            container_id = response.container.id

        if response.stop_reason == "refusal":
            raise AIError(f"AI 가 {subject}에는 답하지 않았어요.")
        for block in response.content:
            if block.type == "tool_use" and block.name == tool["name"]:
                return dict(block.input), sources, response.model
        if response.stop_reason == "pause_turn":  # 서버 쪽 검색이 길어 잠깐 끊김 → 그대로 이어서
            messages.append({"role": "assistant", "content": response.content})
            continue
        if nudged:
            break
        # 글로만 답하고 끝났으면 한 번만 다시 부탁한다
        nudged = True
        messages.append({"role": "assistant", "content": response.content})
        messages.append({"role": "user", "content": f"조사한 내용을 {tool['name']} 도구로 저장해 줘."})
    raise AIError("AI 가 결과를 정리하지 못했어요. 다시 해 주세요.")
