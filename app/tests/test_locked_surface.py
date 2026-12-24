"""Zinzibus: the /rpc surface of the fork while its profile is locked (no robot needed)."""

from types import SimpleNamespace
from typing import Any
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import reachy_mini_potion_lab.tools.core_tools as core_tools_mod
from reachy_mini_potion_lab.config import LOCKED_PROFILE
from reachy_mini_potion_lab.console import LocalStream
from reachy_mini_potion_lab.rfid_routes import RfidController


# Everything /rpc offers while the profile is locked, and who calls it: the game page (the game's web/robot-mode.js,
# robot-rpc.js and docteur-core.js) calls all of them.
OFFERED = [
    "game.config",  # robot-mode.js: is this the Potion Lab app; robot-rpc.js: state after a reconnection
    "game.persona",  # robot-rpc.js: the persona in the chosen language, with the players' names
    "game.voice",  # robot-rpc.js: voice play on or off
    "game.action_result",  # robot-rpc.js: the page's verdict on a game.action
    "game.emote",  # docteur-core.js: a recorded move
    "game.look",  # docteur-core.js: head towards the screen, away, or to the front
    "game.stop",  # docteur-core.js: Escape and the space bar stop the moves
    "conversation.status",  # docteur-core.js: waits for backend_connected
    "conversation.say",  # docteur-core.js: the Docteur's lines
    "conversation.interrupt",  # docteur-core.js: Escape cuts his speech
    "conversation.mic",  # robot-rpc.js and docteur-core.js: the microphone, muted by default
    "language.set",  # robot-rpc.js: the chosen language (one reconnection)
]

# Methods the game page never calls: settings, memory, camera, tools, accessories, personalities, voices, the
# language read (language.set answers with the same fields), and the conversation history (the children's
# transcripts).
NOT_IN_THE_FORK = [
    "conversation.history",
    "language.get",
    "backend.config",
    "speech.config",
    "gestures.set_enabled",
    "gestures.set_level",
    "profile_tools.get",
    "profile_tools.save",
    "profile_tools.reset",
    "memory.list",
    "memory.forget",
    "memory.clear",
    "memory.set_enabled",
    "vision.get",
    "vision.set",
    "tool_spaces.list",
    "tool_spaces.add",
    "tool_spaces.remove",
    "personalities.list",
    "personalities.all",
    "personalities.load",
    "personalities.avatar",
    "personalities.apply",
    "personalities.save",
    "personalities.delete",
    "personalities.set_default",
    "voices.list",
    "voices.current",
    "voices.apply",
    "voices.save",
    "rfid.status",
    "rfid.link_tag",
    "rfid.erase",
    "rfid.open_add_on_store",
]


@pytest.fixture(autouse=True)
def _quiet(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(RfidController, "start", lambda self: None)
    monkeypatch.setattr(LocalStream, "get_current_voice", lambda self: "Aiden")


def _app(tmp_path: Path) -> tuple[FastAPI, LocalStream]:
    app = FastAPI()
    robot = SimpleNamespace(media=SimpleNamespace(audio=SimpleNamespace(clear_player=MagicMock()), backend=None))
    stream = LocalStream(MagicMock(), robot, settings_app=app, instance_path=str(tmp_path))
    stream._init_settings_ui_if_needed()
    return app, stream


def _call(app: FastAPI, method: str, params: dict[str, object] | None = None) -> dict[str, Any]:
    with TestClient(app).websocket_connect("/rpc") as ws:
        ws.send_json({"jsonrpc": "2.0", "id": "1", "method": method, "params": params or {}})
        response: dict[str, Any] = ws.receive_json()
        return response


def test_the_fork_is_locked() -> None:
    """The guards below only matter while the fork pins its profile."""
    assert LOCKED_PROFILE == "_reachy_mini_potion_lab_locked_profile"


def test_exactly_what_the_game_uses_is_offered(tmp_path: Path) -> None:
    """/rpc registers the methods of OFFERED and nothing else."""
    _, stream = _app(tmp_path)

    assert stream._rpc is not None
    assert sorted(stream._rpc._methods) == sorted(OFFERED)
    assert not set(OFFERED) & set(NOT_IN_THE_FORK)


@pytest.mark.parametrize("method", NOT_IN_THE_FORK)
def test_what_the_game_never_uses_is_not_offered(tmp_path: Path, method: str) -> None:
    """What the game never uses is not registered: method not found."""
    app, _ = _app(tmp_path)

    error = _call(app, method, {"name": "x", "voice": "x", "enabled": True})["error"]

    assert error["code"] == -32601  # method not found


def test_what_the_game_uses_still_answers(tmp_path: Path) -> None:
    """game.*, conversation.status/say/interrupt/mic and language.set stay."""
    app, stream = _app(tmp_path)

    assert _call(app, "game.config")["result"]["app"] == "potion_lab"
    assert "backend" in _call(app, "conversation.status")["result"]
    assert _call(app, "conversation.mic", {"muted": True})["result"] == {"muted": True}
    for method in (
        "game.emote",
        "game.look",
        "game.stop",
        "game.persona",
        "game.voice",
        "game.action_result",
        "conversation.say",
        "conversation.interrupt",
    ):
        # Registered: without a robot or a session they may refuse, but never as an unknown method.
        assert _call(app, method).get("error", {}).get("code") != -32601, method
    assert _call(app, "language.set", {"language": "en", "scope": "profile"})["result"]["language"] == "en"
    assert stream._rfid_controller is None  # no NFC reader started


def test_no_conversation_history_is_kept(tmp_path: Path) -> None:
    """The final transcripts still reach the page as notifications, but none is kept for later."""
    _, stream = _app(tmp_path)

    stream._dispatch_transcript("user", "a child's answer", True)

    assert list(stream._conversation_history) == []


def test_the_accessory_tool_is_never_offered_to_the_locked_profile(tmp_path: Path) -> None:
    """Even with a reader attached, the model never gets create_accessory_personality."""
    core_tools_mod.set_accessory_personality_tool_available(True)
    try:
        names = core_tools_mod._read_profile_tool_names(tmp_path)
    finally:
        core_tools_mod.set_accessory_personality_tool_available(False)

    assert core_tools_mod.ACCESSORY_PERSONALITY_TOOL_NAME not in names


def test_the_game_tools_come_only_from_voice_play(tmp_path: Path) -> None:
    """The locked profile lists none of the game tools; game.voice adds them in memory."""
    from reachy_mini_potion_lab.game_voice import GAME_VOICE, GAME_VOICE_TOOL_NAMES
    from reachy_mini_potion_lab.profile_toolsets import read_profile_default_tool_names

    assert not set(GAME_VOICE_TOOL_NAMES) & set(read_profile_default_tool_names(LOCKED_PROFILE))
    assert not set(GAME_VOICE_TOOL_NAMES) & set(core_tools_mod._read_profile_tool_names(tmp_path))
    app, _ = _app(tmp_path)
    try:
        assert _call(app, "game.voice", {"enabled": True})["result"]["tools"] == list(GAME_VOICE_TOOL_NAMES)
        assert set(GAME_VOICE_TOOL_NAMES) <= set(core_tools_mod._read_profile_tool_names(tmp_path))
    finally:
        GAME_VOICE.reset()
