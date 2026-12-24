"""Tests for the game.* JSON-RPC methods of the Potion Lab app (no robot needed)."""

import re
import json
from typing import Any
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock
from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from reachy_mini.apps.jsonrpc_server import JsonRpcServer
import reachy_mini_potion_lab.prompts as prompts_mod
import reachy_mini_potion_lab.game_routes as game_mod
from reachy_mini_potion_lab.config import config
from reachy_mini_potion_lab.game_routes import GAME_MOVES, look_yaw_deg, register_game_methods
from reachy_mini_potion_lab.tools.core_tools import ToolDependencies
from reachy_mini_potion_lab.dance_emotion_moves import GotoQueueMove


GAME_EMOTIONS_JSON = (
    Path(__file__).parents[1] / "src" / "reachy_mini_potion_lab" / "static" / "content" / "emotions.json"
)


def _deps() -> ToolDependencies:
    reachy_mini = MagicMock()
    reachy_mini.get_current_joint_positions.return_value = ([0.05, 0, 0, 0, 0, 0, 0], (0.1, 0.2))
    return ToolDependencies(reachy_mini=reachy_mini, movement_manager=MagicMock())


class _Game:
    """A /rpc server with only the game methods, robot work run at once."""

    def __init__(self, deps: ToolDependencies | None = None, refreshed: bool = True) -> None:
        self.deps = deps
        self.restarts: list[str] = []
        self.refresh = AsyncMock(return_value=refreshed)
        app = FastAPI()
        rpc = JsonRpcServer()
        register_game_methods(
            rpc,
            deps=deps,
            restart_session=self._restart,
            refresh_instructions=self.refresh,
            submit=lambda work: work(),
        )
        rpc.mount(app)
        self.client = TestClient(app)

    def _restart(self) -> str:
        self.restarts.append("restart")
        return "Reconnecting."

    def call(self, method: str, params: dict[str, object] | None = None) -> dict[str, Any]:
        with self.client.websocket_connect("/rpc") as websocket:
            websocket.send_json({"jsonrpc": "2.0", "id": "1", "method": method, "params": params or {}})
            response: dict[str, Any] = websocket.receive_json()
            return response


@pytest.fixture(autouse=True)
def _no_persona_override() -> Any:
    prompts_mod.set_persona_override(None)
    yield
    prompts_mod.set_persona_override(None)


# ── game.config ──────────────────────────────────────────────────────────


def test_config_tells_the_page_it_runs_in_the_app(monkeypatch: pytest.MonkeyPatch) -> None:
    """The page recognises the app and learns the languages it can switch to."""
    monkeypatch.setattr(config, "REALTIME_TRANSCRIPTION_LANGUAGE", "fr")
    monkeypatch.setattr(config, "PROFILE_LANGUAGES", {})

    result = _Game().call("game.config")["result"]

    assert result["app"] == "potion_lab"
    assert isinstance(result["version"], str) and result["version"]
    assert result["languages"] == ["fr", "en", "es", "de", "pt"]
    assert result["language"] == "fr"
    assert result["persona"] == "profile"


# ── game.emote ───────────────────────────────────────────────────────────


def test_emote_queues_the_named_recorded_move(monkeypatch: pytest.MonkeyPatch) -> None:
    """A known name is played by that exact name through the movement manager."""
    library = MagicMock()
    library.list_moves.return_value = ["scared1", "dance1"]
    monkeypatch.setattr("reachy_mini_potion_lab.dance_emotion_moves.emotions_library", lambda: library)
    game = _Game(_deps())

    assert game.call("game.emote", {"move": "scared1"})["result"] == {"ok": True, "move": "scared1"}

    queued = game.deps.movement_manager.queue_move.call_args.args[0]  # type: ignore[union-attr]
    assert queued.emotion_name == "scared1"
    library.get.assert_called_once_with("scared1")


@pytest.mark.parametrize("params", [{}, {"move": ""}, {"move": 3}, {"move": None}])
def test_emote_rejects_a_missing_move(params: dict[str, object]) -> None:
    """Without a name nothing moves and the page gets invalid_params."""
    game = _Game(_deps())

    error = game.call("game.emote", params)["error"]

    assert error["code"] == -32602
    assert error["data"]["reason"] == "invalid_params"
    game.deps.movement_manager.queue_move.assert_not_called()  # type: ignore[union-attr]


