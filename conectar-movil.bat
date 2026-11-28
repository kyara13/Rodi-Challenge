@echo off
rem Conecta el movil (USB) con el backend del portatil y reabre la app. Doble clic tras pulsar Run o reconectar el cable.
set ADB=%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe
set LOG=%~dp0conectar-movil.log
echo %date% %time% > "%LOG%"
if not exist "%ADB%" (echo No encuentro adb.exe en %ADB% >> "%LOG%" & type "%LOG%" & pause & exit /b 1)
"%ADB%" devices >> "%LOG%" 2>&1
for /f "skip=1 tokens=1,2" %%a in ('"%ADB%" devices') do (
  if "%%b"=="device" (
    echo Conectando %%a ... >> "%LOG%"
    "%ADB%" -s %%a reverse tcp:8000 tcp:8000 >> "%LOG%" 2>&1
    "%ADB%" -s %%a reverse --list >> "%LOG%" 2>&1
    "%ADB%" -s %%a shell am force-stop es.rodivision.app >> "%LOG%" 2>&1
    "%ADB%" -s %%a shell monkey -p es.rodivision.app -c android.intent.category.LAUNCHER 1 >> "%LOG%" 2>&1
  )
)
type "%LOG%"
timeout /t 8
