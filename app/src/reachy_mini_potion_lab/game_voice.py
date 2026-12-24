"""Voice play: the children speak, the Docteur acts on the game page through four tools.

The game page turns it on with ``game.voice {enabled: true}``. Then:

- the model gets the tools ``game_choose``, ``game_pour``, ``game_shake`` and ``game_menu`` (``tools/``), and
  only then; the space bar still shakes too;
- each call is pushed to the page as a ``game.action {id, type, game?, potion?}`` notification on ``/rpc``;
- the page answers with ``game.action_result {id, ok, reason?}``, and the tool returns that verdict to the
  model; without an answer in time, it says that no game page is listening;
- the microphone may stay open up to ``max_open_seconds`` (30 by default, 120 at most) instead of 30.

Everything here lives in memory for this run only; nothing is written to disk.
"""

import re
import uuid
import asyncio
import logging
import threading
import unicodedata
from typing import Any
from dataclasses import dataclass
from collections.abc import Callable
from concurrent.futures import Future, InvalidStateError


logger = logging.getLogger(__name__)

# The game ids of the game's web/engine/game.js MODES, in the order of their keys 1 to 5.
GAME_IDS: tuple[str, ...] = ("recette", "piege", "memoire", "libre", "invention")
# The potion ids of the game's content/potions.json.
POTION_IDS: tuple[str, ...] = ("bleu", "jaune", "vert", "rouge", "orange", "mauve")
# The owner asked for shaking and leaving a game by voice too (game #106).
GAME_VOICE_TOOL_NAMES: tuple[str, ...] = ("game_choose", "game_pour", "game_shake", "game_menu")
# The game.action types the tools may push to the page; any other is refused before it is sent.
ACTION_TYPES: tuple[str, ...] = ("choose", "pour", "shake", "menu")

DEFAULT_MIC_OPEN_SECONDS = 30.0
# 120 at most, so the privacy notice ("2 minutes at a stretch") holds whatever a page asks for.
MAX_MIC_OPEN_SECONDS = 120.0
DEFAULT_ACTION_TIMEOUT_SECONDS = 1.5
MIN_ACTION_TIMEOUT_SECONDS = 0.2
MAX_ACTION_TIMEOUT_SECONDS = 5.0

NO_PAGE = "no game page is listening"
VOICE_OFF = "voice play is off"

# Colour words a model may still send instead of an id, accents and case removed. The tool's description
# asks the model for the ids; this only catches a slip.
_COLOUR_WORDS: dict[str, str] = {
    **dict.fromkeys(("bleu", "bleue", "blue", "azul", "blau", "blaue"), "bleu"),
    **dict.fromkeys(("jaune", "yellow", "amarillo", "amarilla", "amarelo", "amarela", "gelb", "gelbe"), "jaune"),
    **dict.fromkeys(("vert", "verte", "green", "verde", "grun", "grune", "gruen"), "vert"),
    **dict.fromkeys(("rouge", "red", "rojo", "roja", "vermelho", "vermelha", "rot", "rote"), "rouge"),
    **dict.fromkeys(("orange", "naranja", "laranja"), "orange"),
    **dict.fromkeys(
        ("mauve", "purple", "violet", "violette", "violett", "morado", "morada", "roxo", "roxa", "lila"), "mauve"
    ),
}
_REASON = re.compile(r"[a-z][a-z0-9_]{0,31}")


def _plain(value: object) -> str:
    """Lower case, without accents or surrounding spaces."""
    text = unicodedata.normalize("NFKD", str(value)).encode("ascii", "ignore").decode("ascii")
    return text.strip().lower()


def normalize_game(value: object) -> str | None:
    """Return the game id for an id (accents and case ignored) or its key 1 to 5, else None."""
    if not isinstance(value, (str, int)) or isinstance(value, bool):
        return None
    plain = _plain(value)
    if plain in GAME_IDS:
        return plain
    if plain.isdigit() and 1 <= int(plain) <= len(GAME_IDS):
        return GAME_IDS[int(plain) - 1]
    return None


def normalize_potion(value: object) -> str | None:
    """Return the potion id for an id or a colour word of the five game languages, else None."""
    if not isinstance(value, str):
        return None
    return _COLOUR_WORDS.get(_plain(value))


def clean_reason(value: object) -> str:
    """Keep a short token from the page (``not_now``, ``already_poured``…); anything else becomes ``unknown``.

    The reason goes to the model, so free text from the page never does.
    """
    if isinstance(value, str) and _REASON.fullmatch(value):
        return value
    return "unknown"


