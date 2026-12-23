
import base64
import hashlib
import hmac
import os
import socket
import sqlite3
import time
import uuid
from contextlib import contextmanager
from functools import wraps

from flask import Flask, jsonify, request

app = Flask(__name__)

# Lokasi penyimpanan database.
# Saat dijalankan di Docker, DATA_DIR akan diarahkan ke /data.
DATA_DIR = os.environ.get("DATA_DIR", "data")
os.makedirs(DATA_DIR, exist_ok=True)

DATABASE = os.path.join(DATA_DIR, "candidates.db")

# Identitas container untuk kebutuhan load balancing.
CONTAINER_ID = socket.gethostname()

# Autentikasi admin. Nilai bisa diganti lewat environment (lihat docker-compose.yml).
# Token bersifat stateless (HMAC), jadi sah di semua replika selama AUTH_SECRET sama.
ADMIN_USER = os.environ.get("ADMIN_USER", "admin")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "panitia2026")
AUTH_SECRET = os.environ.get("AUTH_SECRET", "ganti-secret-ini").encode()
TOKEN_TTL = 8 * 3600  # detik


def make_token():
    exp = str(int(time.time()) + TOKEN_TTL)
    sig = hmac.new(AUTH_SECRET, exp.encode(), hashlib.sha256).hexdigest()
    return base64.urlsafe_b64encode(f"{exp}.{sig}".encode()).decode()


def is_admin():
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        return False
    try:
        exp, sig = base64.urlsafe_b64decode(header[7:].encode()).decode().split(".", 1)
        good = hmac.new(AUTH_SECRET, exp.encode(), hashlib.sha256).hexdigest()
        return hmac.compare_digest(sig, good) and int(exp) > time.time()
    except Exception:
        return False


def admin_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not is_admin():
            return response({"error": "Unauthorized: login admin diperlukan"}), 401
        return fn(*args, **kwargs)
    return wrapper


