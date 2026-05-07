from __future__ import annotations

import base64
import hashlib
import json
import os
import secrets
import sqlite3
from dataclasses import dataclass
from datetime import datetime, timezone
from math import sqrt
from pathlib import Path
from typing import Any, AsyncIterator, Optional
from uuid import uuid4

import httpx
from dotenv import load_dotenv
from fastembed import TextEmbedding
from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

load_dotenv()

TARGET_CHUNK_SIZE = 1200
CHUNK_OVERLAP = 180
DEFAULT_CHAT_MODEL = "gpt-4.1-mini"
DEFAULT_EMBEDDING_MODEL = "text-embedding-3-small"
OPENAI_API_BASE = "https://api.openai.com/v1"


def env(name: str, fallback: Optional[str] = None) -> Optional[str]:
    return os.getenv(name) or fallback


SUPABASE_URL = env("SUPABASE_URL", env("NEXT_PUBLIC_SUPABASE_URL"))
SUPABASE_ANON_KEY = env("SUPABASE_ANON_KEY", env("NEXT_PUBLIC_SUPABASE_ANON_KEY"))
SUPABASE_SERVICE_ROLE_KEY = env("SUPABASE_SERVICE_ROLE_KEY")
OPENAI_API_KEY = env("OPENAI_API_KEY")
OPENAI_CHAT_MODEL = env("OPENAI_CHAT_MODEL", DEFAULT_CHAT_MODEL)
OPENAI_EMBEDDING_MODEL = env("OPENAI_EMBEDDING_MODEL", DEFAULT_EMBEDDING_MODEL)
AZURE_OPENAI_API_KEY = env("AZURE_OPENAI_API_KEY")
AZURE_OPENAI_ENDPOINT = env("AZURE_OPENAI_ENDPOINT")
AZURE_OPENAI_CHAT_DEPLOYMENT = env("AZURE_OPENAI_CHAT_DEPLOYMENT", env("AZURE_OPENAI_DEPLOYMENT"))
AZURE_OPENAI_EMBEDDING_DEPLOYMENT = env("AZURE_OPENAI_EMBEDDING_DEPLOYMENT")
LOCAL_EMBEDDING_MODEL = env("LOCAL_EMBEDDING_MODEL", "BAAI/bge-small-en-v1.5")
API_VERSION = env("API_VERSION", "2024-10-21")
LOCAL_DATABASE_PATH = env("LOCAL_DATABASE_PATH", "backend/local.db")
USE_SUPABASE = all([SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY])
_local_embedding_model: Optional[TextEmbedding] = None


def required(value: Optional[str], label: str) -> str:
    if not value:
        raise RuntimeError(f"Missing required environment variable: {label}")
    return value


if not OPENAI_API_KEY and not (AZURE_OPENAI_API_KEY and AZURE_OPENAI_ENDPOINT):
    raise RuntimeError(
        "Configure either OPENAI_API_KEY or the Azure OpenAI environment variables."
    )


@dataclass
class AuthenticatedUser:
    id: str
    email: Optional[str]


class ChatMessage(BaseModel):
    id: str
    role: str
    content: str


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(default_factory=list)


class AuthRequest(BaseModel):
    email: str
    password: str


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def normalize_endpoint(endpoint: str) -> str:
    return endpoint.rstrip("/")


def get_origins() -> list[str]:
    raw = env("FRONTEND_ORIGIN", "http://localhost:3000,http://127.0.0.1:3000") or ""
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


app = FastAPI(title="RAG Studio API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_origins(),
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-RAG-Sources"],
)


def get_db() -> sqlite3.Connection:
    db_path = Path(required(LOCAL_DATABASE_PATH, "LOCAL_DATABASE_PATH"))
    db_path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(db_path)
    connection.row_factory = sqlite3.Row
    return connection


def init_local_db() -> None:
    if USE_SUPABASE:
        return

    with get_db() as connection:
        connection.executescript(
            """
            create table if not exists users (
              id text primary key,
              email text not null unique,
              password_hash text not null,
              password_salt text not null,
              created_at text not null
            );

            create table if not exists sessions (
              token text primary key,
              user_id text not null,
              created_at text not null,
              foreign key (user_id) references users(id) on delete cascade
            );

            create table if not exists documents (
              id text primary key,
              user_id text not null,
              file_id text not null,
              file_name text not null,
              file_size integer not null,
              mime_type text not null,
              chunk_index integer not null,
              total_chunks integer not null,
              uploaded_at text not null,
              content text not null,
              embedding_json text not null,
              created_at text not null
            );

            create index if not exists documents_user_file_idx on documents (user_id, file_id);
            create index if not exists sessions_user_idx on sessions (user_id);
            """
        )


