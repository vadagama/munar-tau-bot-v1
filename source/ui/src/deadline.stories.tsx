import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { Dayjs } from "dayjs";
import { Card, CardContent, CardHeader, CardTitle } from "./index";
import { Form } from "../../admin/src/forms-ui";
import { Button } from "../../admin/src/components/cabinet-button";
import { DeadlineDatePicker } from "../../admin/src/components/deadline-input";

function DeadlineExample({ disabled }: { disabled?: boolean }) {
  const [saved, setSaved] = useState("");
  return <Card className="max-w-lg">
    <CardHeader><CardTitle>Срок выполнения задания</CardTitle></CardHeader>
    <CardContent>
      <Form<{ due: Dayjs }> disabled={disabled} onValuesChange={() => setSaved("")}
        onFinish={({ due }) => setSaved(due.format("DD.MM.YYYY HH:mm"))}>
        <Form.Item name="due" label="Выполнить до, Алматы" rules={[{ required: true, message: "Укажите срок выполнения" }]}>
          <DeadlineDatePicker showTime timeZone="Asia/Almaty" format="DD.MM.YYYY HH:mm" />
        </Form.Item>
        <Button htmlType="submit" type="primary">Сохранить срок</Button>
      </Form>
      {saved && <p role="status">Срок сохранён · {saved} (Алматы)</p>}
    </CardContent>
  </Card>;
}

export default {
  id: "staff-deadline",
  title: "Сотрудник/Срок выполнения",
  component: DeadlineExample,
} satisfies Meta<typeof DeadlineExample>;
type Story = StoryObj<typeof DeadlineExample>;
export const Editable: Story = { name: "Ввод и быстрые сроки" };
export const Disabled: Story = { name: "Заблокированная форма", args: { disabled: true } };
