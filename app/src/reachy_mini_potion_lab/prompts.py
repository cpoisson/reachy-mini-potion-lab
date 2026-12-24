"""Resolve active profile prompts, voice and language settings."""

import logging
from pathlib import Path
from dataclasses import replace

from reachy_mini_potion_lab.config import HF_SPEECH_LANGUAGES, config, get_default_voice
from reachy_mini_potion_lab.memory import format_memory_for_prompt
from reachy_mini_potion_lab.profile_store import (
    DEFAULT_PROFILE_NAME,
    ProfileDefinition,
    ProfileFormatError,
    read_profile,
    canonical_profile_name,
    read_packaged_default_profile,
)
from reachy_mini_potion_lab.profile_voices import read_profile_voice


logger = logging.getLogger(__name__)

DEFAULT_GREETING_PROMPT = (
    "Start the conversation now with a brief, spontaneous greeting in character. "
    "Keep it to one sentence, invite the user in naturally, and vary the wording each time."
)


# Zinzibus: instructions and greeting the game page set for this run (game.persona), for the children's
# first names or another language. In memory only: the app starts again from the locked profile.md.
_persona_instructions: str | None = None
_persona_greeting: str | None = None


def set_persona_override(instructions: str | None, greeting: str | None = None) -> None:
    """Replace the active profile's instructions and greeting until the app stops; None restores profile.md."""
    global _persona_instructions, _persona_greeting
    _persona_instructions = (instructions or "").strip() or None
    _persona_greeting = None
    if _persona_instructions is not None:
        _persona_greeting = (greeting or "").strip() or None


def has_persona_override() -> bool:
    """Return whether game.persona replaced the profile's instructions."""
    return _persona_instructions is not None


def _active_profile() -> ProfileDefinition:
    profile = read_profile(config.REACHY_MINI_CUSTOM_PROFILE)
    if _persona_instructions is None:
        return profile
    return replace(profile, instructions=_persona_instructions, greeting=_persona_greeting or profile.greeting)


def get_session_language() -> str:
    """Return the language saved for the active profile, else the one saved for all profiles."""
    profile_name = canonical_profile_name(config.REACHY_MINI_CUSTOM_PROFILE)
    return config.PROFILE_LANGUAGES.get(profile_name, config.REALTIME_TRANSCRIPTION_LANGUAGE)


def get_session_instructions(instance_path: str | Path | None = None) -> str:
    """Return instructions for the active profile with memory context and its language."""
    selected_profile = config.REACHY_MINI_CUSTOM_PROFILE
    profile_name = selected_profile or DEFAULT_PROFILE_NAME
    try:
        profile = _active_profile()
        instructions = profile.instructions.strip()
    except (FileNotFoundError, ProfileFormatError) as exc:
        logger.warning("Failed to load profile %r: %s", profile_name, exc)
        instructions = ""

    if not instructions and selected_profile and selected_profile != DEFAULT_PROFILE_NAME:
        logger.warning("Using bundled default instructions because profile %r is incomplete", selected_profile)
        try:
            instructions = read_packaged_default_profile().instructions.strip()
        except (FileNotFoundError, ProfileFormatError) as exc:
            raise RuntimeError("Default profile has no usable instructions") from exc
    if not instructions:
        raise RuntimeError("Default profile has no usable instructions")

    # The backend forces speech recognition and synthesis to this language, but not the model's replies.
    language = get_session_language()
    if language != "auto":
        language_name = next(
            (choice.name for choice in HF_SPEECH_LANGUAGES if choice.code == language),
            f"the language with ISO 639-1 code {language!r}",
        )
        instructions = (
            f"{instructions}\n\nSpeak only {language_name}, starting with your first greeting, "
            "whatever language these instructions are written in."
        )

    memory_prompt = format_memory_for_prompt(instance_path)
    if memory_prompt:
        return f"{memory_prompt}\n\n{instructions}"
    return instructions


def get_session_voice(default: str | None = None) -> str:
    """Return the active profile's effective voice, or the backend default.

    The instance-local override wins over the voice the profile document
    authors; see :mod:`profile_voices`.
    """
    fallback = get_default_voice() if default is None else default
    try:
        return read_profile_voice(config.REACHY_MINI_CUSTOM_PROFILE, config.INSTANCE_PATH) or fallback
    except (FileNotFoundError, ProfileFormatError, OSError, RuntimeError) as exc:
        logger.warning("Failed to load the active profile voice: %s", exc)
        return fallback


def get_session_greeting_prompt() -> str:
    """Return the active profile greeting prompt or the app default."""
    try:
        return _active_profile().greeting or DEFAULT_GREETING_PROMPT
    except (FileNotFoundError, ProfileFormatError) as exc:
        logger.warning("Failed to load the active profile greeting: %s", exc)
        return DEFAULT_GREETING_PROMPT
