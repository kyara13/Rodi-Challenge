"""Vision-language model wrapper. Supports Google Cloud ADC (Vertex AI) and API keys:

VLM_PROVIDER=gemini   (default; auto-uses Google Cloud ADC / Vertex AI from setup_adc.sh, or GEMINI_API_KEY)
VLM_PROVIDER=openai   (OPENAI_API_KEY, OPENAI_BASE_URL optional, OPENAI_MODEL)  images only
"""
import base64
import configparser
import io
import json
import mimetypes
import os
from pathlib import Path
import time

from dotenv import load_dotenv
from PIL import Image, ImageOps
from pydantic import BaseModel

load_dotenv()

PROVIDER = os.getenv("VLM_PROVIDER", "gemini").lower()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.8-flash")
_PUBLIC_GEMINI_FALLBACKS = (
    "gemini-3.8-flash",
    "gemini-4-hydrogen",
    "gemini-3.7-flash",
    "gemini-3.5-flash",
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.0-flash",
)
# Tried in order when the main model is overloaded (503), retired (404) or rate-limited
GEMINI_FALLBACKS = [
    m.strip()
    for m in os.getenv("GEMINI_FALLBACKS", ",".join(_PUBLIC_GEMINI_FALLBACKS)).split(",")
    if m.strip()
]
for _pub_model in _PUBLIC_GEMINI_FALLBACKS:
    if _pub_model not in GEMINI_FALLBACKS:
        GEMINI_FALLBACKS.append(_pub_model)
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-4.1-mini")
MAX_SIDE = int(os.getenv("VLM_MAX_SIDE", "1400"))

_LAST_GOOD_MODEL: str | None = None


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


def _is_not_found(err: Exception | None) -> bool:
    if err is None:
        return False
    msg = str(err)
    return "404" in msg or "NOT_FOUND" in msg


def _is_transient(err: Exception | None) -> bool:
    if err is None or _is_not_found(err):
        return False
    msg = str(err)
    return any(code in msg for code in ("429", "RESOURCE_EXHAUSTED", "503", "UNAVAILABLE",
                                        "504", "DEADLINE_EXCEEDED", "timed out", "Timeout"))


def _gemini_generate(contents, schema, model: str | None = None, client=None):
    """Try `_LAST_GOOD_MODEL` (or explicit `model`), then `GEMINI_MODEL` and `GEMINI_FALLBACKS`."""
    global _LAST_GOOD_MODEL
    client = client or _gemini_client()
    last_err = None
    ordered = ([model] if model else []) + ([_LAST_GOOD_MODEL] if _LAST_GOOD_MODEL else []) + [GEMINI_MODEL] + list(GEMINI_FALLBACKS)
    models = list(dict.fromkeys(m for m in ordered if m))
    not_found: set[str] = set()
    for rnd in range(2):
        for candidate in models:
            if candidate in not_found:
                continue
            try:
                resp = client.models.generate_content(model=candidate, contents=contents, config=_gemini_config(schema))
                _LAST_GOOD_MODEL = candidate
                return resp.text or ""
            except Exception as e:
                last_err = e
                if not _switch_model(e):
                    raise
                if _is_not_found(e):
                    not_found.add(candidate)
                print(f"    {candidate} unavailable ({str(e)[:40]}...), trying next", flush=True)
        remaining = [m for m in models if m not in not_found]
        if rnd == 0 and remaining and _is_transient(last_err):
            wait = min(_rate_limit_wait(last_err) or 1.5, 2.0)
            print(f"    all models busy, waiting {wait:.1f}s...", flush=True)
            time.sleep(wait)
        else:
            break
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
_USING_VERTEX = False
_VERTEX_PROJECT: str | None = None
_VERTEX_LOCATION: str = "global"


