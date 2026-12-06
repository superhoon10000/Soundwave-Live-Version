import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";

import { createCatalogHandler } from "../src/catalog/catalog.handler.js";
import { createCatalogService } from "../src/catalog/catalog.service.js";
import { createCatalogRepository } from "../src/data/catalog.repository.js";
import { createSearchHandler } from "../src/search/search.handler.js";
import { createSearchService } from "../src/search/search.service.js";
import { createSearchRepository } from "../src/data/search.repository.js";
import { authorizeRevocableRequest } from "../src/auth/request-authorization.js";

// Synthetic markers only. Never inject real credentials into fault tests.
const diagnostic = Object.assign(
  new Error("SYNTHETIC_SECRET at /private/source/catalog.js\nFORGED_LOG_LINE"),
  {
    stack: "Error: SYNTHETIC_SECRET\n    at C:\\private\\source\\catalog.js:42:1",
    detail: "SYNTHETIC_DATABASE_PASSWORD",
    cause: new Error("SYNTHETIC_TOKEN")
  }
);
const claims = {
  sub: "7", role: "user", jti: "12345678-1234-4123-8123-123456789abc",
  exp: Math.floor(Date.now() / 1000) + 3600
};
const tokenService = { verify_token: () => claims };
const tokenRevocationRepository = { isTokenRevoked: async () => false };
const principal = { userId: "7", role: "user" };
const fixture = {
  track_id: "3001", track_title: "Fixture Track One", duration_ms: 180000,
  album_id: "2001", album_title: "Fixture Album Alpha", artist_id: "1001",
  artist_name: "Fixture Artist One", media_path: "/private/audio.mp3"
};

// Exercise the real repository/service/handler chain with an isolated database
// double. No live database, tokens, or application dependencies are required.
async function startFixture(t, { query, tokens = tokenService,
  revocations = tokenRevocationRepository, bypassGuard = false } = {}) {
  const db = { query };
  const catalog = createCatalogHandler(createCatalogService(createCatalogRepository(db)), {
    tokenService: tokens
  });
  const search = createSearchHandler(createSearchService(createSearchRepository(db)));
  const server = createServer(async (req, res) => {
    let requestPrincipal = null;
    if (req.url.startsWith("/api/library/")) {
      requestPrincipal = bypassGuard ? principal : await authorizeRevocableRequest(req, res, {
        tokenService: tokens, tokenRevocationRepository: revocations, allowedRoles: ["user", "admin"]
      });
      if (!requestPrincipal) return;
    }
    if (await search(req, res)) return;
    if (await catalog(req, res, { principal: requestPrincipal })) return;
    res.writeHead(404).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return async (path, method = "GET") => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method, headers: { Authorization: "Bearer synthetic-fixture-token" }
    });
    return { status: response.status, body: await response.json() };
  };
}

const failures = [
  ["GET", "/api/catalog/tracks", "catalog_unavailable", "Catalog track list request failed"],
  ["GET", "/api/catalog/tracks/3001", "catalog_unavailable", "Catalog track detail request failed"],
  ["GET", "/api/catalog/artists", "catalog_unavailable", "Catalog artist list request failed"],
  ["GET", "/api/catalog/artists/1001", "catalog_unavailable", "Catalog artist detail request failed"],
  ["GET", "/api/catalog/albums", "catalog_unavailable", "Catalog album list request failed"],
  ["GET", "/api/catalog/albums/2001", "catalog_unavailable", "Catalog album detail request failed"],
  ["GET", "/api/library/favorites", "library_unavailable", "Favorites library request failed"],
  ["GET", "/api/library/recently-added", "library_unavailable", "Recently-added library request failed"],
  ["PUT", "/api/library/favorites/3001", "library_unavailable", "Favorites mutation request failed"],
  ["DELETE", "/api/library/favorites/3001", "library_unavailable", "Favorites mutation request failed"],
  ["GET", "/api/search?q=SYNTHETIC_QUERY&type=track", "search_unavailable", "Search request failed"]
];

for (const [method, path, responseError, logMessage] of failures) {
  test(`${method} ${path}: failure logs only the fixed diagnostic`, async t => {
    const logs = t.mock.method(console, "error", () => {});
    const statements = [];
    const request = await startFixture(t, { query: async sql => {
      statements.push(sql);
      throw diagnostic;
    } });
    assert.deepEqual(await request(path, method), { status: 500, body: { error: responseError } });
    assert.equal(statements.length, 1);
    if (method === "GET") {
      assert.match(statements[0], /^\s*SELECT\b/i);
      assert.doesNotMatch(statements[0], /\b(?:INSERT|UPDATE|DELETE|TRUNCATE)\b/i);
    }
    // Compare ALL arguments, not just the first message. This catches raw
    // Error objects, stacks, nested causes, tokens, and user-controlled data.
    assert.deepEqual(logs.mock.calls.map(call => call.arguments), [[logMessage]]);
  });
}

for (const [path, logMessage] of [
  ["/api/library/favorites", "Favorites authentication configuration failed"],
  ["/api/library/recently-added", "Library authentication configuration failed"]
]) {
  test(`${path}: handler authentication configuration failure is sanitized`, async t => {
    const logs = t.mock.method(console, "error", () => {});
    // Bypass only the outer guard to exercise the handler's defensive catch.
    const request = await startFixture(t, { tokens: null, bypassGuard: true,
      query: async () => assert.fail("database must not be called") });
    assert.deepEqual(await request(path), { status: 500, body: { error: "library_unavailable" } });
    assert.deepEqual(logs.mock.calls.map(call => call.arguments), [[logMessage]]);
  });
}

test("protected library: failed revocation lookup stays fail-closed and sanitized", async t => {
  const logs = t.mock.method(console, "error", () => {});
  const request = await startFixture(t, {
    revocations: { isTokenRevoked: async () => { throw diagnostic; } },
    query: async () => assert.fail("catalog database must not be called")
  });
  assert.deepEqual(await request("/api/library/favorites"), {
    status: 503, body: { error: "authentication_unavailable" }
  });
  assert.deepEqual(logs.mock.calls.map(call => call.arguments), [["Request authorization failed"]]);
});

test("catalog success preserves stable track identity and hides media path without error logs", async t => {
  const logs = t.mock.method(console, "error", () => {});
  const request = await startFixture(t, { query: async sql => {
    assert.match(sql, /^\s*SELECT\b/i);
    assert.doesNotMatch(sql, /\b(?:INSERT|UPDATE|DELETE|TRUNCATE)\b/i);
    return { rows: [fixture] };
  } });
  const expected = { id: 3001, title: "Fixture Track One", durationMs: 180000,
    album: { id: 2001, title: "Fixture Album Alpha" },
    artist: { id: 1001, name: "Fixture Artist One" } };
  assert.deepEqual(await request("/api/catalog/tracks"), { status: 200, body: [expected] });
  assert.deepEqual(await request("/api/catalog/tracks/3001"), { status: 200, body: expected });
  assert.deepEqual(logs.mock.calls, []);
});