/*
 * Keeps the login token in sessionStorage so a page refresh does not
 * log the user out. sessionStorage belongs to one browser tab and is
 * cleared when that tab closes. The server still checks the token on
 * every request, and SessionStatus logs out a token that has expired
 * or been revoked.
 */
const STORAGE_KEY = "soundwave.accessToken";

export function readStoredAccessToken() {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    // Storage can be unavailable (for example, blocked by browser settings).
    return "";
  }
}

export function storeAccessToken(token) {
  try {
    if (token) {
      window.sessionStorage.setItem(STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Without storage, the login simply lasts until the next refresh.
  }
}
