# Tests brave-lockdown.ps1 against a scratch HKCU key that Brave never reads.
#   powershell -NoProfile -ExecutionPolicy Bypass -File tests\lockdown.tests.ps1
$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot '..\scripts\brave-lockdown.ps1'
$root = 'HKCU:\Software\SPQRK-Test\BraveLockdown\Brave'
$id = 'abcdefghijklmnopabcdefghijklmnop'
$other = 'ghmbeldphafepmbegfdlkpapadhbakde;https://clients2.google.com/service/update2/crx'
$fail = 0
function Check([string]$Name, [bool]$Ok) { if ($Ok) { "PASS  $Name" } else { "FAIL  $Name"; $script:fail++ } }
function Val([string]$Name) { (Get-ItemProperty $root -ErrorAction SilentlyContinue).$Name }

try {
  Remove-Item 'HKCU:\Software\SPQRK-Test' -Recurse -Force -ErrorAction SilentlyContinue
  # Another admin's forcelist entry must survive apply and undo.
  New-Item "$root\ExtensionInstallForcelist" -Force 6>$null | Out-Null
  New-ItemProperty "$root\ExtensionInstallForcelist" -Name '1' -Value $other -PropertyType String 6>$null | Out-Null

  & $script -Apply -ExtensionId $id -RegistryRoot $root -DryRun 6>$null | Out-Null
  Check 'dry run writes nothing' ($null -eq (Val 'IncognitoModeAvailability'))

  & $script -Apply -ExtensionId $id -BlockDangerousDownloads -RegistryRoot $root 6>$null | Out-Null
  Check 'apply sets IncognitoModeAvailability=1' ((Val 'IncognitoModeAvailability') -eq 1)
  Check 'apply sets TorDisabled=1' ((Val 'TorDisabled') -eq 1)
  Check 'apply sets BrowserGuestModeEnabled=0' ((Val 'BrowserGuestModeEnabled') -eq 0)
  Check 'apply sets BrowserAddPersonEnabled=0' ((Val 'BrowserAddPersonEnabled') -eq 0)
  Check 'apply sets DeveloperToolsAvailability=0' ((Val 'DeveloperToolsAvailability') -eq 0)
  Check 'apply sets DownloadRestrictions=1' ((Val 'DownloadRestrictions') -eq 1)
  $fl = Get-ItemProperty "$root\ExtensionInstallForcelist"
  Check 'forcelist keeps the existing entry at 1' ($fl.'1' -eq $other)
  Check 'forcelist adds ours at 2' ($fl.'2' -eq "$id;https://clients2.google.com/service/update2/crx")

  & $script -Apply -ExtensionId $id -RegistryRoot $root 6>$null | Out-Null
  $count = @((Get-ItemProperty "$root\ExtensionInstallForcelist").PSObject.Properties | Where-Object { $_.Name -match '^\d+$' }).Count
  Check 'apply is idempotent (no duplicate entry)' ($count -eq 2)

  & $script -Undo -ExtensionId $id -RegistryRoot $root 6>$null | Out-Null
  Check 'undo removes the policies' ($null -eq (Val 'IncognitoModeAvailability') -and $null -eq (Val 'DownloadRestrictions'))
  $fl = Get-ItemProperty "$root\ExtensionInstallForcelist"
  Check 'undo removes only our forcelist entry' ($fl.'1' -eq $other -and $null -eq $fl.'2')

  Remove-ItemProperty "$root\ExtensionInstallForcelist" -Name '1'
  & $script -Apply -AllowNewProfiles -RegistryRoot $root 3>$null 6>$null | Out-Null
  Check '-AllowNewProfiles leaves BrowserAddPersonEnabled unset' ($null -eq (Val 'BrowserAddPersonEnabled'))
  & $script -Undo -RegistryRoot $root 6>$null | Out-Null
  Check 'undo of everything removes the empty policy key' (-not (Test-Path $root))
} finally {
  Remove-Item 'HKCU:\Software\SPQRK-Test' -Recurse -Force -ErrorAction SilentlyContinue
}
if ($fail) { "$fail failed"; exit 1 } else { 'all passed' }
