# Scope Panzer

Arcade top-down notturno nel browser, più una variante a carte che gioca le regole originali dell'omonimo gioco da tavolo. Nell'arcade i panzer nemici sono mimetici e nel buio si intuiscono solo dai cerchi tratteggiati e da qualche sbuffo di polvere: accendi il faro della torretta o lancia un impulso sonar per svelarli, poi colpisci prima che spariscano di nuovo. Ondate infinite, combo a moltiplicatore fino a ×5, potenziamenti e tre difficoltà. Dalla schermata iniziale puoi invece aprire **Battaglia nel bosco**, la variante a carte contro l'AI.

Nessuna risorsa esterna, nessun tracciamento: preferenze e record restano nel browser.

**Gioca online:** [https://panzer.giacomel.info/](https://panzer.giacomel.info/) · **Sorgente:** [albertogiacomel/Scoper-Panzer](https://github.com/albertogiacomel/Scoper-Panzer)

## Come si gioca

| Azione | Tastiera / Mouse | Touch | Gamepad (standard mapping) |
| --- | --- | --- | --- |
| Muovi il panzer | WASD o frecce | stick sinistro sullo schermo (metà sinistra) | stick sinistro o D-pad |
| Mira | puntatore del mouse | trascina nella metà destra | stick destro |
| Spara | clic sinistro o Spazio | trascina nella metà destra | RT o RB |
| Sonar | E (o Q), clic destro, pulsante Sonar | trascina nella metà destra / pulsante Sonar | B |
| Pausa / riprendi | Esc o P, pulsante Pausa | pulsante Pausa | Start |

Regole:

- La guida completa (tastiera, mouse, touch, gamepad, legenda) si apre dal pulsante **Aiuto**; il dialog mette in pausa la partita e si chiude con Esc o "Chiudi".
- Ogni ondata cambia ambientazione in ciclo: **deserto, montagna, mare, bosco, città, orbita**. Il terreno, gli ostacoli (rovine, rocce, moli, alberi, edifici, pannelli neon) e il colore del settore seguono l'ambientazione, con varianti chiara e scura per i temi.

- Il **faro** è un cono di luce davanti alla torretta (raggio 470, semiapertura 0,46 rad) con linea di vista: un muro nasconde il bersaglio. Un panzer colpito dalla luce resta svelato 1,5 s.
- Il **sonar** (raccolta 5 s) rivela per 3,5 s tutti i panzer entro 500 px e distrugge i proiettili nemici entro 170 px.
- Tre tipi di nemici: `scout` (1 HP, veloce), `panzer` (2 HP, equiliba), `corazzato` (4 HP, raffica a 3 colpi a ventaglio). Più ondate, più nemici e più corazzati.
- I proiettili del giocatore colpiscono anche un panzer non ancora svelato: si può sparare alla cieca, ma è molto meno efficiente.
- Combo: ogni uccisione entro 4 s dalla precedente aumenta il moltiplicatore (fino a ×5). Ogni ondata completata dà un bonus di 200 × numero ondata; tra un'ondata e l'altra si recupera 1 vita (fino al massimo).
- Potenziamenti lasciati dai nemici: croce verde = riparazione +1 (o +50 punti se pieni), stella = bengala che svela tutti per 4 s, fulmine = fuoco rapido per 6 s. Scadono dopo 14 s.
- Difficoltà: `ricognizione` (5 vite), `standard` (4 vite), `assalto` (3 vite, nemici più veloci e frequenti).

## Regole originali (variante a carte)

Dal menu iniziale **Gioca con le regole originali** apre **Battaglia nel bosco**: un campo di carte bosco contro un avversario AI, seguendo il regolamento di Scope Panzer (Juan A. Nácher, Draco Ideas).

- **Scenari**: Skirmish 6×4 (12 punti, 4 unità), Battle 6×5 (16 punti, 5 unità), Great Battle 5×6 (20 punti, 6 unità, riga centrale divisa tra le armate). Si scelgono dai chip in alto prima di formare la squadriglia.
- **Due giocatori (hotseat)**: dal pulsante "Due giocatori" si gioca in due sullo stesso dispositivo; una schermata di passaggio copre il campo a ogni cambio di turno, così ogni giocatore vede solo le proprie unità nascoste e quelle nemiche rivelate.
- **Squadriglia**: scegli le unità americane entro i punti dello scenario dal mazzo del regolamento (M9 Bazooka, M1 AT Gun, M3 Stuart, M18 Hellcat, M4 Sherman ×2, M36 Jackson, M4A3E2 Jumbo, M26 Pershing). Ogni carta ha corazza, potenza di fuoco e costo in punti.
- **Schieramento**: le unità partono nascoste nella tua riga di schieramento; puoi scambiare due carte prima di iniziare.
- **Quadrati sovrapposti**: un quadrato è un qualsiasi gruppo 2×2 di carte, non una griglia fissa. Al fronte c'è sempre un quadrato conteso da esplorare, quindi il fronte può avanzare; clicca l'angolo in alto a sinistra per scegliere il quadrato esatto.
- **Turni alternati** (inizia l'americano), una sola azione per turno:
  - **Movimento** in un quadrato 2×2 che controlli completamente: riorganizzi le carte e nascondi di nuovo le tue unità.
  - **Esplorazione** di un quadrato conteso: scopri le carte nemiche; se non ci sono unità nemiche conquisti il quadrato e puoi riorganizzarlo subito.
  - **Cerca bersaglio**: scopri una carta nemica entro gittata 2 da una tua carta; se contiene un'unità puoi spararle.
- **Tiro**: la mano si compone di 1 carta "mancato (gittata)" per esagono di distanza, 1 "mancato (corazza)" per punto corazza del bersaglio e 1 "colpo" per punto potenza di fuoco. Il difensore pesca una carta a caso: se è un colpo, l'unità è distrutta; il diario mostra la carta pescata.
- **Terreno**: ogni armata pesca 1 carta (Skirmish) o 2 (Battle/Great Battle) dal mazzo del terreno (prato, collina, lago, montagna) e le schiera fuori dalle righe di schieramento. Prato e collina sono calpestabili, lago e montagna no: con il movimento un'unità può entrare nelle carte calpestabili, resta rivelata finché è lì e controlla l'area. Le alture bloccano la linea di vista e applicano i bonus di tiro del regolamento (1 sola carta miss gittata sparando dall'alto, +2 attaccando un'unità in altura).
- **Vittoria**: distruggi tutte le unità nemiche oppure controlla l'intera riga di schieramento avversaria con almeno una tua unità presente.
- Regole avanzate incluse: correzione del tiro sugli attacchi consecutivi, corazza superiore (contro bersagli con corazza maggiore della tua potenza si spara solo a gittata 1), classi leggero/medio/pesante (un pesante non si muove il turno dopo aver sparato, un leggero può cercare e sparare dopo il movimento), profilo basso e angolo di tiro ridotto dello StuG III, torretta aperta (M18/M36 perdono 1 corazza se colpiti da collina a gittata 1), fianco (−1 miss corazza) e retro (−2), variante imboscate opzionale.
- **Adattamenti digitali dichiarati**: i valori delle carte (corazza 0-3, potenza 1-3, punti) sono bilanciati per questa variante perché il regolamento descrive le regole ma non stampa i valori; avversario AI; pareggio al 60° round se la battaglia non si sblocca. Il terreno mantiene il controllo dell'area sottostante e semplifica le regole di scarto per uscire dalle carte terreno.
- La griglia delle carte si naviga anche da tastiera con le frecce (focus mobile), oltre che con mouse e touch.
- Il pulsante **Regole** dentro la battaglia riapre in ogni momento il riepilogo delle regole della variante (azioni, tiro, vittoria, adattamenti).

## Avvio e comandi

Requisiti: Node ≥ 22.18 e npm. Per il test browser serve Microsoft Edge installato in `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` oppure `C:\Program Files\Microsoft\Edge\Application\msedge.exe` (il test cerca in questi due percorsi).

```bash
npm install
npm run dev          # build + server statico su http://127.0.0.1:4173
npm run build        # verifica kit, tsc, copia statici in dist/, controllo sintassi e budget
npm test             # build + 75 test unitari (simulazione, variante a carte, salvataggi, impostazioni, ambientazioni e server statico)
npm run test:browser # build + test end-to-end Edge headless con screenshot in artifacts/
npm run test:live    # verifica il deploy pubblico https://panzer.giacomel.info/ con Edge headless
npm run check:types  # solo tsc --noEmit
npm run sync:kit     # ri-vendorizza il kit da ../videogames-kit (solo se il kit cambia)
```

`npm run build` fallisce se il budget statico di `dist/` supera 600.000 byte o se `index.html` carica script/fogli di stile esterni. Il build attuale pesa circa 341 KB su 33 file.

## Mobile e iOS

- Pensato per il telefono in **orizzontale**: sotto 560px di altezza la shell occupa il viewport, l'HUD diventa una riga compatta a 6 celle, i pulsanti Pausa/Sonar flottano sulla mappa e guida/footer escono dal layout. In verticale su touch appare l'invito a ruotare il telefono (IT/EN).
- Su iOS (Edge usa WebKit) il fullscreen nativo non esiste su iPhone: il controller del kit passa al fallback CSS (`ag-fullscreen` + `fullscreen-mode`), che nasconde header e guida lasciando i controlli per uscire.
- Rispetto delle safe-area (notch, home indicator), niente callout/selezione/evidenziazione al tocco sul canvas, niente rimbalzo di pagina (`overscroll-behavior: none`) e fallback `vh` per i browser senza `dvh/svh`.
- Audio su iOS: il contesto Web Audio viene risbloccato a ogni gesto (tocco o tasto), così si riprende dopo sospensione, chiamate o blocco schermo. Con l'interruttore del silenzioso attivo iOS muta comunque l'audio del browser: va disattivato per sentire il gioco.
- Aggiunta alla schermata Home supportata: `apple-touch-icon.png` (180×180) e metadati `apple-mobile-web-app-*`.
- **Web app installabile (PWA)**: `manifest.webmanifest` con `display: standalone` e `orientation: landscape`, icone 192/512. Su iPhone "Aggiungi alla schermata Home" avvia il gioco a tutto schermo (senza barra indirizzi), la via più vicina a un'app mobile senza un Mac/Xcode per una app nativa.

## Architettura

| File | Ruolo |
| --- | --- |
| `src/sim.ts` | Simulazione pura e deterministica (nessun DOM, nessun timer): `createGame`, `stepGame`, `spawnEnemy`, `revealEnemy`, `drainEvents`, RNG mulberry32 nello stato. Mondo 1600×1000, vista logica 960×600, passo fisso 60 Hz. |
| `src/board.ts` | Motore puro della variante a carte: campo 6×4, squadriglie, quadrati 2×2, occultamento, azioni (movimento, esplorazione, cerca bersaglio), mano di tiro, vittoria e condizioni di chiusura; RNG nello stato. |
| `src/board-ai.ts` | Avversario euristico che usa solo le informazioni visibili (unità rivelate, controllo del bosco) e dispone le unità verso la riga nemica. |
| `src/board-ui.ts` | Controller DOM della variante: griglia cliccabile, pannello azioni, diario di battaglia, composizione squadriglia e scambio carte. |
| `src/environment.ts` | Sei ambientazioni (deserto, montagna, mare, bosco, città, orbita) con palette chiara/scura, selezione per ondata e hash deterministico per le texture. Dati puri, nessun DOM. |
| `src/renderer.ts` | Canvas 2D con letterbox uniforme (nessuna deformazione tra desktop e mobile), palette letta dalle variabili CSS `--sp-*`, texture del terreno procedurale (fBm tileable) generata al primo uso e cachata, tracce dei cingoli per terreno, particelle, anelli sonar, scie, scosse e flash (ridotti con `motion=reduced`). |
| `src/save.ts` | Progressi su `VersionedStore` del kit (`bestScore`, `bestWave`, `runs`), con validazione, migrazione legacy e protezione dalle versioni future. |
| `src/settings.ts` | Store impostazioni consumer su `VersionedStore`/profilo kit: stesse chiavi e migrazioni, tema `colorblind` incluso e persistito. |
| `src/strings.ts` | Cataloghi testuali italiano/inglese (scritti solo con `textContent`). |
| `src/profile.ts` | Registrazione del profilo di gioco presso il kit (difficoltà, canali audio, default, migrazione impostazioni legacy). |
| `src/main.ts` | Bootstrap, loop a passo fisso, input tastiera/mouse/touch/gamepad, HUD, overlay, audio, tema, hook di debug solo su localhost. |
| `index.html`, `styles.css`, `icon.svg` | Markup accessibile, tema di prodotto sopra i token del kit, icona. Nessun font o immagine remota. |
| `vendor/videogames-kit/` | Copia vendorizzata del kit con `manifest.json` (versione, commit sorgente, SHA-256 di ogni file). |
| `scripts/build.js`, `scripts/serve.js` | Build riproducibile con budget statico e server statico senza dipendenze (blocca path traversal). |
| `scripts/vendor-kit.js` | Vendorizzazione e verifica `--check` del kit. |
| `scripts/browser-test.js`, `scripts/live-check.js` | Test end-to-end con Playwright su Edge headless (server locale e dominio pubblico); `scripts/edge.js` individua il binario di Edge. |
| `tests/*.test.mjs` | Test unitari con `node:test` sui moduli compilati in `dist/js/`. |

### Integrazione con `videogames-kit`

Kit sorgente: `albertogiacomel/videogames-kit` 0.3.0, commit `5b7b3285fe33108cfac38b8229b72ac12cba9f21`, working tree pulito. I file sono copiati senza modifiche in `vendor/videogames-kit/` e verificati a ogni build (`node scripts/vendor-kit.js --check`).

Componenti riusati dal kit:

- `GameUIController` (`integration.js`) montato su `#app` con pulsanti Impostazioni/Schermo intero in `#kit-controls`; `getGameSettings('scoper-panzer')` crea lo `SettingsStore` integrato con profilo e migrazione legacy.
- `AppearanceController` e `SettingsDialog` per tema, lingua, audio, difficoltà, movimento ridotto e contrasto.
- `GameLifecycleController` per la pausa a motivi indipendenti (`manual`, `settings`, `visibility`).
- `InputManager` per i soli tasti di movimento (il tasto Spazio e i pulsanti sono gestiti dal gioco per evitare il `preventDefault` del kit sui bottoni focalizzati).
- `FixedStepLoop`, `I18n`, `AudioManager` (toni sintetizzati via Web Audio, sbloccati solo dopo un gesto utente), `VersionedStore`.

Dettagli e scelte:

- Il kit non collega il loop/input del gioco al proprio lifecycle: i callback `onOpen` (pausa) e `onClose` (ripresa) fermano e riavviano il `FixedStepLoop`, disabilitano/abilitano l'input e aggiornano gli overlay. La pausa manuale mostra l'overlay dedicato; la pausa da impostazioni o da scheda nascosta no.
- `GameUIController` accetta `onOpen`/`onClose` (non `onResume`); i nomi sono verificati in `integration.d.ts`.
- Chiavi storage: impostazioni `ag-games:scoper-panzer:settings:v1` (gestita dal kit), progressi `ag-games:scoper-panzer:progress:v1`. Legacy supportata: `scoper_panzer_settings` (oggetto con `language`, `sound`, `music`, `difficulty`, `theme`) e `scoper_panzer_best` (numero come testo). Le chiavi legacy non vengono cancellate.
- Stato del salvataggio esposto onestamente nella schermata iniziale: `persistent` (localStorage attivo), `memory` (storage non disponibile: i record valgono solo per la sessione), `empty`, `invalid` (dati corrotti: si riparte dai default), `future` (salvataggio di una versione più recente: non viene mai sovrascritto e i pulsanti di reset sono disabilitati dal kit).
- **Tema `colorblind` (limite del kit risolto lato consumer, kit non modificato):** `SettingsDialog` del kit offre `colorblind` e il CSS del kit definisce i token `[data-ag-theme='colorblind']`, ma lo `SettingsStore` 0.3.0 valida solo `system/light/dark`. `src/settings.ts` riusa `VersionedStore`, `SETTINGS_DEFAULTS` e il profilo/migrazioni del kit, accetta anche `colorblind` e usa la stessa chiave versionata `ag-games:scoper-panzer:settings:v1`; `GameUIController` riceve lo store consumer con un cast tipato documentato. La palette `colorblind` di `styles.css` (sfondo `#eef3f8`, accenti Okabe-Ito) è ora raggiungibile e persistita dalla UI. Se un giorno il kit accetterà il valore, basterà rimuovere lo store consumer.
- Su mobile la vista 16:10 è centrata con letterbox in un box canvas più alto, così gli stick touch possono stare anche nelle fasce sopra/sotto il campo. Gli stick sono disegnati in pixel CSS.
- In fullscreen (`body.fullscreen-mode`, applicata dal `FullscreenController` del kit a `html` e `body` sia in fullscreen nativo sia nel fallback CSS) l'header perde il brand e la guida scompare; la shell occupa il viewport, il pannello del campo cresce e la riga compatta dei controlli del kit resta sopra l'HUD, senza sovrapposizioni. Il renderer letterboxa comunque la vista 960×600 e `clientToView` compensa gli offset, quindi la mira resta corretta a qualsiasi proporzione del canvas.
- Hook di debug: `window.__scoperDebug` (`snapshot()`, `spawn(kind, dx, dy, reveal)`) esiste solo se l'host è `localhost`, `127.0.0.1` o `::1`. Serve al test end-to-end per scenari deterministici (nemici già svelati, fine partita rapida) senza toccare il codice di gioco.

## Verifica

L'esito dell'ultima esecuzione (build, test unitari, test browser, misure di layout, screenshot e limiti) è in [`docs/verification.md`](docs/verification.md). Gli screenshot sono in `artifacts/` (ignorata da git).

## Limiti dichiarati

- Gamepad: il ramo di input è implementato secondo lo standard mapping, ma non esiste un test automatico con un pad fisico (UNVERIFIED).
- Schermo intero: pulsante del kit; in fullscreen il brand dell'header esce dal layout, la mappa occupa il viewport e i controlli del kit (impostazioni, audio, esci) restano raggiungibili. La guida si apre dal pulsante Aiuto in un dialog modale. Verificato in Edge headless con Fullscreen API nativa (`12-fullscreen.png`); il fallback CSS usato quando la Fullscreen API è negata non è testato su hardware reale (UNVERIFIED).
- Audio: i suoni sono sintetizzati via Web Audio dal kit e sbloccati al primo gesto; l'output udibile non è verificabile in headless (UNVERIFIED).
- Touch: verificato con eventi touch sintetizzati via CDP in Edge headless, non su dispositivo fisico.
- iOS/Edge su iPhone: layout landscape, safe-area, metadati e fallback fullscreen verificati in emulazione Edge headless (con `requestFullscreen` rifiutato simulato); non su iPhone/iPad reale → UNVERIFIED.
- Variante a carte: implementate le regole base più alcune avanzate (vedi sopra). Le regole di terreno, linea di vista, fianco/retro e imboscate non sono incluse in questa versione; il mazzo unità usa valori adattati e non quelli stampati sulle carte fisiche.

## Deploy

- **Live:** https://panzer.giacomel.info/ (Cloudflare Pages, progetto `scoper-panzer`, deploy diretto di `dist/`, 36 file).
- **DNS:** CNAME `panzer.giacomel.info` → `scoper-panzer.pages.dev` proxied; il dominio custom del progetto Pages è `active`. La regola firewall di zona "Block unconfigured wildcard hostnames" include ora `panzer.giacomel.info`.
- **Verifica live:** `npm run test:live` (5 controlli superati, screenshot `artifacts/live-playing.png`, report `artifacts/live-report.json`).
- **GitHub:** repository pubblico [albertogiacomel/Scoper-Panzer](https://github.com/albertogiacomel/Scoper-Panzer), branch `main` (sorgente completo: gioco, test, script e documentazione).

