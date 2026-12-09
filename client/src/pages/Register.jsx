import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import "../styles/login.css";

const USERNAME_PATTERN = /^[a-zA-Z0-9_-]{3,32}$/;

function describeFailure(status, code) {
  if (status === 409) return "That username is already taken.";
  if (code === "invalid_username") {
    return "Username must be 3 to 32 letters, numbers, _ or -.";
  }
  if (code === "invalid_password") {
    return "Password must be 8 to 128 characters.";
  }
  return "Unable to create your account. Please try again.";
}

export default function Register({ setAccessToken }) {
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");

    const trimmedUsername = username.trim();
    if (!USERNAME_PATTERN.test(trimmedUsername)) {
      setError("Username must be 3 to 32 letters, numbers, _ or -.");
      return;
    }
    if (password.length < 8 || password.length > 128) {
      setError("Password must be 8 to 128 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    setIsLoading(true);
    try {
      const registerResponse = await fetch("/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: trimmedUsername, password })
      });

      if (!registerResponse.ok) {
        const body = await registerResponse.json().catch(() => ({}));
        setError(describeFailure(registerResponse.status, body.error));
        return;
      }

      // Log the new user straight in.
      const loginResponse = await fetch("/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: trimmedUsername, password })
      });

      if (!loginResponse.ok) {
        navigate("/login");
        return;
      }

      const loginBody = await loginResponse.json();
      setAccessToken?.(loginBody.accessToken);
      navigate("/profile");
    } catch {
      setError("Unable to contact the server. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <div className="login-brand">SOUNDWAVE</div>

        <div className="login-heading">
          <h1>Create an account</h1>
          <p>Sign up to start listening.</p>
        </div>

        <form className="login-form" onSubmit={handleSubmit} noValidate>
          <div className="login-field">
            <label htmlFor="register-username">Username</label>
            <input
              id="register-username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              disabled={isLoading}
              required
            />
          </div>

          <div className="login-field">
            <label htmlFor="register-password">Password</label>
            <input
              id="register-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={isLoading}
              required
            />
          </div>

          <div className="login-field">
            <label htmlFor="register-confirm-password">Confirm password</label>
            <input
              id="register-confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              disabled={isLoading}
              required
            />
          </div>

          {error && <p className="login-error" role="alert">{error}</p>}

          <button className="login-button" type="submit" disabled={isLoading}>
            {isLoading ? "Creating account..." : "Create account"}
          </button>
        </form>

        <p className="login-footer">
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </section>
    </main>
  );
}
