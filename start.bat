@echo off
title PDFtion Local Server
cd /d "%~dp0"
echo Starting PDFtion Local at http://localhost:3000 ...
start "" "http://localhost:3000"
npm run start
pause
