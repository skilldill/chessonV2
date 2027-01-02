import { useState, useEffect } from "react";
import { API_PREFIX } from "../constants/api";
import { setChessboardThemeToStorage } from "../utils/appearanceStorage";

export const useProfileData = () => {
  const [joined, setJoined] = useState("");
  const [login, setLogin] = useState("");
  const [name, setName] = useState("");
  const [avatarIndex, setAvatarIndex] = useState(0);
  const [chessboardTheme, setChessboardTheme] = useState("default");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let activeRequest: AbortController | undefined;
    const loadProfile = async () => {
      activeRequest?.abort();
      activeRequest = new AbortController();
      const { signal } = activeRequest;
      setLoading(true);
      try {
        const response = await fetch(`${API_PREFIX}/auth/me`, {
          credentials: "include",
          signal,
        });

        const data = await response.json();
        if (signal.aborted) return;

        if (data.success && data.user) {
          setLogin(data.user.login);
          setJoined(data.user.createdAt || "");
          setName(data.user.name || data.user.login);
          setAvatarIndex(parseInt(data.user.avatar || "0"));
          const theme = data.user.appearance?.chessboardTheme || "default";
          setChessboardTheme(theme);
          setChessboardThemeToStorage(theme);
        } else {
          setLogin("");
          setName("");
        }
      } catch (err) {
        if (!signal.aborted) console.error("Error loading profile:", err);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    };

    void loadProfile();
    window.addEventListener("chesson-profile-updated", loadProfile);
    return () => {
      activeRequest?.abort();
      window.removeEventListener("chesson-profile-updated", loadProfile);
    };
  }, []);

  return {
    joined,
    login,
    name,
    avatarIndex,
    chessboardTheme,
    loading,
  };
};
