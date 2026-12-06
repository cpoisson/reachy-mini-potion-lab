# Doctor Zinzibus's Potion Lab

![Six potion bottles on the lab bench: blue, yellow, green, red, orange and violet](docs/img/potions.png)

My spouse asked me to build something with our Reachy Mini for our kid's birthday party. This is what came out:
a potion game. The lab is on a large screen, the robot is Doctor Zinzibus, a deadpan mad scientist with no
hands, and the children pour his potions for him while he talks, gestures and reacts. Some potions explode.
Geniuses such as Doctor Zinzibus are not surprised by such trifles.

[![The video: Doctor Zinzibus at work](https://img.youtube.com/vi/yIjAJywIx8U/maxresdefault.jpg)](https://www.youtube.com/watch?v=yIjAJywIx8U)

I knew two things going in. Kids are hard on a robot that listens, so the first version had no voice input at
all: he talked, they pressed keys. And kids love to interrupt, so now that voice play exists, the microphone
opens only once he has finished giving his instructions.

What I learned is that a screen, a voice, a keyboard and a mouse around one robot leave a lot to explore. If
you use it, take it as a lab for experiments.

## Play it on your robot

The app is in the community apps of your Reachy Mini, and on its Space,
[cpoisson/reachy_mini_potion_lab](https://huggingface.co/spaces/cpoisson/reachy_mini_potion_lab). The manual is
in the Space's README: what you need, the keys, and what parents should know about the microphone. The app is
this game, served from the robot by a fork of Pollen Robotics' conversation app.

## Five games

| Key | Game | What happens |
|---|---|---|
| `1` | Recipe | The Doctor reads a recipe; the child pours the potions in order. |
| `2` | Trap | For the last step he hesitates between two bottles. One of them goes boom. The child picks. |
| `3` | Memory | He shows a sequence of potions; the child repeats it. It gets longer. |
| `4` | Free | The child mixes anything. New mixtures go into the spellbook. |
| `5` | Invention | The child says two ingredients out loud; the Doctor invents the potion. |

![The lab on screen during the Free game: the bottles, the flask and the spellbook](docs/img/lab.png)

One child plays each round, and can say a colour, press its key or click its bottle. The game speaks English,
French, Spanish, German and Portuguese.

## Run it from this repository

Node 22 or later, no dependencies to install.

```sh
npm run start:mock   # no robot: the page plays the voices
npm start            # the Doctor speaks through the conversation app running on the robot
npm run start:tts    # the Mac's voice, played by the robot, with no app on the robot
npm test             # node --test
```

Then open `http://localhost:4321` full screen. `GAME_LANG=en` picks the language (`fr` by default), `PORT` the
port, `ROBOT_URL` the robot (`http://reachy-mini.local:8000` by default).

## What is where

| Folder | What |
|---|---|
| `web/` | The page: vanilla JavaScript modules, no build step. `web/engine/` is the game engine, `web/ui/` the lab on screen (bottles, flask, effects, sounds). |
| `content/` | The potions, recipes and reactions, and one folder per language with the Doctor's lines and persona. `node scripts/check-content.mjs` checks every language pack. |
| `server/` | The local server and the bridge to the robot, for running the game from a computer. |
| `docs/` | The specifications (in French): the contract between the parts, the Doctor's personality, how to translate the game. |

The engine gets the screen, the voice, the robot's moves, the inputs and the clock as one object passed in, so
the tests run every game without a robot or a browser.

## Privacy

The robot's microphone is open only while the game waits for a child (by voice), during the answers of the
Invention game, or while an adult holds `p` (30 seconds at most). When nobody plays, the game goes back to its
title screen after two reminders and stops listening: 40 seconds of open microphone at most after the last key
or word. It also closes while the page is hidden. The players' names stay in the browser, where other robot
apps opened in the same browser can read them.

## Licence

MIT. Not affiliated with Pollen Robotics.
