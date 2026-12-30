@echo off
title Offcuts setup
rem Opened from inside the zip, the other files are not there yet.
if not exist "%~dp0setup.ps1" (
  echo Extract the whole zip first: right-click it and choose Extract All.
  pause
  exit /b 1
)
rem Allows this one script to run. The computer's own script setting is not changed.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1"
if errorlevel 1 pause
