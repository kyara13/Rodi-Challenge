#!/bin/bash
# Arranca Rodi Vision NATIVE iOS (Expo Go) + Backend FastAPI + Túneles Cloudflare SIN CABLE.
# Funciona tanto en la misma red Wi-Fi/Hotspot como en 5G / Wi-Fi universitaria aislada.

set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/google-cloud-sdk/bin:$PATH"
mkdir -p "$ROOT/out"

echo "================================================================"
echo "  🍎 RODI VISION — NATIVE iOS APP (Expo Go · Sin Cable)"
echo "================================================================"

# Asegurar que public/voice está disponible en web/dist para los audios de voz
if [[ ! -d "$ROOT/presentation/web/dist" ]]; then
  echo "• Preparando recursos estáticos de voz..."
  (cd "$ROOT/presentation/web" && npm run build >/dev/null)
fi

cleanup() {
  echo ""
  echo "Cerrando servidores de Rodi Vision..."
  [[ -n "${PID_API:-}" ]] && kill "$PID_API" 2>/dev/null || true
  [[ -n "${PID_CF_API:-}" ]] && kill "$PID_CF_API" 2>/dev/null || true
  [[ -n "${PID_CF_EXPO:-}" ]] && kill "$PID_CF_EXPO" 2>/dev/null || true
  [[ -n "${PID_EXPO:-}" ]] && kill "$PID_EXPO" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

lsof -ti :8000 -ti :8081 2>/dev/null | xargs kill -9 2>/dev/null || true

LAN_IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || echo "127.0.0.1")"

echo "1/3 · Iniciando Backend FastAPI (Gemini ADC + PostgreSQL) en :8000..."
python3 -m uvicorn presentation.api.main:app --host 0.0.0.0 --port 8000 >"$ROOT/out/backend.log" 2>&1 &
PID_API=$!

for _ in {1..25}; do
  curl -fsS http://127.0.0.1:8000/health >/dev/null 2>&1 && break
  sleep 0.3
done

API_URL="http://$LAN_IP:8000"
EXPO_TUNNEL_HTTPS=""

if command -v cloudflared >/dev/null 2>&1; then
  echo "2/3 · Creando túneles inalámbricos Cloudflare (5G / cualquier Wi-Fi)..."
  rm -f "$ROOT/out/cf-api.log" "$ROOT/out/cf-expo.log"
  cloudflared tunnel --url http://127.0.0.1:8000 --no-autoupdate >"$ROOT/out/cf-api.log" 2>&1 &
  PID_CF_API=$!
  cloudflared tunnel --url http://127.0.0.1:8081 --no-autoupdate >"$ROOT/out/cf-expo.log" 2>&1 &
  PID_CF_EXPO=$!

  for _ in {1..30}; do
    T_API="$(grep -oE 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' "$ROOT/out/cf-api.log" | head -n 1 || true)"
    T_EXP="$(grep -oE 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' "$ROOT/out/cf-expo.log" | head -n 1 || true)"
    if [[ -n "$T_API" && -n "$T_EXP" ]]; then
      API_URL="$T_API"
      EXPO_TUNNEL_HTTPS="$T_EXP"
      break
    fi
    sleep 0.5
  done
fi

echo "3/3 · Iniciando servidor nativo Expo Go (SDK 58)..."
echo ""
echo "================================================================"
echo "  📲 EN TU iPHONE (con 'Expo Go' descargado del App Store):"
if [[ -n "$EXPO_TUNNEL_HTTPS" ]]; then
  EXPS_URL="exps://${EXPO_TUNNEL_HTTPS#https://}"
  echo "  🌐 Enlace Universal (5G o cualquier Wi-Fi):  $EXPS_URL"
fi
echo "  📡 Misma Wi-Fi / Hotspot:                    exp://$LAN_IP:8081"
echo "  🔌 Backend API conectado a:                  $API_URL"
echo "================================================================"
echo ""

cd "$ROOT/presentation/ios"
if [[ -n "$EXPO_TUNNEL_HTTPS" ]]; then
  EXPO_PUBLIC_API_URL="$API_URL" EXPO_PACKAGER_PROXY_URL="$EXPO_TUNNEL_HTTPS" npx expo start --port 8081
else
  EXPO_PUBLIC_API_URL="$API_URL" npx expo start --lan --port 8081
fi
