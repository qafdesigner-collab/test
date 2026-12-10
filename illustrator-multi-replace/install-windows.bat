@echo off
REM Multi Replace - Illustrator panel installer (Windows)
setlocal
set "SRC=%~dp0MultiReplace"
set "DEST=%APPDATA%\Adobe\CEP\extensions\MultiReplace"

echo Allowing unsigned extensions (PlayerDebugMode)...
for %%V in (6 7 8 9 10 11 12 13) do (
  reg add "HKCU\Software\Adobe\CSXS.%%V" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul
)

echo Copying panel to %DEST% ...
if exist "%DEST%" rmdir /s /q "%DEST%"
xcopy "%SRC%" "%DEST%\" /e /i /y >nul

echo.
echo Done! Restart Illustrator, then open:  Window ^> Extensions ^> Multi Replace
pause
