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
| 1 · Desxifra el codi | Texto del flanco → medida, carga en kg, velocidad, DOT y edad | `rodi/level1.py` (tablas ETRTO) · `business/analyzers/sidewall_parser.py` | 🟢 |
| 2 · Llegeix el flanc | Foto del flanco → los mismos datos (modelo de visión + parser del nivel 1) | `rodi/level2.py` · `business/analyzers/sidewall_reader.py` | 🟢 |
| 3 · Quant dibuix queda? | Moneda de 1 € en la ranura → mm en interior, centro y exterior, con foto de control | `rodi/level3*.py` · `business/analyzers/tread_measurer.py` · [protocolo](docs/PROTOCOL.md) | 🟢 |
| 4 · Informe per al client | Estado de las 4 ruedas, causa del desgaste, km restantes y presupuesto con su porqué | `business/rules`, `business/services` · correo a recepción | 🟢 |
| 5 · La volta de 360° | Vídeo → daños con zona, gravedad, segundo y foto; en la salida, los NUEVOS | `rodi/level5.py` · `business/analyzers/damage_detector.py` | 🟢 |

El análisis (`rodi/`) es la versión fusionada del equipo (George, Nico, Eric). La app, la base de datos,
las reglas de presupuesto y el correo a recepción están en las capas `presentation/`, `business/` y `persistence/`.

**Flujo:** el mecánico escanea con el móvil (matrícula → 4 ruedas → resumen → vídeo 360° → enviar) y a
recepción le llega un correo con todo y el presupuesto. Ver [docs/automatizacion.md](docs/automatizacion.md).

### Script de corrección

```bash
python grade.py --level 1 --input transcriptions.txt --out out/l1
python grade.py --level 2 --input sidewall_photos/  --out out/l2
python grade.py --level 3 --input tread_photos/     --out out/l3
python grade.py --level 4 --input car.json          --out out/l4
python grade.py --level 5 --input videos-360/       --out out/l5
```

### Voz (ElevenLabs)

La app dice en voz alta la instrucción de cada foto, los mm de cada ranura ("cinco coma dos milímetros"),
el resultado del vídeo y "informe enviado": el mecánico trabaja con las manos sucias sin mirar la pantalla.
Las frases se generan **una vez** con ElevenLabs y van dentro de la app (`presentation/web/public/voice/`),
así que funcionan sin conexión y sin gastar créditos en la demo. Se apaga en Ajustes.

```bash
# .env: ELEVENLABS_API_KEY=...
python -m scripts.make_voice --dry-run          # cuántas frases y caracteres
python -m scripts.make_voice --langs es,ca,en   # genera los mp3 (unos 3.900 caracteres por idioma)
```

## Accesibilidad: control por voz (demo)

El mecánico suele tener las manos ocupadas o sucias. Como demo, en la **cámara del escaneo de ruedas** (flanco y las tres ranuras) la app escucha sola y entiende tres órdenes, en los cinco idiomas de la app:

| Orden | Qué hace |
|---|---|
| «foto» / «photo» | Hace la foto (igual que tocar el botón) |
| «repetir» / «répète» / «repeat» | Vuelve a la foto anterior para repetirla |
| «siguiente» / «suivant» / «next» | Salta al siguiente paso |

- Usa el reconocedor de voz nativo de Android con el plugin `@capgo/capacitor-speech-recognition`: sin API externa ni coste. La primera vez la app pide permiso de micrófono.
- Mientras la app dice sus instrucciones en voz alta, no escucha, para no oírse a sí misma.
- Se puede desactivar en *Ajustes → Idioma y accesibilidad → Control por voz en la cámara*. Los botones siguen funcionando igual.
- Código: `presentation/web/src/lib/voiceCommands.ts`.

### Limitaciones y mejoras futuras

- **Alcance:** por tiempo, el control por voz solo está en la cámara de ruedas. La idea a gran escala es un sistema de accesibilidad manos libres en toda la app: el mecánico solo sostiene el móvil y no tiene que tocar ningún botón (matrícula, vídeo de 360°, revisión y envío del informe).
- **Ruido del taller:** con compresores o pistolas de impacto cerca, el reconocedor puede no oír la orden. Mejoras previstas: cancelación de ruido, una palabra de activación («Rodi, foto»), un modelo de palabras clave en el propio móvil y la posibilidad de usar auriculares con micrófono.
- **Coche 3D:** hoy es un modelo genérico. La idea es usar la marca y el modelo que se leen con la matrícula para cargar el 3D de ese coche concreto, y servir los modelos desde el servidor (hoy `car.glb` va dentro de la app y pesa 8,6 MB).

## Arquitectura (3 capas)

```
presentation/   web/ (React PWA) · api/ (FastAPI)
business/       domain/ · analyzers/ · rules/ · services/ · ai/
persistence/    database.py · repositories/ · sql/
scripts/        evaluate.py  ← script de corrección para Rodi
docs/           arquitectura.md · contrato-json.md
```

