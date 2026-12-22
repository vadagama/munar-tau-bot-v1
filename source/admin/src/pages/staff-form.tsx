import { Alert, Typography } from "../display-ui";
import { Checkbox, Form, type FormInstance, Input, Select } from "../forms-ui";
import { Button } from "../components/cabinet-button";
import { effectiveRoles, ROLE_LABELS } from "../../../core/src/pdp/roles";
import type { StaffRole } from "../../../core/src/pdp/types";
import { type StaffCard, staffRoleLabels, type StaffRow } from "./staff-types";
const required = [{ required: true, message: "Заполните поле" }];
export function StaffRoleForm(
  {
    form,
    mode,
    card,
    saving,
    finding,
    candidates,
    availableRoles,
    chairmanOccupied,
    onSave,
    onFind,
    onChoose,
    onChange,
  }: {
    form: FormInstance;
    mode: "create" | "edit" | "remove" | null;
    card: StaffCard | null;
    saving: boolean;
    finding: boolean;
    candidates: StaffRow[];
    availableRoles: StaffRole[];
    chairmanOccupied: boolean;
    onSave: (values: { roles: StaffRole[]; reason: string }) => Promise<void>;
    onFind: (query: string) => Promise<void>;
    onChoose: (id: string) => Promise<void>;
    onChange: () => void;
  },
) {
  const selectedRoles = Form.useWatch("roles", form) as StaffRole[] | undefined;
  const existing = card?.roles ?? [];
  const appointing = selectedRoles?.includes("chairman") ?? false;
  const onlyChairmanAvailable = availableRoles.length === 1 && availableRoles[0] === "chairman";
  const otherRolesChanged = existing.some((role) => !selectedRoles?.includes(role)) ||
    selectedRoles?.some((role) => role !== "chairman" && !existing.includes(role));
  return (
    <Form
      form={form}
      layout="vertical"
      onFinish={(values) => void onSave(values)}
      disabled={saving}
      onValuesChange={() => {
        onChange();
      }}
    >
      {mode === "create" && (
        <Form.Item
          name="person_id"
          label="Зарегистрированный пользователь"
          rules={required}
        >
          <Select
            showSearch
            filterOption={false}
            loading={finding}
            onSearch={(search) => void onFind(search)}
            onChange={(id) => void onChoose(id)}
            notFoundContent="Подходящих пользователей не найдено"
            options={candidates.map((p) => ({
              value: p.id,
              label: `${p.full_name} · ${p.phone_e164}`,
            }))}
          />
        </Form.Item>
      )}
      {mode !== "remove" && (
        <Form.Item
          name="roles"
          label="Роли"
          rules={[{
            validator: (_, v) =>
              v?.length
                ? Promise.resolve()
                : Promise.reject(new Error("Выберите хотя бы одну роль")),
          }]}
        >
          <Checkbox.Group
            options={[...new Set([...availableRoles, ...existing])].map((value) => ({
              disabled: !availableRoles.includes(value) ||
                (value === "chairman" ? !appointing && (chairmanOccupied || otherRolesChanged) : appointing),
              value,
              label: ROLE_LABELS[value],
            }))}
          />
        </Form.Item>
      )}
      {mode !== "remove" && chairmanOccupied && availableRoles.includes("chairman") && (
        <Typography.Paragraph type="secondary">
          В ОСИ уже есть назначение председателя. Смена председателя требует отдельной передачи полномочий.
        </Typography.Paragraph>
      )}
      {mode !== "remove" && !!selectedRoles?.length && (
        <Typography.Paragraph type="secondary">
          С учётом наследования:{" "}
          {staffRoleLabels(effectiveRoles(selectedRoles))}
        </Typography.Paragraph>
      )}
      {mode === "remove" && (
        <Alert
          type="warning"
          showIcon
          message="Будут сняты все служебные роли. Профиль жителя и история сохранятся."
          description={`Открытые обязанности. Задания: ${
            card?.workload.tasks ?? 0
          }; обращения: ${card?.workload.requests ?? 0}; расписания: ${
            card?.workload.schedules ?? 0
          }. Они останутся видны администратору, заместителю и председателю ОСИ для передачи.`}
        />
      )}
      <Form.Item name="reason" label={appointing ? "Основание назначения (номер и дата проверенного документа)" : "Причина изменения"} rules={required}>
        <Input.TextArea maxLength={1000} rows={3} />
      </Form.Item>
      <Button
        htmlType="submit"
        type="primary"
        danger={mode === "remove"}
        loading={saving}
        disabled={!card || finding || !card.can_edit ||
          (appointing && chairmanOccupied) ||
          (mode !== "remove" && onlyChairmanAvailable && !appointing)}
      >
        {mode === "create"
          ? "Добавить сотрудника"
          : mode === "remove"
          ? "Прекратить полномочия"
          : "Сохранить роли"}
      </Button>
    </Form>
  );
}
