from __future__ import annotations

import asyncio
import hashlib
import json
import os
import random
import re
import secrets
import shutil
import sqlite3
import string
import threading
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx
import pytesseract
from cryptography.fernet import Fernet, InvalidToken
from fastapi import BackgroundTasks, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps, UnidentifiedImageError


ROOT = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("DATA_DIR", "./data")).resolve()
UPLOAD_DIR = DATA_DIR / "imports"
DB_PATH = DATA_DIR / "exampractice.sqlite3"
COOKIE_NAME = "exampractice_session"
SESSION_DAYS = 30
MAX_IMAGES = 50
MAX_IMAGE_BYTES = 20 * 1024 * 1024
MAX_AI_CHARS = 14500
ALLOWED_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}

DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
if os.environ.get("TESSERACT_CMD"):
    pytesseract.pytesseract.tesseract_cmd = os.environ["TESSERACT_CMD"]


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat()


@contextmanager
def db():
    conn = sqlite3.connect(DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with db() as conn:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY,
                username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('admin','user')),
                disabled INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                explanation_language TEXT NOT NULL DEFAULT 'zh',
                ui_language TEXT NOT NULL DEFAULT 'zh'
            );
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS banks (
                id INTEGER PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS questions (
                id INTEGER PRIMARY KEY,
                bank_id INTEGER NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
                kind TEXT NOT NULL CHECK(kind IN ('single','multiple','fill','short')),
                stem TEXT NOT NULL,
                options_json TEXT NOT NULL DEFAULT '[]',
                answers_json TEXT NOT NULL DEFAULT '[]',
                explanation TEXT NOT NULL DEFAULT '',
                explanation_zh TEXT NOT NULL DEFAULT '',
                explanation_ja TEXT NOT NULL DEFAULT '',
                explanation_en TEXT NOT NULL DEFAULT '',
                source TEXT NOT NULL DEFAULT 'manual',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS attempts (
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
                attempts INTEGER NOT NULL DEFAULT 0,
                correct_count INTEGER NOT NULL DEFAULT 0,
                wrong_count INTEGER NOT NULL DEFAULT 0,
                correct_streak INTEGER NOT NULL DEFAULT 0,
                last_attempt_at TEXT,
                PRIMARY KEY(user_id, question_id)
            );
            CREATE TABLE IF NOT EXISTS wrong_question_dismissals (
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
                dismissed_at TEXT NOT NULL,
                PRIMARY KEY(user_id, question_id)
            );
            CREATE TABLE IF NOT EXISTS practice_sessions (
                user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                bank_ids_json TEXT NOT NULL,
                mode TEXT NOT NULL DEFAULT 'random',
                seen_json TEXT NOT NULL DEFAULT '[]',
                current_question_id INTEGER,
                current_result_json TEXT NOT NULL DEFAULT '',
                question_count INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS ai_settings (
                id INTEGER PRIMARY KEY CHECK(id = 1),
                base_url TEXT NOT NULL,
                model TEXT NOT NULL,
                api_key_ciphertext TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS import_jobs (
                id TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                bank_id INTEGER NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
                status TEXT NOT NULL DEFAULT 'queued',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                ai_status TEXT NOT NULL DEFAULT 'idle',
                ai_processed INTEGER NOT NULL DEFAULT 0,
                ai_total INTEGER NOT NULL DEFAULT 0,
                ai_error TEXT NOT NULL DEFAULT '',
                ai_source_item_ids_json TEXT NOT NULL DEFAULT '[]',
                ai_acknowledged INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS import_items (
                id TEXT PRIMARY KEY,
                job_id TEXT NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
                filename TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'queued',
                text TEXT NOT NULL DEFAULT '',
                error TEXT NOT NULL DEFAULT '',
                sort_order INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS import_drafts (
                id TEXT PRIMARY KEY,
                job_id TEXT NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
                question_json TEXT NOT NULL,
                source_item_ids_json TEXT NOT NULL DEFAULT '[]',
                validation_errors_json TEXT NOT NULL DEFAULT '[]',
                status TEXT NOT NULL DEFAULT 'pending',
                attempts INTEGER NOT NULL DEFAULT 1,
                sort_order INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS explanation_translation_jobs (
                id INTEGER PRIMARY KEY CHECK(id=1),
                status TEXT NOT NULL DEFAULT 'idle',
                processed INTEGER NOT NULL DEFAULT 0,
                total INTEGER NOT NULL DEFAULT 0,
                error TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_banks_user ON banks(user_id);
            CREATE INDEX IF NOT EXISTS idx_questions_bank ON questions(bank_id, id);
            CREATE INDEX IF NOT EXISTS idx_import_user ON import_jobs(user_id, created_at);
            """
        )
        job_columns = {row["name"] for row in conn.execute("PRAGMA table_info(import_jobs)")}
        for name, definition in (("ai_status", "TEXT NOT NULL DEFAULT 'idle'"),
                                 ("ai_processed", "INTEGER NOT NULL DEFAULT 0"),
                                 ("ai_total", "INTEGER NOT NULL DEFAULT 0"),
                                 ("ai_error", "TEXT NOT NULL DEFAULT ''"),
                                 ("ai_source_item_ids_json", "TEXT NOT NULL DEFAULT '[]'"),
                                 ("ai_acknowledged", "INTEGER NOT NULL DEFAULT 0")):
            if name not in job_columns:
                conn.execute(f"ALTER TABLE import_jobs ADD COLUMN {name} {definition}")
        user_columns = {row["name"] for row in conn.execute("PRAGMA table_info(users)")}
        if "explanation_language" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN explanation_language TEXT NOT NULL DEFAULT 'zh'")
        if "ui_language" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN ui_language TEXT NOT NULL DEFAULT 'zh'")
        question_columns = {row["name"] for row in conn.execute("PRAGMA table_info(questions)")}
        for name in ("explanation_zh", "explanation_ja", "explanation_en"):
            if name not in question_columns:
                conn.execute(f"ALTER TABLE questions ADD COLUMN {name} TEXT NOT NULL DEFAULT ''")
        root = conn.execute("SELECT id FROM users WHERE role='admin' LIMIT 1").fetchone()
        initial_password = os.environ.get("ROOT_INITIAL_PASSWORD", "").strip()
        if not root and initial_password:
            conn.execute(
                "INSERT INTO users(username,password_hash,role,created_at) VALUES(?,?,?,?)",
                ("root", hash_password(initial_password), "admin", utcnow()),
            )
        conn.execute("DELETE FROM sessions WHERE expires_at < ?", (utcnow(),))


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 360_000)
    return f"{salt.hex()}${digest.hex()}"


def verify_password(password: str, encoded: str) -> bool:
    try:
        salt_hex, digest_hex = encoded.split("$", 1)
        actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), 360_000)
        return secrets.compare_digest(actual.hex(), digest_hex)
    except (ValueError, TypeError):
        return False


def password_valid(value: Any) -> bool:
    return isinstance(value, str) and 10 <= len(value) <= 256


def fernet() -> Fernet:
    key = os.environ.get("API_KEY_ENCRYPTION_KEY", "")
    if not key:
        raise HTTPException(503, "API Key 加密密钥尚未配置，请检查 .env。")
    try:
        return Fernet(key.encode("ascii"))
    except (ValueError, UnicodeEncodeError):
        raise HTTPException(503, "API_KEY_ENCRYPTION_KEY 格式无效，请保留 start.ps1 生成的值。")


def row_dict(row: sqlite3.Row | None) -> dict[str, Any] | None:
    return dict(row) if row else None


def parse_json(value: str, fallback: Any = None) -> Any:
    try:
        return json.loads(value)
    except (ValueError, TypeError):
        return fallback


def require_user(request: Request, admin: bool = False) -> sqlite3.Row:
    raw = request.cookies.get(COOKIE_NAME)
    if not raw:
        raise HTTPException(401, "请先登录。")
    token_hash = hashlib.sha256(raw.encode()).hexdigest()
    with db() as conn:
        row = conn.execute(
            "SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.disabled=0",
            (token_hash, utcnow()),
        ).fetchone()
    if not row:
        raise HTTPException(401, "登录已过期，请重新登录。")
    if admin and row["role"] != "admin":
        raise HTTPException(403, "此操作仅限 root 管理员。")
    return row


def require_bank(conn: sqlite3.Connection, bank_id: int, user_id: int) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM banks WHERE id=? AND user_id=?", (bank_id, user_id)).fetchone()
    if not row:
        raise HTTPException(404, "题库不存在。")
    return row


def question_public(row: sqlite3.Row, reveal: bool = False) -> dict[str, Any]:
    explanations = {language: str(row[f"explanation_{language}"] or "") for language in ("zh", "ja", "en")}
    result = {
        "id": row["id"], "bank_id": row["bank_id"], "kind": row["kind"], "stem": row["stem"],
        "options": parse_json(row["options_json"], []), "explanation": row["explanation"],
        "explanations": explanations,
        "source": row["source"], "created_at": row["created_at"], "updated_at": row["updated_at"],
    }
    if reveal:
        result["answers"] = parse_json(row["answers_json"], [])
    return result


def clean_question(payload: dict[str, Any], language: str = "zh") -> dict[str, Any]:
    kind = str(payload.get("kind", "single"))
    if kind not in {"single", "multiple", "fill", "short"}:
        raise HTTPException(422, "不支持的题型。")
    stem = str(payload.get("stem", "")).strip()
    if not stem or len(stem) > 30_000:
        raise HTTPException(422, "题干不能为空，且不能超过 30000 个字符。")
    options = payload.get("options", [])
    answers = payload.get("answers", [])
    if not isinstance(options, list) or not isinstance(answers, list):
        raise HTTPException(422, "选项与答案必须使用列表格式。")
    normalized_options: list[dict[str, str]] = []
    for index, option in enumerate(options):
        if isinstance(option, dict):
            key = str(option.get("key") or string.ascii_uppercase[index % 26]).strip()
            text = str(option.get("text", "")).strip()
        else:
            key, text = string.ascii_uppercase[index % 26], str(option).strip()
        if text:
            normalized_options.append({"key": key, "text": text[:12_000]})
    clean_answers = [str(answer).strip()[:12_000] for answer in answers if str(answer).strip()]
    if kind in {"single", "multiple"}:
        if len(normalized_options) < 2:
            raise HTTPException(422, "选择题至少需要两个选项。")
        option_keys = {option["key"].casefold() for option in normalized_options}
        if not clean_answers or any(answer.casefold() not in option_keys for answer in clean_answers):
            raise HTTPException(422, "正确答案应填写选项标记，例如 A 或 B。")
        if kind == "single" and len(clean_answers) != 1:
            raise HTTPException(422, "单选题只能有一个正确选项。")
    elif kind == "fill" and not clean_answers:
        raise HTTPException(422, "填空题至少需要填写一个正确答案。")
    explanation = str(payload.get("explanation", "")).strip()[:30_000]
    supplied = payload.get("explanations", {})
    explanations = {lang: str(supplied.get(lang) or "").strip()[:30_000] for lang in ("zh", "ja", "en")} if isinstance(supplied, dict) else {lang: "" for lang in ("zh", "ja", "en")}
    if explanation and language in explanations and not explanations[language]:
        explanations[language] = explanation
    if not explanation:
        explanation = explanations.get("zh") or explanations.get(language, "")
    return {"kind": kind, "stem": stem, "options": normalized_options, "answers": clean_answers,
            "explanation": explanation, "explanations": explanations, "source": str(payload.get("source", "manual"))[:40]}


def create_question(conn: sqlite3.Connection, bank_id: int, payload: dict[str, Any], language: str = "zh") -> int:
    item = clean_question(payload, language)
    now = utcnow()
    cursor = conn.execute(
        "INSERT INTO questions(bank_id,kind,stem,options_json,answers_json,explanation,explanation_zh,explanation_ja,explanation_en,source,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        (bank_id, item["kind"], item["stem"], json.dumps(item["options"], ensure_ascii=False),
         json.dumps(item["answers"], ensure_ascii=False), item["explanation"], item["explanations"]["zh"],
         item["explanations"]["ja"], item["explanations"]["en"], item["source"], now, now),
    )
    return int(cursor.lastrowid)


def answer_matches(kind: str, expected: list[str], submitted: Any) -> bool:
    def norm(item: Any) -> str:
        return re.sub(r"\s+", " ", str(item or "").strip()).casefold()
    if kind in {"single", "multiple"}:
        values = submitted if isinstance(submitted, list) else [submitted]
        return sorted(norm(value) for value in values) == sorted(norm(value) for value in expected)
    values = submitted if isinstance(submitted, list) else re.split(r"\s*[,，\n]\s*", str(submitted or ""))
    return len(values) == len(expected) and all(norm(a) == norm(b) for a, b in zip(values, expected))


def split_text_groups(parts: list[tuple[str, str]], limit: int = MAX_AI_CHARS) -> list[str]:
    groups: list[str] = []
    current = ""
    for label, text in parts:
        text = text.strip()
        if not text:
            continue
        section = f"\n\n--- {label} ---\n{text}"
        if current and len(current) + len(section) > limit:
            groups.append(current.strip())
            current = ""
        if len(section) <= limit:
            current += section
            continue
        paragraphs = re.split(r"\n\s*\n", section)
        for paragraph in paragraphs:
            if current and len(current) + len(paragraph) + 2 > limit:
                groups.append(current.strip())
                current = ""
            if len(paragraph) > limit:
                lines = paragraph.splitlines()
                for line in lines:
                    remaining = line + "\n"
                    while remaining:
                        available = limit - len(current)
                        if available <= 0:
                            groups.append(current.strip())
                            current = ""
                            available = limit
                        current += remaining[:available]
                        remaining = remaining[available:]
                        if remaining:
                            groups.append(current.strip())
                            current = ""
            else:
                current += paragraph + "\n\n"
    if current.strip():
        groups.append(current.strip())
    return groups


def strip_fence(text: str) -> str:
    value = text.strip()
    match = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", value, re.DOTALL | re.IGNORECASE)
    return match.group(1).strip() if match else value


app = FastAPI(title="ExamPractice", docs_url=None, redoc_url=None)
app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")


@app.on_event("startup")
def startup() -> None:
    init_db()
    with db() as conn:
        interrupted = conn.execute("SELECT id FROM import_jobs WHERE status IN ('queued','processing')").fetchall()
    for row in interrupted:
        threading.Thread(target=process_import_job, args=(row["id"],), daemon=True).start()
    with db() as conn:
        interrupted_ai = conn.execute("SELECT id FROM import_jobs WHERE ai_status='processing'").fetchall()
    for row in interrupted_ai:
        threading.Thread(target=lambda job_id=row["id"]: asyncio.run(process_ai_generation(job_id)), daemon=True).start()
    with db() as conn:
        conn.execute("UPDATE explanation_translation_jobs SET status='idle' WHERE id=1 AND status='processing'")
    start_explanation_backfill()


@app.get("/")
def homepage() -> FileResponse:
    return FileResponse(ROOT / "static" / "index.html")


@app.get("/api/bootstrap")
def bootstrap(request: Request) -> dict[str, Any]:
    with db() as conn:
        setup_needed = conn.execute("SELECT COUNT(*) FROM users WHERE role='admin'").fetchone()[0] == 0
    raw = request.cookies.get(COOKIE_NAME)
    user = None
    if raw:
        token_hash = hashlib.sha256(raw.encode()).hexdigest()
        with db() as conn:
            row = conn.execute(
                "SELECT u.id,u.username,u.role,u.explanation_language,u.ui_language FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.disabled=0",
                (token_hash, utcnow()),
            ).fetchone()
            user = row_dict(row)
    return {"setup_needed": setup_needed, "user": user}


@app.post("/api/login")
async def login(request: Request) -> JSONResponse:
    payload = await request.json()
    username, password = str(payload.get("username", "")).strip(), str(payload.get("password", ""))
    with db() as conn:
        row = conn.execute("SELECT * FROM users WHERE username=? COLLATE NOCASE", (username,)).fetchone()
    if not row or row["disabled"] or not verify_password(password, row["password_hash"]):
        raise HTTPException(401, "用户名或密码错误。")
    token = secrets.token_urlsafe(48)
    with db() as conn:
        conn.execute("INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)",
                     (hashlib.sha256(token.encode()).hexdigest(), row["id"],
                      (datetime.now(timezone.utc) + timedelta(days=SESSION_DAYS)).isoformat(), utcnow()))
    response = JSONResponse({"user": {"id": row["id"], "username": row["username"], "role": row["role"], "explanation_language": row["explanation_language"], "ui_language": row["ui_language"]}})
    response.set_cookie(COOKIE_NAME, token, httponly=True, secure=os.environ.get("COOKIE_SECURE", "false").lower() == "true",
                        samesite="lax", max_age=SESSION_DAYS * 86400, path="/")
    return response


@app.post("/api/logout")
def logout(request: Request) -> JSONResponse:
    raw = request.cookies.get(COOKIE_NAME)
    if raw:
        with db() as conn:
            conn.execute("DELETE FROM sessions WHERE token_hash=?", (hashlib.sha256(raw.encode()).hexdigest(),))
    response = JSONResponse({"ok": True})
    response.delete_cookie(COOKIE_NAME, path="/")
    return response


@app.put("/api/me/preferences")
async def update_user_preferences(request: Request) -> dict[str, str]:
    user, payload = require_user(request), await request.json()
    values: dict[str, str] = {}
    for key, message in (("explanation_language", "解析语言"), ("ui_language", "界面语言")):
        if key not in payload:
            continue
        language = str(payload[key])
        if language not in {"zh", "ja", "en"}:
            raise HTTPException(422, f"{message}仅支持中文、日语或英语。")
        values[key] = language
    if not values:
        raise HTTPException(422, "没有可更新的语言设置。")
    with db() as conn:
        conn.execute("UPDATE users SET " + ",".join(f"{key}=?" for key in values) + " WHERE id=?", [*values.values(), user["id"]])
    return values


@app.get("/api/admin/explanation-translations")
def explanation_translation_status(request: Request) -> dict[str, Any]:
    require_user(request, admin=True)
    with db() as conn:
        return get_explanation_translation_status(conn)


@app.post("/api/admin/explanation-translations")
def retry_explanation_translations(request: Request) -> dict[str, Any]:
    require_user(request, admin=True)
    with db() as conn:
        current = conn.execute("SELECT status FROM explanation_translation_jobs WHERE id=1").fetchone()
    if current and current["status"] == "processing":
        raise HTTPException(409, "三语解析仍在处理中。")
    return start_explanation_backfill()


@app.put("/api/account/password")
async def change_own_password(request: Request) -> dict[str, bool]:
    user, payload = require_user(request), await request.json()
    current = str(payload.get("current_password", ""))
    new_password = str(payload.get("new_password", ""))
    if not password_valid(new_password):
        raise HTTPException(422, "新密码长度需为 10–256 个字符。")
    with db() as conn:
        row = conn.execute("SELECT password_hash FROM users WHERE id=?", (user["id"],)).fetchone()
        if not row or not verify_password(current, row["password_hash"]):
            raise HTTPException(401, "当前密码不正确。")
        conn.execute("UPDATE users SET password_hash=? WHERE id=?", (hash_password(new_password), user["id"]))
    return {"ok": True}


@app.get("/api/me")
def me(request: Request) -> dict[str, Any]:
    user = require_user(request)
    return {"id": user["id"], "username": user["username"], "role": user["role"]}


@app.get("/api/dashboard")
def dashboard(request: Request) -> dict[str, Any]:
    user = require_user(request)
    with db() as conn:
        banks = conn.execute("SELECT COUNT(*) FROM banks WHERE user_id=?", (user["id"],)).fetchone()[0]
        questions = conn.execute("SELECT COUNT(*) FROM questions q JOIN banks b ON b.id=q.bank_id WHERE b.user_id=?", (user["id"],)).fetchone()[0]
        stats = conn.execute("SELECT COALESCE(SUM(a.attempts),0),COALESCE(SUM(CASE WHEN a.wrong_count>0 AND NOT EXISTS(SELECT 1 FROM wrong_question_dismissals d WHERE d.user_id=a.user_id AND d.question_id=a.question_id) THEN 1 ELSE 0 END),0) FROM attempts a WHERE a.user_id=?", (user["id"],)).fetchone()
        imports = conn.execute("SELECT COUNT(*) FROM import_jobs WHERE user_id=? AND status IN ('queued','processing')", (user["id"],)).fetchone()[0]
    return {"banks": banks, "questions": questions, "attempts": stats[0], "wrong": stats[1], "active_imports": imports}


@app.get("/api/banks")
def list_banks(request: Request) -> list[dict[str, Any]]:
    user = require_user(request)
    with db() as conn:
        rows = conn.execute(
            "SELECT b.*,COUNT(q.id) AS question_count FROM banks b LEFT JOIN questions q ON q.bank_id=b.id WHERE b.user_id=? GROUP BY b.id ORDER BY b.updated_at DESC",
            (user["id"],),
        ).fetchall()
    return [dict(row) for row in rows]


@app.post("/api/banks")
async def create_bank(request: Request) -> dict[str, Any]:
    user, payload = require_user(request), await request.json()
    title = str(payload.get("title", "")).strip()
    description = str(payload.get("description", "")).strip()[:1000]
    if not title or len(title) > 120:
        raise HTTPException(422, "题库名称不能为空，且不能超过 120 个字符。")
    now = utcnow()
    with db() as conn:
        cursor = conn.execute("INSERT INTO banks(user_id,title,description,created_at,updated_at) VALUES(?,?,?,?,?)",
                              (user["id"], title, description, now, now))
        bank_id = cursor.lastrowid
        row = conn.execute("SELECT * FROM banks WHERE id=?", (bank_id,)).fetchone()
    return dict(row)


@app.put("/api/banks/{bank_id}")
async def update_bank(bank_id: int, request: Request) -> dict[str, Any]:
    user, payload = require_user(request), await request.json()
    title, description = str(payload.get("title", "")).strip(), str(payload.get("description", "")).strip()[:1000]
    if not title or len(title) > 120:
        raise HTTPException(422, "题库名称不能为空，且不能超过 120 个字符。")
    with db() as conn:
        require_bank(conn, bank_id, user["id"])
        conn.execute("UPDATE banks SET title=?,description=?,updated_at=? WHERE id=?", (title, description, utcnow(), bank_id))
        return dict(conn.execute("SELECT * FROM banks WHERE id=?", (bank_id,)).fetchone())


@app.delete("/api/banks/{bank_id}")
def delete_bank(bank_id: int, request: Request) -> dict[str, bool]:
    user = require_user(request)
    with db() as conn:
        require_bank(conn, bank_id, user["id"])
        conn.execute("DELETE FROM banks WHERE id=?", (bank_id,))
    return {"ok": True}


@app.get("/api/banks/{bank_id}/questions")
def list_questions(bank_id: int, request: Request, q: str = "") -> list[dict[str, Any]]:
    user = require_user(request)
    with db() as conn:
        require_bank(conn, bank_id, user["id"])
        pattern = f"%{q}%"
        rows = conn.execute("SELECT * FROM questions WHERE bank_id=? AND (?='' OR stem LIKE ? OR explanation LIKE ? OR explanation_zh LIKE ? OR explanation_ja LIKE ? OR explanation_en LIKE ?) ORDER BY id",
                            (bank_id, q, pattern, pattern, pattern, pattern, pattern)).fetchall()
    return [question_public(row, True) for row in rows]


@app.get("/api/banks/{bank_id}/export")
def export_bank(bank_id: int, request: Request) -> JSONResponse:
    user = require_user(request)
    with db() as conn:
        bank = require_bank(conn, bank_id, user["id"])
        rows = conn.execute(
            "SELECT q.*,COALESCE(a.attempts,0) AS attempts,COALESCE(a.correct_count,0) AS correct_count,"
            "COALESCE(a.wrong_count,0) AS wrong_count,COALESCE(a.correct_streak,0) AS correct_streak,"
            "a.last_attempt_at,EXISTS(SELECT 1 FROM wrong_question_dismissals d "
            "WHERE d.user_id=? AND d.question_id=q.id) AS dismissed "
            "FROM questions q LEFT JOIN attempts a ON a.question_id=q.id AND a.user_id=? "
            "WHERE q.bank_id=? ORDER BY q.id",
            (user["id"], user["id"], bank_id),
        ).fetchall()
    questions = []
    for row in rows:
        question = question_public(row, True)
        question["stats"] = {key: row[key] for key in ("attempts", "correct_count", "wrong_count", "correct_streak", "last_attempt_at", "dismissed")}
        questions.append(question)
    payload = {
        "format": "exam-practice-master",
        "version": 1,
        "exported_at": utcnow(),
        "bank": {"id": bank["id"], "title": bank["title"], "description": bank["description"],
                 "created_at": bank["created_at"], "updated_at": bank["updated_at"]},
        "questions": questions,
    }
    return JSONResponse(payload, headers={"Content-Disposition": f'attachment; filename="exam-practice-bank-{bank_id}.json"'})


@app.get("/api/practice/wrong-questions")
def list_wrong_questions(request: Request) -> list[dict[str, Any]]:
    user = require_user(request)
    with db() as conn:
        rows = conn.execute(
            "SELECT q.*,b.title AS bank_title,a.attempts,a.wrong_count,a.correct_streak "
            "FROM questions q JOIN banks b ON b.id=q.bank_id "
            "JOIN attempts a ON a.question_id=q.id AND a.user_id=? "
            "WHERE b.user_id=? AND a.wrong_count>0 "
            "AND NOT EXISTS(SELECT 1 FROM wrong_question_dismissals d WHERE d.user_id=a.user_id AND d.question_id=q.id) "
            "ORDER BY a.wrong_count DESC,a.last_attempt_at DESC,q.id",
            (user["id"], user["id"]),
        ).fetchall()
    result = []
    for row in rows:
        question = question_public(row, True)
        question["bank_title"] = row["bank_title"]
        question["stats"] = {key: row[key] for key in ("attempts", "wrong_count", "correct_streak")}
        result.append(question)
    return result


@app.delete("/api/practice/wrong-questions/{question_id}")
def dismiss_wrong_question(question_id: int, request: Request) -> dict[str, bool]:
    user = require_user(request)
    with db() as conn:
        owned = conn.execute(
            "SELECT q.id FROM questions q JOIN banks b ON b.id=q.bank_id WHERE q.id=? AND b.user_id=?",
            (question_id, user["id"]),
        ).fetchone()
        if not owned:
            raise HTTPException(404, "题目不存在。")
        conn.execute(
            "INSERT INTO wrong_question_dismissals(user_id,question_id,dismissed_at) VALUES(?,?,?) "
            "ON CONFLICT(user_id,question_id) DO UPDATE SET dismissed_at=excluded.dismissed_at",
            (user["id"], question_id, utcnow()),
        )
    return {"ok": True}


@app.post("/api/banks/{bank_id}/questions")
async def add_question(bank_id: int, request: Request) -> dict[str, Any]:
    user, payload = require_user(request), await request.json()
    with db() as conn:
        require_bank(conn, bank_id, user["id"])
        qid = create_question(conn, bank_id, payload, user["explanation_language"])
        conn.execute("UPDATE banks SET updated_at=? WHERE id=?", (utcnow(), bank_id))
        return question_public(conn.execute("SELECT * FROM questions WHERE id=?", (qid,)).fetchone(), True)


@app.post("/api/banks/{bank_id}/questions/bulk")
async def add_questions_bulk(bank_id: int, request: Request) -> list[dict[str, Any]]:
    user, payload = require_user(request), await request.json()
    questions = payload.get("questions", [])
    if not isinstance(questions, list) or not questions or len(questions) > 200:
        raise HTTPException(422, "请提供 1–200 道待加入的题目。")
    with db() as conn:
        require_bank(conn, bank_id, user["id"])
        ids = [create_question(conn, bank_id, question, user["explanation_language"]) for question in questions]
        conn.execute("UPDATE banks SET updated_at=? WHERE id=?", (utcnow(), bank_id))
        rows = [conn.execute("SELECT * FROM questions WHERE id=?", (question_id,)).fetchone() for question_id in ids]
        return [question_public(row, True) for row in rows]


@app.put("/api/questions/{question_id}")
async def edit_question(question_id: int, request: Request) -> dict[str, Any]:
    user, payload = require_user(request), await request.json()
    with db() as conn:
        row = conn.execute("SELECT q.* FROM questions q JOIN banks b ON b.id=q.bank_id WHERE q.id=? AND b.user_id=?",
                           (question_id, user["id"])).fetchone()
        if not row:
            raise HTTPException(404, "题目不存在。")
        item = clean_question(payload, user["explanation_language"])
        conn.execute("UPDATE questions SET kind=?,stem=?,options_json=?,answers_json=?,explanation=?,explanation_zh=?,explanation_ja=?,explanation_en=?,source=?,updated_at=? WHERE id=?",
                     (item["kind"], item["stem"], json.dumps(item["options"], ensure_ascii=False),
                      json.dumps(item["answers"], ensure_ascii=False), item["explanation"], item["explanations"]["zh"],
                      item["explanations"]["ja"], item["explanations"]["en"], item["source"], utcnow(), question_id))
        return question_public(conn.execute("SELECT * FROM questions WHERE id=?", (question_id,)).fetchone(), True)


@app.delete("/api/questions/{question_id}")
def remove_question(question_id: int, request: Request) -> dict[str, bool]:
    user = require_user(request)
    with db() as conn:
        row = conn.execute("SELECT q.id FROM questions q JOIN banks b ON b.id=q.bank_id WHERE q.id=? AND b.user_id=?",
                           (question_id, user["id"])).fetchone()
        if not row:
            raise HTTPException(404, "题目不存在。")
        conn.execute("DELETE FROM questions WHERE id=?", (question_id,))
    return {"ok": True}


@app.post("/api/practice/next")
async def practice_next(request: Request) -> dict[str, Any]:
    user, payload = require_user(request), await request.json()
    bank_ids = [int(value) for value in payload.get("bank_ids", []) if str(value).isdigit()]
    excluded = [int(value) for value in payload.get("exclude_ids", []) if str(value).isdigit()]
    mode = payload.get("mode", "random")
    if not bank_ids:
        raise HTTPException(422, "请先选择至少一个题库。")
    with db() as conn:
        owned = conn.execute(f"SELECT id FROM banks WHERE user_id=? AND id IN ({','.join('?' for _ in bank_ids)})",
                             [user["id"], *bank_ids]).fetchall()
        owned_ids = {row[0] for row in owned}
        safe_ids = list(dict.fromkeys(value for value in bank_ids if value in owned_ids))
        if not safe_ids:
            raise HTTPException(404, "所选题库不存在。")
        query = f"SELECT q.* FROM questions q WHERE q.bank_id IN ({','.join('?' for _ in safe_ids)})"
        params: list[Any] = list(safe_ids)
        wrong_modes = ("wrong_sequential", "wrong_random")
        if mode in wrong_modes:
            query += " AND EXISTS(SELECT 1 FROM attempts a WHERE a.user_id=? AND a.question_id=q.id AND a.wrong_count>0)"
            params.append(user["id"])
            query += " AND NOT EXISTS(SELECT 1 FROM wrong_question_dismissals d WHERE d.user_id=? AND d.question_id=q.id)"
            params.append(user["id"])
        base_query, base_params = query, list(params)
        if excluded:
            query += f" AND q.id NOT IN ({','.join('?' for _ in excluded)})"
            params.extend(excluded)
        query += " ORDER BY q.id"
        rows = conn.execute(query, params).fetchall()
        if not rows and excluded and mode == "wrong_random":
            rows = conn.execute(base_query + " ORDER BY q.id", base_params).fetchall()
        elif not rows and excluded and mode != "wrong_sequential":
            rows = conn.execute(f"SELECT * FROM questions WHERE bank_id IN ({','.join('?' for _ in safe_ids)}) ORDER BY id", safe_ids).fetchall()
        if not rows:
            count = max(0, int(payload.get("count", 0)))
            conn.execute("INSERT INTO practice_sessions(user_id,bank_ids_json,mode,seen_json,current_question_id,current_result_json,question_count,updated_at) VALUES(?,?,?,?,NULL,'',?,?) "
                         "ON CONFLICT(user_id) DO UPDATE SET bank_ids_json=excluded.bank_ids_json,mode=excluded.mode,seen_json=excluded.seen_json,current_question_id=NULL,current_result_json='',question_count=excluded.question_count,updated_at=excluded.updated_at",
                         (user["id"], json.dumps(safe_ids), mode, json.dumps(excluded), count, utcnow()))
            return {"question": None}
        if mode == "sequential" or mode == "wrong_sequential":
            selected = rows[0]
        else:
            ids = [row["id"] for row in rows]
            states = conn.execute(f"SELECT question_id,wrong_count,correct_streak FROM attempts WHERE user_id=? AND question_id IN ({','.join('?' for _ in ids)})",
                                  [user["id"], *ids]).fetchall()
            state_map = {row["question_id"]: row for row in states}
            weights = []
            for row in rows:
                state = state_map.get(row["id"])
                wrong = state["wrong_count"] if state else 0
                streak = state["correct_streak"] if state else 0
                weights.append((1 + min(wrong, 30) * 1.8) / ((1 + min(streak, 20)) ** 1.45))
            selected = random.choices(rows, weights=weights, k=1)[0]
        result = question_public(selected, False)
        bank = conn.execute("SELECT title FROM banks WHERE id=?", (selected["bank_id"],)).fetchone()
        result["bank_title"] = bank["title"]
        state = conn.execute("SELECT attempts,wrong_count,correct_streak FROM attempts WHERE user_id=? AND question_id=?",
                             (user["id"], selected["id"])).fetchone()
        result["stats"] = dict(state) if state else {"attempts": 0, "wrong_count": 0, "correct_streak": 0}
        seen = list(dict.fromkeys([*excluded, selected["id"]]))
        count = max(0, int(payload.get("count", 0))) + 1
        conn.execute("INSERT INTO practice_sessions(user_id,bank_ids_json,mode,seen_json,current_question_id,current_result_json,question_count,updated_at) VALUES(?,?,?,?,?,'',?,?) "
                     "ON CONFLICT(user_id) DO UPDATE SET bank_ids_json=excluded.bank_ids_json,mode=excluded.mode,seen_json=excluded.seen_json,current_question_id=excluded.current_question_id,current_result_json='',question_count=excluded.question_count,updated_at=excluded.updated_at",
                     (user["id"], json.dumps(safe_ids), mode, json.dumps(seen), selected["id"], count, utcnow()))
    return {"question": result}


@app.get("/api/practice/session")
def get_practice_session(request: Request) -> dict[str, Any]:
    user = require_user(request)
    with db() as conn:
        saved = conn.execute("SELECT * FROM practice_sessions WHERE user_id=?", (user["id"],)).fetchone()
        if not saved:
            return {"session": None}
        bank_ids = parse_json(saved["bank_ids_json"], [])
        marks = ",".join("?" for _ in bank_ids)
        owned = conn.execute(f"SELECT id FROM banks WHERE user_id=? AND id IN ({marks})", [user["id"], *bank_ids]).fetchall() if bank_ids else []
        valid_ids = {row["id"] for row in owned}
        safe_ids = [int(value) for value in bank_ids if int(value) in valid_ids]
        if not safe_ids:
            return {"session": None}
        question = None
        if saved["current_question_id"]:
            row = conn.execute("SELECT q.* FROM questions q JOIN banks b ON b.id=q.bank_id WHERE q.id=? AND b.user_id=? AND q.bank_id IN ({})".format(",".join("?" for _ in safe_ids)),
                               [saved["current_question_id"], user["id"], *safe_ids]).fetchone()
            if row:
                question = question_public(row, False)
                question["bank_title"] = conn.execute("SELECT title FROM banks WHERE id=?", (row["bank_id"],)).fetchone()["title"]
                stats = conn.execute("SELECT attempts,wrong_count,correct_streak FROM attempts WHERE user_id=? AND question_id=?", (user["id"], row["id"])).fetchone()
                question["stats"] = dict(stats) if stats else {"attempts": 0, "wrong_count": 0, "correct_streak": 0}
        return {"session": {"bank_ids": safe_ids, "mode": saved["mode"], "seen": parse_json(saved["seen_json"], []),
                             "count": saved["question_count"], "question": question,
                             "result": parse_json(saved["current_result_json"], None) if saved["current_result_json"] else None}}


@app.post("/api/practice/submit")
async def practice_submit(request: Request) -> dict[str, Any]:
    user, payload = require_user(request), await request.json()
    question_id = int(payload.get("question_id", 0))
    submitted = payload.get("answer", "")
    with db() as conn:
        row = conn.execute("SELECT q.* FROM questions q JOIN banks b ON b.id=q.bank_id WHERE q.id=? AND b.user_id=?",
                           (question_id, user["id"])).fetchone()
        if not row:
            raise HTTPException(404, "题目不存在。")
        expected = parse_json(row["answers_json"], [])
        correct = answer_matches(row["kind"], expected, submitted)
        existing = conn.execute("SELECT * FROM attempts WHERE user_id=? AND question_id=?", (user["id"], question_id)).fetchone()
        attempts = (existing["attempts"] if existing else 0) + 1
        wrong_count = (existing["wrong_count"] if existing else 0) + (0 if correct else 1)
        correct_count = (existing["correct_count"] if existing else 0) + (1 if correct else 0)
        streak = ((existing["correct_streak"] if existing else 0) + 1) if correct else 0
        conn.execute("INSERT INTO attempts(user_id,question_id,attempts,correct_count,wrong_count,correct_streak,last_attempt_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,question_id) DO UPDATE SET attempts=excluded.attempts,correct_count=excluded.correct_count,wrong_count=excluded.wrong_count,correct_streak=excluded.correct_streak,last_attempt_at=excluded.last_attempt_at",
                     (user["id"], question_id, attempts, correct_count, wrong_count, streak, utcnow()))
        if not correct:
            conn.execute("DELETE FROM wrong_question_dismissals WHERE user_id=? AND question_id=?", (user["id"], question_id))
        translations = {lang: str(row[f"explanation_{lang}"] or "") for lang in ("zh", "ja", "en")}
        result = {"correct": correct, "answers": expected, "explanation": translations.get(user["explanation_language"]) or row["explanation"],
                  "explanations": translations,
                  "stats": {"attempts": attempts, "wrong_count": wrong_count, "correct_streak": streak}}
        conn.execute("UPDATE practice_sessions SET current_result_json=?,updated_at=? WHERE user_id=? AND current_question_id=?",
                     (json.dumps(result, ensure_ascii=False), utcnow(), user["id"], question_id))
    return result


@app.post("/api/practice/reveal")
async def practice_reveal(request: Request) -> dict[str, Any]:
    user, payload = require_user(request), await request.json()
    with db() as conn:
        row = conn.execute("SELECT q.* FROM questions q JOIN banks b ON b.id=q.bank_id WHERE q.id=? AND b.user_id=?",
                           (int(payload.get("question_id", 0)), user["id"])).fetchone()
        if row:
            stats = conn.execute("SELECT attempts,correct_count,wrong_count,correct_streak FROM attempts WHERE user_id=? AND question_id=?",
                                 (user["id"], row["id"])).fetchone()
            attempts = (stats["attempts"] if stats else 0) + 1
            wrong_count = (stats["wrong_count"] if stats else 0) + 1
            conn.execute("INSERT INTO attempts(user_id,question_id,attempts,correct_count,wrong_count,correct_streak,last_attempt_at) VALUES(?,?,?,?,?,0,?) "
                         "ON CONFLICT(user_id,question_id) DO UPDATE SET attempts=excluded.attempts,wrong_count=excluded.wrong_count,correct_streak=0,last_attempt_at=excluded.last_attempt_at",
                         (user["id"], row["id"], attempts, stats["correct_count"] if stats else 0,
                          wrong_count, utcnow()))
            conn.execute("DELETE FROM wrong_question_dismissals WHERE user_id=? AND question_id=?", (user["id"], row["id"]))
            translations = {lang: str(row[f"explanation_{lang}"] or "") for lang in ("zh", "ja", "en")}
            result = {"correct": False, "revealed": True, "answers": parse_json(row["answers_json"], []),
                      "explanation": translations.get(user["explanation_language"]) or row["explanation"],
                      "explanations": translations,
                      "stats": {"attempts": attempts, "wrong_count": wrong_count, "correct_streak": 0}}
            conn.execute("UPDATE practice_sessions SET current_result_json=?,updated_at=? WHERE user_id=? AND current_question_id=?",
                         (json.dumps(result, ensure_ascii=False), utcnow(), user["id"], row["id"]))
    if not row:
        raise HTTPException(404, "题目不存在。")
    return result


@app.get("/api/admin/users")
def admin_users(request: Request) -> list[dict[str, Any]]:
    require_user(request, admin=True)
    with db() as conn:
        rows = conn.execute("SELECT id,username,role,disabled,created_at FROM users ORDER BY role DESC,username COLLATE NOCASE").fetchall()
    return [dict(row) for row in rows]


@app.post("/api/admin/users")
async def add_user(request: Request) -> dict[str, Any]:
    require_user(request, admin=True)
    payload = await request.json()
    username = str(payload.get("username", "")).strip()
    password = str(payload.get("password", ""))
    if not re.fullmatch(r"[A-Za-z0-9_.-]{3,40}", username):
        raise HTTPException(422, "用户名需为 3–40 位字母、数字、下划线、点或短横线。")
    if not password_valid(password):
        raise HTTPException(422, "密码长度需为 10–256 个字符。")
    try:
        with db() as conn:
            cursor = conn.execute("INSERT INTO users(username,password_hash,role,created_at) VALUES(?,?,?,?)",
                                  (username, hash_password(password), "user", utcnow()))
            user_id = cursor.lastrowid
    except sqlite3.IntegrityError:
        raise HTTPException(409, "该用户名已存在。")
    return {"id": user_id, "username": username, "role": "user"}


@app.delete("/api/admin/users/{user_id}")
def remove_user(user_id: int, request: Request) -> dict[str, bool]:
    require_user(request, admin=True)
    with db() as conn:
        row = conn.execute("SELECT role FROM users WHERE id=?", (user_id,)).fetchone()
        if not row:
            raise HTTPException(404, "用户不存在。")
        if row["role"] == "admin":
            raise HTTPException(400, "不能删除 root 管理员。")
        conn.execute("DELETE FROM users WHERE id=?", (user_id,))
    return {"ok": True}


@app.get("/api/admin/ai")
def get_ai_settings(request: Request) -> dict[str, Any]:
    require_user(request, admin=True)
    with db() as conn:
        row = conn.execute("SELECT * FROM ai_settings WHERE id=1").fetchone()
    return {"base_url": row["base_url"] if row else "https://api.openai.com/v1",
            "model": row["model"] if row else "gpt-6.2-sol", "key_configured": bool(row and row["api_key_ciphertext"]),
            "updated_at": row["updated_at"] if row else None}


@app.put("/api/admin/ai")
async def save_ai_settings(request: Request) -> dict[str, Any]:
    require_user(request, admin=True)
    payload = await request.json()
    base_url = str(payload.get("base_url", "")).strip().rstrip("/")
    model = str(payload.get("model", "")).strip()
    api_key = str(payload.get("api_key", "")).strip()
    if not base_url.startswith(("http://", "https://")) or len(base_url) > 500:
        raise HTTPException(422, "API 地址需以 http:// 或 https:// 开头。")
    if not model or len(model) > 200:
        raise HTTPException(422, "请填写模型名称。")
    with db() as conn:
        old = conn.execute("SELECT * FROM ai_settings WHERE id=1").fetchone()
        encrypted = old["api_key_ciphertext"] if old else ""
        if api_key:
            encrypted = fernet().encrypt(api_key.encode()).decode()
        if not encrypted:
            raise HTTPException(422, "请填写 API Key。")
        conn.execute("INSERT INTO ai_settings(id,base_url,model,api_key_ciphertext,updated_at) VALUES(1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET base_url=excluded.base_url,model=excluded.model,api_key_ciphertext=excluded.api_key_ciphertext,updated_at=excluded.updated_at",
                     (base_url, model, encrypted, utcnow()))
    start_explanation_backfill()
    return {"ok": True, "base_url": base_url, "model": model, "key_configured": True}


@app.post("/api/banks/{bank_id}/imports")
async def create_import(bank_id: int, request: Request, background_tasks: BackgroundTasks,
                        files: list[UploadFile] = File(...)) -> dict[str, Any]:
    user = require_user(request)
    if not files or len(files) > MAX_IMAGES:
        raise HTTPException(413, f"一次可上传 1–{MAX_IMAGES} 张图片。")
    with db() as conn:
        require_bank(conn, bank_id, user["id"])
    job_id = uuid.uuid4().hex
    job_dir = UPLOAD_DIR / job_id
    job_dir.mkdir(parents=True, exist_ok=True)
    now = utcnow()
    with db() as conn:
        conn.execute("INSERT INTO import_jobs(id,user_id,bank_id,status,created_at,updated_at) VALUES(?,?,?,?,?,?)",
                     (job_id, user["id"], bank_id, "queued", now, now))
        for order, file in enumerate(files):
            original_name = Path(file.filename or f"image-{order + 1}.jpg").name
            suffix = Path(original_name).suffix.lower()
            if suffix not in ALLOWED_SUFFIXES:
                raise HTTPException(415, f"不支持的图片格式：{original_name}")
            content = await file.read(MAX_IMAGE_BYTES + 1)
            if len(content) > MAX_IMAGE_BYTES:
                raise HTTPException(413, f"图片超过 20 MB：{original_name}")
            item_id = uuid.uuid4().hex
            path = job_dir / f"{order:03d}-{item_id}{suffix}"
            path.write_bytes(content)
            conn.execute("INSERT INTO import_items(id,job_id,filename,status,sort_order) VALUES(?,?,?,?,?)",
                         (item_id, job_id, original_name[:255], "queued", order))
    background_tasks.add_task(process_import_job, job_id)
    return {"id": job_id, "status": "queued", "count": len(files)}


def process_import_job(job_id: str) -> None:
    with db() as conn:
        conn.execute("UPDATE import_jobs SET status='processing',updated_at=? WHERE id=?", (utcnow(), job_id))
        items = conn.execute("SELECT * FROM import_items WHERE job_id=? ORDER BY sort_order", (job_id,)).fetchall()
    job_dir = UPLOAD_DIR / job_id
    files = sorted(job_dir.glob("*")) if job_dir.exists() else []
    for item in items:
        if item["status"] == "done":
            continue
        with db() as conn:
            conn.execute("UPDATE import_items SET status='processing' WHERE id=?", (item["id"],))
        path = next((candidate for candidate in files if candidate.name.startswith(f"{item['sort_order']:03d}-")), None)
        if path is None:
            with db() as conn:
                conn.execute("UPDATE import_items SET status='error',error=? WHERE id=?", ("找不到临时图片文件。", item["id"]))
            continue
        try:
            with Image.open(path) as source:
                image = ImageOps.exif_transpose(source).convert("RGB")
                if image.width * image.height > 45_000_000:
                    image.thumbnail((7000, 7000))
                text = pytesseract.image_to_string(image, lang="jpn+eng", config="--psm 6")
            with db() as conn:
                conn.execute("UPDATE import_items SET status='done',text=?,error='' WHERE id=?", (text.strip(), item["id"]))
        except Exception as exc:
            with db() as conn:
                conn.execute("UPDATE import_items SET status='error',error=? WHERE id=?", (str(exc)[:1000], item["id"]))
        with db() as conn:
            pending = conn.execute("SELECT COUNT(*) FROM import_items WHERE job_id=? AND status IN ('queued','processing')", (job_id,)).fetchone()[0]
            if pending:
                conn.execute("UPDATE import_jobs SET updated_at=? WHERE id=?", (utcnow(), job_id))
    with db() as conn:
        failed = conn.execute("SELECT COUNT(*) FROM import_items WHERE job_id=? AND status='error'", (job_id,)).fetchone()[0]
        conn.execute("UPDATE import_jobs SET status=?,updated_at=? WHERE id=?", ("completed_with_errors" if failed else "completed", utcnow(), job_id))


@app.get("/api/import-jobs/{job_id}")
def get_import_job(job_id: str, request: Request) -> dict[str, Any]:
    user = require_user(request)
    with db() as conn:
        job = conn.execute("SELECT * FROM import_jobs WHERE id=? AND user_id=?", (job_id, user["id"])).fetchone()
        if not job:
            raise HTTPException(404, "导入任务不存在。")
        items = conn.execute("SELECT id,filename,status,text,error,sort_order FROM import_items WHERE job_id=? ORDER BY sort_order", (job_id,)).fetchall()
    return {"id": job["id"], "bank_id": job["bank_id"], "status": job["status"], "items": [dict(row) for row in items]}


@app.get("/api/banks/{bank_id}/imports")
def list_import_jobs(bank_id: int, request: Request) -> list[dict[str, Any]]:
    user = require_user(request)
    with db() as conn:
        require_bank(conn, bank_id, user["id"])
        rows = conn.execute(
            "SELECT j.id,j.status,j.created_at,j.updated_at,COUNT(i.id) AS item_count "
            "FROM import_jobs j LEFT JOIN import_items i ON i.job_id=j.id "
            "WHERE j.bank_id=? AND j.user_id=? GROUP BY j.id ORDER BY j.created_at DESC",
            (bank_id, user["id"]),
        ).fetchall()
    return [dict(row) for row in rows]


@app.delete("/api/import-jobs/{job_id}")
def delete_import_job(job_id: str, request: Request) -> dict[str, bool]:
    user = require_user(request)
    with db() as conn:
        row = conn.execute("SELECT status FROM import_jobs WHERE id=? AND user_id=?", (job_id, user["id"])).fetchone()
        if not row:
            raise HTTPException(404, "导入记录不存在。")
        if row["status"] in {"queued", "processing"}:
            raise HTTPException(409, "识别尚未结束，完成后即可清理。")
        conn.execute("DELETE FROM import_jobs WHERE id=?", (job_id,))
    shutil.rmtree(UPLOAD_DIR / job_id, ignore_errors=True)
    return {"ok": True}


@app.put("/api/import-items/{item_id}")
async def edit_import_item(item_id: str, request: Request) -> dict[str, Any]:
    user, payload = require_user(request), await request.json()
    text_value = str(payload.get("text", ""))
    if len(text_value) > 100_000:
        raise HTTPException(413, "单页识别文字不能超过 100000 个字符。")
    with db() as conn:
        row = conn.execute("SELECT i.id FROM import_items i JOIN import_jobs j ON j.id=i.job_id WHERE i.id=? AND j.user_id=?",
                           (item_id, user["id"])).fetchone()
        if not row:
            raise HTTPException(404, "识别页不存在。")
        conn.execute("UPDATE import_items SET text=? WHERE id=?", (text_value, item_id))
    return {"ok": True}


def draft_validation_errors(payload: dict[str, Any]) -> list[str]:
    try:
        clean_question(payload)
    except HTTPException as exc:
        return [str(exc.detail)]
    if payload.get("needs_review"):
        return [str(payload.get("review_note") or "AI 标记题目需要检查。")]
    translations = payload.get("explanations") if isinstance(payload.get("explanations"), dict) else {}
    missing_languages = [name for lang, name in (("zh", "中文"), ("ja", "日语"), ("en", "英语"))
                        if not str(translations.get(lang) or "").strip()]
    return [f"缺少{language}解析，请重新识别或补齐三语解析。" for language in missing_languages]


def normalize_duplicate(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip().casefold()


def question_duplicate_signature(payload: dict[str, Any]) -> str:
    item = clean_question(payload)
    options = sorted((normalize_duplicate(option["key"]), normalize_duplicate(option["text"])) for option in item["options"])
    return json.dumps([item["kind"], normalize_duplicate(item["stem"]), options], ensure_ascii=False)


def estimate_question_count(items: list[sqlite3.Row]) -> int:
    """Provide a nonzero progress denominator while the first AI response is pending."""
    headings = (
        re.compile(r"^\s*第\s*\d+\s*(?:問|题|題)"),
        re.compile(r"^\s*(?:問|问题|問題|Q(?:uestion)?\s*)\s*\d+\s*[.．:：、)]", re.IGNORECASE),
        re.compile(r"^\s*\d+\s*[.．、)]\s*.*(?:次の|選びなさい|選択|正しい|答えなさい|Which|What|Choose|Select|following)", re.IGNORECASE),
    )
    matches = sum(1 for item in items for line in item["text"].splitlines()
                  if any(pattern.search(line) for pattern in headings))
    # OCR may omit numbering, so use page count as a temporary floor. The first
    # AI response replaces this estimate with the actual number of questions.
    return max(1, matches, len(items))


def draft_is_duplicate(conn: sqlite3.Connection, bank_id: int, payload: dict[str, Any], exclude_id: str = "") -> bool:
    candidates = conn.execute("SELECT id,kind,stem,options_json,answers_json FROM questions WHERE bank_id=?", (bank_id,)).fetchall()
    signature = question_duplicate_signature(payload)
    for row in candidates:
        if row["id"] and exclude_id and row["id"] == exclude_id:
            continue
        if question_duplicate_signature({"kind": row["kind"], "stem": row["stem"],
                                         "options": parse_json(row["options_json"], []),
                                         "answers": parse_json(row["answers_json"], [])}) == signature:
            return True
    return False


async def request_questions(settings: sqlite3.Row, key: str, text: str,
                           system_prompt: str | None = None) -> list[dict[str, Any]]:
    system_prompt = system_prompt or (
        "You are a careful exam-question parser and subject expert. Input is OCR text from Japanese/English exam pages. "
        "Extract every complete question, preserve code and options faithfully, infer the question type, and solve it. "
        "Never omit required choice options. Do not invent missing text. If incomplete, set needs_review=true. "
        "Return only JSON with a 'questions' array. Each item must have kind ('single','multiple','fill','short'), "
        "stem, options (array of {key,text}), answers (array), explanations ({zh,ja,en}), explanation (Chinese compatibility field), needs_review (boolean), review_note. "
        "Write natural, accurate Chinese, Japanese, and English explanations with equivalent reasoning and terminology. "
        "Choice items require at least two nonempty options and valid answer keys; single-choice has exactly one answer."
    )
    url = settings["base_url"].rstrip("/") + "/chat/completions"
    user_content = text if system_prompt else "Parse and solve these OCR question pages.\n\n" + text
    body = {"model": settings["model"], "messages": [{"role": "system", "content": system_prompt},
             {"role": "user", "content": user_content}]}
    if settings["model"].lower().startswith(("gpt-6-", "gpt-6.")):
        body["reasoning_effort"] = "medium"
    else:
        body["temperature"] = 0.15
    async with httpx.AsyncClient(timeout=150) as client:
        response = await client.post(url, headers={"Authorization": f"Bearer {key}"},
                                     json={**body, "response_format": {"type": "json_object"}})
        if response.status_code in (400, 422):
            response = await client.post(url, headers={"Authorization": f"Bearer {key}"}, json=body)
    if response.is_error:
        raise RuntimeError(f"AI 接口返回 {response.status_code}: {response.text[:900]}")
    try:
        data = json.loads(strip_fence(response.json()["choices"][0]["message"]["content"]))
        if not isinstance(data, dict):
            return []
        questions = data.get("questions")
        if isinstance(questions, list):
            return [item for item in questions if isinstance(item, dict)]
        if isinstance(data.get("question"), dict):
            return [data["question"]]
        # Some compatible models return the single requested item at the root
        # even when the prompt asks for a questions wrapper.
        if "kind" in data or "stem" in data:
            return [data]
        return []
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise RuntimeError(f"无法解析 AI 返回内容：{exc}") from exc


async def backfill_question_explanations() -> None:
    prompt = (
        "Translate and, where useful, clarify explanations for existing exam questions in Chinese, Japanese, and English. "
        "Preserve the exact answer and technical meaning; do not change code or invent facts. Use the supplied explanation "
        "as source, and derive a concise explanation from the question and answer only when the source is empty. "
        "Return only JSON: {\"questions\":[{\"id\":number,\"explanations\":{\"zh\":\"...\",\"ja\":\"...\",\"en\":\"...\"}}]}"
    )
    try:
        with db() as conn:
            settings = conn.execute("SELECT * FROM ai_settings WHERE id=1").fetchone()
            pending = conn.execute("SELECT q.id FROM questions q WHERE q.explanation_zh='' OR q.explanation_ja='' OR q.explanation_en='' ORDER BY q.id").fetchall()
        if not settings or not settings["api_key_ciphertext"]:
            raise RuntimeError("请先在管理设置中配置 AI API Key，再补全现有题目解析。")
        key = fernet().decrypt(settings["api_key_ciphertext"].encode()).decode()
        for offset in range(0, len(pending), 5):
            ids = [row["id"] for row in pending[offset:offset + 5]]
            placeholders = ",".join("?" for _ in ids)
            with db() as conn:
                questions = conn.execute(f"SELECT id,kind,stem,options_json,answers_json,explanation FROM questions WHERE id IN ({placeholders}) ORDER BY id", ids).fetchall()
            input_items = [{"id": q["id"], "kind": q["kind"], "stem": q["stem"],
                            "options": parse_json(q["options_json"], []), "answers": parse_json(q["answers_json"], []),
                            "existing_explanation": q["explanation"]} for q in questions]
            translated = await request_questions(settings, key, "Translate these saved question explanations:\n" + json.dumps(input_items, ensure_ascii=False), system_prompt=prompt)
            by_id = {int(item["id"]): item for item in translated if str(item.get("id", "")).isdigit()}
            with db() as conn:
                for question in questions:
                    item = by_id.get(question["id"], {})
                    values = item.get("explanations", {})
                    if not isinstance(values, dict) or not all(str(values.get(lang, "")).strip() for lang in ("zh", "ja", "en")):
                        raise RuntimeError(f"题目 {question['id']} 的三语解析未完整返回。")
                    conn.execute("UPDATE questions SET explanation_zh=?,explanation_ja=?,explanation_en=?,updated_at=? WHERE id=?",
                                 (str(values["zh"]).strip()[:30_000], str(values["ja"]).strip()[:30_000],
                                  str(values["en"]).strip()[:30_000], utcnow(), question["id"]))
                processed = offset + len(questions)
                conn.execute("UPDATE explanation_translation_jobs SET processed=?,updated_at=? WHERE id=1", (processed, utcnow()))
        with db() as conn:
            conn.execute("UPDATE explanation_translation_jobs SET status='completed',error='',updated_at=? WHERE id=1", (utcnow(),))
    except Exception as exc:
        with db() as conn:
            conn.execute("UPDATE explanation_translation_jobs SET status='error',error=?,updated_at=? WHERE id=1", (str(exc)[:1500], utcnow()))


def start_explanation_backfill() -> dict[str, Any]:
    with db() as conn:
        total = conn.execute("SELECT COUNT(*) FROM questions WHERE explanation_zh='' OR explanation_ja='' OR explanation_en=''").fetchone()[0]
        if not total:
            conn.execute("INSERT INTO explanation_translation_jobs(id,status,processed,total,error,updated_at) VALUES(1,'completed',0,0,'',?) ON CONFLICT(id) DO UPDATE SET status='completed',processed=total,total=total,error='',updated_at=excluded.updated_at", (utcnow(),))
            return {"status": "completed", "processed": 0, "total": 0}
        current = conn.execute("SELECT status FROM explanation_translation_jobs WHERE id=1").fetchone()
        if current and current["status"] == "processing":
            return get_explanation_translation_status(conn)
        conn.execute("INSERT INTO explanation_translation_jobs(id,status,processed,total,error,updated_at) VALUES(1,'processing',0,?,'',?) ON CONFLICT(id) DO UPDATE SET status='processing',processed=0,total=excluded.total,error='',updated_at=excluded.updated_at", (total, utcnow()))
    threading.Thread(target=lambda: asyncio.run(backfill_question_explanations()), daemon=True).start()
    return {"status": "processing", "processed": 0, "total": total}


def get_explanation_translation_status(conn: sqlite3.Connection) -> dict[str, Any]:
    row = conn.execute("SELECT * FROM explanation_translation_jobs WHERE id=1").fetchone()
    missing = conn.execute("SELECT COUNT(*) FROM questions WHERE explanation_zh='' OR explanation_ja='' OR explanation_en=''").fetchone()[0]
    return {"status": row["status"] if row else "idle", "processed": row["processed"] if row else 0,
            "total": row["total"] if row else missing, "missing": missing, "error": row["error"] if row else ""}


def recognize_item_again(job_id: str, item_id: str) -> None:
    with db() as conn:
        item = conn.execute("SELECT * FROM import_items WHERE id=? AND job_id=?", (item_id, job_id)).fetchone()
    job_dir = UPLOAD_DIR / job_id
    path = next(iter(job_dir.glob(f"{item['sort_order']:03d}-*")), None) if item else None
    if path is None:
        raise RuntimeError(f"找不到原图：{item['filename'] if item else item_id}")
    with Image.open(path) as source:
        image = ImageOps.exif_transpose(source).convert("RGB")
        if image.width * image.height > 45_000_000:
            image.thumbnail((7000, 7000))
        text_value = pytesseract.image_to_string(image, lang="jpn+eng", config="--psm 6")
    with db() as conn:
        conn.execute("UPDATE import_items SET text=? WHERE id=?", (text_value.strip(), item_id))


async def process_ai_generation(job_id: str) -> None:
    try:
        with db() as conn:
            job = conn.execute("SELECT * FROM import_jobs WHERE id=?", (job_id,)).fetchone()
            if not job:
                return
            selected = parse_json(job["ai_source_item_ids_json"], [])
            marks = ",".join("?" for _ in selected)
            items = conn.execute(f"SELECT * FROM import_items WHERE job_id=? AND id IN ({marks}) ORDER BY sort_order",
                                 [job_id, *selected]).fetchall() if selected else []
            settings = conn.execute("SELECT * FROM ai_settings WHERE id=1").fetchone()
        if not settings or not settings["api_key_ciphertext"]:
            raise RuntimeError("请先在管理页配置 AI 地址、模型和 API Key。")
        key = fernet().decrypt(settings["api_key_ciphertext"].encode()).decode()
        groups = split_text_groups([(row["filename"], row["text"]) for row in items])
        if not groups:
            raise RuntimeError("所选识别页没有文字，请重新 OCR 或粘贴文字。")
        for group_index, group in enumerate(groups):
            questions = await request_questions(settings, key, group)
            item_ids = [row["id"] for row in items]
            draft_ids: list[str] = []
            for index, question in enumerate(questions):
                draft_id = uuid.uuid4().hex
                errors = draft_validation_errors(question)
                with db() as conn:
                    conn.execute("INSERT INTO import_drafts(id,job_id,question_json,source_item_ids_json,validation_errors_json,status,attempts,sort_order) VALUES(?,?,?,?,?,?,?,?)",
                                 (draft_id, job_id, json.dumps(question, ensure_ascii=False), json.dumps(item_ids),
                                  json.dumps(errors, ensure_ascii=False), "invalid" if errors else "pending", 1,
                                  group_index * 1000 + index))
                draft_ids.append(draft_id)
            with db() as conn:
                total = conn.execute("SELECT COUNT(*) FROM import_drafts WHERE job_id=? AND status IN ('pending','invalid')", (job_id,)).fetchone()[0]
                processed = conn.execute("SELECT COUNT(*) FROM import_drafts WHERE job_id=? AND (status IN ('pending','duplicate') OR (status='invalid' AND attempts>=2))", (job_id,)).fetchone()[0]
                conn.execute("UPDATE import_jobs SET ai_total=?,ai_processed=?,updated_at=? WHERE id=?", (total, processed, utcnow(), job_id))
            malformed = [(idx, draft_id, q) for idx, (draft_id, q) in enumerate(zip(draft_ids, questions)) if draft_validation_errors(q)]
            if malformed:
                retry_text_parts: list[tuple[str, str]] = []
                for item in items:
                    if item["id"] in item_ids:
                        try:
                            await asyncio.to_thread(recognize_item_again, job_id, item["id"])
                        except Exception:
                            pass
                        with db() as conn:
                            refreshed = conn.execute("SELECT filename,text FROM import_items WHERE id=?", (item["id"],)).fetchone()
                        if refreshed:
                            retry_text_parts.append((refreshed["filename"], refreshed["text"]))
                retry_groups = split_text_groups(retry_text_parts)
                retry_questions = await request_questions(settings, key, retry_groups[min(group_index, len(retry_groups)-1)] if retry_groups else group)
                for question_index, draft_id, _ in malformed:
                    replacement = retry_questions[question_index] if question_index < len(retry_questions) else {}
                    errors = draft_validation_errors(replacement) if replacement else ["重新识图并请求 AI 后仍未生成该题。"]
                    with db() as conn:
                        conn.execute("UPDATE import_drafts SET question_json=?,validation_errors_json=?,status=?,attempts=2 WHERE id=?",
                                     (json.dumps(replacement, ensure_ascii=False), json.dumps(errors, ensure_ascii=False),
                                      "invalid" if errors else "pending", draft_id))
            with db() as conn:
                drafts = conn.execute("SELECT id,question_json,status,attempts FROM import_drafts WHERE job_id=? ORDER BY sort_order", (job_id,)).fetchall()
                seen: set[str] = set()
                for draft in drafts:
                    if draft["status"] != "pending":
                        continue
                    question = parse_json(draft["question_json"], {})
                    try:
                        signature = question_duplicate_signature(question)
                    except HTTPException:
                        continue
                    if signature in seen or draft_is_duplicate(conn, job["bank_id"], question):
                        conn.execute("UPDATE import_drafts SET status='duplicate',validation_errors_json=? WHERE id=?",
                                     (json.dumps(["与目标题库或本次识别的其他题目重复。"], ensure_ascii=False), draft["id"]))
                    else:
                        seen.add(signature)
                total = len(drafts)
                processed = sum(1 for row in drafts if row["status"] in {"pending", "duplicate"}
                                or (row["status"] == "invalid" and row["attempts"] >= 2))
                conn.execute("UPDATE import_jobs SET ai_total=?,ai_processed=?,updated_at=? WHERE id=?", (total, processed, utcnow(), job_id))
        with db() as conn:
            total = conn.execute("SELECT COUNT(*) FROM import_drafts WHERE job_id=?", (job_id,)).fetchone()[0]
            conn.execute("UPDATE import_jobs SET ai_status='completed',ai_processed=ai_total,ai_total=?,ai_error='',updated_at=? WHERE id=?",
                         (total, utcnow(), job_id))
    except Exception as exc:
        with db() as conn:
            conn.execute("UPDATE import_jobs SET ai_status='error',ai_error=?,updated_at=? WHERE id=?", (str(exc)[:1500], utcnow(), job_id))


@app.post("/api/import-jobs/{job_id}/generate")
async def generate_import_questions(job_id: str, request: Request, background_tasks: BackgroundTasks) -> dict[str, Any]:
    user, payload = require_user(request), await request.json()
    selected = [str(value) for value in payload.get("item_ids", [])]
    if not selected:
        raise HTTPException(422, "请先选择要交给 AI 的识别页。")
    with db() as conn:
        job = conn.execute("SELECT * FROM import_jobs WHERE id=? AND user_id=?", (job_id, user["id"])).fetchone()
        if not job:
            raise HTTPException(404, "导入任务不存在。")
        require_bank(conn, job["bank_id"], user["id"])
        placeholders = ",".join("?" for _ in selected)
        items = conn.execute(f"SELECT * FROM import_items WHERE job_id=? AND id IN ({placeholders}) ORDER BY sort_order", [job_id, *selected]).fetchall()
        if not items:
            raise HTTPException(422, "没有可处理的识别页。")
        settings = conn.execute("SELECT * FROM ai_settings WHERE id=1").fetchone()
        if not settings or not settings["api_key_ciphertext"]:
            raise HTTPException(503, "请先让 root 在管理页配置 AI 地址、模型和 API Key。")
        if job["ai_status"] == "processing":
            raise HTTPException(409, "此导入任务的 AI 处理仍在后台进行。")
        initial_total = estimate_question_count(items)
        conn.execute("UPDATE import_jobs SET ai_status='processing',ai_processed=0,ai_total=?,ai_error='',ai_acknowledged=0,ai_source_item_ids_json=?,updated_at=? WHERE id=?",
                     (initial_total, json.dumps(selected), utcnow(), job_id))
    background_tasks.add_task(process_ai_generation, job_id)
    return {"status": "processing"}


def public_draft(row: sqlite3.Row) -> dict[str, Any]:
    return {"id": row["id"], "question": parse_json(row["question_json"], {}),
            "errors": parse_json(row["validation_errors_json"], []), "status": row["status"], "attempts": row["attempts"]}


@app.get("/api/import-jobs/{job_id}/ai-status")
def get_ai_status(job_id: str, request: Request) -> dict[str, Any]:
    user = require_user(request)
    with db() as conn:
        job = conn.execute("SELECT * FROM import_jobs WHERE id=? AND user_id=?", (job_id, user["id"])).fetchone()
        if not job:
            raise HTTPException(404, "导入任务不存在。")
        drafts = conn.execute("SELECT * FROM import_drafts WHERE job_id=? AND status!='imported' ORDER BY sort_order", (job_id,)).fetchall()
    return {"status": job["ai_status"], "processed": job["ai_processed"], "total": job["ai_total"],
            "error": job["ai_error"], "drafts": [public_draft(row) for row in drafts]}


@app.get("/api/ai-tasks/current")
def get_current_ai_task(request: Request) -> dict[str, Any]:
    user = require_user(request)
    with db() as conn:
        row = conn.execute(
            "SELECT id,bank_id,ai_status,ai_processed,ai_total,ai_error FROM import_jobs "
            "WHERE user_id=? AND ai_status IN ('processing','completed','error') AND ai_acknowledged=0 "
            "ORDER BY CASE WHEN ai_status='processing' THEN 0 ELSE 1 END,updated_at DESC LIMIT 1",
            (user["id"],),
        ).fetchone()
    return dict(row) if row else {"task": None}


@app.post("/api/import-jobs/{job_id}/acknowledge")
def acknowledge_ai_task(job_id: str, request: Request) -> dict[str, bool]:
    user = require_user(request)
    with db() as conn:
        row = conn.execute("SELECT id,ai_status FROM import_jobs WHERE id=? AND user_id=?", (job_id, user["id"])).fetchone()
        if not row:
            raise HTTPException(404, "AI 导入任务不存在。")
        if row["ai_status"] not in {"completed", "error"}:
            raise HTTPException(409, "任务尚未完成，不能确认。")
        conn.execute("UPDATE import_jobs SET ai_acknowledged=1,updated_at=? WHERE id=?", (utcnow(), job_id))
    return {"ok": True}


@app.put("/api/import-drafts/{draft_id}")
async def update_import_draft(draft_id: str, request: Request) -> dict[str, Any]:
    user, payload = require_user(request), await request.json()
    if not isinstance(payload, dict):
        raise HTTPException(422, "题目内容格式不正确。")
    force_recheck = bool(payload.pop("force_recheck", False))
    with db() as conn:
        row = conn.execute("SELECT d.* FROM import_drafts d JOIN import_jobs j ON j.id=d.job_id WHERE d.id=? AND j.user_id=?", (draft_id, user["id"])).fetchone()
        if not row:
            raise HTTPException(404, "AI 草稿不存在。")
        existing = parse_json(row["question_json"], {})
        if not force_recheck and comparable_draft(existing) == comparable_draft(payload):
            return {"unchanged": True, "draft": public_draft(row)}
        job = conn.execute("SELECT bank_id FROM import_jobs WHERE id=?", (row["job_id"],)).fetchone()
        settings = conn.execute("SELECT * FROM ai_settings WHERE id=1").fetchone()
    if not settings or not settings["api_key_ciphertext"]:
        raise HTTPException(503, "请先在管理页配置 AI 地址、模型和 API Key，才能重新检查修改后的题目。")
    try:
        key = fernet().decrypt(settings["api_key_ciphertext"].encode()).decode()
    except InvalidToken:
        raise HTTPException(503, "API Key 无法解密，请检查 API_KEY_ENCRYPTION_KEY 是否与首次启动时一致。")
    review_prompt = (
        "You are reviewing exactly one user-edited exam question. Independently solve it and verify that its stem, type, "
        "options and supplied answer are complete and mutually consistent. For a single-choice item, return exactly one "
        "correct option key; for multiple choice, return every correct key. Preserve the user's stem and options unless "
        "they are clearly malformed; never invent missing source facts. Return one normalized item in the required JSON "
        "schema, set needs_review=true when the question cannot be verified, and explain any correction in all three languages under explanations. "
        "Output exactly one JSON object in this shape: {\"questions\":[{\"kind\":\"single|multiple|fill|short\","
        "\"stem\":\"...\",\"options\":[{\"key\":\"A\",\"text\":\"...\"}],\"answers\":[\"...\"],"
        "\"explanation\":\"...\",\"explanations\":{\"zh\":\"...\",\"ja\":\"...\",\"en\":\"...\"},\"needs_review\":false,\"review_note\":\"\"}]}. Do not return a bare item."
    )
    try:
        reviewed = await request_questions(settings, key,
                                           "Review and solve this edited question JSON:\n" + json.dumps(comparable_draft(payload), ensure_ascii=False),
                                           system_prompt=review_prompt)
    except Exception as exc:
        raise HTTPException(502, f"AI 重新检查失败：{str(exc)[:900]}") from exc
    item = reviewed[0] if reviewed else comparable_draft(payload)
    errors = draft_validation_errors(item) if reviewed else ["AI 未能重新检查这道题，请重试或继续修改。"]
    status = "invalid" if errors else "pending"
    if not errors:
        with db() as conn:
            if draft_is_duplicate(conn, job["bank_id"], item):
                status, errors = "duplicate", ["与目标题库中的题目重复。"]
    with db() as conn:
        conn.execute("UPDATE import_drafts SET question_json=?,validation_errors_json=?,status=? WHERE id=?",
                     (json.dumps(item, ensure_ascii=False), json.dumps(errors, ensure_ascii=False), status, draft_id))
        updated = conn.execute("SELECT * FROM import_drafts WHERE id=?", (draft_id,)).fetchone()
    return {"unchanged": False, "draft": public_draft(updated)}


def comparable_draft(value: dict[str, Any]) -> dict[str, Any]:
    options = value.get("options") if isinstance(value.get("options"), list) else []
    answers = value.get("answers") if isinstance(value.get("answers"), list) else []
    normalized_options = []
    for index, option in enumerate(options):
        if isinstance(option, dict):
            key, text = str(option.get("key") or string.ascii_uppercase[index % 26]).strip(), str(option.get("text", "")).strip()
        else:
            key, text = string.ascii_uppercase[index % 26], str(option).strip()
        if text:
            normalized_options.append({"key": key, "text": text})
    return {"kind": str(value.get("kind", "single")), "stem": str(value.get("stem", "")).strip(),
            "options": normalized_options, "answers": [str(answer).strip() for answer in answers if str(answer).strip()],
            "explanation": str(value.get("explanation", "")).strip(),
            "explanations": {lang: str((value.get("explanations") or {}).get(lang, "")).strip() for lang in ("zh", "ja", "en")},
            "source": str(value.get("source", "ocr_ai"))}


@app.put("/api/import-drafts/{draft_id}/direct")
async def update_import_draft_directly(draft_id: str, request: Request) -> dict[str, Any]:
    user, payload = require_user(request), await request.json()
    if not isinstance(payload, dict):
        raise HTTPException(422, "题目内容格式不正确。")
    with db() as conn:
        row = conn.execute("SELECT d.*,j.bank_id FROM import_drafts d JOIN import_jobs j ON j.id=d.job_id WHERE d.id=? AND j.user_id=?",
                           (draft_id, user["id"])).fetchone()
        if not row:
            raise HTTPException(404, "AI 草稿不存在。")
        if comparable_draft(parse_json(row["question_json"], {})) == comparable_draft(payload):
            return {"unchanged": True, "draft": public_draft(row)}
        require_bank(conn, row["bank_id"], user["id"])
        try:
            item = clean_question(payload)
            errors: list[str] = []
            status = "pending"
            if draft_is_duplicate(conn, row["bank_id"], item):
                status, errors = "duplicate", ["与目标题库中的题目重复。"]
        except HTTPException as exc:
            item = comparable_draft(payload)
            errors, status = [str(exc.detail)], "invalid"
        conn.execute("UPDATE import_drafts SET question_json=?,validation_errors_json=?,status=? WHERE id=?",
                     (json.dumps(item, ensure_ascii=False), json.dumps(errors, ensure_ascii=False), status, draft_id))
        updated = conn.execute("SELECT * FROM import_drafts WHERE id=?", (draft_id,)).fetchone()
    return {"unchanged": False, "draft": public_draft(updated)}


@app.post("/api/import-drafts/{draft_id}/import")
def import_single_draft(draft_id: str, request: Request) -> dict[str, Any]:
    user = require_user(request)
    duplicate = False
    with db() as conn:
        row = conn.execute("SELECT d.*,j.bank_id FROM import_drafts d JOIN import_jobs j ON j.id=d.job_id WHERE d.id=? AND j.user_id=?", (draft_id, user["id"])).fetchone()
        if not row:
            raise HTTPException(404, "AI 草稿不存在。")
        if row["status"] != "pending":
            raise HTTPException(422, "该草稿格式错误或重复，不能导入。")
        question = parse_json(row["question_json"], {})
        require_bank(conn, row["bank_id"], user["id"])
        if draft_is_duplicate(conn, row["bank_id"], question):
            conn.execute("UPDATE import_drafts SET status='duplicate',validation_errors_json=? WHERE id=?",
                         (json.dumps(["与目标题库中的题目重复。"], ensure_ascii=False), draft_id))
            duplicate = True
        else:
            qid = create_question(conn, row["bank_id"], {**question, "source": "ocr_ai"})
            conn.execute("DELETE FROM import_drafts WHERE id=?", (draft_id,))
            conn.execute("UPDATE banks SET updated_at=? WHERE id=?", (utcnow(), row["bank_id"]))
            result = question_public(conn.execute("SELECT * FROM questions WHERE id=?", (qid,)).fetchone(), True)
    if duplicate:
        raise HTTPException(409, "此题与目标题库中的题目重复。")
    return result


@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail}, headers=exc.headers)


init_db()
