@echo off
rem Khoi dong trang web INS/GPS. Usage:
rem   run_web.bat          che do thuong (http://127.0.0.1:8766), co MATLAB
rem   run_web.bat public   che do cong khai (cong 127.0.0.1:8767, bat buoc mat khau), co MATLAB
rem Script nay KHONG BAO GIO chay tailscale funnel, serve hay reset, va khong bao gio hien mat khau.
title INS/GPS - Trang web

setlocal EnableExtensions
set "PUBLIC="
:args
if "%~1"=="" goto args_done
if /i "%~1"=="public" (
  set "PUBLIC=1"
) else (
  echo Invalid argument: %~1
  echo Usage: run_web.bat [public]
  pause
  exit /b 1
)
shift
goto args
:args_done

set "ENVDIR=%INSGPS_ENVDIR%"
if not exist "%ENVDIR%\python.exe" set "ENVDIR=%USERPROFILE%\miniforge3\envs\ins_gps"
if not exist "%ENVDIR%\python.exe" set "ENVDIR=%USERPROFILE%\anaconda3\envs\ins_gps"
if not exist "%ENVDIR%\python.exe" set "ENVDIR=%USERPROFILE%\miniconda3\envs\ins_gps"
if not exist "%ENVDIR%\python.exe" (
  echo Khong tim thay moi truong Python "ins_gps".
  echo Tao no bang: conda env create -f environment.yml
  echo Va ^(can MATLAB R2025a^): pip install matlabengine==25.1
  pause
  exit /b 1
)

set "PATH=%ENVDIR%;%ENVDIR%\Library\mingw-w64\bin;%ENVDIR%\Library\usr\bin;%ENVDIR%\Library\bin;%ENVDIR%\Scripts;%ENVDIR%\bin;%PATH%"
cd /d "%~dp0"

if not defined PUBLIC goto local_mode

set "PUB_PORT=%INSGPS_PUBLIC_PORT%"
if "%PUB_PORT%"=="" set "PUB_PORT=8767"

rem Ten cong khai: INSGPS_PUBLIC_HOST -> %USERPROFILE%\.insgps\ten_cong_khai.txt -> tailscale status --json (Self.DNSName, chi doc)
set "FOUND_HOST="
for /f "usebackq delims=" %%H in (`call "%ENVDIR%\python.exe" web\tools\find_public_name.py`) do set "FOUND_HOST=%%H"

if "%FOUND_HOST%"=="" (
  echo Khong tim thay ten mien cong khai.
  echo Hay ghi ten mien ^(vd: ten-may.tailnet.ts.net^) vao:
  echo   %USERPROFILE%\.insgps\ten_cong_khai.txt
  echo Hoac dat bien moi truong INSGPS_PUBLIC_HOST, hoac bat Tailscale truoc.
  pause
  exit /b 1
)
set "INSGPS_PUBLIC_HOST=%FOUND_HOST%"

echo ==============================================================
echo INS/GPS - Che do cong khai (co mat khau, chi nghe 127.0.0.1)
echo --------------------------------------------------------------
echo Ten mien cong khai : https://%INSGPS_PUBLIC_HOST%
echo Cong noi bo        : 127.0.0.1:%PUB_PORT%
if defined INSGPS_PASSWORD_FILE (
  echo Nguon mat khau     : INSGPS_PASSWORD_FILE ^(khong hien thi mat khau^)
) else if defined INSGPS_PASSWORD (
  echo Nguon mat khau     : bien moi truong INSGPS_PASSWORD ^(khong hien thi mat khau^)
) else (
  echo Nguon mat khau     : %USERPROFILE%\.insgps\mat_khau.txt ^(khong hien thi mat khau^)
)
echo --------------------------------------------------------------
echo Buoc tiep theo ^(mo cua so khac, KHONG chay tu dong o day^):
echo   1. Kiem tra noi bo : "%ENVDIR%\python.exe" web\tools\check_public_mode.py
echo   2. Mo Funnel       : tailscale funnel %PUB_PORT%
echo De tat trang web     : dong cua so nay hoac bam Ctrl+C.
echo ==============================================================
echo.
"%ENVDIR%\python.exe" web\server.py --public
set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" (
  echo.
  echo May chu dung voi ma loi %EXIT_CODE%. Kiem tra thong bao o tren.
  pause
)
exit /b %EXIT_CODE%

:local_mode
echo Dang khoi dong trang web... Trinh duyet se tu mo sau vai giay.
echo Lan dau MATLAB can khoang 20 giay de khoi dong.
echo De tat trang web: dong cua so nay.
echo.
"%ENVDIR%\python.exe" web\server.py --open
pause
exit /b 0
