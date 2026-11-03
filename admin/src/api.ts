export const API_BASE_URL = '/api/api';
export const GAME_BASE_URL = import.meta.env.VITE_ADMIN_GAME_BASE_URL || 'https://game.chesson.me';
const ADMIN_HEADER_VALUE = import.meta.env.VITE_ADMIN_API_KEY || 'local-chesson-admin-secret';

export async function adminRequest<T extends object>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      'x-admin-secret': ADMIN_HEADER_VALUE,
      'Content-Type': 'application/json',
      ...(init?.headers || {})
    }
  });
  if (!(response.headers.get('content-type') || '').includes('application/json')) {
    throw new Error((await response.text()) || 'Non-JSON response from API');
  }
  const payload = await response.json() as T | { success: false; error: string };
  if (!response.ok || ('success' in payload && payload.success === false)) {
    throw new Error('error' in payload ? payload.error : 'Request failed');
  }
  return payload as T;
}
