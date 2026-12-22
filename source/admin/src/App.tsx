import { LoadingPlaceholder } from "./display-ui";
import { Refine, Authenticated } from "@refinedev/core";
import routerProvider from "@refinedev/react-router";
import { Toaster } from "sonner";
import { Suspense } from "react";
import { lazyPage } from "@munar/client/lazy-page";

import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";

import { authProvider } from "./lib/auth-provider";
import { initiativesEnabled } from "./lib/cabinet-features";
import "./styles/cabinet.css";
import { AppLayout } from "./layouts/app-layout";
import { LoginPage } from "./pages/login";
import { useCabinetIdentity } from "./lib/identity";
import { isAndroidStaff } from "@munar/client/env";

const ReportsPage = lazyPage(() => import("./pages/reports").then(m => m.ReportsPage));
const InitiativesPage = initiativesEnabled
  ? lazyPage(() => import("./pages/initiatives").then(m => m.InitiativesPage))
  : null;
const PollsPage = lazyPage(() => import("./pages/polls").then(m => m.PollsPage));
const EstateMapPage = lazyPage(() => import("./pages/estate-map/estate-map").then(m => m.EstateMapPage));
const RegistryPhasesPage = lazyPage(() => import("./pages/registry-phases").then(m => m.RegistryPhasesPage));
const StaffPage = lazyPage(() => import("./pages/staff").then(m => m.StaffPage));
const DocumentsPage = lazyPage(() => import("./pages/documents").then(m => m.DocumentsPage));
const AppearanceSettingsPage = lazyPage(() => import("./pages/appearance-settings").then(m => m.AppearanceSettingsPage));
const RequestSettingsPage = lazyPage(() => import("./pages/request-settings").then(m => m.RequestSettingsPage));
const TaskToolsPage = lazyPage(() => import("./pages/task-tools").then(m => m.TaskToolsPage));
const TemplatesPage = lazyPage(() => import("./pages/templates").then(m => m.TemplatesPage));
const AssistantSettingsPage = lazyPage(() => import("./pages/assistant-settings").then(m => m.AssistantSettingsPage));
const IncidentsPage = lazyPage(() => import("./pages/incidents").then(m => m.IncidentsPage));
const PublicationsPage = lazyPage(() => import("./pages/publications").then(m => m.PublicationsPage));
const NotificationsPage = lazyPage(() => import("./pages/notifications").then(m => m.NotificationsPage));
const StaffGuidePage = lazyPage(() => import("./pages/staff-guide").then(m => m.StaffGuidePage));
const TasksPage = lazyPage(() => import("./pages/tasks").then(m => m.TasksPage));
const RequestsPage = lazyPage(() => import("./pages/requests").then(m => m.RequestsPage));
const TimeRulesPage = lazyPage(() => import("./pages/time-rules").then(m => m.TimeRulesPage));
const GateSettingsPage = lazyPage(() => import("./pages/gate-settings").then(m => m.GateSettingsPage));
const AccessApplicationSettingsPage = lazyPage(() => import("./pages/access-application-settings").then(m => m.AccessApplicationSettingsPage));
const AccessApplicationsPage = lazyPage(() => import("./pages/access-applications").then(m => m.AccessApplicationsPage));
const InvitesPage = lazyPage(() => import("./pages/invites").then(m => m.InvitesPage));
const RegistryPage = lazyPage(() => import("./pages/registry").then(m => m.RegistryPage));
const RegistrationsPage = lazyPage(() => import("./pages/registrations").then(m => m.RegistrationsPage));
const RegistryImportPage = lazyPage(() => import("./pages/registry-import").then(m => m.RegistryImportPage));
const AuditPage = lazyPage(() => import("./pages/audit").then(m => m.AuditPage));
const HomePage = lazyPage(() => import("./pages/home").then(m => m.HomePage));
const ThemePreviewPage = import.meta.env.DEV
  ? lazyPage(() => import("./pages/theme-preview").then(m => m.ThemePreviewPage))
  : null;
const WorkerPage = lazyPage(() => import("./worker/page").then(m => m.default));

