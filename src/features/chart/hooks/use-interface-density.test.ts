import { test } from "vitest";
import assert from "node:assert/strict";
import {
  DEFAULT_INTERFACE_DENSITY,
  INTERFACE_DENSITIES,
  INTERFACE_DENSITY_STORAGE_KEY,
  normalizeInterfaceDensity,
} from "./use-interface-density.ts";

test("normalizeInterfaceDensity accepts every supported terminal density", () => {
  assert.deepEqual(INTERFACE_DENSITIES, ["compact", "default", "comfortable"]);
  for (const density of INTERFACE_DENSITIES) {
    assert.equal(normalizeInterfaceDensity(density), density);
  }
});

test("normalizeInterfaceDensity repairs missing, corrupt, and unknown persisted values", () => {
  assert.equal(normalizeInterfaceDensity(undefined), DEFAULT_INTERFACE_DENSITY);
  assert.equal(normalizeInterfaceDensity(null), DEFAULT_INTERFACE_DENSITY);
  assert.equal(normalizeInterfaceDensity("wide"), DEFAULT_INTERFACE_DENSITY);
  assert.equal(normalizeInterfaceDensity({ density: "compact" }), DEFAULT_INTERFACE_DENSITY);
});

test("interface density uses the chart persistence namespace", () => {
  assert.equal(INTERFACE_DENSITY_STORAGE_KEY, "ui.density");
});
