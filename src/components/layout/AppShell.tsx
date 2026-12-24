import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Briefcase,
  CalendarCheck,
  CheckSquare,
  Eye,
  Landmark,
  LayoutGrid,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShoppingBag,
  Sun,
  TrendingUp,
  Users,
  UsersRound,
  UserSquare2,
} from 'lucide-react';
import { CraftedNotionLogo, CraftedNotionMark } from '@/components/brand/CraftedNotionLogo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { PageTransition } from '@/components/ui/motion';
import { useAuth } from '@/features/auth/authContext';
import { TopBarAttendanceControl } from '@/features/attendance/TopBarAttendanceControl';
import { useRbac } from '@/features/rbac/rbacContextDef';
import { hasAreaPermission } from '@/features/rbac/schemas';
import { NotificationsBell } from '@/features/today/NotificationsBell';
import { formatRoleLabel } from '@/lib/supabase';
import { prefetchRoute } from '@/lib/prefetch';
import { useTheme } from '@/lib/themeContext';
import { toast } from 'sonner';
import { usePullToRefresh } from '@/lib/usePullToRefresh';
import { cn } from '@/lib/utils';
import { navigateWithTransition } from '@/lib/viewTransition';

const loadGlobalSearchModal = () =>
  import('@/features/today/GlobalSearchModal').then((m) => ({ default: m.GlobalSearchModal }));
const GlobalSearchModal = lazy(loadGlobalSearchModal);
const MfaEnrollCard = lazy(() =>
  import('@/features/auth/MfaEnrollCard').then((m) => ({ default: m.MfaEnrollCard }))
);

function getMobileHeaderTitle(pathname: string): string {
  if (pathname.startsWith('/tasks')) return 'Employee Tasks';
  if (pathname.startsWith('/hr')) return 'HR & People';
  if (pathname.startsWith('/accounts')) return 'Accounts';
  if (pathname.startsWith('/leads/')) return 'Lead Details';
  if (pathname.startsWith('/leads')) return 'Leads';
  if (pathname.includes('/drawings/')) return 'Drawing Takeoff';
  if (pathname.startsWith('/projects/')) return 'Project';
  if (pathname.startsWith('/projects')) return 'Projects';
  if (pathname.startsWith('/visits/')) return 'Site Visit';
  if (pathname.startsWith('/proposals/')) return 'Proposal';
  if (pathname.startsWith('/clients/')) return 'Client 360°';
  if (pathname.startsWith('/clients')) return 'Clients';
  if (pathname.startsWith('/orders')) return 'Purchases';
  if (pathname.startsWith('/reports')) return 'Reports';
  if (pathname.startsWith('/settings')) return 'Settings';
  return 'Today';
}

function isNavActive(pathname: string, to: string, includeChildren = true): boolean {
  if (pathname === to || pathname.startsWith(`${to}/`)) return true;
  if (
    to === '/projects' &&
    (pathname.startsWith('/visits/') ||
      pathname.startsWith('/proposals/') ||
      (includeChildren && pathname.startsWith('/tasks')))
  ) {
    return true;
  }
  if (includeChildren && to === '/leads' && pathname.startsWith('/clients')) {
    return true;
  }
  if (includeChildren && to === '/reports' && pathname.startsWith('/settings')) {
    return true;
  }
  return false;
}