Más detalle en [`docs/arquitectura.md`](docs/arquitectura.md).
El coche 3D del esquema de las ruedas: [`docs/modelo-3d.md`](docs/modelo-3d.md). Formato de los JSON en [`docs/contrato-json.md`](docs/contrato-json.md).

## Puesta en marcha

### Rápido (Windows, móvil por USB): `iniciar-todo.bat`

Un doble clic y deja la ventana abierta: arranca el backend, compila e instala la app en el móvil (sin abrir Android Studio),
comprueba que el backend ve el `.env`, crea el túnel USB (puerto 8000), abre la app y **vigila el cable**: si lo desconectas
y lo vuelves a conectar, se reconecta sola. La app, además, reintenta cargar los datos sola cuando vuelve la conexión.

### Backend

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate   ·   Mac/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env            # Windows: copy .env.example .env

# Base de datos (principal: Tiger Data, ver la sección siguiente)
python -m scripts.migrate --init   # crea esquema + demo + hypertable en la BD de DATABASE_URL
# (plan B sin internet: Docker) → docker compose up -d db  y  python -m scripts.migrate
# Rellenar GEMINI_API_KEY (niveles 2 y 5) y, para el correo, ver docs/automatizacion.md

uvicorn presentation.api.main:app --reload --host 0.0.0.0
# → http://localhost:8000/docs
```

### Tiger Data (historial del dibujo y predicción)

Cada ranura medida queda guardada con su fecha en `tread_readings`. Con **Tiger Data** (PostgreSQL + TimescaleDB)
esa tabla es una **hypertable** y el resumen diario `tire_daily` es un **continuous aggregate**. Con eso la app calcula
el ritmo de desgaste real de cada rueda y cuándo llegará a 3 mm y a 1,6 mm (`GET /vehicles/{plate}/wear`), y el inicio
muestra «El taller esta semana» con los clientes a los que avisar (`GET /vehicles/dashboard`).

1. Crear un servicio en [console.cloud.timescale.com](https://console.cloud.timescale.com) (región Europa) y copiar
   la URL de conexión de **Connect**.
2. Ponerla en el `.env` y preparar la base de datos (o doble clic en `preparar-tiger.bat`):

```bash
# .env → DATABASE_URL=postgres://tsdbadmin:...@xxxx.tsdb.cloud.timescale.com:3xxxx/tsdb?sslmode=require
python -m scripts.migrate --init      # esquema + migraciones + demo + hypertable (se puede repetir)
python -m scripts.migrate             # solo migraciones, en una BD que ya tenía el esquema
python -m scripts.copy_from_supabase  # opcional: copia las inspecciones guardadas antes en Supabase (SUPABASE_URL)
```

En PostgreSQL normal (Docker, local) todo funciona igual, con tablas normales en vez de hypertable. Si un neumático
sube más de 1 mm entre visitas se trata como nuevo y el ritmo empieza de cero; con menos de 30 días entre la
primera y la última visita no se calcula ritmo.

### Frontend

```bash
cd presentation/web
npm install
cp .env.example .env.local      # VITE_API_URL=http://IP-del-portátil:8000 para el móvil
npm run dev                     # → http://localhost:5173 (y desde el móvil: http://IP-del-portátil:5173)
```

> La cámara del móvil en el navegador solo funciona con HTTPS o en localhost. En la **app Android** (`npm run android`) sí funciona: allí `VITE_API_URL` debe ser la IP del portátil (misma wifi) y el backend arrancado con `--host 0.0.0.0`.

### Tests

```bash
pytest
```

## Servicios y tecnologías

- **Backend:** Python 3.12, FastAPI, Pydantic, OpenCV
- **IA:** Google Gemini (`GEMINI_MODEL`, con modelos de respaldo) para leer el flanco (nivel 2), el respaldo del nivel 3 y los daños del vídeo (nivel 5). Nivel 1, la medida con moneda del nivel 3 y el nivel 4 funcionan sin IA, en local
- **Automatización:** correo por SMTP y/o webhook de n8n
- **Voz:** ElevenLabs (`eleven_multilingual_v2`), frases pregeneradas con `scripts/make_voice.py`
- **BD:** **Tiger Data** (PostgreSQL en la nube con TimescaleDB: hypertable `tread_readings` + continuous aggregate `tire_daily`)
- **Frontend:** React + TypeScript + Vite, Tailwind CSS, react-three-fiber (3D), i18next (FR · ES · CA · PT · EN), PWA

## ⚠️ Datos de Rodi

Las fotos y vídeos de Rodi **no se pueden publicar ni reutilizar fuera de la HackEPS**. Van en `data/` (ignorada por git). Compartidlos por Drive, nunca en el repo.

## Flujo de git

- `main` siempre funciona. Cada uno en su rama: `git checkout -b feat/<cosa>`
- Commits pequeños, PR a `main`, `git pull origin main` antes de empezar algo nuevo.
