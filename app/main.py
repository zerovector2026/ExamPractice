from __future__ import annotations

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
                created_at TEXT NOT NULL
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
                updated_at TEXT NOT NULL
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
            CREATE INDEX IF NOT EXISTS idx_banks_user ON banks(user_id);
            CREATE INDEX IF NOT EXISTS idx_questions_bank ON questions(bank_id, id);
            CREATE INDEX IF NOT EXISTS idx_import_user ON import_jobs(user_id, created_at);
            """
        )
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
    result = {
        "id": row["id"], "bank_id": row["bank_id"], "kind": row["kind"], "stem": row["stem"],
        "options": parse_json(row["options_json"], []), "explanation": row["explanation"],
        "source": row["source"], "created_at": row["created_at"], "updated_at": row["updated_at"],
    }
    if reveal:
        result["answers"] = parse_json(row["answers_json"], [])
    return result


def clean_question(payload: dict[str, Any]) -> dict[str, Any]:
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
    return {"kind": kind, "stem": stem, "options": normalized_options, "answers": clean_answers,
            "explanation": explanation, "source": str(payload.get("source", "manual"))[:40]}


def create_question(conn: sqlite3.Connection, bank_id: int, payload: dict[str, Any]) -> int:
    item = clean_question(payload)
    now = utcnow()
    cursor = conn.execute(
        "INSERT INTO questions(bank_id,kind,stem,options_json,answers_json,explanation,source,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
        (bank_id, item["kind"], item["stem"], json.dumps(item["options"], ensure_ascii=False),
         json.dumps(item["answers"], ensure_ascii=False), item["explanation"], item["source"], now, now),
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
                "SELECT u.id,u.username,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.disabled=0",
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
    response = JSONResponse({"user": {"id": row["id"], "username": row["username"], "role": row["role"]}})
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
        stats = conn.execute("SELECT COALESCE(SUM(attempts),0),COALESCE(SUM(wrong_count),0) FROM attempts WHERE user_id=?", (user["id"],)).fetchone()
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
        rows = conn.execute("SELECT * FROM questions WHERE bank_id=? AND (?='' OR stem LIKE ? OR explanation LIKE ?) ORDER BY id",
                            (bank_id, q, f"%{q}%", f"%{q}%")).fetchall()
    return [question_public(row, True) for row in rows]


@app.post("/api/banks/{bank_id}/questions")
async def add_question(bank_id: int, request: Request) -> dict[str, Any]:
    user, payload = require_user(request), await request.json()
    with db() as conn:
        require_bank(conn, bank_id, user["id"])
        qid = create_question(conn, bank_id, payload)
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
        ids = [create_question(conn, bank_id, question) for question in questions]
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
        item = clean_question(payload)
        conn.execute("UPDATE questions SET kind=?,stem=?,options_json=?,answers_json=?,explanation=?,source=?,updated_at=? WHERE id=?",
                     (item["kind"], item["stem"], json.dumps(item["options"], ensure_ascii=False),
                      json.dumps(item["answers"], ensure_ascii=False), item["explanation"], item["source"], utcnow(), question_id))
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
        safe_ids = [row[0] for row in owned]
        if not safe_ids:
            raise HTTPException(404, "所选题库不存在。")
        query = f"SELECT q.* FROM questions q WHERE q.bank_id IN ({','.join('?' for _ in safe_ids)})"
        params: list[Any] = list(safe_ids)
        if excluded:
            query += f" AND q.id NOT IN ({','.join('?' for _ in excluded)})"
            params.extend(excluded)
        query += " ORDER BY q.id"
        rows = conn.execute(query, params).fetchall()
        if not rows and excluded:
            rows = conn.execute(f"SELECT * FROM questions WHERE bank_id IN ({','.join('?' for _ in safe_ids)}) ORDER BY id", safe_ids).fetchall()
        if not rows:
            return {"question": None}
        if mode == "sequential":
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
    return {"question": result}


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
    return {"correct": correct, "answers": expected, "explanation": row["explanation"],
            "stats": {"attempts": attempts, "wrong_count": wrong_count, "correct_streak": streak}}


@app.post("/api/practice/reveal")
async def practice_reveal(request: Request) -> dict[str, Any]:
    user, payload = require_user(request), await request.json()
    with db() as conn:
        row = conn.execute("SELECT q.* FROM questions q JOIN banks b ON b.id=q.bank_id WHERE q.id=? AND b.user_id=?",
                           (int(payload.get("question_id", 0)), user["id"])).fetchone()
    if not row:
        raise HTTPException(404, "题目不存在。")
    return {"answers": parse_json(row["answers_json"], []), "explanation": row["explanation"]}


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
        finally:
            path.unlink(missing_ok=True)
        with db() as conn:
            pending = conn.execute("SELECT COUNT(*) FROM import_items WHERE job_id=? AND status IN ('queued','processing')", (job_id,)).fetchone()[0]
            if pending:
                conn.execute("UPDATE import_jobs SET updated_at=? WHERE id=?", (utcnow(), job_id))
    if job_dir.exists():
        try:
            job_dir.rmdir()
        except OSError:
            pass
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


@app.post("/api/import-jobs/{job_id}/generate")
async def generate_import_questions(job_id: str, request: Request) -> dict[str, Any]:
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
        items = conn.execute(f"SELECT * FROM import_items WHERE job_id=? AND id IN ({placeholders}) ORDER BY sort_order",
                             [job_id, *selected]).fetchall()
        settings = conn.execute("SELECT * FROM ai_settings WHERE id=1").fetchone()
    if not items:
        raise HTTPException(422, "没有可处理的识别页。")
    if not settings or not settings["api_key_ciphertext"]:
        raise HTTPException(503, "请先让 root 在管理页配置 AI 地址、模型和 API Key。")
    try:
        key = fernet().decrypt(settings["api_key_ciphertext"].encode()).decode()
    except InvalidToken:
        raise HTTPException(503, "API Key 无法解密，请检查 API_KEY_ENCRYPTION_KEY 是否与首次启动时一致。")
    groups = split_text_groups([(row["filename"], row["text"]) for row in items])
    if not groups:
        raise HTTPException(422, "所选识别页没有文字，请重新 OCR 或粘贴文字。")
    system_prompt = (
        "You are a careful exam-question parser and subject expert. Input is OCR text from Japanese/English exam pages. "
        "Extract every complete question, preserve code and options faithfully, infer the question type, and solve it. "
        "Do not invent missing text. If a question is incomplete or ambiguous, set needs_review=true and explain why. "
        "Return only a JSON object with a 'questions' array. Each item must have: kind ('single','multiple','fill','short'), "
        "stem (include code and the complete prompt), options (array of objects with key and text), answers (array of option keys "
        "for choices or accepted text for fill/short answers), explanation, needs_review (boolean), review_note. "
        "For programming questions, reason from the full code and state the correct result or compile/runtime behavior in the explanation."
    )
    extracted: list[dict[str, Any]] = []
    async with httpx.AsyncClient(timeout=150) as client:
        for group in groups:
            url = settings["base_url"].rstrip("/") + "/chat/completions"
            body = {"model": settings["model"],
                    "messages": [{"role": "system", "content": system_prompt},
                                 {"role": "user", "content": "Parse and solve these OCR question pages.\n\n" + group}]}
            if settings["model"].lower().startswith(("gpt-6-", "gpt-6.")):
                body["reasoning_effort"] = "medium"
            else:
                body["temperature"] = 0.15
            response = await client.post(url, headers={"Authorization": f"Bearer {key}"},
                                         json={**body, "response_format": {"type": "json_object"}})
            if response.status_code in (400, 422):
                response = await client.post(url, headers={"Authorization": f"Bearer {key}"}, json=body)
            if response.is_error:
                raise HTTPException(502, f"AI 接口返回 {response.status_code}: {response.text[:900]}")
            try:
                content = response.json()["choices"][0]["message"]["content"]
                data = json.loads(strip_fence(content))
                questions = data.get("questions", []) if isinstance(data, dict) else []
                if isinstance(questions, list):
                    extracted.extend(item for item in questions if isinstance(item, dict))
            except (ValueError, KeyError, IndexError, TypeError) as exc:
                raise HTTPException(502, f"无法解析 AI 返回内容：{exc}")
    return {"questions": extracted, "chunks": len(groups), "source_pages": len(items)}


@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail}, headers=exc.headers)


init_db()
