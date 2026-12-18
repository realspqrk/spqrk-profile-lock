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

  -Undo removes exactly these values and only this extension's forcelist entry. Brave
  uninstalls a policy-installed extension once it leaves the forcelist, and that deletes
  its PINs and settings in every profile (the "PIN forgotten" reset).

  Brave applies changes after a full restart (close every Brave window, check the tray).

.EXAMPLE
  .\brave-lockdown.ps1 -Apply -ExtensionId abcdefghijklmnopabcdefghijklmnop -DryRun
.EXAMPLE
  .\brave-lockdown.ps1 -Apply -ExtensionId abcdefghijklmnopabcdefghijklmnop -BlockDangerousDownloads
.EXAMPLE
  .\brave-lockdown.ps1 -Undo -ExtensionId abcdefghijklmnopabcdefghijklmnop
.EXAMPLE
  .\brave-lockdown.ps1 -Status
#>
[CmdletBinding(DefaultParameterSetName = 'Status')]
param(
  [Parameter(ParameterSetName = 'Apply', Mandatory)] [switch]$Apply,
  [Parameter(ParameterSetName = 'Undo', Mandatory)] [switch]$Undo,
  [Parameter(ParameterSetName = 'Status')] [switch]$Status,
  [Parameter(ParameterSetName = 'Apply')] [Parameter(ParameterSetName = 'Undo')]
  [ValidatePattern('^[a-p]{32}$')] [string]$ExtensionId,
  [Parameter(ParameterSetName = 'Apply')] [switch]$BlockDangerousDownloads,
  [Parameter(ParameterSetName = 'Apply')] [switch]$AllowNewProfiles,
  [switch]$DryRun,
  # Tests point this at a scratch HKCU key; production is the machine-wide policy key.
  [string]$RegistryRoot = 'HKLM:\SOFTWARE\Policies\BraveSoftware\Brave'
)
$ErrorActionPreference = 'Stop'
$UpdateUrl = 'https://clients2.google.com/service/update2/crx'
$Managed = @('DeveloperToolsAvailability', 'IncognitoModeAvailability', 'TorDisabled', 'BrowserGuestModeEnabled', 'BrowserAddPersonEnabled', 'DownloadRestrictions')
$ForceKey = Join-Path $RegistryRoot 'ExtensionInstallForcelist'

function Write-Step([string]$Text) { if ($DryRun) { Write-Host "[dry-run] $Text" } else { Write-Host $Text } }

function Assert-Admin {
  if ($RegistryRoot -notlike 'HKLM:*') { return }
  $p = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
  if (-not $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) -and -not $DryRun) {
    throw 'Run this from an elevated PowerShell (Run as administrator).'
  }
}

function Get-ForceEntries {
  if (-not (Test-Path $ForceKey)) { return @() }
  $item = Get-ItemProperty $ForceKey
  @($item.PSObject.Properties | Where-Object { $_.Name -match '^\d+$' } | ForEach-Object { [pscustomobject]@{ Name = $_.Name; Value = [string]$_.Value } })
}

function Set-Dword([string]$Name, [int]$Value) {
  Write-Step "set $Name = $Value"
  if ($DryRun) { return }
  if (-not (Test-Path $RegistryRoot)) { New-Item -Path $RegistryRoot -Force | Out-Null }
  New-ItemProperty -Path $RegistryRoot -Name $Name -Value $Value -PropertyType DWord -Force | Out-Null
}

function Show-Status {
  Write-Host "Policy key: $RegistryRoot"
  if (-not (Test-Path $RegistryRoot)) { Write-Host '  (not present)'; return }
  $item = Get-ItemProperty $RegistryRoot
  foreach ($n in $Managed) {
    $v = $item.PSObject.Properties[$n]
    Write-Host ('  {0,-28} {1}' -f $n, $(if ($v) { $v.Value } else { '-' }))
  }
  $entries = Get-ForceEntries
  Write-Host ('  ExtensionInstallForcelist    {0}' -f $(if ($entries) { ($entries | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join '; ' } else { '-' }))
}

if ($PSCmdlet.ParameterSetName -eq 'Status') { Show-Status; return }
Assert-Admin

if ($Apply) {
  Set-Dword 'DeveloperToolsAvailability' 0
  Set-Dword 'IncognitoModeAvailability' 1
  Set-Dword 'TorDisabled' 1
  Set-Dword 'BrowserGuestModeEnabled' 0
  if (-not $AllowNewProfiles) { Set-Dword 'BrowserAddPersonEnabled' 0 }
  if ($BlockDangerousDownloads) { Set-Dword 'DownloadRestrictions' 1 }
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
        if (-not (Test-Path $ForceKey)) { New-Item -Path $ForceKey -Force | Out-Null }
        New-ItemProperty -Path $ForceKey -Name ([string]$next) -Value $value -PropertyType String -Force | Out-Null
      }
    }
  } else {
    Write-Warning 'No -ExtensionId: policies set, but Profile Lock is not force-installed (users can remove it).'
  }
}

if ($Undo) {
  if (Test-Path $RegistryRoot) {
    $item = Get-ItemProperty $RegistryRoot
    foreach ($n in $Managed) {
      if ($item.PSObject.Properties[$n]) {
        Write-Step "remove $n"
        if (-not $DryRun) { Remove-ItemProperty -Path $RegistryRoot -Name $n }
      }
    }
  }
  if ($ExtensionId) {
    foreach ($e in (Get-ForceEntries | Where-Object { $_.Value -like "$ExtensionId;*" -or $_.Value -eq $ExtensionId })) {
      Write-Step "remove ExtensionInstallForcelist\$($e.Name) ($($e.Value))"
      if (-not $DryRun) { Remove-ItemProperty -Path $ForceKey -Name $e.Name }
    }
  }
  if (-not $DryRun -and (Test-Path $ForceKey) -and -not (Get-ForceEntries)) { Remove-Item $ForceKey }
  if (-not $DryRun -and (Test-Path $RegistryRoot)) {
    $left = (Get-Item $RegistryRoot)
    if ($left.ValueCount -eq 0 -and $left.SubKeyCount -eq 0) { Remove-Item $RegistryRoot }
  }
}

if (-not $DryRun) { Write-Host ''; Show-Status; Write-Host ''; Write-Host 'Restart Brave completely (close every window, check the tray) to apply.' }
