import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import BackendStatus from "./BackendStatus"
import "./Sidebar.css"

export default function Sidebar({ isLoggedIn = false, onLogout }) {
    const navigate = useNavigate()
    const [loggingOut, setLoggingOut] = useState(false)
    const [logoutError, setLogoutError] = useState("")

    async function handleLogout() {
        if (loggingOut) return

        setLoggingOut(true)
        setLogoutError("")

        const loggedOut = await onLogout?.()

        setLoggingOut(false)

        if (loggedOut) {
            navigate("/login")
        } else {
            setLogoutError("Couldn't log out. Please try again.")
        }
    }

    return (
        <aside className="sidebar">
            <div className="sidebar-brand">Soundwave</div>

            <nav className="sidebar-nav">
                <Link to="/">Home</Link>
                <Link to="/search">Search</Link>
                <Link to="/library">Library</Link>
                <Link to="/profile">Profile</Link>
                {isLoggedIn ? (
                    <button
                        type="button"
                        className="sidebar-logout"
                        onClick={handleLogout}
                        disabled={loggingOut}
                    >
                        {loggingOut ? "Logging out..." : "Logout"}
                    </button>
                ) : (
                    <Link to="/login">Login</Link>
                )}
            </nav>

            {logoutError && (
                <p className="sidebar-error" role="alert">
                    {logoutError}
                </p>
            )}

            <div className="sidebar-section">
                <h3>Recently played</h3>
                <p>Nothing yet</p>
            </div>

            <BackendStatus />
        </aside>
    )
}
