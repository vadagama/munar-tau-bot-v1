// Supabase records the OIDC subject as provider_id and retains allowlisted,
// verified Telegram claims under identity_data.custom_claims. Telegram Bot API
// uses the separate numeric id, so provider_id is never a lookup key for it.
export const VERIFIED_TELEGRAM_IDENTITY = `
  select i.user_id,
         case when claim.telegram_id ~ '^[1-9][0-9]{0,15}$' then
           case when claim.telegram_id::bigint < 4503599627370496 then claim.telegram_id::bigint end
         end as telegram_id
    from auth.identities i
    cross join lateral (select i.identity_data #>> '{custom_claims,id}' as telegram_id) claim
   where i.user_id = $1 and i.provider = 'custom:telegram'
     and i.identity_data ->> 'iss' = 'https://oauth.telegram.org'
     and i.identity_data ->> 'sub' = i.provider_id
     and not exists (
       select 1 from auth.identities other where other.user_id = i.user_id and other.id <> i.id
     )
`;