init_local_db()


async def get_http_client() -> AsyncIterator[httpx.AsyncClient]:
    timeout = httpx.Timeout(connect=10.0, read=120.0, write=120.0, pool=60.0)
    async with httpx.AsyncClient(timeout=timeout) as client:
        yield client


def hash_password(password: str, salt: Optional[str] = None) -> tuple[str, str]:
    actual_salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        actual_salt.encode("utf-8"),
        120000,
    ).hex()
    return actual_salt, digest


def verify_password(password: str, salt: str, expected_hash: str) -> bool:
    _, digest = hash_password(password, salt)
    return secrets.compare_digest(digest, expected_hash)


def create_local_session(connection: sqlite3.Connection, user_id: str) -> str:
    token = secrets.token_urlsafe(32)
    connection.execute(
        "insert into sessions (token, user_id, created_at) values (?, ?, ?)",
        (token, user_id, now_iso()),
    )
    connection.commit()
    return token


def local_user_from_token(token: str) -> Optional[AuthenticatedUser]:
    with get_db() as connection:
        row = connection.execute(
            """
            select users.id, users.email
            from sessions
            join users on users.id = sessions.user_id
            where sessions.token = ?
            """,
            (token,),
        ).fetchone()

    if not row:
        return None

    return AuthenticatedUser(id=row["id"], email=row["email"])


async def get_current_user(
    authorization: Optional[str] = Header(default=None),
    client: httpx.AsyncClient = Depends(get_http_client),
) -> AuthenticatedUser:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing bearer token.")

    token = authorization.removeprefix("Bearer ").strip()

    if not USE_SUPABASE:
        user = local_user_from_token(token)
        if not user:
            raise HTTPException(status_code=401, detail="Invalid or expired session.")
        return user

    response = await client.get(
        f"{required(SUPABASE_URL, 'SUPABASE_URL')}/auth/v1/user",
        headers={
            "apikey": required(SUPABASE_ANON_KEY, "SUPABASE_ANON_KEY"),
            "Authorization": f"Bearer {token}",
        },
    )

    if response.status_code != 200:
        raise HTTPException(status_code=401, detail="Invalid or expired session.")

    data = response.json()
    return AuthenticatedUser(id=data["id"], email=data.get("email"))


def service_headers() -> dict[str, str]:
    service_role = required(SUPABASE_SERVICE_ROLE_KEY, "SUPABASE_SERVICE_ROLE_KEY")
    return {
        "apikey": service_role,
        "Authorization": f"Bearer {service_role}",
        "Content-Type": "application/json",
    }


async def supabase_select_documents(
    client: httpx.AsyncClient,
    user_id: str,
) -> list[dict[str, Any]]:
    response = await client.get(
        f"{required(SUPABASE_URL, 'SUPABASE_URL')}/rest/v1/documents",
        headers=service_headers(),
        params={
            "select": "created_at,metadata",
            "user_id": f"eq.{user_id}",
            "order": "created_at.desc",
        },
    )
    response.raise_for_status()
    return response.json()


async def supabase_insert_documents(
    client: httpx.AsyncClient,
    rows: list[dict[str, Any]],
) -> None:
    response = await client.post(
        f"{required(SUPABASE_URL, 'SUPABASE_URL')}/rest/v1/documents",
        headers={**service_headers(), "Prefer": "return=minimal"},
        json=rows,
    )
    response.raise_for_status()


async def supabase_delete_document(
    client: httpx.AsyncClient,
    user_id: str,
    file_id: str,
) -> None:
    response = await client.delete(
        f"{required(SUPABASE_URL, 'SUPABASE_URL')}/rest/v1/documents",
        headers={**service_headers(), "Prefer": "return=minimal"},
        params={
            "user_id": f"eq.{user_id}",
            "metadata->>file_id": f"eq.{file_id}",
        },
    )
    response.raise_for_status()


async def supabase_match_documents(
    client: httpx.AsyncClient,
    user_id: str,
    query_embedding: list[float],
) -> list[dict[str, Any]]:
    response = await client.post(
        f"{required(SUPABASE_URL, 'SUPABASE_URL')}/rest/v1/rpc/match_documents",
        headers=service_headers(),
        json={
            "filter_user_id": user_id,
            "match_count": 8,
            "match_threshold": 0.2,
            "query_embedding": vector_to_string(query_embedding),
        },
    )
    response.raise_for_status()
    return response.json()


