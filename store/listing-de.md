Herausgeber: SPQRK

Title (aus dem Paket, extName): Profile Lock – PIN für Browser-Profile

Summary (aus dem Paket, extDesc, max. 132 Zeichen): PIN-Sperre für Browser-Profile und Download-Sperre an geteilten Computern. Sperrt bei Neustart, Inaktivität und Bildschirmsperre.

Description:
Ein Computer, eine Anmeldung, mehrere Personen: die Kasse im Geschäft, die Anmeldung einer Gemeinschaftspraxis. Jede Person hat ein eigenes Chrome- oder Brave-Profil, aber jedes Profil ist für alle nur einen Klick entfernt. Wer daran sitzt, öffnet versehentlich das falsche Profil, oder absichtlich: Jemand aus dem Team schaut sich im Profil der Geschäftsführung um.

Profile Lock legt eine PIN vor die Profile, die Sie auswählen, und kann dort Downloads sperren. Eine Abschreckung, keine Verschlüsselung.

Funktionen
- Profil-PIN: jeder Tab zeigt den Sperrbildschirm, bis die PIN stimmt (Web, interne Seiten, Dateien, andere Erweiterungen).
- Sperrt nach jedem Browser-Start, mit der Bildschirmsperre, wenn das letzte Fenster des Profils schließt, und nach einer wählbaren Zeit ohne Benutzung: 1, 2, 5, 10, 15 oder 30 Minuten, 1, 2, 4 oder 8 Stunden, oder nie. „Nie“ schaltet nur diese Zeit ab; die anderen Auslöser bleiben.
- Sofort sperren über die Symbolleiste oder mit Alt+Umschalt+L.
- Downloads in diesem Profil abbrechen. PDFs ansehen und drucken bleibt möglich.
- Download-Zeitfenster (5–60 Min.) mit der PIN; endet von selbst, beim Sperren und beim Neustart.
- Ausnahmen: Downloads von festgelegten Seiten (z. B. Laborportal) bleiben erlaubt, solange das Profil entsperrt ist.
- Admin-PIN (optional) schützt die Einstellungen, sodass die Profil-PIN allein die Download-Sperre nicht lockern kann.
- Nach 5 falschen PINs Wartezeit ab 30 Sekunden, verdoppelt bis 15 Minuten.
- Einrichtungsdatei: alle Profile eines Computers aus einer Datei einrichten, importiert in den Einstellungen jedes Profils.
- Deutsch und Englisch, hell und dunkel. PIN: 4–12 Ziffern. Optionaler Name auf dem Sperrbildschirm.
- Chrome und Brave (Chromium 120+) unter Windows, macOS und Linux.

Einrichten
1. Die Erweiterung in jedem Browser-Profil installieren, das sie braucht (sie überträgt sich nicht auf andere Profile; das Symbol liegt oft im Puzzle-Menü, bis Sie es anheften). Einstellungen öffnen, eine Profil-PIN setzen und die Sperre einschalten.
2. Download-Sperre einschalten. Sie braucht eine PIN: die Profil-PIN oder eine Admin-PIN, wenn die Profil-PIN allein die Einstellungen nicht öffnen soll.
3. Damit niemand sie entfernen kann: von einem Admin per Richtlinie installieren lassen (ExtensionInstallForcelist). Anleitung und Windows-Einrichtungspaket: https://github.com/realspqrk/spqrk-profile-lock

Grenzen
Damit niemand sie entfernt, installiert ein Admin die Erweiterung per Richtlinie; sonst lässt sie sich entfernen. Mit Richtlinie braucht das Entfernen einen Admin, der die Richtlinie ändert.
Abschreckung, keine Verschlüsselung. Der Profilordner bleibt für das gemeinsame Benutzerkonto lesbar.
Das Sperren mit der Bildschirmsperre funktioniert, wo das System sie meldet (Windows, macOS, ChromeOS; unter Linux je nach Desktop).
Lesezeichenleiste und Adressvorschläge bleiben sichtbar. In Brave kann die neue Tab-Seite beim Start aufblitzen.
Pop-ups anderer Erweiterungen (etwa ein Passwort-Manager) sind nicht abgedeckt; dafür eine eigene PIN setzen.

Kostenlos und quelloffen (MIT): https://github.com/realspqrk/spqrk-profile-lock

Datenschutz
Nichts verlässt das Gerät: keine Server, keine Statistik, kein Fremdcode. Tab-Adressen und Download-Quellen werden nur auf diesem Gerät gelesen, für den Sperrbildschirm und die Download-Regeln. PINs nur als Hash (PBKDF2-SHA256) hier im Browser-Profil. Datenschutzerklärung: https://www.spqrk.at/profile-lock/privacy

Category suggestion: Privacy & Security (Datenschutz und Sicherheit)

Keywords:
- Browser-Profil mit PIN sperren
- gemeinsam genutzter Computer
- Downloads sperren
- Brave Chrome Profil
- Kasse, Praxis, Büro
