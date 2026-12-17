"""Pure tests for the card's external image/camera map support.

Mirrors the attribute checks in xiaomi-vac-card.js so a broken editor schema
or a loosened room-id gate cannot ship unnoticed. No JS runtime required.
"""
from __future__ import annotations

import re
from pathlib import Path

import pytest

_ROOT = Path(__file__).resolve().parents[2]
_CARD = _ROOT / "custom_components" / "xiaomi_vac" / "www" / "xiaomi-vac-card.js"
_SRC = _CARD.read_text(encoding="utf-8")

_EXT_ROOM_ID_MAX = 63


def external_rooms_verified(attrs: dict | None) -> bool:
    """Mirror of externalRoomsVerified() in xiaomi-vac-card.js."""
    if not attrs:
        return False
    rooms = attrs.get("rooms")
    shapes = attrs.get("room_shapes")
    size = attrs.get("shape_size")
    if not isinstance(rooms, dict) or not isinstance(shapes, dict):
        return False
    if not isinstance(size, list) or not (len(size) >= 2 and size[0] > 0 and size[1] > 0):
        return False
    ids = list(shapes)
    if not ids:
        return False
    for room_id in ids:
        if not re.fullmatch(r"\d+", str(room_id)):
            return False
        n = int(room_id)
        if n < 1 or n > _EXT_ROOM_ID_MAX:
            return False
        if str(room_id) not in rooms and n not in rooms:
            return False
    return True


def test_card_defines_external_map_helpers() -> None:
    for needle in (
        "externalMapUrl",
        "externalRoomsVerified",
        "_isExternalMap",
        "_refreshExternalMap",
        "_externalMapSVG",
        "_externalMapSlide",
        "pg-ext",
        "Map unavailable",
        "Loading map…",
        "Map failed to load",
    ):
        assert needle in _SRC, f"missing {needle!r} in xiaomi-vac-card.js"


def test_editor_accepts_image_and_camera_map_entities() -> None:
    assert 'filter: [{ domain: "camera" }, { domain: "image" }]' in _SRC
    assert "Map entity (camera or image)" in _SRC


def test_stub_config_considers_image_map_entities() -> None:
    assert 'e.startsWith("image.")' in _SRC


def test_zone_cleaning_gated_off_for_external_maps() -> None:
    assert "!this._isExternalMap()" in _SRC
    assert "External map coordinates are not the metre space" in _SRC


def test_native_vector_api_remains_default_path() -> None:
    assert "xiaomi_vac/map/" in _SRC
    assert 'ent.platform !== "xiaomi_vac"' in _SRC
    assert 'eid.startsWith("image.")' in _SRC


@pytest.mark.parametrize(
    ("attrs", "ok"),
    [
        (None, False),
        ({}, False),
        (
            {
                "rooms": {"1": "Kitchen", "2": "Hall"},
                "room_shapes": {"1": "M0 0h10v10z", "2": "M10 0h10v10z"},
                "shape_size": [100, 80],
            },
            True,
        ),
        (
            {
                "rooms": {"1": "Kitchen"},
                "room_shapes": {"1": "M0 0h10v10z", "99": "M0 0h1v1z"},
                "shape_size": [100, 80],
            },
            False,  # 99 > segment max
        ),
        (
            {
                "rooms": {"kitchen": "Kitchen"},
                "room_shapes": {"kitchen": "M0 0h10v10z"},
                "shape_size": [100, 80],
            },
            False,  # non-numeric id
        ),
        (
            {
                "rooms": {"1": "Kitchen"},
                "room_shapes": {"1": "M0 0h10v10z"},
                "shape_size": [0, 80],
            },
            False,
        ),
        (
            {
                "rooms": {"1": "Kitchen"},
                "room_shapes": {},
                "shape_size": [100, 80],
            },
            False,
        ),
        (
            {
                "rooms": {},
                "room_shapes": {"1": "M0 0h10v10z"},
                "shape_size": [100, 80],
            },
            False,  # shape without a rooms entry
        ),
    ],
)
def test_external_rooms_verified(attrs: dict | None, ok: bool) -> None:
    assert external_rooms_verified(attrs) is ok


def test_js_room_id_max_matches_python() -> None:
    match = re.search(r"const _EXT_ROOM_ID_MAX = (\d+);", _SRC)
    assert match
    assert int(match.group(1)) == _EXT_ROOM_ID_MAX


def test_external_map_uses_entity_picture_not_raw_fetch() -> None:
    """Image bytes come from HA's authenticated entity_picture URL."""
    assert "entity_picture" in _SRC
    assert "externalMapUrl" in _SRC
    assert "/api/image_proxy/" not in _SRC
    assert "/api/camera_proxy/" not in _SRC
