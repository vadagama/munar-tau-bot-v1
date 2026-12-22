import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./index";
import { Form } from "../../admin/src/forms-ui";
import { Drawer } from "../../admin/src/interactive-ui";
import { StaffRoleForm } from "../../admin/src/pages/staff-form";
import type { StaffCard } from "../../admin/src/pages/staff-types";

const candidate: StaffCard = {
  id: "demo", full_name: "Айжан Демо", phone_e164: "+70000000000", roles: [], version: "1",
  effective_roles: [], can_edit: true, history: [], assignments: [], workload: { tasks: 0, requests: 0, schedules: 0 },
};

function StaffEditor() {
  const [form] = Form.useForm();
  const [open, setOpen] = useState(true);
  const [selected, setSelected] = useState(false);
  const [query, setQuery] = useState("");
  const [saved, setSaved] = useState(false);
  function openEditor() {
    setSelected(false);
    setSaved(false);
    setQuery("");
    form.resetFields();
    setOpen(true);
  }
  return <>
    <Button onClick={openEditor}>Добавить сотрудника</Button>
    {saved && <p role="status">Роли сохранены в примере</p>}
    <Drawer title="Добавить сотрудника" open={open} onClose={() => setOpen(false)} width="min(590px, 100vw)">
      <StaffRoleForm form={form} mode="create" card={selected ? candidate : null}
        candidates={candidate.full_name.toLowerCase().includes(query.toLowerCase()) ? [candidate] : []}
        availableRoles={["executor", "duty"]} chairmanOccupied={false} saving={false} finding={false}
        onFind={async value => setQuery(value)} onChoose={async id => setSelected(id === candidate.id)}
        onChange={() => {}} onSave={async () => { setSaved(true); setOpen(false); }} />
    </Drawer>
  </>;
}

export default { id: "staff-roles", title: "Сотрудник/Назначение ролей", component: StaffEditor } satisfies Meta<typeof StaffEditor>;
export const Create: StoryObj<typeof StaffEditor> = { name: "Выбор пользователя и ролей" };
