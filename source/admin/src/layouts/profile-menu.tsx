import { UserRound } from "lucide-react";
import { Button } from "../components/cabinet-button";
import { Dropdown } from "../interactive-ui";

export function ProfileMenu({ fullName, onLogout }: { fullName?: string | null; onLogout: () => void }) {
  const initials = fullName?.trim().split(/\s+/u).slice(0, 2)
    .map(part => part.match(/\p{L}/u)?.[0]?.toLocaleUpperCase("ru") ?? "").join("");
  return <Dropdown trigger={["click"]} menu={{ items: [
    { key: "name", label: fullName ?? "Профиль", disabled: true },
    { key: "logout", label: "Выйти", onClick: onLogout },
  ] }}>
    <Button className="cabinet-profile-trigger" size="icon" aria-label="Профиль"
      icon={initials ? undefined : <UserRound aria-hidden="true" />}>{initials}</Button>
  </Dropdown>;
}
