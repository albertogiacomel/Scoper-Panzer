# Verifica - Scope Panzer

Data: 2026-12-23 (UTC). Ambiente: Windows, Node v27.0.0-alpha.0, npm 12.2.3, Microsoft Edge headless (`C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`), Playwright 1.64.1, TypeScript 5.8.2. Working directory dei comandi: `C:\Users\albyw\projects\source\Scoper-Panzer`.

## 1. Build

Comando: `npm run build` (equivale a `node scripts/build.js`).

```
PASS videogames-kit 0.3.0: 17 files verified (66682 bytes), source 5b7b3285fe33
Build verified: 36 static files, 490526 bytes (15 app files), budget 600000 bytes
  dist entrypoint: dist/index.html · sha256 d5d2dc1ec00eb0e4
```

- Il manifest vendorizzato (`vendor/videogames-kit/manifest.json`) corrisponde al commit `5b7b3285fe33108cfac38b8229b72ac12cba9f21` con `dirty: false`; ogni build esegue `node scripts/vendor-kit.js --check` e fallisce su hash, versione o file non gestiti.
- `tsc -p tsconfig.json` in modalità strict con `noUncheckedIndexedAccess`, `NodeNext`, output `dist/js/`; ogni file `.js` di `dist/` passa `node --check`.
- Budget statico: 490.526 byte su 600.000 (81,8%). `index.html` non carica risorse http(s) esterne; il controllo fallisce in caso contrario.
- Ottimizzazione: `build.js` legge i file e verifica `node --check` in parallelo (pool limitato a 8 worker) invece che in sequenza; l'output è identico (stesso conteggio byte e sha256).
- Texture dinamiche: il terreno è generato in tempo reale al primo uso e cachato per ambientazione/variante/tema (tile offscreen 512×512 con rumore fBm multi-ottava, landmark wrapped e dettagli, poi tiling con `drawImage`, più veloce di `createPattern` secondo le best practice raccolte); un sottile strato animato (motes) viene disegnato per frame. Benchmark E2E: ~0,48 ms/frame di render su 120 frame e ~3,1 ms per la generazione una tantum del tile.
- Nessun file del kit è stato modificato: il limite `colorblind` dello `SettingsStore` del kit è risolto lato consumer in `src/settings.ts` (vedi punto 4).

## 2. Test unitari

Comando: `npm test` (`node scripts/build.js && node --test tests`). Esito: **75/75 pass**.

- `tests/board.test.mjs` (35 test): campo 6×4 con metà righe per armata, quadrati 2×2 sovrapposti (15 su 6×4, con `quadrantAt`/`quadrantsContaining`), validazione squadriglia (mazzo, punti, tetto unità), `autoSquad` sempre legale, schieramento e avvio del turno americano, movimento con riordino/occultamento e rifiuto dei quadrati non controllati, blocco dei carri pesanti dopo il tiro, conquista in esplorazione con movimento opzionale, esplorazione che rivela un'unità nascosta, ricerca a vuoto che chiude il turno e ricerca che apre il tiro, composizione della mano (gittata+corazza+potenza), corazza superiore solo a gittata 1, profilo basso StuG, correzione del tiro consecutivo, risoluzione del colpo, vittoria per squadriglia distrutta e per linea di rifornimento tagliata, AI contro AI che termina entro il limite di round e replica identica per seed, mazzo di 18 carte coerente col regolamento, pesca del terreno una volta per armata, piazzamento del terreno fuori dalle righe di schieramento, alture che bloccano linea di vista e tiro, modificatori della mano da altura, terreno non calpestabile fisso nel movimento, unità che entrano nel terreno calpestabile restando rivelate e ne escono nascondendosi, piazzamento del terreno da parte dell'AI, i tre scenari costruiti e giocati fino alla fine (con riga centrale 3/3 nel Great Battle), torretta aperta penalizzata dalla collina a gittata 1, angolo di tiro ridotto dello StuG III, attacco di fianco (−1 miss corazza), attacco di retro (−2), variante imboscate che rivela anche le proprie unità, carro leggero che dopo il movimento cerca e spara (con il vincolo che spari solo lui).

- `tests/environment.test.mjs` (7 test): 6 ambientazioni con id unici e palette complete (chiara e scura), ciclo per ondata (`deserto → montagna → mare → bosco → città → orbita` e ritorno), fallback su ondata non valida, scelta della superficie per tema, hash deterministico con seed, in `[0, 1)` e ben distribuito, value noise tileable e in range, fBm deterministico, normalizzato e tileable.

