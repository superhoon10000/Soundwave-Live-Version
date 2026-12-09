import { createFrontendHandler } from "./static/frontend.js";
import pg from "pg";

import { createApp } from "./app.js";
import { createTokenService } from "./auth/token.js";

import {
  createMediaTicketService
} from "./media/media-ticket.js";

import {
  createAuthUserRepository
} from "./data/auth-user.repository.js";

import {
  createCatalogRepository
} from "./data/catalog.repository.js";

import {
  createCatalogService
} from "./catalog/catalog.service.js";

import {
  createCatalogHandler
} from "./catalog/catalog.handler.js";

import {
  createSearchRepository
} from "./data/search.repository.js";

import {
  createTokenRevocationRepository
} from "./data/token-revocation.repository.js";

import {
  createSearchService
} from "./search/search.service.js";

import {
  createSearchHandler
} from "./search/search.handler.js";

import {
  createAccountProfileRepository
} from "./data/account-profile.repository.js";

import {
  createPlaybackEventsRepository
} from "./data/playback-events.repository.js";

import {
  createAccountFeaturesRepository
} from "./data/account-features.repository.js";

import {
  createAccountFeaturesHandler
} from "./account/account-features.js";

const { Pool } = pg;

const port =
Number(process.env.PORT ?? 8080);

const database =
new Pool(process.env.NODE_ENV === "production"
  ? { max: 5, connectionTimeoutMillis: 10000 }
  : {});

database.on("error", () => console.error("Idle PostgreSQL connection failed"));

const tokenService =
createTokenService(
  process.env.JWT_SECRET
);

const mediaTicketService = createMediaTicketService({
  mediaSecret: process.env.MEDIA_TICKET_SECRET,
  loginSecret: process.env.JWT_SECRET,
  lifetimeSeconds: 300,
  secureCookies: process.env.NODE_ENV === "production"
});

const authUserRepository =
createAuthUserRepository(
  database
);

const tokenRevocationRepository =
createTokenRevocationRepository(
  database
);

const catalogRepository =
createCatalogRepository(
  database
);

const searchRepository =
createSearchRepository(
  database
);

const catalogService =
createCatalogService(
  catalogRepository
);

const handleCatalogRequest =
createCatalogHandler(
  catalogService,
  {
    tokenService
  }
);

const searchService =
createSearchService(
  searchRepository
);

const handleSearchRequest =
createSearchHandler(
  searchService
);

const accountProfileRepository =
createAccountProfileRepository(
  database
);

const playbackEventsRepository =
createPlaybackEventsRepository(
  database
);

/*
 * Create the Soundwave application.
 *
 * MEDIA_ROOT optionally specifies the storage directory
 * used to resolve media paths stored in PostgreSQL.
 *
 * If MEDIA_ROOT is not configured, app.js will use
 * its default media directory.
 */
const server =
createApp({
  tokenService,

  tokenRevocationRepository,

  playbackEventsRepository,

  mediaTicketService,

  findUserByUsername:
  authUserRepository.findUserByUsername,

  findProfileByUserId:
  accountProfileRepository.findProfileByUserId,
  updateProfileByUserId:
  accountProfileRepository.updateProfileByUserId,

  findTrackById:
  catalogRepository.findTrackById,

  handleCatalogRequest,

  handleSearchRequest,

  handleAccountFeaturesRequest:
  createAccountFeaturesHandler(
    createAccountFeaturesRepository(database)
  ),

  handleFrontendRequest: process.env.FRONTEND_DIST
    ? createFrontendHandler(process.env.FRONTEND_DIST)
    : undefined,
  mediaRoot: process.env.MEDIA_ROOT
});

server.listen(
  port,
  () => {
    console.log(
      `Soundwave API listening on http://localhost:${port}`
    );
  }
);
