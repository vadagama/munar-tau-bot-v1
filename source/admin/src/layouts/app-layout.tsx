import { ProfileMenu } from "./profile-menu";
import { Alert, Badge, LoadingPlaceholder, Space, Typography } from "../display-ui";
import { PAGE_REFRESH_EVENT, usePageRefresh } from "@munar/client/use-page-refresh";
import { useSessionActivity } from "@munar/client/use-session-activity";
import { apiFetch } from "@munar/client/api";
import { SESSION_ACTIVITY_PATH } from "../../../core/src/auth/session";
import { DayQueueProvider, useDayQueue } from "../lib/day-queue";
import { Menu as MenuIcon } from "lucide-react";
import { useMobile } from "../lib/use-mobile";
import { Suspense, useEffect, useState } from "react";
import { cabinetTokens as token } from "../lib/cabinet-theme";
import { incidentsMenuVisible, initiativesEnabled, worksMenuVisible } from "../lib/cabinet-features";
import { Drawer, Layout } from "../interactive-ui";
import { Button } from "../components/cabinet-button";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useLogout } from "@refinedev/core";

import {
  canSeeAudit,
  canSeeAssistantSettings,
  canSeeTasks,
  canSeeTemplates,
  useCabinetIdentity,
} from "../lib/identity";
import { isAndroidStaff } from "@munar/client/env";
import { CabinetSidebar } from "../components/cabinet-appearance/sidebar";
import { cabinetSection, cabinetSections, CabinetSectionContext } from "../components/cabinet-appearance/section-icon";
import { CabinetAppearanceContext, useCabinetAppearance } from "../lib/cabinet-appearance";
import { CABINET_APPEARANCE_EDIT_ROLES, DEFAULT_CABINET_APPEARANCE } from "../../../core/src/domains/cabinet/appearance";

const { Header, Sider, Content } = Layout;

// Бейдж пункта меню: тихий нейтральный счётчик, только когда есть работа.
export function MenuLabel({ label, count }: { label: string; count: number }) {
  if (count <= 0) return <>{label}</>;
  return (
    <Space size={6}>
      <span>{label}</span>
      <Badge count={count} overflowCount={99} color={token.colorTextSecondary} />
    </Space>
  );
}

