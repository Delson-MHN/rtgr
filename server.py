from flask import Flask, request, jsonify, send_from_directory
import os
import base64
import io
from dotenv import load_dotenv
import ai_client
import database
import web_search

# Charger le .env des le demarrage du serveur
load_dotenv()

# Initialiser la base de donnees
database.init_db()

app = Flask(__name__, static_folder='static', static_url_path='/static')


def extract_text_from_pdf(base64_data):
    """Extrait le texte d'un PDF à partir de ses données encodées en base64."""
    try:
        import pypdf
        file_bytes = base64.b64decode(base64_data)
        reader = pypdf.PdfReader(io.BytesIO(file_bytes))
        text = ""
        for page in reader.pages:
            t = page.extract_text()
            if t:
                text += t + "\n"
        return text
    except Exception as e:
        print(f"[PDF Extractor] Erreur: {e}")
        return f"[Erreur lors de l'extraction du texte PDF : {e}]"


def extract_text_from_docx(base64_data):
    """Extrait le texte d'un document Word (.docx) à partir de ses données encodées en base64."""
    try:
        import zipfile
        import xml.etree.ElementTree as ET
        file_bytes = base64.b64decode(base64_data)
        with zipfile.ZipFile(io.BytesIO(file_bytes)) as docx:
            xml_content = docx.read('word/document.xml')
            root = ET.fromstring(xml_content)
            namespaces = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
            paragraphs = []
            for p in root.findall('.//w:p', namespaces):
                p_text = ""
                for t in p.findall('.//w:t', namespaces):
                    p_text += t.text if t.text else ""
                if p_text:
                    paragraphs.append(p_text)
            return "\n".join(paragraphs)
    except Exception as e:
        print(f"[DOCX Extractor] Erreur: {e}")
        return f"[Erreur lors de l'extraction du texte Word : {e}]"


@app.route('/')
def index():
    return send_from_directory(app.static_folder, 'index.html')


@app.route('/api/chat', methods=['POST'])
def chat_endpoint():
    try:
        data = request.json or {}
        message = data.get("message", "")
        provider = data.get("provider", "gemini")
        system_prompt = data.get("system_prompt", "")
        history = data.get("history", [])
        api_key = data.get("api_key", None)
        conversation_id = data.get("conversation_id", None)
        conversation_title = data.get("conversation_title", "Nouveau Chat")
        web_search_enabled = data.get("web_search_enabled", False)
        
        # Fichier optionnel attaché
        attached_file = data.get("file", None) # format: { name, type, data: "base64..." }

        # Normaliser : une chaine vide equivaut a None (utiliser la cle .env)
        if not api_key:
            api_key = None

        if not message and not attached_file:
            return jsonify({"detail": "Message ou fichier manquant"}), 400

        # ─── Traitement du fichier attaché ──────────────────────────────
        
        image_data = None
        image_type = None
        document_context = ""
        display_message = message
        
        if attached_file:
            file_name = attached_file.get("name", "Fichier")
            file_type = attached_file.get("type", "")
            file_data_b64 = attached_file.get("data", "")
            
            # Extraire la partie brute du base64
            if ';base64,' in file_data_b64:
                file_data_b64 = file_data_b64.split(';base64,')[1]
                
            if file_type.startswith("image/"):
                image_data = file_data_b64
                image_type = file_type
                display_message = f"📎 [Image jointe : {file_name}]\n{message}".strip()
            elif file_type == "application/pdf" or file_name.endswith(".pdf"):
                doc_text = extract_text_from_pdf(file_data_b64)
                document_context = f"--- CONTENU DU FICHIER PDF IMPORTÉ \"{file_name}\" ---\n{doc_text}\n--- FIN DU FICHIER ---\n\n"
                display_message = f"📎 [Document joint : {file_name}]\n{message}".strip()
            elif file_name.endswith(".docx") or file_type == "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
                doc_text = extract_text_from_docx(file_data_b64)
                document_context = f"--- CONTENU DU DOCUMENT WORD IMPORTÉ \"{file_name}\" ---\n{doc_text}\n--- FIN DU FICHIER ---\n\n"
                display_message = f"📎 [Document joint : {file_name}]\n{message}".strip()

        # ─── Enrichissement du contexte ─────────────────────────────────

        enriched_system = system_prompt or ""
        memory_used = False
        web_used = False

        # 1. Recherche dans la memoire conversationnelle (sur le message brut de l'utilisateur)
        try:
            relevant = database.search_relevant_context(
                message, limit=5, exclude_conversation_id=conversation_id
            )
            if relevant:
                memory_context = database.format_context_for_prompt(relevant)
                enriched_system = memory_context + "\n\n" + enriched_system
                memory_used = True
        except Exception as e:
            print(f"[Memory] Erreur recherche contexte: {e}")

        # 2. Recherche web si activee
        web_results = []
        if web_search_enabled:
            try:
                web_results = web_search.search_web(message, max_results=5)
                if web_results:
                    web_context = web_search.format_search_results_for_prompt(web_results)
                    enriched_system = enriched_system + "\n\n" + web_context
                    web_used = True
            except Exception as e:
                print(f"[WebSearch] Erreur recherche web: {e}")

        # ─── Construction du prompt avec historique ─────────────────────

        prompt_parts = []
        if history:
            for msg in history:
                role_name = "Utilisateur" if msg.get("role") == "user" else "Assistant"
                prompt_parts.append(f"{role_name}: {msg.get('content')}")

        # Ajouter le message actuel (avec le texte du document si présent)
        user_prompt_content = f"{document_context}{message}".strip()
        prompt_parts.append(f"Utilisateur: {user_prompt_content}")
        prompt_parts.append("Assistant: ")

        full_prompt = "\n".join(prompt_parts)

        # ─── Appel au fournisseur IA ───────────────────────────────────

        response_text = ai_client.ask(
            prompt=full_prompt,
            provider=provider,
            system=enriched_system,
            api_key=api_key,
            image_data=image_data,
            image_type=image_type,
        )

        # ─── Sauvegarde dans la base de donnees ───────────────────────

        if conversation_id:
            try:
                # Sauvegarder avec la mention de fichier joint
                database.save_message(
                    conversation_id, conversation_title,
                    "user", display_message, provider
                )
                database.save_message(
                    conversation_id, conversation_title,
                    "assistant", response_text, provider
                )
            except Exception as e:
                print(f"[DB] Erreur sauvegarde: {e}")

        return jsonify({
            "reply": response_text,
            "memory_used": memory_used,
            "web_used": web_used,
            "web_results": web_results if web_used else [],
        })

    except Exception as e:
        return jsonify({"detail": str(e)}), 500


