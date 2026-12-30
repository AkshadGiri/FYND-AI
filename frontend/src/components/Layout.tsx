import { Suspense, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Menu } from "lucide-react";
import { NAV, SidebarContent } from "@/components/AppSidebar";
import { Logo } from "@/components/Brand";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Sheet } from "@/components/ui/sheet";
import { PageSkeleton } from "@/components/ui/skeleton";
import { usePageTitle } from "@/hooks/usePageTitle";
import { cn } from "@/lib/utils";

const COLLAPSED = "fynd_sidebar_collapsed";
const PAGES = NAV.flatMap((g) => g.items);

export function Layout() {
  const { pathname } = useLocation();
  const [menu, setMenu] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED) === "1");
  usePageTitle(PAGES.find((n) => n.to !== "/" && pathname.startsWith(n.to))?.label ?? (pathname.startsWith("/settings") ? "Account" : "Overview"));
  const toggle = () => { localStorage.setItem(COLLAPSED, collapsed ? "0" : "1"); setCollapsed(!collapsed); };
  return (
    <div className="flex h-full flex-col md:flex-row">
      <a href="#content" className="sr-only z-[80] rounded-md bg-elevated px-4 py-2 text-sm focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <header className="flex shrink-0 items-center justify-between border-b border-border bg-sidebar px-4 py-3 md:hidden">
        <Logo />
        <button aria-label="Open menu" onClick={() => setMenu(true)} className="grid size-10 place-items-center rounded-md hover:bg-muted"><Menu className="size-5" /></button>
      </header>
      <Sheet open={menu} onOpenChange={setMenu} side="left" title="Menu"><SidebarContent logo={false} onNavigate={() => setMenu(false)} /></Sheet>
      <aside className={cn("scrollbar-thin hidden shrink-0 overflow-y-auto overflow-x-hidden border-r border-border bg-sidebar p-3 pt-5 transition-[width] duration-200 md:block", collapsed ? "w-[68px]" : "w-64")}>
        <SidebarContent compact={collapsed} onToggle={toggle} />
      </aside>
      <main id="content" tabIndex={-1} className="scrollbar-thin min-h-0 min-w-0 flex-1 overflow-y-auto focus:outline-none">
        <ErrorBoundary resetKey={pathname}><Suspense fallback={<PageSkeleton />}><Outlet /></Suspense></ErrorBoundary>
      </main>
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <header className="mx-auto flex max-w-[90rem] flex-wrap items-end justify-between gap-4 px-4 pb-2 pt-6 sm:px-8 sm:pt-8">
      <div className="min-w-0"><h1 className="break-words text-page">{title}</h1>{description && <p className="mt-1 max-w-[95ch] text-sm text-muted-foreground">{description}</p>}</div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export const PageBody = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn("mx-auto max-w-[90rem] space-y-6 px-4 py-5 sm:px-8", className)} {...p} />;
