<#
.SYNOPSIS
  Applies or removes the Brave policies that back Profile Lock on a shared Windows PC.

.DESCRIPTION
  Machine-wide Brave policies (HKLM, all Windows users, all Brave profiles):
    ExtensionInstallForcelist   Profile Lock from the Chrome Web Store, cannot be removed or disabled
    DeveloperToolsAvailability  0 = no DevTools on policy-installed extensions (the lock page)
    IncognitoModeAvailability   1 = no private windows (extensions do not run there)
    TorDisabled                 1 = no private windows with Tor
    BrowserGuestModeEnabled     0 = no guest windows
    BrowserAddPersonEnabled     0 = no new profiles (they would start unprotected); skip with -AllowNewProfiles
    DownloadRestrictions        1 = always block dangerous file types (only with -BlockDangerousDownloads)

  Brave extras a shared practice PC does not need (skip all with -KeepBraveExtras):
    BraveAIChatEnabled 0 (Leo: its chat history shows in the side panel even while locked),
    BraveLocalAIEnabled 0, BraveRewardsDisabled 1, BraveWalletDisabled 1, BraveVPNDisabled 1,
    BraveNewsDisabled 1, BraveTalkDisabled 1, BravePlaylistEnabled 0, EmailAliasesEnabled 0,
    BraveWaybackMachineEnabled 0, BraveWebDiscoveryEnabled 0, BraveP3AEnabled 0,
    BraveStatsPingEnabled 0. Kept: Shields, Sync, Speedreader, privacy tuning (Psst).

  Ownership: every value this script writes is recorded with its previous state under
  -StateRoot (HKLM, admins only). A setting that is already as strict or stricter is left
  alone and not recorded. -Undo restores exactly what was recorded, leaves values that were
  changed since (drift, reported) and never touches anything it did not write. Running
  -Apply again with fewer switches gives back the values those switches had written.

  Removing the forcelist entry makes Brave uninstall the extension, which deletes its PINs
  and settings in every profile (the "PIN forgotten" reset; see the playbook).

  Brave applies changes after a full restart (close every Brave window, check the tray).

.EXAMPLE
  .\brave-lockdown.ps1 -Apply -ExtensionId abcdefghijklmnopabcdefghijklmnop -DryRun
.EXAMPLE
  .\brave-lockdown.ps1 -Apply -ExtensionId abcdefghijklmnopabcdefghijklmnop -BlockDangerousDownloads
.EXAMPLE
  .\brave-lockdown.ps1 -NewProfiles Allow   (only BrowserAddPersonEnabled: to add a Brave profile)
.EXAMPLE
  .\brave-lockdown.ps1 -NewProfiles Block   (only BrowserAddPersonEnabled: block new profiles again)
.EXAMPLE
  .\brave-lockdown.ps1 -Undo
.EXAMPLE
  .\brave-lockdown.ps1 -Status
#>
[CmdletBinding(DefaultParameterSetName = 'Status')]
param(
  [Parameter(ParameterSetName = 'Apply', Mandatory)] [switch]$Apply,
  [Parameter(ParameterSetName = 'Undo', Mandatory)] [switch]$Undo,
  # Touches BrowserAddPersonEnabled only, every other policy stays as it is.
  [Parameter(ParameterSetName = 'NewProfiles', Mandatory)] [ValidateSet('Allow', 'Block')] [string]$NewProfiles,
  [Parameter(ParameterSetName = 'Status')] [switch]$Status,
  [Parameter(ParameterSetName = 'Apply')]
  [ValidatePattern('(?-i)\A[a-p]{32}\z')] [string]$ExtensionId,
  [Parameter(ParameterSetName = 'Apply')] [switch]$BlockDangerousDownloads,
  [Parameter(ParameterSetName = 'Apply')] [switch]$AllowNewProfiles,
  [Parameter(ParameterSetName = 'Apply')] [switch]$KeepBraveExtras,
  [switch]$DryRun,
  # Tests point these at scratch HKCU keys; production uses the machine-wide keys.
  [string]$RegistryRoot = 'HKLM:\SOFTWARE\Policies\BraveSoftware\Brave',
  [string]$StateRoot = 'HKLM:\SOFTWARE\SPQRK\ProfileLock\Lockdown'
)
$ErrorActionPreference = 'Stop'
$UpdateUrl = 'https://clients2.google.com/service/update2/crx'
$ForceKey = Join-Path $RegistryRoot 'ExtensionInstallForcelist'

