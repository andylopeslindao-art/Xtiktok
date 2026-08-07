# xTikTok

Um feed vertical em Flask para explorar vídeos, com reprodução HLS/MP4, busca, perfil local e comentários persistentes.

## O que funciona

- Busca e paginação no catálogo remoto.
- Reprodução com HLS.js, HLS nativo quando o navegador oferece suporte e fallback para MP4.
- Perfil local criado pela própria interface, com nome, username, bio e avatar.
- Associação de vídeos ao perfil e visualização da grade de vídeos do perfil.
- Comentários persistidos em SQLite e carregados novamente depois de recarregar a página.
- Auditoria reproduzível dos JavaScript usados pela página remota, sem copiar esse cache para o repositório.

## Rodando localmente

Requer Python 3.10+ e `flask`, `beautifulsoup4`:

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install flask beautifulsoup4
python3 server.py
```

Abra `http://127.0.0.1:5000`.

O banco é criado automaticamente em `xtiktok.sqlite3`. Para escolher outro caminho:

```bash
XTIKTOK_DB=/caminho/para/dados.sqlite3 python3 server.py
```

## Testes rápidos

```bash
python3 -m py_compile server.py scan_xv.py
node --check static/app.js
```

## Auditoria do scraping

`scan_xv.py` baixa a homepage e os scripts referenciados para `original_js_cache/` e gera `js_audit_report.json` com funções, endpoints, referências ao player, mídia e URLs de terceiros. O diretório de cache está no `.gitignore` porque são assets externos baixados durante a investigação.

O produto usa somente uma camada pequena e explícita no `server.py`: busca de páginas, extração dos valores `html5player.setVideoHLS`, `setVideoUrlHigh`, `setVideoUrlLow` e `setVideoTitle`, além da leitura do HTML de tags e resultados.

## API local

- `POST /api/profiles` cria um perfil.
- `GET /api/profiles/<id>` retorna o perfil e seus vídeos.
- `PATCH /api/profiles/<id>` edita o perfil.
- `POST /api/profiles/<id>/videos` associa um vídeo ao perfil.
- `GET /api/videos/<url>/comments` lista comentários.
- `POST /api/videos/<url>/comments` publica comentário.
- `GET /api/feed` busca vídeos remotos.

A identidade é local e simples: não há autenticação multiusuário. O navegador guarda o perfil atual no `localStorage`; o conteúdo compartilhado fica no SQLite.

## Limitações

O feed depende da disponibilidade e da estrutura HTML do site remoto. URLs de vídeo podem expirar, mudar ou exigir condições que o navegador imponha. O app não tenta contornar paywalls, autenticação ou bloqueios. Falhas remotas aparecem como estado de erro no player.

## Contribuindo

Abra uma issue descrevendo o comportamento observado e os passos para reproduzi-lo. Para mudanças maiores, inclua testes determinísticos e mantenha o scraping isolado dos dados locais.
