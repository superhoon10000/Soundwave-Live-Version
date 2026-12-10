import { useState } from "react";
import "../styles/profile-editor.css";

function describeFailure(status, code) {
  if (code === "incorrect_current_password") return "Your current password is incorrect.";
  if (code === "password_unchanged") return "Choose a password different from your current one.";
  if (code === "invalid_password") return "New password must be 8 to 128 characters.";
  if (status === 401) return "Your session has expired. Log in again to change your password.";
  return "Unable to change your password. Please try again.";
}

/**
 * Change-password form shown on the Profile page.
 */
export default function ChangePassword({ accessToken }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (newPassword.length < 8 || newPassword.length > 128) {
      setError("New password must be 8 to 128 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The new passwords do not match.");
      return;
    }

    setIsSaving(true);
    try {
      const response = await fetch("/account/password", {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ currentPassword, newPassword }),
        cache: "no-store"
      });

      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        setError(describeFailure(response.status, body.error));
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccess("Password changed. Use your new password next time you log in.");
    } catch {
      setError("Unable to contact the server. Your password was not changed.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="profile-editor" aria-labelledby="change-password-heading">
      <h2 id="change-password-heading">Change password</h2>
      <p className="profile-editor-intro">
        Enter your current password, then choose a new one.
      </p>
      <form onSubmit={handleSubmit} noValidate>
        <div className="profile-editor-field">
          <label htmlFor="current-password">Current password</label>
          <input
            id="current-password"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            disabled={isSaving}
          />
        </div>

        <div className="profile-editor-field">
          <label htmlFor="new-password">New password</label>
          <input
            id="new-password"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            disabled={isSaving}
          />
          <small>At least 8 characters.</small>
        </div>

        <div className="profile-editor-field">
          <label htmlFor="confirm-new-password">Confirm new password</label>
          <input
            id="confirm-new-password"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            disabled={isSaving}
          />
        </div>

        {error && <p className="profile-editor-error" role="alert">{error}</p>}
        {success && <p className="profile-editor-success" role="status">{success}</p>}

        <div className="profile-editor-actions">
          <button
            className="profile-save-button"
            type="submit"
            disabled={isSaving || !currentPassword || !newPassword}
          >
            {isSaving ? "Changing password..." : "Change password"}
          </button>
        </div>
      </form>
    </section>
  );
}