# Desired value and strictness rank per policy value (higher = stricter). A value already
# at or above the desired rank is kept. Unknown values rank 0.
$Policies = [ordered]@{
  DeveloperToolsAvailability = @{ Want = 0; Rank = @{ 1 = 0; 0 = 1; 2 = 2 } }
  IncognitoModeAvailability  = @{ Want = 1; Rank = @{ 0 = 0; 2 = 0; 1 = 1 } }  # 2 = forced private: the lock would not run
  TorDisabled                = @{ Want = 1; Rank = @{ 0 = 0; 1 = 1 } }
  BrowserGuestModeEnabled    = @{ Want = 0; Rank = @{ 1 = 0; 0 = 1 } }
  BrowserAddPersonEnabled    = @{ Want = 0; Rank = @{ 1 = 0; 0 = 1 } }
  # 4 (malicious) and 1 (dangerous types) cover different threats: an existing 4 is kept.
  DownloadRestrictions       = @{ Want = 1; Rank = @{ 0 = 0; 4 = 2; 1 = 2; 2 = 3; 3 = 4 } }
}
# Brave extras: on/off switches. "...Disabled" wants 1, "...Enabled" wants 0.
$Extras = @('BraveAIChatEnabled', 'BraveLocalAIEnabled', 'BraveRewardsDisabled', 'BraveWalletDisabled', 'BraveVPNDisabled',
  'BraveNewsDisabled', 'BraveTalkDisabled', 'BravePlaylistEnabled', 'EmailAliasesEnabled', 'BraveWaybackMachineEnabled',
  'BraveWebDiscoveryEnabled', 'BraveP3AEnabled', 'BraveStatsPingEnabled')
foreach ($n in $Extras) {
  $Policies[$n] = if ($n -like '*Disabled') { @{ Want = 1; Rank = @{ 0 = 0; 1 = 1 } } } else { @{ Want = 0; Rank = @{ 1 = 0; 0 = 1 } } }
}

function Write-Step([string]$Text) { if ($DryRun) { Write-Host "[dry-run] $Text" } else { Write-Host $Text } }

function Assert-Admin {
  if ($RegistryRoot -notlike 'HKLM:*' -and $StateRoot -notlike 'HKLM:*') { return }
  $p = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
  if (-not $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) -and -not $DryRun) {
    throw 'Run this from an elevated PowerShell (Run as administrator).'
  }
}

function Get-Value([string]$Key, [string]$Name) {
  if (-not (Test-Path $Key)) { return $null }
  $p = (Get-ItemProperty $Key).PSObject.Properties[$Name]
  if ($p) { $p.Value } else { $null }
}
function Set-Value([string]$Key, [string]$Name, $Value, [string]$Type) {
  if (-not (Test-Path $Key)) { New-Item -Path $Key -Force | Out-Null }
  New-ItemProperty -Path $Key -Name $Name -Value $Value -PropertyType $Type -Force | Out-Null
}
function Remove-Value([string]$Key, [string]$Name) {
  if ((Test-Path $Key) -and $null -ne (Get-Value $Key $Name)) { Remove-ItemProperty -Path $Key -Name $Name }
}
function Remove-KeyIfEmpty([string]$Key) {
  if (-not (Test-Path $Key)) { return }
  $k = Get-Item $Key
  if ($k.ValueCount -eq 0 -and $k.SubKeyCount -eq 0) { Remove-Item $Key }
}

