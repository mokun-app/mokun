// German legal texts (the legally binding language). Built into de/*.html by build-legal.mjs.
// Facts about data flows are read from the code; the file paths are listed in the commit body,
// not here. When a flow in the app changes, change the matching section of app privacy.

const OPERATOR = `Nikias Herzhauser<br />
Mannheimer Straße 12<br />
69115 Heidelberg<br />
Deutschland`;

const AUTHORITY = `Der Landesbeauftragte für den Datenschutz und die Informationsfreiheit Baden-Württemberg,
Postfach 10 29 32, 70025 Stuttgart (Hausanschrift: Heilbronner Straße 35, 70191 Stuttgart),
<a href="https://www.baden-wuerttemberg.datenschutz.de/beschwerde/" rel="noopener noreferrer">Beschwerdeformular</a>`;

const RIGHTS = `
        <h2>Ihre Rechte</h2>
        <p>Soweit ich personenbezogene Daten von Ihnen verarbeite, haben Sie nach der DSGVO das Recht auf:</p>
        <ul>
          <li>Auskunft (Art.&nbsp;15),</li>
          <li>Berichtigung (Art.&nbsp;16),</li>
          <li>Löschung (Art.&nbsp;17),</li>
          <li>Einschränkung der Verarbeitung (Art.&nbsp;18),</li>
          <li>Datenübertragbarkeit (Art.&nbsp;20) und</li>
          <li>Widerspruch gegen Verarbeitungen, die auf Art.&nbsp;6 Abs.&nbsp;1 lit.&nbsp;f DSGVO beruhen (Art.&nbsp;21). Legen Sie Widerspruch ein, verarbeite ich die Daten nicht mehr, außer ich kann zwingende schutzwürdige Gründe nachweisen.</li>
        </ul>
        <p>Eine erteilte Einwilligung können Sie jederzeit mit Wirkung für die Zukunft widerrufen (Art.&nbsp;7 Abs.&nbsp;3 DSGVO). Schreiben Sie dazu an <a href="mailto:hello@mokun.app">hello@mokun.app</a>.</p>
        <p>Sie haben außerdem das Recht, sich bei einer Datenschutz-Aufsichtsbehörde zu beschweren (Art.&nbsp;77 DSGVO). Für meinen Wohnsitz ist zuständig: ${AUTHORITY}. Sie können sich auch an die Behörde an Ihrem eigenen Wohnort wenden.</p>`;

