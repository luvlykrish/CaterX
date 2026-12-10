import { useEffect, useState } from "react";
import { getSession, type SessionUser } from "@/lib/auth.functions";

export const SESSION_TOKEN_KEY = "caterx_session_token";
export const SESSION_CHANGED_EVENT = "caterx-session-changed";

export function setSessionToken(token: string) {
  localStorage.setItem(SESSION_TOKEN_KEY, token);
  window.dispatchEvent(new Event(SESSION_CHANGED_EVENT));
}

export function clearSessionToken() {
  localStorage.removeItem(SESSION_TOKEN_KEY);
  window.dispatchEvent(new Event(SESSION_CHANGED_EVENT));
}

export function useSessionUser() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const token = localStorage.getItem(SESSION_TOKEN_KEY);
    getSession({ data: { token } })
      .then((data) => setUser(data))
      .finally(() => setReady(true));
  }, []);
  useEffect(() => {
    const refresh = () => {
      setReady(false);
      const token = localStorage.getItem(SESSION_TOKEN_KEY);
      getSession({ data: { token } })
        .then((data) => setUser(data))
        .finally(() => setReady(true));
    };
    refresh();
    window.addEventListener(SESSION_CHANGED_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(SESSION_CHANGED_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  return { user, ready };
}

export function useIsAdmin(userId: string | undefined) {
  const { user, ready } = useSessionUser();
  return { data: ready && !!userId && user?.id === userId && user.role === "admin", isLoading: !ready };
}
