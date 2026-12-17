/**
 * Executable JS tests for external map helpers and card refresh behaviour.
 * Run: npm install && npm run test:js
 */
import assert from "node:assert/strict";
import { describe, it, before, after, beforeEach, afterEach } from "node:test";
import { Window } from "happy-dom";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CARD = path.resolve(
  __dirname,
  "../../custom_components/xiaomi_vac/www/xiaomi-vac-card.js",
);

let window;
let helpers;

before(async () => {
  window = new Window({ url: "https://homeassistant.local:8123/" });
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.customElements = window.customElements;
  globalThis.Image = window.Image;
  globalThis.DOMParser = window.DOMParser;
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  globalThis.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };

  helpers = await import(pathToFileURL(CARD).href);
});

after(() => {
  window?.close();
});

describe("provider selection", () => {
  it("treats image.* as external", () => {
    assert.equal(helpers.isExternalMapEntity("image.floor_map", "xiaomi_local_vacuum"), true);
  });

  it("keeps xiaomi_vac camera on the native provider", () => {
    assert.equal(helpers.isExternalMapEntity("camera.vac_map", "xiaomi_vac"), false);
  });

  it("treats other-platform cameras as external", () => {
    assert.equal(helpers.isExternalMapEntity("camera.other_map", "other"), true);
  });

  it("ignores non-map domains", () => {
    assert.equal(helpers.isExternalMapEntity("vacuum.bot", "xiaomi_vac"), false);
  });
});

describe("externalMapUrl", () => {
  it("uses entity_picture with a state cache buster", () => {
    const url = helpers.externalMapUrl({
      state: "2026-01-01T00:00:00+00:00",
      attributes: { entity_picture: "/api/image_proxy/image.floor_map?token=abc" },
    });
    assert.match(url, /entity_picture|image_proxy/);
    assert.match(url, /t=2026/);
  });

  it("appends an extra bust token for forced camera refresh", () => {
    const url = helpers.externalMapUrl(
      { state: "idle", attributes: { entity_picture: "/pic.png" } },
      3,
    );
    assert.match(url, /r=3/);
  });

  it("returns null without entity_picture", () => {
    assert.equal(helpers.externalMapUrl({ state: "x", attributes: {} }), null);
  });
});

describe("geometry vs cleaning compatibility", () => {
  const good = {
    rooms: { 1: "Kitchen", 2: "Hall" },
    room_shapes: { 1: "M0 0h10v10z", 2: "M10 0h10v10z" },
    shape_size: [100, 80],
  };

  it("detects drawable geometry", () => {
    assert.equal(helpers.externalRoomsHaveGeometry(good), true);
  });

  it("rejects missing shapes", () => {
    assert.equal(
      helpers.externalRoomsHaveGeometry({ rooms: { 1: "A" }, room_shapes: {}, shape_size: [1, 1] }),
      false,
    );
  });

  it("does not treat geometry as cleaning proof — opt-in defaults stay false", () => {
    assert.equal(helpers.TOGGLE_DEFAULTS.allow_external_room_cleaning, false);
  });
});

describe("identity fingerprint and segment mapping", () => {
  it("changes identity when room geometry changes", () => {
    const a = helpers.externalIdentityKey({
      rooms: { 1: "A" },
      room_shapes: { 1: "M0 0h1v1z" },
      shape_size: [10, 10],
    });
    const b = helpers.externalIdentityKey({
      rooms: { 1: "A" },
      room_shapes: { 1: "M0 0h2v2z" },
      shape_size: [10, 10],
    });
    assert.notEqual(a, b);
  });

  it("keeps identity when only picture-related fields differ", () => {
    const base = {
      rooms: { 1: "A" },
      room_shapes: { 1: "M0 0h1v1z" },
      shape_size: [10, 10],
      entity_picture: "/a.png",
    };
    const a = helpers.externalIdentityKey(base);
    const b = helpers.externalIdentityKey({ ...base, entity_picture: "/b.png" });
    assert.equal(a, b);
  });

  it("maps external ids through room_id_map", () => {
    assert.deepEqual(helpers.mapExternalSegments([1, 2], { 1: 10, 2: 12 }), [10, 12]);
  });

  it("passes ids through when no map is set", () => {
    assert.deepEqual(helpers.mapExternalSegments([3, 4], null), [3, 4]);
  });
});

