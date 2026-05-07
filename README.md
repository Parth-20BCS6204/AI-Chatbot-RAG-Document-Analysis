# RAG Studio

# Demo Videos

🎥 [Watch Demo Video 1](https://drive.google.com/file/d/1vdDLzr-WcBSZAtplhgRAT7CUqOd9_saH/view)

🎥 [Watch Demo Video 2](https://drive.google.com/file/d/12IF9-x9Ke840Xlxe-VRpb03et4Fw5Dfg/view)


A modern RAG app with:

- Frontend: Next.js 14 + Tailwind + Framer Motion
- Backend: FastAPI
- Database: Supabase Postgres + pgvector
- Auth: Supabase email/password
- AI: OpenAI or Azure OpenAI compatible embeddings/chat

## Chosen architecture

The frontend is intentionally kept in Next.js because it gives us a polished app-router UI with strong component ergonomics. The backend is now fully handled by FastAPI under `backend/`, which owns:

- Markdown ingestion
- Chunking
- Embedding generation
- Vector retrieval
- Streaming chat responses

## Directory structure

```text
.
├── app
│   ├── (app)
│   │   └── dashboard
│   │       └── page.tsx
│   ├── (auth)
│   │   └── login
│   │       └── page.tsx
│   ├── globals.css
│   ├── layout.tsx
│   ├── loading.tsx
│   └── page.tsx
├── backend
│   ├── app
│   │   ├── __init__.py
│   │   └── main.py
│   └── requirements.txt
├── components
│   ├── chat-interface.tsx
│   ├── dashboard-shell.tsx
│   ├── documents-panel.tsx
│   ├── file-uploader.tsx
│   ├── loading-screen.tsx
│   └── login-form.tsx
├── lib
│   ├── api.ts
│   ├── rag.ts
│   ├── supabase
│   │   └── client.ts
│   ├── types.ts
│   └── utils.ts
├── supabase
│   └── schema.sql
├── .env.example
├── next.config.mjs
├── package.json
├── postcss.config.js
├── tailwind.config.ts
└── tsconfig.json
```

## SQL schema

```sql
create extension if not exists vector;

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null,
  metadata jsonb not null default '{}'::jsonb,
  embedding vector(1536) not null,
  created_at timestamptz not null default now()
);
```

The complete schema, indexes, RLS policies, and `match_documents` RPC live in [supabase/schema.sql](/Users/parth/Downloads/new%20code%20challenge/supabase/schema.sql).

## Environment variables

Set these in `.env` or split them between the frontend and backend as needed:

```bash
# Frontend
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
NEXT_PUBLIC_FASTAPI_URL=http://127.0.0.1:8000

# Backend / FastAPI
SUPABASE_URL=...
SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
FRONTEND_ORIGIN=http://localhost:3000

# Direct OpenAI
OPENAI_API_KEY=...
OPENAI_CHAT_MODEL=gpt-4.1-mini
OPENAI_EMBEDDING_MODEL=text-embedding-3-small

# Azure OpenAI
AZURE_OPENAI_API_KEY=...
AZURE_OPENAI_ENDPOINT=...
API_VERSION=2024-10-21
AZURE_OPENAI_CHAT_DEPLOYMENT=...
AZURE_OPENAI_EMBEDDING_DEPLOYMENT=...
```

## Run locally

1. Apply the SQL in [supabase/schema.sql](/Users/parth/Downloads/new%20code%20challenge/supabase/schema.sql).
2. Install frontend deps with `npm install`.
3. Install backend deps with `python3 -m pip install -r backend/requirements.txt`.
4. Start FastAPI with `npm run dev:backend`.
5. Start the frontend with `npm run dev:frontend`.

## Important components

- [components/file-uploader.tsx](/Users/parth/Downloads/new%20code%20challenge/components/file-uploader.tsx): drag-and-drop Markdown ingestion UI.
- [components/chat-interface.tsx](/Users/parth/Downloads/new%20code%20challenge/components/chat-interface.tsx): centered streaming chat with markdown rendering.
- [backend/app/main.py](/Users/parth/Downloads/new%20code%20challenge/backend/app/main.py): FastAPI endpoints for documents and chat.

## Notes

- The documents table stores one row per chunk, while `metadata.file_id` groups chunks into a single uploaded file.
- The frontend authenticates with Supabase and sends the access token to FastAPI as a bearer token.
- FastAPI supports both direct OpenAI keys and Azure OpenAI-style deployment env vars.
