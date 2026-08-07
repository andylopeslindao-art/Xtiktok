import html as html_lib
import json
import os
import random
import re
import sqlite3
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager

from bs4 import BeautifulSoup
from flask import Flask, jsonify, request, send_from_directory

app = Flask(__name__, static_folder='static')

USER_AGENTS = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.3 Safari/605.1.15',
    'Mozilla/5.0 (X11; Linux x86_64; rv:123.0) Gecko/20100101 Firefox/123.0',
    'curl/8.4.0',
]
BASE_URL = 'https://www.xvideos.com'
FETCH_TIMEOUT = 12
CACHE_TTL = 45
DATABASE_PATH = os.environ.get('XTIKTOK_DB', os.path.join(os.path.dirname(__file__), 'xtiktok.sqlite3'))
_cache = {}
_cache_lock = threading.Lock()


def get_headers():
    return {'User-Agent': random.choice(USER_AGENTS), 'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8', 'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7', 'Connection': 'keep-alive', 'Upgrade-Insecure-Requests': '1', 'DNT': '1'}


def fetch_html(url):
    now = time.monotonic()
    with _cache_lock:
        cached = _cache.get(url)
        if cached and now - cached[0] < CACHE_TTL:
            return cached[1]
    try:
        req = urllib.request.Request(url, headers=get_headers())
        with urllib.request.urlopen(req, timeout=FETCH_TIMEOUT) as response:
            content = response.read().decode('utf-8', errors='ignore')
        with _cache_lock:
            _cache[url] = (time.monotonic(), content)
        return content
    except Exception as error:
        print(f'[!] Erro ao buscar HTML: {error}')
        return ''


def _extract_player_value(source, name, as_url=False):
    match = re.search(rf"html5player\.{name}\(\s*(['\"])(.*?)\1\s*\)", source, re.DOTALL)
    if not match:
        return None
    value = html_lib.unescape(match.group(2)).replace('\\/', '/').replace('\\u0026', '&')
    return urllib.parse.urljoin(BASE_URL, value) if as_url else value


def _extract_url(source, name):
    return _extract_player_value(source, name, as_url=True)


def get_video_stream_details(video_url):
    source = fetch_html(video_url)
    if not source:
        return None
    return {'title': _extract_player_value(source, 'setVideoTitle') or 'Vídeo Adulto', 'hls_m3u8': _extract_url(source, 'setVideoHLS'), 'mp4_high': _extract_url(source, 'setVideoUrlHigh'), 'mp4_low': _extract_url(source, 'setVideoUrlLow')}


def get_full_video_data(video):
    try:
        details = get_video_stream_details(video['page_url'])
        if details:
            video.update({'hls_m3u8': details.get('hls_m3u8'), 'mp4_high': details.get('mp4_high'), 'mp4_low': details.get('mp4_low'), 'clean_title': details.get('title')})
    except Exception as error:
        print(f"[!] Falha ao enriquecer {video.get('page_url')}: {error}")
    return video


def search_xvideos(keyword, limit=8, page=0, sort=None, durf=None):
    keyword = (keyword or '').strip()[:120]
    url = f'{BASE_URL}/?k={urllib.parse.quote(keyword or "brasileira")}&p={page}'
    if sort:
        url += f'&sort={urllib.parse.quote(sort[:30])}'
    if durf:
        url += f'&durf={urllib.parse.quote(durf[:30])}'
    source = fetch_html(url)
    if not source:
        return []
    soup = BeautifulSoup(source, 'html.parser')
    results = []
    for element in soup.select('#content .mozaique .thumb-block'):
        if len(results) >= limit or {'sponsor', 'promo'} & set(element.get('class', [])):
            continue
        title_el = element.select_one('p.title a')
        link = title_el.get('href') if title_el else None
        if not link:
            continue
        page_url = urllib.parse.urljoin(BASE_URL, link)
        thumb_el = element.select_one('.thumb img') or element.select_one('img')
        duration_el = element.select_one('.duration')
        uploader_el = element.select_one('.name')
        results.append({'id': page_url, 'page_url': page_url, 'title': title_el.get_text(' ', strip=True), 'thumbnail': (thumb_el.get('data-src') or thumb_el.get('src')) if thumb_el else '', 'duration': duration_el.get_text(' ', strip=True) if duration_el else '', 'uploader': uploader_el.get_text(' ', strip=True) if uploader_el else 'xTikTok', 'views': element.select_one('.metadata').get_text(' ', strip=True) if element.select_one('.metadata') else '...'})
    with ThreadPoolExecutor(max_workers=min(6, max(1, len(results)))) as executor:
        enriched = list(executor.map(get_full_video_data, results))
    return [item for item in enriched if item.get('hls_m3u8') or item.get('mp4_high') or item.get('mp4_low')]


