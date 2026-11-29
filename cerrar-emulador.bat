@echo off
rem Cierra el emulador de Android que se ha quedado colgado
taskkill /F /IM qemu-system-x86_64.exe
taskkill /F /IM qemu-system-x86_64-headless.exe
taskkill /F /IM emulator.exe
timeout /t 3
