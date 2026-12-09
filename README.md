# Gingerbread Village — Night of Lights

A cozy winter-night mini-game built for Factory Guildmas Stop O, rendered in
three.js. Collect falling candy, then spend it lighting up gingerbread houses
one by one, until the whole village glows under the aurora.

Play: https://cipoklean.eu.cc/guildmas-gingerbread-village/
(also at https://cipoklean.github.io/guildmas-gingerbread-village/)

Built with Factory Workstreams: three agents built the scene, the village art
and the gameplay in parallel on separate branches, then their pull requests
were integrated into this repo.

## Run locally

Open `index.html` in a browser, or serve the folder:

    python3 -m http.server 8000

then visit http://localhost:8000. No build step; three.js is vendored, so the
game runs fully offline.
