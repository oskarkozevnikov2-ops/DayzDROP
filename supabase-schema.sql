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
  created_at timestamptz not null default now()
);

-- Индексы для быстрой сортировки новинок и фильтрации по категории
create index if not exists idx_products_created_at on public.products (created_at desc);
create index if not exists idx_products_category on public.products (category);

-- Включаем Row Level Security (RLS)
alter table public.products enable row level security;

-- Все посетители сайта могут читать каталог
drop policy if exists "Public read products" on public.products;
create policy "Public read products"
  on public.products for select
  using (true);

-- Только авторизованный администратор может добавлять, менять и удалять товары
drop policy if exists "Authenticated insert products" on public.products;
create policy "Authenticated insert products"
  on public.products for insert
  to authenticated
  with check (true);

drop policy if exists "Authenticated update products" on public.products;
create policy "Authenticated update products"
  on public.products for update
  to authenticated
  using (true)
  with check (true);

drop policy if exists "Authenticated delete products" on public.products;
create policy "Authenticated delete products"
  on public.products for delete
  to authenticated
  using (true);

-- Создаём публичный бакет Supabase Storage для фотографий товаров
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;

-- Политики доступа к Storage: просмотр всем, загрузка/удаление только авторизованному админу
drop policy if exists "Public read product images" on storage.objects;
create policy "Public read product images"
  on storage.objects for select
  using (bucket_id = 'product-images');

drop policy if exists "Authenticated upload product images" on storage.objects;
create policy "Authenticated upload product images"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'product-images');

drop policy if exists "Authenticated delete product images" on storage.objects;
create policy "Authenticated delete product images"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'product-images');
