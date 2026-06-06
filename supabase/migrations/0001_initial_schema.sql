create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  display_name text,
  avatar_url text,
  home_zip text,
  preferred_store_id text,
  locale text default 'en-US',
  voice_locale text default 'en-US',
  dietary_preferences text[] default '{}',
  allergies text[] default '{}',
  product_preferences jsonb default '{}'::jsonb,
  default_budget_cents int,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.shopping_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  utterance text not null,
  intent_type text not null,
  status text not null,
  servings int,
  budget_cents int,
  destination text,
  due_at timestamptz,
  parsed_intent jsonb,
  confidence numeric,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.research_sources (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references public.shopping_tasks(id) on delete cascade,
  provider text default 'firecrawl',
  firecrawl_job_id text,
  url text,
  title text,
  source_type text,
  extracted_json jsonb,
  markdown_excerpt text,
  confidence numeric,
  created_at timestamptz default now()
);

create table if not exists public.required_items (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references public.shopping_tasks(id) on delete cascade,
  normalized_name text not null,
  display_name text not null,
  category text,
  quantity numeric,
  unit text,
  optional boolean default false,
  constraints text[] default '{}',
  source_urls text[] default '{}',
  confidence numeric,
  created_at timestamptz default now()
);

create table if not exists public.product_candidates (
  id uuid primary key default gen_random_uuid(),
  required_item_id uuid references public.required_items(id) on delete cascade,
  kroger_product_id text,
  upc text,
  name text,
  brand text,
  size text,
  price_cents int,
  image_url text,
  fulfillment text[] default '{}',
  confidence numeric,
  match_reason text,
  substitution_level text,
  raw_product jsonb,
  created_at timestamptz default now()
);

create table if not exists public.carts (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references public.shopping_tasks(id) on delete cascade,
  user_id uuid not null,
  status text not null,
  total_estimate_cents int,
  kroger_synced boolean default false,
  kroger_synced_at timestamptz,
  checkout_status text default 'review_required',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid references public.carts(id) on delete cascade,
  required_item_id uuid references public.required_items(id),
  product_candidate_id uuid references public.product_candidates(id),
  quantity numeric not null,
  unit_price_cents int,
  selected boolean default true,
  user_modified boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.agent_events (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references public.shopping_tasks(id) on delete cascade,
  agent_name text not null,
  event_type text not null,
  user_visible_message text,
  payload jsonb,
  latency_ms int,
  created_at timestamptz default now()
);

create table if not exists public.tool_calls (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references public.shopping_tasks(id) on delete cascade,
  tool_name text not null,
  request jsonb,
  response jsonb,
  status text,
  error_message text,
  latency_ms int,
  created_at timestamptz default now()
);

alter table public.profiles enable row level security;
alter table public.shopping_tasks enable row level security;
alter table public.research_sources enable row level security;
alter table public.required_items enable row level security;
alter table public.product_candidates enable row level security;
alter table public.carts enable row level security;
alter table public.cart_items enable row level security;
alter table public.agent_events enable row level security;
alter table public.tool_calls enable row level security;

create policy "profiles are user owned"
  on public.profiles for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "shopping tasks are user owned"
  on public.shopping_tasks for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "carts are user owned"
  on public.carts for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "research sources follow task ownership"
  on public.research_sources for all
  using (
    exists (
      select 1 from public.shopping_tasks
      where shopping_tasks.id = research_sources.task_id
      and shopping_tasks.user_id = auth.uid()
    )
  );

create policy "required items follow task ownership"
  on public.required_items for all
  using (
    exists (
      select 1 from public.shopping_tasks
      where shopping_tasks.id = required_items.task_id
      and shopping_tasks.user_id = auth.uid()
    )
  );

create policy "product candidates follow required item ownership"
  on public.product_candidates for all
  using (
    exists (
      select 1
      from public.required_items
      join public.shopping_tasks on shopping_tasks.id = required_items.task_id
      where required_items.id = product_candidates.required_item_id
      and shopping_tasks.user_id = auth.uid()
    )
  );

create policy "cart items follow cart ownership"
  on public.cart_items for all
  using (
    exists (
      select 1 from public.carts
      where carts.id = cart_items.cart_id
      and carts.user_id = auth.uid()
    )
  );

create policy "agent events follow task ownership"
  on public.agent_events for all
  using (
    exists (
      select 1 from public.shopping_tasks
      where shopping_tasks.id = agent_events.task_id
      and shopping_tasks.user_id = auth.uid()
    )
  );

create policy "tool calls follow task ownership"
  on public.tool_calls for all
  using (
    exists (
      select 1 from public.shopping_tasks
      where shopping_tasks.id = tool_calls.task_id
      and shopping_tasks.user_id = auth.uid()
    )
  );

create index if not exists idx_shopping_tasks_user_created
  on public.shopping_tasks(user_id, created_at desc);

create index if not exists idx_research_sources_task
  on public.research_sources(task_id);

create index if not exists idx_required_items_task
  on public.required_items(task_id);

create index if not exists idx_product_candidates_required_item
  on public.product_candidates(required_item_id);

create index if not exists idx_cart_items_cart
  on public.cart_items(cart_id);

create index if not exists idx_agent_events_task_created
  on public.agent_events(task_id, created_at);

create index if not exists idx_tool_calls_task_created
  on public.tool_calls(task_id, created_at);
