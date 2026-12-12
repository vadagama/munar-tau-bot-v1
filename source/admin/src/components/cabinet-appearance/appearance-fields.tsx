import { useId } from "react";
import { Ban } from "lucide-react";
import { CABINET_ARTWORKS, CABINET_THEMES, type CabinetAppearance } from "../../../../core/src/domains/cabinet/appearance";
import { cabinetArtwork } from "./sidebar";
import "./appearance-fields.css";

const THEME_NAMES = { green: "Фирменная зелёная", neutral: "Графитовая" };
const ARTWORK_NAMES = { evening: "Вечер в Мунар Тау", winter: "Зимний двор", none: "Без иллюстрации" };

export function AppearanceFields({ value, onChange, disabled }: {
  value: CabinetAppearance;
  onChange: (value: CabinetAppearance) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return <div className="cabinet-appearance-fields">
    <fieldset disabled={disabled}>
      <legend>Тема кабинета</legend>
      <div className="cabinet-appearance-options">
        {CABINET_THEMES.map(theme => <label key={theme}>
          <span className="cabinet-appearance-swatch" data-palette={theme} aria-hidden="true" />
          <span className="cabinet-appearance-option-name">
            <input type="radio" name={id + "-theme"} value={theme} checked={value.theme === theme}
              onChange={() => onChange({ ...value, theme })} />
            {THEME_NAMES[theme]}
          </span>
        </label>)}
      </div>
    </fieldset>
    <fieldset disabled={disabled}>
      <legend>Иллюстрация внизу меню</legend>
      <div className="cabinet-appearance-options">
        {CABINET_ARTWORKS.map(artwork => {
          const picture = cabinetArtwork[artwork];
          return <label key={artwork}>
            <span className="cabinet-appearance-thumbnail" aria-hidden="true">
              {picture ? <img src={picture} alt="" /> : <Ban />}
            </span>
            <span className="cabinet-appearance-option-name">
              <input type="radio" name={id + "-artwork"} value={artwork} checked={value.artwork === artwork}
                onChange={() => onChange({ ...value, artwork })} />
              {ARTWORK_NAMES[artwork]}
            </span>
          </label>;
        })}
      </div>
    </fieldset>
  </div>;
}
