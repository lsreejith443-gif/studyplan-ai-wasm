@echo off
title StudyPlan AI — Local Qwen WebAssembly
cd /d "%~dp0"
echo Starting StudyPlan AI (Local Qwen2.5-0.5B WebAssembly)...
echo (Keep this window open while using the web app.)
echo.
node serve.mjs
if errorlevel 1 (
    echo.
    echo Node.js failed, trying Python launcher...
    py serve.py
)
if errorlevel 1 (
    echo.
    echo Trying "python"...
    python serve.py
)
pause
