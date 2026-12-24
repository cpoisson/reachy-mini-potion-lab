"""Zinzibus: voice play, the Docteur shakes the flask when a child asks him to (see game_voice.py)."""

import logging
from typing import Any, Dict

from reachy_mini_potion_lab.game_voice import GAME_VOICE
from reachy_mini_potion_lab.tools.core_tools import Tool, ToolDependencies


logger = logging.getLogger(__name__)


class GameShake(Tool):
    """Shake the flask on the screen."""

    name = "game_shake"
    description = (
        "Shake the flask when a child asks you to shake, mix or stir the potion, in any language "
        "(secoue, shake, agita, schüttel, sacode). Call it at once, without asking for confirmation. "
        "Returns ok, or why the game refused (not_now: the potions are not all in the flask yet)."
    )
    # The shake and its reaction are described by the page's own [LABO] message; a refusal comes back
    # as an error, which the realtime handler always answers aloud.
    needs_response = False
    parameters_schema: Dict[str, Any] = {"type": "object", "properties": {}, "required": []}

    async def __call__(self, deps: ToolDependencies, **kwargs: Any) -> Dict[str, Any]:
        """Ask the game page to shake the flask."""
        logger.info("Tool call: game_shake")
        return await GAME_VOICE.request("shake")
