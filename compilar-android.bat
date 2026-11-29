@echo off
rem Compila la web, la copia al proyecto Android y abre Android Studio. Despues pulsa Run (flecha verde) y haz doble clic en conectar-movil.bat
cd /d "%~dp0presentation\web"
title Rodi Vision - compilar Android
call npm install --no-audit --no-fund
call npm run android
echo.
pause
