// The app's own login stub: a username kept in localStorage. No password, no server.
// A real app would have a proper session here; this file stands in for it.

const KEY = "myactivity.user";

export function currentUser(): string | null {
  return localStorage.getItem(KEY);
}

export function signIn(username: string): void {
  localStorage.setItem(KEY, username.trim());
}

export function signOut(): void {
  localStorage.removeItem(KEY);
}
