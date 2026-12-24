"""Tests for personality editing routes."""

from typing import Any
from unittest.mock import MagicMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from reachy_mini.apps.jsonrpc_server import JsonRpcServer
from reachy_mini_potion_lab.personality_routes import (
    build_personality_ops,
    register_personality_methods,
)


def _rpc_call(client: TestClient, method: str, params: dict[str, object] | None = None) -> dict[str, Any]:
    with client.websocket_connect("/rpc") as websocket:
        websocket.send_json({"jsonrpc": "2.0", "id": "1", "method": method, "params": params or {}})
        response: dict[str, Any] = websocket.receive_json()
        return response


def _client() -> TestClient:
    app = FastAPI()
    rpc = JsonRpcServer()
    register_personality_methods(rpc, build_personality_ops(MagicMock(), lambda: None))
    rpc.mount(app)
    return TestClient(app)


def test_profile_load_failure_is_not_returned_as_editable_content() -> None:
    """Missing profile content should produce a proper API error."""
    response = _rpc_call(_client(), "personalities.load", {"name": "missing"})

    assert response["error"]["data"]["reason"] == "profile_unavailable"
    assert "result" not in response
