<#
.SYNOPSIS
  Sets up Profile Lock in every Brave profile of a PC from one setup file.

.DESCRIPTION
  Reads a setup file (JSON, format "spqrk-profile-lock-setup", see playbooks/profile-lock-setup.md),
  turns every plain PIN into a PBKDF2-SHA256 record (the PINs themselves are never stored),
  and writes the setups into the extension's admin policy (managed storage):

    <RegistryRoot>\3rdparty\extensions\<ExtensionId>\policy  profiles = <JSON>

  With -Open it then opens each Brave profile once on
  chrome-extension://<id>/pages/options.html?setup=<name>; a profile without any PIN takes its
  setup at once, a profile that already has a PIN asks for it and for a confirmation.
  If the file has a "browser" section, brave-lockdown.ps1 -Apply runs with those switches first.

  The setup policy stays in place (re-running -Open sets a profile up again) until -Clear.
  It holds PIN hashes, readable by every Windows user of the PC, like the profiles' own
  storage: 4-12 digit PINs keep normal users out, not someone who copies the registry.

.EXAMPLE
  .\profile-lock-setup.ps1 -SetupFile .\praxis.json -DryRun
.EXAMPLE
  .\profile-lock-setup.ps1 -SetupFile .\praxis.json -Open
.EXAMPLE
  .\profile-lock-setup.ps1 -Status
.EXAMPLE
  .\profile-lock-setup.ps1 -Clear -ExtensionId abcdefghijklmnopabcdefghijklmnop
#>
[CmdletBinding(DefaultParameterSetName = 'Status')]
param(
  [Parameter(ParameterSetName = 'Apply', Mandatory)] [string]$SetupFile,
  [Parameter(ParameterSetName = 'Apply')] [switch]$Open,
  [Parameter(ParameterSetName = 'Clear', Mandatory)] [switch]$Clear,
  [Parameter(ParameterSetName = 'Status')] [switch]$Status,
  # Taken from the setup file ("extensionId") when not given.
  [ValidatePattern('^[a-p]{32}$')] [string]$ExtensionId,
  # Machine: HKLM, every Windows user (needs an elevated shell). User: HKCU, this Windows user
  # only (Windows also protects HKCU\Software\Policies: elevated as well).
  [ValidateSet('Machine', 'User')] [string]$Scope = 'Machine',
  [switch]$DryRun,
  # Tests point these at scratch keys and folders.
  [string]$RegistryRoot,
  [string]$StateRoot,
  [string]$UserDataDir = (Join-Path $env:LOCALAPPDATA 'BraveSoftware\Brave-Browser\User Data'),
  [string]$BraveExe
)
$ErrorActionPreference = 'Stop'
$Format = 'spqrk-profile-lock-setup'
$IdleChoices = 1, 2, 5, 10, 15, 30, 60
$WindowChoices = 5, 10, 15, 30, 60
$Keys = 'label', 'lockEnabled', 'idleMin', 'profilePin', 'adminPin', 'blockDownloads', 'windowAllowed', 'windowMin', 'allowList'
$Iterations = 210000

if (-not $RegistryRoot) {
  $RegistryRoot = if ($Scope -eq 'Machine') { 'HKLM:\SOFTWARE\Policies\BraveSoftware\Brave' } else { 'HKCU:\SOFTWARE\Policies\BraveSoftware\Brave' }
  $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole('Administrators')
  if (-not $isAdmin -and -not $DryRun -and -not $Status) { throw 'Run this in an elevated PowerShell (policy keys are admin-only).' }
}
$ExtRoot = Join-Path $RegistryRoot '3rdparty\extensions'

function New-PinRecord([string]$Pin) {
  $salt = New-Object byte[] 16
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($salt)
  $kdf = New-Object Security.Cryptography.Rfc2898DeriveBytes($Pin, $salt, $Iterations, [Security.Cryptography.HashAlgorithmName]::SHA256)
  $hex = { param($b) ($b | ForEach-Object { $_.ToString('x2') }) -join '' }
  [ordered]@{ salt = (& $hex $salt); iter = $Iterations; hash = (& $hex $kdf.GetBytes(32)) }
}

