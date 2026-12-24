"""Zinzibus: voice play, back to the game menu when a child wants to play something else (see game_voice.py)."""

import logging
from typing import Any, Dict

from reachy_mini_potion_lab.game_voice import GAME_VOICE
from reachy_mini_potion_lab.tools.core_tools import Tool, ToolDependencies


logger = logging.getLogger(__name__)


class GameMenu(Tool):
    """Leave the game in progress for the game menu."""

    name = "game_menu"
    description = (
        "Go back to the game menu when a child says they want to play something else, stop this game, "
        "or go back to the menu. If they name the new game, call game_choose afterwards, once the menu is shown. "
        "Call it at once, without asking for confirmation. Returns ok, or why the game refused "
        "(not_now: the menu is already on the screen)."
    )
    # The menu is announced by the page's own [LABO] message; a refusal comes back as an error,
    # which the realtime handler always answers aloud.
    needs_response = False
    parameters_schema: Dict[str, Any] = {"type": "object", "properties": {}, "required": []}

    async def __call__(self, deps: ToolDependencies, **kwargs: Any) -> Dict[str, Any]:
        """Ask the game page to go back to its menu."""
        logger.info("Tool call: game_menu")
        return await GAME_VOICE.request("menu")
