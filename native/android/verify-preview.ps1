param([string]$Serial = 'emulator-5554')
$ErrorActionPreference='Stop'
$adb=Join-Path $env:ANDROID_HOME 'platform-tools/adb.exe'
if($Serial -notmatch '^emulator-\d+$'){ throw 'Run preview QA only on an isolated Android emulator.' }
$root=$PSScriptRoot
$app='com.ntk.apitester'
function Android { & $adb -s $Serial @args; if($LASTEXITCODE -ne 0){ throw 'Android command failed.' } }
Android install -r (Join-Path $root 'app/build/outputs/apk/debug/app-debug.apk')
Android install -r (Join-Path $root 'app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk')
$out=Android shell am instrument -w -r "$app.test/$app.PreviewVerification"
$out
if(($out -join [Environment]::NewLine) -notmatch 'PASS: project reload' -or ($out -join [Environment]::NewLine) -notmatch 'INSTRUMENTATION_CODE: -1'){ throw 'Instrumentation failed.' }
Android shell am force-stop $app
Android shell am start -W -n "$app/.MainActivity"
function Screen {
    Start-Sleep -Seconds 1
    Android shell uiautomator dump /sdcard/ntk-api-preview-qa.xml | Out-Null
    [xml]$xml=(Android shell cat /sdcard/ntk-api-preview-qa.xml) -join ''
    return $xml
}
function TapLabel([string]$Label){
    $xml=Screen
    $node=$xml.SelectNodes('//node') | Where-Object { $_.GetAttribute('text') -eq $Label } | Select-Object -First 1
    if(!$node){ throw "Screen missing: $Label" }
    $b=[regex]::Matches($node.bounds,'\d+') | ForEach-Object { [int]$_.Value }
    Android shell input tap ([int](($b[0]+$b[2])/2)) ([int](($b[1]+$b[3])/2))
}
function AssertLabel([string]$Label){
    $xml=Screen
    if(!($xml.SelectNodes('//node') | Where-Object { $_.GetAttribute('text') -eq $Label })){ throw "Screen missing: $Label" }
}
AssertLabel 'Start with your first API key'
TapLabel 'Try a no-key demo'
TapLabel 'Run sample check'
TapLabel 'History'
AssertLabel 'Sample connection succeeded.'
TapLabel 'Menu'
TapLabel 'Settings'
TapLabel 'Dark'
Android shell am force-stop $app
Android shell am start -W -n "$app/.MainActivity"
TapLabel 'History'
AssertLabel 'Sample connection succeeded.'
TapLabel 'Menu'
TapLabel 'Settings'
$xml=Screen
$dark=$xml.SelectNodes('//node') | Where-Object { $_.GetAttribute('text') -eq 'Dark' } | Select-Object -First 1
if($null -eq $dark -or ($dark.GetAttribute('selected') -ne 'true' -and $dark.ParentNode.GetAttribute('checked') -ne 'true')) { throw 'Dark selection not restored.' }
'PASS: native launch, no-key demo, history survives restart, appearance survives restart.'


