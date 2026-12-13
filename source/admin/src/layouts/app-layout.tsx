import { Alert, Badge, Space, Typography } from "../display-ui";
import { EmulationRoleSelect } from "./emulation-role-select";
import { PAGE_REFRESH_EVENT, usePageRefresh } from "../lib/use-page-refresh";
import { DayQueueProvider, useDayQueue } from "../lib/day-queue";
import { Menu as MenuIcon, UserRound } from "lucide-react";
import { useMobile } from "../lib/use-mobile";
import { useEffect, useState } from "react";
import { cabinetTokens as token } from "../lib/cabinet-theme";
import { initiativesEnabled } from "../lib/cabinet-features";
import { Drawer, Dropdown, Layout } from "../interactive-ui";
import { Button } from "../components/cabinet-button";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useLogout } from "@refinedev/core";

import {
  canSeeAudit,
  canSeeAssistantSettings,
  canSeeTasks,
  canSeeTemplates,
  canUseEmulation,
  useCabinetIdentity,
} from "../lib/identity";
import { isAndroidStaff } from "../lib/env";
import { apiFetch } from "../lib/api";
import { CabinetSidebar } from "../components/cabinet-appearance/sidebar";
import { cabinetSection, cabinetSections, CabinetSectionContext } from "../components/cabinet-appearance/section-icon";
import { CabinetAppearanceContext, useCabinetAppearance } from "../lib/cabinet-appearance";
import { CABINET_APPEARANCE_EDIT_ROLES, DEFAULT_CABINET_APPEARANCE } from "../../../core/src/domains/cabinet/appearance";

const { Header, Sider, Content } = Layout;

