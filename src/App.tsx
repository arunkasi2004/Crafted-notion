import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { Skeleton } from '@/components/ui/skeleton';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { ProtectedRoute, RoleRoute } from '@/features/auth/ProtectedRoute';
import { DESIGN_TEAM_ROLES, OWNER_ONLY_ROLES } from '@/lib/permissions';
import { queryClient } from '@/lib/queryClient';
import { ThemeProvider } from '@/lib/theme';
import { useTheme } from '@/lib/themeContext';

const AppShell = lazy(() =>
  import('@/components/layout/AppShell').then((m) => ({ default: m.AppShell }))
);
const PwaUpdateToast = lazy(() =>
  import('@/components/pwa/PwaUpdateToast').then((m) => ({ default: m.PwaUpdateToast }))
);
const LoginPage = lazy(() =>
  import('@/features/auth/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const SignupPage = lazy(() =>
  import('@/features/auth/SignupPage').then((m) => ({ default: m.SignupPage }))
);
const ResetPasswordPage = lazy(() =>
  import('@/features/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage }))
);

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
const ClientDetailPage = lazy(() =>
  import('@/features/clients/ClientDetailPage').then((m) => ({ default: m.ClientDetailPage }))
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
const OrdersPage = lazy(() =>
  import('@/features/orders/OrdersPage').then((m) => ({ default: m.OrdersPage }))
);
const PublicApprovalPage = lazy(() =>
  import('@/features/boards/PublicApprovalPage').then((m) => ({
    default: m.PublicApprovalPage,
  }))
);
const ReportsPage = lazy(() =>
  import('@/features/reports/ReportsPage').then((m) => ({
    default: m.ReportsPage,
  }))
);

function RouteFallback() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-10 w-48" />
      <Skeleton className="h-44 w-full" />
    </div>
  );
}

function AppShellRoutes() {
  const { theme } = useTheme();
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/enquiry/:formId" element={<PublicEnquiryPage />} />
          <Route path="/p/:token" element={<PublicProposalPage />} />
          <Route path="/a/:token" element={<PublicApprovalPage />} />

          <Route
            element={
              <ProtectedRoute>
                <AppShell />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/today" replace />} />
            <Route path="/today" element={<TodayPage />} />
            <Route
              path="/leads"
              element={
                <RoleRoute allowedRoles={DESIGN_TEAM_ROLES}>
                  <LeadsPage />
                </RoleRoute>
              }
            />
            <Route
              path="/leads/:id"
              element={
                <RoleRoute allowedRoles={DESIGN_TEAM_ROLES}>
                  <LeadDetailPage />
                </RoleRoute>
              }
            />
            <Route path="/visits/:id" element={<SiteVisitPage />} />
            <Route
              path="/clients"
              element={
                <RoleRoute allowedRoles={DESIGN_TEAM_ROLES}>
                  <ClientsPage />
                </RoleRoute>
              }
            />
            <Route
              path="/clients/:id"
              element={
                <RoleRoute allowedRoles={DESIGN_TEAM_ROLES}>
                  <ClientDetailPage />
                </RoleRoute>
              }
            />
            <Route
              path="/settings"
              element={
                <RoleRoute allowedRoles={OWNER_ONLY_ROLES}>
                  <SettingsPage />
                </RoleRoute>
              }
            />
            <Route path="/projects" element={<ProjectsPage />} />
            <Route path="/projects/:id" element={<ProjectDetailPage />} />
            <Route
              path="/projects/:projectId/proposals/:proposalId"
              element={
                <RoleRoute allowedRoles={DESIGN_TEAM_ROLES}>
                  <ProposalBuilderPage />
                </RoleRoute>
              }
            />
            <Route
              path="/proposals/:proposalId"
              element={
                <RoleRoute allowedRoles={DESIGN_TEAM_ROLES}>
                  <ProposalBuilderPage />
                </RoleRoute>
              }
            />
            <Route
              path="/orders"
              element={
                <RoleRoute allowedRoles={DESIGN_TEAM_ROLES}>
                  <OrdersPage />
                </RoleRoute>
              }
            />
            <Route
              path="/reports"
              element={
                <RoleRoute allowedRoles={DESIGN_TEAM_ROLES}>
                  <ReportsPage />
                </RoleRoute>
              }
            />
          </Route>

          <Route path="*" element={<Navigate to="/today" replace />} />
        </Routes>
      </Suspense>
      <Toaster position="bottom-right" duration={10_000} theme={theme} richColors />
      <Suspense fallback={null}>
        <PwaUpdateToast />
      </Suspense>
    </BrowserRouter>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <AppShellRoutes />
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
