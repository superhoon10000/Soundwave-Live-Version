import { useEffect, useRef, useState } from "react";
import "../styles/profile-picture.css";

const MAX_BYTES = 2 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

/**
 * Shows the user's profile picture and lets them upload or remove it.
 * The image needs the login token, so it is fetched and shown from a blob URL.
 */
export default function ProfilePicture({ accessToken, username }) {
  const [imageUrl, setImageUrl] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const fileInputRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let objectUrl = "";

    async function loadPicture() {
      try {
        const response = await fetch("/account/avatar", {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: "no-store"
        });
        if (!response?.ok) {
          if (!cancelled) setImageUrl("");
          return;
        }
        const blob = await response.blob();
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setImageUrl(objectUrl);
      } catch {
        if (!cancelled) setImageUrl("");
      }
    }

    loadPicture();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [accessToken, version]);

  async function uploadPicture(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError("");
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError("Choose a PNG, JPEG, WebP or GIF image.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("Choose an image smaller than 2 MB.");
      return;
    }

    setIsBusy(true);
    try {
      const response = await fetch("/account/avatar", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": file.type
        },
        body: file
      });
      if (!response.ok) {
        setError(
          response.status === 413
            ? "Choose an image smaller than 2 MB."
            : "Unable to upload that image. Try a different file."
        );
        return;
      }
      setVersion((current) => current + 1);
    } catch {
      setError("Unable to contact the server. Your picture was not saved.");
    } finally {
      setIsBusy(false);
    }
  }

  async function removePicture() {
    setError("");
    setIsBusy(true);
    try {
      const response = await fetch("/account/avatar", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      if (!response.ok) {
        setError("Unable to remove your picture. Please try again.");
        return;
      }
      setVersion((current) => current + 1);
    } catch {
      setError("Unable to contact the server. Your picture was not removed.");
    } finally {
      setIsBusy(false);
    }
  }

  const initial = (username || "?").charAt(0).toUpperCase();

  return (
    <div className="profile-picture">
      {imageUrl ? (
        <img className="profile-picture-image" src={imageUrl} alt="Your profile picture" />
      ) : (
        <div className="profile-picture-image profile-picture-placeholder" aria-hidden="true">
          {initial}
        </div>
      )}

      <div className="profile-picture-actions">
        <button
          type="button"
          className="profile-save-button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isBusy}
        >
          {isBusy ? "Saving..." : imageUrl ? "Change picture" : "Upload picture"}
        </button>
        {imageUrl && (
          <button
            type="button"
            className="profile-cancel-button"
            onClick={removePicture}
            disabled={isBusy}
          >
            Remove
          </button>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_TYPES.join(",")}
          onChange={uploadPicture}
          hidden
          aria-label="Choose a profile picture"
        />
      </div>

      {error && <p className="profile-editor-error" role="alert">{error}</p>}
    </div>
  );
}
