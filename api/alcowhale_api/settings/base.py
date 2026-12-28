"""술고래 API 공통 설정 (개발·테스트 기본값). 운영은 settings/product.py.

웹과 API 는 같은 주소(origin)를 쓴다: 모든 API 는 /api/ 아래에 있고, 웹(Next.js)이 /api 를 API 로 넘기거나
(docker compose) Ingress 가 /api 를 API 로 보낸다(쿠버네티스). 그래서 CORS 가 필요 없고 로그인 쿠키도 같은 사이트 쿠키다.
"""
import os
import sys
from datetime import timedelta
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent


def env_flag(name: str, default: bool = False) -> bool:
    v = os.environ.get(name, "").strip().lower()
    return default if not v else v in ("1", "true", "yes", "on")


def env_list(name: str) -> list[str]:
    return [v.strip() for v in os.environ.get(name, "").split(",") if v.strip()]


SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "django-insecure-dev-only-do-not-deploy")
DEBUG = env_flag("DJANGO_DEBUG", True)
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "testserver"]

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "apps.accounts",
    "apps.sso",
    "apps.groups",
    "apps.drinks",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "alcowhale_api.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

ASGI_APPLICATION = "alcowhale_api.asgi.application"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",
    }
}

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "ko-kr"
TIME_ZONE = "Asia/Seoul"  # "이번 달" 경계를 한국 시간으로
USE_I18N = True
USE_TZ = True

# 관리자 화면(/api/admin) 정적 파일. 웹과 주소를 나누므로 /api 아래에 둔다
STATIC_URL = "/api/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
APPEND_SLASH = False

# 사진 올리기 한도 (휴대폰 원본도 받는다. 웹은 올리기 전에 줄여서 보낸다)
DATA_UPLOAD_MAX_MEMORY_SIZE = 25 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 25 * 1024 * 1024

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework_simplejwt.authentication.JWTAuthentication",
        "rest_framework.authentication.SessionAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
        "rest_framework.renderers.BrowsableAPIRenderer",
    ],
    "DEFAULT_PARSER_CLASSES": [
        "rest_framework.parsers.JSONParser",
        "rest_framework.parsers.FormParser",
        "rest_framework.parsers.MultiPartParser",
    ],
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": "60/min",
        "user": "180/min",
        "login": "10/min",
        "photo": "60/min",
        # AI 분석은 돈이 드니 따로 센다
        "analysis": "20/hour",
        "recommend": "20/hour",
    },
    "DATETIME_FORMAT": "%Y-%m-%dT%H:%M:%S%z",
}

if len(sys.argv) > 1 and sys.argv[1] == "test":
    REST_FRAMEWORK["DEFAULT_THROTTLE_CLASSES"] = []
    REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"] = {k: "100000/min" for k in REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=20),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=30),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
}

# 로그인 유지 쿠키. 웹과 API 가 같은 주소라 Lax 로 충분하다. https 로 열면 Secure.
REFRESH_COOKIE_NAME = "alcowhale_refresh"
REFRESH_COOKIE_PATH = "/api/auth/"
REFRESH_COOKIE_SAMESITE = "Lax"
REFRESH_COOKIE_SECURE = env_flag("REFRESH_COOKIE_SECURE", False)

# 처음 한 명(관리자)은 화면에서 가입할 수 있다. 그 뒤로는 관리자가 만들거나 통합 로그인으로 들어온다.
ALLOW_SIGNUP = env_flag("ALLOW_SIGNUP", False)

# 프록시(웹의 /api 넘김, Ingress) 뒤에서 원래 주소를 믿는다. ALLOWED_HOSTS 가 호스트를 다시 거른다.
USE_X_FORWARDED_HOST = True
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
CSRF_TRUSTED_ORIGINS = env_list("CSRF_TRUSTED_ORIGINS")

# 공개 웹 주소 (통합 로그인이 돌아갈 곳). 비우면 요청 주소로
PUBLIC_WEB_ORIGIN = os.environ.get("PUBLIC_WEB_ORIGIN", "").rstrip("/")

