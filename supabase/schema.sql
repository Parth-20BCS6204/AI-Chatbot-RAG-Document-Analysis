create extension if not exists pgcrypto;
create extension if not exists vector;

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null,
  metadata jsonb not null default '{}'::jsonb,
  embedding vector(1536) not null,
  created_at timestamptz not null default now()
);

create index if not exists documents_user_id_idx on public.documents (user_id);
create index if not exists documents_metadata_idx on public.documents using gin (metadata);
create index if not exists documents_embedding_idx
  on public.documents
  using ivfflat (embedding vector_cosine_ops)
  with (lists = 100);

alter table public.documents enable row level security;

create policy "Users can read their own documents"
  on public.documents
  for select
  using (auth.uid() = user_id);

create policy "Users can insert their own documents"
  on public.documents
  for insert
  with check (auth.uid() = user_id);

create policy "Users can delete their own documents"
  on public.documents
  for delete
  using (auth.uid() = user_id);

create or replace function public.match_documents(
  query_embedding vector(1536),
  match_count int default 8,
  match_threshold float default 0.2,
  filter_user_id uuid default null
)
returns table (
  id uuid,
  content text,
  metadata jsonb,
  similarity float
)
language sql
stable
as $$
  select
    documents.id,
    documents.content,
    documents.metadata,
    1 - (documents.embedding <=> query_embedding) as similarity
  from public.documents
  where (filter_user_id is null or documents.user_id = filter_user_id)
    and 1 - (documents.embedding <=> query_embedding) >= match_threshold
  order by documents.embedding <=> query_embedding
  limit match_count;
$$;
