create table if not exists users (
  id bigint generated always as identity primary key,
  name text not null unique,
  salt text not null,
  hash text not null,
  doc text,
  version integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  token_hash text primary key,
  user_id bigint not null references users(id) on delete cascade,
  expires_at timestamptz not null
);
create index if not exists sessions_user on sessions(user_id);

create table if not exists push_subscriptions (
  endpoint text primary key,
  user_id bigint not null references users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  tz text not null,
  hour integer not null,
  last_sent text
);
create index if not exists push_user on push_subscriptions(user_id);

create table if not exists attempts (
  key text not null,
  at timestamptz not null default now()
);
create index if not exists attempts_key on attempts(key, at);

create table if not exists settings (
  key text primary key,
  value text not null
);