function Get-Prop($Obj, [string]$Name) {
  if ($null -ne $Obj -and $Obj.PSObject.Properties.Name -contains $Name) { return $Obj.$Name }
  return $null
}

# One profile: defaults + its own fields, checked like the extension checks them (lib/setup.js),
# plain PINs replaced by records. Returns an ordered hashtable or throws with the reason.
function ConvertTo-Setup($Defaults, $Entry) {
  $s = [ordered]@{ label = ''; lockEnabled = $false; idleMin = 5; profilePin = $null; adminPin = $null; blockDownloads = $false; windowAllowed = $false; windowMin = 10; allowList = @() }
  foreach ($src in @($Defaults, $Entry)) {
    if ($null -eq $src) { continue }
    foreach ($p in $src.PSObject.Properties) {
      if ($p.Name -in 'name', 'braveProfile') { continue }
      if ($p.Name -notin $Keys) { throw "unknown field '$($p.Name)'" }
      $s[$p.Name] = $p.Value
    }
  }
  if ($s.label -isnot [string] -or $s.label.Trim().Length -gt 40) { throw "'label' must be text of at most 40 characters" }
  $s.label = $s.label.Trim()
  foreach ($k in 'lockEnabled', 'blockDownloads', 'windowAllowed') { if ($s[$k] -isnot [bool]) { throw "'$k' must be true or false" } }
  if ($s.idleMin -isnot [int] -or $s.idleMin -notin $IdleChoices) { throw "'idleMin' must be one of $($IdleChoices -join ', ')" }
  if ($s.windowMin -isnot [int] -or $s.windowMin -notin $WindowChoices) { throw "'windowMin' must be one of $($WindowChoices -join ', ')" }
  $list = @($s.allowList)
  foreach ($e in $list) { if ($e -isnot [string] -or $e -match '\s' -or $e.Contains('#')) { throw "'allowList' entry '$e' is not a site or address" } }
  if ($list.Count -gt 100) { throw "'allowList' has more than 100 entries" }
  $s.allowList = $list
  foreach ($k in 'profilePin', 'adminPin') {
    $v = $s[$k]
    if ($null -eq $v) { continue }
    if ($v -is [string]) {
      if ($v -notmatch '^\d{4,12}$') { throw "'$k' must be 4-12 digits" }
      $s[$k] = New-PinRecord $v
    } elseif ((Get-Prop $v 'salt') -match '^[0-9a-f]{32}$' -and (Get-Prop $v 'hash') -match '^[0-9a-f]{64}$' -and (Get-Prop $v 'iter') -is [int]) {
      $s[$k] = [ordered]@{ salt = $v.salt; iter = $v.iter; hash = $v.hash } # from an export
    } else { throw "'$k' must be a PIN (4-12 digits) or an exported PIN record" }
  }
  if ($s.lockEnabled -and -not $s.profilePin) { throw "'lockEnabled' needs a 'profilePin'" }
  if ($s.blockDownloads -and -not $s.profilePin -and -not $s.adminPin) { throw "'blockDownloads' needs an 'adminPin' (or a 'profilePin')" }
  if (-not $s.blockDownloads) { $s.windowAllowed = $false }
  foreach ($k in 'profilePin', 'adminPin') { if ($null -eq $s[$k]) { $s.Remove($k) } } # absent = no PIN (the schema wants objects)
  $s
}

# Brave profiles: folder -> display name, from "Local State".
function Get-BraveProfiles {
  $ls = Join-Path $UserDataDir 'Local State'
  if (-not (Test-Path -LiteralPath $ls)) { return @() }
  $j = [IO.File]::ReadAllText($ls, [Text.Encoding]::UTF8) | ConvertFrom-Json
  $cache = Get-Prop (Get-Prop $j 'profile') 'info_cache'
  if (-not $cache) { return @() }
  foreach ($p in $cache.PSObject.Properties) { [pscustomobject]@{ Dir = $p.Name; Name = (Get-Prop $p.Value 'name') } }
}

