# Tests profile-lock-setup.ps1 against scratch HKCU keys and a fake Brave "User Data" folder.
#   powershell -NoProfile -ExecutionPolicy Bypass -File tests\setup.tests.ps1
$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot '..\scripts\profile-lock-setup.ps1'
$check = Join-Path $PSScriptRoot 'setup-check.mjs'
$tag = [guid]::NewGuid().ToString('N').Substring(0, 12)
$base = "HKCU:\Software\SPQRK-Test\setup-$tag"   # unique per run; only this branch is deleted
$root = "$base\Brave"
$state = "$base\State"
$id = 'abcdefghijklmnopabcdefghijklmnop'
$key = "$root\3rdparty\extensions\$id\policy"
$tmp = Join-Path ([IO.Path]::GetTempPath()) "spqrk-setup-$tag"
$ud = Join-Path $tmp 'ud'
New-Item -ItemType Directory $ud -Force | Out-Null
function Set-Profiles([string]$Json) { [IO.File]::WriteAllText((Join-Path $ud 'Local State'), '{"profile":{"info_cache":' + $Json + '}}') }
Set-Profiles '{"Default":{"name":"Gerhard"},"Profile 2":{"name":"Katharina"},"Profile 3":{"name":"Praxis"},"Profile 4":{"name":"Rezeption"}}'
New-Item -ItemType Directory (Join-Path $ud "Profile 2\Extensions\$id") -Force | Out-Null   # installed there; Profile 3/4 not yet
$fail = 0
function Check([string]$Name, [bool]$Ok, [string]$Detail = '') { if ($Ok) { "PASS  $Name" } else { "FAIL  $Name  $Detail"; $script:fail++ } }
function Write-Setup([string]$Json) { $f = Join-Path $tmp "s-$([guid]::NewGuid().ToString('N').Substring(0, 6)).json"; [IO.File]::WriteAllText($f, $Json, (New-Object Text.UTF8Encoding($true))); $f }
function Run { & $script @args -RegistryRoot $root -StateRoot $state -UserDataDir $ud -BraveExe 'C:\brave-test.exe' 3>$null 6>$null }
# Runs and returns the error text (or '' when it passed); all output streams are kept to check for leaks.
function Err { try { $out = Run @args *>&1 | Out-String; $script:lastOut = $out; '' } catch { $script:lastOut = $_.Exception.Message; $_.Exception.Message } }
function Policy { (Get-ItemProperty $key -ErrorAction SilentlyContinue).profiles }
$head = '{"format":"spqrk-profile-lock-setup","extensionId":"' + $id + '","unmanagedProfiles":["Gerhard","Praxis","Rezeption"],"profiles":['

$good = @'
{
  "format": "spqrk-profile-lock-setup",
  "extensionId": "abcdefghijklmnopabcdefghijklmnop",
  "defaults": { "adminPin": "908172", "blockDownloads": true },
  "profiles": [
    { "name": "Katharina", "label": "Katharina \u00d6", "lockEnabled": true, "profilePin": "2468", "idleMin": 5, "windowAllowed": true, "windowMin": 10, "allowList": ["Labor.Example.at", "https://portal.example.at/befunde/"] },
    { "name": "Praxis", "label": "Praxis", "lockEnabled": true, "profilePin": "3579", "idleMin": 480, "allowList": ["labor.example.at"] },
    { "name": "Empfang", "braveProfile": "Profile 4", "label": "Empfang", "lockEnabled": true, "profilePin": "8080", "idleMin": 0, "blockDownloads": false, "adminPin": null }
  ],
  "unmanagedProfiles": ["Gerhard"]
}
'@

