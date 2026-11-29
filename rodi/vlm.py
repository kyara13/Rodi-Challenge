"""Vision-language model wrapper. Provider chosen in .env:

VLM_PROVIDER=gemini   (default; GEMINI_API_KEY, GEMINI_MODEL)  images + whole videos
VLM_PROVIDER=openai   (OPENAI_API_KEY, OPENAI_BASE_URL optional, OPENAI_MODEL)  images only
"""
import base64
import io
import json
import os
import time

from dotenv import load_dotenv
from PIL import Image, ImageOps
from pydantic import BaseModel

load_dotenv()

PROVIDER = os.getenv("VLM_PROVIDER", "gemini").lower()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
# Tried in order when the main model is overloaded (503), retired (404) or rate-limited
GEMINI_FALLBACKS = [m.strip() for m in os.getenv("GEMINI_FALLBACKS", "gemini-3.1-flash-lite,gemini-3.8-flash,gemini-3.5-flash,gemini-4-hydrogen").split(",") if m.strip()]
# Strong model for the hard reads (sidewall lettering, AI depth estimate). Plates stay on GEMINI_MODEL (fast).
GEMINI_MODEL_STRONG = os.getenv("GEMINI_MODEL_STRONG", "gemini-4-argon")
GEMINI_STRONG_FALLBACKS = [m.strip() for m in os.getenv(
    "GEMINI_STRONG_FALLBACKS", "gemini-3.1-pro-preview,gemini-3.8-flash").split(",") if m.strip()]
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-4.1-mini")
MAX_SIDE = int(os.getenv("VLM_MAX_SIDE", "1400"))


class VLMError(RuntimeError):
    pass


def load_image(path_or_img, max_side: int = MAX_SIDE) -> Image.Image:
    img = path_or_img if isinstance(path_or_img, Image.Image) else Image.open(path_or_img)
    img = ImageOps.exif_transpose(img).convert("RGB")
    img.thumbnail((max_side, max_side))
    return img


def jpeg_bytes(img: Image.Image, quality: int = 85) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=quality)
    return buf.getvalue()


def _rate_limit_wait(err: Exception) -> float | None:
    """Seconds to wait if the error is a 429 rate limit (free tier), else None."""
    msg = str(err)
    if "429" not in msg and "RESOURCE_EXHAUSTED" not in msg:
        return None
    import re

    m = re.search(r"retry in ([0-9.]+)s", msg) or re.search(r"retryDelay': '([0-9.]+)s", msg)
    return min(float(m.group(1)) + 1, 70) if m else 30


def _switch_model(err: Exception) -> bool:
    """Busy, retired or rate-limited model: worth trying the next one."""
    msg = str(err)
    return any(code in msg for code in ("503", "UNAVAILABLE", "504", "DEADLINE_EXCEEDED", "404", "NOT_FOUND",
                                        "429", "RESOURCE_EXHAUSTED", "timed out", "Timeout"))


def _gemini_generate(contents, schema, model: str | None = None, strong: bool = False):
    """Try the main model (or `model`), then the fallbacks. A busy model is skipped instead of waited on.
    strong=True starts with GEMINI_MODEL_STRONG and its fallbacks before the normal ones."""
    client = _gemini_client()
    last_err = None
    first = model or (GEMINI_MODEL_STRONG if strong else GEMINI_MODEL)
    chain = (GEMINI_STRONG_FALLBACKS if strong else []) + GEMINI_FALLBACKS
    models = [first] + [m for m in dict.fromkeys(chain) if m != first]
    for rnd in range(2):
        for model in models:
            try:
                resp = client.models.generate_content(model=model, contents=contents, config=_gemini_config(schema))
                return resp.text or ""
            except Exception as e:
                last_err = e
                if not _switch_model(e):
                    raise
                print(f"    {model} unavailable ({str(e)[:40]}...), trying next", flush=True)
        if rnd == 0:
            wait = _rate_limit_wait(last_err) or 10
            print(f"    all models busy, waiting {wait:.0f}s...", flush=True)
            time.sleep(wait)
    raise VLMError(f"all models unavailable: {last_err}")