# ---- 파일 (사진) ------------------------------------------------------------
# s3    : 바깥 S3 호환 버킷 (운영). S3_* 환경변수 — apps/files/storage.py
# local : 이 서버 폴더 (개발·테스트용)
STORAGE_BACKEND = os.environ.get("STORAGE_BACKEND", "local").strip().lower()
LOCAL_STORAGE_ROOT = Path(os.environ.get("LOCAL_STORAGE_ROOT") or BASE_DIR / "media")
S3_ENDPOINT_URL = os.environ.get("S3_ENDPOINT_URL", "").strip() or None
S3_PUBLIC_ENDPOINT_URL = os.environ.get("S3_PUBLIC_ENDPOINT_URL", "").strip() or None
S3_REGION = os.environ.get("S3_REGION", "").strip() or "us-east-1"
S3_BUCKET = os.environ.get("S3_BUCKET", "").strip()
S3_ACCESS_KEY_ID = os.environ.get("S3_ACCESS_KEY_ID", "").strip()
S3_SECRET_ACCESS_KEY = os.environ.get("S3_SECRET_ACCESS_KEY", "").strip()
S3_PREFIX = os.environ.get("S3_PREFIX", "alcowhale").strip().strip("/")
# 1(기본): 사진을 이 서버(/api/files/…)를 거쳐 준다 → 버킷을 바깥에 열지 않아도 된다
# 0: 버킷의 서명 주소(presigned)를 그대로 준다 (S3_PUBLIC_ENDPOINT_URL 이 휴대폰에서 닿아야 함)
STORAGE_PROXY = env_flag("STORAGE_PROXY", True)

# ---- AI 사진 분석 -----------------------------------------------------------
# anthropic     : Claude + 웹 검색 (권장)
# openai_compat : Ollama·LM Studio 같은 OpenAI 호환 서버의 비전 모델 (웹 검색 없음)
# none          : 끔 (손으로 입력)
AI_PROVIDER = os.environ.get("AI_PROVIDER", "none").strip().lower()
ANTHROPIC_MODEL = os.environ.get("ANTHROPIC_MODEL", "").strip() or "claude-opus-5-5"
# Claude 가 정책상 거절하면 서버가 다른 모델로 이어서 답하게 한다. off 로 끈다
ANTHROPIC_FALLBACKS = os.environ.get("ANTHROPIC_FALLBACKS", "default").strip().lower()
AI_EFFORT = os.environ.get("AI_EFFORT", "medium").strip().lower()
# 투게더 푸시 빌리기 (apps/sso/together.py): 캐비넷에 추가했다는 알림. 비우면 알림 없음
TOGETHER_NOTIFY_URL = os.environ.get("TOGETHER_NOTIFY_URL", "").strip()
TOGETHER_NOTIFY_KEY = os.environ.get("TOGETHER_NOTIFY_KEY", "").strip()
# 술장 병 모양을 웹 사진으로 찾기 (ddgs 이미지 검색 → 비전 모델). 테스트에서는 끈다
BOTTLE_LOOKUP = os.environ.get("BOTTLE_LOOKUP", "0" if "test" in sys.argv else "1").strip() not in ("0", "false", "off")
AI_WEB_SEARCH_MAX_USES = int(os.environ.get("AI_WEB_SEARCH_MAX_USES", "5"))
AI_TIMEOUT_SECONDS = float(os.environ.get("AI_TIMEOUT_SECONDS", "180"))
OPENAI_COMPAT_BASE_URL = os.environ.get("OPENAI_COMPAT_BASE_URL", "").strip().rstrip("/")
OPENAI_COMPAT_API_KEY = os.environ.get("OPENAI_COMPAT_API_KEY", "").strip()
OPENAI_COMPAT_MODEL = os.environ.get("OPENAI_COMPAT_MODEL", "").strip()

APP_VERSION = os.environ.get("APP_VERSION", "dev")
APP_RELEASED_AT = os.environ.get("APP_RELEASED_AT", "")

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"plain": {"format": "%(asctime)s %(levelname)s %(name)s: %(message)s"}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "plain"}},
    "root": {"handlers": ["console"], "level": "WARNING"},
    "loggers": {
        "django": {"handlers": ["console"], "level": "INFO", "propagate": False},
        "apps": {"handlers": ["console"], "level": "INFO", "propagate": False},
    },
}
