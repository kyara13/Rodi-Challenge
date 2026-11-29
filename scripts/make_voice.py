"""Generate the app's voice clips once with ElevenLabs (text to speech).

The app plays these mp3 files during the scan so the mechanic doesn't have to look at the
screen: the instruction for each photo, each measurement ("cinco coma dos milímetros"),
the video result and "report sent". Clips are generated once and shipped with the app,
so the demo works offline and uses no ElevenLabs credits.

Usage, from the repo root with the .venv active:
    python -m scripts.make_voice                 # Spanish
    python -m scripts.make_voice --langs es,ca,en
    python -m scripts.make_voice --dry-run       # list the clips and the characters they cost

Needs ELEVENLABS_API_KEY in .env (ELEVENLABS_VOICE_ID and ELEVENLABS_MODEL are optional).
Clips that already exist are skipped, so a failed run can simply be started again.
"""
import argparse
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "presentation" / "web" / "public" / "voice"
API = "https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_44100_128"
DEFAULT_VOICE = "JBFqnCBsd6RMkjVDRZzb"  # a default ElevenLabs voice; any voice id from your account works
DEFAULT_MODEL = "eleven_multilingual_v2"  # speaks Spanish, Catalan and English

NUMBERS = {
    "es": ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez",
           "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve", "veinte"],
    "ca": ["zero", "un", "dos", "tres", "quatre", "cinc", "sis", "set", "vuit", "nou", "deu",
           "onze", "dotze", "tretze", "catorze", "quinze", "setze", "disset", "divuit", "dinou", "vint"],
    "en": ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
           "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"],
}
WORDS = {
    "es": {"point": "coma", "mm": "milímetros", "damages": "daños encontrados"},
    "ca": {"point": "coma", "mm": "mil·límetres", "damages": "danys trobats"},
    "en": {"point": "point", "mm": "millimetres", "damages": "damages found"},
}

PHRASES = {
    "es": {
        "step_sidewall": "Foto del flanco. Encuadra el texto con la medida del neumático.",
        "step_inner": "Ranura interior. Moneda de un euro de pie dentro de la ranura, y el móvil de lado, a la altura de la banda.",
        "step_center": "Ranura central. Moneda dentro de la ranura, móvil a la altura de la banda.",
        "step_outer": "Ranura exterior. Moneda dentro de la ranura, móvil a la altura de la banda.",
        "sidewall_ok": "Flanco leído.",
        "sidewall_bad": "El flanco no se lee bien. Repite la foto o escribe el código.",
        "coin_missing": "No veo la moneda. Repite la foto.",
        "coin_retake": "Se ve la moneda entera. Haz la foto de lado, a la altura de la banda.",
        "check": "Revísala.",
        "below_legal": "Por debajo del mínimo legal.",
        "tire_done": "Rueda terminada.",
        "next_FL": "Siguiente: delantera izquierda.",
        "next_FR": "Siguiente: delantera derecha.",
        "next_RL": "Siguiente: trasera izquierda.",
        "next_RR": "Siguiente: trasera derecha.",
        "all_tires_done": "Las cuatro ruedas, listas.",
        "video_start": "Graba una vuelta completa al coche, despacio y a la misma altura.",
        "video_busy": "Analizando el vídeo. Tarda uno o dos minutos.",
        "no_damages": "No se han encontrado daños.",
        "damage_one": "Un daño encontrado.",
        "video_error": "No se ha podido analizar el vídeo.",
        "sent": "Informe enviado a recepción.",
        "error": "Algo ha fallado. Inténtalo otra vez.",
    },
    "ca": {
        "step_sidewall": "Foto del flanc. Enquadra el text amb la mida del pneumàtic.",
        "step_inner": "Solc interior. Moneda d'un euro dreta dins del solc, i el mòbil de costat, a l'alçada de la banda.",
        "step_center": "Solc central. Moneda dins del solc, mòbil a l'alçada de la banda.",
        "step_outer": "Solc exterior. Moneda dins del solc, mòbil a l'alçada de la banda.",
        "sidewall_ok": "Flanc llegit.",
        "sidewall_bad": "El flanc no es llegeix bé. Repeteix la foto o escriu el codi.",
        "coin_missing": "No veig la moneda. Repeteix la foto.",
        "coin_retake": "Es veu la moneda sencera. Fes la foto de costat, a l'alçada de la banda.",
        "check": "Revisa-la.",
        "below_legal": "Per sota del mínim legal.",
        "tire_done": "Roda acabada.",
        "next_FL": "Següent: davantera esquerra.",
        "next_FR": "Següent: davantera dreta.",
        "next_RL": "Següent: posterior esquerra.",
        "next_RR": "Següent: posterior dreta.",
        "all_tires_done": "Les quatre rodes, llestes.",
        "video_start": "Grava una volta sencera al cotxe, a poc a poc i a la mateixa alçada.",
        "video_busy": "Analitzant el vídeo. Triga un o dos minuts.",
        "no_damages": "No s'han trobat danys.",
        "damage_one": "Un dany trobat.",
        "video_error": "No s'ha pogut analitzar el vídeo.",
        "sent": "Informe enviat a recepció.",
        "error": "Alguna cosa ha fallat. Torna-ho a provar.",
    },
    "en": {
        "step_sidewall": "Sidewall photo. Frame the text with the tyre size.",
        "step_inner": "Inner groove. One euro coin standing in the groove, and the phone from the side, level with the tread.",
        "step_center": "Centre groove. Coin in the groove, phone level with the tread.",
        "step_outer": "Outer groove. Coin in the groove, phone level with the tread.",
        "sidewall_ok": "Sidewall read.",
        "sidewall_bad": "The sidewall can't be read. Retake the photo or type the code.",
        "coin_missing": "I can't see the coin. Retake the photo.",
        "coin_retake": "The whole coin is visible. Take the photo from the side, level with the tread.",
        "check": "Please check it.",
        "below_legal": "Below the legal minimum.",
        "tire_done": "Wheel done.",
        "next_FL": "Next: front left.",
        "next_FR": "Next: front right.",
        "next_RL": "Next: rear left.",
        "next_RR": "Next: rear right.",
        "all_tires_done": "All four wheels done.",
        "video_start": "Record one full walk around the car, slowly and at the same height.",
        "video_busy": "Analysing the video. It takes one or two minutes.",
        "no_damages": "No damage found.",
        "damage_one": "One damage found.",
        "video_error": "The video couldn't be analysed.",
        "sent": "Report sent to reception.",
        "error": "Something went wrong. Please try again.",
    },
}