def _parse(text: str, schema: type[BaseModel] | None):
    if schema is None:
        return text
    text = text.strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[1].rsplit("```", 1)[0]
    data = json.loads(text)
    return schema.model_validate(data).model_dump()


_CLIENT = None


def _gemini_client():
    """One shared client: a client that gets garbage-collected closes its connection."""
    global _CLIENT
    if _CLIENT is None:
        from google import genai

        key = (os.getenv("GEMINI_API_KEY") or "").strip()
        if not key or key in {"PASTE_KEY_HERE", "YOUR_GEMINI_KEY", "YOUR_API_KEY"}:
            raise VLMError("GEMINI_API_KEY not set (put your real AIza... key in .env)")
        from google.genai import types

        timeout_ms = int(os.getenv("VLM_TIMEOUT_S", "150")) * 1000
        _CLIENT = genai.Client(api_key=key, http_options=types.HttpOptions(timeout=timeout_ms))
    return _CLIENT


def _gemini_config(schema):
    from google.genai import types

    if schema is None:
        return types.GenerateContentConfig(temperature=0)
    return types.GenerateContentConfig(
        temperature=0, response_mime_type="application/json", response_schema=schema
    )


def ask_images(prompt: str, images: list, schema: type[BaseModel] | None = None, model: str | None = None,
               max_side: int | None = None, strong: bool = False):
    """images: file paths or PIL images. Returns a dict when schema is given, else text.
    model: use this Gemini model first (default GEMINI_MODEL). max_side: image size sent (default VLM_MAX_SIDE)."""
    pil = [load_image(i, max_side or MAX_SIDE) for i in images]
    last_err = None
    for _ in range(2):
        try:
            if PROVIDER == "openai":
                from openai import OpenAI

                client = OpenAI(base_url=os.getenv("OPENAI_BASE_URL") or None)
                content = [{"type": "text", "text": prompt}]
                for im in pil:
                    b64 = base64.b64encode(jpeg_bytes(im)).decode()
                    content.append({"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}})
                if schema is not None:
                    content[0]["text"] += "\n\nReply ONLY with JSON matching this schema:\n" + json.dumps(schema.model_json_schema())
                resp = client.chat.completions.create(
                    model=OPENAI_MODEL,
                    messages=[{"role": "user", "content": content}],
                    temperature=0,
                    response_format={"type": "json_object"} if schema is not None else None,
                )
                return _parse(resp.choices[0].message.content or "", schema)
            from google.genai import types

            parts = [types.Part.from_bytes(data=jpeg_bytes(im), mime_type="image/jpeg") for im in pil]
            return _parse(_gemini_generate(parts + [prompt], schema, model, strong), schema)
        except VLMError:
            raise
        except Exception as e:  # network, rate limit, bad JSON: retry
            if "API_KEY_INVALID" in str(e) or "API key not valid" in str(e):
                raise VLMError("Invalid GEMINI_API_KEY in .env (replace with a valid AIza... key)") from e
            last_err = e
            wait = _rate_limit_wait(e)
            if wait:
                print(f"    rate limit, waiting {wait:.0f}s...", flush=True)
            time.sleep(wait or 1)
    raise VLMError(f"VLM call failed: {last_err}")


def ask_video(prompt: str, video_path: str, schema: type[BaseModel] | None = None, timeout_s: int = 300,
              model: str | None = None):
    """Gemini only: uploads the whole video so the model can reason over time."""
    client = _gemini_client()
    f = client.files.upload(file=video_path)
    start = time.time()
    while getattr(f.state, "name", str(f.state)) == "PROCESSING":
        if time.time() - start > timeout_s:
            raise VLMError("video processing timed out")
        time.sleep(2)
        f = client.files.get(name=f.name)
    if getattr(f.state, "name", str(f.state)) != "ACTIVE":
        raise VLMError(f"video upload failed: {f.state}")
    last_err = None
    for _ in range(2):
        try:
            return _parse(_gemini_generate([f, prompt], schema, model), schema)
        except Exception as e:
            last_err = e
            time.sleep(1)
    raise VLMError(f"VLM video call failed: {last_err}")