// Layout кабинета: на узких экранах (<992px) меню становится оверлеем
// с гамбургером в шапке, затемнением и закрытием по тапу/Esc/переходу.
export function AppLayout() {
  const narrow = useMobile();
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { identity, roles, isError, refreshIdentity } = useCabinetIdentity();
  usePageRefresh(refreshIdentity);
  useSessionActivity(!!identity, method => apiFetch(SESSION_ACTIVITY_PATH, { method }));
  const { mutate: logout } = useLogout();
  const queue = useDayQueue();
  const appearance = useCabinetAppearance(!!identity && canSeeTasks(roles));
  const canEditAppearance = !identity?.me.person.is_test &&
    CABINET_APPEARANCE_EDIT_ROLES.some(role => roles.includes(role));

  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  useEffect(() => {
    if (!(narrow && menuOpen)) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setMenuOpen(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [narrow, menuOpen]);

  if (!identity) {
    if (isError) {
      return <Alert type="error" role="alert" message="Не удалось загрузить профиль."
        action={<Space>
          <Button onClick={() => void refreshIdentity().catch(() => undefined)}>Повторить</Button>
          <Button onClick={() => logout()}>Выйти</Button>
        </Space>} />;
    }
    return <LoadingPlaceholder label="Загрузка профиля" />;
  }

  const manager = roles.some(role => ["chairman", "administrator", "deputy"].includes(role));
  const canConfigureApplications = roles.some(role => role === "chairman" || role === "administrator");
  const settings = [
    ...(canEditAppearance ? [{ key: "/settings/appearance", label: cabinetSections["/settings/appearance"].label }] : []),
    ...(manager ? [{ key: "/registry-import", label: cabinetSections["/registry-import"].label }] : []),
    ...(manager ? [{ key: "/settings/requests", label: cabinetSections["/settings/requests"].label }] : []),
    ...(canConfigureApplications ? [{ key: "/settings/access-applications", label: cabinetSections["/settings/access-applications"].label }] : []),
    ...(canSeeAssistantSettings(roles) ? [{ key: "/settings/assistant", label: cabinetSections["/settings/assistant"].label }] : []),
    ...(canSeeTemplates(roles) ? [
      { key: "/time-rules", label: cabinetSections["/time-rules"].label },
      { key: "/templates", label: cabinetSections["/templates"].label },
    ] : []),
  ];
  const items = [
    { key: "/", label: <MenuLabel label={cabinetSections["/"].label} count={0} /> },
    ...(isAndroidStaff && canSeeTasks(roles) ? [{ key: "/work", label: cabinetSections["/work"].label }] : []),
    ...(roles.some(role => ["chairman", "administrator", "deputy", "executor", "duty"].includes(role))
      ? [{ key: "/access-applications", label: cabinetSections["/access-applications"].label }] : []),
    { key: "/requests", label: <MenuLabel label={cabinetSections["/requests"].label} count={queue.requestsNew.length + queue.requestsAction.length} /> },
    ...(canSeeTasks(roles) ? [{ key: "/tasks", label: <MenuLabel label={cabinetSections["/tasks"].label} count={queue.tasksAccept.length + queue.tasksReview.length} /> }] : []),
    ...(worksMenuVisible && manager ? [{ key: "works", label: cabinetSections["works"].label, children: [
      { key: "/common-works", label: cabinetSections["/common-works"].label },
      { key: "/job-templates", label: cabinetSections["/job-templates"].label },
    ] }] : []),
    ...(incidentsMenuVisible ? [{ key: "/incidents", label: <MenuLabel label={cabinetSections["/incidents"].label} count={queue.incidentsAction.length} /> }] : []),
    { key: "/publications", label: cabinetSections["/publications"].label },
    { key: "/documents", label: cabinetSections["/documents"].label },
    { key: "/polls", label: cabinetSections["/polls"].label },
    ...(initiativesEnabled ? [{ key: "/initiatives", label: cabinetSections["/initiatives"].label }] : []),
    ...(canSeeTasks(roles) ? [{key:"/reports",label:cabinetSections["/reports"].label}] : []),
    ...(manager ? [
      { key: "users", label: cabinetSections["users"].label, children: [
        { key: "/users/residents", label: cabinetSections["/users/residents"].label },
        { key: "/users/staff", label: cabinetSections["/users/staff"].label },
        { key: "/registrations", label: cabinetSections["/registrations"].label },
        { key: "/invites", label: cabinetSections["/invites"].label },
      ] },
      { key: "registry", label: cabinetSections["registry"].label, children: [
        { key: "/registry/map", label: cabinetSections["/registry/map"].label },
        { key: "/registry/buildings", label: cabinetSections["/registry/buildings"].label },
        { key: "/registry/premises", label: cabinetSections["/registry/premises"].label },
        { key: "/registry/connections", label: cabinetSections["/registry/connections"].label },
        { key: "/registry/phases", label: cabinetSections["/registry/phases"].label },
        ...(canConfigureApplications
          ? [{ key: "/registry/barriers", label: cabinetSections["/registry/barriers"].label }] : []),
      ] },
    ] : []),
    ...(!manager && roles.includes("tech_admin") ? [
      { key: "/users/staff", label: cabinetSections["/users/staff"].label },
      { key: "/registrations", label: cabinetSections["/registrations"].label },
    ] : []),
    { key: "notifications", label: cabinetSections["notifications"].label, children: [
      ...(manager ? [{ key: "/notifications/failures", label: cabinetSections["/notifications/failures"].label }] : []),
      { key: "/notifications/preferences", label: cabinetSections["/notifications/preferences"].label },
    ] },
    ...(canSeeAudit(roles) ? [{ key: "/audit", label: cabinetSections["/audit"].label }] : []),
    ...(settings.length ? [{ key: "settings", label: cabinetSections["settings"].label, children: settings }] : []),
    ...(canSeeTasks(roles) ? [{ key: "/guide", label: cabinetSections["/guide"].label }] : []),
  ];
  const selectedPath = cabinetSection(location.pathname);
  const navigation = <CabinetSidebar appearance={appearance.settings ?? DEFAULT_CABINET_APPEARANCE}
    items={items} active={selectedPath} onNavigate={key => {
      if (key === location.pathname) window.dispatchEvent(new Event(PAGE_REFRESH_EVENT));
      else navigate(key);
      setMenuOpen(false);
    }} />;
  return (
    <CabinetAppearanceContext.Provider value={{ ...appearance, canEdit: canEditAppearance }}>
    <CabinetSectionContext.Provider value={selectedPath}>
    <DayQueueProvider>
    <Layout style={{ minHeight: "100vh" }}>
      {narrow ? <Drawer title="Меню кабинета" placement="left" width="min(320px, 100vw)"
        open={menuOpen} rootClassName="cabinet-menu-drawer" onClose={() => setMenuOpen(false)} styles={{ body: { padding: 0 } }}>
        {navigation}
      </Drawer> : <Sider theme="light" width={240} className="cabinet-sider">{navigation}</Sider>}
      <Layout style={{ minWidth: 0 }}>
        <Header className="cabinet-header" style={{ background: "var(--card)", borderBottom: "1px solid var(--sidebar-border)", paddingInline: 24, minHeight: 56, height: "auto", gap: 12, flexWrap: "wrap", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          {narrow && <Button type="text" icon={<MenuIcon />} aria-label="Открыть меню" onClick={() => setMenuOpen(true)} />}
          <Typography.Title level={4} style={{ margin: 0, lineHeight: "32px", fontSize: 18 }}>
            Кабинет ОСИ
          </Typography.Title>
          <Space wrap style={{ maxWidth: "100%" }}>
            <ProfileMenu fullName={identity.fullName} onLogout={() => logout()} />
          </Space>
        </Header>
        <Content className="cabinet-content" style={{ width: "100%", padding: "24px 24px 48px" }}>
          <Suspense fallback={<LoadingPlaceholder />}>
            <Outlet key={identity.me.profile.id} />
          </Suspense>
        </Content>
      </Layout>
    </Layout>
    </DayQueueProvider>
    </CabinetSectionContext.Provider>
    </CabinetAppearanceContext.Provider>
  );
}
