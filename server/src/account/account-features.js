/**
 * Account features:
 *
 *   POST   /auth/register     create an account (no login required)
 *   PATCH  /account/password  change your password
 *   GET    /account/avatar    get your profile picture
 *   PUT    /account/avatar    upload a profile picture (raw image body)
 *   DELETE /account/avatar    remove your profile picture
 *
 * The /account routes must be listed in app.js's isProtectedRoute check,
 * so the logged-in principal has already been verified before this runs.
 */
import { hash_password, verify } from "../auth/hasher.js";
import { UsernameConflictError } from "../data/account-profile.repository.js";

const MAX_JSON_BYTES = 16 * 1024;
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const USERNAME_PATTERN = /^[a-zA-Z0-9_-]{3,32}$/;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

class RequestError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        tooLarge = true;
        chunks.length = 0;
      } else if (!tooLarge) {
        chunks.push(chunk);
      }
    });
    req.once("end", () => {
      if (tooLarge) {
        reject(new RequestError(413, "body_too_large"));
      } else {
        resolve(Buffer.concat(chunks));
      }
    });
    req.once("error", reject);
  });
}

async function readJson(req) {
  const type = req.headers["content-type"] ?? "";
  if (!/^application\/json\b/i.test(type)) {
    throw new RequestError(415, "unsupported_media_type");
  }
  const bytes = await readBody(req, MAX_JSON_BYTES);
  try {
    const body = JSON.parse(bytes.toString("utf8"));
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      throw new Error("not an object");
    }
    return body;
  } catch {
    throw new RequestError(400, "invalid_json");
  }
}

function validPassword(password) {
  return (
    typeof password === "string" &&
    password.length >= MIN_PASSWORD_LENGTH &&
    password.length <= MAX_PASSWORD_LENGTH
  );
}

/*
 * Work out the image type from the file's first bytes rather than
 * trusting the browser's Content-Type header.
 */
function detectImageType(bytes) {
  if (bytes.length >= 8 &&
      bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 12 &&
      bytes.toString("ascii", 0, 4) === "RIFF" &&
      bytes.toString("ascii", 8, 12) === "WEBP") {
    return "image/webp";
  }
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(bytes.toString("ascii", 0, 6))) {
    return "image/gif";
  }
  return null;
}

async function register(req, res, repository) {
  const body = await readJson(req);
  const username = typeof body.username === "string" ? body.username.trim() : "";

  if (!USERNAME_PATTERN.test(username)) {
    throw new RequestError(400, "invalid_username");
  }
  if (!validPassword(body.password)) {
    throw new RequestError(400, "invalid_password");
  }

  try {
    const user = await repository.createUser({
      username,
      passwordHash: await hash_password(body.password)
    });
    sendJson(res, 201, {
      user: { id: String(user.id), username: user.username, role: user.role }
    });
  } catch (error) {
    if (error instanceof UsernameConflictError) {
      throw new RequestError(409, "username_unavailable");
    }
    throw error;
  }
}

async function changePassword(req, res, repository, principal) {
  const body = await readJson(req);

  if (typeof body.currentPassword !== "string" || body.currentPassword === "") {
    throw new RequestError(400, "current_password_required");
  }
  if (!validPassword(body.newPassword)) {
    throw new RequestError(400, "invalid_password");
  }
  if (body.newPassword === body.currentPassword) {
    throw new RequestError(400, "password_unchanged");
  }

  const storedHash = await repository.findPasswordHashByUserId(principal.userId);
  if (!storedHash) {
    throw new RequestError(404, "account_not_found");
  }
  // 400 rather than 401, so the client does not treat it as an expired session.
  if (!(await verify(storedHash, body.currentPassword))) {
    throw new RequestError(400, "incorrect_current_password");
  }

  await repository.updatePasswordHash(
    principal.userId,
    await hash_password(body.newPassword)
  );
  res.writeHead(204, { "Cache-Control": "no-store" });
  res.end();
}

async function getAvatar(res, repository, principal) {
  const avatar = await repository.findAvatarByUserId(principal.userId);
  if (!avatar) {
    sendJson(res, 404, { error: "avatar_not_found" });
    return;
  }
  res.writeHead(200, {
    "Content-Type": avatar.content_type,
    "Content-Length": avatar.image.length,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(avatar.image);
}

async function uploadAvatar(req, res, repository, principal) {
  const type = req.headers["content-type"] ?? "";
  if (!/^image\//i.test(type)) {
    throw new RequestError(415, "unsupported_media_type");
  }

  const bytes = await readBody(req, MAX_AVATAR_BYTES);
  const detectedType = detectImageType(bytes);
  if (!detectedType) {
    throw new RequestError(415, "unsupported_image_type");
  }

  await repository.saveAvatar(principal.userId, detectedType, bytes);
  res.writeHead(204, { "Cache-Control": "no-store" });
  res.end();
}

async function removeAvatar(res, repository, principal) {
  await repository.deleteAvatar(principal.userId);
  res.writeHead(204, { "Cache-Control": "no-store" });
  res.end();
}

/**
 * Returns a handler that answers the routes above and returns true,
 * or returns false for any other request.
 */
export function createAccountFeaturesHandler(repository) {
  return async function handleAccountFeaturesRequest(req, res, principal) {
    const route = `${req.method} ${req.url}`;
    const needsLogin = route !== "POST /auth/register";

    const known = [
      "POST /auth/register",
      "PATCH /account/password",
      "GET /account/avatar",
      "PUT /account/avatar",
      "DELETE /account/avatar"
    ];
    if (!known.includes(route)) {
      return false;
    }

    if (needsLogin && (!principal || typeof principal.userId !== "string")) {
      sendJson(res, 401, { error: "Unauthorized" });
      return true;
    }

    try {
      if (route === "POST /auth/register") await register(req, res, repository);
      if (route === "PATCH /account/password") await changePassword(req, res, repository, principal);
      if (route === "GET /account/avatar") await getAvatar(res, repository, principal);
      if (route === "PUT /account/avatar") await uploadAvatar(req, res, repository, principal);
      if (route === "DELETE /account/avatar") await removeAvatar(res, repository, principal);
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
      } else if (error instanceof RequestError) {
        sendJson(res, error.status, { error: error.code });
      } else {
        console.error("Account request failed:", error);
        sendJson(res, 500, { error: "internal_error" });
      }
    }
    return true;
  };
}
