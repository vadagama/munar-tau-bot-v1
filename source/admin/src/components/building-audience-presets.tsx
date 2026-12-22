import { Space } from "../display-ui";
import { Form, type FormInstance } from "../forms-ui";
import { Button } from "./cabinet-button";

export function BuildingAudiencePresets({ form, buildingIds, phaseByBuilding, phases, disabled }: {
  form: FormInstance;
  buildingIds: string[];
  phaseByBuilding: ReadonlyMap<string, unknown>;
  phases: readonly { id: number; name: string }[];
  disabled?: boolean;
}) {
  const selected = new Set(Form.useWatch<string[]>("building_ids", form) ?? []);
  const presets = [
    ...phases.map(phase => ({
      key: phase.id,
      label: phase.name,
      ids: buildingIds.filter(id => phaseByBuilding.get(id) === phase.id),
    })),
    { key: "all", label: "Все", ids: buildingIds },
  ];
  return <Space wrap role="group" aria-label="Быстрый выбор зданий">
    {presets.map(({ key, label, ids }) => {
      const active = ids.length > 0 && ids.length === selected.size && ids.every(id => selected.has(id));
      return <Button key={key} size="small" type={active ? "primary" : "default"} aria-pressed={active}
        disabled={disabled || ids.length === 0} onClick={() => form.setFieldValue("building_ids", ids)}>
        {label}
      </Button>;
    })}
  </Space>;
}
