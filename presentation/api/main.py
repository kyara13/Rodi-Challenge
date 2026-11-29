"""API REST (capa de presentación). Ejecutar desde la raíz:
    uvicorn presentation.api.main:app --reload --host 0.0.0.0
Docs interactivas: http://localhost:8000/docs
"""
import os
from pathlib import Path

from dotenv import load_dotenv

# Leer SIEMPRE el .env de la raíz del proyecto, se arranque uvicorn desde donde se arranque,
# y que mande sobre variables vacías que pudiera tener la terminal.
ENV_FILE = Path(__file__).resolve().parents[2] / ".env"
load_dotenv(ENV_FILE, override=True)

from fastapi import FastAPI  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import FileResponse  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402

from business.media import MEDIA_DIR, MEDIA_URL  # noqa: E402
from presentation.api.routers import analyze, inspections, vehicles  # noqa: E402
from rodi import vlm  # noqa: E402

app = FastAPI(title="Rodi Vision API", version="0.2.0")
WEB_DIST = Path(__file__).resolve().parents[1] / "web" / "dist"

# CORS abierto para que el móvil y el frontend puedan llamar durante la demo
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

app.include_router(analyze.router)
app.include_router(inspections.router)
app.include_router(vehicles.router)

# Fotos subidas, imágenes de control del nivel 3 y fotogramas de daños del nivel 5
MEDIA_DIR.mkdir(parents=True, exist_ok=True)
app.mount(MEDIA_URL, StaticFiles(directory=MEDIA_DIR), name="media")


@app.get("/health")
def health():
    """Para comprobar de un vistazo que el backend ve el .env o Google Cloud ADC (sin enseñar claves)."""
    has_key = bool((os.getenv("GEMINI_API_KEY") or "").strip())
    adc_proj = vlm._discover_adc_project()
    gemini_ready = has_key or bool(adc_proj)
    return {
        "status": "ok",
        "env_file": str(ENV_FILE),
        "env_file_found": ENV_FILE.exists(),
        "gemini_key_loaded": gemini_ready,
        "gemini_ready": gemini_ready,
        "gemini_auth": "api_key" if has_key else ("adc" if adc_proj else "none"),
        "gemini_model": vlm.GEMINI_MODEL,
        "database_configured": True,
        "email_configured": bool(os.getenv("RECEPTION_EMAIL") and os.getenv("SMTP_USER")),
        "webhook_configured": bool(os.getenv("REPORT_WEBHOOK_URL")),
    }


# Servir la PWA compilada para iPhone / navegador desde el mismo servidor (un solo puerto / túnel HTTPS)
if WEB_DIST.is_dir():
    assets_dir = WEB_DIST / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="web_assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_iphone_pwa(full_path: str):
        candidate = (WEB_DIST / full_path).resolve()
        if full_path and candidate.is_file() and WEB_DIST.resolve() in candidate.parents:
            return FileResponse(candidate)
        index_html = WEB_DIST / "index.html"
        return FileResponse(index_html)