function Find-Brave {
  if ($BraveExe) { return $BraveExe }
  $app = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\brave.exe'
  if (Test-Path $app) { $p = (Get-ItemProperty $app).'(default)'; if ($p -and (Test-Path -LiteralPath $p)) { return $p } }
  foreach ($p in "$env:ProgramFiles\BraveSoftware\Brave-Browser\Application\brave.exe", "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\Application\brave.exe") {
    if (Test-Path -LiteralPath $p) { return $p }
  }
  throw 'brave.exe not found (pass -BraveExe).'
}

function Remove-KeyIfEmpty([string]$Path) {
  if ((Test-Path $Path) -and -not (Get-ChildItem $Path) -and -not (Get-Item $Path).Property) { Remove-Item $Path }
}

# ---------- Status ----------
if ($PSCmdlet.ParameterSetName -eq 'Status') {
  $ids = if ($ExtensionId) { @($ExtensionId) } elseif (Test-Path $ExtRoot) { Get-ChildItem $ExtRoot | ForEach-Object { $_.PSChildName } } else { @() }
  $found = $false
  foreach ($id in $ids) {
    $key = Join-Path $ExtRoot "$id\policy"
    $raw = if (Test-Path $key) { (Get-ItemProperty $key -ErrorAction SilentlyContinue).profiles } else { $null }
    if (-not $raw) { continue }
    $found = $true
    "Extension $id - setups in $key"
    $sets = $raw | ConvertFrom-Json
    foreach ($p in $sets.PSObject.Properties) {
      $v = $p.Value
      '  {0,-20} lock={1} profilePIN={2} adminPIN={3} downloadsBlocked={4} window={5} exceptions={6}' -f $p.Name, $v.lockEnabled, [bool]$v.profilePin, [bool]$v.adminPin, $v.blockDownloads, $v.windowAllowed, @($v.allowList).Count
    }
  }
  if (-not $found) { "No Profile Lock setups under $ExtRoot." }
  ''
  'Brave profiles (folder = name):'
  Get-BraveProfiles | ForEach-Object { '  {0} = {1}' -f $_.Dir, $_.Name }
  return
}

# ---------- Clear ----------
if ($Clear) {
  if (-not $ExtensionId) { throw 'Pass -ExtensionId.' }
  $key = Join-Path $ExtRoot "$ExtensionId\policy"
  if (-not (Test-Path $key) -or $null -eq (Get-ItemProperty $key -ErrorAction SilentlyContinue).profiles) { "Nothing to clear under $key."; return }
  if ($DryRun) { "[dry-run] remove $key\profiles"; return }
  Remove-ItemProperty $key -Name profiles
  foreach ($p in $key, (Join-Path $ExtRoot $ExtensionId), $ExtRoot, (Join-Path $RegistryRoot '3rdparty')) { Remove-KeyIfEmpty $p }
  "Removed the setups. Profiles keep what they already applied."
  return
}

# ---------- Apply ----------
$file = [IO.File]::ReadAllText((Resolve-Path -LiteralPath $SetupFile), [Text.Encoding]::UTF8) | ConvertFrom-Json
if ((Get-Prop $file 'format') -ne $Format) { throw "Not a Profile Lock setup file (format must be '$Format')." }
$extId = if ($ExtensionId) { $ExtensionId } else { [string](Get-Prop $file 'extensionId') }
if ($extId -notmatch '^[a-p]{32}$') { throw 'Extension ID missing or invalid: pass -ExtensionId or set "extensionId" in the file.' }
$profiles = @(Get-Prop $file 'profiles')
if (-not $profiles.Count) { throw "The setup file has no 'profiles'." }

