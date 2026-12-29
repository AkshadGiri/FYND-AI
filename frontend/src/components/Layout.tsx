import { NavLink, Outlet, useLocation } from "react-router-dom";
import { BarChart3, FileText, FlaskConical, LayoutDashboard, LogOut, MessagesSquare, ScanSearch, ShieldCheck, UserCog } from "lucide-react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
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
      <div className="grid size-8 place-items-center rounded-lg bg-primary text-sm font-bold text-white"><BarChart3 className="size-4" /></div>
      <div className="leading-tight">
        <div className="text-sm font-semibold tracking-wide">FYND RAG</div>
        <div className="text-[10px] text-muted-foreground">Find the Evidence. Trust the Answer.</div>
      </div>
    </div>
  );
}

export function Layout() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const isAdmin = user?.role === "admin";
  return (
    <div className="flex h-full flex-col md:flex-row">
      <aside className="relative flex shrink-0 flex-col gap-6 border-b border-border bg-card/40 p-4 md:w-60 md:border-b-0 md:border-r">
        <Logo />
        <nav className="flex gap-1 overflow-x-auto md:flex-col">
          {NAV.filter((n) => !n.admin || isAdmin).map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === "/"}
              className={({ isActive }) => cn("flex items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2 text-sm transition-colors",
                isActive ? "bg-primary/15 text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
              <Icon className="size-4" />{label}
            </NavLink>
          ))}
        </nav>
        {user && (
          <div className="mt-auto hidden border-t border-border pt-4 md:block">
            <div className="truncate text-sm font-medium" title={user.email}>{user.name ?? user.email}</div>
            <div className="truncate text-[11px] text-muted-foreground">{user.name ? user.email : isAdmin ? "Administrator" : "Member"}</div>
            <div className="mt-3 flex items-center gap-4">
              <NavLink to="/settings" className={({ isActive }) => cn("flex items-center gap-2 text-xs hover:text-foreground", isActive ? "text-foreground" : "text-muted-foreground")}>
                <UserCog className="size-3.5" />Account
              </NavLink>
              <button onClick={logout} className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground">
                <LogOut className="size-3.5" />Sign out
              </button>
            </div>
          </div>
        )}
        {user && (
          <div className="absolute right-4 top-5 flex gap-3 text-muted-foreground md:hidden">
            <NavLink to="/settings" aria-label="Account"><UserCog className="size-4" /></NavLink>
            <button onClick={logout} aria-label="Sign out"><LogOut className="size-4" /></button>
          </div>
        )}
      </aside>
      <main className="scrollbar-thin min-w-0 flex-1 overflow-y-auto"><ErrorBoundary resetKey={pathname}><Outlet /></ErrorBoundary></main>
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