export function AppShell() {
  const { profile, user, signOut } = useAuth();
  const { effective, effectiveRole, isViewingAs, setViewAsUserId } = useRbac();
  const { theme, toggleTheme } = useTheme();
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchOpen, setSearchOpen] = useState(false);
  const [goToOpen, setGoToOpen] = useState(false);
  const [goToQuery, setGoToQuery] = useState('');
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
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

  const canLeads = hasAreaPermission(effective, effectiveRole, 'leads', 'view');
  const canClients = hasAreaPermission(effective, effectiveRole, 'clients', 'view');
  const canReports = hasAreaPermission(effective, effectiveRole, 'reports', 'view');
  const canSettings = hasAreaPermission(effective, effectiveRole, 'settings', 'view');
  const canHr =
    hasAreaPermission(effective, effectiveRole, 'hr_employees', 'view') ||
    hasAreaPermission(effective, effectiveRole, 'hr_attendance_leave', 'view');

  const visibleNavItems = [
    { to: '/today', label: 'Today', icon: CalendarCheck, show: true, children: undefined },
    {
      to: canLeads ? '/leads' : '/clients',
      label: 'Sales',
      icon: TrendingUp,
      show: canLeads || canClients,
      children: [
        ...(canLeads ? [{ to: '/leads', label: 'Leads', icon: Users }] : []),
        ...(canClients ? [{ to: '/clients', label: 'Clients', icon: UserSquare2 }] : []),
      ],
    },
    {
      to: '/projects',
      label: 'Projects',
      icon: Briefcase,
      show: hasAreaPermission(effective, effectiveRole, 'projects', 'view'),
      children: [
        { to: '/projects', label: 'All Projects', icon: Briefcase },
        { to: '/tasks', label: 'Tasks', icon: CheckSquare },
      ],
    },
    {
      to: '/orders',
      label: 'Purchases',
      icon: ShoppingBag,
      show:
        hasAreaPermission(effective, effectiveRole, 'vendors_products', 'view') ||
        hasAreaPermission(effective, effectiveRole, 'purchase_orders', 'view'),
      children: undefined,
    },
    {
      to: '/accounts',
      label: 'Accounts',
      icon: Landmark,
      show: hasAreaPermission(effective, effectiveRole, 'accounts', 'view'),
      children: undefined,
    },
    {
      to: '/hr',
      label: 'HR',
      icon: UsersRound,
      show: canHr,
      children: undefined,
    },
    {
      to: canReports ? '/reports' : '/settings',
      label: 'More',
      icon: LayoutGrid,
      show: canReports || canSettings,
      children: [
        ...(canReports ? [{ to: '/reports', label: 'Reports', icon: BarChart3 }] : []),
        ...(canSettings ? [{ to: '/settings', label: 'Settings', icon: Settings }] : []),
      ],
    },
  ].filter((item) => item.show);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (e.altKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setGoToQuery('');
        setGoToOpen(true);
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

  const goToTargets = [
    { label: 'Today Dashboard', path: '/today' },
    ...(canLeads ? [{ label: 'Leads Pipeline', path: '/leads' }] : []),
    ...(canClients ? [{ label: 'Clients 360°', path: '/clients' }] : []),
    { label: 'Projects & Designer Rooms', path: '/projects' },
    { label: 'Employee Tasks & Assignments', path: '/tasks' },
    { label: 'Purchases & Vendors', path: '/orders' },
    ...(canHr ? [{ label: 'HR, Payroll, Reviews & Hiring', path: '/hr' }] : []),
    ...(hasAreaPermission(effective, effectiveRole, 'accounts', 'view')
      ? [
          { label: 'Accounts — Day Book & Vouchers', path: '/accounts?tab=vouchers' },
          { label: 'Accounts — Trial Balance & Ledgers', path: '/accounts?tab=tb' },
          { label: 'Accounts — Vendor Bills', path: '/accounts?tab=bills' },
          { label: 'Accounts — P&L & Balance Sheet', path: '/accounts?tab=statements' },
        ]
      : []),
    ...(canReports ? [{ label: 'Reports & Analytics', path: '/reports' }] : []),
    ...(canSettings ? [{ label: 'Settings & Roles', path: '/settings' }] : []),
  ].filter((t) =>
    goToQuery.trim()
      ? t.label.toLowerCase().includes(goToQuery.trim().toLowerCase()) ||
        t.path.toLowerCase().includes(goToQuery.trim().toLowerCase())
      : true
  );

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
            {visibleNavItems.map(({ to, label, icon: Icon, children }) => {
              const hasVisibleSublinks = !sidebarCollapsed && Boolean(children && children.length > 0);
              const parentActive = isNavActive(location.pathname, to, sidebarCollapsed);
              return (
                <div key={label} className="space-y-0.5">
                  <NavLink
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
                    className={cn(
                      'flex min-h-[44px] items-center rounded-full text-[15px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      sidebarCollapsed ? 'mx-auto h-11 w-11 justify-center p-0' : 'gap-3 px-3.5 py-2',
                      parentActive && !hasVisibleSublinks
                        ? 'bg-primary text-primary-foreground font-semibold shadow-sm'
                        : parentActive
                          ? 'bg-secondary text-foreground font-semibold'
                          : 'text-foreground/75 hover:bg-card hover:text-foreground'
                    )}
                  >
                    <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                    {!sidebarCollapsed && <span className="truncate">{label}</span>}
                  </NavLink>

                  {hasVisibleSublinks && children && (
                    <div className="ml-5 space-y-0.5 border-l border-border pl-3">
                      {children.map(({ to: subTo, label: subLabel, icon: SubIcon }) => {
                        const subActive =
                          location.pathname === subTo || location.pathname.startsWith(`${subTo}/`);
                        return (
                          <NavLink
                            key={subTo}
                            to={subTo}
                            onMouseEnter={() => prefetchRoute(subTo)}
                            onFocus={() => prefetchRoute(subTo)}
                            onClick={(e) => {
                              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                              e.preventDefault();
                              navigateWithTransition(navigate, subTo);
                            }}
                            className={cn(
                              'flex min-h-[38px] items-center gap-2.5 rounded-full px-3 py-1.5 text-[14px] transition-colors',
                              subActive
                                ? 'bg-primary text-primary-foreground font-semibold shadow-sm'
                                : 'text-muted-foreground hover:bg-card hover:text-foreground'
                            )}
                          >
                            <SubIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span className="truncate">{subLabel}</span>
                          </NavLink>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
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
        {/* Sticky Top App Bar (Native Mobile Header + Attendance Bar on <md, Global Search + Attendance on md+) */}
        <header className="sticky top-0 z-30 border-b border-border bg-nav/95 backdrop-blur-lg">
          <div className="flex items-center justify-between gap-2 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 md:gap-4 md:px-8 md:py-3">
            <div className="flex min-w-0 items-center gap-2.5 md:hidden">
              <button
                type="button"
                onClick={() => navigateWithTransition(navigate, '/today')}
                aria-label="Go to Today"
                className="shrink-0"
              >
                <CraftedNotionMark className="h-9 w-9 text-xs" />
              </button>
              <span className="truncate font-headline text-lg font-semibold tracking-tight text-foreground">
                {getMobileHeaderTitle(location.pathname)}
              </span>
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={() => setSearchOpen(true)}
              onMouseEnter={() => void loadGlobalSearchModal()}
              onFocus={() => void loadGlobalSearchModal()}
              className="hidden md:inline-flex min-w-0 flex-1 max-w-md justify-between rounded-full bg-card px-4 text-base text-muted-foreground font-normal"
            >
              <span className="flex min-w-0 items-center gap-2 truncate">
                <Search className="h-4 w-4 shrink-0" />
                <span className="truncate">Search…</span>
              </span>
              <kbd className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-muted-foreground">
                /
              </kbd>
            </Button>

            <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
              <div className="hidden md:flex items-center">
                <TopBarAttendanceControl />
              </div>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="md:hidden bg-card"
                aria-label="Global search"
                onClick={() => setSearchOpen(true)}
                onTouchStart={() => void loadGlobalSearchModal()}
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="hidden md:inline-flex"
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
                variant="outline"
                size="icon"
                className="md:hidden bg-secondary font-semibold"
                aria-label="Studio account menu"
                onClick={() => setAccountOpen(true)}
              >
                <span className="text-sm font-semibold">
                  {(profile?.full_name ?? user?.email ?? 'S').charAt(0).toUpperCase()}
                </span>
              </Button>
            </div>
          </div>

          <div className="border-t border-border/60 px-3 py-1.5 md:hidden">
            <TopBarAttendanceControl compact />
          </div>
        </header>

        {/* Main Content (with mobile pull-to-refresh + safe bottom spacing) */}
        <main
          className="flex-1 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-12"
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
          <div className="mx-auto max-w-[1360px] px-3.5 py-4 sm:px-4 sm:py-6 md:px-8 md:py-8">
            {isViewingAs && effective && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm">
                <div className="flex items-center gap-2">
                  <Eye className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <span>
                    Read-only preview as <strong>{effective.full_name}</strong> ({formatRoleLabel(effective.legacy_role)})
                  </span>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={() => setViewAsUserId(null)}>
                  Exit View As
                </Button>
              </div>
            )}
            <PageTransition routeKey={location.pathname}>
              <div
                onSubmitCapture={(e) => {
                  if (isViewingAs) {
                    e.preventDefault();
                    e.stopPropagation();
                    toast.error('Exit View As preview to save or submit changes.');
                  }
                }}
              >
                <Outlet />
              </div>
            </PageTransition>
          </div>
        </main>
      </div>

      {/* Native Mobile Bottom Navigation Bar (preserves per-tab scroll position + safe area inset) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid gap-0.5 border-t border-border bg-nav/95 px-1.5 pt-1.5 pb-[max(0.35rem,env(safe-area-inset-bottom))] backdrop-blur-lg md:hidden"
        style={{ gridTemplateColumns: `repeat(${visibleNavItems.length}, minmax(0, 1fr))` }}
      >
        {visibleNavItems.map(({ to, label, icon: Icon }) => {
          const active = isNavActive(location.pathname, to, true);
          return (
            <NavLink
              key={label}
              to={to}
              onTouchStart={() => prefetchRoute(to)}
              onFocus={() => prefetchRoute(to)}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                if (label === 'More') {
                  setMobileMoreOpen(true);
                  return;
                }
                navigateSavingScroll(to);
              }}
              className={cn(
                'flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-1 text-[10.5px] leading-none transition-colors active:scale-[0.96]',
                active ? 'text-primary font-semibold' : 'text-foreground/70 font-medium'
              )}
            >
              <span
                className={cn(
                  'flex h-7 w-11 items-center justify-center rounded-full transition-colors duration-150',
                  active ? 'bg-primary text-primary-foreground shadow-sm' : 'bg-transparent'
                )}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              </span>
              <span className="truncate max-w-full">{label}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* Mobile Account & Appearance Bottom Sheet */}
      <Modal
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        title={profile?.full_name ?? 'Studio Member'}
        description={user?.email ?? undefined}
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-xl border border-border bg-secondary/40 px-4 py-3">
            <div>
              <p className="text-sm font-medium text-foreground">Studio Role</p>
              <p className="text-xs text-muted-foreground">Permissions are enforced server-side</p>
            </div>
            <Badge>{formatRoleLabel(profile?.role)}</Badge>
          </div>

          <Button
            type="button"
            variant="outline"
            className="w-full justify-between"
            onClick={toggleTheme}
          >
            <span className="flex items-center gap-2">
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-primary" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4 text-primary" aria-hidden="true" />
              )}
              <span>Appearance</span>
            </span>
            <span className="text-sm text-muted-foreground">
              {theme === 'dark' ? 'Dark mode' : 'Light mode'}
            </span>
          </Button>

          <Suspense fallback={null}>
            <MfaEnrollCard />
          </Suspense>

          <Button
            type="button"
            variant="destructive"
            className="w-full"
            onClick={() => {
              setAccountOpen(false);
              void signOut();
            }}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Sign out</span>
          </Button>
        </div>
      </Modal>

      {searchOpen && (
        <Suspense fallback={null}>
          <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
        </Suspense>
      )}

      <Modal
        open={mobileMoreOpen}
        onClose={() => setMobileMoreOpen(false)}
        title="Studio Directory"
        description="Jump directly to any workspace."
      >
        <div className="grid grid-cols-2 gap-2.5">
          <Button
            type="button"
            variant="outline"
            className="min-h-[48px] justify-start gap-2"
            onClick={() => {
              setMobileMoreOpen(false);
              navigateSavingScroll('/tasks');
            }}
          >
            <CheckSquare className="h-4 w-4 text-primary" /> Employee Tasks
          </Button>
          {canClients && (
            <Button
              type="button"
              variant="outline"
              className="min-h-[48px] justify-start gap-2"
              onClick={() => {
                setMobileMoreOpen(false);
                navigateSavingScroll('/clients');
              }}
            >
              <UserSquare2 className="h-4 w-4 text-primary" /> Clients 360°
            </Button>
          )}
          {canReports && (
            <Button
              type="button"
              variant="outline"
              className="min-h-[48px] justify-start gap-2"
              onClick={() => {
                setMobileMoreOpen(false);
                navigateSavingScroll('/reports');
              }}
            >
              <BarChart3 className="h-4 w-4 text-primary" /> Reports
            </Button>
          )}
          {canSettings && (
            <Button
              type="button"
              variant="outline"
              className="min-h-[48px] justify-start gap-2"
              onClick={() => {
                setMobileMoreOpen(false);
                navigateSavingScroll('/settings');
              }}
            >
              <Settings className="h-4 w-4 text-primary" /> Settings &amp; Roles
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            className="min-h-[48px] justify-start gap-2"
            onClick={() => {
              setMobileMoreOpen(false);
              setGoToQuery('');
              setGoToOpen(true);
            }}
          >
            <Search className="h-4 w-4 text-primary" /> Quick Jump
          </Button>
        </div>
      </Modal>

      <Modal
        open={goToOpen}
        onClose={() => setGoToOpen(false)}
        title="Go To Workspace (Alt+G)"
        description="Jump straight to any module or Tally accounting report."
      >
        <div className="space-y-3">
          <Input
            autoFocus
            value={goToQuery}
            onChange={(e) => setGoToQuery(e.target.value)}
            placeholder="Type destination (e.g. Trial Balance, Leads, HR)..."
            onKeyDown={(e) => {
              if (e.key === 'Enter' && goToTargets.length > 0) {
                e.preventDefault();
                setGoToOpen(false);
                navigateSavingScroll(goToTargets[0].path);
              }
            }}
          />
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {goToTargets.map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => {
                  setGoToOpen(false);
                  navigateSavingScroll(item.path);
                }}
                className="flex w-full items-center justify-between rounded-lg border border-border px-3 py-2 text-left text-sm hover:bg-muted"
              >
                <span className="font-medium">{item.label}</span>
                <span className="text-xs text-muted-foreground">{item.path}</span>
              </button>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