try {
  $f = Write-Setup $good
  $out = Run -Install -SetupFile $f -DryRun | Out-String
  Check 'dry run writes nothing' (-not (Test-Path $root))
  Check 'plan shows user, data folder and every setup with its folder' ($out -match 'Windows user: ' -and $out -match [regex]::Escape($ud) -and $out -match 'Katharina \(Profile 2\)' -and $out -match 'Profile 4 \(Profile 4\)')
  Check 'plan shows PINs as set/-, never the PIN' ($out -match 'set' -and $out -notmatch '2468|908172')
  Check 'plan shows idle times in min, h and "no idle lock"' ($out -match 'on, 5 min' -and $out -match 'on, 8 h' -and $out -match 'on, no idle lock')
  Check 'plan names the profile without a setup' ($out -match "No setup from this file .*: 'Gerhard' \(Default\)")

  Run -Install -SetupFile $f | Out-Null
  $raw = Policy
  Check 'install stores the setups' ([bool]$raw)
  Check 'no plain PIN in the policy' ($raw -notmatch '"2468"|"908172"')
  $pj = Join-Path $tmp 'policy.json'
  [IO.File]::WriteAllText($pj, $raw)
  $r = & node $check $pj 'Katharina=2468,908172' 'Praxis=3579,908172' 'Empfang=8080,' | ConvertFrom-Json
  Check 'extension accepts every stored setup' ($r.Katharina.ok -and $r.Praxis.ok -and $r.Empfang.ok) ($r | ConvertTo-Json -Compress)
  Check 'PIN records verify with their PINs' ($r.Katharina.profilePinOk -and $r.Katharina.adminPinOk -and $r.Praxis.profilePinOk -and $r.Praxis.adminPinOk -and $r.Empfang.adminPinOk)
  Check 'defaults apply, a profile overrides them ("adminPin": null = none)' ($r.Praxis.block -eq $true -and $r.Empfang.block -eq $false -and $r.Empfang.adminPinOk)
  Check 'idle times 8 h and never pass the extension' ($r.Praxis.idleMin -eq 480 -and $r.Empfang.idleMin -eq 0 -and $r.Katharina.idleMin -eq 5)
  Check 'allow list as the extension stores it' (($r.Katharina.allowList -join ' ') -eq 'labor.example.at https://portal.example.at/befunde/')

  # Open: only where the extension is installed; the rest is opened plainly and reported.
  $out = Run -Open -SetupFile $f -DryRun -AssumeNotElevated | Out-String
  Check 'open: link for the installed profile, in the checked data folder' ($out -match [regex]::Escape("--user-data-dir=""$ud"" ") + '--profile-directory="Profile 2" "chrome-extension://abcdefghijklmnopabcdefghijklmnop/pages/options.html\?setup=Katharina"')
  Check 'open: not-installed profiles reported, no link' ($out -match 'Profile 3".*not installed' -and $out -notmatch 'setup=Praxis' -and $out -match 'Requested: 1\s+Not ready: 2')
  $out = Run -Open -SetupFile $f -DryRun -AssumeNotElevated -Only Katharina | Out-String
  Check 'open -Only: just that setup' ($out -match 'setup=Katharina' -and $out -match '\(of 1\)')
  Check 'open refuses an empty -Only' ((Err -Open -SetupFile $f -DryRun -AssumeNotElevated -Only '') -match '-Only needs setup names')
  Check 'open refuses -Only with an unknown name' ((Err -Open -SetupFile $f -DryRun -AssumeNotElevated -Only Nobody) -match "no setup 'Nobody'")
  Check 'open refuses a file changed after install (setting)' ((Err -Open -DryRun -AssumeNotElevated -SetupFile (Write-Setup ($good -replace '"idleMin": 5', '"idleMin": 10'))) -match "'Katharina': idleMin")
  Check 'open refuses a file changed after install (PIN)' ((Err -Open -DryRun -AssumeNotElevated -SetupFile (Write-Setup ($good -replace '"2468"', '"8642"'))) -match "'Katharina': profilePin")
  Check 'open refuses a name that differs in case only' ((Err -Open -DryRun -AssumeNotElevated -SetupFile (Write-Setup ($good -replace '"name": "Praxis"', '"name": "praxis"'))) -match "'praxis': not stored")
  Check 'test hook only with -DryRun' ((Err -Open -SetupFile $f -AssumeNotElevated) -match 'only with -DryRun')
  $swap = $good -replace '"name": "Praxis", "label"', '"name": "Praxis", "braveProfile": "Profile 4", "label"' -replace '"braveProfile": "Profile 4", "label": "Empfang"', '"braveProfile": "Praxis", "label": "Empfang"'
  $e = Err -Open -DryRun -AssumeNotElevated -SetupFile (Write-Setup $swap)
  Check 'open refuses swapped Brave folders' ($e -match "'Praxis': -Install checked Brave folder 'Profile 3', now 'Profile 4'") $e
  $out = & $script -Open -SetupFile $f -DryRun -AssumeNotElevated -RegistryRoot $root -StateRoot $state -UserDataDir "$ud\" -BraveExe 'C:\brave-test.exe' 6>$null | Out-String
  Check 'open: a trailing backslash on the data folder is dropped' ($out -match [regex]::Escape("--user-data-dir=""$ud"" --profile-directory")) $out
  Check 'open: a ready retry line per setup' ($out -match "-Only 'Katharina'   # Katharina" -and $out -match "-Only 'Empfang'   # Profile 4")
  Push-Location $ud
  try { $out = & $script -Open -SetupFile $f -DryRun -AssumeNotElevated -RegistryRoot $root -StateRoot $state -UserDataDir '.\' -BraveExe 'C:\brave-test.exe' 6>$null | Out-String } finally { Pop-Location }
  Check 'open: a relative data folder becomes one absolute path' ($out -match [regex]::Escape("--user-data-dir=""$ud"" --profile-directory")) $out
  # The whole installed roster must match, also for a one-profile retry.
  $e = Err -Open -DryRun -AssumeNotElevated -SetupFile (Write-Setup ($good -replace '\{ "name": "Praxis"[^}]*\},', '' -replace '"unmanagedProfiles": \["Gerhard"\]', '"unmanagedProfiles": ["Gerhard", "Praxis"]'))
  Check 'open refuses a file with a setup left out' ($e -match "'Praxis': stored, but not in this file") $e
  $e = Err -Open -DryRun -AssumeNotElevated -Only Empfang -SetupFile (Write-Setup ($good -replace '"idleMin": 5', '"idleMin": 10'))
  Check 'open -Only refuses when another setup changed' ($e -match "'Katharina': idleMin") $e
  # Typographic apostrophes in a path survive the printed command.
  $odd = Join-Path $tmp ('Dr O' + [char]0x2019 + 'Brien')
  New-Item -ItemType Directory $odd -Force | Out-Null
  Copy-Item $f (Join-Path $odd 'setup.json')
  $out = & $script -Open -SetupFile (Join-Path $odd 'setup.json') -DryRun -AssumeNotElevated -RegistryRoot $root -StateRoot $state -UserDataDir $ud -BraveExe 'C:\brave-test.exe' 6>$null | Out-String
  $line = ($out -split "`n" | Where-Object { $_ -match "-Only 'Katharina'" } | Select-Object -First 1).Trim()
  $ast = [System.Management.Automation.Language.Parser]::ParseInput($line, [ref]$null, [ref]$null)
  $arg = $ast.FindAll({ $args[0] -is [System.Management.Automation.Language.StringConstantExpressionAst] -and $args[0].StringConstantType -eq 'SingleQuoted' }, $true) | Select-Object -First 1
  Check 'printed commands keep typographic apostrophes' ($arg -and $arg.Value -ceq (Join-Path $odd 'setup.json')) $line

  # A second install with new PINs replaces the setups.
  Run -Install -SetupFile (Write-Setup ($good -replace '"2468"', '"1357"')) | Out-Null
  [IO.File]::WriteAllText($pj, (Policy))
  $r = & node $check $pj 'Katharina=1357,908172' | ConvertFrom-Json
  Check 're-install replaces the setups' $r.Katharina.profilePinOk

  # A URL prefix that only looks the same (precomposed vs. combining umlaut) is a different rule.
  $pre = $good.Replace('"https://portal.example.at/befunde/"', '"https://portal.example.at/' + [char]0xfc + 'ber/"')
  Run -Install -SetupFile (Write-Setup $pre) | Out-Null
  $e = Err -Open -DryRun -AssumeNotElevated -SetupFile (Write-Setup ($good.Replace('"https://portal.example.at/befunde/"', '"https://portal.example.at/u' + [char]0x308 + 'ber/"')))
  Check 'open compares lists exactly (no Unicode folding)' ($e -match "'Katharina': allowList") $e

  # An exported record (from the settings page) is taken as it is.
  $rec = '{"salt":"000102030405060708090a0b0c0d0e0f","iter":210000,"hash":"942eed8586f04aa8cc4b14537eb02bb601b671749b6f95c07a2d2261f83e75a7"}'
  Run -Install -SetupFile (Write-Setup ($head + '{"name":"X","braveProfile":"Katharina","lockEnabled":true,"profilePin":' + $rec + '}]}')) | Out-Null
  [IO.File]::WriteAllText($pj, (Policy))
  $r = & node $check $pj 'X=1234' | ConvertFrom-Json
  Check 'exported PIN record kept and verifies' ($r.X.ok -and $r.X.profilePinOk)

  # Refusals, all before any write: the policy still holds setup X afterwards.
  $p1 = '{"name":"A","braveProfile":"Katharina"'
  $cases = [ordered]@{
    'broken JSON, no PIN in any output'      = @((('{"format":"spqrk-profile-lock-setup","extensionId":"' + $id + '","defaults":{"adminPin":"55667788" "x":1}}')), 'not valid JSON')
    'wrong format'                           = @(('{"format":"x","profiles":[]}'), 'format')
    'placeholder extension ID'               = @(('{"format":"spqrk-profile-lock-setup","extensionId":"PASTE-THE-32-LETTER-STORE-ID-HERE","profiles":[{"name":"A"}]}'), 'still the placeholder')
    'missing profiles'                       = @(('{"format":"spqrk-profile-lock-setup","extensionId":"' + $id + '"}'), 'needs "profiles"')
    'unknown top-level field'                = @(($head.Replace('"profiles":[', '"profile":{},"profiles":[') + $p1 + '}]}'), "top-level field 'profile'")
    'misspelt browser option'                = @(($head.Replace('"profiles":[', '"browser":{"alowNewProfiles":true},"profiles":[') + $p1 + '}]}'), "browser option 'alowNewProfiles'")
    'browser option not boolean'             = @(($head.Replace('"profiles":[', '"browser":{"allowNewProfiles":"yes"},"profiles":[') + $p1 + '}]}'), 'must be true or false')
    'short PIN'                              = @(($head + $p1 + ',"profilePin":"12"}]}'), "'profilePin' must be 4-12 digits")
    'full-width digits'                      = @(($head + $p1 + ',"profilePin":"\uff11\uff12\uff13\uff14"}]}'), "'profilePin' must be 4-12 digits")
    'PIN with a trailing newline'            = @(($head + $p1 + ',"profilePin":"1234\n"}]}'), "'profilePin' must be 4-12 digits")
    'record with too few iterations'         = @(($head + $p1 + ',"profilePin":{"salt":"000102030405060708090a0b0c0d0e0f","iter":42,"hash":"942eed8586f04aa8cc4b14537eb02bb601b671749b6f95c07a2d2261f83e75a7"}}]}'), 'exported PIN record')
    'record with an array salt'              = @(($head + $p1 + ',"profilePin":{"salt":["000102030405060708090a0b0c0d0e0f"],"iter":210000,"hash":"942eed8586f04aa8cc4b14537eb02bb601b671749b6f95c07a2d2261f83e75a7"}}]}'), 'exported PIN record')
    'lock without PIN'                       = @(($head + $p1 + ',"lockEnabled":true}]}'), "needs a 'profilePin'")
    'download block without PIN'             = @(($head + $p1 + ',"blockDownloads":true}]}'), "needs an 'adminPin'")
    'unknown field'                          = @(($head + $p1 + ',"colour":"red"}]}'), "unknown field 'colour'")
    'field name in other case'               = @(($head + $p1 + ',"LockEnabled":false}]}'), "unknown field 'LockEnabled'")
    'top-level field in other case'          = @(($head.Replace('"profiles":[', '"Defaults":{},"profiles":[') + $p1 + '}]}'), "top-level field 'Defaults'")
    'record hash with a trailing newline'    = @(($head + $p1 + ',"profilePin":{"salt":"000102030405060708090a0b0c0d0e0f","iter":210000,"hash":"942eed8586f04aa8cc4b14537eb02bb601b671749b6f95c07a2d2261f83e75a7\n"}}]}'), 'exported PIN record')
    'numeric last label'                     = @(($head + $p1 + ',"allowList":["lab.123"]}]}'), "'allowList' entry 1")
    'line break inside an entry'             = @(($head + $p1 + ',"allowList":["https://lab.at/path\nbad"]}]}'), "'allowList' entry 1")
    'format in other case'                   = @(($head.Replace('"spqrk-profile-lock-setup"', '"SPQRK-profile-lock-setup"') + $p1 + '}]}'), 'Not a Profile Lock setup file')
    'format as a list'                       = @(($head.Replace('"spqrk-profile-lock-setup"', '["spqrk-profile-lock-setup"]') + $p1 + '}]}'), 'Not a Profile Lock setup file')
    'soft hyphen in a top-level name'        = @(($head.Replace('"profiles":[', '"defau\u00adlts":{"adminPin":"1234","blockDownloads":true},"profiles":[') + $p1 + '}]}'), 'contains characters other than letters')
    'soft hyphen in a field name'            = @(($head + $p1 + ',"lock\u00adEnabled":false}]}'), 'contains characters other than letters')
    'single-quoted JSON'                     = @(($head.Replace('"format"', "'format'") + $p1 + '}]}'), 'not valid JSON')
    'unquoted field name'                    = @(($head.Replace('"profiles":[', 'comment:"x","profiles":[') + $p1 + '}]}'), 'not valid JSON')
    'name that is only a BOM'                = @(($head + '{"name":"\ufeff","braveProfile":"Katharina"}]}'), 'needs a "name"')
    'extension ID with a trailing newline'   = @(($head.Replace('"' + $id + '"', '"' + $id + '\n"') + $p1 + '}]}'), 'Extension ID missing or invalid')
    'name in defaults'                       = @(($head.Replace('"profiles":[', '"defaults":{"name":"x"},"profiles":[') + $p1 + '}]}'), "unknown field 'name' in defaults")
    'odd idle time'                          = @(($head + $p1 + ',"idleMin":7}]}'), "'idleMin'")
    'allow list as text'                     = @(($head + $p1 + ',"allowList":"labor.example.at"}]}'), "'allowList' must be a list")
    'fragment rule'                          = @(($head + $p1 + ',"allowList":["ok.at","https://x.at/#/a"]}]}'), "'allowList' entry 2")
    'host with a path'                       = @(($head + $p1 + ',"allowList":["lab.example.at/path"]}]}'), "'allowList' entry 1")
    'URL with a bad port'                    = @(($head + $p1 + ',"allowList":["https://x.at:99999/"]}]}'), "'allowList' entry 1")
    'short IPv4'                             = @(($head + $p1 + ',"allowList":["127.1"]}]}'), "'allowList' entry 1")
    'duplicate name (case)'                  = @(($head + $p1 + '},{"name":"a","braveProfile":"Praxis"}]}'), 'twice')
    'missing Brave profile'                  = @(($head + '{"name":"A","braveProfile":"Nobody"}]}'), "No Brave profile 'Nobody'")
    'two setups, one folder'                 = @(($head.Replace('"Praxis",', '') + $p1 + '},{"name":"B","braveProfile":"Profile 2"}]}'), "'Profile 2' is the target of several setups")
    'a Brave profile left out'               = @((('{"format":"spqrk-profile-lock-setup","extensionId":"' + $id + '","profiles":[') + $p1 + '}]}'), "neither set up nor listed")
  }
  foreach ($c in $cases.GetEnumerator()) {
    # Each row: (file text, expected error). A missing comma group would make the expected text
    # part of the file and an empty pattern that matches any error.
    if ($c.Value.Count -ne 2 -or -not $c.Value[1]) { Check "fixture shape: $($c.Key)" $false; continue }
    $e = Err -Install -SetupFile (Write-Setup $c.Value[0])
    Check "refuses: $($c.Key)" ($e -and $e -match [regex]::Escape($c.Value[1])) $e
  }
  Check 'refused files changed nothing' ((Policy) -match '"X"')
  Check 'a JSON error never shows the file content' ($cases.Count -and ((Err -Install -SetupFile (Write-Setup $cases['broken JSON, no PIN in any output'][0])) -notmatch '55667788') -and $lastOut -notmatch '55667788')

  # Same allow-list rules as the extension: each entry through both.
  $entries = 'labor.example.at', '*.Labor.Example.at', 'https://portal.example.at/befunde/', 'https://x.at/export?', '127.0.0.1', 'localhost', 'm' + [char]0xfc + 'ller.at',
    'https://[::1]:8080/x', 'https://127.0.0.1/a', 'lab.example.at/path', 'https://x.at/#/a', 'https://x.at:99999/', '127.1', '999.999.999.999', 'ftp://x.at/', 'nodot', 'a b.at',
    'lab.at:8080', 'https://u:p@x.at/', 'lab.123', '0x7f.1', 'https://lab.123/reports/', "https://lab.at/path`nbad", "lab.at`tx", 'lab%2eat', 'a_b.at', 'lab.at.',
    ('lab.' + [char]0xff11 + [char]0xff12 + [char]0xff13), ([char]0xff11 + '27.0.0.1'), ('lab' + [char]0x3002 + '123'), 'lab.xn--a', 'https://[fe80::1%12]/', 'https://[fe80::1%25eth0]/b/',
    "https://lab.at/a`tb", 'https://a_b.lab.at/x', 'xn--mller-kva.at', ('https://' + [char]0xff4c + 'ab.at/'),
    'https://[2001:db8::/64]/', 'https://[::1/64]/', ('https://' + [char]0x301 + '.at/'), ([char]0x301 + 'lab.at'), 'http://vetlab/reports/', 'https://[::1]/x', 'https://[2001:db8::1]:8443/a', 'vetlab',
    'https://portal.example.at/befunde/export?filter[species]=', 'https://[::1]x/'
  $mismatch = @()
  foreach ($e in $entries) {
    $ps = -not (Err -Install -DryRun -SetupFile (Write-Setup ($head + $p1 + ',"allowList":[' + (ConvertTo-Json $e) + ']}]}')))
    $one = Join-Path $tmp 'one.json'
    [IO.File]::WriteAllText($one, '{"A":{"allowList":[' + (ConvertTo-Json $e) + ']}}')
    $js = (& node $check $one | ConvertFrom-Json).A.ok
    if ($ps -ne $js) { $mismatch += "$e (script $ps, extension $js)" }
  }
  Check 'allow list: script and extension agree on every sample' (-not $mismatch.Count) ($mismatch -join '; ')

  # Blocked new profiles: the refusal names the way out instead of a loop.
  if (-not (Test-Path $root)) { New-Item $root -Force | Out-Null } # -Force on an existing key would empty it
  New-ItemProperty $root -Name BrowserAddPersonEnabled -PropertyType DWord -Value 0 -Force | Out-Null
  $e = Err -Install -DryRun -SetupFile (Write-Setup ($head.Replace('"profiles":[', '"browser":{"blockDangerousDownloads":true,"allowNewProfiles":false},"profiles":[') + '{"name":"New","braveProfile":"Neu"}]}'))
  Check 'blocked new profiles: only the narrow -NewProfiles commands' ($e -match [regex]::Escape('brave-lockdown.ps1 -NewProfiles Allow') -and $e -match [regex]::Escape('brave-lockdown.ps1 -NewProfiles Block') -and $e -notmatch '-Apply') $e
  $e = Err -Install -DryRun -SetupFile (Write-Setup ($head.Replace('"Praxis",', '') + $p1 + '},{"name":"B","braveProfile":"Profile 2"}]}'))
  Check 'blocked new profiles: no unblock hint for a mapping error' ($e -match 'several setups' -and $e -notmatch 'NewProfiles') $e
  Remove-ItemProperty $root -Name BrowserAddPersonEnabled

  $e = try { & $script -Install -DryRun -Scope User -SetupFile (Write-Setup ($head + $p1 + '}]}')) -RegistryRoot $root -StateRoot $state -UserDataDir 'C:\Users\SomeoneElse\AppData\Local\BraveSoftware\Brave-Browser\User Data' 6>$null | Out-Null; '' } catch { $_.Exception.Message }
  Check "user scope refuses another account's Brave folder" ($e -match 'Use -Scope Machine') $e
  Check 'user scope refuses a browser section' ((Err -Install -SetupFile (Write-Setup ($head.Replace('"profiles":[', '"browser":{"keepBraveExtras":true},"profiles":[') + $p1 + '}]}')) -Scope User) -match 'Scope User cannot apply')
  Set-Profiles '{"Default":{"name":"Gerhard"},"Profile 2":{"name":"Praxis"},"Profile 3":{"name":"Praxis"}}'
  Check 'refuses an ambiguous display name' ((Err -Install -DryRun -SetupFile (Write-Setup ('{"format":"spqrk-profile-lock-setup","extensionId":"' + $id + '","unmanagedProfiles":["Gerhard","Profile 3"],"profiles":[{"name":"A","braveProfile":"Praxis"}]}'))) -match 'used by several folders')
  Check 'a folder name settles it' (-not (Err -Install -DryRun -SetupFile (Write-Setup ('{"format":"spqrk-profile-lock-setup","extensionId":"' + $id + '","unmanagedProfiles":["Gerhard","Profile 3"],"profiles":[{"name":"A","braveProfile":"Profile 2"}]}'))))

  $st = Run -Status -ExtensionId $id | Out-String
  Check 'status lists setups without hashes' ($st -match 'X\s+lock=True profilePIN=True' -and $st -notmatch '942eed')
  Check 'install recorded the Brave folders' ([bool](Get-ItemProperty "$state\Setup\$id" -ErrorAction SilentlyContinue).targets)
  Run -Clear -ExtensionId $id | Out-Null
  Check 'clear removes the setups, the folder record and empty keys' (-not (Test-Path "$root\3rdparty") -and -not (Test-Path "$state\Setup"))
  # An interrupted clear (setups gone, record left) is finished by the next one.
  New-Item "$state\Setup\$id" -Force | Out-Null
  New-ItemProperty "$state\Setup\$id" -Name targets -PropertyType String -Value '{}' | Out-Null
  $out = Run -Clear -ExtensionId $id | Out-String
  Check 'clear finishes a half-done clear' (-not (Test-Path "$state\Setup")) $out
} finally {
  if (Test-Path $base) { Remove-Item $base -Recurse -Force }
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
}
if ($fail) { "$fail failed"; exit 1 } else { 'all passed' }
