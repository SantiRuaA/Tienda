@echo off
chcp 65001 >nul
setlocal

set "ROOT=%~dp0.."
set "PATH=C:\Program Files\nodejs;%PATH%"
set "DB=%ROOT%\backend\data\pos.db"
set "BACKUPS=%ROOT%\backups"

if not exist "%BACKUPS%" mkdir "%BACKUPS%"

if not exist "%DB%" (
  echo [AVISO] No se encontro la base de datos en "%DB%".
  echo Inicie el POS al menos una vez para crearla.
  exit /b 1
)

:: Copia segura en caliente (compatible con SQLite WAL) y retencion de los ultimos 30 respaldos
node -e "const fs=require('fs'), path=require('path'), Database=require(path.resolve(process.argv[1],'backend/node_modules/better-sqlite3')); const root=process.argv[1]; const dbPath=path.join(root,'backend','data','pos.db'); const bkDir=path.join(root,'backups'); const d=new Date(), p=x=>String(x).padStart(2,'0'); const name='pos_'+d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'_'+p(d.getHours())+'-'+p(d.getMinutes())+'.db'; const dest=path.join(bkDir,name); const db=new Database(dbPath,{readonly:true}); db.backup(dest).then(()=>{ db.close(); const files=fs.readdirSync(bkDir).filter(f=>/^pos_.*\.db$/.test(f)).sort(); while(files.length>30) fs.rmSync(path.join(bkDir,files.shift()),{force:true}); console.log('[OK] Respaldo creado:', dest); }).catch(e=>{ console.error('[ERROR]',e.message); process.exit(1); });" "%ROOT%"

if errorlevel 1 (
  echo [ERROR] No se pudo crear el respaldo.
  exit /b 1
)
exit /b 0
