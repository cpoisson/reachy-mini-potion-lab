---
type: Specification
title: Traduire le jeu
description: "Guide des traducteurs : un dossier par langue dans content/, les fichiers à copier depuis content/fr, ce qui ne doit pas changer, le ton du Docteur, le choix des touches et la vérification."
tags: [traduction, langue, contenu, docteur-zinzibus]
spec_status: draft
generated: { by: claude/opus-5.5, at: 2026-12-05T18:00:00Z }
---

# Traduire le jeu

Une langue, c'est un dossier `content/<code>/`, avec le code à deux lettres de la langue (`en`,
`es`, `de`, `pt`). On n'écrit pas de code : on copie les fichiers de `content/fr/` et on traduit les
textes. Les données du jeu (étapes des recettes, combos, effets, émotions, couleurs, niveaux) sont
dans `content/*.json`, communes à toutes les langues : n'y touchez pas.

## Les fichiers

| Fichier | Ce qu'il contient |
|---|---|
| `pack.json` | nom de la langue écrit dans la langue elle-même (`name` : « Deutsch », « Português »), montré tel quel dans les réglages ; voix du Mac (`macVoice`) ; textes à l'écran (`screen`), dont ceux de l'écran des réglages ; nom et accroche des jeux du menu (`modes`) ; nombres en lettres (`numbers`, de zéro à vingt au moins) |
| `potions.json` | pour chaque couleur : la touche (`key`), le nom sur la bouteille (`label`), le nom dit (`spoken`), et au besoin `stem` |
| `reactions.json` | pour chaque réaction : son nom à l'écran (`name`) et trois répliques (`lines`) |
| `recipes.json` | pour chaque recette : la réplique qui la dicte (`intro`) |
| `lines.json` | les répliques du Docteur, par catégorie, plusieurs variantes chacune |
| `docteur.json` | ce que le jeu dit à la voix du Docteur : la situation de chaque catégorie, « À annoncer », « Idée », les messages de geste et de tête, les précisions envoyées par la page (`page`) |
| `instructions.txt` | la personnalité du Docteur, donnée à l'application de conversation |
| `greeting.txt` | sa première phrase |

## Ce qui ne change pas

- Les clés JSON et les `id` (`bleu`, `arc_en_ciel`, `r01`, `turn`...) : seuls les textes se traduisent.
- Les placeholders entre accolades : `{numero}`, `{record}`, `{premiere}`, `{seconde}` dans les
  répliques, `{texte}`, `{prenom}`, `{potions}`... dans `docteur.json`. Les mêmes que le français, à
  la place qui convient dans la phrase.
- Le marqueur `[LABO]` dans `instructions.txt`, tel quel.
- Les instructions doivent citer « À annoncer » et « Idée » avec les mots choisis dans `docteur.json`
  (`announce`, `idea`), et le mot « Silence » des messages de geste.
- `numberedRule` est le début exact de la ligne des instructions qui parle des assistants numérotés :
  quand les prénoms des enfants sont connus, cette ligne est remplacée par `namesRule`.
- `page.assistantNumber` est le début des répliques `libre_invite` (« Assistant numéro ») : il est
  remplacé par le prénom de l'enfant.
- `voicePlay` est le paragraphe ajouté à la fin des instructions quand on joue à la voix. Les noms des
  outils (`game_choose`, `game_pour`), les refus (`not_now`, `already_poured`,
  `unknown`) et `[LABO]` restent tels quels (`check-content` le vérifie). Il ne lève qu'une règle des
  instructions, « pas de question » : ici, le Docteur peut demander à l'enfant ce qu'il veut faire.
  Cette phrase est à part, dans `voicePlayRules`, et dit aussi que toutes les autres règles
  s'appliquent toujours, celles qui protègent les enfants d'abord ; `voicePlay` garde `{regles}` à sa
  place, avant la première ligne « - » (`check-content` le vérifie). Sa ligne sur « autre chose » s'en
  remet à ces règles : une question sans danger, une ou deux phrases ; rien de personnel, de méchant,
  de triste ou de dangereux n'est répété ni questionné.
  `page.voiceRound` est ajouté à la précision du début d'une manche, à la voix : l'enfant dira les
  couleurs, puis secouera lui-même avec la grande barre (il n'y a pas d'outil pour secouer).
- `soloRule` remplace la ligne des assistants numérotés quand un seul enfant joue sans nom : elle dit
  aussi que le Docteur ne connaît pas son prénom et ne le lui demande jamais.
- `back_to_title` : personne n'a joué depuis trois rappels ; le Docteur retourne à l'écran d'accueil et
  dit que la grande barre (le nom de la touche Espace dans cette langue) fait revenir.
- L'écran des réglages est lu par un parent, de loin : des textes courts. `playAutoHint` est suivi du
  nom d'une façon de jouer (« Selon le nombre de joueurs : » puis « À la voix ») ; `playVoiceHint` et
  `playKeysHint` disent en une ligne à un parent ce que fait chaque façon de jouer, et quand le micro du
  robot est ouvert. `playersNote` dit où vont les noms, et que d'autres applications du robot ouvertes
  dans ce navigateur peuvent les lire.

## Le ton

Le Docteur Zinzibus est un savant fou placide, pince-sans-rire, de mauvaise foi mais jamais méchant
(voir [personnalite.md](personnalite.md)). Des phrases courtes pour des enfants de six ans :

- au plus 14 mots par réplique ;
- pas de chiffres (écrire les nombres en lettres), pas d'abréviations, pas de parenthèses, pas de
  points de suspension, pas d'émojis, pas de mots en capitales ;
- pas de question : il n'entend pas la réponse. Seules exceptions : `invent_ask` (qui doit finir par
  une question) et `piege_doubt` ;
- les intros de recettes nomment les potions dans l'ordre des étapes ; une recette piège (`p01` à
  `p12`, trois potions) ne nomme ni la dernière étape ni la potion interdite.

## Les touches

La touche d'une potion est l'initiale de sa couleur dans la langue (en français `b j v r o m`). Elle
doit être une lettre minuscule, différente pour chaque potion, et une lettre du nom sur la bouteille.
Elle ne peut pas être `p` (maintenue, elle ouvre le micro du Docteur) ; Espace, Entrée, Échap et les
chiffres du menu ne sont pas des lettres. Si deux couleurs ont la même initiale (`azul`, `amarillo`),
prenez une autre lettre du nom pour l'une d'elles.

Les réglages s'ouvrent avec Tab dans toutes les langues : il n'y a pas de touche à traduire pour eux.

Si le nom d'une couleur change de forme dans les phrases (`amarillo`, « la amarilla »), donnez sa
partie commune dans `stem` (`"stem": "amarill"`) : la vérification s'en sert pour retrouver les
couleurs dans les intros.

## Vérifier et essayer

```
node scripts/check-content.mjs        # toutes les langues
node scripts/check-content.mjs en     # une seule
```

Une nouvelle langue s'ajoute aussi à `content/langs.json`, la liste que lit la page dans l'application
Reachy Mini : `node scripts/check-content.mjs --write-langs` l'écrit.

La vérification liste chaque fichier manquant, chaque texte manquant ou en trop, et chaque règle non
respectée. Puis, pour entendre le jeu avec la voix du Mac :

```
GAME_LANG=en npm run start:tts
```

ou, sur un serveur déjà lancé, `http://localhost:4321/?lang=en` (pour cette adresse seulement ; la
langue se garde dans les réglages, touche Tab sur l'écran d'accueil). Choisissez une voix du Mac de la
langue dans `macVoice` (`say -v '?'` en donne la liste).