export default {
  lang: "de",
  skip: "Zum Inhalt springen",
  home: "Mokun Startseite",
  theme: "Design wechseln",
  updated: "Stand",
  date: "13. Dezember 2026",
  license: "Open Source · Apache 2.0",
  footerLabel: "Rechtliches",
  contact: "Kontakt",
  pages: {
    impressum: {
      title: "Impressum",
      heading: "Impressum",
      description: "Anbieterkennzeichnung für mokun.app nach § 5 DDG und § 18 MStV.",
      body: `
        <p>Angaben gemäß § 5 DDG und § 18 Abs.&nbsp;1 MStV.</p>

        <h2>Anbieter</h2>
        <p>${OPERATOR}</p>
        <p>Mokun ist ein privates, kostenloses Open-Source-Projekt. Ich handle als Privatperson, nicht als Unternehmen; es gibt keine Gesellschaft, kein Registereintrag und keine Umsatzsteuer-Identifikationsnummer.</p>

        <h2>Kontakt</h2>
        <p>
          E-Mail: <a href="mailto:hello@mokun.app">hello@mokun.app</a><br />
          Post: Anschrift wie oben<br />
          Öffentlich und ohne E-Mail: <a href="https://github.com/mokun-app/mokun/issues" rel="noopener noreferrer">GitHub Issues</a> des Projekts
        </p>
        <p>Eine Telefonnummer biete ich nicht an. Für eine schnelle, unmittelbare Kontaktaufnahme stehen die E-Mail-Adresse und die GitHub Issues zur Verfügung; Anfragen beantworte ich auf demselben Weg. Beiträge in GitHub Issues sind öffentlich einsehbar; schreiben Sie dort keine persönlichen Daten, sondern nutzen Sie dafür die E-Mail-Adresse.</p>

        <h2>Verantwortlich für journalistisch-redaktionelle Inhalte</h2>
        <p>Nach § 18 Abs.&nbsp;2 MStV:<br />${OPERATOR}</p>

        <h2>Haftung für Inhalte</h2>
        <p>
          Als Diensteanbieter bin ich nach § 7 Abs.&nbsp;1 DDG für eigene Inhalte auf diesen Seiten nach den
          allgemeinen Gesetzen verantwortlich. Nach §§ 8 bis 10 DDG bin ich jedoch nicht verpflichtet,
          übermittelte oder gespeicherte fremde Informationen zu überwachen oder nach Umständen zu forschen,
          die auf eine rechtswidrige Tätigkeit hinweisen. Verpflichtungen zur Entfernung oder Sperrung der
          Nutzung von Informationen nach den allgemeinen Gesetzen bleiben unberührt. Eine Haftung ist erst ab
          dem Zeitpunkt der Kenntnis einer konkreten Rechtsverletzung möglich; bei Bekanntwerden entsprechender
          Rechtsverletzungen entferne ich die Inhalte umgehend.
        </p>

        <h2>Haftung für Links</h2>
        <p>
          Diese Seiten enthalten Links zu externen Websites Dritter (zum Beispiel GitHub), auf deren Inhalte
          ich keinen Einfluss habe. Für diese fremden Inhalte kann ich keine Gewähr übernehmen. Für die
          Inhalte der verlinkten Seiten ist stets der jeweilige Anbieter verantwortlich. Zum Zeitpunkt der
          Verlinkung waren keine Rechtsverstöße erkennbar.
        </p>

        <h2>Urheberrecht, Lizenz und Marken</h2>
        <p>
          Die von mir erstellten Inhalte dieser Seiten unterliegen dem deutschen Urheberrecht. Die Software
          Mokun steht unter der <a href="https://github.com/mokun-app/mokun/blob/main/LICENSE" rel="noopener noreferrer">Apache-Lizenz 2.0</a>.
          Namen und Logos von Modellanbietern und Diensten sind Marken ihrer jeweiligen Inhaber und dienen
          nur dazu, die unterstützten Dienste zu benennen. Die Design-Vorlagen in den Beispielen stammen aus
          dem Projekt OpenDesign (Apache-2.0).
        </p>`
    },

    privacy: {
      title: "Datenschutzerklärung (Website)",
      date: "22. Dezember 2026",
      heading: "Datenschutzerklärung für die Website",
      description:
        "Datenschutzerklärung für mokun.app nach Art. 13 DSGVO: Hosting bei GitHub Pages, Kontakt per E-Mail, keine Cookies, kein Tracking.",
      body: `
        <p>
          Diese Erklärung gilt für die Website <strong>mokun.app</strong>. Für die Programme selbst gilt die
          <a href="app-datenschutz.html">Datenschutzerklärung der App</a>, für die Browser-Erweiterung die
          <a href="erweiterung-datenschutz.html">Datenschutzerklärung der Erweiterung</a>.
        </p>

        <h2>1. Verantwortlicher</h2>
        <p>${OPERATOR}<br />E-Mail: <a href="mailto:hello@mokun.app">hello@mokun.app</a></p>
        <p>Einen Datenschutzbeauftragten habe ich nicht benannt; dazu bin ich nicht verpflichtet.</p>

        <h2>2. Kurzfassung</h2>
        <ul>
          <li>Die Website setzt keine Cookies, hat keine Konten und bindet keine Analyse-, Werbe- oder Social-Media-Dienste ein.</li>
          <li>Schriften, Bilder und Skripte liegen auf derselben Domain. Die einzige Anfrage an einen anderen Server ist die Abfrage der neuesten Version bei GitHub im Download-Bereich (Abschnitt 4).</li>
          <li>Mit Ihnen in Kontakt komme ich nur, wenn Sie mir schreiben.</li>
        </ul>

        <h2>3. Hosting bei GitHub Pages</h2>
        <p>
          Die Website wird über <strong>GitHub Pages</strong> ausgeliefert, einen Dienst der GitHub Inc.,
          88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, USA. Beim Aufruf einer Seite verarbeitet
          GitHub technisch notwendige Verbindungsdaten, insbesondere Ihre IP-Adresse, Datum und Uhrzeit,
          die angeforderte Adresse, die übertragene Datenmenge sowie Browser- und Betriebssystemangaben
          (User-Agent); GitHub setzt dafür eigene Dienstleister ein, etwa ein Content-Delivery-Netz. Ich selbst erhalte diese Server-Protokolle nicht und kann Besucher damit nicht
          identifizieren.
        </p>
        <p>
          Rechtsgrundlage ist Art.&nbsp;6 Abs.&nbsp;1 lit.&nbsp;f DSGVO: Mein berechtigtes Interesse ist,
          die Website sicher, stabil und ohne eigenen Server bereitzustellen. Wie lange GitHub die Daten
          speichert, legt GitHub fest; Einzelheiten stehen in der
          <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement" rel="noopener noreferrer">Datenschutzerklärung von GitHub</a>.
        </p>
        <p>
          <strong>Übermittlung in die USA.</strong> GitHub verarbeitet Daten auch in den USA. GitHub gibt in
          seiner Datenschutzerklärung an, am EU-US Data Privacy Framework teilzunehmen, für das die
          Europäische Kommission einen Angemessenheitsbeschluss erlassen hat (Durchführungsbeschluss (EU)
          2023/1795), und sich ergänzend auf die EU-Standardvertragsklauseln zu stützen. Die Teilnahme habe
          ich nicht selbst im Register des US-Handelsministeriums geprüft.
        </p>

        <h2>4. Download-Bereich: Abfrage bei GitHub</h2>
        <p>
          Beim Laden der Startseite fragt Ihr Browser die öffentliche Schnittstelle von GitHub
          (<code>api.github.com</code>) nach der neuesten Programmversion und zeigt danach den passenden
          Download für Ihr Betriebssystem. GitHub erhält dabei, wie beim Seitenaufruf, Ihre IP-Adresse und
          die üblichen Verbindungsdaten. Welches Betriebssystem Sie nutzen, erkennt nur Ihr Browser; diese
          Angabe wird nicht übertragen. Rechtsgrundlage: Art.&nbsp;6 Abs.&nbsp;1 lit.&nbsp;f DSGVO (Interesse
          an einem Download, der zu Ihrem System passt). Die Antwort wird bis zum Schließen des Tabs im
          Sitzungsspeicher Ihres Browsers gehalten (siehe Abschnitt 5).
        </p>
        <p>
          Wenn Sie einen Download oder einen Link zu GitHub anklicken, verlassen Sie diese Website; ab dann
          gilt die Datenschutzerklärung von GitHub. Dasselbe gilt für den Link zum Chrome Web Store, dort
          mit der Datenschutzerklärung von Google, und für einen Link zu Apples App Store, sobald er
          angeboten wird.
        </p>

        <h2>5. Speicher im Browser (§ 25 TDDDG)</h2>
        <p>Die Website setzt keine Cookies. Sie nutzt zwei Einträge im Browser, beide nur für eine Funktion, die Sie selbst auslösen:</p>
        <ul>
          <li><code>mokun-theme</code> im lokalen Speicher: Ihre Wahl von hellem oder dunklem Design, wenn Sie den Schalter betätigen. Sie bleibt auf Ihrem Gerät.</li>
          <li><code>mokun-release:…</code> im Sitzungsspeicher: die Antwort von GitHub aus Abschnitt 4, bis Sie den Tab schließen.</li>
        </ul>
        <p>
          Beide Einträge sind erforderlich, um einen ausdrücklich gewünschten Dienst zu erbringen
          (§ 25 Abs.&nbsp;2 Nr.&nbsp;2 TDDDG); eine Einwilligung ist dafür nicht nötig. Löschen können Sie sie
          in den Einstellungen Ihres Browsers.
        </p>

        <h2>6. Domain und DNS bei Cloudflare</h2>
        <p>
          Die Domain mokun.app wird bei <strong>Cloudflare, Inc.</strong> (101 Townsend St, San Francisco,
          CA 94107, USA) verwaltet. Cloudflare beantwortet die DNS-Anfragen für die Domain
          (Namensauflösung); der Datenverkehr der Website selbst läuft nicht über Cloudflare, sondern
          direkt zu GitHub Pages. Bei der Namensauflösung kann Cloudflare Anfragen protokollieren, die Ihr
          DNS-Resolver stellt. Rechtsgrundlage: Art.&nbsp;6 Abs.&nbsp;1 lit.&nbsp;f DSGVO (Erreichbarkeit der
          Domain). Cloudflare nimmt nach eigenen Angaben am EU-US Data Privacy Framework teil.
        </p>

        <h2>7. Kontakt per E-Mail</h2>
        <p>
          Das Postfach hello@mokun.app liegt bei der <strong>Proton AG</strong> (Route de la Galaise 32, 1228
          Plan-les-Ouates, Schweiz), die Ihre Nachricht und ihre Metadaten (Absender, Empfänger, Betreff,
          Zeitpunkt, Inhalt) für mich verarbeitet. Für die Schweiz besteht ein Angemessenheitsbeschluss der
          EU-Kommission. Ich verwende Ihre Angaben (E-Mail-Adresse, Name, Inhalt) nur, um Ihre Anfrage zu
          beantworten.
        </p>
        <p>
          Rechtsgrundlage ist Art.&nbsp;6 Abs.&nbsp;1 lit.&nbsp;b DSGVO, wenn es um einen Vertrag oder
          Vorvertragliches geht, sonst lit.&nbsp;f (mein Interesse, Anfragen zu beantworten). Ich lösche die
          Nachricht, sobald Ihre Anfrage erledigt ist und keine gesetzliche Aufbewahrungspflicht
          entgegensteht. Eine normale E-Mail ist auf dem Transportweg nicht durchgehend verschlüsselt;
          schicken Sie keine vertraulichen Daten, wenn Sie das nicht möchten.
        </p>

        <h2>8. GitHub Issues</h2>
        <p>
          Was Sie in den GitHub Issues des Projekts schreiben, ist öffentlich und liegt bei GitHub; dafür
          gilt die Datenschutzerklärung von GitHub, und GitHub ist für diese Verarbeitung verantwortlich.
          Ich sehe Ihren GitHub-Namen und Ihre Beiträge wie jeder andere Besucher. Möchten Sie einen Beitrag
          löschen lassen, schreiben Sie mir.
        </p>

        <h2>9. Pflicht zur Bereitstellung, automatisierte Entscheidungen</h2>
        <p>
          Sie müssen mir keine Daten geben, um die Website zu nutzen; die technisch notwendigen
          Verbindungsdaten aus Abschnitt 3 fallen beim Abruf jedoch zwingend an. Es gibt keine
          automatisierte Entscheidungsfindung und kein Profiling.
        </p>
${RIGHTS}

        <h2>Änderungen</h2>
        <p>Ich passe diese Erklärung an, wenn sich die Website, das Hosting oder die Rechtslage ändern. Es gilt die jeweils hier veröffentlichte Fassung; das Datum steht oben.</p>`
    },

    app: {
      title: "Datenschutzerklärung (App)",
      date: "24. Dezember 2026",
      heading: "Datenschutzerklärung für die Mokun-Apps",
      description:
        "Datenschutzerklärung für Mokun auf macOS, Windows und Linux sowie die iPhone-App Mokun Companion: welche Daten auf Ihrem Gerät bleiben und wohin Verbindungen gehen.",
      body: `
        <p>
          Diese Erklärung gilt für <strong>Mokun</strong> auf macOS, Windows und Linux und für die iPhone-App
          <strong>Mokun Companion</strong>. Die Browser-Erweiterung hat eine eigene
          <a href="erweiterung-datenschutz.html">Erklärung</a>, die Website ebenfalls
          (<a href="datenschutz.html">Datenschutz Website</a>). Mokun ist freie Software (Apache 2.0); den
          Quelltext, aus dem sich jede Angabe unten nachprüfen lässt, finden Sie auf
          <a href="https://github.com/mokun-app/mokun" rel="noopener noreferrer">GitHub</a>.
        </p>

        <h2>1. Verantwortlicher und Kurzfassung</h2>
        <p>${OPERATOR}<br />E-Mail: <a href="mailto:hello@mokun.app">hello@mokun.app</a></p>
        <ul>
          <li><strong>Ich betreibe keinen Server, auf dem Mokun Ihre Daten sammelt.</strong> Es gibt kein Konto, keine Anmeldung bei mir, keine Nutzungsstatistik, keine Absturzberichte, keine Werbung und kein Tracking. Daten aus der App erhalte ich nur, wenn Sie mir eine Antwort melden (Abschnitt 5.1).</li>
          <li>Ihre Chats, Dateien, Erinnerungen und Einstellungen liegen auf Ihrem Gerät.</li>
          <li>
            Mokun verbindet sich nur dann mit anderen Servern, wenn Sie eine Funktion nutzen, die
            das braucht: ein Sprachmodell eines Anbieters, den Sie einrichten, die Websuche, ein
            Konnektor, den Sie anschalten, oder ein Download. Von selbst sucht es auf dem Mac und
            unter Windows nach Updates (Abschnitt 4.8). Abschnitt 4 nennt jede dieser Verbindungen.
            An diese Dritten gehen Daten, auf die ich keinen Einfluss habe; sie sind für ihre
            Verarbeitung selbst verantwortlich.
          </li>
          <li>Mit einem lokalen Modell (LM Studio, Ollama, llama.cpp) auf Ihrem Rechner verlässt der Inhalt Ihrer Chats das Gerät nicht.</li>
        </ul>

        <h2>2. Was auf Ihrem Gerät bleibt</h2>
        <p>Mokun speichert in seinem Datenordner und in den Projektordnern, die Sie öffnen:</p>
        <ul>
          <li>Chats und Verläufe, Erinnerungen (SQLite-Datenbank), Suchindex und Vektordaten der Wissensbasis, Artefakte, Einstellungen, Protokolle und Prüfpunkte zum Zurückspulen von Änderungen.</li>
          <li>API-Schlüssel und Anmeldedaten im Schlüsselspeicher Ihres Systems (macOS-Schlüsselbund bzw. der Anmeldedaten- oder Geheimnisspeicher von Windows und Linux), nicht im Klartext in den Einstellungen.</li>
          <li>Sicherungen sind Dateien, die Sie selbst erzeugen (Einstellungen, Sicherung), auf Wunsch mit Passwort. Eine Cloud-Synchronisation gibt es nicht.</li>
        </ul>
        <p>
          Der Datenordner liegt auf macOS unter <code>~/Library/Application Support/mokun</code>, auf Windows
          unter <code>%APPDATA%\\mokun</code>, auf Linux unter <code>~/.config/mokun</code>; zusätzlich legt Mokun
          technische Dateien (etwa Laufzeit-Kennungen) unter <code>~/.mokun</code> ab. Spracherkennung und
          Sprachausgabe laufen auf dem Desktop mit mitgelieferten Modellen auf dem Gerät. Die Modelle für
          Suche, Texterkennung und Sprache sind im Programm enthalten und werden nicht nachgeladen.
        </p>

        <h2>3. Berechtigungen</h2>
        <p>
          Mokun arbeitet in den Ordnern, die Sie öffnen oder freigeben, und fragt vor Änderungen und
          Befehlen nach, wenn Sie es so eingestellt haben. Befehle laufen in der Sandbox des Betriebssystems,
          standardmäßig ohne Netzwerk. Das Betriebssystem fragt Sie gesondert nach Zugriff auf Mikrofon,
          Dateien oder Ordner.
        </p>

        <h2>4. Verbindungen, die Mokun aufbaut</h2>
        <p>Alles, was nicht in dieser Liste steht, tut Mokun nicht.</p>

        <h3>4.1 Sprachmodell-Anbieter, die Sie einrichten</h3>
        <p>
          Sie wählen, welches Modell antwortet. Bei einem Cloud-Anbieter (zum Beispiel OpenRouter,
          Anthropic, OpenAI, Azure OpenAI, Google Gemini, DeepSeek, Mistral, xAI, Groq, Together,
          Fireworks, Cerebras, SambaNova, DeepInfra, Novita, Nebius, Moonshot, Z.AI, Alibaba DashScope,
          MiniMax, OpenCode Go oder ein eigener Endpunkt) sendet Mokun an dessen Server, was für die
          Antwort nötig ist: Ihre Nachrichten, Anweisungen, Auszüge aus Dateien, die der Assistent liest,
          Bilder und Ergebnisse von Werkzeugen, dazu Ihren API-Schlüssel. Wie der Anbieter die Daten
          verwendet und speichert, regelt seine Datenschutzerklärung. Die Anmeldung mit dem
          ChatGPT-Abonnement läuft über <code>auth.openai.com</code>; die Zugangsdaten verbleiben auf Ihrem
          Gerät. Ein lokaler Server (LM Studio, Ollama, llama.cpp) wird unter der Adresse angesprochen,
          die Sie eintragen; Mokun sucht laufende lokale Server auf Ihrem Rechner auch selbst. Tragen Sie die
          Adresse eines entfernten Rechners ein, gehen die Daten dorthin.
        </p>
        <p>
          Der Anbieter „Mokun“ führt ein Modell auf Ihrem Rechner aus, mit dem Programm llama.cpp,
          das der App beiliegt. Ihre Nachrichten und Dateien verlassen den Rechner dafür nicht.
        </p>

        <h3>4.2 Modellkataloge</h3>
        <p>
          Um Fenstergrößen und Fähigkeiten eines Modells zu kennen, lädt Mokun den öffentlichen Katalog
          <code>models.dev</code> (bei Cloud-Anbietern) und fragt bei einem unbekannten Modellnamen die
          <code>huggingface.co</code>-Schnittstelle nach dem Namen. Dabei erfahren die Betreiber Ihre
          IP-Adresse und im zweiten Fall den Modellnamen, nicht den Inhalt Ihrer Chats.
        </p>
        <p>
          Für Modelle, die auf Ihrem Rechner laufen, fragt Mokun <code>huggingface.co</code>, wenn
          es bei der Einrichtung ein Modell vorschlägt, wenn Sie die Modellsuche öffnen und um Namen
          und Logo der Hersteller angezeigter Modelle zu laden. Hugging Face erfährt Ihre
          IP-Adresse, was Sie in diese Suche eingeben und nach welchen Modellen gefragt wird.
          Speichergröße und Grafikchip Ihres Rechners werden auf Ihrem Rechner verglichen und nicht
          übermittelt.
        </p>
        <p>
          Verlangt der Hersteller eines Modells Ihre Zustimmung, können Sie sich in der Desktop-App über den
          Browser bei <strong>Hugging Face</strong> anmelden; für alle anderen Modelle brauchen Sie dort kein
          Konto. Mokun erhält dann Ihren Benutzernamen und ein Zugangstoken, mit dem es Modelle lesen darf, auf
          die Sie Zugriff haben. Beides liegt verschlüsselt auf Ihrem Gerät und geht nur an Hugging Face;
          „Abmelden“ löscht es. Die Zustimmung geben Sie auf der Seite des Modells; Hugging Face teilt dem
          Hersteller dabei Ihren Namen und Ihre E-Mail-Adresse mit.
        </p>

        <h3>4.3 Websuche und Webseiten</h3>
        <p>
          Wenn der Assistent im Web sucht, geht die Suchanfrage, die er formuliert (sie kann Teile Ihres
          Gesprächs enthalten), standardmäßig an <strong>DuckDuckGo</strong>; fällt das aus, an
          <strong>Exa</strong> (<code>mcp.exa.ai</code>). Haben Sie einen Brave-Schlüssel oder einen
          SearXNG-Server eingetragen, geht sie dorthin. Bildersuche nutzt DuckDuckGo oder Brave. Öffnet der
          Assistent eine Webseite, lädt Mokun sie von dem Server, dem sie gehört; nur öffentliche Adressen,
          nicht Ihr lokales Netz. Der eingebaute Browser lädt die Seiten, die Sie dort öffnen, und holt dazu
          beim ersten Gebrauch und danach in Abständen von einigen Tagen Werbe-Filterlisten (uBlock Origin) von
          <code>raw.githubusercontent.com</code>, <code>ublockorigin.github.io</code>,
          <code>ublockorigin.pages.dev</code> und <code>cdn.jsdelivr.net</code>.
        </p>

        <h3>4.4 Konnektoren (MCP)</h3>
        <p>
          Konnektoren zu Diensten wie Google Drive oder Notion sind aus, bis Sie sie einschalten und sich
          beim jeweiligen Dienst anmelden. Dann gehen die Anfragen des Assistenten an diesen Dienst und
          unterliegen dessen Bedingungen.
        </p>

        <h3>4.5 Orte und Karten</h3>
        <p>
          Zeigt der Assistent Orte auf einer Karte, nutzt Mokun auf dem Mac den Kartendienst von Apple
          (MapKit). Auf Windows und Linux fragt Mokun die Koordinaten bei
          <code>nominatim.openstreetmap.org</code> (OpenStreetMap) ab und lädt Kartenkacheln von
          <code>tiles.openfreemap.org</code>; die Abfrage der Koordinaten lässt sich in den
          Einstellungen ausschalten.
        </p>

        <h3>4.6 Seiten, die der Assistent erstellt</h3>
        <p>
          HTML-Seiten und Vorschauen, die der Assistent schreibt, dürfen Skripte, Stile und Schriften nur
          von <code>cdn.jsdelivr.net</code>, <code>cdnjs.cloudflare.com</code>, <code>unpkg.com</code>,
          <code>esm.sh</code> und Google Fonts (<code>fonts.googleapis.com</code>,
          <code>fonts.gstatic.com</code>) nachladen; Bilder und andere Anfragen nach außen sind gesperrt.
          Öffnen Sie eine solche Seite, sieht der jeweilige Anbieter Ihre IP-Adresse.
        </p>

        <h3>4.7 Downloads von Komponenten</h3>
        <ul>
          <li>
            Modelle, die auf Ihrem Rechner laufen: nur wenn Sie den Download starten, von
            <code>huggingface.co</code> und den Servern, auf die es verweist, geprüft gegen die dort
            veröffentlichte Prüfsumme.
          </li>
          <li>Office-Paket (LibreOffice) für die Darstellung und Umwandlung von Office-Dateien: nur wenn Sie zustimmen, nachdem die App die Größe gezeigt hat, von <code>download.documentfoundation.org</code>, geprüft gegen eine fest hinterlegte Prüfsumme.</li>
          <li>Eine Komponente zum Lesen von Webseiten: beim ersten Webzugriff im Hintergrund von <code>github.com</code> (Release-Datei, ebenfalls mit Prüfsumme).</li>
          <li>Pakete, wenn der Assistent in der Sandbox Befehle wie <code>npm</code> oder <code>pip</code> ausführt: von den üblichen Paketquellen (zum Beispiel <code>registry.npmjs.org</code>, <code>pypi.org</code>, <code>github.com</code>), über einen lokalen Filter, der nur diese Quellen zulässt.</li>
          <li>Sprachserver für Programmiersprachen (LSP): nur wenn Sie in den Einstellungen die Installation auslösen, per <code>npm</code> aus <code>registry.npmjs.org</code>.</li>
        </ul>

        <h3>4.8 Updates</h3>
        <p>
          Auf dem Mac und unter Windows sucht Mokun selbst nach neuen Versionen. Die Dateien liegen
          bei GitHub (<code>github.com</code>), das dabei Ihre IP-Adresse und den Zeitpunkt sieht.
          Jedes Update wird vor der Installation gegen einen in Mokun eingebauten Schlüssel geprüft.
        </p>
        <ul>
          <li>
            <strong>Mac:</strong> einmal am Tag (<code>appcast.xml</code>). Die Anfrage nennt die
            Version von Mokun. Vor der Installation fragt Mokun Sie. Abschalten können Sie die Suche
            unter Einstellungen → Allgemein mit „Automatisch nach Updates suchen“; von Hand suchen
            Sie im App-Menü mit „Nach Updates suchen…“.
          </li>
          <li>
            <strong>Windows</strong>, wenn Mokun mit „Mokun Setup“ installiert ist: 45 Sekunden nach
            dem Start und danach alle sechs Stunden. Die angefragte Datei nennt die Art des
            Prozessors, nicht Ihre Version. Mokun lädt nur die geänderten Teile.
          </li>
          <li>
            <strong>Linux:</strong> Mokun sucht nicht selbst nach Updates. Neue Versionen laden Sie
            von der Website oder von GitHub.
          </li>
        </ul>

        <h3>4.9 Diagnose</h3>
        <p>
          Mokun sendet keine Telemetrie. Nur wenn Sie selbst einen OTLP-Endpunkt in der Umgebung des
          Programms eintragen (eine Funktion für Entwickler), exportiert es Ablaufdaten an diese Adresse.
        </p>

        <h2>5. iPhone-App Mokun Companion</h2>
        <p>
          Die iPhone-App ist eine Fernbedienung für Mokun auf Ihrem Mac. Sie verbindet sich ausschließlich
          mit den Macs, die Sie per QR-Code gekoppelt haben, über Ihr WLAN oder, wenn Sie es einrichten,
          über Tailscale; die Verbindung ist per TLS mit festgelegtem Zertifikat gesichert. Es gibt keinen
          Mokun-Server dazwischen. Chats laufen im Mac; die Texte, Fotos, Kamerabilder und Dateien, die Sie
          am iPhone anhängen, gehen an Ihren Mac und von dort wie in Abschnitt 4 an das Modell, das Sie dort
          gewählt haben.
        </p>
        <ul>
          <li><strong>Auf dem iPhone gespeichert:</strong> die Kopplungs-Token im Schlüsselbund von iOS; Adressen und Zertifikat-Fingerabdrücke Ihrer Macs in den App-Einstellungen; ein schreibgeschützter Zwischenspeicher der Projekte und geöffneten Chats, damit Sie sie auch bei nicht erreichbarem Mac sehen.</li>
          <li><strong>Kamera:</strong> nur zum Scannen des Kopplungs-QR-Codes und, wenn Sie es wählen, für Anhänge.</li>
          <li><strong>Lokales Netzwerk:</strong> um Ihren Mac zu erreichen.</li>
          <li><strong>Mikrofon und Spracherkennung:</strong> für Diktat und Sprechen mit Mokun. Die Erkennung erledigt Apples Spracherkennung. Unterstützt Ihr iPhone die Erkennung auf dem Gerät, verlässt die Aufnahme das Gerät nicht; sonst verarbeitet Apple sie nach seinen Bedingungen. Der erkannte Text geht an Ihren Mac.</li>
          <li><strong>Teilen-Erweiterung:</strong> übergibt Text und Links, die Sie teilen, an einen Chat.</li>
        </ul>
        <p>
          Die App verfolgt Sie nicht und teilt keine Daten zu Werbezwecken. Tailscale ist optional und nicht
          Teil von Mokun; für Tailscale gelten dessen Bedingungen.
        </p>

        <h3>5.1 Eine Antwort melden (Android-App)</h3>
        <p>
          In der Android-App können Sie eine Antwort melden, die gefährlich, beleidigend oder irreführend
          ist. Erst wenn Sie auf „Senden“ tippen, überträgt die App: den gewählten Grund, Ihre Anmerkung,
          falls Sie eine schreiben, den Namen des Modells, die App-Version und Ihre Sprache. Der Text der
          Antwort geht nur mit, wenn Sie das einschalten. Ihr Name, eine E-Mail-Adresse, der übrige Chat und
          Ihre Dateien werden nicht gesendet.
        </p>
        <p>
          Die Meldung geht an einen kleinen Dienst von mir unter report.mokun.app, der bei
          <strong>Cloudflare, Inc.</strong> (101 Townsend St, San Francisco, CA 94107, USA) läuft. Er macht
          daraus eine E-Mail an mich und behält keine Kopie. Cloudflare verarbeitet Ihre IP-Adresse, um die
          Anfrage zuzustellen und um zu begrenzen, wie viele Meldungen ein Anschluss senden kann; in der
          E-Mail steht sie nicht. Cloudflare nimmt nach eigenen Angaben am EU-US Data Privacy Framework teil.
          Die E-Mail liegt in meinem Postfach bei der Proton AG in der Schweiz, für die ein
          Angemessenheitsbeschluss der EU-Kommission besteht.
        </p>
        <p>
          Ich verwende Meldungen nur, um schädliches Verhalten von Mokun zu finden und zu beheben und um zu
          entscheiden, welche Modelle es vorschlägt. Rechtsgrundlage ist Art.&nbsp;6 Abs.&nbsp;1 lit.&nbsp;f
          DSGVO (mein Interesse an einer App, die nicht schadet). Ich lösche eine Meldung spätestens nach 90
          Tagen. Da sie keinen Absender nennt, kann ich nicht antworten und sie auch nicht über Ihren Namen
          wiederfinden; schreiben Sie bitte keine personenbezogenen Daten in die Anmerkung.
        </p>

        <h2>6. Weitergabe, Verkauf, Kinder</h2>
        <p>
          Ich verkaufe keine Daten und gebe keine Daten zu Werbe- oder Analysezwecken weiter, und erhalte außer den Meldungen aus Abschnitt 5.1 auch keine. Mokun richtet sich nicht an Kinder.
        </p>

        <h2>7. Speicherdauer, Löschen und Widerruf</h2>
        <p>
          Die Daten bleiben auf Ihrem Gerät, bis Sie sie löschen. Zum Löschen entfernen Sie Chats und
          Projekte in der App, löschen den Datenordner aus Abschnitt 2 oder deinstallieren die App und
          entfernen den Ordner. Schlüssel entfernen Sie in den Einstellungen (und im Schlüsselbund bzw.
          Anmeldedatenspeicher). Gekoppelte iPhones trennen Sie am Mac in den Einstellungen zur
          Begleit-App (Widerruf einzeln oder für alle); in der iPhone-App entfernen Sie einen Mac, oder
          Sie löschen die App. Konnektoren und Websuche schalten Sie in den Einstellungen aus. Wie lange
          Anbieter aus Abschnitt 4 Daten speichern und wie Sie dort löschen lassen, regeln deren Erklärungen.
        </p>

        <h2>8. Fragen und Beschwerde</h2>
        <p>Fragen zu dieser Erklärung beantworte ich unter <a href="mailto:hello@mokun.app">hello@mokun.app</a>. Außer den Meldungen aus Abschnitt 5.1, die keinen Absender nennen, erhalte ich keine Daten aus der App; mehr verwalte ich dort also nicht, worüber ich Auskunft geben oder was ich löschen müsste; für Daten bei den Anbietern aus Abschnitt 4 wenden Sie sich an diese. Zuständige Aufsichtsbehörde: ${AUTHORITY}.</p>

        <h2>Änderungen</h2>
        <p>Ändert sich, wohin Mokun Verbindungen aufbaut, passe ich diese Erklärung an; das Datum steht oben.</p>`
    },

    extension: {
      title: "Datenschutzerklärung (Browser-Erweiterung)",
      heading: "Datenschutzerklärung für die Mokun-Browser-Erweiterung",
      description:
        "Datenschutzerklärung der Mokun-Erweiterung für Chrome, Edge und Brave: welche Daten sie verarbeitet und warum sie nur mit der Mokun-App auf demselben Computer spricht.",
      body: `
        <p>
          Diese Erklärung gilt für die <strong>Mokun-Browser-Erweiterung</strong> für Chrome, Edge und Brave.
          Für die Mokun-Desktop-App gilt die <a href="app-datenschutz.html">Datenschutzerklärung der App</a>.
        </p>

        <h2>1. Verantwortlicher</h2>
        <p>${OPERATOR}<br />E-Mail: <a href="mailto:hello@mokun.app">hello@mokun.app</a></p>

        <h2>2. Was die Erweiterung tut</h2>
        <p>
          Wenn die Mokun-App sich verbinden möchte, zeigt die Erweiterung Ihnen eine Seite, auf der Sie
          wählen, welche Tabs die App nutzen darf. Nach Ihrer Zustimmung lässt die Erweiterung die App in
          diesen Tabs arbeiten: Sie reicht die Befehle der App an die Tabs weiter und gibt Seitendaten, die
          die App anfordert, an die App zurück. Dazu hängt sie den Chrome-Debugger (Berechtigung
          <code>debugger</code>) an die gewählten Tabs. Das ist ihr einziger Zweck: <em>die Mokun-App in
          Browser-Tabs arbeiten lassen, die Sie wählen, in Ihrem eigenen Browserprofil.</em>
        </p>

        <h2>3. Welche Daten sie verarbeitet</h2>
        <ul>
          <li>Adresse, Titel und Symbol der offenen Tabs, um die Tabs aufzulisten, die Sie teilen können, und anzuzeigen, was Mokun hat.</li>
          <li>Inhalt der Tabs, die Sie geteilt haben (Seitentext, Bildschirmfotos, Cookies des Profils, die die App über den Debugger liest), wenn die App ihn anfordert. Cookies zu lesen gehört dazu, weil die App in angemeldeten Seiten arbeitet. Die Erweiterung verweigert Befehle, die Cookies oder Websitedaten schreiben, Berechtigungen oder Downloads ändern, den Browser schließen oder abstürzen lassen oder Tabs außerhalb der geteilten anlegen oder umschalten.</li>
          <li>Ein zufälliges Kopplungs-Token, das die Erweiterung in ihrem eigenen Speicher anlegt. Es wird nur verwendet, wenn Sie „Mokun ohne Nachfrage verbinden“ ankreuzen, und wirkt wie ein Passwort für die Verbindung. Es geht über die lokale Verbindung an die Mokun-App, nie in eine Webadresse; „Kopplung widerrufen“ macht es unbrauchbar.</li>
          <li>Das Symbol jedes Tabs, das Chrome aus seinem eigenen lokalen Symbolspeicher liefert; dafür geht keine Anfrage an die Websites.</li>
          <li>Die Kennungen der Tab-Gruppen von Mokun, die in <code>chrome.storage.session</code> bis zum Schließen des Browsers bleiben.</li>
        </ul>

        <h2>4. Wohin die Daten gehen</h2>
        <p>
          Nur an die Mokun-App auf demselben Computer, über eine WebSocket-Verbindung an die
          Loopback-Adresse (127.0.0.1 oder [::1]), die die App für jede Verbindung öffnet. Die Erweiterung
          lehnt jeden anderen Host ab. Sie hat keinen Server, stellt keine anderen Netzwerkanfragen, enthält
          keine Analyse oder Werbung und lädt keinen Code aus dem Netz.
        </p>
        <p>
          Was die App danach mit den Daten tut, etwa Seiteninhalt an das von Ihnen gewählte Sprachmodell zu
          senden, regelt die <a href="app-datenschutz.html">Datenschutzerklärung der App</a>. Mit einem
          lokalen Modell verlässt nichts den Computer.
        </p>

        <h2>5. Einhaltung der Chrome Web Store User Data Policy (Limited Use)</h2>
        <p>
          Die Nutzung der Daten, die die Erweiterung von Google-APIs und aus dem Browser erhält, entspricht
          der <a href="https://developer.chrome.com/docs/webstore/program-policies/user-data-faq" rel="noopener noreferrer">Chrome Web Store User Data Policy</a>
          einschließlich der Anforderungen zur eingeschränkten Nutzung (Limited Use). Das heißt: Die Daten
          werden nur genutzt, um den oben beschriebenen einzigen Zweck bereitzustellen. Sie werden nicht
          verkauft und nicht an Dritte übertragen, außer soweit das für diesen Zweck nötig ist (an die
          lokale Mokun-App), um Gesetze zu befolgen oder bei Missbrauchsabwehr. Sie werden nicht für
          personalisierte Werbung, nicht für unzusammenhängende Zwecke und nicht zur Bewertung der
          Kreditwürdigkeit genutzt. Menschen lesen die Daten nicht; ich erhalte sie gar nicht.
        </p>

        <h2>6. Speicherdauer und Kontrolle</h2>
        <p>
          Die Erweiterung speichert keine Browserdaten. Sie können die Verbindung jederzeit auf der Seite
          „Verbindungen“ trennen und die Kopplung dort widerrufen. Das Entfernen der Erweiterung löscht
          ihren Speicher.
        </p>

        <h2>7. Verkauf und Weitergabe, Kinder</h2>
        <p>Die Daten werden nicht verkauft, von der Erweiterung nicht an Dritte weitergegeben, nicht für Werbung genutzt und nicht zur Bewertung der Kreditwürdigkeit. Die Erweiterung richtet sich nicht an Kinder.</p>

        <h2>8. Kontakt, Beschwerde, Änderungen</h2>
        <p>
          Fragen: <a href="mailto:hello@mokun.app">hello@mokun.app</a>. Beschwerden können Sie an die
          Aufsichtsbehörde richten: ${AUTHORITY}. Änderungen dieser Erklärung veröffentliche ich unter dieser
          Adresse mit neuem Datum.
        </p>`
    }
  }
};
