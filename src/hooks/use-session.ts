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
  const [sessionError, setSessionError] = useState(false);
  useEffect(() => {
    let active = true;
    let requestId = 0;
    const refresh = () => {
      const currentRequest = ++requestId;
      setReady(false);
      setSessionError(false);
      const token = localStorage.getItem(SESSION_TOKEN_KEY);
      getSession({ data: { token } })
        .then((data) => { if (active && currentRequest === requestId) setUser(data); })
        .catch((error: unknown) => {
          if (active && currentRequest === requestId) {
            console.error("Could not verify session", error);
            setUser(null);
            setSessionError(true);
          }
        })
        .finally(() => { if (active && currentRequest === requestId) setReady(true); });
    };
    refresh();
    window.addEventListener(SESSION_CHANGED_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      active = false;
      window.removeEventListener(SESSION_CHANGED_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  return { user, ready, sessionError };
}

export function useIsAdmin(userId: string | undefined) {
  const { user, ready } = useSessionUser();
  return { data: ready && !!userId && user?.id === userId && user.role === "admin", isLoading: !ready };
}
