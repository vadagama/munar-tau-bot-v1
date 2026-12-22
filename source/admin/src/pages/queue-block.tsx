import { Badge, Card, List, Typography } from "../display-ui";
import { cabinetTokens as token } from "../lib/cabinet-theme";

import { Link } from "react-router-dom";

export interface QueueRow {
  id: string;
  number?: number;
  title?: string;
  state: string;
  building_name?: string;
}

// Блок очереди: заголовок со счётчиком, до 4 строк, ссылка «Все …».
export function QueueBlock({ title, count, to, rows, label, secondary }: {
  title: string;
  count: number;
  to: string;
  rows: QueueRow[];
  label: (row: QueueRow) => string;
  secondary?: (row: QueueRow) => string | undefined;
}) {
  return (
    <Card
      title={title}
      extra={<Badge count={count} overflowCount={99} color={token.colorTextSecondary} />}
      styles={{ body: { paddingBlock: 8 } }}
    >
      {count > 0 ? (
        <List
          size="small"
          dataSource={rows.slice(0, 4)}
          renderItem={(row) => (
            <List.Item>
              <List.Item.Meta
                title={label(row)}
                description={secondary?.(row)}
              />
            </List.Item>
          )}
        />
      ) : (
        <Typography.Text type="secondary">Пусто</Typography.Text>
      )}
      <Typography.Link>
        <Link to={to}>Открыть список →</Link>
      </Typography.Link>
    </Card>
  );
}

