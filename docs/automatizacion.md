# Correo automático a recepción

Cuando el mecánico pulsa **"Enviar reporte a recepción"**, la app llama a `POST /inspections`.
El backend guarda la revisión en Tiger Data (PostgreSQL) y después envía el reporte (`business/services/report_service.py`).

```
Móvil del mecánico ──► FastAPI ──► Tiger Data (inspections, tires, damages, quote_lines)
                          │
                          ├──► SMTP ─────────────► correo a recepción
                          └──► webhook n8n/Make ─► flujo visual ─► correo (y lo que queráis: Slack, Sheets...)
```

El correo lleva: matrícula y coche, quién lo escaneó y en cuánto tiempo, profundidad de las 4 ruedas
con su estado, causa del desgaste, presupuesto con **el porqué de cada línea**, daños del vídeo 360°
con foto (y los **NUEVOS** si es una salida), la nota del mecánico y un botón para mandar el presupuesto
al cliente por WhatsApp.

Para verlo sin enviar nada: `GET /inspections/{id}/email` en el navegador, o `POST /inspections/email-preview`
desde `/docs`.

## Opción A · Gmail (5 minutos)

1. En la cuenta de Gmail que enviará los correos: *Gestionar tu cuenta de Google → Seguridad →
   Verificación en dos pasos* (activarla) → *Contraseñas de aplicaciones* → crear una ("Rodi Vision").
2. En `.env`:
   ```
   RECEPTION_EMAIL=correo-de-recepcion@ejemplo.com
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_USER=la-cuenta@gmail.com
   SMTP_PASSWORD=la-contraseña-de-aplicación-de-16-letras
   PUBLIC_BASE_URL=http://IP-DEL-PORTÁTIL:8000
   ```
3. Reiniciar `uvicorn`. En la pantalla final de la app sale "Correo: enviado a ...".

`PUBLIC_BASE_URL` hace que las fotos de los daños se vean en el correo (tienen que poder cargarse
desde donde se abre el correo: misma wifi en la demo).

## Opción B · n8n (lo más vistoso para la demo)

Se ve el flujo en pantalla y cómo se ilumina cada paso al pulsar "Enviar".

1. Arrancar n8n: `npx n8n` (o `docker run -it --rm -p 5678:5678 n8nio/n8n`) y abrir http://localhost:5678.
2. Nuevo workflow con 3 nodos:
   - **Webhook** · método `POST` · path `rodi-report`. Copiar la *Production URL*.
   - **Send Email** (o **Gmail**): *To* = `{{ $json.body.to }}` (o el correo de recepción),
     *Subject* = `{{ $json.body.subject }}`, *Email format* = HTML, *HTML* = `{{ $json.body.html }}`.
   - (Opcional) **Google Sheets / Slack**: una fila o un aviso por coche con `{{ $json.body.inspection.plate }}`.
3. Activar el workflow y poner en `.env`: `REPORT_WEBHOOK_URL=http://localhost:5678/webhook/rodi-report`.

El webhook recibe este JSON:

| Campo | Qué es |
|---|---|
| `subject` | "1256MNP · Renault Clio · 2 ruedas a cambiar · alineación · 1 daño en carrocería" |
| `html` | el correo completo, listo para enviar |
| `customer_text` | el mensaje para el cliente (con el porqué y el total) |
| `whatsapp_link` | `https://wa.me/34...?text=...` con ese mensaje |
| `to` | `RECEPTION_EMAIL` |
| `inspection` | la inspección entera (ruedas, daños, presupuesto) por si queréis usar más campos |

Se pueden activar las dos opciones a la vez: el correo sale por SMTP y n8n hace lo demás.

## Para la demo

1. Portátil: `uvicorn` + n8n abiertos, con el workflow a la vista.
2. Móvil: escanear el coche y pulsar "Enviar reporte a recepción".
3. Se ilumina el flujo de n8n y llega el correo a la bandeja de recepción (otra pestaña).
