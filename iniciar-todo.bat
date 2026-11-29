@echo off
rem ===================================================================================
rem  Rodi Vision - TODO EN UNO. Un solo doble clic:
rem    1. arranca el backend en otra ventana
rem    2. compila la app y la instala en el movil conectado por USB, sin Android Studio
rem    3. comprueba que el backend responde y ve el .env
rem    4. crea el tunel USB movil-portatil, puerto 8000, y abre la app
rem    5. se queda VIGILANDO: si desconectas y reconectas el cable, rehace el tunel sola
rem  Deja esta ventana abierta mientras uses la app. Para parar: cierra esta ventana y la del backend.
rem ===================================================================================
cd /d "%~dp0"
title Rodi Vision - todo en uno
set "ADB=%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe"
if not exist "%ADB%" (
  echo No encuentro adb.exe en %ADB%. Instala Android Studio con el SDK.
  pause
  exit /b 1
)
rem Java para compilar: el que trae Android Studio, si no hay otro configurado
if not defined JAVA_HOME if exist "%ProgramFiles%\Android\Android Studio\jbr\bin\java.exe" set "JAVA_HOME=%ProgramFiles%\Android\Android Studio\jbr"

echo.
echo [1/5] Arrancando el backend en otra ventana...
start "Rodi Vision - backend" cmd /c ""%~dp0arrancar-backend.bat""

echo [2/5] Compilando la app...
pushd "%~dp0presentation\web"
call npm install --no-audit --no-fund || goto fallo
call npm run build || goto fallo
call npx cap sync android || goto fallo

echo [3/5] Instalando la app en el movil, con el cable conectado...
pushd android
call gradlew.bat installDebug || goto fallo
popd
popd

echo [4/5] Comprobando el backend...
powershell -NoProfile -Command "$ok=$false; for($i=0;$i -lt 40;$i++){ try { $h=Invoke-RestMethod http://127.0.0.1:8000/health -TimeoutSec 2; $ok=$true; break } catch { Start-Sleep 1 } }; if($ok){ Write-Host ('      Backend OK  -  clave de Gemini: ' + $(if($h.gemini_key_loaded){'cargada'}else{'NO ESTA en el .env'}) + '  -  base de datos: ' + $(if($h.database_configured){'configurada'}else{'NO configurada'})) -ForegroundColor Green } else { Write-Host '      El backend no responde: mira su ventana, Rodi Vision - backend' -ForegroundColor Red }"

echo [5/5] Conectando el movil y abriendo la app...
call :tunel
"%ADB%" -d shell monkey -p es.rodivision.app -c android.intent.category.LAUNCHER 1 >nul 2>&1

echo.
echo  LISTO. Deja esta ventana abierta: vigila el cable cada 5 segundos.
echo.
set "LAST=-1"
:vigilar
call :tunel
if not "%N%"=="%LAST%" call :estado
set "LAST=%N%"
timeout /t 5 /nobreak >nul
goto vigilar

:estado
if "%N%"=="0" echo [%time:~0,8%] Movil desconectado: vuelve a enchufar el cable y acepta la depuracion USB
if not "%N%"=="0" echo [%time:~0,8%] Movil conectado: tunel listo
exit /b

rem Tunel en todos los dispositivos conectados: lo que la app pide a 127.0.0.1:8000 llega al backend del portatil
:tunel
set "N=0"
for /f "skip=1 tokens=1,2" %%a in ('"%ADB%" devices') do if "%%b"=="device" call :uno %%a
exit /b

:uno
set /a N+=1
"%ADB%" -s %1 reverse tcp:8000 tcp:8000 >nul 2>&1
exit /b

:fallo
echo.
echo  Algo ha fallado en el paso de arriba. Lee las ultimas lineas en rojo.
echo  Si es al instalar: comprueba que el movil esta conectado y con la depuracion USB aceptada.
pause
exit /b 1