@pytest.mark.parametrize("move", ["scared", "Scared1", "happy", "dance4", "scared1 "])
def test_emote_rejects_an_unknown_move(move: str) -> None:
    """Names are exact: an intent or a typo is an error, never a random move."""
    game = _Game(_deps())

    error = game.call("game.emote", {"move": move})["error"]

    assert error["data"]["reason"] == "unknown_move"
    game.deps.movement_manager.queue_move.assert_not_called()  # type: ignore[union-attr]


def test_emote_skips_a_move_missing_from_the_library(monkeypatch: pytest.MonkeyPatch) -> None:
    """A move the downloaded library lacks is logged, not queued."""
    library = MagicMock()
    library.list_moves.return_value = ["dance1"]
    monkeypatch.setattr("reachy_mini_potion_lab.dance_emotion_moves.emotions_library", lambda: library)
    game = _Game(_deps())

    assert game.call("game.emote", {"move": "scared1"})["result"]["ok"] is True
    game.deps.movement_manager.queue_move.assert_not_called()  # type: ignore[union-attr]


def test_emote_without_robot_reports_not_running() -> None:
    """Headless (no tool deps): a clear error instead of a crash."""
    assert _Game(None).call("game.emote", {"move": "scared1"})["error"]["data"]["reason"] == "not_running"


def _strings(value: Any) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, list):
        for item in value:
            yield from _strings(item)
    elif isinstance(value, dict):
        for item in value.values():
            yield from _strings(item)


def test_known_moves_are_the_ones_the_game_uses() -> None:
    """GAME_MOVES is every move the synced game asks for: its lines, its reactions, its title-screen gestures."""
    if not GAME_EMOTIONS_JSON.is_file():
        pytest.skip("the game's content has not been synced into static/ yet")
    static = GAME_EMOTIONS_JSON.parents[1]
    library = set(json.loads(GAME_EMOTIONS_JSON.read_text(encoding="utf-8"))["moves"])
    used: set[str] = set()
    for name in ("lines.json", "reactions.json"):
        used |= library & set(_strings(json.loads((static / "content" / name).read_text(encoding="utf-8"))))
    for script in [*static.glob("*.js"), *static.glob("*/*.js")]:
        text = script.read_text(encoding="utf-8")
        used |= {move for move in library if re.search(rf"['\"`]{re.escape(move)}['\"`]", text)}
    assert used == GAME_MOVES
    assert GAME_MOVES <= library


# ── game.look ────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "where, screen_side, angle, expected",
    [
        ("screen", "left", 25, 25),
        ("away", "left", 25, -25),
        ("screen", "right", 25, -25),
        ("away", "right", 25, 25),
        ("front", "left", 25, 0),
        ("front", "right", 40, 0),
        ("screen", "left", 40, 40),
    ],
)
def test_look_maps_to_a_head_yaw(where: str, screen_side: str, angle: float, expected: float) -> None:
    """Positive yaw is the robot's left, as move_head's "left"; the screen side flips the sign."""
    assert look_yaw_deg(where, screen_side, angle) == expected


def test_look_defaults_to_screen_on_the_left_at_25_degrees() -> None:
    """Without screen_side or angle: screen on the robot's left, a 25 degree turn."""
    game = _Game(_deps())

    result = game.call("game.look", {"where": "screen"})["result"]

    assert result == {"ok": True, "where": "screen", "yaw": 25.0}
    queued = game.deps.movement_manager.queue_move.call_args.args[0]  # type: ignore[union-attr]
    assert isinstance(queued, GotoQueueMove)
    assert queued.game_look_front is False
    assert queued.start_body_yaw == 0.05
    assert queued.target_antennas == (0, 0)
    game.deps.movement_manager.set_moving_state.assert_called_once_with(game.deps.motion_duration_s)  # type: ignore[union-attr]


def test_front_look_marks_the_move_as_facing_players() -> None:
    """Finishing a front look lets the game follow faces again."""
    deps = _deps()
    _Game(deps).call("game.look", {"where": "front"})
    assert deps.movement_manager.queue_move.call_args.args[0].game_look_front is True


