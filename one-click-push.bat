@echo off
setlocal
cd /d "%~dp0"
echo === velo-gpu one-click commit + push ===
where git >nul 2>nul || (echo git not found & pause & exit /b 1)
where gh >nul 2>nul || (echo gh CLI not found & pause & exit /b 1)
gh auth status || (echo gh not logged in. Run: gh auth login & pause & exit /b 1)
git status --short --branch
set "MSG=feat: paint lanes, glass blur, and live present"
set /p "INPUT=Commit message [Enter = default]: "
if not "%INPUT%"=="" set "MSG=%INPUT%"
git add -A
git diff --cached --quiet
if errorlevel 1 (
  git commit -m "%MSG%" || (echo commit failed & pause & exit /b 1)
) else (
  echo No new changes to commit.
)
git push origin HEAD || (echo push failed & pause & exit /b 1)
echo.
echo Done.
git status --short --branch
pause
endlocal
