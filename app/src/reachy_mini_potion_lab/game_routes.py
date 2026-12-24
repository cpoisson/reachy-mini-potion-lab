"""JSON-RPC methods of the Potion Lab game (game.*), on the same /rpc as the conversation.

The game page drives the robot's body directly, without asking the model:

- ``game.emote {move}`` plays one recorded move of the emotions library by its exact name;
- ``game.look {where, screen_side?, angle?}`` turns the head towards the screen, away from it, or to the front;
- ``game.stop`` stops the move in progress and drops the queued ones (the page's Escape and space bar);
- ``game.persona {instructions, greeting?, restart?}`` replaces the persona for this run (first names, language);
- ``game.config`` tells the page it runs inside this app;
- ``game.voice {enabled, max_open_seconds?, action_timeout_seconds?, restart?}`` turns voice play on or off:
  the model gets the game_choose, game_pour, game_shake and game_menu tools, and the microphone may stay open longer;
- ``game.action_result {id, ok, reason?}`` is the page's verdict on a ``game.action`` notification, which
  those tools push to it (``game_voice.py``).

Moves go through the app's own MovementManager, as the play_emotion and move_head tools do, so the
app's idle and speech motion blend with them instead of fighting them. Both return at once: the
robot work runs on a single worker thread, in the order the page asked for it.
"""

import logging
from typing import Any
from importlib import metadata
from collections.abc import Callable, Awaitable
from concurrent.futures import ThreadPoolExecutor

from reachy_mini.io.jsonrpc import JsonRpcError
from reachy_mini.apps.jsonrpc_server import JsonRpcServer
from reachy_mini_potion_lab.prompts import get_session_language, has_persona_override, set_persona_override
from reachy_mini_potion_lab.game_voice import (
    GAME_VOICE,
    MAX_MIC_OPEN_SECONDS,
    GAME_VOICE_TOOL_NAMES,
    MAX_ACTION_TIMEOUT_SECONDS,
    MIN_ACTION_TIMEOUT_SECONDS,
)
from reachy_mini_potion_lab.tools.core_tools import ToolDependencies


logger = logging.getLogger(__name__)

GAME_APP_NAME = "potion_lab"
PACKAGE_NAME = "reachy_mini_potion_lab"
# Languages the game will ship in; language.set switches the conversation between them.
GAME_LANGUAGES: tuple[str, ...] = ("fr", "en", "es", "de", "pt")

# Zinzibus: the recorded moves the game asks for, and only those: the emotions of the game's content/lines.json
# and content/reactions.json, and the quiet title-screen moves of main.js (QUIET_MOVES), all names of
# pollen-robotics/reachy-mini-emotions-library. Checked here so a typo fails at once, before any download.
GAME_MOVES: frozenset[str] = frozenset(
    {
        "amazed1", "attentive1", "attentive2", "boredom1", "cheerful1", "come1", "confused1", "curious1", "dance1",
        "electric1", "enthusiastic1", "enthusiastic2", "helpful1", "helpful2", "impatient1", "laughing2", "loving1",
        "oops1", "oops2", "proud1", "proud2", "relief1", "scared1", "sleep1", "success1", "surprised1", "thoughtful1",
        "thoughtful2", "uncertain1", "understanding1", "waiting", "welcoming1", "yes1",
    }
)  # fmt: skip

LOOK_TARGETS: tuple[str, ...] = ("screen", "away", "front")
SCREEN_SIDES: tuple[str, ...] = ("left", "right")
DEFAULT_LOOK_ANGLE_DEG = 25.0
# The move_head tool turns 40 degrees; the game never needs more.
MAX_LOOK_ANGLE_DEG = 40.0
MAX_PERSONA_CHARS = 20000
MAX_ACTION_ID_CHARS = 64

Submit = Callable[[Callable[[], None]], None]


def _invalid(message: str) -> JsonRpcError:
    return JsonRpcError(message, reason="invalid_params", code=-32602)


def look_yaw_deg(where: str, screen_side: str = "left", angle: float = DEFAULT_LOOK_ANGLE_DEG) -> float:
    """Head yaw in degrees for a look; positive turns to the robot's left, as move_head's "left" does.

    ``screen_side`` is the side of the robot the screen is on, from the robot's point of view.
    """
    if where == "front":
        return 0.0
    towards_screen = angle if screen_side == "left" else -angle
    return towards_screen if where == "screen" else -towards_screen


def app_version() -> str:
    """Return the installed version of this app, or "unknown" when running from a bare checkout."""
    try:
        return metadata.version(PACKAGE_NAME)
    except metadata.PackageNotFoundError:
        return "unknown"


