import { LoadingPlaceholder } from "./display-ui";
import { StaffGuidePage } from "./pages/staff-guide";
import { ReportsPage } from "./pages/reports";
import { InitiativesPage } from "./pages/initiatives";
import { PollsPage } from "./pages/polls";
import { EstateMapPage } from "./pages/estate-map/estate-map";
import { RegistryPhasesPage } from "./pages/registry-phases";
import { StaffPage } from "./pages/staff";
import { DocumentsPage } from "./pages/documents";
import { AppearanceSettingsPage } from "./pages/appearance-settings";
import { RequestSettingsPage } from "./pages/request-settings";
import { TaskToolsPage } from "./pages/task-tools";
import { TemplatesPage } from "./pages/templates";
import { AssistantSettingsPage } from "./pages/assistant-settings";
import { IncidentsPage } from "./pages/incidents";
import { PublicationsPage } from "./pages/publications";
import { NotificationsPage } from "./pages/notifications";
import { TasksPage } from "./pages/tasks";
import { RequestsPage } from "./pages/requests";
import { TimeRulesPage } from "./pages/time-rules";
import { GateSettingsPage } from "./pages/gate-settings";
import { AccessApplicationSettingsPage } from "./pages/access-application-settings";
import { AccessApplicationsPage } from "./pages/access-applications";
import { InvitesPage } from "./pages/invites";
import { RegistryPage } from "./pages/registry";
import { RegistrationsPage } from "./pages/registrations";
import { RegistryImportPage } from "./pages/registry-import";
import { Refine, Authenticated } from "@refinedev/core";
import routerProvider from "@refinedev/react-router-v6";
import { Toaster } from "sonner";
import { lazy, Suspense } from "react";

import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";

import { authProvider } from "./lib/auth-provider";
import { initiativesEnabled } from "./lib/cabinet-features";
import "./styles/cabinet.css";
import { AppLayout } from "./layouts/app-layout";
import { AuditPage } from "./pages/audit";
import { EmulationPage } from "./pages/emulation";
import { HomePage } from "./pages/home";
import { LoginPage } from "./pages/login";
import { ThemePreviewPage } from "./pages/theme-preview";
import { useCabinetIdentity } from "./lib/identity";
import { isAndroidStaff } from "./lib/env";

const WorkerPage = lazy(() => import("./worker/page"));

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
        <Refine routerProvider={routerProvider} authProvider={authProvider} resources={[]}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/work" element={
              <Authenticated key="worker" redirectOnFail="/login" loading={<LoadingPlaceholder />}>
                <Suspense fallback={<LoadingPlaceholder />}><WorkerPage /></Suspense>
              </Authenticated>
            } />
            {/* Превью темы — только в dev-сервере, в прод-сборку не попадает. */}
            {import.meta.env.DEV && <Route path="/theme-preview" element={<ThemePreviewPage />} />}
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
              {initiativesEnabled && <Route path="/initiatives" element={<InitiativesPage />} />}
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
              <Route path="/guide" element={<StaffGuidePage />} />
              <Route path="/emulation" element={<EmulationPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Refine>
      </BrowserRouter>
      </>
  );
}
