import { createContext } from "react";
import { useProfileData } from "./useProfileData";

type HeaderProfile = Pick<ReturnType<typeof useProfileData>, "login" | "name" | "avatarIndex" | "loading">;
export const ProfileContext = createContext<HeaderProfile>({ login: "", name: "", avatarIndex: 0, loading: true });

// The header and sharing controls use the same session request as the board theme.
export const useUserAppearancePreload = useProfileData;
