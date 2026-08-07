import json
import os
import re
import subprocess
from urllib.parse import urljoin, urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(ROOT, 'original_js_cache')
REPORT = os.path.join(ROOT, 'js_audit_report.json')
USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/122 Safari/537.36'


def curl_text(url):
    result = subprocess.run(['curl', '-L', '--compressed', '--retry', '3', '--retry-delay', '2', '--connect-timeout', '15', '--max-time', '45', '-A', USER_AGENT, '-H', 'Accept-Language: pt-BR,pt;q=0.9,en;q=0.8', '-sS', url], capture_output=True, text=True, timeout=60)
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or f'curl exit {result.returncode}')
    return result.stdout


def safe_name(url, index):
    name = os.path.basename(urlparse(url).path) or f'script_{index}.js'
    return f'{index:03d}_{re.sub(r"[^a-zA-Z0-9._-]", "_", name)}'


def extract_urls(source):
    return sorted(set(re.findall(r'https?://[^\s"\'<>\\]+', source)))


def audit_file(path):
    source = open(path, encoding='utf-8', errors='ignore').read()
    functions = sorted(set(re.findall(r'(?:function|class)\s+([A-Za-z_$][\w$]*)', source)))
    endpoints = sorted(set(re.findall(r'["\']((?:/|https?://)[^"\'\s<>]+)["\']', source)))
    player = sorted(set(re.findall(r'html5player\.[A-Za-z_$][\w$]*', source)))
    ajax_tokens = sorted(set(re.findall(r'\b(?:ajax|fetch|XMLHttpRequest|require|define)\b', source, re.I)))
    media = sorted(set(re.findall(r'[^"\'\s<>]+\.(?:m3u8|mp4)(?:\?[^"\'\s<>]*)?', source, re.I)))
    urls = extract_urls(source)
    return {'file': os.path.basename(path), 'bytes': os.path.getsize(path), 'functions': functions[:500], 'function_count': len(functions), 'endpoints': endpoints[:500], 'player_references': player, 'ajax_tokens': ajax_tokens, 'media_references': media[:200], 'third_party_urls': urls[:500], 'counts': {'endpoints': len(endpoints), 'third_party_urls': len(urls), 'media': len(media)}}


def main():
    os.makedirs(CACHE, exist_ok=True)
    homepage_path = os.path.join(CACHE, 'homepage.html')
    try:
        homepage = curl_text('https://www.xvideos.com/?k=hardcore')
        open(homepage_path, 'w', encoding='utf-8').write(homepage)
    except Exception as error:
        if not os.path.exists(homepage_path):
            raise SystemExit(f'Não foi possível baixar a página: {error}')
        homepage = open(homepage_path, encoding='utf-8', errors='ignore').read()
    links = [urljoin('https://www.xvideos.com/', link) for link in dict.fromkeys(re.findall(r'<script[^>]+src=["\']([^"\']+\.js[^"\']*)', homepage, re.I))]
    manifest = []
    for index, link in enumerate(links, 1):
        path = os.path.join(CACHE, safe_name(link, index))
        try:
            source = open(path, encoding='utf-8', errors='ignore').read() if os.path.exists(path) and os.path.getsize(path) else curl_text(link)
            open(path, 'w', encoding='utf-8').write(source)
            manifest.append({'url': link, 'file': path, 'bytes': len(source)})
        except Exception as error:
            manifest.append({'url': link, 'file': path, 'error': str(error)})
    open(os.path.join(CACHE, 'manifest.json'), 'w', encoding='utf-8').write(json.dumps(manifest, ensure_ascii=False, indent=2))
    files = [entry['file'] for entry in manifest if os.path.exists(entry['file'])]
    audits = [audit_file(path) for path in files]
    report = {'generated_by': 'scan_xv.py', 'source': 'xvideos homepage scripts', 'scripts': audits, 'summary': {'script_count': len(audits), 'player_references': sorted(set(ref for audit in audits for ref in audit['player_references']))}}
    open(REPORT, 'w', encoding='utf-8').write(json.dumps(report, ensure_ascii=False, indent=2))
    print(f'Auditoria salva em {REPORT}')


if __name__ == '__main__':
    main()