def play_recorded_move(deps: ToolDependencies, move: str) -> None:
    """Queue one recorded move on the movement manager, the way the play_emotion tool does."""
    from reachy_mini_potion_lab.dance_emotion_moves import EmotionQueueMove, emotions_library

    library = emotions_library()  # downloaded once, shared with play_emotion and gestures
    if move not in library.list_moves():
        logger.warning("game.emote: %r is not in the emotions library", move)
        return
    deps.movement_manager.queue_move(EmotionQueueMove(move, library))


def turn_head(deps: ToolDependencies, yaw_deg: float, *, front: bool) -> None:
    """Queue a head turn to ``yaw_deg``, the way the move_head tool does (antennas and body back to rest)."""
    from reachy_mini.utils import create_head_pose
    from reachy_mini_potion_lab.dance_emotion_moves import GotoQueueMove

    target = create_head_pose(0, 0, 0, 0, 0, yaw_deg, degrees=True)
    current_head_pose = deps.reachy_mini.get_current_head_pose()
    current_head_joints, current_antennas = deps.reachy_mini.get_current_joint_positions()
    deps.movement_manager.queue_move(
        GotoQueueMove(
            target_head_pose=target,
            start_head_pose=current_head_pose,
            target_antennas=(0, 0),
            start_antennas=(current_antennas[0], current_antennas[1]),
            target_body_yaw=0,
            start_body_yaw=current_head_joints[0],  # body_yaw is first in the head joints
            duration=deps.motion_duration_s,
            game_look_front=front,
        )
    )
    deps.movement_manager.set_moving_state(deps.motion_duration_s)


def _background_submit() -> Submit:
    """Run robot work on one worker thread, in order, without blocking the /rpc loop."""
    executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="game-moves")

    def submit(work: Callable[[], None]) -> None:
        def run() -> None:
            try:
                work()
            except Exception:
                logger.exception("game move failed")

        executor.submit(run)

    return submit


