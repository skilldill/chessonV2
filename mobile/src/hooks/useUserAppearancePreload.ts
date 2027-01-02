import { createContext } from "react";
import { useProfileData } from "./useProfileData";

type HeaderProfile = Pick<ReturnType<typeof useProfileData>, "login" | "name" | "avatarIndex" | "loading" | "isGuest">;
export const ProfileContext = createContext<HeaderProfile>({ login: "", name: "", avatarIndex: 0, loading: true, isGuest: false });

// The header and sharing controls use the same session request as the board theme.
export const useUserAppearancePreload = useProfileData;
