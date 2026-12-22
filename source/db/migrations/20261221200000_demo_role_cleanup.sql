alter table system_role_approval
  drop constraint system_role_approval_operation_check,
  add constraint system_role_approval_operation_check check (operation in (
    'correct_demo_chairman', 'grant_root', 'revoke_root',
    'correct_demo_and_grant_root', 'correct_demo_owner_and_close_operator'
  ));
