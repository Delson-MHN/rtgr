"""
database.py - Module de memoire conversationnelle SQLite + FTS5
Stocke les conversations et permet une recherche contextuelle
pour enrichir progressivement les reponses de l'IA.
"""

import sqlite3
import os
import re
from datetime import datetime

if os.environ.get('VERCEL'):
    DB_PATH = '/tmp/omnibot_memory.db'
else:
    DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'omnibot_memory.db')


def get_connection():
    """Cree et retourne une connexion SQLite."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db():
    """Initialise les tables et l'index FTS5 si necessaire."""
    conn = get_connection()
    cursor = conn.cursor()

    cursor.executescript("""
        CREATE TABLE IF NOT EXISTS conversations (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL DEFAULT 'Nouveau Chat',
            provider TEXT DEFAULT 'gemini',
            is_pinned INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            conversation_id TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
            content TEXT NOT NULL,
            provider TEXT DEFAULT '',
            is_pinned INTEGER DEFAULT 0,
            timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_messages_conversation
            ON messages(conversation_id);

        CREATE INDEX IF NOT EXISTS idx_messages_timestamp
            ON messages(timestamp);
    """)

    # ALTER TABLE pour ajouter les colonnes si elles n'existent pas suite à une mise à niveau
    try:
        cursor.execute("ALTER TABLE conversations ADD COLUMN is_pinned INTEGER DEFAULT 0")
    except sqlite3.OperationalError:
        pass

    try:
        cursor.execute("ALTER TABLE messages ADD COLUMN is_pinned INTEGER DEFAULT 0")
    except sqlite3.OperationalError:
        pass

    # Creer la table FTS5 si elle n'existe pas
    try:
        cursor.execute("""
            CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts
            USING fts5(content, conversation_id, role, content=messages, content_rowid=id)
        """)
    except sqlite3.OperationalError:
        pass  # FTS5 deja cree ou pas supporte

    # Triggers pour synchroniser FTS5 avec la table messages
    cursor.executescript("""
        CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
            INSERT INTO messages_fts(rowid, content, conversation_id, role)
            VALUES (new.id, new.content, new.conversation_id, new.role);
        END;

        CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
            INSERT INTO messages_fts(messages_fts, rowid, content, conversation_id, role)
            VALUES ('delete', old.id, old.content, old.conversation_id, old.role);
        END;

        CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE ON messages BEGIN
            INSERT INTO messages_fts(messages_fts, rowid, content, conversation_id, role)
            VALUES ('delete', old.id, old.content, old.conversation_id, old.role);
            INSERT INTO messages_fts(rowid, content, conversation_id, role)
            VALUES (new.id, new.content, new.conversation_id, new.role);
        END;
    """)

    conn.commit()
    conn.close()
    print(f"[DB] Base de donnees initialisee : {DB_PATH}")


def save_message(conversation_id, title, role, content, provider="gemini", is_pinned=0):
    """Sauvegarde un message dans la DB. Cree la conversation si necessaire."""
    conn = get_connection()
    cursor = conn.cursor()
    now = datetime.utcnow().isoformat()

    # Creer ou mettre a jour la conversation
    cursor.execute("""
        INSERT INTO conversations (id, title, provider, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            provider = excluded.provider,
            updated_at = excluded.updated_at
    """, (conversation_id, title, provider, now, now))

    # Inserer le message
    cursor.execute("""
        INSERT INTO messages (conversation_id, role, content, provider, timestamp, is_pinned)
        VALUES (?, ?, ?, ?, ?, ?)
    """, (conversation_id, role, content, provider, now, is_pinned))

    conn.commit()
    conn.close()


