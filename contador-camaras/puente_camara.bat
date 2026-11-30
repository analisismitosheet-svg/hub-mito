@echo off
REM Clic derecho -> Ejecutar como administrador. Busca la camara IP sola; o: puente_camara.bat 192.168.0.120 [numero de camara, 1 si no se pone] [puerto TCP de la camara, 37777 si no se pone]
set NUM=%~2
set PUERTO=%~3
if "%PUERTO%"=="" set PUERTO=37777
if "%NUM%"=="" set NUM=1
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0puente_camara.ps1" -Camara "%~1" -Numero %NUM% -PuertoCamara %PUERTO%
