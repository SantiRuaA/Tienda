@echo off
chcp 65001 >nul
setlocal
title POS Tienda - Modo Produccion

for %%I in ("%~dp0..") do set "ROOT=%%~fI"
set "PATH=C:\Program Files\nodejs;%APPDATA%\npm;%PATH%"

echo ============================================
echo   POS Tienda - Iniciando servidor local...
echo ============================================

if not exist "%ROOT%\frontend\dist\frontend\browser\index.html" (
  echo [INFO] Compilando frontend por primera vez...
  pushd "%ROOT%\frontend"
  call npm.cmd run build
  if errorlevel 1 (
    echo [ERROR] Fallo la compilacion del frontend.
    popd
    pause
    exit /b 1
  )
  popd
)

:: Verificar si el servidor ya responde en el puerto 3000; si no, arrancarlo en segundo plano
node -e "fetch('http://127.0.0.1:3000/api/salud').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >nul 2>&1
if errorlevel 1 (
  echo [INFO] Arrancando backend en http://localhost:3000 ...
  start "POS-Backend" /min /d "%ROOT%\backend" node src\server.js
) else (
  echo [INFO] El servidor POS ya estaba activo en http://localhost:3000
)

:: Esperar a que responda /api/salud (hasta 20 segundos, usando Node directo sin demoras de IPv6/proxy)
echo [INFO] Esperando a que el sistema este listo...
node -e "(async()=>{ for(let i=0;i<40;i++){ try{ const r=await fetch('http://127.0.0.1:3000/api/salud'); if(r.ok) process.exit(0); }catch{} await new Promise(r=>setTimeout(r,500)); } process.exit(1); })()"
if errorlevel 1 (
  echo [ERROR] El servidor no respondio a tiempo.
  pause
  exit /b 1
)

:: Buscar Chrome o Edge para abrir en modo kiosco con impresion silenciosa
set "BROWSER="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" set "BROWSER=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not defined BROWSER if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"

set "KIOSK_PROFILE=%ROOT%\backend\data\kiosk-profile"

if defined BROWSER (
  echo [OK] Abriendo navegador en modo kiosco pantalla completa...
  start "" "%BROWSER%" --user-data-dir="%KIOSK_PROFILE%" --kiosk --kiosk-printing --no-first-run --no-default-browser-check --disable-session-crashed-bubble http://localhost:3000
) else (
  echo [AVISO] No se encontro Chrome ni Edge. Abriendo en el navegador predeterminado...
  start "" http://localhost:3000
)

exit /b 0
