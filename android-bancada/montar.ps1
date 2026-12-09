# Monta e assina o aplicativo da bancada (SOS-Bancada.apk), sem Gradle nem Android Studio.
# Uso:  powershell -ExecutionPolicy Bypass -File android-bancada\montar.ps1 [-Codigo 2 -Nome '1.1']
# Precisa de: kit do Android em %LOCALAPPDATA%\Android\Sdk (build-tools 34.0.0, platform 34)
#             e JDK 17 em %LOCALAPPDATA%\Android\jdk-17.
# A chave de assinatura e a senha dela ficam FORA do projeto, em Documents\SOS IA. A senha é
# lida do arquivo pelas ferramentas; não passa por linha de comando nem aparece na tela.
param(
  [int]$Codigo = 1,        # número da versão: aumente a cada APK novo que for instalar por cima
  [string]$Nome = '1.0'
)
$ErrorActionPreference = 'Stop'

$raiz = $PSScriptRoot
$sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
$ferramentas = Join-Path $sdk 'build-tools\34.0.0'
$androidJar = Join-Path $sdk 'platforms\android-34\android.jar'
$jdk = Join-Path $env:LOCALAPPDATA 'Android\jdk-17'
$java = Join-Path $jdk 'bin\java.exe'
$javac = Join-Path $jdk 'bin\javac.exe'
$keytool = Join-Path $jdk 'bin\keytool.exe'
$pastaDaChave = Join-Path $env:USERPROFILE 'Documents\SOS IA'
$chave = Join-Path $pastaDaChave 'sos-bancada.keystore'
$senha = Join-Path $pastaDaChave 'sos-bancada-senha.txt'
$montagem = Join-Path $raiz '.montagem'
$saida = Join-Path $raiz 'saida'
$apk = Join-Path $saida 'SOS-Bancada.apk'

foreach ($necessario in @($androidJar, $java, (Join-Path $ferramentas 'aapt2.exe'), $pastaDaChave)) {
  if (-not (Test-Path $necessario)) { throw "Não encontrei: $necessario" }
}

function Invoke-Passo {
  param([string]$Titulo, [scriptblock]$Bloco)
  Write-Host "== $Titulo"
  & $Bloco
  if ($LASTEXITCODE -ne 0) { throw "$Titulo falhou (código $LASTEXITCODE)" }
}

if (Test-Path $montagem) { Remove-Item -Recurse -Force $montagem -Confirm:$false }
New-Item -ItemType Directory -Force (Join-Path $montagem 'teste'), (Join-Path $montagem 'classes'), (Join-Path $montagem 'dex'), $saida | Out-Null

# 1. As regras de navegação são conferidas antes de qualquer APK sair
Invoke-Passo 'Compilar a conferência das regras' {
  & $javac -encoding UTF-8 -d (Join-Path $montagem 'teste') -sourcepath (Join-Path $raiz 'src') (Join-Path $raiz 'teste\ConferirRegras.java')
}
Invoke-Passo 'Conferir as regras' {
  & $java '-Dfile.encoding=UTF-8' -cp (Join-Path $montagem 'teste') ConferirRegras
}

# 2. Recursos (ícones) e manifesto
Invoke-Passo 'Compilar os recursos' {
  & (Join-Path $ferramentas 'aapt2.exe') compile --dir (Join-Path $raiz 'res') -o (Join-Path $montagem 'res.zip')
}
Invoke-Passo 'Ligar recursos e manifesto' {
  & (Join-Path $ferramentas 'aapt2.exe') link -o (Join-Path $montagem 'base.apk') `
    --manifest (Join-Path $raiz 'AndroidManifest.xml') -I $androidJar `
    --min-sdk-version 21 --target-sdk-version 34 --version-code $Codigo --version-name $Nome `
    (Join-Path $montagem 'res.zip')
}

# 3. Código
$fontes = Get-ChildItem -Recurse -Filter *.java (Join-Path $raiz 'src') | ForEach-Object { $_.FullName }
Invoke-Passo 'Compilar o código' {
  & $javac -source 8 -target 8 '-Xlint:-options' -encoding UTF-8 -bootclasspath $androidJar -d (Join-Path $montagem 'classes') $fontes
}
$classes = Get-ChildItem -Recurse -Filter *.class (Join-Path $montagem 'classes') | ForEach-Object { $_.FullName }
Invoke-Passo 'Converter para o formato do Android' {
  & $java -cp (Join-Path $ferramentas 'lib\d8.jar') com.android.tools.r8.D8 --release --lib $androidJar --min-api 21 --output (Join-Path $montagem 'dex') $classes
}

# 4. Empacotar e alinhar
Copy-Item (Join-Path $montagem 'base.apk') (Join-Path $montagem 'sem-assinatura.apk')
Push-Location (Join-Path $montagem 'dex')
try {
  Invoke-Passo 'Incluir o código no pacote' { & (Join-Path $ferramentas 'aapt.exe') add (Join-Path $montagem 'sem-assinatura.apk') classes.dex | Out-Null }
} finally { Pop-Location }
Invoke-Passo 'Alinhar o pacote' {
  & (Join-Path $ferramentas 'zipalign.exe') -f -p 4 (Join-Path $montagem 'sem-assinatura.apk') (Join-Path $montagem 'alinhado.apk')
}

# 5. Chave de assinatura: criada uma única vez. As versões seguintes PRECISAM da mesma chave,
#    senão o Android recusa a atualização e é preciso desinstalar o aplicativo antes.
if (-not (Test-Path $chave)) {
  if (Test-Path $senha) { throw "Existe o arquivo da senha mas não a chave ($chave). Confira antes de continuar." }
  $bytes = New-Object byte[] 24
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  [System.IO.File]::WriteAllText($senha, [Convert]::ToBase64String($bytes).Replace('+', 'a').Replace('/', 'b').Replace('=', 'c'), [System.Text.Encoding]::ASCII)
  Invoke-Passo 'Criar a chave de assinatura' {
    & $keytool -genkeypair -keystore $chave -storetype PKCS12 -alias sosbancada -keyalg RSA -keysize 2048 -validity 10000 `
      -dname 'CN=SOS Bancada, O=SOS Celulares, L=Colombo, ST=PR, C=BR' '-storepass:file' $senha '-keypass:file' $senha
  }
  Write-Host "Chave criada em: $chave (guarde uma cópia junto com o arquivo da senha)"
}

# 6. Assinar e conferir. Só --ks-pass: a chave usa a mesma senha do arquivo de chaves, e o
#    apksigner leria uma segunda linha do arquivo se --key-pass apontasse para ele também.
Invoke-Passo 'Assinar' {
  & $java -jar (Join-Path $ferramentas 'lib\apksigner.jar') sign --ks $chave --ks-key-alias sosbancada `
    --ks-pass "file:$senha" --min-sdk-version 21 --v4-signing-enabled false --out $apk (Join-Path $montagem 'alinhado.apk')
}
Invoke-Passo 'Conferir a assinatura' {
  & $java -jar (Join-Path $ferramentas 'lib\apksigner.jar') verify --min-sdk-version 21 $apk
}
Invoke-Passo 'Ler o pacote' {
  & (Join-Path $ferramentas 'aapt2.exe') dump badging $apk | Select-String -Pattern '^(package|sdkVersion|targetSdkVersion|uses-permission|application-label:|launchable-activity)'
}

$tamanho = [math]::Round((Get-Item $apk).Length / 1KB)
Write-Host "Pronto: $apk ($tamanho KB, versão $Nome, código $Codigo)"
