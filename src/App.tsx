import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { AppShell } from '@/components/layout/AppShell';
import { Skeleton } from '@/components/ui/skeleton';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { LoginPage } from '@/features/auth/LoginPage';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { SignupPage } from '@/features/auth/SignupPage';

const SectionPlaceholderPage = lazy(() =>
  import('@/pages/SectionPlaceholderPage').then((m) => ({
    default: m.SectionPlaceholderPage,
  }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: 1,
    },
  },
});

function RouteFallback() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-10 w-48" />
      <Skeleton className="h-44 w-full" />
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />

              <Route
                element={
                  <ProtectedRoute>
                    <AppShell />
                  </ProtectedRoute>
                }
              >
                <Route index element={<Navigate to="/today" replace />} />
                <Route
                  path="/today"
                  element={
                    <SectionPlaceholderPage
                      title="Today"
                      phaseLabel="Phase 0 Foundation"
                      description="Your daily studio command center for follow-ups, visits, deliveries, and alerts will activate in Phase 1."
                      ctaLabel="Explore Settings"
                      ctaTo="/settings"
                    />
                  }
                />
                <Route
                  path="/leads"
                  element={
                    <SectionPlaceholderPage
                      title="Leads"
                      phaseLabel="Upcoming · Phase 1"
                      description="Lead capture, round-robin assignment, and the live Kanban pipeline board arrive in Phase 1."
                    />
                  }
                />
                <Route
                  path="/projects"
                  element={
                    <SectionPlaceholderPage
                      title="Projects"
                      phaseLabel="Upcoming · Phase 2"
                      description="Site visits, room sq ft measurements, proposals, and project budgets arrive in Phase 2."
                    />
                  }
                />
                <Route
                  path="/clients"
                  element={
                    <SectionPlaceholderPage
                      title="Clients"
                      phaseLabel="Upcoming · Phase 1"
                      description="Client contact records, style preferences, and project links arrive in Phase 1."
                    />
                  }
                />
                <Route
                  path="/orders"
                  element={
                    <SectionPlaceholderPage
                      title="Orders"
                      phaseLabel="Upcoming · Phase 3"
                      description="Vendors, trade/retail product catalogues, material estimators, and purchase orders arrive in Phase 3."
                    />
                  }
                />
                <Route
                  path="/reports"
                  element={
                    <SectionPlaceholderPage
                      title="Reports"
                      phaseLabel="Upcoming · Phase 6"
                      description="Conversion rates, pipeline value, response times, and revenue reports arrive in Phase 6."
                    />
                  }
                />
                <Route
                  path="/settings"
                  element={
                    <SectionPlaceholderPage
                      title="Settings"
                      phaseLabel="Phase 0 Foundation"
                      description="Company defaults, team roles, editable lists, tax rules, and data export will expand starting in Phase 1."
                    />
                  }
                />
              </Route>

              <Route path="*" element={<Navigate to="/today" replace />} />
            </Routes>
          </Suspense>
          <Toaster position="bottom-right" duration={10_000} richColors />
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
