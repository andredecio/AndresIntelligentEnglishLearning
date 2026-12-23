@echo off
title AI Learning — Release & Business Testing Command Hub
cd /d "%~dp0"
echo Starting AI Learning Release Command Hub on http://127.0.0.1:4177 ...
start "" "http://127.0.0.1:4177"
node tests/release_hub.mjs --port=4177
pause
