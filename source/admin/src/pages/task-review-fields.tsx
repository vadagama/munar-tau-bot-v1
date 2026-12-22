import { Checkbox, Form, Input } from "../forms-ui";
import { DeadlineInput } from "../components/deadline-input";

const required = [{ required: true, message: "Заполните поле" }];

export function TaskReviewFields({ action, report, accepted }: {
  action: string | null;
  report?: Record<string, unknown>;
  accepted?: boolean;
}) {
  return <>
    {action === "approve" && (
      <>
        <Form.Item
          name="result_checked"
          valuePropName="checked"
          rules={[{
            validator: (_, v) =>
              v
                ? Promise.resolve()
                : Promise.reject(new Error("Подтвердите проверку")),
          }]}
        >
          <Checkbox>Результат и чек-лист проверены</Checkbox>
        </Form.Item>
        {((report?.missing_evidence as string[]) ?? []).map((
          id,
          i,
        ) => (
          <div key={id}>
            <Form.Item
              name={["evidence_decisions", i, "requirement_id"]}
              initialValue={id}
              hidden
            >
              <Input />
            </Form.Item>
            <Form.Item
              name={["evidence_decisions", i, "reason"]}
              label={`Решение по отсутствующему доказательству: ${id}`}
              rules={required}
            >
              <Input.TextArea />
            </Form.Item>
          </div>
        ))}
      </>
    )}
    {action === "return" && (
      <>
        <Form.Item
          name="expected_result"
          label="Ожидаемый результат исправления"
          extra={accepted ? "Укажите также, как возврат повлияет на зависимые задания." : undefined}
          rules={[...required, { whitespace: true, message: "Опишите ожидаемый результат исправления" }]}
        >
          <Input.TextArea />
        </Form.Item>
        <Form.Item
          name="rework_due_at"
          label="Срок исправления"
          rules={required}
        >
          <DeadlineInput />
        </Form.Item>
      </>
    )}
  </>;
}
