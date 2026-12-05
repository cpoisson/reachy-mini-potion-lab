# Le labo du Docteur Zinzibus

Un jeu de potions pour enfants. Le labo s'affiche sur un grand écran, Reachy
Mini joue le savant fou et parle, les enfants versent les potions au clavier.

```sh
npm start          # le Docteur Zinzibus parle par l'application de conversation du robot
npm run start:tts  # voix du Mac jouée par le robot, sans application sur le robot
npm run start:mock # sans robot, la page joue les voix
```

Puis ouvrir `http://localhost:4321` en plein écran.

Touches : `b` bleu, `j` jaune, `v` vert, `r` rouge, `o` orange, `m` mauve,
Espace pour secouer et pour continuer (Entrée marche aussi), Échap pour le menu,
`p` maintenue pour parler au Docteur.

Vie privée : le micro du robot n'est ouvert que quand le jeu attend un enfant (à la voix), pendant
les réponses du jeu Invention ou quand on tient `p` (30 s au plus). Si personne ne joue, le jeu
retourne à son écran d'accueil après deux rappels et n'écoute plus : 40 secondes de micro ouvert au
plus après la dernière touche ou parole ; la grande barre pour rejouer. Il se coupe aussi quand la page
est cachée. Les noms des joueurs restent dans ce navigateur, où d'autres applications du robot ouvertes
dans le même navigateur peuvent les lire.

Documentation : [docs/index.md](docs/index.md).
