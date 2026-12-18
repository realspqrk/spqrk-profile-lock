# Tests profile-lock-setup.ps1 against scratch HKCU keys and a fake Brave "Local State".
#   powershell -NoProfile -ExecutionPolicy Bypass -File tests\setup.tests.ps1
$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot '..\scripts\profile-lock-setup.ps1'
$check = Join-Path $PSScriptRoot 'setup-check.mjs'
$tag = [guid]::NewGuid().ToString('N').Substring(0, 12)
$base = "HKCU:\Software\SPQRK-Test\setup-$tag"   # unique per run; only this branch is deleted
$root = "$base\Brave"
$id = 'abcdefghijklmnopabcdefghijklmnop'
$key = "$root\3rdparty\extensions\$id\policy"
$tmp = Join-Path ([IO.Path]::GetTempPath()) "spqrk-setup-$tag"
$ud = Join-Path $tmp 'ud'
New-Item -ItemType Directory $ud -Force | Out-Null
[IO.File]::WriteAllText((Join-Path $ud 'Local State'), '{"profile":{"info_cache":{"Default":{"name":"Gerhard"},"Profile 2":{"name":"Katharina"},"Profile 3":{"name":"Praxis"}}}}')
$fail = 0
function Check([string]$Name, [bool]$Ok, [string]$Detail = '') { if ($Ok) { "PASS  $Name" } else { "FAIL  $Name $Detail"; $script:fail++ } }
function Write-Setup([string]$Json) { $f = Join-Path $tmp "s-$([guid]::NewGuid().ToString('N').Substring(0, 6)).json"; [IO.File]::WriteAllText($f, $Json, (New-Object Text.UTF8Encoding($true))); $f }
function Run { & $script @args -RegistryRoot $root -UserDataDir $ud 3>$null 6>$null }
function Fails([string]$Json, [string]$Pattern) { try { Run -SetupFile (Write-Setup $Json) | Out-Null; $false } catch { $_.Exception.Message -match $Pattern } }
function Policy { (Get-ItemProperty $key -ErrorAction SilentlyContinue).profiles }

$good = @'
{
  "format": "spqrk-profile-lock-setup",
  "extensionId": "abcdefghijklmnopabcdefghijklmnop",
  "defaults": { "adminPin": "908172", "blockDownloads": true },
  "profiles": [
    { "name": "Katharina", "label": "Katharina \u00d6", "lockEnabled": true, "profilePin": "2468", "idleMin": 5, "windowAllowed": true, "windowMin": 10, "allowList": ["Labor.Example.at", "https://portal.example.at/befunde/"] },
    { "name": "Praxis", "label": "Praxis", "allowList": ["labor.example.at"] },
    { "name": "Empfang", "braveProfile": "Rezeption", "label": "Empfang", "blockDownloads": false, "adminPin": null }
  ]
}
'@