- `tests/serve.test.mjs` (2 test): il server statico serve file con MIME corretto, HEAD senza body e index delle directory (con e senza slash finale); rifiuta metodi non GET/HEAD (405 + `allow`), URL malformati o con byte nullo (400), path traversal anche percent-encoded (403) e file mancanti (404).

- `tests/settings.test.mjs` (7 test): default del kit + profilo Scoper, persistenza e ricarica di `theme=colorblind` (store consumer che colma il limite del kit), notifica solo su modifica reale, rifiuto di patch/valori invalidi, migrazione legacy `scoper_panzer_settings` con tema `colorblind` e chiave vecchia conservata, versione futura mai sovrascritta, fallback `memory` con errori di lettura/scrittura segnalati, reset ai default.
- `tests/save.test.mjs` (8 test): chiave versionata `ag-games:scoper-panzer:progress:v1`, persistenza e riapertura, fallback `memory` con storage che lancia (e mantenimento in sessione), salvataggio invalido segnalato e sostituito, versione futura `v2` mai sovrascritta (`RangeError`, payload identico byte per byte), migrazione legacy `scoper_panzer_best` con chiave vecchia conservata, valore legacy non numerico, validazione di forma (`isProgress`) e `mergeProgress` (massimi, contatore partite, record solo con punteggio strettamente superiore, input non finiti).
- `tests/sim.test.mjs` (16 test): avvio deterministico e vite per difficoltà, composizione ondate, determinismo su 900 passi con stesso seed/input, collisioni con ostacoli e bordi, cono del faro con raggio/angolo/linea di vista, rivelazione nel fascio, scadenza della rivelazione, uccisione con combo ×2 e ricarica, reset combo dopo 4 s, sonar (rivelazione entro 500, distruzione proiettili entro 170, rispetto dei propri colpi, cooldown), pickup (cura, eccesso convertito in punti, fuoco rapido, bengala, scadenza), danno nemico con invulnerabilità e congelamento a game over, pulizia ondata con bonus + avvio ondata successiva e cura di 1, spawn lontano dal giocatore e fuori dagli ostacoli, raffica a 3 colpi del corazzato.

## 3. Test end-to-end nel browser

Comando: `npm run test:browser` (`node scripts/build.js && node scripts/browser-test.js`). Esito: **39/39 controlli superati**, 28 screenshot in `artifacts/`, report macchina in `artifacts/report.json`.

Ambiente del test: server statico locale `scripts/serve.js` su `127.0.0.1` (porta effimera), Edge headless via Playwright; nessuna richiesta esterna, nessuna risposta = 400, nessun errore di pagina, nessun errore di console.

Controlli superati:

