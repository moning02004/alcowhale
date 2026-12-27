"""OpenAI 호환 서버(Ollama·LM Studio·mlx_lm.server)로 사진 알아보기·추천. 웹 검색은 없어 모델이 아는 만큼만 채운다.

OPENAI_COMPAT_BASE_URL (예: Ollama 는 http://mac-studio.local:11434/v1), OPENAI_COMPAT_API_KEY (Ollama 는 비움),
OPENAI_COMPAT_MODEL (사진 알아보기도 쓰려면 비전 모델, 예: gemma3:27b · qwen2.5vl:32b)
"""
import base64
import json
import re

import requests
from django.conf import settings

from apps.ai.errors import AIError
from apps.ai.schema import DRINK_SCHEMA, INSTRUCTIONS, RECOMMEND_INSTRUCTIONS, RECOMMEND_SCHEMA


def _json_prompt(instructions: str, tool: str, schema: dict) -> str:
    return instructions.replace("웹 검색으로", "알고 있는 지식으로").replace(
        f"결과는 반드시 {tool} 도구 한 번으로 저장한다. 글로 따로 답하지 않는다.",
        "결과는 아래 JSON 스키마에 맞는 JSON 객체 하나로만 답한다.") + "\nJSON 스키마:\n" + json.dumps(
        schema, ensure_ascii=False)


PROMPT = _json_prompt(INSTRUCTIONS, "record_drink", DRINK_SCHEMA)
RECOMMEND_PROMPT = _json_prompt(RECOMMEND_INSTRUCTIONS, "recommend_drinks", RECOMMEND_SCHEMA)


def _chat(system: str, user_content) -> tuple[dict, str]:
    """(JSON 답, 모델). 생각하는 모델의 <think>…</think> 같은 앞뒤 글은 걷어 낸다"""
    base, model = settings.OPENAI_COMPAT_BASE_URL, settings.OPENAI_COMPAT_MODEL
    if not base or not model:
        raise AIError("로컬 AI 주소·모델이 설정되지 않았어요 (OPENAI_COMPAT_*).")
    body = {
        "model": model,
        "response_format": {"type": "json_object"},
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user_content}],
    }
    headers = {"Authorization": f"Bearer {settings.OPENAI_COMPAT_API_KEY}"} if settings.OPENAI_COMPAT_API_KEY else {}
    try:
        r = requests.post(f"{base}/chat/completions", json=body, headers=headers, timeout=settings.AI_TIMEOUT_SECONDS)
        r.raise_for_status()
        text = r.json()["choices"][0]["message"]["content"] or ""
    except requests.Timeout:
        raise AIError("로컬 AI 가 너무 오래 걸려요. 잠시 뒤에 다시 해 주세요.") from None
    except (requests.RequestException, KeyError, IndexError, ValueError):
        raise AIError("로컬 AI 서버에 연결하지 못했어요.") from None
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S)
    m = re.search(r"\{.*\}", text, re.S)
    try:
        data = json.loads(m.group(0) if m else text)
    except ValueError:
        raise AIError("AI 답을 읽지 못했어요. 다시 해 주세요.") from None
    if not isinstance(data, dict):
        raise AIError("AI 답을 읽지 못했어요. 다시 해 주세요.")
    return data, model


def analyze(image: bytes, media_type: str) -> tuple[dict, list[dict], str]:
    data_url = f"data:{media_type};base64,{base64.standard_b64encode(image).decode()}"
    data, model = _chat(PROMPT, [
        {"type": "image_url", "image_url": {"url": data_url}},
        {"type": "text", "text": "이 술이 무엇인지 알아봐 줘."},
    ])
    return data, [], model


def read_bottle(images: list[bytes], name: str) -> tuple[dict, str]:
    """웹에서 찾은 병 사진들 → (병 모양·색, 모델)"""
    from apps.drinks import bottle
    prompt = bottle.INSTRUCTIONS.format(name=name).replace(
        "결과는 반드시 record_bottle 도구 한 번으로 저장한다. 글로 따로 답하지 않는다.",
        "결과는 아래 JSON 스키마에 맞는 JSON 객체 하나로만 답한다.") + "\nJSON 스키마:\n" + json.dumps(bottle.SCHEMA, ensure_ascii=False)
    content = [{"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + base64.standard_b64encode(b).decode()}}
               for b in images]
    return _chat(prompt, [*content, {"type": "text", "text": f"'{name}' 의 병을 골라 줘."}])


def recommend(context: str) -> tuple[dict, list[dict], str]:
    data, model = _chat(RECOMMEND_PROMPT, context)
    return data, [], model


def check() -> str:
    """서버에 닿는지, 모델이 있는지 (/v1/models). check_external 이 부른다"""
    base, model = settings.OPENAI_COMPAT_BASE_URL, settings.OPENAI_COMPAT_MODEL
    if not base or not model:
        raise AIError("OPENAI_COMPAT_BASE_URL·OPENAI_COMPAT_MODEL 을 채워 주세요.")
    headers = {"Authorization": f"Bearer {settings.OPENAI_COMPAT_API_KEY}"} if settings.OPENAI_COMPAT_API_KEY else {}
    try:
        r = requests.get(f"{base}/models", headers=headers, timeout=10)
        r.raise_for_status()
        names = [m.get("id", "") for m in r.json().get("data", [])]
    except (requests.RequestException, ValueError, AttributeError) as e:
        raise AIError(f"{base} 에 닿지 않아요 ({e.__class__.__name__}). 주소와 OLLAMA_HOST=0.0.0.0 을 확인하세요.") from None
    if names and model not in names and f"{model}:latest" not in names:
        raise AIError(f"{base} 에 모델 {model} 이 없어요. 있는 모델: {', '.join(names[:10])}")
    return f"openai_compat {base} · {model}"
