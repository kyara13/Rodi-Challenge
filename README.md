# Rodi Vision 🔧📱

> Revisión de entrada al taller en menos de 3 minutos: el móvil lee el neumático, mide el dibujo, detecta los daños de la carrocería y genera el informe para el cliente.

Reto **Rodi Motor Services** · [HackEPS 2026](https://hackeps.dev/), Lleida, 28-29 nov 2026.

## Equipo

| Nombre | Rol |
|---|---|
| Kyara Gamarra | UI/UX y frontend |
| George-Cristian Muresan | TODO |
| Eric | TODO |
| Nico | TODO |

## Niveles del reto

| Nivel | Qué hace | Dónde está | Estado |
|---|---|---|---|
| 1 · Desxifra el codi | Texto del flanco → datos | `business/analyzers/sidewall_parser.py` | 🟡 |
| 2 · Llegeix el flanc | Foto del flanco → datos | `business/analyzers/sidewall_reader.py` | ⚪ |
| 3 · Quant dibuix queda? | Fotos de la banda → mm (int/centro/ext) | `business/analyzers/tread_measurer.py` | ⚪ |
| 4 · Informe per al client | Estado de las 4 ruedas + recomendaciones | `business/rules`, `presentation/web` | 🟡 |
| 5 · La volta de 360° | Vídeo → daños localizados + ficha | `business/analyzers/damage_detector.py` | ⚪ |

⚪ pendiente · 🟡 en curso · 🟢 hecho

## Arquitectura (3 capas)

```
presentation/   web/ (React PWA) · api/ (FastAPI)
business/       domain/ · analyzers/ · rules/ · services/ · ai/
persistence/    database.py · repositories/ · sql/
scripts/        evaluate.py  ← script de corrección para Rodi
docs/           arquitectura.md · contrato-json.md
```

Más detalle en [`docs/arquitectura.md`](docs/arquitectura.md). Formato de los JSON en [`docs/contrato-json.md`](docs/contrato-json.md).

## Puesta en marcha

### Backend

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate   ·   Mac/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env            # Windows: copy .env.example .env

# Base de datos (opción A: Docker)
docker compose up -d db
# (opción B: PostgreSQL local) → crear BD rodi_vision y ejecutar persistence/sql/schema.sql y seed.sql

uvicorn presentation.api.main:app --reload --host 0.0.0.0
# → http://localhost:8000/docs
```

### Frontend

```bash
cd presentation/web
npm install
cp .env.example .env.local      # VITE_USE_MOCKS=true para trabajar sin backend
npm run dev                     # → http://localhost:5173 (y desde el móvil: http://IP-del-portátil:5173)
```

> La cámara del móvil solo funciona con HTTPS o en localhost. Para probar en el móvil: desplegar en Vercel o usar un túnel (p. ej. `cloudflared tunnel --url http://localhost:5173`).

### Script de corrección

```bash
python -m scripts.evaluate sidewall-text "205/55 R16 91V DOT 3423"
python -m scripts.evaluate sidewall data/samples/flancos/ --out data/outputs/
python -m scripts.evaluate tread    data/samples/bandas/  --out data/outputs/
python -m scripts.evaluate video    data/samples/coche.mp4 --out data/outputs/
```

### Tests

```bash
pytest
```

## Servicios y tecnologías

- **Backend:** Python 3.12, FastAPI, Pydantic, OpenCV
- **IA:** TODO (modelo con visión usado + Ollama `qwen2.5vl` como respaldo offline)
- **BD:** PostgreSQL
- **Frontend:** React + TypeScript + Vite, Tailwind CSS, react-three-fiber (3D), i18next (ES · CA · PT · EN), PWA

## ⚠️ Datos de Rodi

Las fotos y vídeos de Rodi **no se pueden publicar ni reutilizar fuera de la HackEPS**. Van en `data/` (ignorada por git). Compartidlos por Drive, nunca en el repo.

## Flujo de git

- `main` siempre funciona. Cada uno en su rama: `git checkout -b feat/<cosa>`
- Commits pequeños, PR a `main`, `git pull origin main` antes de empezar algo nuevo.