1. Boot: `window.__scoperReady` in ~0,2 s; titolo "Scope Panzer — svela i panzer nascosti"; overlay iniziale attivo; stato salvataggio `empty`; CTA "Inizia la missione" abilitata.
2. Layout 1280×800: HUD 6 colonne uguali su 1 riga (scarto larghezze 0 px), nessun overflow orizzontale, nessun elemento oltre il viewport.
3. Pannello Aiuto dal pulsante "Aiuto": dialog modale aperto, 5 card su 4 colonne di larghezza uguale, dialog dentro il viewport, nessun overflow; chiusura dal pulsante "Chiudi"; screenshot `01b-help-dialog.png`.
3b. Variante a carte ("Gioca con le regole originali"): griglia 6×4 con 24 carte, squadriglia da 12 punti / 4 unità (Bazooka, Stuart, Hellcat, Sherman), dialog Regole con 7 sezioni, schieramento e avvio della battaglia col turno americano, unità tedesche nascoste; facce carta con banda nome/punti, silhouette del veicolo e statistiche; movimento con clic sul mezzo e una freccia su ogni altra carta mobile del quadrato (conteggio DOM = slot mobili − 1, allineato allo snapshot), elenco dei 4 slot, scambio e conferma, risposta dell'AI; esplorazione di un quadrato con movimento opzionale confermato e risposta dell'AI; 4 colonne e nessun overflow a 390 px; partita completa simulata via `board.fastForward()` (seed 42) fino all'overlay finale con esito e diario; ritorno all'arcade dal pulsante Menu; screenshot `16-board.png`, `17-board-mobile.png`, `18-board-rules.png`, `19-board-move.png`, `20-board-end.png`.
3c. Hotseat ("Due giocatori"): setup americano completo, schermata di passaggio che copre il campo, setup tedesco con mazzo tedesco, battaglia avviata, movimento americano, passaggio al giocatore tedesco con prospettiva ribaltata (proprie unità visibili, nemiche nascoste) e nessuna azione AI; screenshot `21-board-hotseat.png`.
4. Layout 390×844: HUD 2 colonne × 3 righe, nessun overflow.
5. Layout 320×640: HUD 2 colonne × 3 righe, nessun overflow.
6. Avvio partita: hp 4/4, ondata 1, 4 panzer in coda.
7. Aiuto durante la partita: motivo lifecycle `help`, nessun overlay di pausa manuale; Esc chiude e riprende (motivo rimosso).
8. Movimento tastiera reale: D +105 px, A -101,5 px (blocco sul bordo/ostacolo verificato anche nei test unitari); le tracce dei cingoli vengono registrate durante il movimento e il benchmark di render resta a ~0,4 ms/frame su 120 frame, con ~9 ms per la generazione una tantum della texture.
9. Mouse: movimento sul canvas + pressione del tasto sinistro → `shots=1`.
10. Sonar con E: cooldown ~4,9 s, testo di stato "Sonar in ricarica · 4.9s".
11. Schermata di gioco: nemici svelati, faro e anelli sonar visibili (`artifacts/04-playing.png`).
12. Livelli/ambientazioni: `setWave(1..6)` → `deserto, montagna, mare, bosco, citta, sci-fi`, con 6/6 colori medi del terreno distinti; screenshot `15-env-<n>-<id>.png`.
13. Mira con mouse su un bersaglio reale e uccisione: `kills 0→1`, `score 0→100`, HUD 100, combo ×1.
14. Pausa con Esc: overlay visibile, motivi lifecycle `[manual]`, posizione/colpi/punteggio congelati dopo 450 ms; screenshot `05-pause.png`.
15. Ripresa con Esc: overlay nascosto, motivi lifecycle vuoti.
16. Dialog impostazioni dal kit: `dialogOpen=true`, motivi lifecycle `[settings]`, nessun overlay di pausa manuale.
17. Tema scuro dal kit: `themeSetting=dark`, `data-ag-theme=dark`, `html.dark=true`; screenshot `06-settings-dark.png`.
18. Lingua inglese dal kit: etichetta HUD "Score", dialog localizzato.
19. Tema colorblind dal kit: `themeSetting=colorblind`, `data-ag-theme=colorblind`, `html.dark=false`, sfondo root `rgb(238, 243, 248)`, palette canvas `--sp-ground:#eef3f8`, selettore su `colorblind`, valore persistito in `ag-games:scoper-panzer:settings:v1`, stato dialog "Preferences saved on this device."; screenshot `06b-settings-colorblind.png`.
20. Persistenza impostazioni: dopo il ritorno a tema scuro e lingua italiana, `ag-games:scoper-panzer:settings:v1` contiene `theme: "dark"`.
21. Chiusura dialog con Esc: `dialogOpen=false`, motivi lifecycle vuoti, gioco riavviato.
22. Game over (dopo aver esposto il panzer a una squadriglia di scout svelati): overlay finale visibile, punteggio overlay = simulazione (100), record 100, `runs=1`, `saveStatus=persistent`, payload `{version:1,data:{bestScore:100,...}}` in `ag-games:scoper-panzer:progress:v1`, badge "Nuovo record!"; screenshot `07-gameover.png`.
23. Riprova: nuova partita con hp 4/4, ondata 1, punteggio 0, record conservato.
24. Secondo game over → "Torna al menu": fase `menu`, overlay iniziale visibile, focus sul pulsante di avvio.
25. Avvio da tastiera: Enter sul pulsante focalizzato avvia una partita nuova.
26. Pausa con P → "Ricomincia": nuova partita in esecuzione, overlay nascosto, motivo manuale rimosso.
27. Pausa → "Impostazioni": dialog aperto con motivi `[manual, settings]`; screenshot `08-pause-settings.png`; Esc chiude il dialog e torna all'overlay di pausa manuale.
28. "Riprendi": pausa manuale rimossa, overlay nascosto.
29. Fullscreen dal pulsante del kit (Fullscreen API nativa attiva): `body.fullscreen-mode` presente, brand dell'header nascosto, HUD visibile, controlli del kit raggiungibili, riga controlli sopra l'HUD senza sovrapposizioni, stage 1250×507 (canvas 1248×505), canvas interamente nel viewport, nessuno scroll di pagina né overflow orizzontale; screenshot `12-fullscreen.png`.
30. Uscita dal fullscreen: classe rimossa, header e pulsante Aiuto di nuovo visibili.
31. Nessun errore di pagina, nessun errore di console, nessuna risposta HTTP = 400, nessuna richiesta esterna (solo `http://127.0.0.1:<porta>`).
32. Contesto mobile 390×844 touch, tema di sistema scuro: layout HUD 2 colonne, canvas 330×437, nessun overflow; screenshot `09-mobile-start.png`.
33. Hardening iOS: viewport `viewport-fit=cover`, meta `apple-mobile-web-app-*`, link `apple-touch-icon.png` servito (200), manifest PWA `standalone`/`landscape` con 2 icone servite (200), hint di rotazione visibile in portrait touch, canvas `touch-action: none` + `user-select: none`, `overscroll-behavior: none` su body, tap-highlight trasparente.
34. Tocchi reali sintetizzati via CDP: tap su "Inizia la missione" avvia la partita (screenshot `10-mobile-playing.png`); trascinamento con stick sinistro → panzer spostato a destra di ~114 px; trascinamento con stick destro → 2 colpi sparati (screenshot `11-mobile-touch.png`). Pulsante Pausa alto = 44 px.
35. Landscape 844×390 touch: HUD 6 colonne × 1 riga, help chiuso e footer nascosto, hint nascosto, stage 818×265, canvas interamente nel viewport (bottom 380/390), nessuno scroll di pagina né overflow orizzontale, pulsante Pausa ≥36 px; screenshot `13-landscape.png`.
36. Fullscreen fallback (simulazione iPhone senza Fullscreen API: `requestFullscreen` rifiutato): classe `ag-fullscreen` + `body.fullscreen-mode` senza elemento nativo, brand nascosto, HUD, pulsante Aiuto e controlli di uscita visibili, nessuno scroll; screenshot `14-fullscreen-fallback.png`.
37. Uscita dal fallback fullscreen: classe rimossa, chrome ripristinato.

