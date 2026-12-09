---
type: Specification
title: Contrat commun entre les routes
description: "Interfaces entre le serveur et pont robot, le labo à l'écran, le moteur de jeu et le contenu : API HTTP, API du labo, interface io du moteur, format des fichiers JSON."
tags: [contrat, api, jeu, reachy-mini]
spec_status: accepted
generated: { by: claude/fable-5.2, at: 2026-12-05T11:30:00Z }
---

# Contrat commun

Ce fichier fixe les interfaces entre les quatre routes de travail. Chaque route
ne modifie que ses propres fichiers. Si une interface ne suffit pas, le signaler
dans le rapport final plutôt que de la changer seul.

## Le produit

Un jeu pour enfants de 4 à 10 ans, en groupe, sur un grand écran large (16:9 ou
plus), sans souris. Reachy Mini, le robot posé à côté de l'écran, joue un savant
fou, le Docteur Zinzibus : il parle, demande des potions, réagit. Les enfants choisissent les potions
au clavier. Tout le texte et toutes les voix viennent d'un paquet de langue (`content/<langue>/`, voir
[traduction.md](traduction.md)) ; le français est le paquet `content/fr`.

Touches (lettres seulement ; celles des potions viennent du paquet de langue, ici le français) :

| Touche | Effet |
|---|---|
| `b` `j` `v` `r` `o` `m` | verser la potion bleue, jaune, verte, rouge, orange, mauve (initiale de la couleur, `key` dans `potions.json` du paquet) |
| Espace | secouer la fiole (et quitter l'écran d'accueil) |
| `1` `2` `3` `4` `5` | choisir un mode dans le menu (`5`, Invention, seulement avec la voix du Docteur) |
| Échap | retour au menu ; sur le menu, retour à l'écran d'accueil |
| Souris | un clic sur une bouteille verse, sur la fiole ou sur « Espace » secoue, sur une carte du menu choisit le jeu, sur le « Espace » de l'accueil démarre |
| Tab sur l'écran d'accueil | ouvre les réglages (la même touche dans toutes les langues, jamais celle d'une potion ; aussi le bouton à engrenage) |
| `p` maintenue | ouvre le micro du Docteur (30 s au plus par appui : relâcher et appuyer de nouveau) |

## Pile technique

- Node 22+, modules ES, **aucune dépendance npm**, aucune étape de build.
- Navigateur : JavaScript natif en modules ES, HTML, CSS. Pas de framework.
- Tests : `node --test` (fichiers `*.test.js`).
- Lancement : `npm start` (robot réel) ou `npm run start:mock` (sans robot),
  page sur `http://localhost:4321`.

## Arborescence et propriétaires

```
content/potions.json      orchestrateur (figé) : id et couleur des potions, mélanges
content/emotions.json     orchestrateur (figé) : mouvements valides du robot
content/settings.json     orchestrateur (figé) : { players: 1 }, le nombre de joueurs quand rien n'est choisi
content/reactions.json    route D : effet, émotion, combo de chaque réaction
content/recipes.json      route D : niveau, étapes, potion interdite, réaction de chaque recette
content/lines.json        route D : l'émotion de chaque catégorie de répliques
content/fr/               paquet de langue français : tous les textes (voir traduction.md)
content/<langue>/         un paquet par langue, mêmes fichiers
content/langs.json        les paquets de langue complets, pour la page sans serveur (écrit et vérifié par scripts/check-content.mjs)
server/                   route A
web/robot-client.js       route A : la page avec le serveur Node
web/robot-rpc.js          route A : la page dans l'application Reachy Mini
web/robot-mode.js         route A : choisit l'un ou l'autre au chargement de la page
web/docteur-core.js       route A : la voix du Docteur, partagée par le serveur et la page
web/persona.js            route A : la personnalité (prénoms), partagée par le serveur et la page
web/index.html            route B
web/styles/               route B
web/ui/                   route B
web/demo.html             route B
web/engine/               route C
test/engine/              route C
web/main.js               orchestrateur (assemblage)
web/settings.js           orchestrateur : les réglages du navigateur, `playMode`
web/voice-play.js         orchestrateur : jeu à la voix (file des entrées, actions, micro)
web/settings-screen.js    orchestrateur : l'écran des réglages
web/players.js            orchestrateur : les noms des joueurs (`cleanName`, `normalizePlayers`)
web/content.js            orchestrateur : charge les données et le paquet de langue
web/title.js              orchestrateur (expériences de l'écran d'accueil)
```

Le serveur sert `web/` à la racine (`/`), et `content/` sous `/content/`. La page charge les données
de `content/*.json` et les complète par le paquet de sa langue (`web/content.js`, `mergeContent`) :
le moteur reçoit le même `content` qu'avant, plus `numbers` et `modes`.

**Langue.** Le serveur joue la langue `GAME_LANG` (`fr` par défaut), parmi les dossiers de `content/`
qui ont un `pack.json`. La page peut en demander une autre : dans les réglages ou par les boutons de
langue de l'écran d'accueil (gardée dans le navigateur, voir « Réglages »), ou avec `?lang=xx` dans
l'adresse, pour cette adresse seulement. Elle l'annonce au serveur (`POST /api/lang`), qui change pour tout le
jeu : situations du Docteur, personnalité réappliquée, voix du Mac (`macVoice` du paquet, sauf
`TTS_VOICE`).

## Deux façons de tourner

Le même jeu (`web/` et `content/`) tourne de deux façons. La page choisit au chargement, à un seul
endroit (`web/robot-mode.js`) : si `GET /api/config` répond, c'est le serveur Node ; sinon elle ouvre
`ws://<même hôte>/rpc` et demande `game.config` ; si la réponse dit `app: "potion_lab"`, elle pilote le
robot elle-même (`web/robot-rpc.js`) ; sinon elle reste sur `/api` (sans robot). Dès que `/rpc` s'est
ouvert une fois, l'application est là : la page redemande `game.config` toutes les secondes jusqu'à sa
réponse (robot qui démarre, application qui redémarre) et ne passe jamais sans robot ; seulement si
`/rpc` ne s'ouvre pas du tout, elle abandonne après trois essais. Avec le serveur Node,
aucune WebSocket n'est ouverte et rien ne change.

| | Avec le serveur Node | Dans l'application Reachy Mini |
|---|---|---|
| Lancement | `npm start` sur le Mac, page sur `http://localhost:4321` | l'application `reachy_mini_potion_lab` (une copie de l'application de conversation de Pollen) tourne sur le robot et sert la page sur `http://reachy-mini.local:7860/` |
| La page parle à | le serveur (`/api/*`, route A ci-dessous), qui parle à l'application de conversation sur `ws://<robot>:7860/rpc` | l'application, directement, sur `/rpc` (même origine) ; tous les `/api/*` répondent 404 |
| Gestes et tête | messages silencieux au modèle, qui appelle ses outils | `game.emote` et `game.look` : le robot bouge tout de suite, sans tour du modèle |
| Personnalité | `personalities.save` et `personalities.apply`, prénoms de `local/enfants.txt` | `game.persona`, gardée en mémoire par l'application, noms des réglages |
| Langues proposées | dossiers de `content/` qui ont un `pack.json` | `content/langs.json` (les mêmes, vérifié par `check-content`), parmi celles que l'application parle (`game.config`) |
| Côté de l'écran | « Où est l'écran » des réglages, envoyé avec chaque `POST /api/look` (`screenSide`) ; sinon `SCREEN_SIDE` (donné à la page par `GET /api/config`) | « Où est l'écran » des réglages ; sinon `left` |

