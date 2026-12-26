@echo off
rem Starts the local server for devices on the same LAN.
rem For better security, configure RESUME_TLS_CERT / RESUME_TLS_KEY or use a trusted HTTPS reverse proxy.
set "RESUME_HOST=0.0.0.0"
set "RESUME_MULTI_USER=1"
call "%~dp0start.cmd"