Screenshot prodotti in `artifacts/`: `01-start-1280.png`, `01b-help-dialog.png`, `02-start-390.png`, `03-start-320.png`, `04-playing.png`, `05-pause.png`, `06-settings-dark.png`, `06b-settings-colorblind.png`, `07-gameover.png`, `08-pause-settings.png`, `09-mobile-start.png`, `10-mobile-playing.png`, `11-mobile-touch.png`, `12-fullscreen.png`, `13-landscape.png`, `14-fullscreen-fallback.png`, `15-env-1-deserto.png`, `15-env-2-montagna.png`, `15-env-3-mare.png`, `15-env-4-bosco.png`, `15-env-5-citta.png`, `15-env-6-sci-fi.png`, `16-board.png`, `17-board-mobile.png`, `18-board-rules.png`, `19-board-move.png`, `20-board-end.png`, `21-board-hotseat.png`.

Scenari preparati dall'hook di debug (solo localhost): i nemici svelati usati per verificare uccisione/punteggio, le due sequenze di game over e `setWave` per fotografare le sei ambientazioni. Movimento, mira, sparo, sonar, pausa, dialog, temi, lingua, salvataggi, retry, menu e touch passano tutti dai percorsi reali di DOM/input.

## 4. Limite colorblind del kit risolto lato consumer (kit non modificato)

`SettingsDialog` del kit 0.3.0 (`vendor/videogames-kit/src/ui.js`) genera per il campo `theme` le opzioni `system`, `light`, `dark`, `colorblind`, e i CSS del kit includono `[data-ag-theme=colorblind]`. Lo `SettingsStore` del kit (`vendor/videogames-kit/src/storage.js`) valida però solo `system/light/dark`: selezionando `colorblind` l'update lancia `TypeError: Unknown setting or invalid value`.

Fix senza toccare il kit:

- `src/settings.ts` espone `createScoperSettings`, che riusa `VersionedStore`, `SETTINGS_DEFAULTS`, `getGameProfile` e le migrazioni del kit ma valida il tema contro `system/light/dark/colorblind` e usa la stessa chiave versionata `ag-games:scoper-panzer:settings:v1`.
- `src/main.ts` passa questo store a `GameUIController` (cast tipato documentato perché `integration.d.ts` del kit 0.3.0 dichiara `SettingsStore`).
- `styles.css` aggiunge lo sfondo root per `[data-ag-theme='colorblind']` e il colore del badge vite; la palette canvas `[data-ag-theme='colorblind'] .stage` era già presente.
- Verificato in unità (persistenza/ricarica, migrazione legacy, valori invalidi, versione futura) e nell'E2E: selezione accettata, tema applicato, stato "Preferences saved on this device.", persistito, nessun errore di console.
- Quando il kit upstream accetterà `colorblind`, `src/settings.ts` potrà essere rimosso e si potrà tornare a `getGameSettings`.