def get_conversation(conversation_id):
    """Recupere tous les messages d'une conversation."""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT role, content, provider, timestamp, is_pinned
        FROM messages
        WHERE conversation_id = ?
        ORDER BY timestamp ASC
    """, (conversation_id,))
    rows = [dict(r) for r in cursor.fetchall()]
    conn.close()
    return rows


def get_all_conversations():
    """Liste toutes les conversations avec un apercu."""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT c.id, c.title, c.provider, c.created_at, c.updated_at, c.is_pinned,
               COUNT(m.id) as message_count
        FROM conversations c
        LEFT JOIN messages m ON m.conversation_id = c.id
        GROUP BY c.id
        ORDER BY c.is_pinned DESC, c.updated_at DESC
    """)
    rows = [dict(r) for r in cursor.fetchall()]
    conn.close()
    return rows


def search_relevant_context(query, limit=5, exclude_conversation_id=None):
    """
    Recherche les messages passes pertinents par mots-cles (FTS5).
    Retourne les extraits les plus pertinents pour enrichir le contexte de l'IA.
    """
    conn = get_connection()
    cursor = conn.cursor()

    # Nettoyer la requete pour FTS5
    clean_query = sanitize_fts_query(query)
    if not clean_query:
        conn.close()
        return []

    try:
        if exclude_conversation_id:
            cursor.execute("""
                SELECT m.content, m.role, m.conversation_id, m.timestamp,
                       c.title as conv_title,
                       rank
                FROM messages_fts
                JOIN messages m ON messages_fts.rowid = m.id
                JOIN conversations c ON m.conversation_id = c.id
                WHERE messages_fts MATCH ?
                  AND m.conversation_id != ?
                ORDER BY rank
                LIMIT ?
            """, (clean_query, exclude_conversation_id, limit))
        else:
            cursor.execute("""
                SELECT m.content, m.role, m.conversation_id, m.timestamp,
                       c.title as conv_title,
                       rank
                FROM messages_fts
                JOIN messages m ON messages_fts.rowid = m.id
                JOIN conversations c ON m.conversation_id = c.id
                WHERE messages_fts MATCH ?
                ORDER BY rank
                LIMIT ?
            """, (clean_query, limit))

        results = [dict(r) for r in cursor.fetchall()]
    except sqlite3.OperationalError:
        results = []

    conn.close()
    return results


def format_context_for_prompt(relevant_messages):
    """Formate les messages pertinents pour injection dans le prompt systeme."""
    if not relevant_messages:
        return ""

    context_parts = []
    context_parts.append("=== MEMOIRE DES CONVERSATIONS PRECEDENTES ===")
    context_parts.append("Voici des extraits de conversations passees qui pourraient etre pertinents :\n")

    seen_convs = {}
    for msg in relevant_messages:
        conv_id = msg.get('conversation_id', '')
        conv_title = msg.get('conv_title', 'Sans titre')
        role_label = "Utilisateur" if msg['role'] == 'user' else "Assistant"

        if conv_id not in seen_convs:
            seen_convs[conv_id] = conv_title
            context_parts.append(f"--- Conversation: {conv_title} ---")

        content_preview = msg['content'][:300]
        if len(msg['content']) > 300:
            content_preview += "..."
        context_parts.append(f"  {role_label}: {content_preview}")

    context_parts.append("\n=== FIN DE LA MEMOIRE ===")
    context_parts.append("Utilise ces informations si elles sont pertinentes pour repondre a la question actuelle.")

    return "\n".join(context_parts)


def delete_conversation(conversation_id):
    """Supprime une conversation et tous ses messages."""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM messages WHERE conversation_id = ?", (conversation_id,))
    cursor.execute("DELETE FROM conversations WHERE id = ?", (conversation_id,))
    conn.commit()
    conn.close()


