import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { slugify } from "./slugify.js";

describe("slugify", () => {
  it("makes a readable identifier", () => {
    assert.equal(slugify("DTF and 3D prints"), "dtf-and-3d-prints");
    assert.equal(slugify("Large format prints"), "large-format-prints");
  });

  it("removes accents, punctuation and extra spaces, and spells out &", () => {
    assert.equal(slugify("  Café   Menus & Flyers!! "), "cafe-menus-and-flyers");
  });

  it("treats names that differ only in case or spacing as the same", () => {
    assert.equal(slugify("Test Banner"), slugify("  test   BANNER "));
  });

  it("returns an empty string when there is nothing usable", () => {
    assert.equal(slugify("!!!"), "");
    assert.equal(slugify(""), "");
    assert.equal(slugify(null), "");
  });

  it("limits the length and never ends with a hyphen", () => {
    assert.equal(slugify("A".repeat(100)).length, 60);
    assert.equal(slugify("ab-".repeat(30)).endsWith("-"), false);
  });
});