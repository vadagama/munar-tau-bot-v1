import { Form, Input } from "../forms-ui";

export function ClarificationQuestionField() {
  return <Form.Item name="question" label="Конкретный вопрос" rules={[{ required: true, whitespace: true }]}>
    <Input.TextArea />
  </Form.Item>;
}
