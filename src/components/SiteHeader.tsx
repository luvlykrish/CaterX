import { Link, useRouter } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ChefHat, ClipboardList, Home, LayoutDashboard, LogIn, LogOut, Menu, MessageSquare, Store, User as UserIcon, X } from "lucide-react";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { signOut as mongoSignOut } from "@/lib/auth.functions";
import { Button } from "@/components/ui/button";
import { clearSessionToken, useSessionUser } from "@/hooks/use-session";
import { cn } from "@/lib/utils";
import logo from "@/assets/logo.png";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export function SiteHeader() {
  const { user } = useSessionUser();
  const isAdmin = user?.role === "admin";
  const router = useRouter();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);

  const signOut = async () => {
    await qc.cancelQueries();
    qc.clear();
    await mongoSignOut();
    clearSessionToken();
    setOpen(false);
    router.navigate({ to: "/auth", replace: true });
  };

  const links = [
    { to: "/", label: "Home", icon: Home, show: true },
    { to: "/partners", label: "For Caterers", icon: Store, show: true },
    { to: "/reviews", label: "Reviews", icon: MessageSquare, show: true },
    { to: "/account", label: "My Requests", icon: ClipboardList, show: !!user },
    { to: "/kitchen", label: "Caterer dashboard", icon: ChefHat, show: !!user },
    { to: "/admin", label: "Admin", icon: LayoutDashboard, show: isAdmin },
  ].filter((l) => l.show);

  const cls = "flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";
  const active = { className: "bg-primary/10 !text-primary" };

  return (
    <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
        <Link to="/" className="flex items-center gap-2" onClick={() => setOpen(false)}>
          <motion.img whileHover={{ rotate: -8, scale: 1.08 }} src={logo} alt="CaterX logo" width={40} height={40} className="h-10 w-10" />
          <span className="font-display text-2xl font-bold">Cater<span className="text-gradient-brand">X</span></span>
        </Link>
        <nav className="hidden items-center gap-1 md:flex">
          {links.map((l) => (
            <Link key={l.to} to={l.to} className={cls} activeProps={active} activeOptions={{ exact: l.to === "/" }}>
              <l.icon className="h-4 w-4" />{l.label}
            </Link>
          ))}
        </nav>
        <div className="hidden items-center gap-2 md:flex">
          {user ? (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" className="max-w-[220px]">
                    <UserIcon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{user.email}</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuLabel>
                    <p className="text-sm font-semibold">Profile</p>
                    <p className="mt-1 truncate text-xs font-normal text-muted-foreground">{user.email}</p>
                    <p className="mt-1 text-xs font-normal capitalize text-primary">{user.role} account</p>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void signOut()} className="cursor-pointer text-destructive focus:text-destructive">
                    <LogOut className="h-4 w-4" /> Log out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <Button size="sm" asChild><Link to="/auth"><LogIn className="h-4 w-4" /> Sign in</Link></Button>
          )}
        </div>
        <Button size="icon" variant="ghost" className="md:hidden" aria-label="Menu" onClick={() => setOpen(!open)}>
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </Button>
      </div>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-t bg-background md:hidden">
            <div className="grid gap-1 p-3">
              {links.map((l) => (
                <Link key={l.to} to={l.to} onClick={() => setOpen(false)} className={cn(cls, "rounded-lg py-3")} activeProps={active} activeOptions={{ exact: l.to === "/" }}>
                  <l.icon className="h-4 w-4" />{l.label}
                </Link>
              ))}
              <div className="mt-2 border-t pt-3">
                {user ? (
                  <>
                    <p className="mb-2 truncate px-3 text-xs text-muted-foreground">Signed in as {user.email}</p>
                    <Button variant="outline" className="w-full" onClick={signOut}><LogOut className="h-4 w-4" /> Sign out</Button>
                  </>
                ) : (
                  <Button className="w-full" asChild><Link to="/auth" onClick={() => setOpen(false)}><LogIn className="h-4 w-4" /> Sign in</Link></Button>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
