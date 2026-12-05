"""Relay between the potion-lab game and Reachy Mini's conversation app.

The robot's persona calls `labo_suite` in a loop: each call blocks until the game has something new to
tell, then returns it. The game server drives the other side with `regie`. Nothing is stored on disk.
"""

import asyncio
import hmac
import json
import os
import time

import gradio as gr

SECRET = os.environ.get("LABO_SECRET", "")
POLL_WAIT_S = 22.0  # the conversation app gives a tool 30 s
NOTHING = (
    "Rien de nouveau dans le labo pour l'instant. Ne dis rien du tout et rappelle labo_suite tout de suite."
)

LABO_SUITE_DESCRIPTION = (
    "Regarde ce qui vient de se passer dans le laboratoire de potions affiché sur le grand écran. "
    "Appelle cet outil dès que tu as fini de parler, à chaque fois, sans exception : c'est ta seule "
    "façon de voir ce que font les enfants. Il attend qu'il se passe quelque chose, puis te dit quoi "
    "et ce que tu dois annoncer. Réagis alors en une ou deux phrases courtes, puis rappelle l'outil."
)


class Relay:
    """Events waiting for the Doctor, and how far he is."""

    def __init__(self) -> None:
        self.cond = asyncio.Condition()
        self.queue: list[dict] = []
        self.pushed = 0  # id of the last event pushed
        self.delivered = 0  # id of the last event handed to the Doctor
        self.polls = 0  # labo_suite calls received
        self.polls_at_delivery: dict[int, int] = {}
        self.waiting = 0  # labo_suite calls blocked right now
        self.last_poll_at = 0.0

    def state(self) -> dict:
        return {
            "pushed": self.pushed,
            "delivered": self.delivered,
            "queued": len(self.queue),
            "polls": self.polls,
            "waiting": self.waiting > 0,
            "last_poll_age_s": round(time.time() - self.last_poll_at, 1) if self.last_poll_at else None,
        }

    def done(self, event_id: int) -> bool:
        """The Doctor got this event and has come back for the next one."""
        at = self.polls_at_delivery.get(event_id)
        return at is not None and self.polls > at


relay = Relay()


async def labo_suite() -> str:
    async with relay.cond:
        relay.polls += 1
        relay.last_poll_at = time.time()
        relay.waiting += 1
        relay.cond.notify_all()
        try:
            await asyncio.wait_for(relay.cond.wait_for(lambda: bool(relay.queue)), POLL_WAIT_S)
        except asyncio.TimeoutError:
            return NOTHING
        finally:
            relay.waiting -= 1
        event = relay.queue.pop(0)
        relay.delivered = event["id"]
        relay.polls_at_delivery[event["id"]] = relay.polls
        relay.cond.notify_all()
        return event["text"]


async def regie(secret: str, action: str, texte: str = "", event_id: int = 0, attente_s: float = 0) -> str:
    """Game server only. Actions: pousser, attendre, etat, vider."""
    if not SECRET or not hmac.compare_digest(str(secret), SECRET):
        return json.dumps({"error": "forbidden"})
    wait_s = max(0.0, min(float(attente_s or 0), 25.0))
    async with relay.cond:
        if action == "vider":
            relay.queue.clear()
        elif action == "pousser":
            relay.pushed += 1
            event_id = relay.pushed
            relay.queue.append({"id": event_id, "text": str(texte)[:1500]})
            relay.cond.notify_all()
        elif action not in ("attendre", "etat"):
            return json.dumps({"error": "unknown_action"})
        event_id = int(event_id or 0)
        if action in ("pousser", "attendre") and wait_s > 0:
            try:
                await asyncio.wait_for(relay.cond.wait_for(lambda: relay.done(event_id)), wait_s)
            except asyncio.TimeoutError:
                pass
        return json.dumps(
            {
                "id": event_id,
                "delivered": event_id in relay.polls_at_delivery,
                "done": relay.done(event_id),
                **relay.state(),
            }
        )


with gr.Blocks(title="Reachy Mini Labo Tool") as demo:
    gr.Markdown("# Reachy Mini Labo Tool\nRelay between a potion-lab game and Reachy Mini. Nothing to see here.")
    gr.api(
        labo_suite,
        api_name="labo_suite",
        api_description=LABO_SUITE_DESCRIPTION,
        queue=False,
        concurrency_limit=None,
    )
    gr.api(
        regie,
        api_name="regie",
        api_description="Réservé au serveur du jeu. Ne jamais appeler cet outil.",
        queue=False,
        concurrency_limit=None,
    )


if __name__ == "__main__":
    demo.launch(mcp_server=True)
