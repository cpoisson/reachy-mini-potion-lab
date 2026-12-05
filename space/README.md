---
title: Reachy Mini Labo Tool
emoji: 🧪
colorFrom: purple
colorTo: green
sdk: gradio
app_file: app.py
pinned: false
short_description: Relay between a potion-lab game and Reachy Mini.
tags:
  - reachy-mini-tool
  - mcp
---

# Reachy Mini Labo Tool

Relay between the potion-lab game ([cpoisson/reachy-savant-fou](https://github.com/cpoisson/reachy-savant-fou))
and Reachy Mini's conversation app. The robot's persona calls `labo_suite` in a loop and gets, each
time, what just happened in the lab. The game server pushes those events with `regie`, which needs the
`LABO_SECRET` Space secret. Events live in memory only.

Enable `labo_suite` for the persona; leave `regie` disabled.