@app.route('/api/conversations/<conversation_id>/pin', methods=['POST'])
def pin_conversation_endpoint(conversation_id):
    """Épingle ou désépingle une conversation."""
    try:
        data = request.json or {}
        is_pinned = data.get("is_pinned", False)
        database.toggle_pin_conversation(conversation_id, is_pinned)
        return jsonify({"success": True, "is_pinned": is_pinned})
    except Exception as e:
        return jsonify({"detail": str(e)}), 500


@app.route('/api/messages/pin', methods=['POST'])
def pin_message_endpoint():
    """Épingle ou désépingle un message."""
    try:
        data = request.json or {}
        conversation_id = data.get("conversation_id")
        timestamp = data.get("timestamp")
        is_pinned = data.get("is_pinned", False)
        
        if not conversation_id or not timestamp:
            return jsonify({"detail": "Paramètres conversation_id et timestamp manquants"}), 400
            
        database.toggle_pin_message(conversation_id, timestamp, is_pinned)
        return jsonify({"success": True, "is_pinned": is_pinned})
    except Exception as e:
        return jsonify({"detail": str(e)}), 500


@app.route('/api/keys/status', methods=['GET'])
def keys_status():
    """Renvoie si les cles API sont configurees dans les variables d'environnement."""
    return jsonify({
        "claude": bool(os.environ.get("ANTHROPIC_API_KEY")),
        "gemini": bool(os.environ.get("GEMINI_API_KEY")),
        "groq": bool(os.environ.get("GROQ_API_KEY")),
    })


