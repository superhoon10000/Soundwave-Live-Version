import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import Sidebar from "./Sidebar";

function renderSidebar(props = {}) {
    return render(
        <MemoryRouter initialEntries={["/library"]}>
            <Sidebar {...props} />
            <Routes>
                <Route path="/library" element={<p>Library page</p>} />
                <Route path="/login" element={<p>Login page</p>} />
            </Routes>
        </MemoryRouter>
    );
}

describe("Sidebar", () => {
    it("renders the Soundwave navigation", () => {
        render(
            <MemoryRouter>
                <Sidebar />
            </MemoryRouter>
        );

        expect(screen.getByText("Soundwave")).toBeInTheDocument();
        expect(screen.getByText("Home")).toBeInTheDocument();
        expect(screen.getByText("Search")).toBeInTheDocument();
        expect(screen.getByText("Library")).toBeInTheDocument();
        expect(screen.getByText("Login")).toBeInTheDocument();
    });

    it("renders the recently played region", () => {
        render(
            <MemoryRouter>
                <Sidebar />
            </MemoryRouter>
        );

        expect(screen.getByText("Recently played")).toBeInTheDocument();
    });

    it("shows Logout instead of Login when the user is logged in", () => {
        renderSidebar({ isLoggedIn: true, onLogout: vi.fn() });

        expect(screen.getByRole("button", { name: "Logout" })).toBeInTheDocument();
        expect(screen.queryByRole("link", { name: "Login" })).toBeNull();
    });

    it("logs out and goes to the login page", async () => {
        const onLogout = vi.fn().mockResolvedValue(true);
        renderSidebar({ isLoggedIn: true, onLogout });

        fireEvent.click(screen.getByRole("button", { name: "Logout" }));

        expect(await screen.findByText("Login page")).toBeInTheDocument();
        expect(onLogout).toHaveBeenCalledTimes(1);
    });

    it("stays on the page and shows an error when logout fails", async () => {
        const onLogout = vi.fn().mockResolvedValue(false);
        renderSidebar({ isLoggedIn: true, onLogout });

        fireEvent.click(screen.getByRole("button", { name: "Logout" }));

        expect(await screen.findByRole("alert")).toHaveTextContent(
            "Couldn't log out. Please try again."
        );
        expect(screen.getByText("Library page")).toBeInTheDocument();
        await waitFor(() =>
            expect(screen.getByRole("button", { name: "Logout" })).not.toBeDisabled()
        );
    });
});
