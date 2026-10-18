@echo off
setlocal EnableDelayedExpansion
title Detailing Studio Updates
cd /d "%~dp0"

echo ============================================================
echo    Detailing Studio Updates
echo ============================================================
echo.

REM ------------------------------------------------------------------
REM  1. Node.js present?
REM ------------------------------------------------------------------
where node >nul 2>nul
if errorlevel 1 (
  echo  [!] Node.js was not found on this computer.
  echo      Install the LTS version from https://nodejs.org
  echo      then run this file again.
  echo.
  pause
  exit /b 1
)

REM ------------------------------------------------------------------
REM  2. Already running?  Then just open the browser.
REM ------------------------------------------------------------------
call :checkHealth
if "!HEALTHY!"=="1" (
  echo  [i] The studio server is already running.
  call :lanip
  if defined LANIP echo      Phones on the studio Wi-Fi:  http://!LANIP!:4000
  echo.
  echo  Opening http://localhost:4000 ...
  start "" "http://localhost:4000"
  exit /b 0
)

REM ------------------------------------------------------------------
REM  3. Dependencies (first run only)
REM ------------------------------------------------------------------
if not exist "node_modules" (
  echo  [1/3] Installing dependencies ^(first run - takes a few minutes^)...
  call npm install --no-audit --no-fund
  if errorlevel 1 goto :failed
) else (
  echo  [1/3] Dependencies OK.
)

REM ------------------------------------------------------------------
REM  4. Build if needed  ^(use "start.bat rebuild" after changing code^)
REM ------------------------------------------------------------------
set "FORCEBUILD="
if /i "%~1"=="rebuild" set "FORCEBUILD=1"
set "NEEDBUILD="
if not exist "server\dist\index.js" set "NEEDBUILD=1"
if not exist "web\dist\index.html" set "NEEDBUILD=1"
if defined FORCEBUILD set "NEEDBUILD=1"

if defined NEEDBUILD (
  echo  [2/3] Building the app...
  call npm run build
  if errorlevel 1 goto :failed
) else (
  echo  [2/3] Already built.
)

REM ------------------------------------------------------------------
REM  5. Is the port free?
REM ------------------------------------------------------------------
netstat -ano | findstr "LISTENING" | findstr ":4000 " >nul
if not errorlevel 1 (
  echo.
  echo  [!] Port 4000 is already used by another program.
  echo      Close that program, or pick another port:
  echo      put  PORT=4100  in  server\.env  and run this file again.
  echo.
  pause
  exit /b 1
)

REM ------------------------------------------------------------------
REM  6. Start the server; open the browser as soon as it answers
REM ------------------------------------------------------------------
echo  [3/3] Starting server...
call :lanip
if defined LANIP echo.
if defined LANIP echo      This computer:            http://localhost:4000
if defined LANIP echo      Phones on the studio Wi-Fi:  http://!LANIP!:4000
if defined LANIP echo.
echo      If Windows asks about network access, tick "Private networks"
echo      and Allow - that is what lets the workers' phones connect.
echo.
echo      Keep this window open while the studio is using the app.
echo      Closing it stops the server.
echo.

start "" /b powershell -NoProfile -Command "for($i=0; $i -lt 120; $i++){ try{ $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://127.0.0.1:4000/api/health'; if($r.StatusCode -eq 200){ Start-Process 'http://localhost:4000'; break } } catch {}; Start-Sleep -Milliseconds 500 }"

call npm start

echo.
echo  The server has stopped.
pause
exit /b 0

REM ------------------------------------------------------------------
REM  helpers
REM ------------------------------------------------------------------
:checkHealth
set "HEALTHY=0"
powershell -NoProfile -Command "try{ $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 'http://127.0.0.1:4000/api/health'; if($r.StatusCode -eq 200 -and $r.Content -like '*ok*'){ exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>nul
if not errorlevel 1 set "HEALTHY=1"
exit /b 0

:lanip
set "LANIP="
set "FALLBACK="
for /f "tokens=2 delims=:" %%i in ('ipconfig ^| findstr /c:"IPv4"') do (
  set "ip=%%i"
  set "ip=!ip: =!"
  if not defined FALLBACK set "FALLBACK=!ip!"
  if "!ip:~0,8!"=="192.168." if not defined LANIP set "LANIP=!ip!"
)
if not defined LANIP set "LANIP=%FALLBACK%"
exit /b 0

:failed
echo.
echo  [!] Something went wrong above. Send that text over and it can be fixed.
echo.
pause
exit /b 1
