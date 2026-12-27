import test from "node:test";
import assert from "node:assert/strict";
import { formatStoredWordClearing, fetchSafeWikipediaImage } from "../../functions/lessonStudio/wordClearing.js";

test("WIKI-DUAL-1: Primary Vertex/Gemini imageUrl ALWAYS takes priority over wikiImageUrl", () => {
  const out = formatStoredWordClearing("electricity", {
    imageUrl: "https://storage.googleapis.com/bucket/vocabulary_images/electricity.webp",
    wikiImageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/20/Lightning.jpg",
    ipa: "ɪ.lekˈtrɪs.ə.ti",
    definition: "Energy made by moving electric charge."
  });
  assert.equal(out.imageUrl, "https://storage.googleapis.com/bucket/vocabulary_images/electricity.webp");
  assert.equal(out.primaryImageUrl, "https://storage.googleapis.com/bucket/vocabulary_images/electricity.webp");
  assert.equal(out.wikiImageUrl, "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/20/Lightning.jpg");
  assert.equal(out.imageSource, "ai_studio");
});

test("WIKI-DUAL-2: Falls back seamlessly to $0.00 wikiImageUrl when primary AI imageUrl is absent", () => {
  const out = formatStoredWordClearing("electricity", {
    wikiImageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/20/Lightning.jpg",
    ipa: "ɪ.lekˈtrɪs.ə.ti",
    definition: "Energy made by moving electric charge."
  });
  assert.equal(out.imageUrl, "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/20/Lightning.jpg");
  assert.equal(out.primaryImageUrl, null);
  assert.equal(out.imageSource, "wikipedia");
});

test("WIKI-DUAL-3: Safe Wikipedia helper skips function words, returns real JPG for electricity & upgrades wetlands from diagram to real photo", async () => {
  assert.equal(await fetchSafeWikipediaImage("because"), null);
  assert.equal(await fetchSafeWikipediaImage("the"), null);
  const elec = await fetchSafeWikipediaImage("electricity");
  assert.ok(elec && /\.jpe?g/i.test(elec.wikiImageUrl), "Expected real JPG photo for electricity");
  const wet = await fetchSafeWikipediaImage("wetlands");
  assert.ok(wet && /\.jpe?g/i.test(wet.wikiImageUrl) && !/Coastal_marsh_profile\.png/i.test(wet.wikiImageUrl), "Expected wetlands to upgrade from diagram PNG to real JPG photograph");
});