Ce qui est partagé, sans dépendre ni de Node ni du DOM : `web/docteur-core.js` (ce qu'on dit au
Docteur, `composeEvent` et les textes du paquet, le client JSON-RPC `createRpc`, l'attente de la fin de
sa parole, l'écoute d'un enfant) et `web/persona.js` (la règle des prénoms). Le serveur les importe ;
`scripts/sync_game.sh` de l'application ne copie que `web/` et `content/`, jamais `local/`.

**Dans l'application.** Méthodes JSON-RPC utilisées : `game.config` (→ `{ app, version, languages,
language, persona, voice }`), `conversation.status` (`backend_connected`), `game.persona { instructions,
greeting, restart: false }`, `game.voice` et `game.action_result` (voir « Jeu à la voix »), `language.set { language, scope: "profile" }`, `conversation.mic { muted }`,
`conversation.say { text }`, `conversation.interrupt`, `game.emote { move }` (nom exact de
`emotions.json`), `game.look { where, screen_side }`, `game.stop` (vide la file des mouvements) ;
notifications `conversation.level`, `conversation.transcript`, `conversation.activity`, `game.action`.

Au chargement, dans l'ordre : `GET /api/config` (404), `game.config`, puis la page charge son paquet de
langue et attend que l'application soit prête (`conversation.status` toutes les 1,5 s, la pastille du
robot reste sur « sans robot » et le jeu commence en silence) ; elle envoie `game.persona` (les
instructions du paquet, `instructions.txt` avec la règle des prénoms de `docteur.json`, et
`greeting.txt`) sans reconnexion, puis `language.set` (une seule reconnexion, qui prend la nouvelle
personnalité), attend de nouveau `backend_connected`, coupe le micro (`conversation.mic`), et la pastille
passe à « robot ». Elle le refait à chaque chargement (donc à chaque changement de langue ou de
réglages, qui rechargent la page) et quand la connexion revient après un redémarrage de l'application.
Les prénoms ne partent que si chaque joueur en a un ; ils ne sont écrits dans aucun fichier.

## Route A : serveur et pont robot

Le robot répond sur `http://reachy-mini.local:8000` (variable `ROBOT_URL`).
`ROBOT=mock` désactive tout appel au robot.

API HTTP du serveur local (JSON) :

| Appel | Corps | Réponse |
|---|---|---|
| `GET /api/config` | | `{ robot: "live" \| "mock", voice, lang, langs, screenSide? }` : langue en cours, langues trouvées, `SCREEN_SIDE` avec la voix du Docteur |
| `POST /api/lang` | `{ lang }` | `{ lang }` ; 400 si `content/<lang>/pack.json` n'existe pas |
| `POST /api/say` | `{ text }` | `{ durationMs, audioUrl, robot: "live" \| "mock" }` |
| `POST /api/emote` | `{ move }` | `{ ok }` |
| `POST /api/stop` | | `{ ok }` : coupe la parole et le mouvement en cours |
| `POST /api/prewarm` | `{ texts: [...] }` | `{ ok, count }` : synthétise et met en cache |

`/api/say` synthétise le texte (commande macOS `say`, voix française, converti
en WAV), le met en cache sur disque sous `.cache/tts/<hash>.wav`, puis :

- robot réel : envoie le fichier au robot s'il n'y est pas déjà, le fait jouer
  par le haut-parleur du robot, et répond tout de suite avec la durée ;
- sans robot : répond avec `audioUrl`, que la page joue elle-même.

Si un fichier `voices/<hash>.wav` existe, il remplace la synthèse `say` (ce
dossier servira plus tard à une voix de meilleure qualité). Le hash est le
SHA-1 du texte après `trim()`.

Les sons envoyés au robot sont stockés dans son `/tmp` et disparaissent à son
redémarrage : ne jamais supposer qu'un son y est encore, vérifier avec
`GET /api/media/sounds` (vérifié le 2026-12-05 : envoi par
`POST /api/media/sounds/upload` en multipart champ `file`, lecture par
`POST /api/media/play_sound` avec `{ "file": "<nom>.wav" }`, WAV mono 16 kHz
16 bits accepté).

Commande de test : `npm run say -- "Bonjour mes petits assistants !"` fait
parler le robot sans lancer le jeu.

**Micro.** Le jeu n'écoute jamais : aucune route n'ouvre le micro du robot ni
celui du Mac. Le bruit des enfants ne peut donc pas couper Reachy. Au
démarrage, le serveur vérifie qu'aucune application ne tourne sur le robot
(`GET /api/apps/current-app-status` doit répondre `null`) et l'écrit dans sa
console, sans rien arrêter lui-même.

Si le robot ne répond pas, le serveur bascule sur le mode sans robot pour cet
appel et le signale dans la réponse : le jeu ne doit jamais se bloquer.

Module navigateur `web/robot-client.js` :

