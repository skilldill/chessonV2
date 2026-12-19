import { useEffect, useState } from "react";
import { useHistory } from "react-router-dom";
import { API_PREFIX } from "../constants/api";
import { setChessboardThemeToStorage } from "../utils/appearanceStorage";
import { useProfileData } from "./useProfileData";

export function useProfile() {
  const history = useHistory();
  const profile = useProfileData();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!profile.loading && !profile.name) history.replace("/login");
  }, [history, profile.loading, profile.name]);

  async function saveProfile(avatar: number, chessboardTheme: string, name: string) {
    setSaving(true);
    try {
      const response = await fetch(`${API_PREFIX}/auth/profile`, {
        method: "PUT", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name === profile.name ? undefined : name, avatar: String(avatar), appearance: { chessboardTheme } }),
      });
      if (!response.ok || !(await response.json()).success) return false;
      setChessboardThemeToStorage(chessboardTheme);
      window.dispatchEvent(new Event("chesson-profile-updated"));
      return true;
    } catch {
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function logout() {
    setSaving(true);
    try {
      const response = await fetch(`${API_PREFIX}/auth/logout`, { method: "POST", credentials: "include" });
      if (!response.ok) return false;
      window.location.assign("/login");
      return true;
    } catch {
      return false;
    } finally {
      setSaving(false);
    }
  }

  return { ...profile, saving, saveProfile, logout };
}
