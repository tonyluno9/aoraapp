# Conecta Whisper (Groq) a la función `escuchar` de AORA (docs/15-voz.md §8).
# Pide la llave sin mostrarla en pantalla, la guarda como secreto en Supabase y borra
# el archivo temporal. Nadie más ve la llave: ni el chat ni el historial de la terminal.
#
#   powershell -ExecutionPolicy Bypass -File scripts\conectar-whisper.ps1

$ErrorActionPreference = 'Stop'
$proyecto = 'bfwnbaxgqjncphawldsd'
$supabase = Join-Path $env:LOCALAPPDATA 'npm-cache\_npx\aa8e5c70f9d8d161\node_modules\.bin\supabase.cmd'
if (-not (Test-Path $supabase)) { $supabase = 'supabase' }

$segura = Read-Host -AsSecureString 'Pega tu llave de Groq (empieza con gsk_) y presiona Enter'
$puntero = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($segura)
try {
  $llave = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($puntero).Trim()
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($puntero)
}

if (-not $llave.StartsWith('gsk_')) {
  Write-Host 'Esa no parece una llave de Groq (las llaves de Groq empiezan con gsk_). No guardé nada.' -ForegroundColor Yellow
  exit 1
}

# La llave va en un archivo temporal (no en la línea de comandos) y se borra al terminar.
$archivo = Join-Path $env:TEMP ("aora-stt-" + [guid]::NewGuid().ToString() + '.env')
try {
  Set-Content -Path $archivo -Value @("STT_API_KEY=$llave", 'STT_PROVIDER=groq') -Encoding ascii
  & $supabase secrets set --env-file $archivo --project-ref $proyecto
  if ($LASTEXITCODE -ne 0) { throw 'Supabase no pudo guardar el secreto.' }
  Write-Host ''
  Write-Host 'Listo: Whisper quedó conectado. Abre AORA en tu teléfono y háblale a Aura.' -ForegroundColor Green
} finally {
  if (Test-Path $archivo) { Remove-Item $archivo -Force }
  $llave = $null
}