$setups = [ordered]@{}
$rows = @()
foreach ($p in $profiles) {
  $name = [string](Get-Prop $p 'name')
  if (-not $name.Trim()) { throw 'Every profile needs a "name".' }
  $name = $name.Trim()
  if ($setups.Contains($name)) { throw "Profile name '$name' appears twice." }
  try { $setups[$name] = ConvertTo-Setup (Get-Prop $file 'defaults') $p } catch { throw "Profile '$name': $($_.Exception.Message)" }
  $brave = Get-Prop $p 'braveProfile'; if (-not $brave) { $brave = $name }
  $rows += [pscustomobject]@{ Name = $name; BraveProfile = $brave }
}
$json = $setups | ConvertTo-Json -Depth 6 -Compress

# Browser policies first (forcelist installs the extension), when the file asks for them.
$browser = Get-Prop $file 'browser'
if ($browser) {
  $lockdown = @{ Apply = $true; ExtensionId = $extId; DryRun = $DryRun }
  foreach ($k in 'BlockDangerousDownloads', 'AllowNewProfiles', 'KeepBraveExtras') { if ((Get-Prop $browser ($k.Substring(0, 1).ToLower() + $k.Substring(1))) -eq $true) { $lockdown[$k] = $true } }
  if ($PSBoundParameters.ContainsKey('RegistryRoot')) { $lockdown.RegistryRoot = $RegistryRoot }
  if ($StateRoot) { $lockdown.StateRoot = $StateRoot }
  & (Join-Path $PSScriptRoot 'brave-lockdown.ps1') @lockdown
}

$key = Join-Path $ExtRoot "$extId\policy"
if ($DryRun) { "[dry-run] set $key\profiles = <$($setups.Count) setups, $($json.Length) chars, PINs hashed>" }
else {
  if (-not (Test-Path $key)) { New-Item $key -Force | Out-Null }
  New-ItemProperty $key -Name profiles -PropertyType String -Value $json -Force | Out-Null
  "Wrote $($setups.Count) setup(s) to $key."
}

# Which Brave profile takes which setup.
$known = @(Get-BraveProfiles)
foreach ($r in $rows) {
  $m = $known | Where-Object { $_.Name -eq $r.BraveProfile -or $_.Dir -eq $r.BraveProfile } | Select-Object -First 1
  $r | Add-Member Dir $(if ($m) { $m.Dir } else { $null })
  $s = $setups[$r.Name]
  $r | Add-Member Summary ('lock={0} downloadsBlocked={1} window={2} exceptions={3}' -f $s.lockEnabled, $s.blockDownloads, $(if ($s.windowAllowed) { "$($s.windowMin) min" } else { 'no' }), @($s.allowList).Count)
}
$rows | Format-Table Name, BraveProfile, Dir, Summary -AutoSize | Out-String -Width 200

$missing = @($rows | Where-Object { -not $_.Dir })
if ($missing.Count) {
  "No Brave profile found for: $(($missing | ForEach-Object { $_.BraveProfile }) -join ', '). Existing: $((@($known | ForEach-Object { $_.Name })) -join ', ')."
  'Create those profiles in Brave (or fix "braveProfile"), then run again with -Open.'
}

if ($Open) {
  $exe = Find-Brave
  foreach ($r in ($rows | Where-Object { $_.Dir })) {
    $url = "chrome-extension://$extId/pages/options.html?setup=$([uri]::EscapeDataString($r.Name))"
    $argLine = "--profile-directory=`"$($r.Dir)`" `"$url`""
    if ($DryRun) { "[dry-run] $exe $argLine"; continue }
    Start-Process -FilePath $exe -ArgumentList $argLine
    "Opened '$($r.BraveProfile)' ($($r.Dir)) with setup '$($r.Name)'."
    Start-Sleep -Seconds 3
  }
  if (-not $DryRun) { 'Check each window: "Vorlage ... uebernommen" (a profile that already has a PIN asks for it, then for "Uebernehmen").' }
}
if (-not $DryRun) { 'Delete the setup file now if it holds plain PINs.' }
