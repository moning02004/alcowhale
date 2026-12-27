"""올라온 사진을 다시 그려 저장한다: 방향 바로잡기, EXIF(위치 등) 지우기, webp 본 사진 + 작은 사진."""
import io
from dataclasses import dataclass

from PIL import Image, ImageOps, UnidentifiedImageError

Image.MAX_IMAGE_PIXELS = 80_000_000  # 압축 폭탄 막기 (8천만 화소까지)

FULL_EDGE = 1600   # 본 사진 긴 변 (AI 분석에도 이것을 보낸다 — Claude 권장 크기 근처)
THUMB_EDGE = 480


class BadImage(ValueError):
    pass


@dataclass
class Processed:
    full: bytes
    thumb: bytes
    width: int
    height: int


def _encode(img: Image.Image, edge: int, quality: int) -> bytes:
    copy = img.copy()
    copy.thumbnail((edge, edge), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    copy.save(out, "WEBP", quality=quality, method=4)
    return out.getvalue()


def process(data: bytes) -> Processed:
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as e:
        raise BadImage("사진을 읽지 못했어요. JPG·PNG·WEBP 사진을 올려 주세요.") from e
    img = ImageOps.exif_transpose(img)
    if img.mode not in ("RGB", "RGBA"):
        img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
    full = _encode(img, FULL_EDGE, 84)
    width, height = Image.open(io.BytesIO(full)).size
    return Processed(full=full, thumb=_encode(img, THUMB_EDGE, 78), width=width, height=height)