@contextmanager
def db_connection():
    connection = sqlite3.connect(DATABASE_PATH)
    connection.row_factory = sqlite3.Row
    try:
        yield connection
        connection.commit()
    finally:
        connection.close()


def init_db():
    os.makedirs(os.path.dirname(DATABASE_PATH) or '.', exist_ok=True)
    with db_connection() as db:
        db.executescript('''
            CREATE TABLE IF NOT EXISTS profiles (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                display_name TEXT NOT NULL,
                bio TEXT NOT NULL DEFAULT '',
                avatar_url TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS profile_videos (
                profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
                video_url TEXT NOT NULL,
                title TEXT NOT NULL DEFAULT '',
                thumbnail TEXT NOT NULL DEFAULT '',
                stream_url TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (profile_id, video_url)
            );
            CREATE TABLE IF NOT EXISTS comments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                video_url TEXT NOT NULL,
                author TEXT NOT NULL,
                body TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS comments_video_idx ON comments(video_url, id);
        ''')


def row_dict(row):
    return dict(row) if row else None


def json_body():
    return request.get_json(silent=True) or {}


def text_field(data, key, maximum, required=False):
    value = str(data.get(key, '')).strip()
    if required and not value:
        raise ValueError(f'{key} é obrigatório')
    if len(value) > maximum:
        raise ValueError(f'{key} excede {maximum} caracteres')
    return value


@app.get('/api/categories')
def categories():
    source = fetch_html(f'{BASE_URL}/tags')
    if not source:
        return jsonify([])
    soup = BeautifulSoup(source, 'html.parser')
    items = []
    for link in soup.select('a[href*="/tags/"]'):
        label = link.get_text(' ', strip=True)
        if label and label not in items:
            items.append(label)
        if len(items) >= 24:
            break
    return jsonify(items)


@app.get('/api/feed')
def feed():
    query = request.args.get('q', 'brasileira')
    try:
        limit = min(24, max(1, int(request.args.get('limit', 8))))
    except (TypeError, ValueError):
        limit = 8
    try:
        page = min(10000, max(0, int(request.args.get('p', 0))))
    except (TypeError, ValueError):
        page = 0
    return jsonify(search_xvideos(query, limit, page, request.args.get('sort'), request.args.get('durf')))


@app.post('/api/profiles')
def create_profile():
    data = json_body()
    try:
        username = text_field(data, 'username', 32, True).lower().replace(' ', '_')
        display_name = text_field(data, 'display_name', 80, True)
        bio = text_field(data, 'bio', 280)
        avatar_url = text_field(data, 'avatar_url', 500)
        with db_connection() as db:
            cursor = db.execute('INSERT INTO profiles (username, display_name, bio, avatar_url) VALUES (?, ?, ?, ?)', (username, display_name, bio, avatar_url))
            profile_id = cursor.lastrowid
            profile = db.execute('SELECT * FROM profiles WHERE id = ?', (profile_id,)).fetchone()
        return jsonify(row_dict(profile)), 201
    except ValueError as error:
        return jsonify({'error': str(error)}), 400
    except sqlite3.IntegrityError:
        return jsonify({'error': 'Esse username já está em uso'}), 409


