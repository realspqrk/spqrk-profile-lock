<#
.SYNOPSIS
  Sets up Profile Lock in every Brave profile of a PC from one setup file. Two steps:
    -Install  (elevated)  checks everything, then browser policies + the setups (PINs hashed)
    -Open     (NOT elevated, as the Windows user who uses Brave)  opens each profile on its setup

.DESCRIPTION
  The setup file (JSON, format "spqrk-profile-lock-setup"; playbooks/profile-lock-setup.md)
  names every Brave profile of the PC: each one gets a setup, or is listed in
  "unmanagedProfiles". -Install refuses before writing anything when the file, a PIN, a
  download exception, a Brave profile mapping or the extension ID is wrong.

  -Install writes, in this order:
    1. browser policies through brave-lockdown.ps1 -Apply (only if the file has "browser"),
    2. the setups, every plain PIN as a PBKDF2-SHA256 record (210000 iterations; the PINs
       themselves are never stored), as the extension's admin policy:
       <RegistryRoot>\3rdparty\extensions\<ExtensionId>\policy  profiles = <JSON>

  -Open starts Brave once per profile on chrome-extension://<id>/pages/options.html?setup=<name>.
  A profile without any PIN takes its setup at once; one that has a PIN asks for it (and for
  the profile PIN first if the profile is locked), then for a confirmation.

  The stored setups hold PIN hashes, readable by every Windows user of the PC, like the
  profiles' own storage: 4-12 digit PINs keep normal users out, not someone who copies the
  registry. They stay until -Clear (re-running -Open sets a profile up again).

.EXAMPLE
  .\profile-lock-setup.ps1 -Install -SetupFile .\praxis.json -DryRun
.EXAMPLE
  .\profile-lock-setup.ps1 -Install -SetupFile .\praxis.json
.EXAMPLE
  .\profile-lock-setup.ps1 -Open -SetupFile .\praxis.json
.EXAMPLE
  .\profile-lock-setup.ps1 -Status
.EXAMPLE
  .\profile-lock-setup.ps1 -Clear -ExtensionId abcdefghijklmnopabcdefghijklmnop
#>
[CmdletBinding(DefaultParameterSetName = 'Status')]
param(
  [Parameter(ParameterSetName = 'Install', Mandatory)] [switch]$Install,
  [Parameter(ParameterSetName = 'Open', Mandatory)] [switch]$Open,
  [Parameter(ParameterSetName = 'Install', Mandatory)]
  [Parameter(ParameterSetName = 'Open', Mandatory)] [string]$SetupFile,
  # -Open: only these setups (names), e.g. to repeat one profile.
  [Parameter(ParameterSetName = 'Open')] [string[]]$Only,
  [Parameter(ParameterSetName = 'Clear', Mandatory)] [switch]$Clear,
  [Parameter(ParameterSetName = 'Status')] [switch]$Status,
  # Taken from the setup file ("extensionId") when not given.
  [string]$ExtensionId,
  # Machine: HKLM, every Windows user. User: HKCU, this Windows user only (no "browser"
  # section then: browser policies are machine-wide). Both need an elevated shell to write.
  [ValidateSet('Machine', 'User')] [string]$Scope = 'Machine',
  [switch]$DryRun,
  # Tests point these at scratch keys and folders.
  [string]$RegistryRoot,
  [string]$StateRoot,
  [string]$UserDataDir = (Join-Path $env:LOCALAPPDATA 'BraveSoftware\Brave-Browser\User Data'),
  [string]$BraveExe,
  # Tests only, with -DryRun: treat this shell as not elevated.
  [switch]$AssumeNotElevated
)
$ErrorActionPreference = 'Stop'
$Format = 'spqrk-profile-lock-setup'
$IdleChoices = 1, 2, 5, 10, 15, 30, 60, 120, 240, 480, 0  # minutes; 0 = never (extension/lib/idle.js)
$WindowChoices = 5, 10, 15, 30, 60
$Keys = 'label', 'lockEnabled', 'idleMin', 'profilePin', 'adminPin', 'blockDownloads', 'windowAllowed', 'windowMin', 'allowList'
$TopKeys = 'format', 'extensionId', 'browser', 'defaults', 'profiles', 'unmanagedProfiles', 'comment'
$BrowserKeys = @{ blockDangerousDownloads = 'BlockDangerousDownloads'; allowNewProfiles = 'AllowNewProfiles'; keepBraveExtras = 'KeepBraveExtras' }
$Iterations = 210000
$IterMin = 100000; $IterMax = 2000000 # as extension/lib/setup.js

