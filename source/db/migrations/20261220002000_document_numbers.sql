-- Сквозная нумерация карточек. Прежние номера и версии сохраняются.
create sequence public.document_number_seq;

create function public.assign_document_number() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  prefix text := replace(new.kind, '_', '-') || '-' ||
    to_char(new.created_at at time zone 'Asia/Almaty', 'YYDDMM') || '-';
begin
  loop
    new.document_number := prefix || nextval('public.document_number_seq');
    exit when not exists (select 1 from public.document where document_number = new.document_number);
  end loop;
  return new;
end;
$$;

create trigger document_number_on_insert before insert on public.document
for each row execute function public.assign_document_number();
