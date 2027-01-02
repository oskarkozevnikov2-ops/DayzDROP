-- Универсальная таблица товаров Dayz Drop (кроссовки, одежда, аксессуары)
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('sneakers', 'hoodies', 'tshirts', 'pants', 'jackets', 'belts', 'glasses', 'bags', 'caps', 'jewelry', 'wallets', 'accessories')),
  brand text not null,
  title text not null,
  colorway text default '',
  price numeric not null check (price >= 0),
  old_price numeric,
  sizes text[] not null default '{}',
  images text[] not null default '{}',
  material text default '',
  season text default '',
  description text default '',
  in_stock boolean not null default true,
  availability_status text not null default 'in_stock' check (availability_status in ('in_stock', 'preorder', 'out_of_stock')),
  color_statuses jsonb not null default '{}'::jsonb,
  color_images jsonb not null default '{}'::jsonb,
  weight_grams integer,
  badge text not null default '',
  created_at timestamptz not null default now()
);

alter table public.products add column if not exists color_images jsonb not null default '{}'::jsonb;
alter table public.products add column if not exists weight_grams integer;
alter table public.products add column if not exists badge text not null default '';

-- Индексы для быстрой сортировки новинок и фильтрации по категории
create index if not exists idx_products_created_at on public.products (created_at desc);
create index if not exists idx_products_category on public.products (category);

-- Безопасная проверка роли администратора из защищённого JWT app_metadata (недоступно для подделки при signup)
create or replace function public.is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin';
$$;

-- Включаем Row Level Security (RLS)
alter table public.products enable row level security;

-- Все посетители сайта могут читать каталог
drop policy if exists "Public read products" on public.products;
create policy "Public read products"
  on public.products for select
  to anon, authenticated
  using (true);

-- Только администратор (app_metadata.role = 'admin') может добавлять, менять и удалять товары
drop policy if exists "Authenticated insert products" on public.products;
drop policy if exists "Admin insert products" on public.products;
create policy "Admin insert products"
  on public.products for insert
  to authenticated
  with check ((select public.is_admin()));

drop policy if exists "Authenticated update products" on public.products;
drop policy if exists "Admin update products" on public.products;
create policy "Admin update products"
  on public.products for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "Authenticated delete products" on public.products;
drop policy if exists "Admin delete products" on public.products;
create policy "Admin delete products"
  on public.products for delete
  to authenticated
  using ((select public.is_admin()));

-- Создаём публичный бакет Supabase Storage для фотографий товаров
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;

-- Политики доступа к Storage: просмотр всем, загрузка/обновление/удаление только администратору
drop policy if exists "Public read product images" on storage.objects;
create policy "Public read product images"
  on storage.objects for select
  using (bucket_id = 'product-images');

drop policy if exists "Authenticated upload product images" on storage.objects;
drop policy if exists "Admin upload product images" on storage.objects;
create policy "Admin upload product images"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'product-images' and (select public.is_admin()));

drop policy if exists "Admin update product images" on storage.objects;
create policy "Admin update product images"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'product-images' and (select public.is_admin()))
  with check (bucket_id = 'product-images' and (select public.is_admin()));

drop policy if exists "Authenticated delete product images" on storage.objects;
drop policy if exists "Admin delete product images" on storage.objects;
create policy "Admin delete product images"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'product-images' and (select public.is_admin()));

-- Отзывы клиентов (управляются через админ-панель)
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  author text not null,
  city text not null default '',
  rating integer not null default 5 check (rating between 1 and 5),
  text text not null,
  photo_url text not null default '',
  proof_url text not null default '',
  review_date text not null default '',
  created_at timestamptz not null default now()
);

alter table public.reviews add column if not exists proof_url text not null default '';

create index if not exists idx_reviews_created_at on public.reviews (created_at desc);
alter table public.reviews enable row level security;

drop policy if exists "Public read reviews" on public.reviews;
create policy "Public read reviews" on public.reviews for select to anon, authenticated using (true);
drop policy if exists "Authenticated insert reviews" on public.reviews;
drop policy if exists "Admin insert reviews" on public.reviews;
create policy "Admin insert reviews" on public.reviews for insert to authenticated with check ((select public.is_admin()));
drop policy if exists "Authenticated update reviews" on public.reviews;
drop policy if exists "Admin update reviews" on public.reviews;
create policy "Admin update reviews" on public.reviews for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "Authenticated delete reviews" on public.reviews;
drop policy if exists "Admin delete reviews" on public.reviews;
create policy "Admin delete reviews" on public.reviews for delete to authenticated using ((select public.is_admin()));

