# BSC Surheim – eigener Kalender

Dies ist ein erster lauffähiger Projektstand für einen individuell gestalteten Vereinskalender.

## Enthalten
- Dunkles, responsives Design
- Monats- und Listenansicht
- Filter für Herren 1–3, Jugend 1–2 und Allgemein
- Farben: Grün, Gelb, Lila, Blau, Rot; Allgemein in Grau
- Einlesen der fünf myTischtennis-ICS-Feeds und des veröffentlichten iCloud-ICS-Feeds
- Cloudflare Worker als Daten-Endpunkt und statische Website-Auslieferung

## Noch zu beachten
- Jugend-Rückrundenfeed ist noch nicht verfügbar und daher nicht enthalten.
- Die ICS-Feeds werden serverseitig abgerufen. Wenn myTischtennis oder iCloud Abrufe blockieren, muss die Quelle bzw. ein Abrufintervall angepasst werden.
- Die Erkennung „Nur Heimspiele“ ist derzeit eine einfache Textsuche nach Heim-/Ortsangaben. Vor dem Livebetrieb muss sie mit echten Feed-Daten geprüft und gegebenenfalls an das tatsächliche ICS-Format angepasst werden.
- Wiederholungsregeln (RRULE), Serienausnahmen, Zeitzonen-Sonderfälle und mehrtägige Termine sind in diesem ersten Prototyp noch nicht vollständig ausgewertet.
- Die fünf Teamfarben sind vorläufig nach der vorgeschlagenen Zuordnung vergeben: H1 Grün, H2 Gelb, H3 Lila, J1 Blau, J2 Rot.

## Lokal testen
Voraussetzungen: Node.js und npm.

```bash
npm install
npm run dev
```

## Auf Cloudflare veröffentlichen
1. Ein Cloudflare-Konto anlegen bzw. anmelden.
2. Dieses Projekt in eine lokale Entwicklungsumgebung übernehmen.
3. `npm install` ausführen.
4. Mit `npx wrangler login` Cloudflare verbinden.
5. Mit `npm run deploy` veröffentlichen.
6. Die ausgegebene `workers.dev`-Adresse öffnen und prüfen.

## In Webnode einbetten
Nach erfolgreicher Veröffentlichung die Worker-Adresse einsetzen:

```html
<div style="width:100%; min-height:900px;">
  <iframe
    src="https://DEIN-PROJEKT.DEIN-ACCOUNT.workers.dev/"
    title="BSC Surheim – Spielplan und Termine"
    loading="lazy"
    style="width:100%; height:1000px; border:0; border-radius:16px;"
    allowfullscreen>
  </iframe>
</div>
```

Die Höhe kann später an die Webnode-Seite angepasst werden.

## Kalenderquellen ändern
Alle Feed-URLs und Farben stehen zentral am Anfang von `src/index.js` im Array `FEEDS`.
