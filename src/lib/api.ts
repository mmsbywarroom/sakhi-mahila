/** Base URL for the Node API (e.g. http://localhost:3001 or https://api.example.com). */
export function apiBaseUrl(): string {
  const u = import.meta.env.VITE_API_URL as string | undefined;
  if (!u?.trim()) {
    throw new Error("VITE_API_URL is not set");
  }
  return u.replace(/\/$/, "");
}

/** Shared secret; must match server API_BEARER_TOKEN when set. */
export function apiBearerToken(): string {
  return (import.meta.env.VITE_API_BEARER_TOKEN as string | undefined) ?? "";
}

export function authHeadersJson(): HeadersInit {
  return {
    Authorization: `Bearer ${apiBearerToken()}`,
    "Content-Type": "application/json",
  };
}

export function authUrl(action: string): string {
  return `${apiBaseUrl()}/auth?action=${encodeURIComponent(action)}`;
}

export function uploadUrl(): string {
  return `${apiBaseUrl()}/upload`;
}