def _discover_adc_project() -> str | None:
    """Resolve Google Cloud project ID from env, ADC quota_project_id, or gcloud config."""
    env_proj = (
        os.getenv("GOOGLE_CLOUD_PROJECT")
        or os.getenv("GCLOUD_PROJECT")
        or os.getenv("VERTEX_PROJECT")
        or ""
    ).strip()
    if env_proj:
        return env_proj

    try:
        import google.auth

        creds, default_proj = google.auth.default()
        quota_proj = getattr(creds, "quota_project_id", None)
        if quota_proj:
            return str(quota_proj).strip()
        if default_proj:
            return str(default_proj).strip()
    except Exception:
        pass

    gcloud_cfg = Path.home() / ".config" / "gcloud" / "configurations" / "config_default"
    if gcloud_cfg.is_file():
        try:
            cp = configparser.ConfigParser()
            cp.read(gcloud_cfg)
            cfg_proj = cp.get("core", "project", fallback="").strip()
            if cfg_proj:
                return cfg_proj
        except Exception:
            pass
    return None


def _build_gemini_client(timeout_s: int):
    from google import genai
    from google.genai import types

    timeout_ms = max(5, int(timeout_s)) * 1000
    http_opts = types.HttpOptions(timeout=timeout_ms)
    force_vertex = (os.getenv("GOOGLE_GENAI_USE_VERTEXAI") or "").strip().lower() in ("1", "true", "yes")
    key = (os.getenv("GEMINI_API_KEY") or "").strip()

    if key and not force_vertex:
        return genai.Client(api_key=key, http_options=http_opts), False, None, "global"

    project = _discover_adc_project()
    location = (os.getenv("GOOGLE_CLOUD_LOCATION") or "global").strip() or "global"
    if project:
        return (
            genai.Client(vertexai=True, project=project, location=location, http_options=http_opts),
            True,
            project,
            location,
        )

    raise VLMError(
        "No Gemini credentials configured: run setup_adc.sh (gcloud auth application-default login) or set GEMINI_API_KEY in .env"
    )


def _gemini_client():
    """One shared client: uses Google Cloud ADC (Vertex AI) or GEMINI_API_KEY."""
    global _CLIENT, _USING_VERTEX, _VERTEX_PROJECT, _VERTEX_LOCATION
    if _CLIENT is None:
        timeout_s = int(os.getenv("VLM_TIMEOUT_S", "35"))
        _CLIENT, _USING_VERTEX, _VERTEX_PROJECT, _VERTEX_LOCATION = _build_gemini_client(timeout_s)
    return _CLIENT


def _gemini_config(schema):
    from google.genai import types

    if schema is None:
        return types.GenerateContentConfig(temperature=0)
    return types.GenerateContentConfig(
        temperature=0, response_mime_type="application/json", response_schema=schema
    )


def ask_images(prompt: str, images: list, schema: type[BaseModel] | None = None, model: str | None = None,
               max_side: int | None = None):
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
            return _parse(_gemini_generate(parts + [prompt], schema, model), schema)
        except VLMError:
            raise
        except Exception as e:  # network, rate limit, bad JSON: retry
            last_err = e
            if _is_not_found(e):
                break
            wait = min(_rate_limit_wait(e) or 1.0, 2.0)
            if _rate_limit_wait(e):
                print(f"    rate limit, waiting {wait:.1f}s...", flush=True)
            time.sleep(wait)
    raise VLMError(f"VLM call failed: {last_err}")


def ask_video(prompt: str, video_path: str, schema: type[BaseModel] | None = None, timeout_s: int = 300,
              model: str | None = None):
    """Gemini only: sends the whole video (inline bytes on Vertex AI / ADC, Files API on Developer API)."""
    client = _gemini_client()
    if _USING_VERTEX:
        from google.genai import types

        mime = mimetypes.guess_type(str(video_path))[0] or "video/mp4"
        video_part = types.Part.from_bytes(data=Path(video_path).read_bytes(), mime_type=mime)
        vid_client, *_ = _build_gemini_client(timeout_s)
        last_err = None
        for _ in range(2):
            try:
                return _parse(_gemini_generate([video_part, prompt], schema, model, client=vid_client), schema)
            except Exception as e:
                last_err = e
                time.sleep(1)
        raise VLMError(f"VLM video call failed: {last_err}")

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
