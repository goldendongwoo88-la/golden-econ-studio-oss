@echo off
chcp 65001 >nul
title 골든 이코노미 스튜디오
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 ( echo  [!] Node.js 필요 — https://nodejs.org LTS 설치 후 재실행 & pause & exit /b 1 )
where ffmpeg >nul 2>nul
if errorlevel 1 (
  echo  [!] ffmpeg가 필요합니다. 관리자 아닌 일반 창에서 아래 명령 실행 후 재시작:
  echo      winget install Gyan.FFmpeg
  pause
  exit /b 1
)
if not exist node_modules ( echo  처음 실행 — 부품 설치 중... & call npm install --no-audit --no-fund )
echo.
echo  ◆ 골든 이코노미 스튜디오를 시작합니다 ◆  (이 검은 창은 닫지 마세요)
echo.
start "" "http://localhost:8488"
node server.js
pause
