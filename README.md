# Crazy Racers - digital prototype

- index.html : playable UI (open with a local server, e.g. `python3 -m http.server`)
- engine.js  : pure rules engine (no DOM), also runs in Node. Rules live in DEFAULT_RULES.
- board.json / board.js : traced circuit (43-cell main loop + 7-cell pit lane, costs, symbols, x/y on 1600x1291 board.jpg)
- board.jpg  : board image used by the UI
- phone.js, phone.css : the layout for phones held upright (same game, different screen)
- home.css, assets/brand : the opening page, the game settings window and the car picture
- roadmap.js : where the road is on each board, so messages are shown beside it (made by `node tools/make_roadmap.js`; run it after make_circuits.js)
- desk.css : the computer layout (circuit on the left, one column on the right)
- assets/sounds/home.mp3 : music of the opening page (starts at the first tap or click, fades out when a race starts)
- assets/thumbs : small circuit pictures for the settings (made by tools/make_circuits.js)
- translations: every text is written as L(English, French) in index.html and phone.js; cards, events and race log are in engine.js
- rules.js, rules.css : the rules page in the game; its text is rules-en.js and rules-fr.js, made from the rule books
- online/ : play from anywhere. config.js (Supabase project address and public key), realtime.js (live channel), room.js (room code, seats, private messages), table.js (runs one game), mirror.js (what each screen knows), ui.js and online.css (screens). Tests: `node tools/test_online.js` and `node tools/test_room.js`
- manifest.webmanifest, assets/icons : name and icon when added to a phone's home screen
- circuits.js, assets/circuits/*.jpg : the extra circuits (made by tools/make_circuits.js, do not edit by hand)
- docs/regles-du-jeu.html, docs/Regles-du-jeu.pdf : rule book in French, with docs/rules-en.html in English; after editing either run `node tools/make_rules_pdf.js` (updates both PDFs and rules-*.js)
- tools/circuits.json : the shape of each extra circuit; edit it or add an entry, then run `node tools/make_circuits.js` ("bridge": true for a road that crosses itself)
- tools/sim.js, check.js : headless bot balance simulation and invariants (Node)
- tools/*.py : scripts used to trace the board from the scan (OpenCV)

Open points: 16 Event cards and Course card counts are placeholders; "TATAL"/"GOOD GEAR" logos are lookalikes to replace; mechanic salaries look too cheap vs dice benefit (pro team wins ~57%).