# Record format (REG_SZ in StateRoot): "<prev>|<set>", prev = "-" when the value was absent.
function Get-Record([string]$Name) {
  $r = Get-Value $StateRoot $Name
  if ($null -eq $r) { return $null }
  $prev, $set = ([string]$r).Split('|')
  [pscustomobject]@{ Prev = $(if ($prev -eq '-') { $null } else { $prev }); Set = $set }
}

function Get-ForceEntries {
  if (-not (Test-Path $ForceKey)) { return @() }
  $item = Get-ItemProperty $ForceKey
  @($item.PSObject.Properties | Where-Object { $_.Name -match '^\d+$' } | ForEach-Object { [pscustomobject]@{ Name = $_.Name; Value = [string]$_.Value } })
}

function Show-Status {
  Write-Host "Policy key: $RegistryRoot"
  foreach ($n in $Policies.Keys) {
    $v = Get-Value $RegistryRoot $n
    $rec = Get-Record $n
    $shown = if ($null -ne $v) { $v } else { '-' }
    $owner = ''
    if ($rec) { $owner = "(set by this script; before: $(if ($null -ne $rec.Prev) { $rec.Prev } else { 'unset' }))" }
    Write-Host ('  {0,-28} {1,-3} {2}' -f $n, $shown, $owner)
  }
  $ours = Get-Value $StateRoot 'Forcelist'
  $list = @(Get-ForceEntries | ForEach-Object { "$($_.Name)=$($_.Value)" + $(if ("$($_.Name)=$($_.Value)" -eq $ours) { ' (ours)' } else { '' }) })
  Write-Host ('  ExtensionInstallForcelist    {0}' -f $(if ($list) { $list -join '; ' } else { '-' }))
}

function Set-Policy([string]$Name) {
  $want = $Policies[$Name].Want
  $rank = $Policies[$Name].Rank
  $cur = Get-Value $RegistryRoot $Name
  $rec = Get-Record $Name
  if ($rec -and [string]$cur -ne $rec.Set) {
    # Someone changed our value since: it is theirs now. Never overwrite it, never undo it.
    Write-Warning "$Name was changed since this script set it ($(if ($null -ne $cur) { $cur } else { 'unset' }) instead of $($rec.Set)): left as it is and no longer managed by this script. Run -Apply again to manage it anew."
    if (-not $DryRun) { Remove-Value $StateRoot $Name }
    return
  }
  if ($null -ne $cur -and -not $rec) {
    $curRank = if ($rank.ContainsKey([int]$cur)) { $rank[[int]$cur] } else { 0 }
    if ($curRank -ge $rank[$want]) { Write-Host "keep $Name = $cur (already as strict, not ours)"; return }
  }
  if ($null -ne $cur -and [int]$cur -eq $want) { Write-Host "keep $Name = $cur"; return }
  Write-Step "set $Name = $want (was $(if ($null -ne $cur) { $cur } else { 'unset' }))"
  if ($DryRun) { return }
  if (-not $rec) { Set-Value $StateRoot $Name "$(if ($null -ne $cur) { $cur } else { '-' })|$want" 'String' }
  Set-Value $RegistryRoot $Name $want 'DWord'
}

function Restore-Policy([string]$Name) {
  $rec = Get-Record $Name
  if (-not $rec) { return }
  $cur = Get-Value $RegistryRoot $Name
  if ($null -eq $cur -or [string]$cur -ne $rec.Set) {
    Write-Warning "$Name was changed since this script set it ($(if ($null -ne $cur) { $cur } else { 'unset' }) instead of $($rec.Set)): left as it is."
  } elseif ($null -eq $rec.Prev) {
    Write-Step "remove $Name"
    if (-not $DryRun) { Remove-Value $RegistryRoot $Name }
  } else {
    Write-Step "restore $Name = $($rec.Prev)"
    if (-not $DryRun) { Set-Value $RegistryRoot $Name ([int]$rec.Prev) 'DWord' }
  }
  if (-not $DryRun) { Remove-Value $StateRoot $Name }
}