$elevated = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($AssumeNotElevated) { # test hook: only for dry runs, so Brave is never started with admin rights
  if (-not $DryRun) { throw '-AssumeNotElevated works only with -DryRun.' }
  $elevated = $false
}
$customRoot = [bool]$RegistryRoot
if (-not $RegistryRoot) {
  $RegistryRoot = if ($Scope -eq 'Machine') { 'HKLM:\SOFTWARE\Policies\BraveSoftware\Brave' } else { 'HKCU:\SOFTWARE\Policies\BraveSoftware\Brave' }
}
$ExtRoot = Join-Path $RegistryRoot '3rdparty\extensions'
# Where -Install records which Brave folder each setup is for (the policy itself has no room).
$MapRoot = if ($StateRoot) { Join-Path $StateRoot 'Setup' } elseif ($Scope -eq 'Machine') { 'HKLM:\SOFTWARE\SPQRK\ProfileLock\Setup' } else { 'HKCU:\Software\SPQRK\ProfileLock\Setup' }
# One absolute form everywhere. A trailing backslash would escape the closing quote on Brave's
# command line, so it goes (a drive root keeps it and is doubled when quoted, see $dataArg).
# (Relative to PowerShell's location, which [IO.Path]::GetFullPath would not see.)
$UserDataDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($UserDataDir)
if ($UserDataDir.Length -gt 3) { $UserDataDir = $UserDataDir.TrimEnd('\', '/') }
# For printed commands: a single-quoted PowerShell argument. PowerShell takes the typographic
# single quotes as quotes too, so each of them is doubled as well.
function Format-Arg([string]$Text) { "'" + ($Text -replace "(['\u2018\u2019\u201A\u201B])", '$1$1') + "'" }
function Test-Same([string]$A, [string]$B) { [string]::Equals($A, $B, [StringComparison]::Ordinal) }
function Test-In([string]$Item, [string[]]$List) { foreach ($x in $List) { if (Test-Same $x $Item) { return $true } }; return $false }
# JavaScript's trim() (the extension trims names and labels with it), not .NET's.
$JsSpace = '[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'
function Get-JsTrim([string]$Text) { $Text -replace "\A$JsSpace+|$JsSpace+\z", '' }

# Names compared ordinally, as the extension does (Object.hasOwn): no case or Unicode folding.
function Find-Prop($Obj, [string]$Name) {
  if ($null -eq $Obj -or $Obj -isnot [psobject]) { return $null }
  foreach ($p in $Obj.PSObject.Properties) { if ([string]::Equals($p.Name, $Name, [StringComparison]::Ordinal)) { return $p } }
  return $null
}
function Get-Prop($Obj, [string]$Name) {
  $p = Find-Prop $Obj $Name
  # The leading comma keeps arrays whole: PowerShell would unroll a one-element list.
  if ($p) { return , $p.Value }
  return $null
}
function Test-Prop($Obj, [string]$Name) { $null -ne (Find-Prop $Obj $Name) }
function Test-Object($Obj) { $Obj -is [System.Management.Automation.PSCustomObject] }

# ---------- checks, the same rules as the extension (lib/setup.js, lib/allowlist.js) ----------
function Test-Pin($v) { $v -is [string] -and [regex]::IsMatch($v, '\A[0-9]{4,12}\z') } # ASCII digits only, no trailing newline

# The extension (lib/allowlist.js) decides with the browser's URL parser. This mirrors it, and
# where the two parsers could differ it refuses: a refusal here costs a retry, an acceptance
# the extension refuses would stop the setup after the policies were written.
function Test-Ipv4([string]$h) {
  $parts = $h.Split('.')
  if ($parts.Count -ne 4) { return $false }
  foreach ($p in $parts) { if ($p -notmatch '\A(0|[1-9][0-9]{0,2})\z' -or [int]$p -gt 255) { return $false } }
  return $true
}
# Host names as the browser sees them: converted (IDN, full-width digits, ideographic full stop), then checked.
# A host whose last label is a number is an IPv4 address to the browser ("lab.123", "0x7f.1",
# "lab.<full-width 123>"): only the plain dotted form, typed as such, is taken.
function Test-HostName([string]$h, [switch]$Url) {
  try { $idn = New-Object Globalization.IdnMapping; $ascii = $idn.GetAscii($h).ToLowerInvariant() } catch { return $false }
  $last = ($ascii.TrimEnd('.') -split '\.')[-1]
  if ($last -match '\A([0-9]+|0x[0-9a-f]*)\z') { return (Test-Ipv4 $ascii) -and ($Url -or (Test-Same $h $ascii)) }
  if ($ascii.Length -gt 253) { return $false }
  # A bare host entry needs a dot ("lab" alone is more likely a typo); a URL may name an
  # intranet host ("http://vetlab/reports/"), as the browser allows.
  if (-not $Url -and $ascii -ne 'localhost' -and -not $ascii.Contains('.')) { return $false }
  # Labels: letters, digits, hyphens (URL hosts may also have "_", as the browser allows there).
  $labelRe = if ($Url) { '\A[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\z' } else { '\A[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\z' }
  foreach ($label in $ascii.Split('.')) { if ($label -cnotmatch $labelRe) { return $false } }
  # Punycode must decode and encode back to itself ("xn--a" is no name), and no label may start
  # with a combining mark (the browser's IDN rules refuse those).
  if ($ascii -match '(\A|\.)xn--') {
    try {
      $uni = $idn.GetUnicode($ascii)
      if (-not (Test-Same $idn.GetAscii($uni).ToLowerInvariant() $ascii)) { return $false }
      foreach ($label in $uni.Split('.')) { if ($label -and [Globalization.CharUnicodeInfo]::GetUnicodeCategory($label, 0) -in 'NonSpacingMark', 'SpacingCombiningMark', 'EnclosingMark') { return $false } }
    } catch { return $false }
  }
  return $true
}
function Test-AllowEntry([string]$e) {
  # One entry per list item: no line breaks, tabs, other control or format characters.
  if ($e -match '[\p{Cc}\p{Cf}\u2028\u2029]') { return $false }
  $s = $e.Trim()
  if (-not $s) { return $true }
  if ($s -match '\A(?i)https?://') {
    if ($s.Contains('#')) { return $false }
    # IPv6 only in its plain form: no scope ("%eth0") and no prefix ("/64"), which the browser
    # refuses. Only the host part counts: "?filter[x]=" in a query is fine.
    $authority = ([regex]::Match($s, '\A(?i)https?://([^/?#]*)')).Groups[1].Value
    if ($authority.Contains('[') -and $authority -notmatch '\A\[[0-9a-fA-F:.]+\](:[0-9]*)?\z') { return $false }
    $u = $null
    if (-not [Uri]::TryCreate($s, [UriKind]::Absolute, [ref]$u)) { return $false }
    if ($u.UserInfo) { return $false }
    if ($u.Scheme -notin 'http', 'https') { return $false }
    if ($u.HostNameType -eq [UriHostNameType]::IPv6) { return $true }
    return ($u.Host -and (Test-HostName $u.Host -Url))
  }
  $raw = ($s -replace '\A\*\.', '') -replace '/+\z', ''
  if ($raw -match '[:/?#@\\\s%]') { return $false }
  return Test-HostName $raw
}

function Test-Record($v) {
  (Test-Object $v) -and (Get-Prop $v 'salt') -is [string] -and (Get-Prop $v 'salt') -cmatch '\A[0-9a-f]{32}\z' -and
  (Get-Prop $v 'hash') -is [string] -and (Get-Prop $v 'hash') -cmatch '\A[0-9a-f]{64}\z' -and
  (Get-Prop $v 'iter') -is [int] -and (Get-Prop $v 'iter') -ge $IterMin -and (Get-Prop $v 'iter') -le $IterMax
}

function New-PinRecord([string]$Pin) {
  $salt = New-Object byte[] 16
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($salt)
  $kdf = New-Object Security.Cryptography.Rfc2898DeriveBytes($Pin, $salt, $Iterations, [Security.Cryptography.HashAlgorithmName]::SHA256)
  $hex = { param($b) ($b | ForEach-Object { $_.ToString('x2') }) -join '' }
  [ordered]@{ salt = (& $hex $salt); iter = $Iterations; hash = (& $hex $kdf.GetBytes(32)) }
}

# One profile: defaults + its own fields. Errors name the field, never a value (PINs).
# -Hash turns plain PINs into records; without it PINs stay as they are (checked only).
function ConvertTo-Setup($Defaults, $Entry, [switch]$Hash) {
  $s = [ordered]@{ label = ''; lockEnabled = $false; idleMin = 5; profilePin = $null; adminPin = $null; blockDownloads = $false; windowAllowed = $false; windowMin = 10; allowList = @() }
  foreach ($src in @(@{ Obj = $Defaults; Entry = $false }, @{ Obj = $Entry; Entry = $true })) {
    if ($null -eq $src.Obj) { continue }
    foreach ($p in $src.Obj.PSObject.Properties) {
      # Field names exactly as the extension spells them: "LockEnabled" is refused there too.
      # "name" and "braveProfile" belong to a profile entry, not to "defaults".
      if ($src.Entry -and (Test-In $p.Name 'name', 'braveProfile')) { continue }
      if (-not (Test-In $p.Name $Keys)) { throw "unknown field '$($p.Name)'$(if (-not $src.Entry) { ' in defaults' })" }
      $s[$p.Name] = $p.Value
    }
  }
  if ($s.label -isnot [string] -or $s.label -match '[\p{Cc}\p{Cf}]' -or (Get-JsTrim $s.label).Length -gt 40) { throw "'label' must be text of at most 40 characters" }
  $s.label = Get-JsTrim $s.label
  foreach ($k in 'lockEnabled', 'blockDownloads', 'windowAllowed') { if ($s[$k] -isnot [bool]) { throw "'$k' must be true or false" } }
  if ($s.idleMin -isnot [int] -or $s.idleMin -notin $IdleChoices) { throw "'idleMin' must be one of $($IdleChoices -join ', ')" }
  if ($s.windowMin -isnot [int] -or $s.windowMin -notin $WindowChoices) { throw "'windowMin' must be one of $($WindowChoices -join ', ')" }
  if ($s.allowList -isnot [array]) { throw "'allowList' must be a list: [""site"", ...]" }
  $list = @($s.allowList)
  for ($i = 0; $i -lt $list.Count; $i++) {
    if ($list[$i] -isnot [string] -or -not (Test-AllowEntry $list[$i])) { throw "'allowList' entry $($i + 1) is not a site or address" }
  }
  if ($list.Count -gt 100) { throw "'allowList' has more than 100 entries" }
  $s.allowList = $list
  foreach ($k in 'profilePin', 'adminPin') {
    $v = $s[$k]
    if ($null -eq $v) { continue }
    if ($v -is [string]) {
      if (-not (Test-Pin $v)) { throw "'$k' must be 4-12 digits (0-9)" }
      if ($Hash) { $s[$k] = New-PinRecord $v }
    } elseif (Test-Record $v) {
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
  if (-not (Test-Path -LiteralPath $ls)) { return $null }
  try { $j = [IO.File]::ReadAllText($ls, [Text.Encoding]::UTF8) | ConvertFrom-Json } catch { throw "Brave's 'Local State' in $UserDataDir cannot be read (close Brave and try again)." }
  $cache = Get-Prop (Get-Prop $j 'profile') 'info_cache'
  if (-not $cache) { return @() }
  @(foreach ($p in $cache.PSObject.Properties) { [pscustomobject]@{ Dir = $p.Name; Name = [string](Get-Prop $p.Value 'name') } })
}

# A folder name wins over a display name; a display name must be unique.
function Resolve-BraveProfile($Known, [string]$Target) {
  $byDir = @($Known | Where-Object { $_.Dir -eq $Target })
  if ($byDir.Count -eq 1) { return $byDir[0] }
  $byName = @($Known | Where-Object { $_.Name -eq $Target })
  if ($byName.Count -gt 1) { throw "Brave profile name '$Target' is used by several folders ($(($byName | ForEach-Object { $_.Dir }) -join ', ')): use the folder name in 'braveProfile'." }
  if ($byName.Count -eq 1) { return $byName[0] }
  return $null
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

function Test-PinMatch([string]$Pin, $Rec) {
  $salt = [byte[]]::new(16)
  for ($i = 0; $i -lt 16; $i++) { $salt[$i] = [Convert]::ToByte($Rec.salt.Substring($i * 2, 2), 16) }
  $kdf = New-Object Security.Cryptography.Rfc2898DeriveBytes($Pin, $salt, [int]$Rec.iter, [Security.Cryptography.HashAlgorithmName]::SHA256)
  (($kdf.GetBytes(32) | ForEach-Object { $_.ToString('x2') }) -join '') -ceq $Rec.hash
}
# Compares a checked setup from the file (plain PINs or records) with the stored one (records).
# Returns '' when they match, else the first differing field.
function Compare-Setup($File, $Stored) {
  foreach ($k in 'label', 'lockEnabled', 'idleMin', 'blockDownloads', 'windowAllowed', 'windowMin') {
    if (-not (Test-Same ([string]$File[$k]) ([string](Get-Prop $Stored $k)))) { return $k }
  }
  $list = Get-Prop $Stored 'allowList' # (Get-Prop returns a list whole: no @() around it)
  $mine = @($File.allowList)
  if ($mine.Count -ne @($list).Count) { return 'allowList' }
  for ($i = 0; $i -lt $mine.Count; $i++) { if (-not (Test-Same $mine[$i] @($list)[$i])) { return 'allowList' } }
  foreach ($k in 'profilePin', 'adminPin') {
    $f = $File[$k]; $st = Get-Prop $Stored $k
    if (($null -eq $f) -ne ($null -eq $st)) { return $k }
    if ($null -eq $f) { continue }
    if (-not (Test-Record $st)) { return $k }
    if ($f -is [string]) { if (-not (Test-PinMatch $f $st)) { return $k } }
    elseif (-not (Test-Same $f.salt $st.salt) -or $f.iter -ne $st.iter -or -not (Test-Same $f.hash $st.hash)) { return $k }
  }
  ''
}

function Find-OddName($Node) {
  if ($Node -is [System.Management.Automation.PSCustomObject]) {
    foreach ($p in $Node.PSObject.Properties) {
      if ($p.Name -cnotmatch '\A[A-Za-z]+\z') { return ($p.Name -replace '[^\x20-\x7e]', '?') }
      $r = Find-OddName $p.Value
      if ($null -ne $r) { return $r }
    }
  } elseif ($Node -is [array]) {
    foreach ($x in $Node) { $r = Find-OddName $x; if ($null -ne $r) { return $r } }
  }
  return $null
}

# Reads and checks the whole setup file. Never prints its content: a JSON error could quote PINs.
function Read-SetupFile([switch]$Hash) {
  $path = Resolve-Path -LiteralPath $SetupFile -ErrorAction SilentlyContinue
  if (-not $path) { throw "Setup file not found: $SetupFile" }
  $text = [IO.File]::ReadAllText($path, [Text.Encoding]::UTF8)
  # Strict JSON first, as the extension reads it (ConvertFrom-Json also takes 'single quotes'
  # and unquoted names, which the settings page would refuse).
  $strict = $true
  try { [void][Windows.Data.Json.JsonValue, Windows.Data.Json, ContentType = WindowsRuntime] } catch { $strict = $false }
  if ($strict) { try { [void][Windows.Data.Json.JsonValue]::Parse($text.TrimStart([char]0xFEFF)) } catch { $text = $null } }
  try { $file = if ($null -ne $text) { $text | ConvertFrom-Json -ErrorAction Stop } } catch { $file = $null }
  if (-not (Test-Object $file)) { throw 'The setup file is not valid JSON (check commas, quotes and brackets in an editor; its content is not shown here because it holds PINs).' }
  # Every field name in the file is plain ASCII letters: an invisible character (soft hyphen,
  # zero-width space) in "defaults" must not make a lookalike that silently drops the PINs.
  $odd = Find-OddName $file
  if ($null -ne $odd) { throw "A field name in the file contains characters other than letters (an invisible one, or a typo?): near '$odd'." }
  $fmt = Get-Prop $file 'format'
  if ($fmt -isnot [string] -or -not (Test-Same $fmt $Format)) { throw "Not a Profile Lock setup file (""format"" must be ""$Format"")." }
  foreach ($p in $file.PSObject.Properties) { if (-not (Test-In $p.Name $TopKeys)) { throw "Unknown top-level field '$($p.Name)' (allowed: $($TopKeys -join ', '))." } }
  $id = if ($ExtensionId) { $ExtensionId } else { [string](Get-Prop $file 'extensionId') }
  if ($id -cnotmatch '\A[a-p]{32}\z') { throw 'Extension ID missing or invalid (still the placeholder?): put the 32-letter Chrome Web Store ID into "extensionId" or pass -ExtensionId.' }

  $browser = Get-Prop $file 'browser'
  $switches = @{}
  if (Test-Prop $file 'browser') {
    if (-not (Test-Object $browser)) { throw '"browser" must be an object, e.g. { "blockDangerousDownloads": true }.' }
    foreach ($p in $browser.PSObject.Properties) {
      if (-not (Test-In $p.Name @($BrowserKeys.Keys))) { throw "Unknown browser option '$($p.Name)' (allowed: $($BrowserKeys.Keys -join ', '))." }
      if ($p.Value -isnot [bool]) { throw "Browser option '$($p.Name)' must be true or false." }
      if ($p.Value) { $switches[$BrowserKeys[$p.Name]] = $true }
    }
  }
  $defaults = Get-Prop $file 'defaults'
  if ((Test-Prop $file 'defaults') -and -not (Test-Object $defaults)) { throw '"defaults" must be an object.' }
  $list = Get-Prop $file 'profiles'
  if (-not (Test-Prop $file 'profiles') -or $list -isnot [array] -or $list.Count -eq 0) { throw 'The setup file needs "profiles": [ { "name": ... }, ... ].' }
  $unmanaged = @()
  if (Test-Prop $file 'unmanagedProfiles') {
    $u = Get-Prop $file 'unmanagedProfiles'
    if ($u -isnot [array] -or @($u | Where-Object { $_ -isnot [string] }).Count) { throw '"unmanagedProfiles" must be a list of Brave profile names or folders.' }
    $unmanaged = @($u)
  }

  $setups = [ordered]@{}
  $rows = @()
  foreach ($p in $list) {
    if (-not (Test-Object $p)) { throw 'Every entry in "profiles" must be an object with a "name".' }
    $name = Get-Prop $p 'name'
    if ($name -isnot [string] -or -not (Get-JsTrim $name)) { throw 'Every profile needs a "name".' }
    $name = Get-JsTrim $name
    if ($name -match '[\p{Cc}\p{Cf}]') { throw "Profile name '$($name -replace '[\p{Cc}\p{Cf}]', '?')' contains invisible characters." }
    # The extension compares names lower-cased: refuse anything that might collide there.
    if (@($setups.Keys | Where-Object { $_ -ieq $name -or (Test-Same $_.ToLowerInvariant() $name.ToLowerInvariant()) -or (Test-Same $_.ToUpperInvariant() $name.ToUpperInvariant()) }).Count) { throw "Profile name '$name' appears twice." }
    try { $setups[$name] = ConvertTo-Setup $defaults $p -Hash:$Hash } catch { throw "Profile '$name': $($_.Exception.Message)" }
    $brave = Get-Prop $p 'braveProfile'
    if ($null -ne $brave -and ($brave -isnot [string] -or -not $brave.Trim())) { throw "Profile '$name': 'braveProfile' must be a Brave profile name or folder." }
    if (-not $brave) { $brave = $name }
    $rows += [pscustomobject]@{ Name = $name; BraveProfile = $brave.Trim(); Dir = $null }
  }
  [pscustomobject]@{ Id = $id; Switches = $switches; HasBrowser = (Test-Prop $file 'browser'); Setups = $setups; Rows = $rows; Unmanaged = $unmanaged }
}

# Every setup must hit exactly one Brave profile, no two the same; every Brave profile must be
# set up or listed in "unmanagedProfiles". Returns the Brave profiles not set up.
function Resolve-Rows($Plan, $Known) {
  $problems = @()
  $missing = $false
  foreach ($r in $Plan.Rows) {
    $m = Resolve-BraveProfile $Known $r.BraveProfile
    if ($m) { $r.Dir = $m.Dir } else { $missing = $true; $problems += "No Brave profile '$($r.BraveProfile)' (setup '$($r.Name)')." }
  }
  foreach ($g in ($Plan.Rows | Where-Object { $_.Dir } | Group-Object Dir | Where-Object { $_.Count -gt 1 })) {
    $problems += "Brave profile folder '$($g.Name)' is the target of several setups: $(($g.Group | ForEach-Object { $_.Name }) -join ', ')."
  }
  $skipped = @()
  $listedUnknown = @()
  foreach ($u in $Plan.Unmanaged) {
    $m = Resolve-BraveProfile $Known $u
    if ($m) { $skipped += $m } else { $listedUnknown += $u }
  }
  if ($listedUnknown.Count) { $problems += "unmanagedProfiles names no existing Brave profile: $($listedUnknown -join ', ')." }
  $targeted = @($Plan.Rows | ForEach-Object { $_.Dir })
  $skippedDirs = @($skipped | ForEach-Object { $_.Dir })
  foreach ($k in $Known) {
    if ($k.Dir -in $targeted -and $k.Dir -in $skippedDirs) { $problems += "Brave profile '$($k.Name)' ($($k.Dir)) is both set up and listed in unmanagedProfiles." }
  }
  $open = @($Known | Where-Object { $_.Dir -notin $targeted -and $_.Dir -notin $skippedDirs })
  if ($open.Count) { $problems += "Brave profiles neither set up nor listed in ""unmanagedProfiles"": $(($open | ForEach-Object { "'$($_.Name)' ($($_.Dir))" }) -join ', ')." }
  if ($problems.Count) {
    $existing = ($Known | ForEach-Object { "'$($_.Name)' ($($_.Dir))" }) -join ', '
    $hint = "Create missing profiles in Brave first, or fix ""braveProfile"" / ""unmanagedProfiles""."
    $add = (Get-ItemProperty $RegistryRoot -ErrorAction SilentlyContinue).BrowserAddPersonEnabled
    if ($missing -and $add -eq 0) {
      # Only that one policy: every other browser setting stays exactly as it is.
      $hint = "New Brave profiles are blocked by policy (BrowserAddPersonEnabled = 0). To add one, in an elevated PowerShell:`n" +
        "  .\brave-lockdown.ps1 -NewProfiles Allow`n" +
        "restart Brave, create the profile, then block new profiles again with`n" +
        "  .\brave-lockdown.ps1 -NewProfiles Block`n" +
        "and run this again. (-NewProfiles touches only that policy; it refuses if another tool set it.)"
    }
    throw (($problems -join "`n") + "`nBrave profiles in ${UserDataDir}: $existing.`n$hint`nNothing was written.")
  }
  , $skipped
}

function Show-Plan($Plan, $Skipped) {
  $Plan.Rows | ForEach-Object {
    $s = $Plan.Setups[$_.Name]
    [pscustomobject]@{
      Setup = $_.Name; 'Brave profile' = "$($_.BraveProfile) ($($_.Dir))"; Label = $s.label
      Lock = $(if (-not $s.lockEnabled) { 'off' } elseif ($s.idleMin -eq 0) { 'on, no idle lock' } elseif ($s.idleMin -ge 60) { "on, $($s.idleMin / 60) h" } else { "on, $($s.idleMin) min" })
      'Profile PIN' = $(if ($s.Contains('profilePin')) { 'set' } else { '-' }); 'Admin PIN' = $(if ($s.Contains('adminPin')) { 'set' } else { '-' })
      Downloads = $(if (-not $s.blockDownloads) { 'allowed' } elseif ($s.windowAllowed) { "blocked, window $($s.windowMin) min" } else { 'blocked' })
      Exceptions = $(if ($s.allowList.Count) { $s.allowList -join ' ' } else { '-' })
    }
  } | Format-Table -AutoSize -Wrap | Out-String -Width 220
  if (@($Skipped).Count) { "No setup from this file (unmanagedProfiles; browser policies and Profile Lock still apply there, with that profile's own settings): $(($Skipped | ForEach-Object { "'$($_.Name)' ($($_.Dir))" }) -join ', ')" }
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
    "Setups stored for extension $id in $key (what each profile applied shows on its settings page):"
    $sets = $raw | ConvertFrom-Json
    foreach ($p in $sets.PSObject.Properties) {
      $v = $p.Value
      '  {0,-20} lock={1} profilePIN={2} adminPIN={3} downloadsBlocked={4} window={5} exceptions={6}' -f $p.Name, $v.lockEnabled, [bool]$v.profilePin, [bool]$v.adminPin, $v.blockDownloads, $v.windowAllowed, @($v.allowList).Count
    }
  }
  if (-not $found) { "No Profile Lock setups under $ExtRoot." }
  ''
  "Brave profiles in $UserDataDir (folder = name):"
  $known = Get-BraveProfiles
  if ($null -eq $known) { '  (no Local State: Brave was not used by this Windows user)' } else { $known | ForEach-Object { '  {0} = {1}' -f $_.Dir, $_.Name } }
  return
}

# ---------- Clear ----------
if ($Clear) {
  if ($ExtensionId -cnotmatch '\A[a-p]{32}\z') { throw 'Pass -ExtensionId (32 letters a-p).' }
  if (-not $elevated -and -not $customRoot -and -not $DryRun) { throw 'Run -Clear in an elevated PowerShell (policy keys are admin-only).' }
  $key = Join-Path $ExtRoot "$ExtensionId\policy"
  $mapKey = Join-Path $MapRoot $ExtensionId
  $hasSetups = (Test-Path $key) -and $null -ne (Get-ItemProperty $key -ErrorAction SilentlyContinue).profiles
  $hasMap = (Test-Path $mapKey) -and $null -ne (Get-ItemProperty $mapKey -ErrorAction SilentlyContinue).targets
  if (-not $hasSetups -and -not $hasMap) { "Nothing to clear under $key or $mapKey."; return }
  if ($DryRun) {
    if ($hasSetups) { "[dry-run] remove $key\profiles" }
    if ($hasMap) { "[dry-run] remove $mapKey\targets" }
    return
  }
  if ($hasSetups) {
    Remove-ItemProperty $key -Name profiles
    foreach ($p in $key, (Join-Path $ExtRoot $ExtensionId), $ExtRoot, (Join-Path $RegistryRoot '3rdparty')) { Remove-KeyIfEmpty $p }
  }
  if ($hasMap) {
    Remove-ItemProperty $mapKey -Name targets
    Remove-KeyIfEmpty $mapKey
    Remove-KeyIfEmpty $MapRoot
    if (-not $StateRoot) { foreach ($p in (Split-Path $MapRoot), (Split-Path (Split-Path $MapRoot))) { Remove-KeyIfEmpty $p } } # ...\SPQRK\ProfileLock, ...\SPQRK
  }
  'Removed the stored setups (PIN hashes). Profiles keep what they already applied.'
  return
}

$who = "$env:USERDOMAIN\$env:USERNAME"
# The options a follow-up command needs, so a copied hint works as printed.
$carry = ''
if ($Scope -eq 'User') { $carry += ' -Scope User' }
if ($PSBoundParameters.ContainsKey('UserDataDir')) { $carry += " -UserDataDir $(Format-Arg $UserDataDir)" }
if ($PSBoundParameters.ContainsKey('ExtensionId')) { $carry += " -ExtensionId $ExtensionId" }

# ---------- Install ----------
if ($Install) {
  if (-not $elevated -and -not $customRoot -and -not $DryRun) { throw 'Run -Install in an elevated PowerShell (policy keys are admin-only).' }
  $plan = Read-SetupFile -Hash:(-not $DryRun)
  if ($Scope -eq 'User' -and $plan.HasBrowser) { throw '-Scope User cannot apply the "browser" section (browser policies are machine-wide): remove it, or use -Scope Machine.' }
  # HKCU is the account running this shell: a data folder in another account's profile cannot be meant.
  if ($Scope -eq 'User' -and -not [IO.Path]::GetFullPath($UserDataDir).StartsWith([IO.Path]::GetFullPath($env:USERPROFILE).TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw "-Scope User stores the setups for the Windows user running this ($who), but -UserDataDir points elsewhere. Use -Scope Machine when the admin account differs from the Brave user."
  }
  "Windows user: $who   Brave data: $UserDataDir"
  $known = Get-BraveProfiles
  if ($null -eq $known) { throw "No Brave profiles in $UserDataDir. Run this as the Windows user who uses Brave (elevated), after Brave was started once, or pass -UserDataDir." }
  $skipped = Resolve-Rows $plan $known
  Show-Plan $plan $skipped
  if ($plan.HasBrowser) {
    $lockdown = @{ Apply = $true; ExtensionId = $plan.Id; DryRun = $DryRun } + $plan.Switches
    if ($customRoot) { $lockdown.RegistryRoot = $RegistryRoot }
    if ($StateRoot) { $lockdown.StateRoot = $StateRoot }
    & (Join-Path $PSScriptRoot 'brave-lockdown.ps1') @lockdown
  }
  $json = $plan.Setups | ConvertTo-Json -Depth 6 -Compress
  $key = Join-Path $ExtRoot "$($plan.Id)\policy"
  if ($DryRun) { "[dry-run] would store $($plan.Setups.Count) setup(s) in $key (PINs as hashes). Nothing was written."; return }
  if (-not (Test-Path $key)) { New-Item $key -Force | Out-Null }
  New-ItemProperty $key -Name profiles -PropertyType String -Value $json -Force | Out-Null
  # Which folder each setup was checked for: -Open refuses anything else.
  $map = [ordered]@{ userDataDir = [IO.Path]::GetFullPath($UserDataDir); profiles = [ordered]@{} }
  foreach ($r in $plan.Rows) { $map.profiles[$r.Name] = $r.Dir }
  $mapKey = Join-Path $MapRoot $plan.Id
  if (-not (Test-Path $mapKey)) { New-Item $mapKey -Force | Out-Null }
  New-ItemProperty $mapKey -Name targets -PropertyType String -Value ($map | ConvertTo-Json -Depth 4 -Compress) -Force | Out-Null
  "Stored $($plan.Setups.Count) setup(s) in $key (PINs as hashes) and their Brave profile folders in $mapKey."
  'Next: close Brave completely (also the tray icon), start it once and check brave://extensions (Profile Lock, this ID,'
  'enabled, "installed by your administrator") and brave://policy (Profile Lock: profiles, no error). Then, in a NORMAL'
  '(not elevated) PowerShell as the Windows user who uses Brave, with this same file unchanged:'
  "  .\profile-lock-setup.ps1 -Open -SetupFile $(Format-Arg $SetupFile)$carry"
  return
}

# ---------- Open ----------
if ($elevated) { throw 'Run -Open in a normal (not elevated) PowerShell: Brave must not run with admin rights.' }
$plan = Read-SetupFile
"Windows user: $who   Brave data: $UserDataDir"
$known = Get-BraveProfiles
if ($null -eq $known) { throw "No Brave profiles in $UserDataDir for $who." }
[void](Resolve-Rows $plan $known)
$key = Join-Path $ExtRoot "$($plan.Id)\policy"
$raw = if (Test-Path $key) { (Get-ItemProperty $key -ErrorAction SilentlyContinue).profiles } else { $null }
if (-not $raw) { throw "No stored setups in $key. Run -Install first (elevated)." }
$stored = $raw | ConvertFrom-Json
$names = @($plan.Rows | ForEach-Object { $_.Name })
# An explicit -Only must name something: an empty value would quietly mean every profile.
if ($PSBoundParameters.ContainsKey('Only') -and (-not $Only -or @($Only | Where-Object { -not $_ -or -not $_.Trim() }).Count)) {
  throw "-Only needs setup names (as in ""name""): $($names -join ', '). Nothing was opened."
}
if ($Only) {
  foreach ($o in $Only) {
    if (-not @($names | Where-Object { Test-Same $_ $o }).Count) { throw "-Only: no setup '$o' in the file (setup names as in ""name"", case-sensitive: $($names -join ', '))." }
  }
}
$rows = @($plan.Rows | Where-Object { $n = $_.Name; -not $Only -or @($Only | Where-Object { Test-Same $_ $n }).Count })
# The profiles get what -Install stored, not this file: refuse unless the whole file is the
# same (also with -Only: a partial retry must belong to the installed roster).
$stale = @()
foreach ($n in $stored.PSObject.Properties.Name) { if (-not (Test-In $n $names)) { $stale += "'$n': stored, but not in this file" } }
foreach ($r in $plan.Rows) {
  if (-not (Test-Prop $stored $r.Name)) { $stale += "'$($r.Name)': not stored"; continue }
  $why = Compare-Setup $plan.Setups[$r.Name] (Get-Prop $stored $r.Name)
  if ($why) { $stale += "'$($r.Name)': $why" }
}
# ...and for the Brave folder -Install checked it for.
$mapKey = Join-Path $MapRoot $plan.Id
$mapRaw = if (Test-Path $mapKey) { (Get-ItemProperty $mapKey -ErrorAction SilentlyContinue).targets } else { $null }
if (-not $mapRaw) { $stale += 'no record of the Brave folders checked by -Install' }
else {
  $map = $mapRaw | ConvertFrom-Json
  if (-not [string]::Equals([string]$map.userDataDir, [IO.Path]::GetFullPath($UserDataDir), [StringComparison]::OrdinalIgnoreCase)) {
    $stale += "Brave data folder: -Install checked $($map.userDataDir), this is $([IO.Path]::GetFullPath($UserDataDir)) (another Windows user?)"
  }
  foreach ($r in $plan.Rows) {
    $dir = Get-Prop $map.profiles $r.Name
    if ($null -eq $dir) { $stale += "'$($r.Name)': no folder recorded" }
    elseif (-not (Test-Same $dir $r.Dir)) { $stale += "'$($r.Name)': -Install checked Brave folder '$dir', now '$($r.Dir)'" }
  }
}
if ($stale.Count) { throw "This file or the Brave profiles differ from what -Install checked: $($stale -join '; ').`nRun -Install again with this file (elevated), then -Open. Nothing was opened." }
$exe = Find-Brave
# An explicit data folder goes to Brave too, so it opens the profile that was checked.
# (A drive root ends in "\": doubled, so it does not escape the closing quote.)
$dataArg = if ($PSBoundParameters.ContainsKey('UserDataDir')) { "--user-data-dir=`"$($UserDataDir -replace '\\\z', '\\')`" " } else { '' }
$ready = @(); $pending = @()
foreach ($r in $rows) {
  # The force-installed extension has a folder in the profile once Brave installed it there.
  if (Test-Path -LiteralPath (Join-Path $UserDataDir "$($r.Dir)\Extensions\$($plan.Id)")) { $ready += $r } else { $pending += $r }
}
foreach ($r in $ready) {
  $url = "chrome-extension://$($plan.Id)/pages/options.html?setup=$([uri]::EscapeDataString($r.Name))"
  $argLine = "$dataArg--profile-directory=`"$($r.Dir)`" `"$url`""
  if ($DryRun) { "[dry-run] $exe $argLine"; continue }
  Start-Process -FilePath $exe -ArgumentList $argLine
  "Launch requested: '$($r.BraveProfile)' ($($r.Dir)) with setup '$($r.Name)'."
  Start-Sleep -Seconds 3
}
foreach ($r in $pending) {
  if ($DryRun) { "[dry-run] $exe $dataArg--profile-directory=`"$($r.Dir)`"   (extension not installed there yet)"; continue }
  Start-Process -FilePath $exe -ArgumentList "$dataArg--profile-directory=`"$($r.Dir)`""
  "Not ready: Profile Lock is not installed in '$($r.BraveProfile)' ($($r.Dir)) yet. Opened the profile so Brave installs it; wait a minute, then: .\profile-lock-setup.ps1 -Open -SetupFile $(Format-Arg $SetupFile)$carry -Only $(Format-Arg $r.Name)"
  Start-Sleep -Seconds 3
}
''
"Requested: $($ready.Count)   Not ready: $($pending.Count)   (of $($rows.Count))"
'Each profile opens a settings tab (in its window if it is already open). A profile without a PIN shows "... uebernommen" in the Einrichtung card. A locked profile asks for its'
'current profile PIN first; then the settings ask for the current admin PIN (or profile PIN), then "Ersetzen".'
'To repeat one profile (error page, "nicht angekommen"): brave://policy -> "Reload policies", then the line for it:'
foreach ($r in $plan.Rows) { "  .\profile-lock-setup.ps1 -Open -SetupFile $(Format-Arg $SetupFile)$carry -Only $(Format-Arg $r.Name)   # $($r.BraveProfile)" }
'Keep the setup file unchanged until every profile shows its setup and the checks in the playbook passed; then delete it.'
