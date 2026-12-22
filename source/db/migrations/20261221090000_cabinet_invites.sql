alter table invite add column source text not null default 'owner'
  check (source in ('owner', 'cabinet'));
