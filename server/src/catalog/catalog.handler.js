import {
  authenticateRequest,
  write401Response
} from "../auth/auth.js";

function writeJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8"
  });

  response.end(JSON.stringify(payload));
}

function parsePositiveIntegerId(value) {
  if (
    typeof value !== "string" ||
    !/^[1-9]\d*$/.test(value)
  ) {
    return null;
  }

  const id = Number(value);

  if (!Number.isSafeInteger(id)) {
    return null;
  }

  return id;
}

// SCRUM-354: Log fixed operation labels only. Raw errors may contain
// stack traces, filesystem paths, database diagnostics, or credentials.
export function createCatalogHandler(
  catalogService,
  { tokenService } = {}
) {
  if (
    !catalogService ||
    typeof catalogService.listTracks !== "function"
  ) {
    throw new TypeError(
      "Catalog handler requires a catalog service with listTracks()."
    );
  }

  return async function handleCatalogRequest(
    request,
    response,
    { principal = null } = {}
  ) {
    const mutationMatch =
      /^\/api\/library\/favorites\/([^/?]+)$/.exec(
        request.url
      );

    if (
      mutationMatch &&
      (request.method === "PUT" || request.method === "DELETE")
    ) {
      // The application authorization gate supplies this principal.
      // Never accept a caller-provided user ID.
      if (!principal || !principal.userId) {
        write401Response(response);
        return true;
      }

      const trackId = parsePositiveIntegerId(mutationMatch[1]);

      if (trackId === null) {
        writeJson(response, 400, {
          error: "invalid_track_id"
        });
        return true;
      }

      try {
        if (request.method === "PUT") {
          const result =
            await catalogService.addFavoriteForPrincipal(
              principal.userId,
              trackId
            );

          if (!result.trackExists) {
            writeJson(response, 404, {
              error: "track_not_found"
            });
            return true;
          }
        } else {
          await catalogService.removeFavoriteForPrincipal(
            principal.userId,
            trackId
          );
        }

        response.writeHead(204, {
          "Cache-Control": "no-store"
        });
        response.end();
      } catch {
        console.error("Favorites mutation request failed");

        writeJson(response, 500, {
          error: "library_unavailable"
        });
      }

      return true;
    }

    if (request.method !== "GET") {
      return false;
    }

    if (request.url === "/api/library/favorites") {
      let principal;

      try {
        principal = authenticateRequest(
          request,
          tokenService
        );
      } catch {
        console.error("Favorites authentication configuration failed");

        writeJson(response, 500, {
          error: "library_unavailable"
        });

        return true;
      }

      if (!principal) {
        write401Response(response);
        return true;
      }

      try {
        if (
          typeof catalogService.listFavoritesForPrincipal !==
          "function"
        ) {
          throw new TypeError(
            "Catalog service does not support favorites reads."
          );
        }

        const favorites =
          await catalogService.listFavoritesForPrincipal(
            principal.userId
          );

        writeJson(response, 200, favorites);
        return true;
      } catch {
        console.error("Favorites library request failed");

        writeJson(response, 500, {
          error: "library_unavailable"
        });

        return true;
      }
    }

    if (
      request.url === "/api/catalog/tracks"
    ) {
      try {
        const tracks =
          await catalogService.listTracks();

        writeJson(
          response,
          200,
          tracks
        );

        return true;
      } catch {
        console.error("Catalog track list request failed");

        writeJson(
          response,
          500,
          {
            error: "catalog_unavailable"
          }
        );

        return true;
      }
    }

    const trackDetailMatch =
      request.url.match(
        /^\/api\/catalog\/tracks\/([^/?]+)$/
      );

    if (trackDetailMatch) {
      const trackId =
        parsePositiveIntegerId(
          trackDetailMatch[1]
        );

      if (trackId === null) {
        writeJson(
          response,
          400,
          {
            error: "invalid_track_id"
          }
        );

        return true;
      }

      try {
        if (
          typeof catalogService.getTrackById !==
          "function"
        ) {
          throw new TypeError(
            "Catalog service does not support getTrackById()."
          );
        }

        const track =
          await catalogService.getTrackById(
            trackId
          );

        if (!track) {
          writeJson(
            response,
            404,
            {
              error: "track_not_found"
            }
          );

          return true;
        }

        writeJson(
          response,
          200,
          track
        );

        return true;
      } catch {
        console.error("Catalog track detail request failed");

        writeJson(
          response,
          500,
          {
            error: "catalog_unavailable"
          }
        );

        return true;
      }
    }

    if (
      request.url === "/api/library/recently-added"
    ) {
      let principal;

      try {
        principal =
          authenticateRequest(
            request,
            tokenService
          );
      } catch {
        console.error("Library authentication configuration failed");

        writeJson(
          response,
          500,
          {
            error: "library_unavailable"
          }
        );

        return true;
      }

      if (!principal) {
        write401Response(response);
        return true;
      }

      try {
        if (
          typeof catalogService.listRecentlyAddedTracks !==
          "function"
        ) {
          throw new TypeError(
            "Catalog service does not support listRecentlyAddedTracks()."
          );
        }

        const tracks =
          await catalogService.listRecentlyAddedTracks();

        writeJson(
          response,
          200,
          tracks
        );

        return true;
      } catch {
        console.error("Recently-added library request failed");

        writeJson(
          response,
          500,
          {
            error: "library_unavailable"
          }
        );

        return true;
      }
    }

    if (
      request.url === "/api/catalog/artists"
    ) {
      try {
        if (
          typeof catalogService.listArtists !==
          "function"
        ) {
          throw new TypeError(
            "Catalog service does not support listArtists()."
          );
        }

        const artists =
          await catalogService.listArtists();

        writeJson(
          response,
          200,
          artists
        );

        return true;
      } catch {
        console.error("Catalog artist list request failed");

        writeJson(
          response,
          500,
          {
            error: "catalog_unavailable"
          }
        );

        return true;
      }
    }

    const artistDetailMatch =
      request.url.match(
        /^\/api\/catalog\/artists\/([^/?]+)$/
      );

    if (artistDetailMatch) {
      const artistId =
        parsePositiveIntegerId(
          artistDetailMatch[1]
        );

      if (artistId === null) {
        writeJson(
          response,
          400,
          {
            error: "invalid_artist_id"
          }
        );

        return true;
      }

      try {
        if (
          typeof catalogService.getArtistById !==
          "function"
        ) {
          throw new TypeError(
            "Catalog service does not support getArtistById()."
          );
        }

        const artist =
          await catalogService.getArtistById(
            artistId
          );

        if (!artist) {
          writeJson(
            response,
            404,
            {
              error: "artist_not_found"
            }
          );

          return true;
        }

        writeJson(
          response,
          200,
          artist
        );

        return true;
      } catch {
        console.error("Catalog artist detail request failed");

        writeJson(
          response,
          500,
          {
            error: "catalog_unavailable"
          }
        );

        return true;
      }
    }

    if (
      request.url === "/api/catalog/albums"
    ) {
      try {
        if (
          typeof catalogService.listAlbums !==
          "function"
        ) {
          throw new TypeError(
            "Catalog service does not support listAlbums()."
          );
        }

        const albums =
          await catalogService.listAlbums();

        writeJson(
          response,
          200,
          albums
        );

        return true;
      } catch {
        console.error("Catalog album list request failed");

        writeJson(
          response,
          500,
          {
            error: "catalog_unavailable"
          }
        );

        return true;
      }
    }

    const albumDetailMatch =
      request.url.match(
        /^\/api\/catalog\/albums\/([^/?]+)$/
      );

    if (albumDetailMatch) {
      const albumId =
        parsePositiveIntegerId(
          albumDetailMatch[1]
        );

      if (albumId === null) {
        writeJson(
          response,
          400,
          {
            error: "invalid_album_id"
          }
        );

        return true;
      }

      try {
        if (
          typeof catalogService.getAlbumById !==
          "function"
        ) {
          throw new TypeError(
            "Catalog service does not support getAlbumById()."
          );
        }

        const album =
          await catalogService.getAlbumById(
            albumId
          );

        if (!album) {
          writeJson(
            response,
            404,
            {
              error: "album_not_found"
            }
          );

          return true;
        }

        writeJson(
          response,
          200,
          album
        );

        return true;
      } catch {
        console.error("Catalog album detail request failed");

        writeJson(
          response,
          500,
          {
            error: "catalog_unavailable"
          }
        );

        return true;
      }
    }

    return false;
  };
}