def depth_text(lang: str, tenths: int) -> str:
    """53 -> 'cinco coma tres milímetros'; 50 -> 'cinco milímetros'."""
    n, w = NUMBERS[lang], WORDS[lang]
    whole, dec = divmod(tenths, 10)
    return f"{n[whole]} {w['point']} {n[dec]} {w['mm']}" if dec else f"{n[whole]} {w['mm']}"


def clips(lang: str) -> dict[str, str]:
    """Every clip the app can play: key -> text."""
    out = dict(PHRASES[lang])
    out.update({f"depth_{t}": depth_text(lang, t) for t in range(0, 101)})        # 0,0 to 10,0 mm
    out.update({f"damages_{k}": f"{NUMBERS[lang][k].capitalize()} {WORDS[lang]['damages']}." for k in range(2, 21)})
    return out


def synthesize(text: str, key: str, voice: str, model: str) -> bytes:
    body = json.dumps({"text": text, "model_id": model}).encode("utf-8")
    req = urllib.request.Request(API.format(voice=voice), data=body, method="POST",
                                 headers={"xi-api-key": key, "Content-Type": "application/json", "Accept": "audio/mpeg"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")[:200]
            if e.code == 429 and attempt < 3:  # rate limit: wait and retry
                time.sleep(5 * (attempt + 1))
                continue
            raise SystemExit(f"ElevenLabs error {e.code}: {detail}")
    raise SystemExit("ElevenLabs: too many retries")


def main() -> None:
    ap = argparse.ArgumentParser(description="Generate the app's voice clips with ElevenLabs")
    ap.add_argument("--langs", default="es", help="comma separated: es,ca,en")
    ap.add_argument("--dry-run", action="store_true", help="only list the clips and count characters")
    a = ap.parse_args()
    load_dotenv(ROOT / ".env")
    key = os.getenv("ELEVENLABS_API_KEY", "")
    voice = os.getenv("ELEVENLABS_VOICE_ID") or DEFAULT_VOICE
    model = os.getenv("ELEVENLABS_MODEL") or DEFAULT_MODEL
    langs = [x.strip() for x in a.langs.split(",") if x.strip()]
    for lang in langs:
        if lang not in PHRASES:
            raise SystemExit(f"Unknown language {lang}. Available: {', '.join(PHRASES)}")
        folder = OUT / lang
        todo = {k: v for k, v in clips(lang).items() if not (folder / f"{k}.mp3").exists()}
        chars = sum(len(v) for v in todo.values())
        print(f"{lang}: {len(todo)} clips to generate ({chars} characters)")
        if a.dry_run:
            continue
        if not key:
            raise SystemExit("Missing ELEVENLABS_API_KEY in .env")
        folder.mkdir(parents=True, exist_ok=True)
        for i, (k, text) in enumerate(todo.items(), 1):
            (folder / f"{k}.mp3").write_bytes(synthesize(text, key, voice, model))
            print(f"  [{i}/{len(todo)}] {k}: {text}")
        (folder / "manifest.json").write_text(json.dumps(sorted(clips(lang)), ensure_ascii=False), encoding="utf-8")
    print("Done. The clips are in presentation/web/public/voice/<lang>/")


if __name__ == "__main__":
    main()