@contextmanager
def get_db():
    """Membuka dan menutup koneksi database dengan aman."""
    conn = sqlite3.connect(DATABASE, timeout=30)
    conn.row_factory = sqlite3.Row

    try:
        conn.execute("PRAGMA busy_timeout = 30000")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db():
    """Membuat tabel kandidat jika belum tersedia."""
    with get_db() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS candidates (
                id TEXT PRIMARY KEY,
                nama TEXT NOT NULL,
                email TEXT NOT NULL,
                divisi TEXT NOT NULL,
                portfolio_url TEXT NOT NULL,
                score REAL,
                status TEXT NOT NULL DEFAULT 'Terdaftar'
            )
        """)


def response(data, status_code=200):
    """Menambahkan identitas container pada setiap respons."""
    if isinstance(data, dict):
        data["container_id"] = CONTAINER_ID

    result = jsonify(data)
    result.status_code = status_code
    return result

@app.route("/health", methods=["GET"])
def health():
    try:
        with get_db() as conn:
            conn.execute("SELECT 1")

        return response({
            "status": "healthy",
            "message": "Backend is running"
        }), 200

    except sqlite3.Error:
        return response({
            "status": "unhealthy",
            "message": "Database connection failed"
        }), 500


@app.route("/login", methods=["POST"])
def login():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return response({"error": "Request body must be valid JSON"}), 400

    user = str(data.get("username", ""))
    password = str(data.get("password", ""))
    ok_user = hmac.compare_digest(user.encode(), ADMIN_USER.encode())
    ok_pass = hmac.compare_digest(password.encode(), ADMIN_PASSWORD.encode())
    if not (ok_user and ok_pass):
        return response({"error": "Username atau password salah"}), 401

    return response({"token": make_token(), "expires_in": TOKEN_TTL}), 200


@app.route("/status", methods=["GET"])
def check_status():
    """Cek status mandiri (publik): cocok persis dengan email atau nama."""
    q = request.args.get("q", "").strip().lower()
    if not q:
        return response({"error": "Parameter 'q' wajib diisi"}), 400

    with get_db() as conn:
        rows = conn.execute(
            "SELECT nama, divisi, score, status FROM candidates "
            "WHERE lower(email) = ? OR lower(nama) = ? LIMIT 5",
            (q, q)
        ).fetchall()

    return response({"matches": [dict(r) for r in rows]}), 200


@app.route("/candidates", methods=["GET"])
def get_candidates():
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM candidates ORDER BY rowid DESC"
        ).fetchall()

    candidates = [dict(row) for row in rows]

    # Publik hanya melihat data papan pengumuman; email & portofolio khusus admin.
    if not is_admin():
        for c in candidates:
            c.pop("email", None)
            c.pop("portfolio_url", None)

    return response({
        "total": len(candidates),
        "candidates": candidates
    }), 200


@app.route("/register", methods=["POST"])
def register_candidate():
    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return response({
            "error": "Request body must be valid JSON"
        }), 400

    required_fields = [
        "nama",
        "email",
        "divisi",
        "portfolio_url"
    ]

    for field in required_fields:
        value = data.get(field)

        if not isinstance(value, str) or not value.strip():
            return response({
                "error": f"Field '{field}' is required"
            }), 400

    nama = data["nama"].strip()
    email = data["email"].strip()
    divisi = data["divisi"].strip()
    portfolio_url = data["portfolio_url"].strip()

    if "@" not in email or "." not in email.split("@")[-1]:
        return response({
            "error": "Invalid email format"
        }), 400

    if not portfolio_url.startswith(("http://", "https://")):
        return response({
            "error": "Portfolio URL must start with http:// or https://"
        }), 400

    candidate_id = str(uuid.uuid4())

    with get_db() as conn:
        conn.execute("""
            INSERT INTO candidates
            (id, nama, email, divisi, portfolio_url, score, status)
            VALUES (?, ?, ?, ?, ?, NULL, 'Terdaftar')
        """, (
            candidate_id,
            nama,
            email,
            divisi,
            portfolio_url
        ))

    return response({
        "message": "Candidate registered successfully",
        "candidate": {
            "id": candidate_id,
            "nama": nama,
            "email": email,
            "divisi": divisi,
            "portfolio_url": portfolio_url,
            "score": None,
            "status": "Terdaftar"
        }
    }), 201


@app.route("/candidates/<candidate_id>/score", methods=["PUT"])
@admin_required
def update_score(candidate_id):
    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return response({
            "error": "Request body must be valid JSON"
        }), 400

    score = data.get("score")
    status = data.get("status")

    if (
        isinstance(score, bool)
        or not isinstance(score, (int, float))
        or not 0 <= score <= 100
    ):
        return response({
            "error": "Score must be a number between 0 and 100"
        }), 400

    if status not in ["Lulus", "Tidak Lulus"]:
        return response({
            "error": "Status must be 'Lulus' or 'Tidak Lulus'"
        }), 400

    with get_db() as conn:
        cursor = conn.execute("""
            UPDATE candidates
            SET score = ?, status = ?
            WHERE id = ?
        """, (score, status, candidate_id))

        if cursor.rowcount == 0:
            return response({
                "error": "Candidate not found"
            }), 404

        row = conn.execute(
            "SELECT * FROM candidates WHERE id = ?",
            (candidate_id,)
        ).fetchone()

    return response({
        "message": "Candidate score updated successfully",
        "candidate": dict(row)
    }), 200


@app.route("/candidates/<candidate_id>", methods=["DELETE"])
@admin_required
def delete_candidate(candidate_id):
    with get_db() as conn:
        cursor = conn.execute(
            "DELETE FROM candidates WHERE id = ?",
            (candidate_id,)
        )

        if cursor.rowcount == 0:
            return response({
                "error": "Candidate not found"
            }), 404

    return response({
        "message": "Candidate deleted successfully",
        "candidate_id": candidate_id
    }), 200


# Inisialisasi database saat aplikasi dijalankan.
init_db()


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
