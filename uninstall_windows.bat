@echo off
REM BK After Effects Tools - uninstaller for Windows. Close After Effects first.
set "DEST=%APPDATA%\Adobe\CEP\extensions"
echo.
for /d %%D in ("%~dp0extensions\*") do (
  if exist "%DEST%\%%~nxD" (rmdir /s /q "%DEST%\%%~nxD" & echo   removed %%~nxD)
)
echo.
echo Done. Restart After Effects.
pause
