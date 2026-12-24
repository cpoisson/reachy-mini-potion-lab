# Log

## 2026-12-24

* **Application** : son code Python est dans ce dépôt (`app/`), et `app/scripts/deploy.sh` déploie l'application et le jeu depuis le même commit de GitHub ; voir [release.md](release.md) (#120).
* **SafeShell** : l'application envoie toutes les consignes de la tête par [SafeShell](https://github.com/cpoisson/reachy-mini-safeshell), qui garde la tête et les tiges à distance de la coque (#124).

## 2026-12-09

* **« Je ne sais plus »** : en Piège, le Docteur dit qu'il ne sait plus de façons variées, avec sa mauvaise foi (« Je savais, tout à l'heure. Plus maintenant. ») : deux répliques de plus pour `mode_piege` et `piege_doubt`, « ma mémoire a fondu » remplacée, et les situations lui demandent de varier ; règle ajoutée dans AGENTS.md (#118).
* **AGENTS.md** : une section sur le ton du Docteur Zinzibus, pour les agents qui écrivent ses répliques : le texte du propriétaire, les règles d'écriture et ce qu'il a demandé en jouant (pas de consigne répétée, il verse lui-même en Piège, pas de « trou de mémoire ») (#116).
* **Trou de mémoire** : le Docteur ne dit plus « trou de mémoire » ni ses traductions (« memory hole »…) ; trois répliques par langue réécrites (`mode_piege`, `piege_doubt`, recette `p04`) (#114).
* **Consigne pour secouer** : le Docteur ne l'explique que la première fois (grande barre, ou le lui dire à la voix) ; ensuite une réplique courte suffit (`ask_shake`, `libre_invite`, `invent_ask`, `page.voiceRound`, règles du jeu à la voix) (#112).
* **Recettes** : trente-six recettes au lieu de dix-huit, dans le même ton (douze de plus en Recette, six de plus en Piège) ; en Piège, toutes ont trois potions : le Docteur verse les deux premières pendant qu'il dicte la recette, sans dire aux enfants de verser (`page.recipePour`), l'enfant choisit la troisième (#110).
* **Démarrage** : la page servie par le robot attend que l'application réponde au lieu de passer sans robot après trois essais ; au démarrage du robot, le Docteur restait muet et « À la voix » grisé jusqu'au rechargement (#108).
* **Essais du propriétaire** (#106) : à la voix, l'enfant peut demander de secouer (`game_shake`) ou de jouer à autre chose (`game_menu`, retour au menu) ; personne ne joue : retour à l'écran d'accueil au troisième rappel (60 s de micro ouvert au plus après la dernière entrée) ; Piège : le Docteur verse lui-même les potions dont il est sûr et secoue lui-même après le bon choix, le résultat suit aussitôt. Les deux outils demandent une nouvelle version de l'application `reachy_mini_potion_lab`.

## 2026-12-06

* **AGENTS.md en anglais** : le haut du fichier (projet, commandes, règles du robot, phases) est traduit, comme le README (#104).
* **AGENTS.md pour un dépôt public** : le bloc fish-os ne renvoie plus à un dépôt privé, ne demande plus de fil d'activité ni de labels d'état, et la signature ne porte plus le nom de la machine ; les trois phases sont terminées (#102).
* **Bouchon** : quand une bouteille est versée, le bouchon saute avant l'inclinaison (petit « pop ») et se remet sur le goulot quand la bouteille revient droite ; sans mouvement, il disparaît et réapparaît (#94).
* **Nom** : le dépôt s'appelle `reachy-mini-potion-lab`, comme l'application publiée (#91).
* **Phases** : le projet déclare Build, Deployment et Publication dans `AGENTS.md` ; la phase en cours est Publication (#89).
* **Second audit avant publication** : personne ne joue pendant deux rappels de suite, au clavier comme à la voix : le Docteur le dit (`back_to_title`) et le jeu retourne à l'écran d'accueil, micro coupé ; 40 s de micro ouvert au plus après la dernière entrée ; micro coupé quand la page est cachée ; `p` 30 s au plus ; à la voix, seule la règle des questions est levée, la sécurité d'abord (`voicePlayRules`) ; `soloRule` : jamais demander le prénom ; aides des réglages et `playersNote` corrigées ; une page inactive ne répond plus à `game.action` et éteint le jeu à la voix en partant (#87).
* **Application** : elle s'appelle désormais `reachy_mini_potion_lab` (« Doctor Zinzibus's Potion Lab ») ; la page la reconnaît à `game.config` → `app: "potion_lab"`, et l'aide « À la voix » des réglages ne dit plus que le Docteur secoue : on secoue toujours avec la grande barre (#85).

## 2026-12-05

* **Souris** : le curseur est visible et tout ce qu'une touche fait se clique (bouteilles, fiole, cartes du menu, « Espace ») (#83).
* **Jeu à la voix** : secouer reste sur la grande barre ; le Docteur n'a plus que deux outils, choisir un jeu et verser (#81).
* **Jeu à la voix** : dans l'application Reachy Mini, l'enfant dit le jeu, les couleurs et « secoue » au Docteur, dont les outils (`game.voice`, `game.action`) passent par la même file que le clavier avec un verdict du moteur (`ok`, `not_now`, `already_poured`, `unknown`) ; micro ouvert pendant les attentes, coupé quand il parle ; une réplique après chaque potion ; paragraphe `voicePlay` dans les cinq langues ; avec le serveur Node, toujours au clavier (#75).
* **Un seul joueur** : sans nom, plus de pastille « Assistant 1 » ni d'« Assistant numéro un » dans les consignes ; la personnalité reçoit `soloRule` (#76).
* **Réglages** : un seul écran des réglages remplace le panneau des joueurs, ouvert par le bouton à engrenage ou la touche Tab dans toutes les langues (plus de `playersKey`) : langue (chaque langue écrite dans sa langue), joueurs (1 par défaut, noms repliés), façon de jouer (`playMode` : à la voix ou au clavier, pas encore utilisée par le jeu), côté de l'écran ; un seul objet versionné dans le navigateur, ouvert tout seul à la première visite (#73).
* **Avant publication** : le panneau des joueurs dit vrai (les noms partent au robot et à son service de voix), un nom ne garde que des lettres, bouton « Oublier les joueurs », micro coupé quand la page se ferme, règles de la personnalité pour des enfants (rien de personnel, rien à manger, ni personnes réelles ni marques, plus de nombre fixe d'enfants) dans les cinq langues, « fregona » remplacée en espagnol (#71).
* **Application** : la page trouve ses fichiers à partir de l'adresse de ses scripts (`web/base.js`), pour marcher sous `/static/` dans l'application comme à la racine avec le serveur Node (#69).
* **Langues** : un bouton par langue, visible sur l'écran d'accueil (#67).
* **Dans l'application Reachy Mini** : servie par l'application (`http://reachy-mini.local:7860/`), la page pilote le robot elle-même sur `/rpc` (`game.persona`, `language.set`, `game.emote`, `game.look`…) ; la voix du Docteur et la règle des prénoms passent dans `web/` (`docteur-core.js`, `persona.js`), partagées avec le serveur Node qui ne change pas ; `content/langs.json`, `?screen=left|right` ; voir « Deux façons de tourner » dans `docs/specs/contract.md` (#65).
* **Langues** : tous les textes passent dans un paquet par langue (`content/fr`), les données restent une fois dans `content/` ; langue choisie par `GAME_LANG` ou `?lang=xx`, `check-content` vérifie chaque paquet, guide des traducteurs dans `docs/specs/traduction.md` (#53).
* **Moins d'appuis** : les manches s'enchaînent sans touche après une courte pause ; dans Invention le micro s'ouvre tout seul ; la grande barre ne sert plus qu'à secouer (#51).
* **Invention** : deux ingrédients par enfant, et le Docteur invente lui-même le résultat (`invent_result`) (#49).
* **Écran d'accueil** : le Docteur annonce le mélange qu'il verse (`title_mix`) et commente toujours le résultat (#47).
* **Accueil et joueurs** : Échap sur le menu revient à l'écran d'accueil (`io.title`) ; la touche `j` y ouvre le panneau des joueurs, nombre et pseudos gardés dans le navigateur (#45).
* **Écran d'accueil** : le Docteur fait de temps en temps une expérience tout seul (bouteilles, secousse, réaction le plus souvent ratée) et la commente de mauvaise foi (catégorie `title_experiment`) ; le titre monte au-dessus de la fiole et « Espace » descend sur la paillasse (#39).
* **Jeu libre** : places à remplir à l'écran (`setObjective` : `slots`, `needed`), une consigne par enfant (`libre_invite` avec `{numero}`), le but dit à l'entrée (#42).
* **Piège** : un pari ; le Docteur oublie la dernière potion et hésite entre deux couleurs, l'enfant choisit pour lui et l'une des deux, tirée au sort, explose (`lab.setChoice`, catégories `piege_doubt` et `piege_relief`) (#38).
* **Jeu 5, Invention** : les enfants parlent au Docteur, un à la fois ; le micro s'ouvre avec Espace le temps d'une réponse (`io.listen`, `POST /api/listen`, `lab.setListening`) (#37).
* **Tour de rôle** : dans chaque jeu un enfant joue une manche entière (un mélange en Libre, une partie en Mémoire) (#35).
* **Tour de rôle et touches** : en Recette et Piège un enfant joue toute la recette et le niveau monte quand chacun a joué ; Espace continue aussi à la fin d'une manche ; personnalité mise à jour pour les prénoms (#21, #22).
* **Contrat commun** et **personnalité du Professeur Reachy** : premières versions ; le dépôt rejoint fish-os.

* **Contrat** : réaction de repli sans combo, méthodes `setPrompt` et `setRecord` du labo ; contenu (réactions, recettes, répliques) livré.
* **Contrat** : trois voix (le Docteur par l'application de conversation, voix du Mac, sans robot), touche `p` pour le micro ; le labo devient celui du Docteur Zinzibus.

* **Répliques** : réécrites pour le Docteur Zinzibus (répliques, intros de recettes, réactions) ; la personnalité décrit désormais le Docteur, plus le Professeur Reachy.
* **Contrat** : gestes du Docteur aux moments forts, demandés dans un message à part avant la réplique.
* **Contrat** : écran d'accueil où le Docteur parle jusqu'à la grande barre (`lab.showTitle`, catégorie `title`).
* **Contrat** : le Docteur regarde l'écran ou se détourne aux moments clés (`POST /api/look`, `SCREEN_SIDE`).