def sync_conversation(conversation_id, title, messages, provider="gemini", is_pinned=0):
    """
    Synchronise une conversation complete depuis le frontend.
    Utilise pour importer l'historique localStorage existant.
    """
    conn = get_connection()
    cursor = conn.cursor()
    now = datetime.utcnow().isoformat()

    # Verifier si la conversation existe deja
    cursor.execute("SELECT id FROM conversations WHERE id = ?", (conversation_id,))
    existing = cursor.fetchone()

    if existing:
        # Compter les messages existants
        cursor.execute("SELECT COUNT(*) as cnt FROM messages WHERE conversation_id = ?",
                       (conversation_id,))
        count = cursor.fetchone()['cnt']

        # Ne synchroniser que les nouveaux messages
        new_messages = messages[count:]
        
        # Mettre à jour l'état épinglé si nécessaire
        cursor.execute("""
            UPDATE conversations
            SET is_pinned = ?, title = ?
            WHERE id = ?
        """, (is_pinned, title, conversation_id))
    else:
        # Creer la conversation
        first_ts = messages[0].get('timestamp', now) if messages else now
        cursor.execute("""
            INSERT INTO conversations (id, title, provider, created_at, updated_at, is_pinned)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (conversation_id, title, provider, first_ts, now, is_pinned))
        new_messages = messages

    # Inserer les nouveaux messages
    for msg in new_messages:
        ts = msg.get('timestamp', now)
        msg_pinned = 1 if msg.get('is_pinned') else 0
        cursor.execute("""
            INSERT INTO messages (conversation_id, role, content, provider, timestamp, is_pinned)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (conversation_id, msg['role'], msg['content'], provider, ts, msg_pinned))

    # Mettre a jour le timestamp de la conversation
    if new_messages:
        cursor.execute("UPDATE conversations SET updated_at = ? WHERE id = ?", (now, conversation_id))

    conn.commit()
    conn.close()
    return len(new_messages)


def toggle_pin_conversation(conversation_id, is_pinned):
    """Épingle ou désépingle une conversation."""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        UPDATE conversations
        SET is_pinned = ?
        WHERE id = ?
    """, (1 if is_pinned else 0, conversation_id))
    conn.commit()
    conn.close()


def toggle_pin_message(conversation_id, timestamp, is_pinned):
    """Épingle ou désépingle un message spécifique identifié par sa conversation et son timestamp."""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        UPDATE messages
        SET is_pinned = ?
        WHERE conversation_id = ? AND timestamp = ?
    """, (1 if is_pinned else 0, conversation_id, timestamp))
    conn.commit()
    conn.close()


def get_memory_stats():
    """Retourne des statistiques sur la memoire conversationnelle."""
    conn = get_connection()
    cursor = conn.cursor()

    stats = {}

    cursor.execute("SELECT COUNT(*) as cnt FROM conversations")
    stats['total_conversations'] = cursor.fetchone()['cnt']

    cursor.execute("SELECT COUNT(*) as cnt FROM messages")
    stats['total_messages'] = cursor.fetchone()['cnt']

    cursor.execute("SELECT COUNT(*) as cnt FROM messages WHERE role = 'user'")
    stats['user_messages'] = cursor.fetchone()['cnt']

    cursor.execute("SELECT COUNT(*) as cnt FROM messages WHERE role = 'assistant'")
    stats['assistant_messages'] = cursor.fetchone()['cnt']

    # Taille de la DB
    if os.path.exists(DB_PATH):
        size_bytes = os.path.getsize(DB_PATH)
        if size_bytes < 1024:
            stats['db_size'] = f"{size_bytes} B"
        elif size_bytes < 1024 * 1024:
            stats['db_size'] = f"{size_bytes / 1024:.1f} KB"
        else:
            stats['db_size'] = f"{size_bytes / (1024*1024):.1f} MB"
    else:
        stats['db_size'] = "0 B"

    conn.close()
    return stats


def sanitize_fts_query(query):
    """Nettoie une requete pour FTS5 en extrayant les mots significatifs."""
    # Supprimer la ponctuation et les caracteres speciaux
    words = re.findall(r'\b[a-zA-Z\u00C0-\u024F]{3,}\b', query)
    if not words:
        return ""
    # Joindre avec OR pour une recherche plus large
    return " OR ".join(words[:10])


# ─── Auto-init si execute directement ────────────────────────────────────
if __name__ == "__main__":
    init_db()
    stats = get_memory_stats()
    print(f"Stats: {stats}")