def test_look_turns_the_head_by_the_requested_yaw(monkeypatch: pytest.MonkeyPatch) -> None:
    """The target pose gets the computed yaw, in degrees."""
    poses: list[tuple[Any, ...]] = []
    monkeypatch.setattr(
        "reachy_mini.utils.create_head_pose", lambda *args, **kwargs: poses.append(args) or MagicMock()
    )
    game = _Game(_deps())

    game.call("game.look", {"where": "away", "screen_side": "right", "angle": 30})

    assert poses == [(0, 0, 0, 0, 0, 30.0)]


@pytest.mark.parametrize(
    "params",
    [
        {},
        {"where": "left"},
        {"where": "screen", "screen_side": "up"},
        {"where": "screen", "angle": 0},
        {"where": "screen", "angle": -10},
        {"where": "screen", "angle": 41},
        {"where": "screen", "angle": "25"},
        {"where": "screen", "angle": True},
    ],
)
def test_look_rejects_bad_params(params: dict[str, object]) -> None:
    """Bad arguments never move the head."""
    game = _Game(_deps())

    error = game.call("game.look", params)["error"]

    assert error["data"]["reason"] == "invalid_params"
    game.deps.movement_manager.queue_move.assert_not_called()  # type: ignore[union-attr]


def test_look_reports_robot_failures_without_raising(monkeypatch: pytest.MonkeyPatch) -> None:
    """A robot read failing on the worker is logged; the page already has its answer."""
    deps = _deps()
    deps.reachy_mini.get_current_head_pose.side_effect = RuntimeError("boom")
    app = FastAPI()
    rpc = JsonRpcServer()
    ran: list[bool] = []

    def submit(work: Any) -> None:
        with pytest.raises(RuntimeError):
            work()
        ran.append(True)

    register_game_methods(rpc, deps=deps, restart_session=lambda: "", refresh_instructions=AsyncMock(), submit=submit)
    rpc.mount(app)
    with TestClient(app).websocket_connect("/rpc") as websocket:
        websocket.send_json({"jsonrpc": "2.0", "id": "1", "method": "game.look", "params": {"where": "front"}})
        assert websocket.receive_json()["result"]["ok"] is True
    assert ran == [True]


# ── game.stop ────────────────────────────────────────────────────────────


def test_stop_clears_the_moves_after_those_already_asked() -> None:
    """The page cuts the gestures and head turns in progress or waiting, in the order it asked."""
    deps = _deps()
    work: list[Any] = []
    app = FastAPI()
    rpc = JsonRpcServer()
    register_game_methods(
        rpc, deps=deps, restart_session=lambda: "", refresh_instructions=AsyncMock(), submit=work.append
    )
    rpc.mount(app)
    with TestClient(app).websocket_connect("/rpc") as websocket:
        for i, (method, params) in enumerate([("game.look", {"where": "screen"}), ("game.stop", {})]):
            websocket.send_json({"jsonrpc": "2.0", "id": str(i), "method": method, "params": params})
            assert websocket.receive_json()["result"]["ok"] is True

    deps.movement_manager.clear_move_queue.assert_not_called()  # type: ignore[attr-defined]
    for run in work:
        run()
    deps.movement_manager.queue_move.assert_called_once()  # type: ignore[attr-defined]
    deps.movement_manager.clear_move_queue.assert_called_once_with()  # type: ignore[attr-defined]


def test_stop_without_robot_reports_not_running() -> None:
    """Without the robot there is nothing to stop; the page ignores the error."""
    error = _Game().call("game.stop")["error"]

    assert error["data"]["reason"] == "not_running"


# ── game.persona ─────────────────────────────────────────────────────────


def test_persona_replaces_instructions_and_greeting_then_restarts(monkeypatch: pytest.MonkeyPatch) -> None:
    """The new text is what the next session gets, with the language line still appended."""
    monkeypatch.setattr(config, "REALTIME_TRANSCRIPTION_LANGUAGE", "en")
    monkeypatch.setattr(config, "PROFILE_LANGUAGES", {})
    game = _Game(_deps())

    result = game.call("game.persona", {"instructions": "You are Doctor Zinzibus.", "greeting": "Say hello."})[
        "result"
    ]

    assert result["persona"] == "custom"
    assert game.restarts == ["restart"]
    instructions = prompts_mod.get_session_instructions()
    assert instructions.startswith("You are Doctor Zinzibus.")
    assert "Speak only English" in instructions
    assert prompts_mod.get_session_greeting_prompt() == "Say hello."


