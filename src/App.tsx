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

const TodayPage = lazy(() =>
  import('@/features/today/TodayPage').then((m) => ({ default: m.TodayPage }))
);
const LeadsPage = lazy(() =>
  import('@/features/leads/LeadsPage').then((m) => ({ default: m.LeadsPage }))
);
const LeadDetailPage = lazy(() =>
  import('@/features/leads/LeadDetailPage').then((m) => ({ default: m.LeadDetailPage }))
);
const PublicEnquiryPage = lazy(() =>
  import('@/features/leads/PublicEnquiryPage').then((m) => ({ default: m.PublicEnquiryPage }))
);
const ClientsPage = lazy(() =>
  import('@/features/clients/ClientsPage').then((m) => ({ default: m.ClientsPage }))
);
const SettingsPage = lazy(() =>
  import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const SiteVisitPage = lazy(() =>
  import('@/features/visits/SiteVisitPage').then((m) => ({ default: m.SiteVisitPage }))
);
const ProjectsPage = lazy(() =>
  import('@/features/projects/ProjectsPage').then((m) => ({ default: m.ProjectsPage }))
);
const ProjectDetailPage = lazy(() =>
  import('@/features/projects/ProjectDetailPage').then((m) => ({
    default: m.ProjectDetailPage,
  }))
);
const ProposalBuilderPage = lazy(() =>
  import('@/features/proposals/ProposalBuilderPage').then((m) => ({
    default: m.ProposalBuilderPage,
  }))
);
const PublicProposalPage = lazy(() =>
  import('@/features/proposals/PublicProposalPage').then((m) => ({
    default: m.PublicProposalPage,
  }))
);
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
              <Route path="/enquiry/:formId" element={<PublicEnquiryPage />} />
              <Route path="/p/:token" element={<PublicProposalPage />} />

              <Route
                element={
                  <ProtectedRoute>
                    <AppShell />
                  </ProtectedRoute>
                }
              >
                <Route index element={<Navigate to="/today" replace />} />
                <Route path="/today" element={<TodayPage />} />
                <Route path="/leads" element={<LeadsPage />} />
                <Route path="/leads/:id" element={<LeadDetailPage />} />
                <Route path="/visits/:id" element={<SiteVisitPage />} />
                <Route path="/clients" element={<ClientsPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/projects" element={<ProjectsPage />} />
                <Route path="/projects/:id" element={<ProjectDetailPage />} />
                <Route
                  path="/projects/:projectId/proposals/:proposalId"
                  element={<ProposalBuilderPage />}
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
