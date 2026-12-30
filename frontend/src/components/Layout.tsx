import { Suspense, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { BarChart3, FileText, FlaskConical, LayoutDashboard, LogOut, Menu, MessagesSquare, ScanSearch, ShieldCheck, UserCog } from "lucide-react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Sheet } from "@/components/ui/sheet";
import { PageSkeleton } from "@/components/ui/skeleton";
import { usePageTitle } from "@/hooks/usePageTitle";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";

const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/chat", label: "Research Chat", icon: MessagesSquare },
  { to: "/inspector", label: "Retrieval Inspector", icon: ScanSearch },
  { to: "/documents", label: "Documents", icon: FileText },
  { to: "/evaluation", label: "Evaluation", icon: FlaskConical, admin: true },
  { to: "/admin", label: "Admin", icon: ShieldCheck, admin: true },
];

export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid size-8 place-items-center rounded-lg bg-primary-solid text-sm font-bold text-white"><BarChart3 className="size-4" /></div>
      <div className="leading-tight">
        <div className="text-sm font-semibold tracking-wide">FYND RAG</div>
        <div className="text-[11px] text-muted-foreground">Find the Evidence. Trust the Answer.</div>
      </div>
    </div>
  );
}

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  const isAdmin = user?.role === "admin";
  return (
    <>
      <nav aria-label="Main" className="flex flex-col gap-1">
        {NAV.filter((n) => !n.admin || isAdmin).map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === "/"} onClick={onNavigate}
            className={({ isActive }) => cn("flex items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2.5 text-sm transition-colors md:py-2",
              isActive ? "bg-primary/15 text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
            <Icon className="size-4" />{label}
          </NavLink>
        ))}
      </nav>
      {user && (
        <div className="mt-auto border-t border-border pt-4">
          <div className="truncate text-sm font-medium" title={user.email}>{user.name ?? user.email}</div>
          <div className="truncate text-[11px] text-muted-foreground">{user.name ? user.email : isAdmin ? "Administrator" : "Member"}</div>
          <div className="mt-2 flex items-center gap-4">
            <NavLink to="/settings" onClick={onNavigate} className={({ isActive }) => cn("flex items-center gap-2 py-1.5 text-xs hover:text-foreground", isActive ? "text-foreground" : "text-muted-foreground")}>
              <UserCog className="size-3.5" />Account
            </NavLink>
            <button onClick={logout} className="flex items-center gap-2 py-1.5 text-xs text-muted-foreground hover:text-foreground">
              <LogOut className="size-3.5" />Sign out
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function Layout() {
  const { pathname } = useLocation();
  const [menu, setMenu] = useState(false);
  usePageTitle(NAV.find((n) => n.to !== "/" && pathname.startsWith(n.to))?.label ?? (pathname.startsWith("/settings") ? "Account" : "Dashboard"));
  return (
    <div className="flex h-full flex-col md:flex-row">
      <header className="flex shrink-0 items-center justify-between border-b border-border bg-card/40 px-4 py-3 md:hidden">
        <Logo />
        <button aria-label="Open menu" onClick={() => setMenu(true)} className="grid size-10 place-items-center rounded-md hover:bg-muted"><Menu className="size-5" /></button>
      </header>
      <Sheet open={menu} onOpenChange={setMenu} side="left" title="Menu">
        <div className="flex min-h-full flex-col gap-6"><Navigation onNavigate={() => setMenu(false)} /></div>
      </Sheet>
      <aside className="hidden w-60 shrink-0 flex-col gap-6 border-r border-border bg-card/40 p-4 md:flex">
        <Logo />
        <Navigation />
      </aside>
      <main className="scrollbar-thin min-h-0 min-w-0 flex-1 overflow-y-auto">
        <ErrorBoundary resetKey={pathname}><Suspense fallback={<PageSkeleton />}><Outlet /></Suspense></ErrorBoundary>
      </main>
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border px-6 py-5">
      <div><h1 className="text-lg font-semibold">{title}</h1>{description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}</div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