-- DAYZDROP FIND — заявки на поиск по фото
create table if not exists public.find_requests (
  id uuid primary key default gen_random_uuid(),
  request_code text not null unique,
  client_id text not null,
  client_name text not null default '',
  client_contact text not null default '',
  photo_url text not null,
  comment text not null default '',
  status text not null default 'new' check (status in ('new', 'searching', 'found', 'ordered', 'closed')),
  offer jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_find_requests_created_at on public.find_requests (created_at desc);
create index if not exists idx_find_requests_client_id on public.find_requests (client_id);
alter table public.find_requests enable row level security;

drop policy if exists "Client read own find_requests" on public.find_requests;
create policy "Client read own find_requests" on public.find_requests for select to anon
  using (char_length(client_id) >= 12 and client_id = coalesce(current_setting('request.headers', true)::jsonb->>'x-client-id', ''));
drop policy if exists "Client insert own find_requests" on public.find_requests;
create policy "Client insert own find_requests" on public.find_requests for insert to anon
  with check (char_length(client_id) >= 12 and offer is null and client_id = coalesce(current_setting('request.headers', true)::jsonb->>'x-client-id', ''));
drop policy if exists "Client update own find_requests" on public.find_requests;
create policy "Client update own find_requests" on public.find_requests for update to anon
  using (char_length(client_id) >= 12 and client_id = coalesce(current_setting('request.headers', true)::jsonb->>'x-client-id', ''))
  with check (char_length(client_id) >= 12 and client_id = coalesce(current_setting('request.headers', true)::jsonb->>'x-client-id', ''));
drop policy if exists "Admin all find_requests" on public.find_requests;
create policy "Admin all find_requests" on public.find_requests for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create or replace function public.protect_find_request_fields()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if not public.is_admin() then
    if new.offer is distinct from old.offer
       or new.request_code is distinct from old.request_code
       or new.client_id is distinct from old.client_id
       or new.photo_url is distinct from old.photo_url then
      raise exception 'Forbidden field modification';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protect_find_request_fields on public.find_requests;
create trigger trg_protect_find_request_fields before update on public.find_requests
  for each row execute function public.protect_find_request_fields();

-- Чат внутри Mini App
create table if not exists public.chat_threads (
  id uuid primary key default gen_random_uuid(),
  client_id text not null unique,
  client_name text not null default 'Клиент',
  client_contact text not null default '',
  topic text not null default 'Общий вопрос',
  last_message text not null default '',
  last_message_at timestamptz not null default now(),
  unread_admin integer not null default 0,
  unread_client integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_chat_threads_last_msg on public.chat_threads (last_message_at desc);
alter table public.chat_threads enable row level security;

drop policy if exists "Client read own chat_threads" on public.chat_threads;
create policy "Client read own chat_threads" on public.chat_threads for select to anon
  using (char_length(client_id) >= 12 and client_id = coalesce(current_setting('request.headers', true)::jsonb->>'x-client-id', ''));
drop policy if exists "Client insert own chat_threads" on public.chat_threads;
create policy "Client insert own chat_threads" on public.chat_threads for insert to anon
  with check (char_length(client_id) >= 12 and client_id = coalesce(current_setting('request.headers', true)::jsonb->>'x-client-id', ''));
drop policy if exists "Client update own chat_threads" on public.chat_threads;
create policy "Client update own chat_threads" on public.chat_threads for update to anon
  using (char_length(client_id) >= 12 and client_id = coalesce(current_setting('request.headers', true)::jsonb->>'x-client-id', ''))
  with check (char_length(client_id) >= 12 and client_id = coalesce(current_setting('request.headers', true)::jsonb->>'x-client-id', ''));
drop policy if exists "Admin all chat_threads" on public.chat_threads;
create policy "Admin all chat_threads" on public.chat_threads for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.chat_threads(id) on delete cascade,
  sender text not null check (sender in ('client', 'manager', 'system')),
  message_type text not null default 'text' check (message_type in ('text', 'image', 'find_request', 'offer')),
  body text not null default '',
  image_url text not null default '',
  payload jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_chat_messages_thread_created on public.chat_messages (thread_id, created_at asc);
alter table public.chat_messages enable row level security;

drop policy if exists "Client read own chat_messages" on public.chat_messages;
create policy "Client read own chat_messages" on public.chat_messages for select to anon
  using (exists (select 1 from public.chat_threads t where t.id = chat_messages.thread_id and char_length(t.client_id) >= 12 and t.client_id = coalesce(current_setting('request.headers', true)::jsonb->>'x-client-id', '')));
drop policy if exists "Client insert own chat_messages" on public.chat_messages;
create policy "Client insert own chat_messages" on public.chat_messages for insert to anon
  with check (sender in ('client', 'system') and message_type in ('text', 'image', 'find_request') and exists (select 1 from public.chat_threads t where t.id = chat_messages.thread_id and char_length(t.client_id) >= 12 and t.client_id = coalesce(current_setting('request.headers', true)::jsonb->>'x-client-id', '')));
drop policy if exists "Admin all chat_messages" on public.chat_messages;
create policy "Admin all chat_messages" on public.chat_messages for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- Бакет для загрузок клиентов и фото отзывов
insert into storage.buckets (id, name, public)
values ('dayz-uploads', 'dayz-uploads', true)
on conflict (id) do nothing;

drop policy if exists "Public read dayz-uploads" on storage.objects;
create policy "Public read dayz-uploads" on storage.objects for select to anon, authenticated using (bucket_id = 'dayz-uploads');
drop policy if exists "Public insert dayz-uploads" on storage.objects;
create policy "Public insert dayz-uploads" on storage.objects for insert to anon, authenticated with check (bucket_id = 'dayz-uploads');
drop policy if exists "Authenticated delete dayz-uploads" on storage.objects;
drop policy if exists "Admin delete dayz-uploads" on storage.objects;
create policy "Admin delete dayz-uploads" on storage.objects for delete to authenticated using (bucket_id = 'dayz-uploads' and (select public.is_admin()));
