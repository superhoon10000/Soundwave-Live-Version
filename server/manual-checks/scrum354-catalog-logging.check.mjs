import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { createCatalogRepository } from "../src/data/catalog.repository.js";
import { createCatalogService } from "../src/catalog/catalog.service.js";
import { createCatalogHandler } from "../src/catalog/catalog.handler.js";

// Isolated demonstration: no PostgreSQL connection, secrets, or live mutations.
let fail = true;
const diagnostic = new Error("SYNTHETIC diagnostic; not a real credential");
diagnostic.stack = "Error: SYNTHETIC diagnostic\n    at /synthetic/private/catalog.js:42:1";
const database = {
  async query(sql) {
    assert.match(sql, /^\s*SELECT\b/i);
    assert.doesNotMatch(sql, /\b(?:INSERT|UPDATE|DELETE|TRUNCATE)\b/i);
    if (fail) throw diagnostic;
    return { rows: [{ track_id: "3001", track_title: "Fixture Track One",
      duration_ms: 180000, album_id: "2001", album_title: "Fixture Album Alpha",
      artist_id: "1001", artist_name: "Fixture Artist One", media_path: "/synthetic/private/audio.mp3" }] };
  }
};
const handler = createCatalogHandler(createCatalogService(createCatalogRepository(database)));
const server = createServer(async (req, res) => {
  if (!await handler(req, res)) res.writeHead(404).end();
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
try {
  const url = `http://127.0.0.1:${server.address().port}/api/catalog/tracks`;
  console.log("SCRUM-354 isolated catalog dry-run (synthetic fixture only)");
  console.log("1. Inject a repository failure. Observe application stderr:");
  const failed = await fetch(url);
  const failedBody = await failed.json();
  console.log(`HTTP ${failed.status}: ${JSON.stringify(failedBody)}`);
  assert.equal(failed.status, 500);
  assert.deepEqual(failedBody, { error: "catalog_unavailable" });
  fail = false;
  console.log("2. Restore the fixture. Observe successful catalog response:");
  const recovered = await fetch(url);
  const tracks = await recovered.json();
  console.log(`HTTP ${recovered.status}: ${JSON.stringify(tracks)}`);
  assert.equal(recovered.status, 200);
  assert.deepEqual(tracks, [{ id: 3001, title: "Fixture Track One", durationMs: 180000,
    album: { id: 2001, title: "Fixture Album Alpha" }, artist: { id: 1001, name: "Fixture Artist One" } }]);
  console.log("PASS: sanitized HTTP error and unchanged catalog contract; compare stderr visually or run automated logging tests.");
} finally {
  await new Promise(resolve => server.close(resolve));
}