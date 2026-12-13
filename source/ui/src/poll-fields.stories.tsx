import type { Meta, StoryObj } from "@storybook/react-vite";
import { BuildingAudiencePresets } from "../../admin/src/components/building-audience-presets";
import { Form, Select } from "../../admin/src/forms-ui";

const buildingOptions = [
  { value: "house-12", label: "Дом 12" },
  { value: "house-14", label: "Дом 14" },
  { value: "house-16", label: "Дом 16" },
];
const phaseByBuilding = new Map([
  ["house-12", 3],
  ["house-14", 3],
]);
const phases = [1, 2, 3, 4, 5].map(id => ({ id, name: `${id}-я очередь` }));

function PollBuildings() {
  const [form] = Form.useForm();
  return (
    <Form form={form} layout="vertical">
      <div className="my-4 [&>.cabinet-field]:mb-2">
        <Form.Item name="building_ids" label="Здания опроса" rules={[{ required: true, message: "Выберите здания" }]}>
          <Select mode="multiple" options={buildingOptions} />
        </Form.Item>
        <BuildingAudiencePresets
          form={form}
          buildingIds={buildingOptions.map(option => option.value)}
          phaseByBuilding={phaseByBuilding}
          phases={phases}
        />
      </div>
    </Form>
  );
}

const meta = {
  id: "staff-poll-fields",
  title: "Сотрудник/Опросы",
  decorators: [Story => <div className="max-w-3xl"><Story /></div>],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Buildings: Story = {
  name: "Поле с хелпером выбора очереди строительства",
  render: () => <PollBuildings />,
};
