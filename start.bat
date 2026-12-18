@echo off
rem Arranca Cronoauga en http://localhost:3000 (ou %PORT%)
setlocal
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo Erro: non se atopa Node.js. Instala Node 24 ou superior ^(https://nodejs.org^).
  pause
  exit /b 1
)

for /f %%v in ('node -p "process.versions.node.split('.')[0]"') do set NODE_MAJOR=%%v
if %NODE_MAJOR% LSS 24 (
  echo Erro: precisase Node 24 ou superior.
  node -v
  pause
  exit /b 1
)

if not exist node_modules (
  echo Instalando dependencias ^(so a primeira vez^)...
  call npm install
  if errorlevel 1 (
    pause
    exit /b 1
  )
)

if "%PORT%"=="" (set URL=http://localhost:3000) else (set URL=http://localhost:%PORT%)
echo Arrancando en %URL%  (Ctrl+C para parar)
call npm start
pause
