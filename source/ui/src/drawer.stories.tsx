import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button } from "../../admin/src/components/cabinet-button";
import { DatePicker, Form, Input } from "../../admin/src/forms-ui";
import { ActionPanel } from "../../admin/src/pages/action-panel";
import { CardDrawer } from "../../admin/src/pages/card-drawer";
import "../../admin/src/styles/cabinet.css";

function IncidentDrawer() {
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();

  function close() {
    setOpen(false);
    form.resetFields();
  }

  return <>
    <Button onClick={() => setOpen(true)}>Зарегистрировать сигнал</Button>
    <CardDrawer open={open} title="Новый инцидент" onClose={close}>
      <ActionPanel open={open} full title="Новый инцидент" form={form} onCancel={close} onOk={() => form.submit()}>
        <Form form={form} onFinish={close}>
          <Form.Item name="problem" label="Проблема" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="first_signal" label="Первый сигнал" rules={[{ required: true }]}>
            <DatePicker showTime />
          </Form.Item>
        </Form>
      </ActionPanel>
    </CardDrawer>
  </>;
}

export default {
  title: "Компоненты/Боковая панель",
  component: IncidentDrawer,
  parameters: { layout: "padded" },
} satisfies Meta<typeof IncidentDrawer>;

export const Incident: StoryObj<typeof IncidentDrawer> = { name: "Новый инцидент" };
