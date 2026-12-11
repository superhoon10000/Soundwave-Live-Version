import {
  useCallback,
  useEffect,
  useState
} from "react";

import {
  readStoredAccessToken,
  storeAccessToken
} from "./session-storage";

import {
  Routes,
  Route
} from "react-router-dom";

import Sidebar from "./components/Sidebar";
import SessionStatus from "./components/SessionStatus";
import PlaybackBar from "./components/PlaybackBar";

import {
  createQueue,
  selectQueueTrack,
  getCurrentQueueTrack,
  getNextQueueTrack,
  getPreviousQueueTrack
} from "./playback/queue.js";

import Home from "./pages/Home";
import Search from "./pages/Search";
import Library from "./pages/Library";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Profile from "./pages/Profile";
import CatalogDebug from "./pages/CatalogDebug";
import Artists from "./pages/Artists";
import ArtistDetail from "./pages/ArtistDetail";
import Albums from "./pages/Albums";
import AlbumDetail from "./pages/AlbumDetail";

import "./App.css";

export default function App() {
  const [
    {
      accessToken,
      loginViewEpoch
    },
    setSession
  ] = useState(() => ({
    // Restore the login saved before a page refresh, if any.
    accessToken: readStoredAccessToken(),
    loginViewEpoch: 0
  }));

  // Save the token on login; remove it on logout or expiry.
  useEffect(() => {
    storeAccessToken(accessToken);
  }, [accessToken]);

  const setAccessToken = useCallback((token) => {
    setSession((current) => ({
      ...current,
      accessToken: token
    }));
  }, []);

  // An older session cannot invalidate a newer login.
  const handleSessionInvalidated = useCallback((token) => {
    setSession((current) =>
      current.accessToken === token
        ? {
            accessToken: "",
            loginViewEpoch: current.loginViewEpoch + 1
          }
        : current
    );
  }, []);

  /*
   * Allison Yu — SCRUM-362:
   * A shared revision tells mounted Favorites consumers to re-read
   * their state after a successful mutation. The API is authoritative.
   */
  const [favoritesVersion, setFavoritesVersion] = useState(0);

  const handleFavoritesChanged = useCallback(() => {
    setFavoritesVersion((current) => current + 1);
  }, []);

  /* SCRUM-323: Keep the selected track and queue stable across routes. */
  const [queue, setQueue] = useState(() => createQueue());

  // Initialize playback using the ordered track list
  // from which the user selected a song.
  const handleSelectTrack = useCallback((trackId, trackIds = []) => {
    if (!Number.isInteger(trackId) || trackId <= 0) {
      return;
    }

    const queueTrackIds = trackIds.includes(trackId)
      ? trackIds
      : [trackId];

    setQueue(createQueue(queueTrackIds, trackId));
  }, []);

  const handleNextTrack = useCallback(() => {
    setQueue((current) => {
      const next = getNextQueueTrack(current);
      return next === null
        ? current
        : selectQueueTrack(current, next);
    });
  }, []);

  const handlePreviousTrack = useCallback(() => {
    setQueue((current) => {
      const previous = getPreviousQueueTrack(current);
      return previous === null
        ? current
        : selectQueueTrack(current, previous);
    });
  }, []);

  const selectedTrackId = getCurrentQueueTrack(queue);
  const canGoNext = getNextQueueTrack(queue) !== null;
  const canGoPrevious = getPreviousQueueTrack(queue) !== null;

  return (
    <div className="app-shell">
      <Sidebar />

      <main className="page-content">
        <SessionStatus
          accessToken={accessToken}
          onSessionInvalidated={handleSessionInvalidated}
        />

        <Routes>
          <Route path="/" element={<Home />} />

          <Route
            path="/search"
            element={<Search onSelectTrack={handleSelectTrack} />}
          />

          <Route
            path="/library"
            element={
              <Library
                accessToken={accessToken}
                onSelectTrack={handleSelectTrack}
                favoritesVersion={favoritesVersion}
                onFavoritesChanged={handleFavoritesChanged}
              />
            }
          />

          <Route
            path="/login"
            element={
              <Login
                key={loginViewEpoch}
                setAccessToken={setAccessToken}
              />
            }
          />

          <Route
            path="/register"
            element={<Register setAccessToken={setAccessToken} />}
          />
          <Route
            path="/profile"
            element={<Profile accessToken={accessToken} />}
          />

          <Route path="/artists" element={<Artists />} />
          <Route path="/artists/:id" element={<ArtistDetail />} />
          <Route path="/albums" element={<Albums />} />

          <Route
            path="/albums/:id"
            element={
              <AlbumDetail
                onSelectTrack={handleSelectTrack}
                accessToken={accessToken}
                favoritesVersion={favoritesVersion}
                onFavoritesChanged={handleFavoritesChanged}
              />
            }
          />

          <Route
            path="/catalog-debug"
            element={<CatalogDebug />}
          />
        </Routes>
      </main>

      <PlaybackBar
        enableFavoriteControl
        trackId={selectedTrackId}
        onNextTrack={handleNextTrack}
        onPreviousTrack={handlePreviousTrack}
        canGoNext={canGoNext}
        canGoPrevious={canGoPrevious}
        accessToken={accessToken}
        onSessionInvalidated={handleSessionInvalidated}
        favoritesVersion={favoritesVersion}
        onFavoritesChanged={handleFavoritesChanged}
      />
    </div>
  );
}