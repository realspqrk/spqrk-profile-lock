# Tests brave-lockdown.ps1 against scratch HKCU keys that Brave never reads.
#   powershell -NoProfile -ExecutionPolicy Bypass -File tests\lockdown.tests.ps1
$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot '..\scripts\brave-lockdown.ps1'
$base = "HKCU:\Software\SPQRK-Test\lockdown-$([guid]::NewGuid().ToString('N').Substring(0, 12))"   # unique per run; only this branch is deleted
$root = "$base\Brave"
$state = "$base\State"
$id = 'abcdefghijklmnopabcdefghijklmnop'
$other = 'ghmbeldphafepmbegfdlkpapadhbakde;https://clients2.google.com/service/update2/crx'
$fail = 0
function Check([string]$Name, [bool]$Ok) { if ($Ok) { "PASS  $Name" } else { "FAIL  $Name"; $script:fail++ } }
function Val([string]$Name) { $p = (Get-ItemProperty $root -ErrorAction SilentlyContinue); if ($p) { $p.$Name } }
function Run { & $script @args -RegistryRoot $root -StateRoot $state 3>$null 6>$null | Out-Null }

try {
  # Another admin's forcelist entry must survive apply and undo.
  New-Item "$root\ExtensionInstallForcelist" -Force | Out-Null
  New-ItemProperty "$root\ExtensionInstallForcelist" -Name '1' -Value $other -PropertyType String | Out-Null
  # Stricter settings that already exist must not be weakened or removed.
  New-ItemProperty $root -Name 'DeveloperToolsAvailability' -Value 2 -PropertyType DWord | Out-Null
  New-ItemProperty $root -Name 'DownloadRestrictions' -Value 3 -PropertyType DWord | Out-Null
  # A weaker existing value is overridden and restored on undo.
  New-ItemProperty $root -Name 'BrowserGuestModeEnabled' -Value 1 -PropertyType DWord | Out-Null
  # An extra that another admin already switched off stays theirs.
  New-ItemProperty $root -Name 'BraveWalletDisabled' -Value 1 -PropertyType DWord | Out-Null

  Run -Apply -ExtensionId $id -DryRun
  Check 'dry run writes nothing' ($null -eq (Val 'IncognitoModeAvailability') -and -not (Test-Path $state))

  Run -Apply -ExtensionId $id -BlockDangerousDownloads
  Check 'apply sets IncognitoModeAvailability=1' ((Val 'IncognitoModeAvailability') -eq 1)
  Check 'apply sets TorDisabled=1' ((Val 'TorDisabled') -eq 1)
  Check 'apply overrides weaker BrowserGuestModeEnabled=1 with 0' ((Val 'BrowserGuestModeEnabled') -eq 0)
  Check 'apply sets BrowserAddPersonEnabled=0' ((Val 'BrowserAddPersonEnabled') -eq 0)
  Check 'apply keeps stricter DeveloperToolsAvailability=2' ((Val 'DeveloperToolsAvailability') -eq 2)
  Check 'apply keeps stricter DownloadRestrictions=3' ((Val 'DownloadRestrictions') -eq 3)
  Check 'apply turns Leo off (BraveAIChatEnabled=0)' ((Val 'BraveAIChatEnabled') -eq 0)
  Check 'apply turns Rewards off (BraveRewardsDisabled=1)' ((Val 'BraveRewardsDisabled') -eq 1)
  Check 'apply turns analytics off (BraveP3AEnabled=0, BraveStatsPingEnabled=0)' ((Val 'BraveP3AEnabled') -eq 0 -and (Val 'BraveStatsPingEnabled') -eq 0)
  $fl = Get-ItemProperty "$root\ExtensionInstallForcelist"
  Check 'forcelist keeps the existing entry at 1' ($fl.'1' -eq $other)
  Check 'forcelist adds ours at 2' ($fl.'2' -eq "$id;https://clients2.google.com/service/update2/crx")

  Run -Apply -ExtensionId $id -BlockDangerousDownloads
  $count = @((Get-ItemProperty "$root\ExtensionInstallForcelist").PSObject.Properties | Where-Object { $_.Name -match '^\d+$' }).Count
  Check 'apply is idempotent (no duplicate entry)' ($count -eq 2)

  # -NewProfiles touches that one policy only.
  $snap = { (Get-Item $root).GetValueNames() | Sort-Object | ForEach-Object { "$_=$((Get-Item $root).GetValue($_))" } | Out-String }
  $before = & $snap
  Run -NewProfiles Allow
  Check '-NewProfiles Allow lifts only BrowserAddPersonEnabled' ($null -eq (Val 'BrowserAddPersonEnabled') -and (Val 'DownloadRestrictions') -eq 3 -and (Val 'IncognitoModeAvailability') -eq 1 -and (Val 'BraveAIChatEnabled') -eq 0)
  Run -NewProfiles Block
  Check '-NewProfiles Block sets it again, nothing else changed' ((Val 'BrowserAddPersonEnabled') -eq 0 -and ((& $snap) -eq $before))
  Run -Apply -ExtensionId $id -AllowNewProfiles
  Check 'reapply with -AllowNewProfiles gives BrowserAddPersonEnabled back' ($null -eq (Val 'BrowserAddPersonEnabled'))
  Run -Apply -ExtensionId $id -AllowNewProfiles -KeepBraveExtras
  Check 'reapply with -KeepBraveExtras gives the extras back' ($null -eq (Val 'BraveAIChatEnabled') -and $null -eq (Val 'BraveNewsDisabled'))
  Check '-KeepBraveExtras keeps an extra it never owned' ((Val 'BraveWalletDisabled') -eq 1)
  Run -Apply -ExtensionId $id -AllowNewProfiles
  Check 'reapply without -BlockDangerousDownloads keeps a value it never owned' ((Val 'DownloadRestrictions') -eq 3)

  New-ItemProperty $root -Name 'TorDisabled' -Value 0 -PropertyType DWord -Force | Out-Null  # someone else changed it
  Run -Undo
  Check 'undo removes what it added' ($null -eq (Val 'IncognitoModeAvailability') -and $null -eq (Val 'BraveAIChatEnabled') -and $null -eq (Val 'BraveRewardsDisabled'))
  Check 'undo keeps an extra it never owned' ((Val 'BraveWalletDisabled') -eq 1)
  Check 'undo restores the previous value' ((Val 'BrowserGuestModeEnabled') -eq 1)
  Check 'undo leaves values it never owned' ((Val 'DeveloperToolsAvailability') -eq 2 -and (Val 'DownloadRestrictions') -eq 3)
  Check 'undo leaves drifted values alone' ((Val 'TorDisabled') -eq 0)
  $fl = Get-ItemProperty "$root\ExtensionInstallForcelist"
  Check 'undo removes only our forcelist entry' ($fl.'1' -eq $other -and $null -eq $fl.'2')
  Check 'undo clears the ownership record' (-not (Test-Path $state))

  # Owned value tightened by someone else, then re-applied: theirs, kept by apply and undo.
  Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue
  Run -Apply -BlockDangerousDownloads
  New-ItemProperty $root -Name 'DownloadRestrictions' -Value 3 -PropertyType DWord -Force | Out-Null
  Run -Apply -BlockDangerousDownloads
  Check 'reapply does not overwrite a value tightened since' ((Val 'DownloadRestrictions') -eq 3)
  New-ItemProperty $root -Name 'TorDisabled' -Value 0 -PropertyType DWord -Force | Out-Null  # loosened by someone else
  Run -Apply -BlockDangerousDownloads
  Check 'reapply leaves a loosened owned value alone (warns, releases it)' ((Val 'TorDisabled') -eq 0)
  Run -Undo
  Check 'undo keeps a value tightened since' ((Val 'DownloadRestrictions') -eq 3)
  Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue

  # 4 (malicious) is not weaker than 1 (dangerous types): kept.
  New-Item $root -Force | Out-Null
  New-ItemProperty $root -Name 'DownloadRestrictions' -Value 4 -PropertyType DWord | Out-Null
  Run -Apply -BlockDangerousDownloads
  Check 'existing DownloadRestrictions=4 is kept' ((Val 'DownloadRestrictions') -eq 4)
  Run -Undo
  Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue

  # A different ID while ours is installed: refused.
  Run -Apply -ExtensionId $id -BlockDangerousDownloads
  $before = (Get-ItemProperty $root | Out-String) + (Get-ItemProperty $state | Out-String)
  $refused = $false
  try { & $script -Apply -ExtensionId 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' -AllowNewProfiles -RegistryRoot $root -StateRoot $state 3>$null 6>$null | Out-Null } catch { $refused = $true }
  Check 'apply with a different ID is refused until undo' ($refused)
  Check 'the refused apply changed nothing' ($before -eq (Get-ItemProperty $root | Out-String) + (Get-ItemProperty $state | Out-String))
  # A 0 that another admin set (fresh keys, so no record of ours): -NewProfiles Allow refuses.
  $fRoot = "$base\ForeignBrave"; $fState = "$base\ForeignState"
  New-Item $fRoot -Force | Out-Null
  New-ItemProperty $fRoot -Name 'BrowserAddPersonEnabled' -Value 0 -PropertyType DWord | Out-Null
  $foreign = $false
  try { & $script -NewProfiles Allow -RegistryRoot $fRoot -StateRoot $fState 3>$null 6>$null | Out-Null } catch { $foreign = $_.Exception.Message -match 'not set by this script' }
  Check '-NewProfiles Allow refuses a value it did not set' ($foreign -and (Get-ItemProperty $fRoot).BrowserAddPersonEnabled -eq 0 -and -not (Test-Path $fState))
  $bad = $false
  try { & $script -Apply -ExtensionId ($id + "`n") -DryRun -RegistryRoot $fRoot -StateRoot $fState 3>$null 6>$null | Out-Null } catch { $bad = $true }
  Check 'an extension ID with a trailing newline is refused' $bad
  Run -Undo
  Check 'undo after the refusal removes our entry' (-not (Test-Path "$root\ExtensionInstallForcelist"))

  # An entry for our ID that the script did not add stays on undo.
  Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue
  New-Item "$root\ExtensionInstallForcelist" -Force | Out-Null
  New-ItemProperty "$root\ExtensionInstallForcelist" -Name '1' -Value "$id;https://clients2.google.com/service/update2/crx" -PropertyType String | Out-Null
  Run -Apply -ExtensionId $id
  Run -Undo
  Check 'pre-existing entry for our ID survives undo' ((Get-ItemProperty "$root\ExtensionInstallForcelist").'1' -like "$id;*")
  Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue

  Run -Apply
  Run -Undo
  Check 'apply + undo on a clean machine leaves no keys' (-not (Test-Path $root) -and -not (Test-Path $state))
  Run -Undo
  Check 'second undo is harmless' (-not (Test-Path $root))
} finally {
  Remove-Item $base -Recurse -Force -ErrorAction SilentlyContinue
  $parent = 'HKCU:\Software\SPQRK-Test'
  if ((Test-Path $parent) -and (Get-Item $parent).SubKeyCount -eq 0 -and (Get-Item $parent).ValueCount -eq 0) { Remove-Item $parent }
}
if ($fail) { "$fail failed"; exit 1 } else { 'all passed' }
