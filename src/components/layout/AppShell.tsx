import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Briefcase,
  CalendarCheck,
  LogOut,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Sun,
  Users,
  UserSquare2,
} from 'lucide-react';
import { CraftedNotionLogo, CraftedNotionMark } from '@/components/brand/CraftedNotionLogo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PageTransition } from '@/components/ui/motion';
import { useAuth } from '@/features/auth/authContext';
import { NotificationsBell } from '@/features/today/NotificationsBell';
import { formatRoleLabel } from '@/lib/supabase';
import { SIDEBAR_NAV_RULES } from '@/lib/permissions';
import { prefetchRoute } from '@/lib/prefetch';
import { useTheme } from '@/lib/themeContext';
import { usePullToRefresh } from '@/lib/usePullToRefresh';
import { cn } from '@/lib/utils';
import { navigateWithTransition } from '@/lib/viewTransition';

const loadGlobalSearchModal = () =>
  import('@/features/today/GlobalSearchModal').then((m) => ({ default: m.GlobalSearchModal }));
const GlobalSearchModal = lazy(loadGlobalSearchModal);

const NAV_ITEMS = [
  { to: '/today', label: 'Today', icon: CalendarCheck },
  { to: '/leads', label: 'Leads', icon: Users },
  { to: '/projects', label: 'Projects', icon: Briefcase },
  { to: '/clients', label: 'Clients', icon: UserSquare2 },
  { to: '/orders', label: 'Orders', icon: Package },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const;

const ROLE_BY_ROUTE = new Map(SIDEBAR_NAV_RULES.map((r) => [r.to, r.allowedRoles]));

export function AppShell() {
  const { profile, user, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchOpen, setSearchOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem('cn_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const scrollPositionsRef = useRef<Map<string, number>>(new Map());
  const prevPathRef = useRef<string>(location.pathname);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('cn_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const pullToRefresh = usePullToRefresh({
    onRefresh: () => queryClient.invalidateQueries(),
  });

  useEffect(() => {
    const prevPath = prevPathRef.current;
    if (prevPath !== location.pathname) {
      prevPathRef.current = location.pathname;
      const savedY = scrollPositionsRef.current.get(location.pathname) ?? 0;
      requestAnimationFrame(() => window.scrollTo(0, savedY));
    }
  }, [location.pathname]);

  const navigateSavingScroll = (to: string) => {
    scrollPositionsRef.current.set(location.pathname, window.scrollY);
    navigateWithTransition(navigate, to);
  };

  const visibleNavItems = NAV_ITEMS.filter((item) => {
    const role = profile?.role;
    if (!role) return item.to === '/today';
    const allowed = ROLE_BY_ROUTE.get(item.to);
    return allowed ? allowed.includes(role) : false;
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
    <div className="min-h-screen overflow-x-clip bg-background text-foreground flex flex-col md:flex-row">
      {/* Desktop Left Sidebar (7 items max per PRD Section 7, collapsible & theme-colored) */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          'hidden md:sticky md:top-0 md:flex md:h-screen md:flex-col md:overflow-y-auto md:border-r md:border-border md:bg-nav md:py-5 md:justify-between shrink-0 transition-[width] duration-200 ease-out',
          sidebarCollapsed ? 'md:w-[76px] md:px-2' : 'md:w-64 md:px-4'
        )}
      >
        <div className="space-y-5">
          <div
            className={cn(
              'flex gap-2',
              sidebarCollapsed ? 'flex-col items-center' : 'items-start justify-between px-2'
            )}
          >
            {sidebarCollapsed ? (
              <CraftedNotionMark />
            ) : (
              <div className="min-w-0">
                <CraftedNotionLogo variant="auto" size="sm" showSubtitle={false} />
                <p className="mt-1 pl-0.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Studio CRM
                </p>
              </div>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={toggleSidebar}
              aria-label={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="h-9 w-9 min-h-[36px] min-w-[36px] shrink-0 text-muted-foreground hover:text-foreground"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              )}
            </Button>
          </div>

          <nav className="space-y-1">
            {visibleNavItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                title={sidebarCollapsed ? label : undefined}
                aria-label={label}
                onMouseEnter={() => prefetchRoute(to)}
                onFocus={() => prefetchRoute(to)}
                onTouchStart={() => prefetchRoute(to)}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                  e.preventDefault();
                  navigateWithTransition(navigate, to);
                }}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-[44px] items-center rounded-full text-[15px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    sidebarCollapsed ? 'mx-auto h-11 w-11 justify-center p-0' : 'gap-3 px-3.5 py-2',
                    isActive
                      ? 'bg-primary text-primary-foreground font-semibold shadow-sm'
                      : 'text-foreground/75 hover:bg-card hover:text-foreground'
                  )
                }
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                {!sidebarCollapsed && <span className="truncate">{label}</span>}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="border-t border-border pt-4 space-y-3">
          <div
            className={cn(
              'flex items-center',
              sidebarCollapsed ? 'justify-center px-0' : 'gap-3 px-2'
            )}
          >
            <div
              title={profile?.full_name ?? user?.email ?? 'Studio Member'}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-sm font-semibold text-foreground"
            >
              {(profile?.full_name ?? user?.email ?? 'S').charAt(0).toUpperCase()}
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">
                  {profile?.full_name ?? user?.email ?? 'Studio Member'}
                </p>
                <Badge className="mt-0.5">{formatRoleLabel(profile?.role)}</Badge>
              </div>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            size={sidebarCollapsed ? 'icon' : 'default'}
            title={sidebarCollapsed ? 'Sign out' : undefined}
            aria-label="Sign out"
            className={sidebarCollapsed ? 'mx-auto flex' : 'w-full justify-start'}
            onClick={() => void signOut()}
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!sidebarCollapsed && <span>Sign out</span>}
          </Button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Top Utility Bar (Global Search + Theme Toggle + Live Notifications) */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-border bg-nav/95 px-3 py-2.5 backdrop-blur md:gap-4 md:px-8 md:py-3">
          <button
            type="button"
            onClick={() => navigateWithTransition(navigate, '/today')}
            aria-label="Go to Today"
            className="shrink-0 md:hidden"
          >
            <CraftedNotionMark className="h-9 w-9 text-xs" />
          </button>

          <Button
            type="button"
            variant="outline"
            onClick={() => setSearchOpen(true)}
            onMouseEnter={() => void loadGlobalSearchModal()}
            onFocus={() => void loadGlobalSearchModal()}
            className="min-w-0 flex-1 max-w-md justify-between rounded-full bg-card px-3.5 text-sm text-muted-foreground font-normal md:px-4 md:text-base"
          >
            <span className="flex min-w-0 items-center gap-2 truncate">
              <Search className="h-4 w-4 shrink-0" />
              <span className="truncate">Search…</span>
            </span>
            <kbd className="hidden sm:inline-block rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-muted-foreground">
              /
            </kbd>
          </Button>

          <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </Button>
            <NotificationsBell />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="md:hidden"
              aria-label="Sign out"
              onClick={() => void signOut()}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </header>

        {/* Main Content (with mobile pull-to-refresh + safe bottom spacing) */}
        <main
          className="flex-1 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12"
          {...pullToRefresh.bind}
        >
          {(pullToRefresh.pullDistance > 8 || pullToRefresh.refreshing) && (
            <div
              className="flex justify-center pt-2 md:hidden"
              style={{
                transform: `translate3d(0, ${Math.round(pullToRefresh.pullDistance * 0.25)}px, 0)`,
              }}
            >
              <span className="rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm">
                {pullToRefresh.refreshing
                  ? 'Refreshing…'
                  : pullToRefresh.readyToRelease
                    ? 'Release to refresh'
                    : 'Pull to refresh'}
              </span>
            </div>
          )}
          <div className="mx-auto max-w-[1360px] px-4 py-6 md:px-8 md:py-8">
            <PageTransition routeKey={location.pathname}>
              <Outlet />
            </PageTransition>
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (preserves per-tab scroll position + safe area inset) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid gap-0.5 border-t border-border bg-nav/95 px-1.5 py-1 backdrop-blur pb-[max(0.25rem,env(safe-area-inset-bottom))] md:hidden"
        style={{ gridTemplateColumns: `repeat(${visibleNavItems.length}, minmax(0, 1fr))` }}
      >
        {visibleNavItems.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            onTouchStart={() => prefetchRoute(to)}
            onFocus={() => prefetchRoute(to)}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              navigateSavingScroll(to);
            }}
            className={({ isActive }) =>
              cn(
                'flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1 text-[10.5px] leading-none font-medium transition-colors',
                isActive
                  ? 'bg-primary text-primary-foreground font-semibold shadow-sm'
                  : 'text-foreground/75 hover:text-foreground'
              )
            }
          >
            <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            <span className="truncate max-w-full">{label}</span>
          </NavLink>
        ))}
      </nav>

      {searchOpen && (
        <Suspense fallback={null}>
          <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
