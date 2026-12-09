@echo off
setlocal EnableDelayedExpansion
REM BK After Effects Tools - installer for Windows. Close After Effects first.
REM Install only some tools:  install_windows.bat BKToolkit BKAutoLayout
set "SRC=%~dp0extensions"
set "DEST=%APPDATA%\Adobe\CEP\extensions"
if not exist "%SRC%" (echo Can't find the "extensions" folder next to this installer. & pause & exit /b 1)
if not exist "%DEST%" mkdir "%DEST%"
echo.
if "%~1"=="" (
  for /d %%D in ("%SRC%\*") do call :install "%%~nxD"
) else (
  for %%T in (%*) do call :install "%%~T"
)
REM allow unsigned extensions (CEP 9 - 13 covers After Effects 2019 - 2026+)
for %%v in (9 10 11 12 13) do reg add "HKCU\Software\Adobe\CSXS.%%v" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul
echo.
echo Done. Open After Effects ^> Window ^> Extensions.
echo.
pause
exit /b 0

:install
if not exist "%SRC%\%~1" (echo   skipped %~1 ^(not found^) & exit /b 0)
if exist "%DEST%\%~1" rmdir /s /q "%DEST%\%~1"
REM BK Toolkit used to be called BK Motion Tools: remove the old copy so they don't clash
if /i "%~1"=="BKToolkit" if exist "%DEST%\BKMotionTools" rmdir /s /q "%DEST%\BKMotionTools"
xcopy "%SRC%\%~1" "%DEST%\%~1\" /e /i /q /y >nul
echo   installed %~1
exit /b 0
