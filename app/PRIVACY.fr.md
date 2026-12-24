# Vie privée

Traduction de la section « Privacy » du [README](README.md).

Quand le Docteur écoute, le son du micro du robot et la transcription de ce qui est dit partent
par internet vers le service de voix que Pollen Robotics fait tourner sur Hugging Face, qui répond avec la voix du
Docteur. Ce que le jeu dit au Docteur de l'écran part vers le même service.

On joue à la voix par défaut avec un ou deux enfants (la façon de jouer « Automatique ») ; pour jouer au clavier,
choisissez « Au clavier » dans les réglages. À la voix, le micro du robot est ouvert tant que le jeu attend
l'enfant, mais pas pendant que le Docteur dit les phrases du jeu. Au bout d'environ 60 secondes sans que personne
ne joue (ni touche, ni clic, ni parole au Docteur), le jeu revient à son écran d'accueil et n'écoute plus ;
appuyez sur la grande barre pour rejouer. Le micro se coupe aussi tant que la page est cachée (autre onglet,
fenêtre réduite). Le reste du temps il est coupé, sauf quand le jeu Invention attend une réponse ou qu'un adulte
maintient la touche P (30 secondes au plus).

La caméra est désactivée par défaut. Si vous activez le suivi dans la configuration de l'application
(`POTION_LAB_FACE_TRACKING=true`), le robot suit le visage le plus proche sans chercher à savoir qui c'est.
Le suivi peut fonctionner même si la page du jeu est fermée, tant que l'application tourne sur le robot.
Les images sont traitées sur le robot, sans enregistrement ni envoi au service de voix.

Les prénoms que vous tapez sont gardés dans ce navigateur et envoyés au robot et à ce service pour la partie en
cours ; l'application ne les garde qu'en mémoire et ne les écrit jamais sur le robot. D'autres applications du
robot ouvertes dans le même navigateur peuvent lire les prénoms gardés là, car les applications du robot partagent
son adresse : utilisez des pseudos si vous préférez, et « Oublier les joueurs » les efface.

Ne jouez que sur un réseau domestique de confiance : tout appareil de ce réseau peut joindre l'application du
robot sans mot de passe, et donc changer ce que le Docteur dit aux enfants, allumer le micro du robot et lire ce
qui est dit. Ouvrez le jeu à un seul endroit à la fois : pas dans un navigateur et dans le panneau de
l'application de bureau en même temps.
