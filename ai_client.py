"""
ai_client.py - Unified wrapper for Claude, Gemini, Groq
Usage:
    from ai_client import ask

    response = ask("Explique les closures en JS", provider="claude")
    response = ask("Explique les closures en JS", provider="gemini")
    response = ask("Explique les closures en JS", provider="groq")
"""

import os
from dotenv import load_dotenv

# Charger les variables d'environnement au démarrage
load_dotenv()


# ─── Claude (Anthropic / OpenRouter) ───────────────────────────────────────────

def ask_claude(
    prompt: str,
    system: str = "",
    max_tokens: int = 1024,
    api_key: str = None,
    image_data: str = None,
    image_type: str = None
) -> str:
    import requests

    key = api_key or os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        raise ValueError("Clé API Anthropic (ANTHROPIC_API_KEY) manquante.")

    key_stripped = key.strip()
    if key_stripped.startswith("sk-or-v1-"):
        # Support pour OpenRouter
        headers = {
            "Authorization": f"Bearer {key_stripped}",
            "Content-Type": "application/json"
        }
        
        messages = []
        if system:
            messages.append({"role": "system", "content": system})
            
        if image_data and image_type:
            messages.append({
                "role": "user",
                "content": [
                    {
                        "type": "image_url",
                        "image_url": {
                            "url": f"data:{image_type};base64,{image_data}"
                        }
                    },
                    {
                        "type": "text",
                        "text": prompt
                    }
                ]
            })
        else:
            messages.append({"role": "user", "content": prompt})

        model = os.getenv("ANTHROPIC_MODEL", "anthropic/claude-sonnet-4")
        # S'assurer que le modèle est au bon format pour OpenRouter
        if not model.startswith("anthropic/") and "/" not in model:
            if "claude-3-5-sonnet" in model or "claude-sonnet" in model:
                model = "anthropic/claude-sonnet-4"
            elif "claude-3-opus" in model or "claude-opus" in model:
                model = "anthropic/claude-opus-latest"
            else:
                model = "anthropic/claude-sonnet-4"
        elif model == "anthropic/claude-3.5-sonnet":
            model = "anthropic/claude-sonnet-4"

        data = {
            "model": model,
            "messages": messages,
            "max_tokens": max_tokens
        }
        resp = requests.post("https://openrouter.ai/api/v1/chat/completions", headers=headers, json=data)
        resp.raise_for_status()
        return resp.json()["choices"][0]["message"]["content"]

    # Comportement Anthropic standard
    model = os.getenv("ANTHROPIC_MODEL", "claude-3-5-sonnet-20241022")
    headers = {
        "x-api-key": key_stripped,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json"
    }

    content_blocks = []
    if image_data and image_type:
        content_blocks.append({
            "type": "image",
            "source": {
                "type": "base64",
                "media_type": image_type,
                "data": image_data
            }
        })
    content_blocks.append({
        "type": "text",
        "text": prompt
    })

    data = {
        "model": model,
        "max_tokens": max_tokens,
        "messages": [{"role": "user", "content": content_blocks}],
    }
    if system:
        data["system"] = system

    resp = requests.post("https://api.anthropic.com/v1/messages", headers=headers, json=data)
    resp.raise_for_status()
    return resp.json()["content"][0]["text"]


# ─── Gemini (Google) ──────────────────────────────────────────────────────────

def ask_gemini(
    prompt: str,
    system: str = "",
    max_tokens: int = 1024,
    api_key: str = None,
    image_data: str = None,
    image_type: str = None
) -> str:
    import requests

    key = api_key or os.environ.get("GEMINI_API_KEY")
    if not key:
        raise ValueError("Clé API Gemini (GEMINI_API_KEY) manquante.")

    model_name = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent?key={key}"
    headers = {"Content-Type": "application/json"}
    
    parts = []
    if image_data and image_type:
        parts.append({
            "inlineData": {
                "mimeType": image_type,
                "data": image_data
            }
        })
    parts.append({"text": prompt})
    
    contents = [{"role": "user", "parts": parts}]
    data = {"contents": contents, "generationConfig": {"maxOutputTokens": max_tokens}}
    if system:
        data["systemInstruction"] = {"parts": [{"text": system}]}

    resp = requests.post(url, headers=headers, json=data)
    resp.raise_for_status()
    return resp.json()["candidates"][0]["content"]["parts"][0]["text"]


# ─── Groq ─────────────────────────────────────────────────────────────────────

def ask_groq(
    prompt: str,
    system: str = "",
    max_tokens: int = 1024,
    api_key: str = None,
    image_data: str = None,
    image_type: str = None
) -> str:
    if image_data:
        raise ValueError("Groq ne prend pas en charge l'analyse directe d'images dans cette interface. Veuillez utiliser Gemini ou Claude.")

    import requests

    key = api_key or os.environ.get("GROQ_API_KEY")
    if not key:
        raise ValueError("Clé API Groq (GROQ_API_KEY) manquante.")

    model = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")
    headers = {
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json"
    }

    messages = []
    if system:
        messages.append({"role": "system", "content": system})
    messages.append({"role": "user", "content": prompt})

    data = {
        "model": model,
        "messages": messages,
        "max_tokens": max_tokens,
    }
    resp = requests.post("https://api.groq.com/openai/v1/chat/completions", headers=headers, json=data)
    resp.raise_for_status()
    return resp.json()["choices"][0]["message"]["content"]


# ─── Dispatcher ───────────────────────────────────────────────────────────────

def ask(
    prompt: str,
    provider: str = "claude",
    system: str = "",
    max_tokens: int = 1024,
    api_key: str = None,
    image_data: str = None,
    image_type: str = None,
) -> str:
    """
    Args:
        prompt:     Le message utilisateur.
        provider:   "claude" | "gemini" | "groq"
        system:     Instruction système optionnelle.
        max_tokens: Nombre max de tokens dans la réponse.
        api_key:    Clé API facultative fournie pour surcharger le .env.
        image_data: Données de l'image encodées en base64 (facultatif).
        image_type: Type MIME de l'image (facultatif).

    Returns:
        La réponse textuelle du modèle.
    """
    if provider == "claude":
        return ask_claude(prompt, system=system, max_tokens=max_tokens, api_key=api_key, image_data=image_data, image_type=image_type)
    elif provider == "gemini":
        return ask_gemini(prompt, system=system, max_tokens=max_tokens, api_key=api_key, image_data=image_data, image_type=image_type)
    elif provider == "groq":
        return ask_groq(prompt, system=system, max_tokens=max_tokens, api_key=api_key, image_data=image_data, image_type=image_type)
    else:
        raise ValueError(f"Provider inconnu: '{provider}'.")


# ─── Test rapide ──────────────────────────────────────────────────────────────

if __name__ == "__main__":
    prompt = "Dis bonjour en une phrase."
    for p in ["claude", "gemini", "groq"]:
        print(f"\n[{p.upper()}]")
        try:
            print(ask(prompt, provider=p))
        except Exception as e:
            print(f"  Erreur: {e}")
