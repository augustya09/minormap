-- Postgres regular expressions allow at most 255 repetitions, so the length goes in its own test.
alter table mm.posts drop constraint posts_url_check;
alter table mm.posts add constraint posts_url_check check (url ~ '^https://[^\s<>"]{3,}$' and length(url) <= 500);
alter table mm.resources drop constraint resources_url_check;
alter table mm.resources add constraint resources_url_check check (url ~ '^https://[^\s<>"]{3,}$' and length(url) <= 500);
