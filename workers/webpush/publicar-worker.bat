@echo off
cd /d "%~dp0"
if not exist wrangler.toml if not exist wrangler.jsonc (
  echo Pon este archivo dentro de la carpeta workers\webpush
  pause
  exit /b 1
)
call npx wrangler deploy
echo.
echo Si arriba dice "Deployed", quedo publicado. Si no, saca una foto de esta ventana.
pause
