import { useState, useEffect } from 'react';
import { API_PREFIX } from '../constants/api';
import { setChessboardThemeToStorage } from '../utils/appearanceStorage';

export const useProfileData = () => {
  const [joined, setJoined] = useState("");
  const [name, setName] = useState("");
  const [avatarIndex, setAvatarIndex] = useState(0);
  const [chessboardTheme, setChessboardTheme] = useState("default");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadProfile = async () => {
      try {
        const response = await fetch(`${API_PREFIX}/auth/me`, {
          credentials: "include",
        });

        const data = await response.json();

        if (data.success && data.user) {
          setJoined(data.user.createdAt || "");
          setName(data.user.name || data.user.login);
          setAvatarIndex(parseInt(data.user.avatar || "0"));
          const theme = data.user.appearance?.chessboardTheme || "default";
          setChessboardTheme(theme);
          setChessboardThemeToStorage(theme);
        }
      } catch (err) {
        console.error("Error loading profile:", err);
      } finally {
        setLoading(false);
      }
    };

    void loadProfile();
    window.addEventListener("chesson-profile-updated", loadProfile);
    return () => window.removeEventListener("chesson-profile-updated", loadProfile);
  }, []);

  return {
    joined,
    name,
    avatarIndex,
    chessboardTheme,
    loading,
  };
};