describe("card rendering and in-place refresh", () => {
  let card;

  function hassStub({ mapState, vacuumState, platform = "xiaomi_local_vacuum" } = {}) {
    const mapId = "image.floor_map";
    const vacId = "vacuum.bot";
    return {
      states: {
        [vacId]: vacuumState || {
          state: "docked",
          attributes: { friendly_name: "Bot", model: "xiaomi.vacuum.c102gl", battery_level: 80 },
        },
        [mapId]: mapState || {
          state: "2026-01-01T00:00:00+00:00",
          attributes: {
            entity_picture: "/api/image_proxy/image.floor_map?token=t",
            rooms: { 1: "Kitchen" },
            room_shapes: { 1: "M0 0h20v20z" },
            shape_size: [40, 30],
          },
        },
      },
      entities: {
        [vacId]: { platform: "xiaomi_vac", device_id: "d1" },
        [mapId]: { platform, device_id: "d2" },
      },
      callService() {},
      callApi: async () => ({ maps: [] }),
    };
  }

  function mount(config, hass) {
    card = new helpers.XiaomiVacCard();
    card.setConfig(config);
    card.hass = hass;
    document.body.appendChild(card);
    return card;
  }

  afterEach(() => {
    card?.remove();
    card = null;
  });

  it("renders an external map slide without calling the vector API", async () => {
    let apiCalls = 0;
    const hass = hassStub();
    hass.callApi = async () => {
      apiCalls += 1;
      return { maps: [] };
    };
    mount({
      vacuum: "vacuum.bot",
      map: "image.floor_map",
      show_vacuum_page: true,
      show_map: true,
    }, hass);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(apiCalls, 0);
    assert.ok(card.querySelector(".pg-ext"));
    assert.ok(card.querySelector("image.ext-map"));
    assert.ok(card.querySelector(".pg-img"), "vacuum illustration page remains");
  });

  it("updates the picture href in place and keeps the vacuum page DOM", async () => {
    const hass = hassStub();
    mount({
      vacuum: "vacuum.bot",
      map: "image.floor_map",
      show_vacuum_page: true,
      allow_external_room_cleaning: true,
    }, hass);
    await new Promise((r) => setTimeout(r, 20));

    const vacPage = card.querySelector(".pg-img");
    const img = card.querySelector("image.ext-map");
    assert.ok(vacPage && img);
    const href1 = img.getAttribute("href");

    // Select a room, then refresh picture-only.
    card._sel.add(1);
    card._extIdentityKey = helpers.externalIdentityKey(hass.states["image.floor_map"].attributes);
    card._extMapKey = "old";
    const next = hassStub({
      mapState: {
        state: "2026-01-01T00:01:00+00:00",
        attributes: {
          entity_picture: "/api/image_proxy/image.floor_map?token=t2",
          rooms: { 1: "Kitchen" },
          room_shapes: { 1: "M0 0h20v20z" },
          shape_size: [40, 30],
        },
      },
    });
    card.hass = next;
    card._refreshExternalMap(false);
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(card.querySelector(".pg-img"), vacPage, "vacuum page node reused");
    const img2 = card.querySelector("image.ext-map");
    assert.notEqual(img2.getAttribute("href"), href1);
    assert.ok(card._sel.has(1), "selection preserved across picture-only refresh");
  });

  it("clears selection when room geometry changes", async () => {
    const hass = hassStub();
    mount({
      vacuum: "vacuum.bot",
      map: "image.floor_map",
      allow_external_room_cleaning: true,
    }, hass);
    await new Promise((r) => setTimeout(r, 20));
    card._extIdentityKey = helpers.externalIdentityKey(hass.states["image.floor_map"].attributes);
    card._extMapKey = "same-picture";
    card._sel.add(1);

    const next = hassStub({
      mapState: {
        state: "2026-01-01T00:02:00+00:00",
        attributes: {
          entity_picture: "/api/image_proxy/image.floor_map?token=t",
          rooms: { 1: "Kitchen", 2: "Hall" },
          room_shapes: { 1: "M0 0h20v20z", 2: "M20 0h20v20z" },
          shape_size: [40, 30],
        },
      },
    });
    card.hass = next;
    card._refreshExternalMap(false);
    assert.equal(card._sel.size, 0);
  });

  it("does not enable external cleaning without the opt-in flag", async () => {
    mount({ vacuum: "vacuum.bot", map: "image.floor_map" }, hassStub());
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(card._externalCanClean(), false);
    assert.equal(card.querySelectorAll(".ext-rm").length, 0);
    assert.ok(card.querySelector(".ext-outline"));
  });

  it("enables selectable rooms when allow_external_room_cleaning is set", async () => {
    mount({
      vacuum: "vacuum.bot",
      map: "image.floor_map",
      allow_external_room_cleaning: true,
    }, hassStub());
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(card._externalCanClean(), true);
    assert.ok(card.querySelector(".ext-rm"));
  });

  it("native map path still uses the vector API", async () => {
    let apiCalls = 0;
    const hass = {
      states: {
        "vacuum.bot": {
          state: "docked",
          attributes: { friendly_name: "Bot", model: "ijai.vacuum.v19", battery_level: 50 },
        },
        "camera.bot_map": { state: "idle", attributes: { entity_picture: "/cam" } },
      },
      entities: {
        "vacuum.bot": { platform: "xiaomi_vac", config_entry_id: "entry1" },
        "camera.bot_map": { platform: "xiaomi_vac", config_entry_id: "entry1" },
      },
      callService() {},
      callApi: async () => {
        apiCalls += 1;
        return {
          maps: [
            {
              active: true,
              rooms: [{ id: 10, name: "Kitchen", cx: 1, cy: 1, bbox: [0, 0, 2, 2] }],
              room_chains: [{ id: 10, rings: [[[0, 0], [2, 0], [2, 2], [0, 2]]] }],
              bounds: { minX: 0, minY: 0 },
              resolution: 0.05,
            },
          ],
        };
      },
    };
    mount({ vacuum: "vacuum.bot", map: "camera.bot_map" }, hass);
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(apiCalls >= 1);
    assert.equal(card.querySelector(".pg-ext"), null);
    assert.ok(card.querySelector(".pg-map svg"));
  });
});
