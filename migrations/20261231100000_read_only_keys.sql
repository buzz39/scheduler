-- A read-only key can read the feed but cannot use the MCP tools, which post.
alter table public.api_keys add column read_only boolean not null default false;
