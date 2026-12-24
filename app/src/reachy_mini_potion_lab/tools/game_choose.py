"""Zinzibus: voice play, the Docteur starts the game a child asks for (see game_voice.py)."""

import logging
from typing import Any, Dict

from reachy_mini_potion_lab.game_voice import GAME_IDS, GAME_VOICE, normalize_game
from reachy_mini_potion_lab.tools.core_tools import Tool, ToolDependencies


logger = logging.getLogger(__name__)


class GameChoose(Tool):
    """Start one of the five potion games on the screen."""

    name = "game_choose"
    description = (
        "Start a potion game on the screen when a child asks for one, by its name or number. "
        "recette or 1: the recipe (recipe, receta, Rezept, receita). "
        "piege or 2: the trap (trap, trampa, Falle, armadilha). "
        "memoire or 3: memory (memory, memoria, Gedächtnis, memória). "
        "libre or 4: free play (free, libre, frei, livre). "
        "invention or 5: the invented potion (invent, inventar, erfinden). "
        "Call it at once, without asking for confirmation. Returns ok, or why the game refused."
    )
    # A started game is announced by the page's own [LABO] message; a refusal comes back as an error,
    # which the realtime handler always answers aloud.
    needs_response = False
    parameters_schema = {
        "type": "object",
        "properties": {
            "game": {
                "type": "string",
                "enum": [*GAME_IDS, "1", "2", "3", "4", "5"],
                "description": "The game id, or its number 1 to 5.",
            },
        },
        "required": ["game"],
    }

    async def __call__(self, deps: ToolDependencies, **kwargs: Any) -> Dict[str, Any]:
        """Ask the game page to start the game."""
        game = normalize_game(kwargs.get("game"))
        if game is None:
            return {"error": f"game must be one of {', '.join(GAME_IDS)}, or 1 to 5"}
        logger.info("Tool call: game_choose game=%s", game)
        return await GAME_VOICE.request("choose", game=game)