def test_persona_keeps_the_profile_greeting_when_none_is_given() -> None:
    """Only the instructions change; the locked profile's greeting stays."""
    profile_greeting = prompts_mod.get_session_greeting_prompt()

    _Game(_deps()).call("game.persona", {"instructions": "Nouvelles consignes."})

    assert prompts_mod.get_session_greeting_prompt() == profile_greeting


def test_persona_empty_instructions_go_back_to_the_profile() -> None:
    """An empty string restores profile.md."""
    profile_instructions = prompts_mod.get_session_instructions()
    game = _Game(_deps())
    game.call("game.persona", {"instructions": "Autre chose."})

    result = game.call("game.persona", {"instructions": ""})["result"]

    assert result["persona"] == "profile"
    assert prompts_mod.get_session_instructions() == profile_instructions


def test_persona_without_restart_updates_the_live_session() -> None:
    """restart: false pushes the instructions without reconnecting."""
    game = _Game(_deps())

    result = game.call("game.persona", {"instructions": "Consignes.", "restart": False})["result"]

    assert game.restarts == []
    game.refresh.assert_awaited_once()
    assert result["message"] == "Instructions updated."


@pytest.mark.parametrize(
    "params",
    [
        {},
        {"instructions": 3},
        {"instructions": "x", "greeting": 3},
        {"instructions": "x", "restart": "yes"},
        {"instructions": "x" * 20001},
    ],
)
def test_persona_rejects_bad_params(params: dict[str, object]) -> None:
    """Nothing changes on bad arguments."""
    game = _Game(_deps())

    error = game.call("game.persona", params)["error"]

    assert error["data"]["reason"] == "invalid_params"
    assert game.restarts == []
    assert not prompts_mod.has_persona_override()


def test_game_methods_are_registered_by_the_console() -> None:
    """LocalStream mounts game.* on its /rpc next to the conversation methods."""
    from types import SimpleNamespace

    from reachy_mini_potion_lab.console import LocalStream

    app = FastAPI()
    robot = SimpleNamespace(media=SimpleNamespace(audio=None, backend=None))
    LocalStream(MagicMock(), robot, settings_app=app)._init_settings_ui_if_needed()

    with TestClient(app).websocket_connect("/rpc") as websocket:
        websocket.send_json({"jsonrpc": "2.0", "id": "1", "method": "game.config"})
        assert websocket.receive_json()["result"]["app"] == game_mod.GAME_APP_NAME


def test_static_folder_is_also_served_at_the_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """The game page keeps its absolute paths: /main.js, /styles/..., /content/...; /static and /rpc still work."""
    from types import SimpleNamespace

    import reachy_mini_potion_lab.console as console_mod

    static = tmp_path / "static"
    (static / "styles").mkdir(parents=True)
    (static / "content").mkdir()
    (static / "index.html").write_text("<p>game</p>")
    (static / "main.js").write_text("export {};")
    (static / "styles" / "lab.css").write_text("body {}")
    (static / "content" / "emotions.json").write_text('{"moves": []}')
    monkeypatch.setattr(console_mod, "__file__", str(tmp_path / "console.py"))

    app = FastAPI()
    robot = SimpleNamespace(media=SimpleNamespace(audio=None, backend=None))
    console_mod.LocalStream(MagicMock(), robot, settings_app=app)._init_settings_ui_if_needed()
    client = TestClient(app)

    assert client.get("/").text == "<p>game</p>"
    assert client.get("/main.js").text == "export {};"
    assert client.get("/styles/lab.css").status_code == 200
    assert client.get("/content/emotions.json").json() == {"moves": []}
    assert client.get("/static/main.js").status_code == 200
    assert client.get("/api/config").status_code == 404
    with client.websocket_connect("/rpc") as websocket:
        websocket.send_json({"jsonrpc": "2.0", "id": "1", "method": "game.config"})
        assert websocket.receive_json()["result"]["app"] == "potion_lab"
