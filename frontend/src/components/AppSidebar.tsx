import { NavLink } from "react-router-dom";
import { FileText, FlaskConical, LayoutGrid, LogOut, MessagesSquare, PanelLeftClose, PanelLeftOpen, ScanSearch, ShieldCheck, UserCog, type LucideIcon } from "lucide-react";
import { Logo } from "@/components/Brand";
import { Tooltip } from "@/components/ui/tooltip";
import { useAsync } from "@/hooks/useAsync";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { api } from "@/services/api";

interface Item { to: string; label: string; icon: LucideIcon }
export const NAV: { label?: string; admin?: boolean; items: Item[] }[] = [
  { items: [{ to: "/", label: "Overview", icon: LayoutGrid }] },
  { label: "Research", items: [{ to: "/chat", label: "Research Chat", icon: MessagesSquare }, { to: "/inspector", label: "Retrieval Inspector", icon: ScanSearch }] },
  { label: "Library", items: [{ to: "/documents", label: "Documents", icon: FileText }] },
  { label: "Administration", admin: true, items: [{ to: "/evaluation", label: "Evaluation", icon: FlaskConical }, { to: "/admin", label: "Admin", icon: ShieldCheck }] },
];

const Hint = ({ on, text, children }: { on?: boolean; text: string; children: React.ReactElement }) => (on ? <Tooltip side="right" content={text}>{children}</Tooltip> : children);

function Entry({ item: { to, label, icon: Icon }, compact, onNavigate }: { item: Item; compact?: boolean; onNavigate?: () => void }) {
  return (
    <Hint on={compact} text={label}>
      {/* a plain string className: a tooltip trigger can't merge NavLink's function */}
      <NavLink to={to} end={to === "/"} onClick={onNavigate} aria-label={compact ? label : undefined}
        className={cn("relative flex h-10 items-center gap-3 rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground md:h-9 [&.active]:bg-elevated [&.active]:font-medium [&.active]:text-foreground",
          "before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:origin-center before:scale-y-0 before:rounded-full before:bg-brand before:transition-transform [&.active]:before:scale-y-100 [&.active_svg]:text-primary", compact && "justify-center px-0")}>
        <Icon className="size-[18px] shrink-0" />{!compact && label}
      </NavLink>
    </Hint>
  );
}

/** Whether the server's database and search index answer: the readiness endpoint, not a decoration. */
function SystemStatus({ compact }: { compact?: boolean }) {
  const { data, error } = useAsync(api.ready, []);
  const [dot, text] = data ? ["bg-good", "Database and search online"] : error ? ["bg-bad", "Server has a problem"] : ["bg-muted-foreground", "Checking the server"];
  return <div role="status" title={text} className={cn("flex items-center gap-2 text-xs text-muted-foreground", compact ? "justify-center" : "px-3")}><span className={cn("size-2 shrink-0 rounded-full", dot)} /><span className={compact ? "sr-only" : undefined}>{text}</span></div>;
}

export function SidebarContent({ compact, onNavigate, onToggle, logo = true }: { compact?: boolean; onNavigate?: () => void; onToggle?: () => void; logo?: boolean }) {
  const { user, logout } = useAuth();
  const isAdmin = user?.role === "admin";
  const small = cn("flex h-9 items-center gap-2 rounded-md text-xs text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground [&.active]:text-foreground", compact ? "w-full justify-center" : "px-3");
  return (
    <div className="flex min-h-full flex-col">
      {logo && <div className={cn("mb-6 flex h-10 items-center", compact ? "justify-center" : "px-1.5")}><Logo compact={compact} /></div>}
      <nav aria-label="Main" className="space-y-5">
        {NAV.filter((g) => !g.admin || isAdmin).map((g) => (
          <div key={g.label ?? "home"} className="space-y-0.5">
            {g.label && (compact ? <div className="mx-3 mb-2 border-t border-border" /> : <div className="px-3 pb-1 text-xs text-muted-foreground">{g.label}</div>)}
            {g.items.map((i) => <Entry key={i.to} item={i} compact={compact} onNavigate={onNavigate} />)}
          </div>
        ))}
      </nav>
      <div className="mt-auto space-y-3 pt-6">
        <SystemStatus compact={compact} />
        {user && (
          <div className="border-t border-border pt-3">
            {!compact && (
              <div className="px-3 pb-1">
                <div className="truncate text-sm font-medium" title={user.email}>{user.name ?? user.email}</div>
                <div className="truncate text-xs text-muted-foreground">{user.name ? user.email : isAdmin ? "Administrator" : "Member"}</div>
              </div>
            )}
            <div className={cn("flex", compact && "flex-col")}>
              <Hint on={compact} text="Account"><NavLink to="/settings" onClick={onNavigate} aria-label={compact ? "Account" : undefined} className={small}><UserCog className="size-4" />{!compact && "Account"}</NavLink></Hint>
              <Hint on={compact} text="Sign out"><button onClick={logout} aria-label={compact ? "Sign out" : undefined} className={small}><LogOut className="size-4" />{!compact && "Sign out"}</button></Hint>
            </div>
          </div>
        )}
        {onToggle && (
          <Hint on={compact} text="Expand sidebar">
            <button onClick={onToggle} aria-expanded={!compact} aria-label={compact ? "Expand sidebar" : "Collapse sidebar"} className={cn(small, "w-full")}>
              {compact ? <PanelLeftOpen className="size-4" /> : <><PanelLeftClose className="size-4" />Collapse</>}
            </button>
          </Hint>
        )}
      </div>
    </div>
  );
}
