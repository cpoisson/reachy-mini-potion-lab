"""Tests for Hugging Face Space and profile-tool management methods."""

import json
from typing import Any
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from reachy_mini.apps.jsonrpc_server import JsonRpcServer
from reachy_mini_potion_lab.config import config
from reachy_mini_potion_lab.tool_spaces import (
    InstalledToolSpace,
    InstalledToolSpaceTool,
    InstalledToolSpacesManifest,
    write_installed_tool_spaces,
)
from reachy_mini_potion_lab.profile_store import write_profile
from reachy_mini_potion_lab.profile_toolsets import (
    get_profile_toolsets_path,
)
from reachy_mini_potion_lab.tool_space_routes import register_tool_space_methods
from reachy_mini_potion_lab.profile_tool_routes import register_profile_tool_methods


SPACE_SLUG = "example/search-tool"
SPACE_ALIAS = "example_search_tool"
TOOL_NAME = f"{SPACE_ALIAS}__search_web"
TIME_SPACE_SLUG = "pollen-robotics/reachy-mini-time-tool"
TIME_SPACE_ALIAS = "pollen_robotics_reachy_mini_time_tool"
TIME_SPACE_TOOL_NAME = f"{TIME_SPACE_ALIAS}__get_time"


def _resolved_space() -> InstalledToolSpace:
    return InstalledToolSpace(
        slug=SPACE_SLUG,
        alias=SPACE_ALIAS,
        mcp_url="https://example-search-tool.hf.space/gradio_api/mcp/",
        private=False,
        tools=[
            InstalledToolSpaceTool(
                local_name=TOOL_NAME,
                client_tool_name=f"{SPACE_ALIAS}__search_tool_search_web",
                remote_name="search_tool_search_web",
                description="Search the web",
                parameters_schema={
                    "type": "object",
                    "properties": {"query": {"type": "string"}},
                    "required": ["query"],
                },
            )
        ],
    )


def _seeded_time_space() -> InstalledToolSpace:
    return InstalledToolSpace(
        slug=TIME_SPACE_SLUG,
        alias=TIME_SPACE_ALIAS,
        mcp_url="https://pollen-robotics-reachy-mini-time-tool.hf.space/gradio_api/mcp/",
        private=False,
        tools=[
            InstalledToolSpaceTool(
                local_name=TIME_SPACE_TOOL_NAME,
                client_tool_name=f"{TIME_SPACE_ALIAS}__reachy_mini_time_tool_get_time",
                remote_name="reachy_mini_time_tool_get_time",
                description="Get the current time",
                parameters_schema={"type": "object", "properties": {}, "required": []},
            )
        ],
    )


def _configure_profiles(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[Path, Path]:
    instance_path = tmp_path / "instance"
    profiles_root = tmp_path / "profiles"
    write_profile("default", profiles_root / "default", "Default profile.", ["dance"])
    write_profile("guide", profiles_root / "guide", "Guide profile.", ["camera"])
    write_installed_tool_spaces(instance_path, InstalledToolSpacesManifest(spaces=[]))
    monkeypatch.setattr(config, "INSTANCE_PATH", instance_path)
    monkeypatch.setattr(config, "PROFILES_DIRECTORY", profiles_root)
    monkeypatch.setattr("reachy_mini_potion_lab.profile_store.DEFAULT_PROFILES_DIRECTORY", profiles_root)
    monkeypatch.setattr(config, "REACHY_MINI_CUSTOM_PROFILE", None)
    monkeypatch.setattr(
        "reachy_mini_potion_lab.tool_spaces.resolve_tool_space_sync",
        lambda slug: _resolved_space(),
    )
    return instance_path, profiles_root


def _rpc_call(client: TestClient, method: str, params: dict[str, object] | None = None) -> dict[str, Any]:
    with client.websocket_connect("/rpc") as websocket:
        websocket.send_json({"jsonrpc": "2.0", "id": "1", "method": method, "params": params or {}})
        response: dict[str, Any] = websocket.receive_json()
        return response


def _mount_rpc(
    instance_path: Path,
    get_loop: MagicMock,
    restart_conversation: AsyncMock,
) -> TestClient:
    app = FastAPI()
    rpc = JsonRpcServer()
    register_tool_space_methods(
        rpc,
        get_loop,
        restart_conversation,
        instance_path=instance_path,
    )
    register_profile_tool_methods(
        rpc,
        get_loop,
        restart_conversation,
        instance_path=instance_path,
    )
    rpc.mount(app)
    return TestClient(app)


def test_upgraded_install_offers_the_core_time_tool_instead_of_the_seeded_space(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Selections saved with the former time Space tool should show the core tool, with nothing unavailable."""
    instance_path, profiles_root = _configure_profiles(tmp_path, monkeypatch)
    write_installed_tool_spaces(
        instance_path,
        InstalledToolSpacesManifest(spaces=[_seeded_time_space()], bundled_space_slugs=[TIME_SPACE_SLUG]),
    )
    # Written raw: saving through the app today would already store the new tool ID.
    (profiles_root / "guide" / "profile.md").write_text(
        f'+++\nschema_version = 1\ndefault_tools = ["camera", "{TIME_SPACE_TOOL_NAME}"]\n+++\n\nGuide profile.\n',
        encoding="utf-8",
    )
    get_profile_toolsets_path(instance_path).write_text(
        json.dumps({"version": 1, "profiles": {"default": ["dance", TIME_SPACE_TOOL_NAME]}}),
        encoding="utf-8",
    )
    client = _mount_rpc(instance_path, MagicMock(return_value=None), AsyncMock())

    for profile, enabled_tools in [("guide", ["camera", "get_time"]), ("default", ["dance", "get_time"])]:
        profile_tools = _rpc_call(client, "profile_tools.get", {"profile": profile})["result"]
        assert profile_tools["enabled_tools"] == enabled_tools
        assert profile_tools["unavailable_enabled_tools"] == []
        assert TIME_SPACE_TOOL_NAME not in {tool["id"] for tool in profile_tools["available_tools"]}
    installed_slugs = {space["slug"] for space in _rpc_call(client, "tool_spaces.list")["result"]["spaces"]}
    assert TIME_SPACE_SLUG not in installed_slugs


def test_locked_mode_exposes_inventory_but_rejects_tool_edits(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Locked variants should keep tool settings visible and make every mutation read-only."""
    instance_path, _ = _configure_profiles(tmp_path, monkeypatch)
    monkeypatch.setattr("reachy_mini_potion_lab.tool_space_routes.LOCKED_PROFILE", "default")
    monkeypatch.setattr("reachy_mini_potion_lab.profile_tool_routes.LOCKED_PROFILE", "default")
    client = _mount_rpc(instance_path, MagicMock(return_value=None), AsyncMock())

    assert _rpc_call(client, "tool_spaces.list")["result"]["editable"] is False
    assert _rpc_call(client, "profile_tools.get", {"profile": "default"})["result"]["editable"] is False
    assert _rpc_call(client, "tool_spaces.add", {"slug": SPACE_SLUG})["error"]["data"]["reason"] == "profile_locked"
    assert _rpc_call(client, "tool_spaces.remove", {"slug": SPACE_SLUG})["error"]["data"]["reason"] == "profile_locked"
    assert (
        _rpc_call(client, "profile_tools.save", {"profile": "default", "enabled_tools": []})["error"]["data"]["reason"]
        == "profile_locked"
    )
    assert (
        _rpc_call(client, "profile_tools.reset", {"profile": "default"})["error"]["data"]["reason"] == "profile_locked"
    )
