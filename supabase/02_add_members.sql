-- Run AFTER you made the three logins in Supabase > Authentication > Users (see SETUP.md, step 3).
-- It lets every login that exists right now into CG BUDGETING, named after the part of the email before the @
-- (omar@cgbudgeting.app -> "Omar"). Safe to run again; it never removes anyone.

insert into public.members (user_id, name)
select id, initcap(split_part(email, '@', 1))
from auth.users
on conflict (user_id) do nothing;

select name, user_id from public.members order by name;

-- To remove someone later:  delete from public.members where name = 'Name';
-- To rename someone:        update public.members set name = 'New name' where name = 'Old name';
