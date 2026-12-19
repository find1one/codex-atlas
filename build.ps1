param([switch]$Test)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
New-Item -ItemType Directory -Force .atlas,dist | Out-Null
$zip = '.atlas/webview.zip'
if (!(Test-Path $zip)) {
    Invoke-WebRequest -UseBasicParsing 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.2903.40/microsoft.web.webview2.1.0.2903.40.nupkg' -OutFile $zip
}
if ((Get-FileHash $zip).Hash -ne 'EF128016DD1E51C59178C827ED5B8AA3322C57AFA8675D930F8109505542AD74') { throw 'Invalid WebView2 SDK' }
if (!(Test-Path .atlas/sdk/LICENSE.txt)) { Expand-Archive $zip .atlas/sdk -Force }
Copy-Item .atlas/sdk/lib/net462/Microsoft.Web.WebView2.Core.dll,.atlas/sdk/lib/net462/Microsoft.Web.WebView2.WinForms.dll,.atlas/sdk/build/native/x64/WebView2Loader.dll,.atlas/sdk/LICENSE.txt dist
$target = @('/target:winexe','/out:dist/Atlas.exe')
if ($Test) { $target = @('/target:exe','/main:Smoke','/out:dist/Smoke.exe','desktop-test.cs') }
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo @target /platform:x64 /optimize+ /utf8output /codepage:65001 /reference:dist/Microsoft.Web.WebView2.Core.dll /reference:dist/Microsoft.Web.WebView2.WinForms.dll desktop.cs
exit $LASTEXITCODE
