@echo off
rem Prepara la base de datos de Tiger Data del .env: tablas, demo, hypertable y resumen diario.
rem Si en el .env hay SUPABASE_URL, copia tambien las inspecciones guardadas antes en Supabase.
cd /d "%~dp0"
title Rodi Vision - preparar Tiger Data
.venv\Scripts\python.exe -m scripts.migrate --init
if errorlevel 1 goto fin
findstr /r /c:"^SUPABASE_URL=..*" .env >nul && .venv\Scripts\python.exe -m scripts.copy_from_supabase
:fin
echo.
pause
