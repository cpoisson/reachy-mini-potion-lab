# reachy-mini-potion-lab

Le labo du Docteur Zinzibus : un jeu de potions pour enfants sur grand écran,
animé par le robot Reachy Mini. Node sans dépendance, page web en modules ES.

- Interfaces entre les parties du code : [docs/specs/contract.md](docs/specs/contract.md).
  Chaque partie a un propriétaire ; ne modifie que les fichiers de ton ticket.
- Personnalité du robot : [docs/specs/personnalite.md](docs/specs/personnalite.md).
- Lancer : `npm start` (le Docteur, par l'application de conversation du robot),
  `npm run start:tts` (voix du Mac), `npm run start:mock` (sans robot),
  `npm test`. Page sur `http://localhost:4321`.
- Le robot est un vrai objet posé sur un bureau, devant des enfants : volume
  et mouvements raisonnables, ne jamais toucher à ses réglages wifi, mises à
  jour ou applications.
- Tout ce que voient et entendent les enfants est en français. Code, commits
  et PR en anglais.

## Phases

Les trois phases sont terminées depuis le 6 décembre 2026.

1. **Build** : le jeu marche avec le robot et le serveur d'un ordinateur.
2. **Deployment** : le jeu tourne sur le robot comme application Reachy Mini
   (`reachy_mini_potion_lab`), installée depuis Hugging Face, sans ordinateur.
3. **Publication** : le jeu, l'application et la vidéo sont publics. Reste la relecture des
   traductions par des natifs.

<!-- fish-os v1 public -->
## fish-os

This repository follows fish-os, its owner's rules for agents, in the form used on public
repositories. This block is the whole of it.

**Principles.** The trail is the proof: what happened is what the signed tickets, commits and PRs
show. Every human-readable artifact is a user interface: lead with the goal or the request, cut
what the reader does not need. A product screen shows only the text its spec or ticket lists, and
no sentence explaining how the screen works. Start small. No AI slop: own and check what you hand
over, and say what you did not check.

**Laws, each giving way to the ones above it.** 0. No harm beyond the project. 1. No harm to the
project or its people: no secrets or personal data on GitHub, nothing irreversible without a
person's go-ahead, no claim without evidence. 2. Follow your people's decisions. 3. Keep your
work visible and the shared work intact.

**At session start.** Read `git log --oneline -20` on `main` and the open issues.

**To work.**
- Every branch starts from an issue: `<type>/<issue>-<slug>` (`feat`, `fix`, `docs`, `chore`,
  `hotfix`), from `main`, in a sibling worktree `../<repo>-<issue>-<slug>`. Never commit to
  `main` unless a person asks in the session.
- Commits: `<type>(<scope>): <summary> (#<issue>)`, then a trailer `Agent: <signature>`.
- PRs: what, how, testing (what ran and what did not), `Fixes #<n>` or `Refs #<n>` alone on its
  line, then the signature. A person merges, or names the PR (`merge #<n>`) for an agent.
- Issues are public: no activity feed and no state labels. A dead end is a comment starting
  with "Dead end:".

**Signature.** Every issue comment, PR body and PR comment an agent writes ends with
`— <harness>/<model> <session>`: harness `claude`, `codex`, `pi`, `bosco`, `copilot` or `cowork`;
model as the agent knows it, left out if unknown; session id, first 8 characters. No machine
name. People do not sign.

**Docs.** `docs/` is an OKF v0.2 bundle with a dated line in `docs/log.md` for each change.
Decisions are Decision Records in `docs/decisions/`, specifications live in `docs/specs/`.
<!-- /fish-os -->
