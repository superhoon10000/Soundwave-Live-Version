import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => {
    cleanup();
    // Keep a saved login from one test leaking into the next.
    window.sessionStorage.clear();
});