import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import App from "./App";

vi.mock("./components/PlaybackBar", () => ({
  default: () => <div data-testid="playback">Playback mocked</div>
}));
vi.mock("./components/BackendStatus", () => ({
  default: () => <div data-testid="backend-status">Backend mocked</div>
}));

const STORAGE_KEY = "soundwave.accessToken";

function renderApp(path = "/login") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>
  );
}

function mockServer({ meStatus = 200 } = {}) {
  fetch.mockImplementation(async (url) => {
    if (url === "/auth/login") {
      return {
        ok: true,
        status: 200,
        json: async () => ({ accessToken: "saved-test-token" })
      };
    }
    if (url === "/auth/me") {
      if (meStatus !== 200) return { ok: false, status: meStatus };
      return {
        ok: true,
        status: 200,
        json: async () => ({ user: { id: 42, role: "user" } })
      };
    }
    if (url === "/auth/logout") {
      return { ok: true, status: 204 };
    }
    throw new Error(`Unexpected request: ${url}`);
  });
}

beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe("Login survives a page refresh", () => {
  test("logging in saves the token for this browser tab", async () => {
    mockServer();
    renderApp();

    fireEvent.change(screen.getByLabelText("Username"), {
      target: { value: "test-user" }
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "test-password" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Login" }));

    expect(await screen.findByText("Signed in · User")).toBeTruthy();
    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBe("saved-test-token");
  });

  test("a saved token is restored and checked with the server on load", async () => {
    window.sessionStorage.setItem(STORAGE_KEY, "saved-test-token");
    mockServer();
    renderApp("/");

    expect(await screen.findByText("Signed in · User")).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith(
      "/auth/me",
      expect.objectContaining({
        headers: { Authorization: "Bearer saved-test-token" }
      })
    );
  });

  test("logging out removes the saved token", async () => {
    window.sessionStorage.setItem(STORAGE_KEY, "saved-test-token");
    mockServer();
    renderApp("/");

    expect(await screen.findByText("Signed in · User")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Log out" }));

    await waitFor(() =>
      expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull()
    );
  });

  test("an expired or revoked saved token is discarded", async () => {
    window.sessionStorage.setItem(STORAGE_KEY, "expired-test-token");
    mockServer({ meStatus: 401 });
    renderApp("/");

    await waitFor(() =>
      expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull()
    );
    expect(screen.queryByText("Signed in · User")).toBeNull();
  });
});

describe("Sidebar Login and Logout", () => {
  test("the sidebar shows Logout when logged in, and Login again after logging out", async () => {
    window.sessionStorage.setItem(STORAGE_KEY, "saved-test-token");
    mockServer();
    renderApp("/");

    expect(await screen.findByText("Signed in · User")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Login" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Logout" }));

    expect(await screen.findByRole("link", { name: "Login" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Login" })).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith(
      "/auth/logout",
      expect.objectContaining({ method: "POST" })
    );
    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});