```js
export async function getConfig()          // { robot }
export async function say(text)            // résout à la FIN de la parole
export async function emote(move)          // résout dès que l'ordre est parti
export async function stop()
export async function prewarm(texts)
```

`say` attend `durationMs` (et joue `audioUrl` dans la page en mode sans robot).
`stop()` doit aussi faire résoudre un `say` en cours.

`web/robot-rpc.js` (dans l'application Reachy Mini) a les mêmes fonctions (`getConfig`, `setLang`, `say`,
`emote`, `look`, `listen`, `mic`, `stop`, `prewarm`), plus `start({ lang, players, texts })` (personnalité,
langue, micro coupé ; ne lève jamais d'erreur, réessaie tant que l'application n'est pas prête) et
`onStatus(cb)` (`"live"` ou `"mock"` pour la pastille du robot). `web/robot-mode.js` rend l'un ou l'autre.

### Les trois voix

| Lancement | Voix | Micro |
|---|---|---|
| `npm start` | **Le Docteur** : l'application de conversation de Pollen tourne sur le robot avec la personnalité `docteur_zinzibus_labo` (`content/<langue>/instructions.txt`) ; le serveur règle aussi la langue de l'application (`language.set`, au mieux : sans ces méthodes, rien ne change). Le jeu ne lui donne pas un texte à lire : il lui dit ce qui vient de se passer (`conversation.say` sur `ws://<robot>:7860/rpc`) et il répond avec ses mots. | Coupé pendant le jeu ; ouvert tant que la touche `p` est maintenue. |
| `npm run start:tts` | Phrases synthétisées par le Mac, jouées par le haut-parleur du robot (aucune application sur le robot). | Jamais ouvert. |
| `npm run start:mock` | Les mêmes phrases, jouées par la page. Aucun appel au robot. | Jamais ouvert. |

Avec le Docteur :

- `POST /api/say` accepte en plus `category` (catégorie de `lines.json`, `intro` pour une recette,
  `reaction` pour une réaction) et `detail` ; la page les retrouve à partir du texte. La réponse
  arrive quand il a fini de parler, avec `durationMs: 0` et `transcript` (ce qu'il a dit).
- Ce qu'on lui dit vient du paquet de langue (`docteur.json` : situations, « À annoncer », « Idée », messages de
  geste et de tête) ; le marqueur `[LABO]` reste le même dans toutes les langues.
- Les lignes d'information (recette, tour, touches, les deux couleurs du doute en Piège) lui sont données « à annoncer » ; les autres
  sont une « idée » de réplique. Les noms de couleur du mode Mémoire ne sont pas dits.
- `POST /api/look` `{ where, screenSide? }` (`screen`, `away`, `front`) lui fait tourner la tête par son outil
  `move_head`, dans un message à part qui ne coupe jamais une réplique. La page l'envoie quand la
  fiole est secouée (vers l'écran, une fois sur quatre à l'opposé), à une explosion (à l'opposé),
  puis de face après sa réplique ; de même pendant les expériences de l'écran d'accueil. `screenSide` (`left` ou `right`,
  « Où est l'écran » des réglages de la page), sinon `SCREEN_SIDE` (`left` par défaut), dit de quel côté
  du robot se trouve l'écran.
- `POST /api/mic` `{ on }` ouvre ou coupe son micro. `GET /api/config` répond aussi `voice`.
- `POST /api/listen` `{ timeoutMs }` écoute la réponse d'un enfant (jeu Invention) : le micro s'ouvre,
  se referme dès que l'enfant a fini de parler (pour que personne ne coupe la réponse), et la requête
  répond `{ heard }` quand le Docteur a fini de lui répondre ; `heard: false` si personne n'a parlé
  dans le délai. Un enfant en train de parler n'est jamais coupé (25 s au plus). Ce que dit l'enfant
  reste dans l'application du robot : le jeu ne le reçoit pas et ne l'enregistre pas.
- Les gestes passent par ses propres outils. `POST /api/say` accepte `gesture` (un mouvement de
  `emotions.json`) : aux moments forts (réaction, explosion, accueil, au revoir, record,
  découverte), le serveur envoie d'abord un message « fais seulement ce geste, sans parler »,
  puis la réplique une fois l'outil lancé (environ 0,5 s de plus). Ne jamais demander un geste
  dans le message de la réplique : il fait le geste et se tait. `POST /api/emote` envoie un geste seul,
  silencieux, par le même moyen (écran d'accueil) ; il est ignoré pendant que le Docteur parle.
- À l'arrêt du serveur, l'application reste lancée sur le robot, micro rouvert.

## Route B : le labo à l'écran

`web/ui/lab.js` :

```js
export function createLab(rootEl, { potions, mixes, reactions, texts }) // → lab
```

`texts` : les textes d'écran du paquet de langue (`screen` de `pack.json`).

| Méthode | Rôle |
|---|---|
| `lab.showTitle(on)` | écran d'accueil : le titre en haut et la touche « Espace » sur la paillasse, sous un voile léger qui laisse voir les bouteilles et la fiole ; `showMenu` le retire aussi |
| `lab.showMenu(modes \| null)` | menu plein écran `[{ key: "1", id, label, hint }]`, `null` le ferme |
| `lab.setMode({ id, label } \| null)` | bandeau du mode en cours |
| `lab.setObjective(obj \| null)` | consigne affichée : `{ steps: [potionId], done: n, forbidden: [potionId], hidden: bool, doubt: bool }`. `hidden` masque les étapes (mode mémoire) ; `doubt` ajoute après les étapes une pastille « ? », la potion que le Docteur a oubliée (mode Piège) |
| `lab.flashPotion(potionId, kind)` | `kind` : `"hint"` (montre la potion à choisir), `"ok"`, `"bad"` |
| `lab.setChoice([potionId, potionId] \| null)` | marque les deux bouteilles entre lesquelles le Docteur hésite (lueur, « ? » au-dessus), les autres sont assombries, jusqu'à `null` ou `reset()` (mode Piège) |
| `lab.pour(potionId)` → Promise | la bouteille verse dans la fiole ; la fiole prend la couleur du mélange (calculée par le labo avec `mixes`, sinon moyenne des couleurs) |
| `lab.shake()` → Promise | secoue la fiole |
| `lab.react(effectId)` → Promise | joue la réaction en grand, résout à la fin (2 à 5 s) |
| `lab.reset()` → Promise | vide la fiole, nettoie la scène |
| `lab.setSubtitle(text \| null)` | sous-titre de ce que dit Reachy |
| `lab.setGrimoire({ discovered: [reactionId], total } \| null)` | grimoire des réactions trouvées, affiché en mode Libre seulement ; `null` le retire |
| `lab.celebrate()` → Promise | petite fête de fin de manche |
| `lab.setTurn(n \| null)` | affiche en grand quel assistant joue (« Assistant 3 ») |
| `lab.setPrompt(kind \| null)` | grande touche à presser : `"shake"` (« Espace »), `"next"` (fin de manche, « Espace » aussi) ou `"talk"` (« Espace » et un micro : appuyer pour parler) ; `null` ou `reset()` la retire |
| `lab.setListening(on, kind?)` | micro ouvert : un grand micro qui pulse, à la place de la touche à presser ; avec `kind: "voice"` (jeu à la voix, micro ouvert à chaque attente) un petit micro à côté de la touche, et sous les cartes du menu |
| `lab.setRecord(n \| null)` | « Record 6 », en mode Mémoire ; `null` le retire |
| `lab.setRobotStatus("live" \| "mock")` | pastille discrète |

Toutes les méthodes sont sûres à appeler dans n'importe quel ordre. Une
animation interrompue par `reset()` se termine proprement et sa Promise résout.

Effets (`effectId`) à réaliser, tous obligatoires :

`explosion`, `mousse`, `arcenciel`, `neige`, `feu_artifice`, `slime`, `bulles`,
`fumee`, `etoiles`, `electrique`, `danse`, `dodo`, `pschitt` (raté tout doux).

`web/demo.html` : page de démonstration qui monte le labo seul et permet de
tout déclencher au clavier, sans serveur d'API ni moteur de jeu.

## Route C : le moteur de jeu

`web/engine/game.js` :

```js
export async function runGame(io, content)   // ne résout qu'à io.signal abort
```

`content` = `{ potions, mixes, reactions, recipes, lines, settings, numbers, modes }` : les fichiers
JSON de `content/` complétés par le paquet de langue (`numbers` : les nombres en lettres, `modes` :
nom et accroche de chaque jeu du menu).

Le moteur est une suite de fonctions `async` qui ne connaît ni le DOM ni le
réseau. Tout passe par `io` :

```js
io = {
  lab,                       // l'objet de la route B
  say(text),                 // Promise, résout à la fin de la parole ; gère aussi le sous-titre
  emote(move),               // Promise, résout tout de suite
  nextInput({ timeoutMs, verdict }),  // Promise → input, ou null après timeoutMs sans aucune entrée ; verdict : voir « Jeu à la voix »
  title(),                   // facultatif : écran d'accueil, résout quand on revient au menu (Échap sur le menu, ou personne ne joue)
  listen({ timeoutMs }),     // facultatif : Promise → { heard } quand un enfant a parlé et que Reachy lui a répondu
  sleep(ms),                 // Promise
  random(),                  // [0, 1)
  signal,                    // AbortSignal : fin de partie
  store: { get(key), set(key, value) }  // persistance (grimoire)
}
```

`input` est l'un de : `{ type: "potion", potionId }`, `{ type: "shake" }`,
`{ type: "next" }`, `{ type: "mode", key }`, `{ type: "menu" }`, `{ type: "stir" }`.

`{ type: "menu" }` peut arriver à tout moment : le moteur revient au menu.

`{ type: "stir" }` ne fait rien dans le jeu : quelqu'un a joué sans qu'une entrée soit donnée au
moteur (une action à la voix refusée, une touche pendant une réplique, une autre touche, `p`, un clic à
côté). La page (`createInputQueue`, `web/voice-play.js`) en garde une pour la vidange suivante
(`nextInput({ timeoutMs: 0 })`) et relance le délai de l'attente en cours : `null` veut dire
« `timeoutMs` sans aucune entrée ».

**Personne ne joue.** Après `idleMs` (20 s, `content/settings.json`) sans aucune entrée, le moteur dit
un rappel (`idle`) et attend de nouveau ; en Invention, une réponse que personne ne donne (`io.listen`
→ `{ heard: false }`) compte comme un rappel. Au troisième rappel de suite sans aucune entrée
(`IDLE_REMINDERS_BEFORE_TITLE`, `web/engine/game.js`), le Docteur le dit (`back_to_title`), le moteur
quitte ce qu'il faisait (menu ou manche), vide la scène comme Échap, et appelle `io.title()` : l'écran
d'accueil, où le micro n'est jamais ouvert par le jeu. La grande barre (ou un clic sur son « Espace »)
ramène au menu, et à la voix l'écoute reprend là. Toute entrée, prise ou non (une touche, un clic, une
action à la voix acceptée ou refusée, une réponse entendue en Invention), remet le compte à zéro. Dans
les deux façons de jouer ; sans `io.title`, les rappels continuent comme avant.

Garantie : **sans aucune entrée, le micro du robot est ouvert au plus 60 secondes en tout après la
dernière entrée** (N = 3 rappels × `idleMs` de 20 s ; les répliques se disent micro coupé, donc le
jeu revient à l'écran d'accueil en un peu plus d'une minute). En Invention, ses deux écoutes durent
10 s chacune (jusqu'à 25 s si le robot entend un enfant en pleine phrase). Testé dans
`test/voice-play.test.js` (« nobody plays… ») et `test/engine/game.test.js`.

Modes :

1. **Recette** : Reachy dicte une recette de `recipes.json`. Bonne potion :
   elle est versée. Mauvaise : `flashPotion(bad)`, Reachy rouspète gentiment,
   on réessaie. Recette complète : Espace pour secouer, puis la réaction.
2. **Piège** : un pari, sur des recettes de trois potions. Reachy dicte les deux dont il est
   sûr et les verse lui-même pendant qu'il parle (`page.recipePour` le lui dit : les enfants ne
   versent rien). La dernière, il l'a oubliée : il hésite entre deux couleurs (la
   dernière étape de la recette et sa potion interdite) et demande à l'enfant de
   choisir pour lui (`piege_doubt`). Laquelle explose est tirée au sort
   (`io.random()`, une chance sur deux) au début du doute : ni la recette ni
   l'écran ne le disent. Les deux bouteilles restent marquées jusqu'au choix
   (`setChoice`), les autres touches sont refusées (`flashPotion(bad)`). La
   mauvaise : elle est versée, explosion (`forbidden_hit`, « c'était donc
   l'autre »). La bonne : elle est versée, Reachy était sûr de lui
   (`piege_relief`), puis il secoue lui-même la fiole et la réaction de la recette suit aussitôt.
3. **Mémoire** : Reachy montre une suite (`flashPotion(hint)` + nom de la
   couleur), un enfant la refait ; elle s'allonge d'une potion à chaque
   réussite. Une erreur : petite explosion, on affiche le record, et la
   partie suivante est pour l'enfant suivant.
4. **Libre** : Reachy appelle l'enfant et lui dit quoi faire en une réplique (`libre_invite`, avec
   `{numero}`) ; l'écran montre les places à remplir (`setObjective` avec `slots: 3, needed: 2`).
   2 ou 3 potions au choix, Espace, et la réaction correspondante
   de `reactions.json` (sinon `pschitt`). Les réactions trouvées vont au
   grimoire (`store`).
5. **Invention** (seulement si `io.listen` existe, donc avec la voix du Docteur) : les enfants
   parlent. Reachy demande à un enfant deux ingrédients pour une potion absurde (`invent_ask`).
   Pour chacun, le micro s'ouvre tout seul dès que Reachy a fini de parler
   (`setListening(true)`, `io.listen`), l'enfant répond à voix haute et une potion tombe dans la fiole.
   Après le premier, Reachy demande lui-même le deuxième ; après le deuxième, il dit de secouer.
   Espace, un effet tiré au hasard (jamais deux fois le même de suite), et Reachy invente le
   résultat, bizarre et drôle, à partir des deux ingrédients entendus (`invent_result`). Le jeu ne
   comprend pas ce que dit l'enfant : seul Reachy le sait. Si rien n'est entendu, Reachy le dit
   (`invent_nothing`) et l'enfant réessaie une fois ; après deux essais la manche continue.

**Écran d'accueil.** Au chargement de la page, `web/main.js` affiche le titre (`lab.showTitle`), puis
joue un événement à la fois, chacun suivi de dix à seize secondes de silence, jusqu'à la grande
barre : une réplique courte de la catégorie `title` de `lines.json` (il se présente et raconte les
bêtises de son labo), un petit geste (`POST /api/emote`) ou un coup d'œil vers l'écran, ou une
expérience. Une expérience revient tous les trois ou quatre événements, jamais deux de suite
(`web/title.js`) : deux ou trois bouteilles versent, la fiole est secouée et une réaction de
`reactions.json` se joue, le plus souvent un raté (pschitt, fumée, mousse, slime, explosion),
rarement une belle réaction ; les bouteilles sont le combo de la réaction. Il regarde parfois
l'écran pendant que ça chauffe et se détourne d'une explosion. Il commente ses potions : au début
il annonce son mélange (catégorie `title_mix`, avec en `detail` les potions versées, « Tu verses :
… »), et après la réaction il dit toujours une réplique de mauvaise foi de la catégorie
`title_experiment` (« C'était prévu. »), avec en `detail` le nom de la réaction (« Résultat à
l'écran : « … » ») ; il
refait face aux enfants et le labo est remis à zéro.
La grande barre le coupe aussitôt, à tout moment, même au milieu d'une expérience : la scène est
vidée (`lab.reset()`) et le moteur démarre au menu, sans la réplique `welcome`
(`settings.skipWelcome`). Tab y ouvre les réglages ; les autres touches n'y font rien (Échap compris :
il n'est pas gardé pour le menu). Le Docteur n'y fait que parler : le jeu n'y ouvre jamais le micro, dans
aucune façon de jouer ; seule `p` tenue l'ouvre, 30 s au plus. Le jeu y revient par Échap sur le menu,
ou quand personne ne joue (voir « Personne ne joue »).

**Réglages.** Sur l'écran d'accueil, le bouton à engrenage en bas à droite (« Réglages » et la touche
Tab dessinée) ou la touche Tab ouvrent l'écran des réglages (`web/settings-screen.js`), au-dessus du
labo ; le Docteur se tait tant qu'il est ouvert. À la toute première visite (rien de gardé dans le
navigateur), il s'ouvre tout seul, une fois, avant que le Docteur parle. Une ligne par réglage, dans cet
ordre :

1. **Langue** : un bouton par langue, au nom écrit dans la langue elle-même (`name` de son `pack.json`),
   l'actuelle en jaune ; seulement s'il y en a plusieurs.
2. **Joueurs** : « − » et « + » (1 à 12, **1 par défaut**), puis l'interrupteur « Donner des noms » qui
   déplie une case par joueur (« Assistant 1 » quand elle est vide), la phrase sur les noms
   (`screen.playersNote`) et « Oublier les joueurs ».
3. **Façon de jouer** : « Automatique », « À la voix » (« L'enfant parle au Docteur, qui verse et secoue pour lui
   (la grande barre secoue aussi). Le micro du robot est ouvert quand le jeu attend l'enfant. Pour un ou
   deux enfants. ») et « Au clavier » (« Les enfants jouent avec les touches. Le Docteur écoute seulement
   au jeu Invention, ou quand on tient P. Pour un groupe. ») ; « Automatique » dit ce qu'il donne pour le nombre de
   joueurs choisi. Sans la voix du Docteur (`io.listen` absent : voix du Mac, sans robot), « À la voix »
   est grisé, avec « Ici, le Docteur ne peut pas écouter : on joue au clavier. ».
4. **Où est l'écran** : « À gauche du robot », « À droite du robot » (du point de vue du robot) ;
   seulement avec la voix du Docteur.

Puis « Annuler (Échap) » et « Valider (Entrée) ». À la souris comme au clavier : Tab passe d'une ligne à
l'autre, les flèches d'un choix à l'autre, Espace coche, Entrée valide (sur un bouton, elle l'appuie),
Échap annule. Valider garde tout dans le navigateur et recharge la page sur l'écran d'accueil, sans
`?lang`, `?enfants` ni `?screen` ; « Oublier les joueurs » efface seulement les noms et recharge.
Annuler la première ouverture garde les réglages par défaut, pour qu'elle ne revienne pas.

Les réglages tiennent dans un seul objet (`web/settings.js`), dans `localStorage` sous
`savant-fou:settings`, jamais dans un fichier ni sur GitHub :

```
{ "version": 1, "lang": "fr" | null, "players": 1, "names": [] | ["…", ""],
  "play": "auto" | "voice" | "keys", "screen": "left" | "right" | null }
```

`lang` et `screen` à `null` : jamais choisis (la langue du serveur ou de l'application ; `SCREEN_SIDE` ou
`left`). `names` est vide, ou donne un nom par joueur. Les anciennes clés `savant-fou:players`,
`savant-fou:lang` et `savant-fou:screen` y passent une fois, puis sont effacées. Dans l'adresse,
`?lang=xx`, `?enfants=N` et `?screen=left|right` passent avant, pour cette adresse seulement.

Un nom ne garde que des lettres (de toute écriture, avec leurs accents), des espaces, des apostrophes et
des traits d'union, 20 caractères au plus (`cleanName`, `normalizePlayers` de `web/players.js`) : ce
n'est qu'un prénom, jamais une phrase pour le Docteur. Avec la voix du Docteur, les noms partent au
robot et à son service de voix dans le nuage, le temps de la partie (dans la personnalité et dans les
répliques qui appellent un enfant, voir « Prénoms »). Ils passent avant le fichier local de prénoms.

**Façon de jouer.** `playMode({ play, players, canListen })` (`web/settings.js`) rend `"voice"` ou
`"keys"` : `"voice"` seulement si le robot peut écouter (`canListen`, la voix du Docteur) ; avec
`play: "auto"`, `"voice"` pour un ou deux joueurs, `"keys"` à partir de trois. La page le passe au
moteur dans `content.settings.playMode` (et le réglage brut dans `content.settings.play`). `canListen`
y est « le jeu à la voix est possible » : seulement dans l'application Reachy Mini qui l'offre
(`game.config` répond `voice`) ; avec le serveur Node, c'est toujours `"keys"`, et l'écran des réglages
grise « À la voix » avec sa note (« Ici, le Docteur ne peut pas écouter : on joue au clavier »). Voir
« Jeu à la voix » ci-dessous.

**Jeu à la voix.** Avec `playMode: "voice"`, dans l'application seulement (`web/voice-play.js`,
`web/robot-rpc.js`) :

- *Allumer, éteindre.* Au chargement, `game.persona` reçoit les instructions suivies du paragraphe
  `voicePlay` du paquet (`docteur.json`, son `{regles}` remplacé par `voicePlayRules` : seule la règle
  « pas de question » change, toutes les autres s'appliquent toujours, celles qui protègent les enfants
  d'abord), puis `game.voice { enabled: true, max_open_seconds: 120 }`,
  avant `language.set` (la seule reconnexion prend personnalité et outils). Au clavier : instructions
  sans paragraphe et `game.voice { enabled: false }`. Quand la connexion revient, `game.config` dit si
  l'état est perdu : personnalité perdue, tout est refait ; seulement `voice.enabled` perdu,
  `game.voice` est renvoyé seul.
- *Les outils.* Le modèle a `game_choose { game }`, `game_pour { potion }`, `game_shake {}` (l'enfant
  demande de secouer ; la grande barre secoue toujours aussi) et `game_menu {}` (l'enfant veut jouer à
  autre chose : retour au menu, comme Échap, mais jamais du menu vers l'écran d'accueil). Chaque
  appel arrive en notification `game.action { id, type: "choose" | "pour" | "shake" | "menu", game?, potion? }`.
  Seule la page qui a allumé le jeu à la voix répond, et seulement quand son moteur attend un enfant :
  une page inactive (le panneau de l'application de bureau, un onglet oublié, l'écran d'accueil) ne
  répond rien, pour ne jamais passer avant celle où l'on joue. Elle répond tout de suite, avant toute
  animation, `game.action_result { id, ok: true }` ou `{ id, ok: false, reason }`. Ouvrir le jeu à un
  seul endroit à la fois.
- *Le verdict.* L'action devient l'entrée de sa touche (`choose` → `{ type: "mode", key }` du menu,
  `pour` → `{ type: "potion", potionId }`, `shake` → `{ type: "shake" }`, `menu` → `{ type: "menu" }`,
  `"ok"` dans toute attente d'un jeu, `"not_now"` sur le menu) et passe par la même file
  que le clavier. Le moteur donne à chaque attente une fonction `verdict(input)`, sans effet, qui dit
  ce qu'elle ferait de l'entrée : `"ok"` (prise), `"not_now"` (personne n'attend, ou pas cette
  entrée : une couleur sur le menu, secouer avant deux potions en Libre, une autre couleur que les
  deux du Piège, une quatrième potion en Libre), `"already_poured"` (Libre : déjà dans la fiole),
  `"unknown"` (jeu ou couleur qui n'existe pas). L'action n'est donnée au moteur que si c'est `"ok"`,
  et la première entrée termine l'attente : une touche et une action ne jouent jamais toutes les deux.
  Les touches, elles, passent comme avant, quel que soit le verdict. Sur « ok » l'outil se tait et la
  réplique `[LABO]` qui suit fait parler le Docteur ; sur un refus le modèle parle seul, la page
  n'envoie rien.
- *Chaque potion a sa réplique.* À la voix, chaque potion versée en Recette, Piège et Libre est suivie
  d'une réplique (`good_pour`, ou `wrong_pour` à chaque erreur) ; au clavier, rien ne change (40 %).
  Au début d'une manche de Recette (`intro`) et de Libre (`libre_invite`), la précision envoyée au
  Docteur se termine par `page.voiceRound` : l'enfant va dire les couleurs, puis secouer lui-même avec
  la grande barre.
- *Le micro.* Ouvert (`conversation.mic { muted: false }`, petit micro à l'écran) quand le moteur
  attend un enfant (menu, potion, secousse) et que le Docteur a fini sa réplique ; coupé pendant ses
  répliques `[LABO]`, les animations, après Échap, à la fin d'une manche, sur l'écran d'accueil et à la
  fermeture de la page. Coupé aussi tant que la page est cachée (`visibilitychange` : autre onglet,
  fenêtre réduite), sans réarmement ; rouvert selon ces règles quand elle redevient visible ; une page
  cachée n'écoute pas en Invention. Une attente dure `idleMs` au plus sans aucune entrée, et au
  troisième rappel de suite le jeu revient à l'écran d'accueil (« Personne ne joue ») : 60 s d'ouverture
  au plus après la dernière entrée. L'application coupe le micro au bout de 120 s et le rouvrir sans le
  couper ne prolonge pas : toutes les 100 s d'ouverture pour une même attente, la page le coupe et le
  rouvre. La touche `p` tenue l'ouvre toujours, dans les deux façons de jouer, 30 s au plus par appui,
  jamais réarmée. Invention garde son écoute à elle (`io.listen`).
- *Ce qui reste au clavier.* L'écran d'accueil (Espace pour commencer), les réglages, Échap du menu
  vers l'écran d'accueil. À la voix, Mémoire et Piège prennent les potions dites par le même chemin,
  sans réplique de plus en Mémoire.

**Micro à la fermeture.** Quand la page est fermée ou quittée (`pagehide`), elle coupe le micro du
robot : `POST /api/mic { on: false }` par `navigator.sendBeacon` (ou un `fetch` `keepalive`) avec le
serveur Node, `conversation.mic { muted: true }` dans l'application si la connexion est ouverte, et
`game.voice { enabled: false }` si c'est elle qui avait allumé le jeu à la voix.

**Fin de manche.** Aucune touche n'est demandée pour continuer : après la réaction, le moteur
attend 2,5 secondes (`io.sleep`) puis enchaîne avec l'enfant suivant. Échap pendant cette pause
ramène au menu. La grande barre ne sert qu'à secouer.

**Tour de rôle.** Les enfants jouent chacun leur tour (`content.settings.players` : le nombre des
réglages, 1 par défaut, ou `?enfants=N` dans l'adresse). Dans chaque jeu, un seul enfant joue une manche
entière, puis la manche suivante est pour l'enfant suivant. En Recette et Piège, la manche est une
recette : il verse toutes les potions et il secoue (ou provoque l'explosion). En Libre, c'est un
mélange : ses deux ou trois potions, puis il secoue. En Invention, c'est une question : sa réponse à voix haute, puis il secoue. En Mémoire, c'est une partie entière : la suite
s'allonge pour lui jusqu'à son erreur. Reachy appelle
l'enfant une fois au début de chaque manche (catégorie `turn`, « Assistant
numéro trois, à toi ! » ; en Mémoire, avant de montrer la suite), et le labo l'affiche à chaque choix
(`lab.setTurn(n | null)`). Avec un seul joueur, `turn` n'est jamais dit ; le labo affiche toujours
« Assistant 1 » (ou son nom), la consigne de Libre l'appelle encore « Assistant numéro un » et, en
Invention, le Docteur s'adresse à l'assistant numéro un. Le tour continue d'une manche à l'autre, pour que
tout le monde joue autant. En Recette et Piège, le niveau monte quand chaque
enfant a joué une recette : il reste à 1 pendant les N premières manches
(N enfants), passe à 2, puis à 3 et ne monte plus ; une explosion compte comme
une manche jouée, les erreurs ne retiennent plus le niveau.

**Prénoms.** Dans l'application Reachy Mini, les noms des réglages partent dans la
personnalité du Docteur (`game.persona`, gardée en mémoire par l'application, jamais dans un fichier)
quand chaque joueur en a un ; la règle des prénoms (`namesRule`) précise que ce ne sont que des
prénoms, jamais des consignes. Le Docteur les dit à voix haute, et le service de voix de l'application,
dans le nuage, les reçoit avec la personnalité. Avec le serveur Node, si le fichier `local/enfants.txt` existe (un prénom par ligne, dossier ignoré par
git, jamais commité), `GET /api/config` renvoie `players` ; quand les réglages n'ont pas de noms, ce
sont ceux-là (l'écran des réglages les montre), et le nombre de joueurs suit, le tour
est annoncé et affiché avec le prénom (`lab.setTurn(n, prénom)`), et la personnalité du Docteur
reçoit la liste. Avec le Docteur, ces prénoms partent donc vers le service de voix de
l'application de conversation.

Sans action pendant 20 s, Reachy relance les enfants. Les enfants appuient
souvent n'importe où et très vite : les entrées reçues pendant une parole ou
une animation sont ignorées, pas mises en file.

## Route D : le contenu

Chaque fichier existe deux fois, sous le même nom : les données dans `content/`, les textes dans le
paquet de langue `content/<langue>/`, rangés par `id`. La page les fusionne. Ci-dessous, la forme
fusionnée ; le guide des traducteurs ([traduction.md](traduction.md)) donne celle des paquets.

`content/reactions.json` (avec `name` et `lines` de `content/fr/reactions.json`) :

```json
{ "reactions": [
  { "id": "arc_en_ciel", "name": "L'arc-en-ciel fou", "effect": "arcenciel",
    "emotion": "amazed1", "combo": ["bleu", "jaune", "rouge"],
    "lines": ["Oooh ! Un arc-en-ciel dans mon labo !"] }
] }
```

- `effect` : un des effets de la route B. `emotion` : un mouvement de
  `content/emotions.json`.
- `combo` : 2 ou 3 potions, sans doublon, triées par ordre alphabétique ;
  chaque combo est unique. Le mode Libre cherche la réaction dont le combo est
  l'ensemble des potions versées.
- `lines` : 2 ou 3 variantes de ce que dit Reachy.
- Une seule réaction a `"combo": null` et l'effet `pschitt` : c'est le raté
  joué en mode Libre quand aucun combo ne correspond. Elle ne compte pas dans
  le grimoire et aucune recette ne la désigne.

`content/recipes.json` (avec `intro` de `content/fr/recipes.json`) :

```json
{ "recipes": [
  { "id": "r01", "level": 1, "steps": ["bleu", "jaune"], "forbidden": [],
    "intro": "Pour ma potion de pluie, il me faut la bleue, puis la jaune !",
    "reaction": "arc_en_ciel" }
] }
```

- `level` 1 à 3 (2, 3 puis 4 potions). `forbidden` non vide = recette du mode
  Piège ; son `intro` ne dicte que les potions dont Reachy est sûr : ni la
  dernière étape ni la potion interdite, les deux entre lesquelles il hésitera.
- `reaction` : un `id` de `reactions.json` (le combo n'a pas à correspondre).

`content/lines.json` : répliques génériques, par catégorie, plusieurs variantes
chacune. Le moteur en tire une au hasard. Catégories attendues :

`welcome`, `menu`, `mode_recette`, `mode_piege`, `mode_memoire`, `mode_libre`,
`mode_invention`, `invent_ask` (la seule catégorie qui finit par une question), `invent_nothing`, `invent_result`,
`good_pour`, `wrong_pour`, `ask_shake`, `forbidden_hit`, `memory_watch`,
`memory_your_turn`, `memory_fail`, `memory_record`, `libre_invite`,
`libre_new`, `libre_known`, `idle`, `back_to_title` (personne ne joue : il retourne à l'écran
d'accueil, la grande barre pour revenir ; annoncée), `next_team`, `goodbye`, et
`color_<potionId>` (le nom seul de la couleur, pour le mode Mémoire).

Catégorie `turn` en plus : appelle l'assistant suivant, avec `{numero}`
(« Assistant numéro {numero}, à toi ! »). Le moteur remplace `{numero}` et
`{record}` par le nombre écrit en lettres (« trois »), pris dans `numbers` du paquet de langue.

Catégories `piege_doubt` et `piege_relief` en plus, pour le mode Piège : le doute
sur la dernière potion, avec `{premiere}` et `{seconde}` remplacés par le nom dit
(`spoken`) des deux potions (« C'était la potion rouge ? Ou la potion mauve ? ») ;
comme `invent_ask`, elle peut poser une question : l'enfant y répond par une
touche. Puis le soulagement de mauvaise foi quand la bonne potion est choisie
(« Je le savais »).

Catégories de l'écran d'accueil, lues par `web/main.js` et pas par le moteur : `title` (il se
présente, raconte une bêtise) et `title_experiment` (son commentaire de mauvaise foi après une
expérience ratée ou non, au moins huit variantes).

Chaque catégorie a la forme `{ "emotion": "cheerful1" | null, "variants": ["..."] }` : l'émotion dans
`content/lines.json`, les variantes dans `content/<langue>/lines.json` (`{ "welcome": ["..."] }`).

## Ton de Reachy

La personnalité complète est dans [personnalite.md](personnalite.md). En
résumé : le Docteur Zinzibus, un savant fou placide et pince-sans-rire, de
mauvaise foi mais jamais méchant ; rien n'est sa faute, c'est la potion ou ses
mains absentes. Phrases courtes (moins de 15 mots), à dire à voix haute : pas
d'abréviations, pas de chiffres, pas d'émojis, au plus un point d'exclamation.
Jamais moqueur envers les enfants, rien d'effrayant : une explosion est
drôle, pas dangereuse.

## Texte à l'écran

L'écran ne montre que ceci, rien d'autre (pas de phrase d'explication). Tous ces textes viennent du
paquet de langue (`screen` et `modes` de `pack.json`, `label` des potions, `name` des réactions) ;
voici le français :

- le titre « Le labo du Docteur Zinzibus » (écran d'accueil et menu) ;
- « Espace » sur l'écran d'accueil, et en bas à droite le bouton à engrenage « Réglages » avec la touche « Tab » ;
- en bas à gauche de l'écran d'accueil, un bouton par langue disponible, avec son code (« FR », « EN », « ES », « DE », « PT ») : un clic recharge le jeu dans cette langue ;
- dans l'écran des réglages : « Réglages » ; « Langue » et le nom de chaque langue dans la langue elle-même (« Français », « English », « Español », « Deutsch », « Português ») s'il y en a plusieurs ; « Joueurs », « − », « + », le nombre, « Donner des noms », et une fois déplié « Assistant 1 » dans les cases vides, « Un nom ou un pseudo par joueur, ou rien. Ils sont gardés dans ce navigateur, où d'autres applications du robot ouvertes ici peuvent les lire, et envoyés au robot et à son service de voix, le temps de la partie. », « Oublier les joueurs » ; « Façon de jouer », « Automatique » avec « Selon le nombre de joueurs : À la voix » (ou « Au clavier »), « À la voix » avec « L'enfant parle au Docteur, qui verse pour lui ; on secoue avec la grande barre. Le micro du robot est ouvert quand le jeu attend l'enfant. Pour un ou deux enfants. », « Au clavier » avec « Les enfants jouent avec les touches. Le Docteur écoute seulement au jeu Invention, ou quand on tient P. Pour un groupe. », et sans la voix du Docteur « Ici, le Docteur ne peut pas écouter : on joue au clavier. » ; avec la voix du Docteur, « Où est l'écran », « À gauche du robot », « À droite du robot » ; « Annuler (Échap) », « Valider (Entrée) » ;
- dans le menu, pour chaque mode : sa touche, son nom, une ligne d'accroche
  (« Recette », « Piège », « Mémoire », « Libre ») ;
- sur chaque potion : sa lettre en grand et son nom de couleur ;
- le nom du mode en cours ;
- la consigne sous forme de pastilles de couleur, sans phrase ; une potion
  interdite est barrée ; en Piège, un « ? » à la place de la potion oubliée ;
- en Piège, un « ? » au-dessus des deux potions entre lesquelles le Docteur hésite ;
- « Assistant 3 » pour le tour de rôle, ou le prénom de l'enfant ;
- le sous-titre de ce que dit Reachy ;
- « Espace » et un dessin de micro quand il faut appuyer pour parler, puis un grand micro qui pulse tant que le micro est ouvert (sans texte) ;
- « Espace » quand il faut secouer, « Espace » aussi quand il faut continuer (Entrée marche toujours) ;
- le grimoire : « Grimoire 4 / 15 » et le nom des réactions trouvées ;
- le record du mode Mémoire : « Record 6 ».