## 5. Limiti e voci non verificate

- Gamepad: codice presente (stick sinistro/destro, RT/RB, B, Start) ma nessun pad fisico collegato in headless → UNVERIFIED.
- Schermo intero: verificato in Edge headless con Fullscreen API nativa (header e guida fuori dal layout, mappa a tutto viewport, controlli raggiungibili). Il fallback CSS (`ag-fullscreen`, quando la Fullscreen API è negata) non è testato su hardware reale → UNVERIFIED.
- Audio: `AudioManager.unlock()` e `tone()` sono invocati sugli eventi di gioco e la musica parte solo a partita attiva e non in pausa; l'output sonoro non è verificabile in headless → UNVERIFIED.
- Il test browser locale usa l'hook di debug (solo localhost) per scenari deterministici; la verifica live sul dominio pubblico copre boot, asset, avvio partita e console senza hook di debug.
- Touch verificato con eventi sintetizzati via CDP in Edge headless, non su dispositivo fisico.
- iOS/Edge su iPhone: layout landscape, safe-area, metadati e fallback fullscreen verificati in emulazione Edge headless; su iPhone/iPad reale non testato → UNVERIFIED.

## 6. Deploy live (Cloudflare Pages) e repository GitHub

Data: 2026-12-23 (UTC).

### Cloudflare Pages

- Progetto Pages: `scoper-panzer` (account Cloudflare `291702df...`, produzione `main`), sottodominio `scoper-panzer.pages.dev`.
- Deploy: `wrangler@4.151.3 pages deploy dist --project-name=scoper-panzer --branch=main --commit-dirty=true` → ultimo deployment `https://fed07c61.scoper-panzer.pages.dev` (36 file totali, 6 caricati), stage `deploy` `success`. Il primo `test:live` subito dopo un deploy può andare in timeout per propagazione dell'edge; rieseguito con esito 5/5 (HTML e JS allineati).
- Verifica aggiuntiva sul dominio: `manifest.webmanifest` 200 `application/manifest+json`, `icon-192.png` e `icon-512.png` 200 `image/png`.
- Dominio: `panzer.giacomel.info` collegato al progetto Pages (`status=active`, verifica `active`, validazione `active`); record DNS `CNAME panzer.giacomel.info → scoper-panzer.pages.dev`, `proxied=true`.
- Regola firewall di zona `http_request_firewall_custom` "Block unconfigured wildcard hostnames": aggiunto `panzer.giacomel.info` all'allowlist degli host configurati (senza questa modifica il traffico su `panzer.giacomel.info` veniva bloccato con HTTP 403 "Sorry, you have been blocked").
- Credenziali Cloudflare lette dall'env gestito (`qwenpaw env list --raw`) dentro gli script, mai stampate; header Global API Key usati solo lato API e variabili passate a Wrangler.

### Verifica live (`npm run test:live`)

Comando: `node scripts/live-check.js` (Edge headless via Playwright su `https://panzer.giacomel.info/`, rieseguito dopo l'ultimo deploy). Esito: **5/5 controlli superati**, screenshot `artifacts/live-playing.png`, report `artifacts/live-report.json`.

1. HTTPS: `status=200`, `content-type=text/html; charset=utf-8`, `server=cloudflare`.
2. Boot live: titolo "Scope Panzer — svela i panzer nascosti", `lang=it`, canvas 1104×689, `window.__scoperReady=true`, `window.__scoperDebug=undefined` (hook assente fuori da localhost), nessun banner di errore.
3. Asset: 29 risorse caricate, tutte same-origin su `panzer.giacomel.info`.
4. Avvio partita: clic su "Inizia la missione" → overlay iniziale nascosto, HUD ondata `1`, vite `♥♥♥♥`, canvas con 491 colori distinti (rendering attivo).
5. Pulizia: nessun errore di console, nessun errore di pagina, nessuna richiesta fallita.

### Repository GitHub

- Repository pubblico `https://github.com/albertogiacomel/Scoper-Panzer` (account `albertogiacomel`), branch predefinito `main`.
- Working copy locale con remote `origin = https://github.com/albertogiacomel/Scoper-Panzer.git`.
- Verifica: `git ls-remote origin refs/heads/main` = HEAD locale; `gh repo view --json isEmpty` → `false`.
