"""The create_accessory_personality tool never changes a personality the user already has."""

from types import SimpleNamespace
from pathlib import Path

import pytest

import reachy_mini_potion_lab.tools.create_accessory_personality as tool_mod
from reachy_mini_potion_lab.config import config


class _Client:
    def __init__(self) -> None:
        self.written: list[str] = []

    def write_tag_in_background(self, code: str) -> None:
        self.written.append(code)


@pytest.fixture
def instance(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Point the app at a writable throwaway instance directory."""
    monkeypatch.setattr(config, "INSTANCE_PATH", tmp_path)
    monkeypatch.setattr(tool_mod, "LOCKED_PROFILE", None)
    return tmp_path


def _deps() -> SimpleNamespace:
    return SimpleNamespace(
        blank_tag_present=True,
        nfc_client=_Client(),
        pending_nfc_write=None,
        recently_written_codes=set(),
    )


async def _call(deps: SimpleNamespace, **kwargs: object) -> dict[str, object]:
    return await tool_mod.CreateAccessoryPersonality()(deps, **kwargs)  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_reusing_a_personality_that_does_not_exist_is_refused(instance: Path) -> None:
    """Nothing to link: the model has to create it instead."""
    deps = _deps()

    result = await _call(deps, name="ghost", reuse_existing=True)

    assert "error" in result
    assert deps.nfc_client.written == []


@pytest.mark.asyncio
async def test_a_locked_robot_creates_nothing(instance: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """LOCKED_PROFILE pins the personality: the model must not add one."""
    monkeypatch.setattr(tool_mod, "LOCKED_PROFILE", "default")
    deps = _deps()

    result = await _call(deps, name="chef", instructions="A French chef.")

    assert "error" in result
    assert not (instance / "user_personalities" / "chef").exists()
