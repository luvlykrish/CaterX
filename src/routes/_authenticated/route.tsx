import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { getSession } from "@/lib/auth.functions";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const token =
      typeof window === "undefined"
        ? null
        : localStorage.getItem("caterx_session_token");
    const user = await getSession({ data: { token } });
    if (!user) throw redirect({ to: "/auth" });
  },
  component: () => <Outlet />,
});