def split_markdown(markdown: str) -> list[str]:
    normalized = markdown.replace("\r\n", "\n").strip()
    if not normalized:
        return []

    blocks = [block.strip() for block in normalized.split("\n\n") if block.strip()]
    chunks: list[str] = []
    current = ""

    for block in blocks:
        candidate = f"{current}\n\n{block}" if current else block
        if len(candidate) <= TARGET_CHUNK_SIZE:
            current = candidate
            continue

        if current:
            chunks.append(current)

        if len(block) <= TARGET_CHUNK_SIZE:
            current = block
            continue

        start = 0
        while start < len(block):
            end = start + TARGET_CHUNK_SIZE
            chunks.append(block[start:end])
            start += TARGET_CHUNK_SIZE - CHUNK_OVERLAP
        current = ""

    if current:
        chunks.append(current)

    return chunks


def vector_to_string(vector: list[float]) -> str:
    return "[" + ",".join(str(value) for value in vector) + "]"


def encode_sources(sources: list[dict[str, Any]]) -> str:
    payload = json.dumps(sources).encode("utf-8")
    return base64.urlsafe_b64encode(payload).decode("utf-8").rstrip("=")


def group_documents(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    documents: list[dict[str, Any]] = []
    seen: set[str] = set()

    for row in rows:
        metadata = row.get("metadata") or {}
        file_id = metadata.get("file_id")
        if not file_id or file_id in seen:
            continue

        seen.add(file_id)
        documents.append(
            {
                "fileId": file_id,
                "fileName": metadata.get("file_name", "Untitled.md"),
                "fileSize": int(metadata.get("file_size", 0)),
                "totalChunks": int(metadata.get("total_chunks", 1)),
                "uploadedAt": metadata.get("uploaded_at", row.get("created_at")),
            }
        )

    return documents


def local_list_documents(user_id: str) -> list[dict[str, Any]]:
    with get_db() as connection:
        rows = connection.execute(
            """
            select
              file_id,
              file_name,
              file_size,
              total_chunks,
              uploaded_at,
              max(created_at) as created_at
            from documents
            where user_id = ?
            group by file_id, file_name, file_size, total_chunks, uploaded_at
            order by uploaded_at desc
            """,
            (user_id,),
        ).fetchall()

    return [
        {
            "fileId": row["file_id"],
            "fileName": row["file_name"],
            "fileSize": int(row["file_size"]),
            "totalChunks": int(row["total_chunks"]),
            "uploadedAt": row["uploaded_at"] or row["created_at"],
        }
        for row in rows
    ]


def local_insert_documents(user_id: str, rows: list[dict[str, Any]]) -> None:
    with get_db() as connection:
        connection.executemany(
            """
            insert into documents (
              id, user_id, file_id, file_name, file_size, mime_type,
              chunk_index, total_chunks, uploaded_at, content, embedding_json, created_at
            ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    str(uuid4()),
                    user_id,
                    row["metadata"]["file_id"],
                    row["metadata"]["file_name"],
                    int(row["metadata"]["file_size"]),
                    row["metadata"]["mime_type"],
                    int(row["metadata"]["chunk_index"]),
                    int(row["metadata"]["total_chunks"]),
                    row["metadata"]["uploaded_at"],
                    row["content"],
                    json.dumps(row["embedding"]),
                    now_iso(),
                )
                for row in rows
            ],
        )
        connection.commit()


def local_delete_document(user_id: str, file_id: str) -> None:
    with get_db() as connection:
        connection.execute(
            "delete from documents where user_id = ? and file_id = ?",
            (user_id, file_id),
        )
        connection.commit()


def cosine_similarity(left: list[float], right: list[float]) -> float:
    dot = sum(a * b for a, b in zip(left, right))
    left_norm = sqrt(sum(a * a for a in left))
    right_norm = sqrt(sum(b * b for b in right))
    if left_norm == 0 or right_norm == 0:
        return 0.0
    return dot / (left_norm * right_norm)


def local_match_documents(user_id: str, query_embedding: list[float]) -> list[dict[str, Any]]:
    with get_db() as connection:
        rows = connection.execute(
            """
            select file_id, file_name, file_size, mime_type, chunk_index, total_chunks,
                   uploaded_at, content, embedding_json
            from documents
            where user_id = ?
            """,
            (user_id,),
        ).fetchall()

    matches: list[dict[str, Any]] = []
    for row in rows:
        embedding = json.loads(row["embedding_json"])
        similarity = cosine_similarity(query_embedding, embedding)
        if similarity < 0.2:
            continue

        matches.append(
            {
                "content": row["content"],
                "metadata": {
                    "file_id": row["file_id"],
                    "file_name": row["file_name"],
                    "file_size": int(row["file_size"]),
                    "mime_type": row["mime_type"],
                    "chunk_index": int(row["chunk_index"]),
                    "total_chunks": int(row["total_chunks"]),
                    "uploaded_at": row["uploaded_at"],
                },
                "similarity": similarity,
            }
        )

    matches.sort(key=lambda item: item["similarity"], reverse=True)
    return matches[:8]


def build_system_prompt(context: str) -> str:
    return "\n".join(
        [
            "You are a sharp RAG assistant.",
            "Answer using the provided context when it is relevant.",
            "If the context is incomplete, say what is missing instead of inventing facts.",
            "Prefer clear markdown with short sections and bullets when helpful.",
            "",
            "Context:",
            context or "No relevant context was retrieved.",
        ]
    )


def provider_error_message(error: Exception) -> str:
    if isinstance(error, httpx.HTTPStatusError):
        try:
            payload = error.response.json()
            if isinstance(payload, dict):
                detail = payload.get("error")
                if isinstance(detail, dict):
                    return str(detail.get("message") or detail)
                if detail:
                    return str(detail)
        except Exception:
            pass
        return error.response.text or str(error)

    return str(error)


def get_local_embedding_model() -> TextEmbedding:
    global _local_embedding_model

    if _local_embedding_model is None:
        _local_embedding_model = TextEmbedding(
            model_name=required(LOCAL_EMBEDDING_MODEL, "LOCAL_EMBEDDING_MODEL")
        )

    return _local_embedding_model


async def create_embedding_batch(
    client: httpx.AsyncClient,
    inputs: list[str],
) -> list[list[float]]:
    if AZURE_OPENAI_API_KEY and AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_EMBEDDING_DEPLOYMENT:
        deployment = required(
            AZURE_OPENAI_EMBEDDING_DEPLOYMENT,
            "AZURE_OPENAI_EMBEDDING_DEPLOYMENT",
        )
        response = await client.post(
            f"{normalize_endpoint(required(AZURE_OPENAI_ENDPOINT, 'AZURE_OPENAI_ENDPOINT'))}/openai/deployments/{deployment}/embeddings",
            params={"api-version": API_VERSION},
            headers={
                "api-key": required(AZURE_OPENAI_API_KEY, "AZURE_OPENAI_API_KEY"),
                "Content-Type": "application/json",
            },
            json={"input": inputs},
        )
    elif OPENAI_API_KEY:
        response = await client.post(
            f"{OPENAI_API_BASE}/embeddings",
            headers={
                "Authorization": f"Bearer {required(OPENAI_API_KEY, 'OPENAI_API_KEY')}",
                "Content-Type": "application/json",
            },
            json={"model": OPENAI_EMBEDDING_MODEL, "input": inputs},
        )

        response.raise_for_status()
        data = response.json()
        return [item["embedding"] for item in data["data"]]

    model = get_local_embedding_model()
    return [list(vector.tolist()) for vector in model.embed(inputs)]


async def create_embeddings(
    client: httpx.AsyncClient,
    inputs: list[str],
) -> list[list[float]]:
    vectors: list[list[float]] = []
    for index in range(0, len(inputs), 32):
        vectors.extend(await create_embedding_batch(client, inputs[index : index + 32]))
    return vectors


def create_chat_request(messages: list[ChatMessage], system_prompt: str) -> dict[str, Any]:
    conversation = [{"role": "system", "content": system_prompt}] + [
        {"role": message.role, "content": message.content} for message in messages
    ]

    if AZURE_OPENAI_API_KEY and AZURE_OPENAI_ENDPOINT:
        deployment = required(
            AZURE_OPENAI_CHAT_DEPLOYMENT,
            "AZURE_OPENAI_CHAT_DEPLOYMENT or AZURE_OPENAI_DEPLOYMENT",
        )
        return {
            "url": f"{normalize_endpoint(required(AZURE_OPENAI_ENDPOINT, 'AZURE_OPENAI_ENDPOINT'))}/openai/deployments/{deployment}/chat/completions",
            "params": {"api-version": API_VERSION},
            "headers": {
                "api-key": required(AZURE_OPENAI_API_KEY, "AZURE_OPENAI_API_KEY"),
                "Content-Type": "application/json",
            },
            "json": {"messages": conversation, "stream": True, "temperature": 0.2},
        }

    return {
        "url": f"{OPENAI_API_BASE}/chat/completions",
        "params": None,
        "headers": {
            "Authorization": f"Bearer {required(OPENAI_API_KEY, 'OPENAI_API_KEY')}",
            "Content-Type": "application/json",
        },
        "json": {
            "model": OPENAI_CHAT_MODEL,
            "messages": conversation,
            "stream": True,
            "temperature": 0.2,
        },
    }


async def stream_chat_text(
    messages: list[ChatMessage],
    system_prompt: str,
) -> AsyncIterator[bytes]:
    request = create_chat_request(messages, system_prompt)
    buffer = ""
    timeout = httpx.Timeout(connect=10.0, read=120.0, write=120.0, pool=60.0)

    async with httpx.AsyncClient(timeout=timeout) as stream_client:
        async with stream_client.stream(
            "POST",
            request["url"],
            params=request["params"],
            headers=request["headers"],
            json=request["json"],
        ) as response:
            response.raise_for_status()

            async for chunk in response.aiter_text():
                buffer += chunk
                events = buffer.split("\n\n")
                buffer = events.pop() or ""

                for event in events:
                    for raw_line in event.splitlines():
                        line = raw_line.strip()
                        if not line.startswith("data:"):
                            continue

                        payload = line[5:].strip()
                        if not payload:
                            continue

                        if payload == "[DONE]":
                            return

                        try:
                            data = json.loads(payload)
                        except json.JSONDecodeError:
                            continue

                        choices = data.get("choices") or []
                        delta = ((choices[0] or {}).get("delta") or {}).get("content") if choices else None

                        if isinstance(delta, str):
                            yield delta.encode("utf-8")
                        elif isinstance(delta, list):
                            for part in delta:
                                if part.get("type") == "text" and part.get("text"):
                                    yield part["text"].encode("utf-8")


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "mode": "supabase" if USE_SUPABASE else "local"}


@app.post("/api/auth/signup")
async def auth_signup(payload: AuthRequest) -> JSONResponse:
    if USE_SUPABASE:
        return JSONResponse(
            {"error": "Local auth is disabled because Supabase mode is enabled."},
            status_code=400,
        )

    email = payload.email.strip().lower()
    password = payload.password.strip()

    if not email or len(password) < 6:
        raise HTTPException(status_code=400, detail="Email and a 6+ character password are required.")

    with get_db() as connection:
        existing = connection.execute(
            "select id from users where email = ?",
            (email,),
        ).fetchone()
        if existing:
            raise HTTPException(status_code=400, detail="An account with this email already exists.")

        user_id = str(uuid4())
        salt, password_hash = hash_password(password)
        connection.execute(
            "insert into users (id, email, password_hash, password_salt, created_at) values (?, ?, ?, ?, ?)",
            (user_id, email, password_hash, salt, now_iso()),
        )
        token = create_local_session(connection, user_id)

    return JSONResponse({"token": token, "user": {"id": user_id, "email": email}})


@app.post("/api/auth/signin")
async def auth_signin(payload: AuthRequest) -> JSONResponse:
    if USE_SUPABASE:
        return JSONResponse(
            {"error": "Local auth is disabled because Supabase mode is enabled."},
            status_code=400,
        )

    email = payload.email.strip().lower()
    password = payload.password.strip()

    with get_db() as connection:
        row = connection.execute(
            "select id, email, password_hash, password_salt from users where email = ?",
            (email,),
        ).fetchone()
        if not row or not verify_password(password, row["password_salt"], row["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid email or password.")

        token = create_local_session(connection, row["id"])

    return JSONResponse({"token": token, "user": {"id": row["id"], "email": row["email"]}})


@app.get("/api/auth/me")
async def auth_me(
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    return {"user": {"id": user.id, "email": user.email}}


@app.post("/api/auth/signout")
async def auth_signout(
    authorization: Optional[str] = Header(default=None),
) -> JSONResponse:
    if not authorization or not authorization.startswith("Bearer "):
        return JSONResponse({"success": True})

    if USE_SUPABASE:
        return JSONResponse({"success": True})

    token = authorization.removeprefix("Bearer ").strip()
    with get_db() as connection:
        connection.execute("delete from sessions where token = ?", (token,))
        connection.commit()

    return JSONResponse({"success": True})


@app.get("/api/documents")
async def list_documents(
    user: AuthenticatedUser = Depends(get_current_user),
    client: httpx.AsyncClient = Depends(get_http_client),
) -> dict[str, list[dict[str, Any]]]:
    if USE_SUPABASE:
        rows = await supabase_select_documents(client, user.id)
        return {"documents": group_documents(rows)}

    return {"documents": local_list_documents(user.id)}


@app.post("/api/documents")
async def ingest_documents(
    files: list[UploadFile] = File(...),
    user: AuthenticatedUser = Depends(get_current_user),
    client: httpx.AsyncClient = Depends(get_http_client),
) -> JSONResponse:
    try:
        if not files:
            raise HTTPException(status_code=400, detail="No files uploaded.")

        created_files: list[dict[str, Any]] = []

        for file in files:
            if not file.filename or not file.filename.lower().endswith(".md"):
                raise HTTPException(
                    status_code=400,
                    detail=f"Unsupported file type for {file.filename or 'unknown file'}.",
                )

            raw_bytes = await file.read()
            content = raw_bytes.decode("utf-8", errors="ignore")
            chunks = split_markdown(content)
            if not chunks:
                continue

            vectors = await create_embeddings(client, chunks)
            file_id = str(uuid4())
            uploaded_at = now_iso()
            rows = [
                {
                    "user_id": user.id,
                    "content": chunk,
                    "metadata": {
                        "file_id": file_id,
                        "file_name": file.filename,
                        "file_size": len(raw_bytes),
                        "mime_type": file.content_type or "text/markdown",
                        "chunk_index": index,
                        "total_chunks": len(chunks),
                        "uploaded_at": uploaded_at,
                    },
                    "embedding": vectors[index],
                }
                for index, chunk in enumerate(chunks)
            ]

            if USE_SUPABASE:
                supabase_rows = [
                    {
                        "user_id": row["user_id"],
                        "content": row["content"],
                        "metadata": row["metadata"],
                        "embedding": vector_to_string(row["embedding"]),
                    }
                    for row in rows
                ]
                await supabase_insert_documents(client, supabase_rows)
            else:
                local_insert_documents(user.id, rows)

            created_files.append(
                {"fileId": file_id, "fileName": file.filename, "chunks": len(chunks)}
            )

        return JSONResponse({"success": True, "files": created_files})
    except HTTPException as error:
        raise error
    except Exception as error:
        return JSONResponse(
            {"error": provider_error_message(error)},
            status_code=500,
        )


@app.delete("/api/documents/{file_id}")
async def delete_document(
    file_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    client: httpx.AsyncClient = Depends(get_http_client),
) -> JSONResponse:
    if USE_SUPABASE:
        await supabase_delete_document(client, user.id, file_id)
    else:
        local_delete_document(user.id, file_id)

    return JSONResponse({"success": True})


@app.post("/api/chat")
async def chat(
    payload: ChatRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    client: httpx.AsyncClient = Depends(get_http_client),
) -> StreamingResponse:
    try:
        messages = [message for message in payload.messages if message.content.strip()]
        last_user_message = next(
            (message for message in reversed(messages) if message.role == "user"),
            None,
        )

        if not last_user_message:
            raise HTTPException(status_code=400, detail="A user message is required.")

        [query_embedding] = await create_embeddings(client, [last_user_message.content])
        matches = (
            await supabase_match_documents(client, user.id, query_embedding)
            if USE_SUPABASE
            else local_match_documents(user.id, query_embedding)
        )

        context = "\n\n".join(
            [
                f"Source {index + 1} ({(match.get('metadata') or {}).get('file_name', f'Document {index + 1}')}, score {float(match.get('similarity', 0)):.2f}):\n{match.get('content', '')}"
                for index, match in enumerate(matches)
            ]
        )

        sources = [
            {
                "id": f"{(match.get('metadata') or {}).get('file_id', index)}-{index}",
                "fileName": (match.get("metadata") or {}).get("file_name", "Untitled"),
                "similarity": round(float(match.get("similarity", 0)), 3),
            }
            for index, match in enumerate(matches)
        ]

        return StreamingResponse(
            stream_chat_text(messages, build_system_prompt(context)),
            media_type="text/plain",
            headers={"X-RAG-Sources": encode_sources(sources)},
        )
    except HTTPException as error:
        raise error
    except Exception as error:
        return JSONResponse(
            {"error": provider_error_message(error)},
            status_code=500,
        )