@dataclass(frozen=True)
class Verdict:
    """The page's answer to one game.action."""

    ok: bool
    reason: str = ""


Broadcast = Callable[[str, dict[str, Any]], None]


class GameVoice:
    """Voice-play state for this run, shared by game.voice, the four tools and the microphone limit."""

    def __init__(self) -> None:
        """Start with voice play off."""
        self._lock = threading.Lock()
        self._broadcast: Broadcast | None = None
        self._pending: dict[str, Future[Verdict]] = {}
        self.enabled = False
        self.max_open_seconds = DEFAULT_MIC_OPEN_SECONDS
        self.action_timeout_seconds = DEFAULT_ACTION_TIMEOUT_SECONDS

    def reset(self) -> None:
        """Back to the start state (voice play off), keeping the broadcaster."""
        self.configure(False)
        self.action_timeout_seconds = DEFAULT_ACTION_TIMEOUT_SECONDS

    def set_broadcaster(self, broadcast: Broadcast | None) -> None:
        """Where game.action notifications go: the /rpc server's broadcast_threadsafe."""
        self._broadcast = broadcast

    def configure(
        self,
        enabled: bool,
        max_open_seconds: float | None = None,
        action_timeout_seconds: float | None = None,
    ) -> bool:
        """Turn voice play on or off; return whether the tools offered to the model changed.

        Turning it off restores the 30 s microphone limit and refuses the actions still waiting.
        """
        changed = enabled != self.enabled
        self.enabled = enabled
        self.max_open_seconds = (
            float(max_open_seconds) if enabled and max_open_seconds is not None else DEFAULT_MIC_OPEN_SECONDS
        )
        if action_timeout_seconds is not None:
            self.action_timeout_seconds = float(action_timeout_seconds)
        if not enabled:
            with self._lock:
                waiting = list(self._pending.values())
            for future in waiting:
                _settle(future, Verdict(False, "voice_off"))
        return changed

    def tools_enabled(self) -> bool:
        """Whether the model is offered the game tools."""
        return self.enabled

    def mic_open_limit_seconds(self) -> float:
        """How long the microphone may stay open before the app mutes it again."""
        return self.max_open_seconds if self.enabled else DEFAULT_MIC_OPEN_SECONDS

    def snapshot(self) -> dict[str, object]:
        """Return what game.config and game.voice report."""
        return {"enabled": self.enabled, "max_open_seconds": self.mic_open_limit_seconds()}

    async def request(self, action_type: str, **fields: str) -> dict[str, Any]:
        """Push one game.action to the page and wait for its verdict; return the tool's result for the model.

        ``{"result": "ok"}`` when the page did it; ``{"error": "refused: <reason>"}`` when it refused;
        ``{"error": "no game page is listening"}`` when no answer came in time.
        """
        if action_type not in ACTION_TYPES:
            return {"error": "refused: unknown_action"}
        if not self.enabled:
            return {"error": VOICE_OFF}
        broadcast = self._broadcast
        if broadcast is None:
            return {"error": NO_PAGE}
        action_id = uuid.uuid4().hex[:12]
        future: Future[Verdict] = Future()
        with self._lock:
            self._pending[action_id] = future
        try:
            broadcast("game.action", {"id": action_id, "type": action_type, **fields})
            verdict = await asyncio.wait_for(asyncio.wrap_future(future), timeout=self.action_timeout_seconds)
        except asyncio.TimeoutError:
            logger.info("game.action %s (%s): no answer from a game page", action_id, action_type)
            return {"error": NO_PAGE}
        finally:
            with self._lock:
                self._pending.pop(action_id, None)
        logger.info("game.action %s (%s): %s", action_id, action_type, "ok" if verdict.ok else verdict.reason)
        if verdict.ok:
            return {"result": "ok"}
        return {"error": f"refused: {verdict.reason}"}

    def resolve(self, action_id: str, ok: bool, reason: object = None) -> bool:
        """Hand the page's verdict to the waiting tool; return False when nothing waits for it (late, unknown)."""
        with self._lock:
            future = self._pending.get(action_id)
        if future is None:
            return False
        return _settle(future, Verdict(True) if ok else Verdict(False, clean_reason(reason)))


def _settle(future: "Future[Verdict]", verdict: Verdict) -> bool:
    """Set a verdict unless the tool already stopped waiting; first answer wins."""
    try:
        future.set_result(verdict)
    except InvalidStateError:
        return False
    return True


GAME_VOICE = GameVoice()
