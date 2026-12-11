@echo off
chcp 65001 >nul
setlocal
title POS Tienda - Actualizar sistema de forma segura

for %%I in ("%~dp0..") do set "ROOT=%%~fI"
set "PATH=C:\Program Files\nodejs;%APPDATA%\npm;%PATH%"

echo ========================================================
echo   POS Tienda - Actualizacion segura (sin tocar ventas)
echo ========================================================
echo.

:: 1. Verificar que el POS este cerrado para evitar conflictos con archivos en uso
node -e "fetch('http://127.0.0.1:3000/api/salud').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >nul 2>&1
if not errorlevel 1 (
  echo [ALTO] El servidor del POS todavia esta abierto en http://localhost:3000.
  echo.
  echo Por favor:
  echo   1. Cierra el navegador del POS ^(Alt + F4^).
  echo   2. Cierra la ventana negra "POS-Backend".
  echo   3. Vuelve a ejecutar este archivo.
  echo.
  pause
  exit /b 1
)

:: 2. Hacer respaldo seguro de la base de datos antes de tocar nada
echo [1/3] Creando copia de seguridad de pos.db en \backups ...
call "%ROOT%\scripts\backup-db.bat"
if errorlevel 1 (
  echo [ERROR] No se pudo crear el respaldo. Se detiene la actualizacion por seguridad.
  pause
  exit /b 1
)

:: 3. Descargar solo los cambios de codigo desde Git
echo.
echo [2/3] Descargando cambios de codigo ^(git pull origin master^)...
pushd "%ROOT%"
git pull origin master
if errorlevel 1 (
  echo.
  echo [ERROR] Fallo "git pull". Tus datos estan seguros en \backups.
  popd
  pause
  exit /b 1
)
popd

:: 4. Compilar el frontend actualizado
echo.
echo [3/3] Compilando el frontend actualizado...
pushd "%ROOT%\frontend"
if not exist "node_modules" (
  echo [INFO] Instalando dependencias del frontend por primera vez...
  call npm.cmd install
  if errorlevel 1 (
    echo [ERROR] Fallo "npm install" en frontend.
    popd
    pause
    exit /b 1
  )
)
call npm.cmd run build
if errorlevel 1 (
  echo [ERROR] Fallo la compilacion del frontend.
  popd
  pause
  exit /b 1
)
popd

echo.
echo ========================================================
echo   [OK] Actualizacion terminada sin perder ninguna venta!
echo   Ya puedes abrir el POS con scripts\iniciar-pos.bat
echo ========================================================
echo.
pause
exit /b 0
