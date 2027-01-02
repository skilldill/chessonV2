import { API_PREFIX } from "../constants/api";

export type Person = {
  id: string; name: string; login: string; avatar: string; online?: boolean;
  status?: "friend" | "incoming" | "outgoing";
};
export type Kind = "game" | "challenge" | "watch" | "analysis" | "tournament" | "broadcast";
export type Settings = { minutes: number; increment: number; hints: boolean; fen?: string };
export type Invite = { id: string; from: string; kind: Kind; details?: string; createdAt: string };
export type Notice = { id: string; name: string; details: string };
export type Directory = { people: Person[]; invites: Invite[]; online: number };

export async function friendsApi<T>(path = "", body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(API_PREFIX + "/friends" + path, {
    method: body ? "POST" : "GET", credentials: "include", cache: "no-store", signal,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(String(response.status));
  const result = await response.json();
  if (!result.success) throw new Error("unavailable");
  return result;
}

export function inviteFriend(to: string, kind: Kind, target?: string, settings?: Settings) {
  return friendsApi<{ target: string }>("/invites", { to, kind, target, settings });
}

export async function answerInvite(id: string, accept: boolean) {
  const { kind, target } = await friendsApi<{ kind: Kind; target: string }>("/invites/" + id, { accept });
  if (!accept) return;
  const key = encodeURIComponent(target);
  const links: Record<Kind, string> = {
    game: "/game/" + key, watch: "/game/" + key + "?watch=1",
    analysis: "/analyze/" + key, challenge: "/challenge/" + key,
    tournament: "/tournaments/" + key, broadcast: "/tournaments/" + key + "?viewOnly=true",
  };
  return links[kind];
}
