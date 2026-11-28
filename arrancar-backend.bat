@echo off
rem Arranca el backend (FastAPI) en http://localhost:8000 . Deja esta ventana abierta mientras uses la app.
rem Sin --reload: en Windows el modo recarga deja conexiones del movil colgadas. Si cambias el codigo, vuelve a hacer doble clic aqui.
cd /d "%~dp0"
title Rodi Vision - backend
echo Parando backends anteriores en el puerto 8000...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }; Get-CimInstance Win32_Process -Filter \"Name='python.exe'\" | Where-Object { $_.CommandLine -like '*uvicorn*presentation.api.main*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
timeout /t 2 >nul
set PYTHONUNBUFFERED=1
powershell -NoProfile -ExecutionPolicy Bypass -Command "& .\.venv\Scripts\python.exe -m uvicorn presentation.api.main:app --host 0.0.0.0 --port 8000 2>&1 | ForEach-Object { \"$_\" } | Tee-Object -FilePath backend.log"
echo.
echo El backend se ha parado. Mira backend.log para ver el error.
pause
