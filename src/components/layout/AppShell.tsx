import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  BarChart3,
  Briefcase,
  CalendarCheck,
  LogOut,
  Package,
  Search,
  Settings,
  Users,
  UserSquare2,
} from 'lucide-react';
import { CraftedNotionLogo } from '@/components/brand/CraftedNotionLogo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/authContext';
import { GlobalSearchModal } from '@/features/today/GlobalSearchModal';
import { NotificationsBell } from '@/features/today/NotificationsBell';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { to: '/today', label: 'Today', icon: CalendarCheck },
  { to: '/leads', label: 'Leads', icon: Users },
  { to: '/projects', label: 'Projects', icon: Briefcase },
  { to: '/clients', label: 'Clients', icon: UserSquare2 },
  { to: '/orders', label: 'Orders', icon: Package },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const;

export function AppShell() {
  const { profile, user, signOut } = useAuth();
  const [searchOpen, setSearchOpen] = useState(false);

  const visibleNavItems = NAV_ITEMS.filter((item) => {
    const role = profile?.role;
    if (role === 'contractor') return item.to === '/today';
    if (role === 'procurement') return item.to === '/today' || item.to === '/orders' || item.to === '/projects';
    return true;
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (e.key === '/') {
        const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
        if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
          e.preventDefault();
          setSearchOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col md:flex-row">
      {/* Desktop Left Sidebar (7 items max per PRD Section 7) */}
      <aside
        aria-label="Primary navigation"
        className="hidden md:flex md:w-64 md:flex-col md:border-r md:border-border md:bg-card md:px-4 md:py-6 md:justify-between shrink-0"
      >
        <div className="space-y-8">
          <div className="px-2">
            <CraftedNotionLogo variant="light" showSubtitle={false} className="scale-90 origin-left" />
            <p className="mt-1 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Studio CRM
            </p>
          </div>

          <nav className="space-y-1">
            {visibleNavItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-[44px] items-center gap-3 rounded-md px-3 py-2 text-base font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isActive
                      ? 'bg-accent text-accent-foreground font-semibold'
                      : 'text-foreground/80 hover:bg-secondary hover:text-foreground'
                  )
                }
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="border-t border-border pt-4 space-y-3">
          <div className="px-2 space-y-1">
            <p className="truncate text-sm font-semibold text-foreground">
              {profile?.full_name ?? user?.email ?? 'Studio Member'}
            </p>
            <div className="flex items-center gap-2">
              <Badge>{profile?.role ?? 'member'}</Badge>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            className="w-full justify-start"
            onClick={() => void signOut()}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Sign out</span>
          </Button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Utility Bar (Global Search + Live Notifications) */}
        <header className="flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-3 md:px-8">
          <div className="flex items-center gap-2 md:hidden">
            <CraftedNotionLogo variant="light" showSubtitle={false} className="scale-75 origin-left" />
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={() => setSearchOpen(true)}
            className="flex-1 max-w-md justify-between text-muted-foreground font-normal"
          >
            <span className="flex items-center gap-2 truncate">
              <Search className="h-4 w-4 shrink-0" />
              <span className="truncate">Search leads, clients...</span>
            </span>
            <kbd className="hidden sm:inline-block rounded border border-border bg-secondary px-1.5 py-0.5 text-xs">
              /
            </kbd>
          </Button>

          <div className="flex items-center gap-2">
            <NotificationsBell />
            <div className="md:hidden flex items-center gap-1">
              <Badge>{profile?.role ?? 'member'}</Badge>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Sign out"
                onClick={() => void signOut()}
              >
                <LogOut className="h-5 w-5" />
              </Button>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 pb-24 md:pb-10">
          <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
            <Outlet />
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid border-t border-border bg-card md:hidden"
        style={{ gridTemplateColumns: `repeat(${visibleNavItems.length}, minmax(0, 1fr))` }}
      >
        {visibleNavItems.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              cn(
                'flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium transition-colors',
                isActive ? 'text-primary font-semibold' : 'text-muted-foreground'
              )
            }
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
            <span className="truncate max-w-full">{label}</span>
          </NavLink>
        ))}
      </nav>

      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
