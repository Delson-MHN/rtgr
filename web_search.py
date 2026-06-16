"""
web_search.py - Module de recherche web pour OmniBot AI
Utilise DuckDuckGo Search pour trouver des informations en ligne
sans necessiter de cle API supplementaire.
"""

import re


def search_web(query, max_results=5):
    """
    Recherche sur le web via la version HTML de DuckDuckGo.
    Retourne une liste de resultats avec titre, lien, et extrait.
    """
    import requests
    from bs4 import BeautifulSoup
    from urllib.parse import unquote

    try:
        headers = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
            'Accept-Language': 'fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7',
        }
        
        # Utiliser la version HTML (lite) de DuckDuckGo
        url = "https://html.duckduckgo.com/html/"
        data = {'q': query}
        
        response = requests.post(url, headers=headers, data=data, timeout=10)
        response.raise_for_status()
        
        soup = BeautifulSoup(response.text, 'html.parser')
        results = []
        
        # Analyser les resultats
        for a in soup.find_all('a', class_='result__url'):
            if len(results) >= max_results:
                break
                
            href = a.get('href', '')
            if href.startswith('//duckduckgo.com/l/?uddg='):
                href = unquote(href.split('uddg=')[1].split('&')[0])
                
            # Trouver le titre (dans le conteneur parent)
            title = ""
            title_elem = a.find_previous('h2', class_='result__title')
            if title_elem:
                title = title_elem.get_text(strip=True)
                
            # Trouver l'extrait (snippet)
            snippet = ""
            snippet_elem = a.find_next('a', class_='result__snippet')
            if snippet_elem:
                snippet = snippet_elem.get_text(strip=True)
                
            if href and title:
                results.append({
                    "title": title,
                    "url": href,
                    "snippet": snippet
                })
                
        return results

    except Exception as e:
        print(f"[WebSearch] Erreur: {e}")
        # En cas d'erreur, on renvoie une liste vide pour ne pas bloquer l'IA
        return []


def format_search_results_for_prompt(results):
    """
    Formate les resultats de recherche pour injection dans le prompt de l'IA.
    """
    if not results:
        return ""

    parts = []
    parts.append("=== RESULTATS DE RECHERCHE WEB ===")
    parts.append("Voici des informations trouvees sur Internet qui pourraient aider a repondre :\n")

    for i, r in enumerate(results, 1):
        title = r.get("title", "Sans titre")
        url = r.get("url", "")
        snippet = r.get("snippet", "")
        parts.append(f"{i}. **{title}**")
        parts.append(f"   Source: {url}")
        parts.append(f"   Extrait: {snippet}")
        parts.append("")

    parts.append("=== FIN DES RESULTATS WEB ===")
    parts.append("Utilise ces informations pour fournir une reponse complete et precise.")
    parts.append("Cite les sources pertinentes dans ta reponse avec les URLs.")

    return "\n".join(parts)


def scrape_url(url, max_chars=3000):
    """
    Extrait le contenu textuel d'une URL.
    Utilise pour approfondir un resultat de recherche.
    """
    import requests
    from bs4 import BeautifulSoup

    try:
        headers = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
        resp = requests.get(url, headers=headers, timeout=10)
        resp.raise_for_status()

        soup = BeautifulSoup(resp.text, 'html.parser')

        # Supprimer scripts, styles, nav, footer
        for tag in soup(['script', 'style', 'nav', 'footer', 'header', 'aside']):
            tag.decompose()

        text = soup.get_text(separator='\n', strip=True)

        # Nettoyer les lignes vides multiples
        text = re.sub(r'\n{3,}', '\n\n', text)

        return text[:max_chars]

    except Exception as e:
        print(f"[Scrape] Erreur pour {url}: {e}")
        return ""


# ─── Test rapide ─────────────────────────────────────────────────────────
if __name__ == "__main__":
    query = "Python Flask tutorial"
    print(f"Recherche: {query}\n")
    results = search_web(query, max_results=3)
    for r in results:
        print(f"  - {r['title']}")
        print(f"    {r['url']}")
        print(f"    {r['snippet'][:100]}...")
        print()
    print("\nPrompt formate:")
    print(format_search_results_for_prompt(results))