function Restore-Forcelist {
  $ours = Get-Value $StateRoot 'Forcelist'
  if (-not $ours) { return }
  $name, $value = ([string]$ours).Split('=', 2)
  $entry = Get-ForceEntries | Where-Object { $_.Name -eq $name }
  if ($entry -and $entry.Value -eq $value) {
    Write-Step "remove ExtensionInstallForcelist\$name ($value)"
    if (-not $DryRun) { Remove-ItemProperty -Path $ForceKey -Name $name }
  } else {
    Write-Warning "ExtensionInstallForcelist\$name no longer holds ${value}: left as it is."
  }
  if (-not $DryRun) { Remove-Value $StateRoot 'Forcelist' }
}

if ($PSCmdlet.ParameterSetName -eq 'Status') { Show-Status; return }
Assert-Admin

if ($Apply) {
  # Check the ID before changing anything.
  $owned = Get-Value $StateRoot 'Forcelist'
  if ($ExtensionId -and $owned -and ([string]$owned).Split('=', 2)[1] -ne "$ExtensionId;$UpdateUrl") {
    throw "This script already installed another extension ID ($owned). Run -Undo first, then -Apply with the new ID. Nothing was changed."
  }
  foreach ($n in 'DeveloperToolsAvailability', 'IncognitoModeAvailability', 'TorDisabled', 'BrowserGuestModeEnabled') { Set-Policy $n }
  if ($AllowNewProfiles) { Restore-Policy 'BrowserAddPersonEnabled' } else { Set-Policy 'BrowserAddPersonEnabled' }
  if ($BlockDangerousDownloads) { Set-Policy 'DownloadRestrictions' } else { Restore-Policy 'DownloadRestrictions' }
  foreach ($n in $Extras) { if ($KeepBraveExtras) { Restore-Policy $n } else { Set-Policy $n } }
  if ($ExtensionId) {
    $value = "$ExtensionId;$UpdateUrl"
    $entries = Get-ForceEntries
    if ($entries | Where-Object { $_.Value -like "$ExtensionId;*" -or $_.Value -eq $ExtensionId }) {
      Write-Host "forcelist already contains $ExtensionId"
    } else {
      $next = 1
      while ($entries.Name -contains [string]$next) { $next++ }
      Write-Step "add ExtensionInstallForcelist\$next = $value"
      if (-not $DryRun) {
        Set-Value $ForceKey ([string]$next) $value 'String'
        Set-Value $StateRoot 'Forcelist' "$next=$value" 'String'
      }
    }
  } elseif (-not (Get-Value $StateRoot 'Forcelist')) {
    Write-Warning 'No -ExtensionId: policies set, but Profile Lock is not force-installed (users can remove it).'
  }
}

if ($NewProfiles -eq 'Allow') {
  if (-not (Get-Record 'BrowserAddPersonEnabled') -and (Get-Value $RegistryRoot 'BrowserAddPersonEnabled') -eq 0) {
    throw 'BrowserAddPersonEnabled = 0 was not set by this script: left as it is. Ask whoever manages that policy to allow new profiles.'
  }
  Restore-Policy 'BrowserAddPersonEnabled'
}
if ($NewProfiles -eq 'Block') { Set-Policy 'BrowserAddPersonEnabled' }

if ($Undo) {
  foreach ($n in $Policies.Keys) { Restore-Policy $n }
  Restore-Forcelist
}

if (-not $DryRun) {
  Remove-KeyIfEmpty $ForceKey
  Remove-KeyIfEmpty $RegistryRoot
  Remove-KeyIfEmpty $StateRoot
  Write-Host ''; Show-Status; Write-Host ''
  Write-Host 'Restart Brave completely (close every window, check the tray) to apply.'
}
