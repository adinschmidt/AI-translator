# Einstellungen

Klicke auf das Erweiterungssymbol. Änderungen werden automatisch gespeichert. Die Oberflächensprache ist unabhängig von der Zielsprache; wähle eine von 12 Sprachen oder die Browsersprache. Das Design kann hell, dunkel oder systemabhängig sein.

Der Basismodus bietet OpenAI, Anthropic und Google. Der erweiterte Modus bietet 13 Anbieter und speichert Schlüssel, Modell, Endpunkt und Reasoning je Anbieter. Beim Wechsel des Modus wird die Zielsprache übernommen. Sie ist anfangs Englisch, freie Spracheingaben sind möglich. Der Basismodus übersetzt mit Standardmodell und Standardendpunkt des Anbieters und lässt die im erweiterten Modus gespeicherten Werte unverändert. Cloudflare AI Gateway behält seinen Endpunkt, weil er deine Konto-ID enthält.

**Modelle aktualisieren** fragt den Anbieter ab. Auch Änderungen an Anbieter, Schlüssel oder Endpunkt können die Liste laden. Bei Fehlern erscheinen integrierte Vorschläge. Du kannst filtern oder eine Modell-ID eingeben. **Standardwert einsetzen** setzt das jeweilige Feld zurück.

## Sprache und Anweisungen

Die Schaltfläche an der Textauswahl, das Kontextmenü und die Seitenübersetzung verwenden die Zielsprache und die zusätzlichen Anweisungen des erweiterten Modus, etwa „Fachbegriffe beibehalten“. Die Schaltfläche teilt dem Modell außerdem die erkannte Ausgangssprache mit.

## Reasoning und Verhalten

Im erweiterten Modus bietet **Override reasoning** die Werte `none`, `minimal`, `low`, `medium`, `high` und `xhigh`, anfangs `low`. Ausgeschaltet gelten kostensparende Übersetzungsvorgaben für empfohlene Modelle, sonst die Anbietervorgaben. Nicht unterstützte Stufen können ignoriert oder abgelehnt werden. Qwen Flash schaltet mit None das Denken aus und mit anderen Stufen ein.  Der Basismodus wendet die Vorgabe nicht an. Modelle können Werte ignorieren oder ablehnen. Mehr Reasoning kann Kosten und Wartezeit erhöhen. Die Erweiterung setzt keine Ausgabetoken-Grenze; Anbietergrenzen gelten weiterhin.

In beiden Modi gibt es Schalter für die Auswahlschaltfläche, standardmäßig an; das Offenhalten mehrerer Fenster, aus; und die Schwärzung sensibler Daten, an. Der erweiterte Modus ergänzt Debugging, standardmäßig aus. Die Schwärzung erkennt bestimmte E-Mail-Adressen, Telefonnummern, Kartennummern, US-SSNs und kanadische SINs, kann aber Daten übersehen. Geschwärzter Text bleibt im Ergebnis geschwärzt.

Schlüssel und Einstellungen verwenden `chrome.storage.sync` und können zwischen Geräten synchronisiert werden. Ohne Debugging werden nur Warnungen und Fehler protokolliert; Fehler können Inhalte enthalten. Siehe [Datenschutz](/de/privacy).