try {
  $f = Write-Setup $good
  $out = Run -SetupFile $f -DryRun | Out-String
  Check 'dry run writes nothing' (-not (Test-Path $key))
  Check 'dry run names the missing Brave profile' ($out -match 'No Brave profile found for: Rezeption')

  $out = Run -SetupFile $f -Open -DryRun | Out-String
  Check 'open: one launch per found profile, by folder' ($out -match '--profile-directory="Profile 2" "chrome-extension://abcdefghijklmnopabcdefghijklmnop/pages/options.html\?setup=Katharina"' -and $out -match 'Profile 3' -and $out -notmatch 'setup=Empfang')

  Run -SetupFile $f | Out-Null
  $raw = Policy
  Check 'writes the profiles policy' ([bool]$raw)
  Check 'no plain PIN in the policy' ($raw -notmatch '"2468"|"908172"')
  $pj = Join-Path $tmp 'policy.json'
  [IO.File]::WriteAllText($pj, $raw)
  $r = & node $check $pj 'Katharina=2468,908172' 'Praxis=,908172' 'Empfang=,' | ConvertFrom-Json
  Check 'extension accepts every setup' ($r.Katharina.ok -and $r.Praxis.ok -and $r.Empfang.ok) ($r | ConvertTo-Json -Compress)
  Check 'PIN records verify with their PINs' ($r.Katharina.profilePinOk -and $r.Katharina.adminPinOk -and $r.Praxis.profilePinOk -and $r.Praxis.adminPinOk -and $r.Empfang.adminPinOk)
  Check 'defaults apply, a profile overrides them' ($r.Praxis.block -eq $true -and $r.Empfang.block -eq $false -and $r.Empfang.adminPinOk)  # Empfang: "adminPin": null overrides the default -> no admin PIN
  Check 'allow list as the extension stores it' (($r.Katharina.allowList -join ' ') -eq 'labor.example.at https://portal.example.at/befunde/')
  Check 'label keeps its umlaut' ($raw -match 'Katharina \u00d6|Katharina \\u00d6')

  # A second run with new PINs replaces the setups.
  Run -SetupFile (Write-Setup ($good -replace '"2468"', '"1357"')) | Out-Null
  [IO.File]::WriteAllText($pj, (Policy))
  $r = & node $check $pj 'Katharina=1357,908172' | ConvertFrom-Json
  Check 're-run replaces the setups' $r.Katharina.profilePinOk

  # An exported record (from the settings page) is taken as it is.
  $rec = '{"salt":"000102030405060708090a0b0c0d0e0f","iter":210000,"hash":"942eed8586f04aa8cc4b14537eb02bb601b671749b6f95c07a2d2261f83e75a7"}'
  Run -SetupFile (Write-Setup ('{"format":"spqrk-profile-lock-setup","extensionId":"' + $id + '","profiles":[{"name":"X","lockEnabled":true,"profilePin":' + $rec + '}]}')) | Out-Null
  [IO.File]::WriteAllText($pj, (Policy))
  $r = & node $check $pj 'X=1234' | ConvertFrom-Json
  Check 'exported PIN record kept and verifies' ($r.X.ok -and $r.X.profilePinOk)

  Check 'refuses a wrong format' (Fails '{"format":"x","profiles":[]}' 'format')
  Check 'refuses a missing extension ID' (Fails '{"format":"spqrk-profile-lock-setup","profiles":[{"name":"A"}]}' 'Extension ID')
  $h = '{"format":"spqrk-profile-lock-setup","extensionId":"' + $id + '","profiles":['
  Check 'refuses a short PIN' (Fails ($h + '{"name":"A","profilePin":"12"}]}') "'profilePin' must be 4-12 digits")
  Check 'refuses a lock without PIN' (Fails ($h + '{"name":"A","lockEnabled":true}]}') "needs a 'profilePin'")
  Check 'refuses a download block without PIN' (Fails ($h + '{"name":"A","blockDownloads":true}]}') "needs an 'adminPin'")
  Check 'refuses an unknown field' (Fails ($h + '{"name":"A","colour":"red"}]}') "unknown field 'colour'")
  Check 'refuses an odd idle time' (Fails ($h + '{"name":"A","idleMin":7}]}') "'idleMin'")
  Check 'refuses a fragment rule' (Fails ($h + '{"name":"A","allowList":["https://x.at/#/a"]}]}') "'allowList'")
  Check 'refuses a duplicate name' (Fails ($h + '{"name":"A"},{"name":"A"}]}') 'twice')
  Check 'a refused file changes nothing' ((Policy) -match '"X"')

  $st = Run -Status -ExtensionId $id | Out-String
  Check 'status lists setups without hashes' ($st -match 'X\s+lock=True profilePIN=True' -and $st -notmatch '942eed' -and $st -match 'Profile 2 = Katharina')

  Run -Clear -ExtensionId $id | Out-Null
  Check 'clear removes the setups and empty keys' (-not (Test-Path "$root\3rdparty"))
} finally {
  if (Test-Path $base) { Remove-Item $base -Recurse -Force }
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
}
if ($fail) { "$fail failed"; exit 1 } else { 'all passed' }
