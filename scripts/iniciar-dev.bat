@echo off
chcp 65001 >nul
setlocal
title POS Tienda - Modo Desarrollo

for %%I in ("%~dp0..") do set "ROOT=%%~fI"
set "PATH=C:\Program Files\nodejs;%APPDATA%\npm;%PATH%"

echo ============================================
echo   POS Tienda - Modo Desarrollo
echo ============================================
echo   Backend:  http://localhost:3000
echo   Frontend: http://localhost:4200
echo ============================================

start "POS-Backend-Dev" /d "%ROOT%\backend" cmd /k npm.cmd run dev
timeout /t 2 /nobreak >nul
start "POS-Frontend-Dev" /d "%ROOT%\frontend" cmd /k npm.cmd start -- --open

exit /b 0