// Баннер режима эмуляции (Task 7, HLD 10.8): имя персоны и пометка
// журналирования; завершение сеанса — DELETE /v1/emulation/sessions/{id}.
function EmulationBanner() {
  const { identity } = useCabinetIdentity();
  const emulation = identity?.me.emulation;
  if (!emulation) return null;
  return (
    <Alert
      type="warning"
      showIcon
      style={{ marginBottom: 16 }}
      message={`Режим эмуляции: вы действуете от имени «${identity.me.person.full_name}» (тестовая персона)`}
      description={`Все действия журналируются с реальным аккаунтом (${emulation.real_person_full_name}). Привилегированные действия в эмуляции недоступны.`}
      action={
        <Button
          danger
          size="small"
          onClick={async () => {
            await apiFetch(`/v1/emulation/sessions/${emulation.session_id}`, {
              method: "DELETE",
            });
            window.location.reload();
          }}
        >
          Завершить эмуляцию
        </Button>
      }
    />
  );
}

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
  const { identity, roles, refreshIdentity } = useCabinetIdentity();
  usePageRefresh(refreshIdentity);
  const { mutate: logout } = useLogout();
  const queue = useDayQueue();
  const fullName = identity?.fullName;
  const initials = fullName?.trim().split(/\s+/u).slice(0, 2)
    .map(part => part.match(/\p{L}/u)?.[0]?.toLocaleUpperCase("ru") ?? "").join("");
  const appearance = useCabinetAppearance(!!identity && (canSeeTasks(roles) || !!identity.me.emulation));
  const canEditAppearance = !identity?.me.emulation && !identity?.me.person.is_test &&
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

  const manager = roles.some(role => ["chairman", "administrator", "deputy"].includes(role));
  const canConfigureApplications = !identity?.me.emulation && roles.some(role => role === "chairman" || role === "administrator");
  const settings = [
    ...(canEditAppearance ? [{ key: "/settings/appearance", label: cabinetSections["/settings/appearance"].label }] : []),
    ...(manager ? [{ key: "/registry-import", label: cabinetSections["/registry-import"].label }] : []),
    ...(manager && !identity?.me.emulation ? [{ key: "/settings/requests", label: cabinetSections["/settings/requests"].label }] : []),
    ...(canConfigureApplications ? [{ key: "/settings/access-applications", label: cabinetSections["/settings/access-applications"].label }] : []),
    // ADR-021: настройки ассистента — вне эмуляции (privileged).
    ...(canSeeAssistantSettings(roles) && !identity?.me.emulation ? [{ key: "/settings/assistant", label: cabinetSections["/settings/assistant"].label }] : []),
    ...(canSeeTemplates(roles) ? [
      { key: "/time-rules", label: cabinetSections["/time-rules"].label },
      { key: "/templates", label: cabinetSections["/templates"].label },
    ] : []),
    ...(canUseEmulation(roles) || identity?.me.emulation ? [{ key: "/emulation", label: cabinetSections["/emulation"].label }] : []),
  ];
  const items = [
    { key: "/", label: <MenuLabel label={cabinetSections["/"].label} count={0} /> },
    ...(isAndroidStaff && canSeeTasks(roles) ? [{ key: "/work", label: cabinetSections["/work"].label }] : []),
    ...(roles.some(role => ["chairman", "administrator", "deputy", "executor", "duty"].includes(role))
      ? [{ key: "/access-applications", label: cabinetSections["/access-applications"].label }] : []),
    { key: "/requests", label: <MenuLabel label={cabinetSections["/requests"].label} count={queue.requestsNew.length + queue.requestsAction.length} /> },
    ...(canSeeTasks(roles) ? [{ key: "/tasks", label: <MenuLabel label={cabinetSections["/tasks"].label} count={queue.tasksAccept.length + queue.tasksReview.length} /> }] : []),
    ...(manager ? [{ key: "works", label: cabinetSections["works"].label, children: [
      { key: "/common-works", label: cabinetSections["/common-works"].label },
      { key: "/job-templates", label: cabinetSections["/job-templates"].label },
    ] }] : []),
    { key: "/incidents", label: <MenuLabel label={cabinetSections["/incidents"].label} count={queue.incidentsAction.length} /> },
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
    ...(!manager && roles.includes("tech_admin") ? [{ key: "/registrations", label: cabinetSections["/registrations"].label }] : []),
    { key: "notifications", label: cabinetSections["notifications"].label, children: [
      ...(manager ? [{ key: "/notifications/failures", label: cabinetSections["/notifications/failures"].label }] : []),
      { key: "/notifications/preferences", label: cabinetSections["/notifications/preferences"].label },
    ] },
    ...(canSeeAudit(roles) ? [{ key: "/audit", label: cabinetSections["/audit"].label }] : []),
    ...(settings.length ? [{ key: "settings", label: cabinetSections["settings"].label, children: settings }] : []),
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
            {!narrow && identity?.me.emulation && <EmulationRoleSelect
              key={identity.me.profile.id} profileId={identity.me.profile.id}
              onSwitched={refreshIdentity} />}
            <Dropdown trigger={["click"]} menu={{ items: [
              { key: "name", label: fullName ?? "Профиль", disabled: true },
              { key: "logout", label: "Выйти", onClick: () => logout() },
            ] }}>
              <Button className="cabinet-profile-trigger" size="icon" type="text" aria-label="Профиль"
                icon={initials ? undefined : <UserRound aria-hidden="true" />}>{initials}</Button>
            </Dropdown>
          </Space>
        </Header>
        {narrow && identity?.me.emulation && <div className="mobile-emulation-switch"><EmulationRoleSelect key={identity.me.profile.id} profileId={identity.me.profile.id} onSwitched={refreshIdentity} /></div>}
        <Content className="cabinet-content" style={{ width: "100%", padding: "24px 24px 48px" }}>
          <EmulationBanner />
          <Outlet key={location.pathname === "/emulation" ? "emulation" : identity?.me.profile.id} />
        </Content>
      </Layout>
    </Layout>
    </DayQueueProvider>
    </CabinetSectionContext.Provider>
    </CabinetAppearanceContext.Provider>
  );
}
