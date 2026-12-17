"""Pure tests for the card's external image/camera map support.

Static checks against xiaomi-vac-card.js. Executable JS coverage lives in
tests/js/ (node --test). No JS runtime required here.
"""
from __future__ import annotations

import re
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]
_CARD = _ROOT / "custom_components" / "xiaomi_vac" / "www" / "xiaomi-vac-card.js"
_SRC = _CARD.read_text(encoding="utf-8")


def test_card_defines_external_map_helpers() -> None:
    for needle in (
        "externalMapUrl",
        "externalRoomsHaveGeometry",
        "externalIdentityKey",
        "isExternalMapEntity",
        "mapExternalSegments",
        "_isExternalMap",
        "_refreshExternalMap",
        "_patchExternalMapStatus",
        "_probeImageSize",
        "allow_external_room_cleaning",
        "pg-ext",
        "Map unavailable",
        "Loading map…",
        "Map failed to load",
    ):
        assert needle in _SRC, f"missing {needle!r} in xiaomi-vac-card.js"


def test_editor_accepts_image_and_camera_map_entities() -> None:
    assert 'filter: [{ domain: "camera" }, { domain: "image" }]' in _SRC
    assert "Map entity (camera or image)" in _SRC
    assert "Allow room cleaning from external map" in _SRC


def test_external_room_cleaning_defaults_off() -> None:
    assert re.search(
        r"allow_external_room_cleaning:\s*false",
        _SRC,
    )


def test_in_place_refresh_helpers_present() -> None:
    assert "_patchExternalMapStatus" in _SRC
    assert "_patchExternalMapOverlays" in _SRC
    assert "_rebuild()" in _SRC  # still used for first paint / structure
    # Picture updates must not always rebuild the carousel.
    assert "Prefer in-place DOM patches" in _SRC


def test_selection_cleared_only_on_identity_change() -> None:
    assert "Clear selection only when room identity" in _SRC
    assert "externalIdentityKey" in _SRC


def test_camera_periodic_refresh() -> None:
    assert 'eid.startsWith("camera.") ? 10000' in _SRC
    assert "forcePicture" in _SRC or "force = !!(this._config.map" in _SRC


def test_aspect_ratio_preserved_on_external_image() -> None:
    # External map <image> uses meet; native room-fill rasters may still use none.
    assert 'class="ext-map"' in _SRC
    assert re.search(
        r'class="ext-map"[^>]*preserveAspectRatio="xMidYMid meet"',
        _SRC,
    )
    assert not re.search(
        r'class="ext-map"[^>]*preserveAspectRatio="none"',
        _SRC,
    )


def test_html_image_element_probe() -> None:
    assert "new Image()" in _SRC
    assert "naturalWidth" in _SRC


def test_native_vector_api_remains_default_path() -> None:
    assert "xiaomi_vac/map/" in _SRC
    assert 'platform !== "xiaomi_vac"' in _SRC
    assert 'eid.startsWith("image.")' in _SRC


def test_external_map_uses_entity_picture_not_raw_fetch() -> None:
    assert "entity_picture" in _SRC
    assert "externalMapUrl" in _SRC
    assert "/api/image_proxy/" not in _SRC
    assert "/api/camera_proxy/" not in _SRC


def test_helpers_are_exported_for_js_tests() -> None:
    assert "export {" in _SRC
    assert "externalRoomsHaveGeometry" in _SRC.split("export {")[1]
