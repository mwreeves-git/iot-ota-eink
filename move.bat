@echo off
setlocal

set "source=%~dp0firmware\display.yaml"
set "helper=%~dp0firmware\ota_helpers.h"
set "destination=%USERPROFILE%\esphome\display.yaml"
set "helper_destination=%USERPROFILE%\esphome\ota_helpers.h"

if not exist "%source%" (
    echo Source file not found: "%source%"
    exit /b 1
)
if not exist "%helper%" (
    echo Source file not found: "%helper%"
    exit /b 1
)

if not exist "%USERPROFILE%\esphome\" (
    echo ESPHome directory not found: "%USERPROFILE%\esphome"
    exit /b 1
)

if exist "%destination%" goto confirm
if not exist "%helper_destination%" goto copy_file

:confirm
echo This will replace existing display.yaml and/or ota_helpers.h in "%USERPROFILE%\esphome".
set "confirmation="
set /p "confirmation=Type Y and press Enter to replace it: "
setlocal EnableDelayedExpansion
if /i not "!confirmation!"=="Y" (
    echo Copy cancelled.
    exit /b 1
)
endlocal

:copy_file
copy /y "%source%" "%destination%"
if errorlevel 1 (
    echo Failed to copy display.yaml.
    exit /b 1
)
copy /y "%helper%" "%helper_destination%"
if errorlevel 1 (
    echo Failed to copy ota_helpers.h.
    exit /b 1
)

echo Copied display.yaml and ota_helpers.h to "%USERPROFILE%\esphome".
