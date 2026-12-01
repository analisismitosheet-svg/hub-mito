# Correr en la PC del local (la que tiene Tailscale) para una CAMARA IP Dahua que está en la red del local
# (no en el DVR). Es como puente_dvr, pero escucha en OTRO puerto para no pisar el del DVR.
# Solo acepta conexiones de equipos de Tailscale. No comparte la red del local.
#
#   Uso:  puente_camara.bat                    (busca la cámara sola: equipos Dahua que no sean el DVR)
#         puente_camara.bat 192.168.0.120      (IP de la cámara, si ya la sabés)
#         puente_camara.bat 192.168.0.120 2    (segunda cámara: escucha en 37779 / 5542)
#         puente_camara.bat 192.168.0.111 1 27777   (si a la cámara le cambiaron el puerto TCP)
#   Quitar:  puente_camara.bat quitar [n]

param([string]$Camara = '', [int]$Numero = 1, [int]$PuertoCamara = 37777)
$ErrorActionPreference = 'Stop'
$PuertoSdk = $PuertoCamara; $PuertoRtsp = 554
$escuchaSdk = 37777 + $Numero      # 37778 para la 1, 37779 para la 2...
$escuchaRtsp = 5540 + $Numero      # 5541, 5542... (y la web 80 sale por 8081, 8082...)
$regla = "MITO Contador - camara IP $Numero por Tailscale"

$esAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $esAdmin) {
  Write-Host 'Hay que abrirlo como ADMINISTRADOR: clic derecho en puente_camara.bat -> Ejecutar como administrador' -ForegroundColor Red
  Read-Host 'Enter para cerrar'; exit 1
}

function Abierto([string]$ip, [int]$puerto, [int]$ms = 1500) {
  $c = New-Object Net.Sockets.TcpClient
  try { return ($c.ConnectAsync($ip, $puerto).Wait($ms) -and $c.Connected) } catch { return $false } finally { $c.Close() }
}

if ($Camara -eq 'quitar') {
  foreach ($p in $escuchaSdk, $escuchaRtsp, (8080 + $Numero)) { netsh interface portproxy delete v4tov4 listenport=$p listenaddress=0.0.0.0 2>$null | Out-Null }
  Remove-NetFirewallRule -DisplayName $regla -ErrorAction SilentlyContinue
  Write-Host 'Puente de la cámara quitado.' -ForegroundColor Green
  Read-Host 'Enter para cerrar'; exit
}

if (-not $Camara) {
  # Equipos ya puenteados (el DVR y otras cámaras): no se ofrecen de nuevo
  $yaPuenteados = (netsh interface portproxy show v4tov4) -join "`n"
  $redes = Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
    $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.IPAddress -notlike '100.*' -and $_.PrefixLength -ge 16 }
  $encontrados = @()
  foreach ($r in $redes) {
    $base = ($r.IPAddress -split '\.')[0..2] -join '.'
    Write-Host "Buscando equipos Dahua en $base.x ..."
    $pruebas = foreach ($i in 1..254) {
      $ip = "$base.$i"; $c = New-Object Net.Sockets.TcpClient
      [pscustomobject]@{ Ip = $ip; Cliente = $c; Tarea = $c.ConnectAsync($ip, $PuertoSdk) }
    }
    Start-Sleep -Milliseconds 2500
    foreach ($p in $pruebas) {
      if ($p.Tarea.IsCompleted -and -not $p.Tarea.IsFaulted -and $p.Cliente.Connected) { $encontrados += $p.Ip }
      $p.Cliente.Close()
    }
  }
  $todos = $encontrados
  $encontrados = @($encontrados | Where-Object { $yaPuenteados -notmatch [regex]::Escape($_) + '\s' })
  if ($todos.Count -gt 0) { Write-Host "Equipos Dahua en la red: $($todos -join ', ')" }
  if ($encontrados.Count -eq 0) {
    Write-Host 'No encontré ninguna cámara nueva (puerto 37777). Buscá la IP de la cámara (en el router o con ConfigTool) y corré: puente_camara.bat <IP>' -ForegroundColor Red
    Read-Host 'Enter para cerrar'; exit 1
  }
  if ($encontrados.Count -eq 1) { $Camara = $encontrados[0] }
  else {
    Write-Host 'Encontré varios equipos Dahua sin puente:'
    for ($i = 0; $i -lt $encontrados.Count; $i++) { Write-Host "  $($i + 1)) $($encontrados[$i])" }
    $Camara = $encontrados[[int](Read-Host 'Número de la cámara nueva') - 1]
  }
}

Write-Host "Probando la cámara $Camara ..."
# Puertos de la cámara -> puerto por el que sale en Tailscale (37778/5541/8081 para la cámara 1)
# (lista de pares y no [ordered]@{}: un diccionario ordenado indexado con un número toma la POSICIÓN, no la clave)
$mapa = @(
  [pscustomobject]@{ Camara = $PuertoSdk; Sale = 37777 + $Numero },
  [pscustomobject]@{ Camara = 554;        Sale = 5540 + $Numero },
  [pscustomobject]@{ Camara = 80;         Sale = 8080 + $Numero }
)
$abiertos = @($mapa | Where-Object { Abierto $Camara $_.Camara 3000 })
foreach ($m in $mapa) { Write-Host ("  puerto {0}: {1}" -f $m.Camara, $(if ($abiertos -contains $m) { "abierto -> sale por el $($m.Sale)" } else { 'cerrado' })) }
if ($abiertos.Count -eq 0) {
  Write-Host "La cámara no responde en $Camara (ni $PuertoSdk, ni 554, ni 80). Revisá que la IP sea la de la cámara y que esta PC la vea (ping $Camara)." -ForegroundColor Red
  Read-Host 'Enter para cerrar'; exit 1
}

Set-Service iphlpsvc -StartupType Automatic
Start-Service iphlpsvc

$puertos = @()
foreach ($m in $abiertos) {
  $puertos += [string]$m.Sale
  netsh interface portproxy delete v4tov4 listenport=$($m.Sale) listenaddress=0.0.0.0 2>$null | Out-Null
  netsh interface portproxy add v4tov4 listenport=$($m.Sale) listenaddress=0.0.0.0 connectport=$($m.Camara) connectaddress=$Camara | Out-Null
}

Remove-NetFirewallRule -DisplayName $regla -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName $regla -Direction Inbound -Protocol TCP -LocalPort $puertos -RemoteAddress 100.64.0.0/10 -Action Allow | Out-Null

$tsIp = (& 'C:\Program Files\Tailscale\tailscale.exe' ip -4) 2>$null
Write-Host "`nListo. La cámara $Camara queda disponible por Tailscale en $tsIp (puertos $($puertos -join ', '))" -ForegroundColor Green
Write-Host 'Avisale a Claude que ya está.'
Read-Host 'Enter para cerrar'
