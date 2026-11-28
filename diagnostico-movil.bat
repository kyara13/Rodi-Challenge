@echo off
rem Captura de pantalla del movil en out\movil.png (para soporte).
set ADB=%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe
cd /d "%~dp0"
"%ADB%" -s RZCY3205F5K shell input keyevent KEYCODE_WAKEUP
"%ADB%" -s RZCY3205F5K exec-out screencap -p > out\movil.png
