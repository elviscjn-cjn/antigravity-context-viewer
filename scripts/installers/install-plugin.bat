@echo off
setlocal
cd /d "%~dp0"

set "CLI_JS=%~dp0cli.js"
if not exist "%CLI_JS%" if exist "%~dp0..\..\cli.js" set "CLI_JS=%~dp0..\..\cli.js"
if not exist "%CLI_JS%" (
  echo Error: Please extract the zip archive before running install-plugin.bat.
  pause
  exit /b 1
)

set "NODE_EXE="
set "ELECTRON_RUN_AS_NODE="

where node >nul 2>&1
if not errorlevel 1 set "NODE_EXE=node"

if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE_EXE if exist "%APPDATA%\Antigravity\bin\agy-node.cmd" set "NODE_EXE=%APPDATA%\Antigravity\bin\agy-node.cmd"

if defined NODE_EXE goto :FOUND_NODE

if not exist "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" goto :CHECK_PF
set "NODE_EXE=%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe"
set "ELECTRON_RUN_AS_NODE=1"
goto :FOUND_NODE

:CHECK_PF
if not exist "%ProgramFiles%\Antigravity\Antigravity.exe" goto :NO_NODE
set "NODE_EXE=%ProgramFiles%\Antigravity\Antigravity.exe"
set "ELECTRON_RUN_AS_NODE=1"
goto :FOUND_NODE

:NO_NODE
echo Error: Neither Node.js nor Antigravity was detected on this machine.
echo Please make sure Antigravity or Node.js (>= 22.4.0) is installed.
pause
exit /b 1

:FOUND_NODE
call "%NODE_EXE%" "%CLI_JS%" install-plugin %*
if errorlevel 1 (
  echo.
  echo Plugin installation exited with code %errorlevel%.
)
echo.
pause
