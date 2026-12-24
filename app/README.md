---
title: Doctor Zinzibus's Potion Lab
emoji: 🧪
colorFrom: purple
colorTo: yellow
sdk: static
pinned: false
license: apache-2.0
short_description: A potion game for children, played with Reachy Mini
tags:
  - reachy_mini
  - reachy_mini_python_app
reachy_mini_makers:
  - hf: cpoisson
    discord: "1136235482225848387"
    linkedin: https://www.linkedin.com/in/poissoncharles
---

# Doctor Zinzibus's Potion Lab

![Six potion bottles on the lab bench: blue, yellow, green, red, orange and violet](https://raw.githubusercontent.com/cpoisson/reachy-mini-potion-lab/main/docs/img/potions.png)

Reachy Mini is Doctor Zinzibus, a deadpan mad scientist. He has no hands, so children aged 4 to 10 pour
his potions on a large screen next to him while he talks, gestures and reacts. Some potions explode.
Geniuses such as Doctor Zinzibus are not surprised by such trifles.

[![The video: Doctor Zinzibus at work](https://img.youtube.com/vi/yIjAJywIx8U/maxresdefault.jpg)](https://www.youtube.com/watch?v=yIjAJywIx8U)

The game is free and speaks English, French, Spanish, German and Portuguese. If you like to tinker, it is also
[a lab for experiments](#a-lab-for-experiments) with a screen, a voice, a keyboard and a mouse around one robot.

## Five games

One child plays each round.

| Key | Game | What happens |
|---|---|---|
| `1` | Recipe | The Doctor reads a recipe; the child pours the potions in order. |
| `2` | Trap | For the last step he hesitates between two bottles. One of them goes boom. The child picks. |
| `3` | Memory | He shows a sequence of potions; the child repeats it. It gets longer. |
| `4` | Free | The child mixes anything. New mixtures go into the spellbook. |
| `5` | Invention | The child says two ingredients out loud; the Doctor invents the potion. This game needs the microphone. |

![The lab on screen during the Free game: the bottles, the flask and the spellbook](https://raw.githubusercontent.com/cpoisson/reachy-mini-potion-lab/main/docs/img/lab.png)

## What you need

- A Reachy Mini logged in to a Hugging Face account: the Doctor's voice comes from the voice service that
  Pollen Robotics runs on Hugging Face. Pollen's own setup does it (**Set up a new Reachy** in the Reachy Mini
  app on your phone). If you set the robot up another way, log in from the robot's dashboard.
- A computer with a keyboard or a mouse on the same home network as the robot, and a large screen beside the robot.

## Install and play

1. In the robot's dashboard, search for "Potion Lab" among the apps, install it and start it. You can also
   install it from its Space, `https://huggingface.co/spaces/cpoisson/reachy_mini_potion_lab`. The first start
   downloads about 150 MB: keep the robot online and wait a few minutes.
2. Open `http://reachy-mini.local:7860/` in a browser, full screen on the large screen. The panel of the Reachy
   Mini Control desktop app shows the same page. Open the game in one place at a time.
3. The first time, the settings open by themselves: language, number of players (1 by default), names or
   nicknames if you want them, the way of playing, and which side of the robot the screen is on. Later, open
   them with the gear button on the title screen, or with Tab.

### Voice, keyboard or mouse

A child can say a colour, press its key or click its bottle.

By voice, the child names a game or a colour and the Doctor chooses the game or pours the potion. He listens
only once he has finished speaking, because children love to interrupt him. Shaking the flask stays on the space
bar. This is the default for one or two children.

With three children or more the default is the keyboard, and the microphone stays off except in the Invention
game or while an adult holds `p`.

With the mouse, click a bottle to pour it, the flask or "Space" to shake it, a game card to choose it, and the
gear for the settings. Only Esc and `p` need the keyboard.

| Key | Effect |
|---|---|
| a letter | pour a potion: the letter shown on its bottle, the initial of its colour (in English `b` `y` `g` `r` `o` `v`) |
| Space | shake the flask; leaves the title screen |
| `1` to `5` | pick a game in the menu |
| Esc | back to the menu; on the menu, back to the title screen |
| Tab, on the title screen | open the settings |
| `p`, held | open the Doctor's microphone (30 seconds at most) |

### If the dot stays orange

A small dot in the bottom-left corner turns green when the Doctor is ready. While
it is orange the game plays without him: check that the app is running and the robot is online, wait for the
first download to finish, then reload the page. If it stays orange, restart the app from the dashboard.

### Uninstalling

Press "Forget the players" in the settings, then remove the app from the robot's dashboard.

## For parents

- The camera is off by default. Optional face tracking uses it on the robot only; no images are saved or sent to the voice service.
- The microphone is open only while the game waits for a child, and you can play without it ("With the keyboard").
- What the microphone hears goes over the internet to Pollen Robotics' voice service on Hugging Face.
- First names are optional. They stay in the browser, and go to the robot and to that service for the current game.
- The robot moves its head, body and antennas: an adult stays with small children, keeps their fingers away
  from the moving parts, and keeps the robot on a stable table.
- Play only on a home network you trust.

## Privacy

[En français](PRIVACY.fr.md)

### What leaves the house

When the Doctor listens, the robot's microphone audio and the transcript of what is
said are sent over the internet to the voice service that Pollen Robotics runs on Hugging Face, which answers in
the Doctor's voice. What the game tells the Doctor about the screen goes to the same service.

### When the microphone is open

By voice, it is open whenever the game waits for the child, but not while the
Doctor says the game's lines. After about 60 seconds without anyone playing (no key, no click, nothing said to
the Doctor), the game goes back to its title screen and stops listening; press the space bar to play again. The
microphone also closes while the page is hidden (another tab, a minimised window). With the keyboard it is off,
except while the Invention game waits for an answer or an adult holds `p` (30 seconds at most).

### Optional face tracking

To let the Doctor follow the closest face, set `POTION_LAB_FACE_TRACKING=true` in the app instance’s `.env`
(or in its launch environment) and restart the app. It uses Reachy Mini’s built-in tracker, not face recognition.
Tracking pauses during game moves and while the Doctor looks at the screen or away. When the Doctor faces the
players, it can run whenever the app is running, even if the game page is closed. Set the option back to `false`
and restart to turn it off. Launching with `--no-camera` overrides the option.

### First names

The names you type are kept in this browser and sent to the robot and to that service for the
current game; the app keeps them in memory only and never writes them on the robot. Other robot apps opened in
the same browser can read the names kept there, because robot apps share the robot's address: use nicknames if
you prefer. "Forget the players", in the settings, erases them from the browser.

### Your network

Any device on the same network can reach the robot's app without a password, and so change
what the Doctor says to the children, turn on the robot's microphone and read what is said. Open the game in one
place at a time: not in a browser and in the desktop app's panel together.

## A lab for experiments

A screen, a voice, a keyboard and a mouse around one robot leave a lot to try, so take the app apart. The page
draws and takes the keys and clicks, the robot speaks, moves and listens, and the two talk over one WebSocket.

- The page is in `src/reachy_mini_potion_lab/static/` (vanilla JavaScript, no build step, MIT). Its source, with tests and a
  server to run it without a robot, is on GitHub: [cpoisson/reachy-mini-potion-lab](https://github.com/cpoisson/reachy-mini-potion-lab). The app
  serves that folder at `/` and at `/static/` on port 7860. Put another page there and it gets the same robot.
- A page can ask the robot, over JSON-RPC at `/rpc`: `conversation.say`, `conversation.interrupt`,
  `conversation.mic`, `conversation.status`, `game.persona`, `game.emote`, `game.look`, `game.stop`,
  `game.config`, `language.set`, `game.voice` and `game.action_result`
  (`src/reachy_mini_potion_lab/game_routes.py`). The conversation app's other methods (history, settings,
  personalities, voices, tools, memory, camera, accessories) are not registered while the profile is locked, and
  no conversation history is kept.
- Voice can act on the page (`src/reachy_mini_potion_lab/game_voice.py`): `game.voice {enabled: true,
  max_open_seconds?}` gives the model four tools, `game_choose {game}`, `game_pour {potion}`, `game_shake {}` and
  `game_menu {}`, in memory only. Each call reaches the page as a `game.action {id, type, game?, potion?}`
  notification (`type`: `choose`, `pour`, `shake` or `menu`); the page answers
  `game.action_result {id, ok, reason?}` within 1.5 s, and the model gets "ok" or the refusal. The microphone
  stays open 30 seconds by default and 120 at most; the game page asks for 120 and reopens it every 100 s.
  `game.voice {enabled: false}` removes the tools and restores the 30 s limit.
- The persona is `profiles/_reachy_mini_potion_lab_locked_profile/profile.md`; the page sends its own, in
  the chosen language, when it loads.

## Licences

This app is not affiliated with Pollen Robotics. It is a fork of Pollen Robotics' open-source
[Reachy Mini conversation app](https://github.com/pollen-robotics/reachy_mini_conversation_app) (version 1.3.0),
locked to the Doctor's personality. Pollen's code is under the Apache License 2.0 (`LICENSE`); the game and the
code written for it are under the MIT License (`LICENSE-MIT`). `NOTICE` lists which files are which.
