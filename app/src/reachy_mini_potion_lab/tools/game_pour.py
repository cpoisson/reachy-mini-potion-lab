"""Zinzibus: voice play, the Docteur pours the potion a child names (see game_voice.py)."""

import logging
from typing import Any, Dict

from reachy_mini_potion_lab.game_voice import GAME_VOICE, POTION_IDS, normalize_potion
from reachy_mini_potion_lab.tools.core_tools import Tool, ToolDependencies


logger = logging.getLogger(__name__)


class GamePour(Tool):
    """Pour one potion into the flask."""

    name = "game_pour"
    description = (
        "Pour one potion into the flask when a child names a colour. Map the colour word, in any language, "
        "to its id: blue/bleu/azul/blau -> bleu; yellow/jaune/amarillo/amarelo/gelb -> jaune; "
        "green/vert/verde/grün -> vert; red/rouge/rojo/vermelho/rot -> rouge; orange/naranja/laranja -> orange; "
        "purple/violet/mauve/morado/roxo/lila -> mauve. One potion per call, one colour at a time: if the child names several, pour "
        "the first only, then ask for the next once it is in the flask. Call it at once, without asking for confirmation. "
        "Returns ok, or why the game refused."
    )
    # A pour is described by the page's own [LABO] message; a refusal comes back as an error,
    # which the realtime handler always answers aloud.
    needs_response = False
    parameters_schema = {
        "type": "object",
        "properties": {
            "potion": {
                "type": "string",
                "enum": list(POTION_IDS),
                "description": "The potion id.",
            },
        },
        "required": ["potion"],
    }

    async def __call__(self, deps: ToolDependencies, **kwargs: Any) -> Dict[str, Any]:
        """Ask the game page to pour the potion."""
        potion = normalize_potion(kwargs.get("potion"))
        if potion is None:
            return {"error": f"potion must be one of {', '.join(POTION_IDS)}"}
        logger.info("Tool call: game_pour potion=%s", potion)
        return await GAME_VOICE.request("pour", potion=potion)
