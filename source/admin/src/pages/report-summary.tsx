import { Alert, Typography } from "../display-ui";
import { DetailSection } from "../components/detail-section";
import type { ReportView } from "./report-types";

export function ReportSummary({ report }: { report: ReportView }) {
  return <>
    {report.is_test && <Alert type="warning" message="Тестовые данные"/>}
    {!!report.workload?.length && <DetailSection title="Загрузка исполнителей">
      {report.workload.map(row => <Typography.Paragraph key={row.person_id}>
        {row.name ?? "Имя недоступно"}: открыто {row.open}, принято за период {row.accepted}
      </Typography.Paragraph>)}
    </DetailSection>}
  </>;
}
