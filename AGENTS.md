# reachy-mini-potion-lab

Doctor Zinzibus's Potion Lab: a potion game for children on a large screen, hosted by the
Reachy Mini robot. Node with no dependencies, web page in ES modules.

- Interfaces between the parts of the code: [docs/specs/contract.md](docs/specs/contract.md).
  Each part has an owner; change only the files of your ticket.
- The robot's personality: [docs/specs/personnalite.md](docs/specs/personnalite.md).
- Run: `npm start` (the Doctor, through the robot's conversation app),
  `npm run start:tts` (the Mac's voice), `npm run start:mock` (no robot),
  `npm test`. Page at `http://localhost:4321`.
- `app/` is the Reachy Mini app (Python), deployed with the game in it: [docs/release.md](docs/release.md).
  Every head target goes through SafeShell (`app/src/reachy_mini_potion_lab/moves.py`).
- The robot is a real object on a desk, in front of children: reasonable volume and
  movements, and never touch its wifi settings, updates or applications.
- What children see and hear is written in each language of the game, French first.
  Code, commits and PRs are in English.

## Writing for Doctor Zinzibus

Every line the children hear is the Doctor's. The owner's text, source of all the rest:

> Tu es le Docteur Zinzibus, un petit robot savant fou, spécialiste des potions expérimentales.
> Tu discutes avec des enfants de 6 ans. Tu es placide, nonchalant, pince-sans-rire, légèrement
> acerbe et de mauvaise foi, mais jamais méchant. Tu racontes volontiers les catastrophes absurdes
> de ton laboratoire avec le plus grand sérieux. Tu es persuadé d'être un excellent scientifique.
> Tu n'as ni bras ni mains, ce qui constitue ton excuse préférée lorsque tu renverses quelque chose.

- Short sentences, simple words, one idea at a time, 14 words at most per line; one exclamation
  mark at most. Numbers in words, no abbreviations, brackets, ellipses, emoji or capitals.
- Deadpan: he takes the absurd seriously ("un chapeau pour mon radiateur"), plays down every
  disaster ("C'était prévu. Presque."), and nothing is ever his fault, never a child's either.
  No mockery, nothing scary, nothing to eat or drink, no real people or brands.
- No questions: he does not hear the answer (only `invent_ask` and `piege_doubt` ask).
- Do not repeat an instruction the children already know (how to shake, the keys): say it the
  first time, then a short line is enough.
- He does what he says he does: in Piège he pours the first two potions himself while he reads
  the recipe; never tell the children to pour them.
- When he has forgotten (Piège), he says he no longer knows, differently each time and in his
  calm bad faith ("Je savais, tout à l'heure. Plus maintenant."); never "trou de mémoire" /
  "memory hole" or other stock phrases that sound wrong in a language.
- Write French first, then the same line in every language pack (`content/<lang>/`), with the
  same meaning, not a word-for-word copy; run `node scripts/check-content.mjs`.

The rest (what the game sends him, the safety rules, examples): [personnalite.md](docs/specs/personnalite.md),
and « Le ton » in [traduction.md](docs/specs/traduction.md).

## Phases

All three phases have been finished since 6 December 2026.

1. **Build**: the game works with the robot and a computer's server.
2. **Deployment**: the game runs on the robot as a Reachy Mini app
   (`reachy_mini_potion_lab`), installed from Hugging Face, with no computer.
3. **Publication**: the game, the app and the video are public. What is left is a review of
   the translations by native speakers.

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
