"""술 사진 AI 분석·추천. AI_PROVIDER 로 고른다: anthropic(Claude + 웹 검색) | openai_compat(Ollama 같은 로컬 모델) | none"""
from django.conf import settings

from apps.ai.errors import AIError
from apps.ai.schema import clean, clean_recommendation


def enabled() -> bool:
    return settings.AI_PROVIDER in ("anthropic", "openai_compat")


def provider_label() -> str:
    return {"anthropic": "Claude", "openai_compat": "로컬 AI"}.get(settings.AI_PROVIDER, "")


def _provider():
    if settings.AI_PROVIDER == "anthropic":
        from apps.ai import anthropic_provider as provider
    elif settings.AI_PROVIDER == "openai_compat":
        from apps.ai import openai_compat as provider
    else:
        raise AIError("AI 가 꺼져 있어요.")
    return provider


def analyze(image: bytes, media_type: str = "image/webp") -> tuple[dict, str]:
    """사진 → (다듬은 술 정보, 답한 모델). 실패하면 AIError"""
    raw, sources, model = _provider().analyze(image, media_type)
    return clean(raw, sources), model


def recommend(context: str, picked_names: list[str]) -> tuple[dict, str]:
    """고른 술·취향 설명 → ({summary, picks}, 답한 모델). 실패하면 AIError"""
    raw, sources, model = _provider().recommend(context)
    result = clean_recommendation(raw, picked_names, sources)
    if not result["picks"]:
        raise AIError("AI 가 추천을 고르지 못했어요. 다시 해 주세요.")
    return result, model


def read_bottle(images: list[bytes], name: str) -> dict:
    """웹에서 찾은 병 사진들 → 다듬은 병 모양·색 ({} = 못 고름). 실패하면 AIError"""
    from apps.drinks import bottle
    raw, _model = _provider().read_bottle(images, name)
    return bottle.clean(raw)


def openai_compat_check() -> str:
    from apps.ai import openai_compat
    return openai_compat.check()


__all__ = ["AIError", "analyze", "enabled", "openai_compat_check", "provider_label", "read_bottle", "recommend"]