@app.route('/api/keys/save', methods=['POST'])
def save_keys():
    """
    Sauvegarde les cles API envoyees par le frontend directement
    dans les variables d'environnement du processus serveur en cours,
    ET les persiste dans le fichier .env pour les redemarrages futurs.
    """
    data = request.json or {}
    env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.env')

    mapping = {
        "claude": "ANTHROPIC_API_KEY",
        "gemini": "GEMINI_API_KEY",
        "groq": "GROQ_API_KEY",
    }

    saved_count = 0
    for frontend_key, env_var in mapping.items():
        value = (data.get(frontend_key) or "").strip()
        if value:
            os.environ[env_var] = value
            saved_count += 1

    # Persister dans le fichier .env
    try:
        existing_lines = []
        if os.path.exists(env_path):
            with open(env_path, 'r', encoding='utf-8') as f:
                existing_lines = f.readlines()

        updated_vars = {}
        for frontend_key, env_var in mapping.items():
            value = (data.get(frontend_key) or "").strip()
            if value:
                updated_vars[env_var] = value

        new_lines = []
        seen_vars = set()
        for line in existing_lines:
            stripped = line.strip()
            matched = False
            for env_var, value in updated_vars.items():
                if stripped.startswith(f"{env_var}=") or stripped.startswith(f"{env_var} ="):
                    new_lines.append(f"{env_var}={value}\n")
                    seen_vars.add(env_var)
                    matched = True
                    break
            if not matched:
                new_lines.append(line)

        for env_var, value in updated_vars.items():
            if env_var not in seen_vars:
                new_lines.append(f"{env_var}={value}\n")

        with open(env_path, 'w', encoding='utf-8') as f:
            f.writelines(new_lines)

    except Exception as e:
        print(f"Avertissement: impossible de persister dans .env: {e}")

    return jsonify({
        "success": True,
        "saved": saved_count,
        "claude": bool(os.environ.get("ANTHROPIC_API_KEY")),
        "gemini": bool(os.environ.get("GEMINI_API_KEY")),
        "groq": bool(os.environ.get("GROQ_API_KEY")),
    })


# ─── Nouveaux endpoints pour la memoire ───────────────────────────────────

@app.route('/api/memory/stats', methods=['GET'])
def memory_stats():
    """Retourne les statistiques de la memoire conversationnelle."""
    try:
        stats = database.get_memory_stats()
        return jsonify(stats)
    except Exception as e:
        return jsonify({"detail": str(e)}), 500


@app.route('/api/conversations', methods=['GET'])
def list_conversations():
    """Liste toutes les conversations stockees en base."""
    try:
        convs = database.get_all_conversations()
        return jsonify(convs)
    except Exception as e:
        return jsonify({"detail": str(e)}), 500


@app.route('/api/conversations/sync', methods=['POST'])
def sync_conversations():
    """
    Synchronise l'historique du frontend (localStorage) vers la base de donnees.
    Recoit un objet { chats: { chat_id: { title, messages: [...] } } }
    """
    try:
        data = request.json or {}
        chats = data.get("chats", {})
        provider = data.get("provider", "gemini")
        total_synced = 0

        for chat_id, chat_data in chats.items():
            title = chat_data.get("title", "Nouveau Chat")
            messages = chat_data.get("messages", [])
            if messages:
                synced = database.sync_conversation(chat_id, title, messages, provider)
                total_synced += synced

        stats = database.get_memory_stats()
        return jsonify({
            "success": True,
            "synced_messages": total_synced,
            "stats": stats,
        })
    except Exception as e:
        return jsonify({"detail": str(e)}), 500


@app.route('/api/conversations/<conversation_id>', methods=['DELETE'])
def delete_conversation(conversation_id):
    """Supprime une conversation de la base de donnees."""
    try:
        database.delete_conversation(conversation_id)
        return jsonify({"success": True})
    except Exception as e:
        return jsonify({"detail": str(e)}), 500


# ─── Endpoint de recherche web ────────────────────────────────────────────

@app.route('/api/web-search', methods=['POST'])
def web_search_endpoint():
    """Effectue une recherche web et retourne les resultats."""
    try:
        data = request.json or {}
        query = data.get("query", "")
        max_results = data.get("max_results", 5)

        if not query:
            return jsonify({"detail": "Requete manquante"}), 400

        results = web_search.search_web(query, max_results=max_results)
        return jsonify({"results": results})
    except Exception as e:
        return jsonify({"detail": str(e)}), 500


if __name__ == '__main__':
    print("[*] Demarrage du serveur OmniBot AI sur http://127.0.0.1:8000")
    print(f"[*] Base de donnees: {database.DB_PATH}")
    app.run(host='127.0.0.1', port=8000, debug=False)
