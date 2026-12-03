# Corre el circuito de estados de Tiendanube de los retiros en locales.
# Lo lanza la tarea "MITO - Estados Tiendanube" (cada 1 minuto) (ver instalar-tarea.ps1).
# Log: data\tn-estados.log
$raiz = Split-Path $PSScriptRoot -Parent
Set-Location $raiz
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { $node = Join-Path $env:ProgramFiles 'nodejs\node.exe' }
& $node (Join-Path $raiz 'scripts\tn-estados.js') @args
exit $LASTEXITCODE