@app.route('/api/profiles/<int:profile_id>', methods=['GET', 'PATCH'])
def profile(profile_id):
    if request.method == 'PATCH':
        data = json_body()
        try:
            display_name = text_field(data, 'display_name', 80, True)
            bio = text_field(data, 'bio', 280)
            avatar_url = text_field(data, 'avatar_url', 500)
            with db_connection() as db:
                cursor = db.execute('UPDATE profiles SET display_name = ?, bio = ?, avatar_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', (display_name, bio, avatar_url, profile_id))
                if cursor.rowcount == 0:
                    return jsonify({'error': 'Perfil não encontrado'}), 404
        except ValueError as error:
            return jsonify({'error': str(error)}), 400
    with db_connection() as db:
        profile_row = db.execute('SELECT * FROM profiles WHERE id = ?', (profile_id,)).fetchone()
        if not profile_row:
            return jsonify({'error': 'Perfil não encontrado'}), 404
        videos = db.execute('SELECT video_url, title, thumbnail, stream_url, created_at FROM profile_videos WHERE profile_id = ? ORDER BY created_at DESC', (profile_id,)).fetchall()
    result = row_dict(profile_row)
    result['videos'] = [row_dict(video) for video in videos]
    result['video_count'] = len(videos)
    return jsonify(result)


@app.post('/api/profiles/<int:profile_id>/videos')
def attach_video(profile_id):
    data = json_body()
    try:
        video_url = text_field(data, 'video_url', 1000, True)
        title = text_field(data, 'title', 300)
        thumbnail = text_field(data, 'thumbnail', 1000)
        stream_url = text_field(data, 'stream_url', 1000)
        with db_connection() as db:
            if not db.execute('SELECT 1 FROM profiles WHERE id = ?', (profile_id,)).fetchone():
                return jsonify({'error': 'Perfil não encontrado'}), 404
            db.execute('INSERT OR REPLACE INTO profile_videos (profile_id, video_url, title, thumbnail, stream_url) VALUES (?, ?, ?, ?, ?)', (profile_id, video_url, title, thumbnail, stream_url))
            video = db.execute('SELECT video_url, title, thumbnail, stream_url, created_at FROM profile_videos WHERE profile_id = ? AND video_url = ?', (profile_id, video_url)).fetchone()
        return jsonify(row_dict(video)), 201
    except ValueError as error:
        return jsonify({'error': str(error)}), 400


@app.get('/api/videos/<path:video_url>/comments')
def list_comments(video_url):
    with db_connection() as db:
        rows = db.execute('SELECT id, video_url, author, body, created_at FROM comments WHERE video_url = ? ORDER BY id ASC', (video_url,)).fetchall()
    return jsonify([row_dict(row) for row in rows])


@app.post('/api/videos/<path:video_url>/comments')
def add_comment(video_url):
    data = json_body()
    try:
        author = text_field(data, 'author', 60) or 'Você'
        body = text_field(data, 'body', 500, True)
        with db_connection() as db:
            cursor = db.execute('INSERT INTO comments (video_url, author, body) VALUES (?, ?, ?)', (video_url, author, body))
            comment = db.execute('SELECT id, video_url, author, body, created_at FROM comments WHERE id = ?', (cursor.lastrowid,)).fetchone()
        return jsonify(row_dict(comment)), 201
    except ValueError as error:
        return jsonify({'error': str(error)}), 400


@app.get('/')
def index():
    return send_from_directory('static', 'index.html')


@app.get('/static/<path:path>')
def serve_static(path):
    return send_from_directory('static', path)


init_db()

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    print(f'\n⚡ xTikTok em http://localhost:{port} ⚡\n')
    app.run(host='0.0.0.0', port=port, debug=True)
