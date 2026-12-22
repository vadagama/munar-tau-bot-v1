import type { ComponentProps, ReactNode } from "react";
import type { CabinetAppearance } from "../../../../core/src/domains/cabinet/appearance";
import { BrandLogo } from "@munar/client/brand-logo";
import { Menu } from "../../interactive-ui/navigation";
import evening from "./artwork/evening.webp";
import winter from "./artwork/winter.webp";
import { SectionIcon } from "./section-icon";
import "./sidebar.css";

export const cabinetArtwork = { evening, winter, none: undefined };

type MenuEntry = ComponentProps<typeof Menu>["items"][number];

function addIcons(entries: MenuEntry[]): MenuEntry[] {
  return entries.map(entry => ({
    ...entry,
    label: <><SectionIcon section={entry.key} /><span className="cabinet-navigation__label">{entry.label}</span></>,
    children: entry.children && addIcons(entry.children),
  }));
}

export function CabinetSidebar({ appearance, items, active, onNavigate }: {
  appearance: CabinetAppearance;
  items: MenuEntry[];
  active: string;
  onNavigate: (key: string) => void;
}) {
  const group = items.find(item => item.children?.some(child => child.key === active))?.key;

  return <SidebarSurface appearance={appearance}>
    <Menu key={group} items={addIcons(items)} selectedKeys={[active]}
      defaultOpenKeys={group ? [group] : []} onClick={({ key }) => onNavigate(key)} />
  </SidebarSurface>;
}

function SidebarSurface({ appearance, children }: { appearance: CabinetAppearance; children: ReactNode }) {
  const picture = cabinetArtwork[appearance.artwork];
  return <div className="cabinet-navigation" data-palette={appearance.theme}>
    <div className="cabinet-navigation__brand">
      <BrandLogo size={31} caption="Кабинет ОСИ" color="var(--cabinet-nav-icon)" textColor="var(--cabinet-nav-text)" />
    </div>
    <div className="cabinet-navigation__scroll">{children}</div>
    {picture && <img className="cabinet-navigation__picture" src={picture} alt="" />}
  </div>;
}
