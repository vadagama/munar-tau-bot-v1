-- Карточка исключается из реестра. Версии, вложения и история остаются
-- доступны существующим ссылкам на утверждённые комплекты.
alter table public.document add column deleted_at timestamptz;
