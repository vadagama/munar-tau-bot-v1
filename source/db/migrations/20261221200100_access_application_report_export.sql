-- REP-05, ZAY: добавляем отчёт по заявкам в общую очередь экспорта.
alter table public.report_export_job
  drop constraint report_export_job_kind_check,
  add constraint report_export_job_kind_check
    check (kind in ('requests','tasks','incidents','applications'));