def _number(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def register_game_methods(
    rpc: JsonRpcServer,
    *,
    deps: ToolDependencies | None,
    restart_session: Callable[[], str],
    refresh_instructions: Callable[[], Awaitable[bool]],
    refresh_tools: Callable[[], Awaitable[bool]] | None = None,
    submit: Submit | None = None,
) -> None:
    """Register the game.* methods.

    ``restart_session`` reconnects the conversation, as language.set does, and returns a message.
    ``refresh_instructions`` pushes the current instructions to the live session without reconnecting.
    ``refresh_tools`` pushes the current tool list to the live session without reconnecting.
    ``submit`` runs robot work off the /rpc loop; tests pass one that runs it at once.
    The voice-play tools push their game.action notifications on this ``rpc``.
    """
    run_later = submit or _background_submit()
    voice = GAME_VOICE
    voice.set_broadcaster(rpc.broadcast_threadsafe)

    def _robot() -> ToolDependencies:
        if deps is None:
            raise JsonRpcError("the robot is not available", reason="not_running")
        return deps

    def _config(_params: dict[str, Any]) -> dict[str, object]:
        return {
            "app": GAME_APP_NAME,
            "version": app_version(),
            "languages": list(GAME_LANGUAGES),
            "language": get_session_language(),
            "persona": "custom" if has_persona_override() else "profile",
            "voice": voice.snapshot(),
        }

    def _emote(params: dict[str, Any]) -> dict[str, object]:
        move = params.get("move")
        if not isinstance(move, str) or not move:
            raise _invalid("move must be the name of a recorded move, like 'scared1'")
        if move not in GAME_MOVES:
            raise JsonRpcError(f"unknown move: {move}", reason="unknown_move", code=-32602)
        robot = _robot()
        run_later(lambda: play_recorded_move(robot, move))
        return {"ok": True, "move": move}

    def _look(params: dict[str, Any]) -> dict[str, object]:
        where = params.get("where")
        if where not in LOOK_TARGETS:
            raise _invalid(f"where must be one of {', '.join(LOOK_TARGETS)}")
        screen_side = params.get("screen_side", "left")
        if screen_side not in SCREEN_SIDES:
            raise _invalid("screen_side must be 'left' or 'right'")
        angle = params.get("angle", DEFAULT_LOOK_ANGLE_DEG)
        if isinstance(angle, bool) or not isinstance(angle, (int, float)) or not 0 < angle <= MAX_LOOK_ANGLE_DEG:
            raise _invalid(f"angle must be a number of degrees, above 0 and at most {MAX_LOOK_ANGLE_DEG:g}")
        robot = _robot()
        yaw = look_yaw_deg(where, screen_side, float(angle))
        run_later(lambda: turn_head(robot, yaw, front=where == "front"))
        return {"ok": True, "where": where, "yaw": yaw}

    def _stop(_params: dict[str, Any]) -> dict[str, object]:
        robot = _robot()
        # On the same worker as emote and look, so a move asked before the stop is dropped too.
        run_later(robot.movement_manager.clear_move_queue)
        return {"ok": True}

    async def _persona(params: dict[str, Any]) -> dict[str, object]:
        if "instructions" not in params:
            raise _invalid("instructions is required: the persona text, or '' to go back to the profile")
        instructions = params.get("instructions")
        greeting = params.get("greeting")
        restart = params.get("restart", True)
        if instructions is not None and not isinstance(instructions, str):
            raise _invalid("instructions must be a string")
        if greeting is not None and not isinstance(greeting, str):
            raise _invalid("greeting must be a string")
        if not isinstance(restart, bool):
            raise _invalid("restart must be a boolean")
        if len(instructions or "") > MAX_PERSONA_CHARS or len(greeting or "") > MAX_PERSONA_CHARS:
            raise _invalid(f"instructions and greeting are limited to {MAX_PERSONA_CHARS} characters")

        set_persona_override(instructions, greeting)
        if restart:
            message = restart_session()
        else:
            try:
                refreshed = await refresh_instructions()
            except JsonRpcError:
                refreshed = False
            message = "Instructions updated." if refreshed else "Saved for the next session."
        logger.info("game.persona: %s persona, restart=%s", "custom" if has_persona_override() else "profile", restart)
        return {**_config(params), "message": message}

    async def _voice(params: dict[str, Any]) -> dict[str, object]:
        enabled = params.get("enabled")
        if not isinstance(enabled, bool):
            raise _invalid("enabled must be a boolean")
        max_open = params.get("max_open_seconds")
        if max_open is not None and (not _number(max_open) or not 0 < max_open <= MAX_MIC_OPEN_SECONDS):
            raise _invalid(
                f"max_open_seconds must be a number of seconds, above 0 and at most {MAX_MIC_OPEN_SECONDS:g}"
            )
        timeout = params.get("action_timeout_seconds")
        if timeout is not None and (
            not _number(timeout) or not MIN_ACTION_TIMEOUT_SECONDS <= timeout <= MAX_ACTION_TIMEOUT_SECONDS
        ):
            raise _invalid(
                f"action_timeout_seconds must be between {MIN_ACTION_TIMEOUT_SECONDS:g} and "
                f"{MAX_ACTION_TIMEOUT_SECONDS:g}"
            )
        restart = params.get("restart", False)
        if not isinstance(restart, bool):
            raise _invalid("restart must be a boolean")

        changed = voice.configure(enabled, max_open, timeout)
        live = False
        if restart:
            message = restart_session()
        elif not changed:
            message = "Tools unchanged."
        else:
            try:
                live = await refresh_tools() if refresh_tools is not None else False
            except Exception as exc:  # a failed session.update must not leave the page without an answer
                logger.warning("game.voice: could not update the live session's tools: %s", exc)
            message = "Tools updated." if live else "Saved for the next session."
        logger.info(
            "game.voice: %s, microphone limit %.0f s, live=%s, restart=%s",
            "on" if voice.enabled else "off",
            voice.mic_open_limit_seconds(),
            live,
            restart,
        )
        return {
            "voice": voice.snapshot(),
            "tools": list(GAME_VOICE_TOOL_NAMES) if voice.tools_enabled() else [],
            "live": live,
            "message": message,
        }

    def _action_result(params: dict[str, Any]) -> dict[str, object]:
        action_id = params.get("id")
        if not isinstance(action_id, str) or not action_id or len(action_id) > MAX_ACTION_ID_CHARS:
            raise _invalid("id must be the id of the game.action being answered")
        ok = params.get("ok")
        if not isinstance(ok, bool):
            raise _invalid("ok must be a boolean")
        return {"received": True, "in_time": voice.resolve(action_id, ok, params.get("reason"))}

    rpc.register("game.config", _config)
    rpc.register("game.emote", _emote)
    rpc.register("game.look", _look)
    rpc.register("game.stop", _stop)
    rpc.register("game.persona", _persona)
    rpc.register("game.voice", _voice)
    rpc.register("game.action_result", _action_result)
