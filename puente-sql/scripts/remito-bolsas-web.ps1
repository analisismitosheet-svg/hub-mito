# Remito automático de bolsas CFB por las ventas web del día anterior (facturas PV 39 con 4+ remeras MO mat 5).
# Lo lanza la tarea "MITO - Remito bolsas web" (todos los días 10:00) (ver instalar-tarea.ps1).
# Log: data\remito-bolsas-web.log
$raiz = Split-Path $PSScriptRoot -Parent
Set-Location $raiz
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { $node = Join-Path $env:ProgramFiles 'nodejs\node.exe' }
& $node (Join-Path $raiz 'scripts\remito-bolsas-web.js') @args
exit $LASTEXITCODE