function AndroidLanding() {
  const { pathname } = useLocation();
  const { identity, roles, isLoading } = useCabinetIdentity();
  if (pathname === "/" && isLoading) return <LoadingPlaceholder />;
  if (pathname === "/" && identity && roles.length === 1 && roles.includes("executor")) {
    return <Navigate to="/work" replace />;
  }
  return <AppLayout />;
}

// VS-1: Telegram-вход (AUTH-01, ADR-001), authProvider на /v1/meta/me,
// серверная проверка прав — PDP в функции api при каждом запросе.
export default function App() {
  return (
    <>
      <Toaster position="top-center" />
      <BrowserRouter>
        <Refine routerProvider={routerProvider} authProvider={authProvider} resources={[]} options={{ disableTelemetry: import.meta.env.MODE === "stand" }}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/work" element={
              <Authenticated key="worker" redirectOnFail="/login" loading={<LoadingPlaceholder />}>
                <Suspense fallback={<LoadingPlaceholder />}><WorkerPage /></Suspense>
              </Authenticated>
            } />
            {/* Превью темы — только в dev-сервере, в прод-сборку не попадает. */}
            {ThemePreviewPage && <Route path="/theme-preview" element={<Suspense fallback={<LoadingPlaceholder />}><ThemePreviewPage /></Suspense>} />}
            <Route
              element={
                <Authenticated
                  key="cabinet"
                  redirectOnFail="/login"
                  loading={<LoadingPlaceholder />}
                >
                  {isAndroidStaff ? <AndroidLanding /> : <AppLayout />}
                </Authenticated>
              }
            >
              <Route path="/" element={<HomePage />} />
              <Route path="/incidents" element={<IncidentsPage />} />
              <Route path="/publications" element={<PublicationsPage />} />
              <Route path="/documents" element={<DocumentsPage />} />
              <Route path="/polls" element={<PollsPage />} />
              <Route path="/reports" element={<ReportsPage />} />
              {InitiativesPage && <Route path="/initiatives" element={<InitiativesPage />} />}
              <Route path="/templates" element={<TemplatesPage />} />
              <Route path="/notifications" element={<Navigate to="/notifications/preferences" replace />} />
              <Route path="/notifications/preferences" element={<NotificationsPage key="preferences" section="preferences" />} />
              <Route path="/notifications/failures" element={<NotificationsPage key="failures" section="failures" />} />
              <Route path="/settings/appearance" element={<AppearanceSettingsPage />} />
              <Route path="/settings/requests" element={<RequestSettingsPage />} />
              <Route path="/settings/access-applications" element={<AccessApplicationSettingsPage />} />
              <Route path="/settings/assistant" element={<AssistantSettingsPage />} />
              <Route path="/users/residents" element={<RegistryPage key="residents" users="residents" />} />
              <Route path="/users/staff" element={<StaffPage />} />
              <Route path="/time-rules" element={<TimeRulesPage />} />
              <Route path="/registry/barriers" element={<GateSettingsPage />} />
              <Route path="/invites" element={<InvitesPage />} />
              <Route path="/requests" element={<RequestsPage />} />
              <Route path="/access-applications/:id?" element={<AccessApplicationsPage />} />
              <Route path="/guide" element={<StaffGuidePage />} />
              <Route path="/tasks" element={<TasksPage key="all" />} />
              <Route path="/tasks/mine" element={<TasksPage key="mine" mine />} />
              <Route path="/common-works" element={<TaskToolsPage />} />
              <Route path="/job-templates" element={<TaskToolsPage templates />} />
              <Route path="/registry" element={<Navigate to="/registry/premises" replace />} />
              <Route path="/registry/map" element={<EstateMapPage />} />
              <Route path="/registry/buildings" element={<RegistryPage key="buildings" section="buildings" />} />
              <Route path="/registry/premises" element={<RegistryPage key="premises" section="premises" />} />
              <Route path="/registry/connections" element={<RegistryPage key="connections" section="connections" />} />
              <Route path="/registry/phases" element={<RegistryPhasesPage />} />
              <Route path="/registrations" element={<RegistrationsPage />} />
              <Route path="/registry-import" element={<RegistryImportPage />} />
              <Route path="/audit" element={<AuditPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Refine>
      </BrowserRouter>
      </>
  );
}
