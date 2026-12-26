# Boletim Diário de Tráfego: CREDE 18 Crato

App (PWA) para o motorista registrar viagens, acompanhar a km rodada, consultar a **agenda de viagens** e gerar o boletim mensal em PDF (frente e verso), no modelo da folha impressa.

- **Agenda compartilhada:** qualquer usuário agenda o dia da viagem, o motorista, o destino e os horários de saída e chegada. As viagens de cada um são reconhecidas pelo **nome** (sem diferenciar acentos nem maiúsculas) e aparecem em verde com o selo "Você". Na Início, **Iniciar viagem** abre o registro já preenchido.
- **Vários veículos:** cada um tem apelido, tipo, modelo e placa. No fim do mês sai **um PDF por veículo usado**.
- **Login:** nome + PIN. Cada pessoa vê apenas as próprias viagens; a agenda é de todos.
- **Funciona sem internet:** os dados ficam no celular (IndexedDB) e são enviados ao servidor (Postgres) quando há conexão. O ícone no cabeçalho mostra `✓` (tudo enviado) ou `↻ N` (N alterações aguardando).

## Colocar no ar (VPS Ubuntu + Docker)

Você precisa de:
- uma VPS Ubuntu;
- um domínio (ex.: `boletim.seudominio.com.br`) com um **registro DNS A** apontando para o IP da VPS.

O HTTPS é gerado automaticamente pelo Caddy, e o app só instala no celular com HTTPS.

```bash
# 1. Docker
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER   # saia e entre de novo no SSH

# 2. Firewall (se usar ufw)
sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw enable

# 3. Código e configuração
git clone https://github.com/Hozana-Izadora/boletim-crede.git
cd boletim-crede
cp .env.example .env
nano .env        # DOMINIO, POSTGRES_PASSWORD (senha longa) e CODIGO_CONVITE

# 4. Subir
docker compose up -d --build
docker compose logs -f app     # deve mostrar "Migração aplicada" e "rodando na porta 3000"
```

Abra `https://SEU-DOMINIO` no celular (Chrome) e toque em ⋮ → **Instalar app**. Para criar o acesso, a pessoa informa nome, PIN e o **código de convite** do `.env`.

### Tarefas do dia a dia

| O quê | Comando (na pasta `boletim-crede`) |
|---|---|
| Atualizar o app após mudanças no GitHub | `git pull && docker compose up -d --build` |
| Ver os usuários cadastrados | `docker compose exec app node scripts/resetar-pin.js --listar` |
| Trocar o PIN de quem esqueceu | `docker compose exec app node scripts/resetar-pin.js "Nome Completo" 1234` |
| Ver os logs | `docker compose logs -f app` |
| Backup do banco | `docker compose exec -T db pg_dump -U boletim boletim \| gzip > ~/backup-boletim-$(date +%F).sql.gz` |
| Restaurar o backup do banco | `gunzip -c ARQUIVO.sql.gz \| docker compose exec -T db psql -U boletim boletim` (em um banco vazio) |

Backup diário automático: rode `crontab -e` e adicione a linha abaixo, trocando o caminho:
```
0 2 * * * cd /home/USUARIO/boletim-crede && mkdir -p ~/backups && docker compose exec -T db pg_dump -U boletim boletim | gzip > ~/backups/boletim-$(date +\%F).sql.gz && find ~/backups -name 'boletim-*.sql.gz' -mtime +30 -delete
```

O Postgres não fica exposto na internet: só o contêiner do app acessa o banco. Os dados ficam no volume Docker `dados-postgres`.

### Trazer os dados do app antigo (GitHub Pages)

O endereço novo é outro, então os dados do celular não passam sozinhos:
1. No app antigo (github.io), abra **Perfil** e toque em **Fazer backup**. Salve o arquivo.
2. No app novo, entre com nome e PIN. Na tela de cadastro do veículo, toque em **Importar backup** (ou depois, em **Perfil → Importar backup**).
3. Depois que todos tiverem migrado, desative o GitHub Pages em *Settings → Pages* do repositório.

## Testar no computador

Com o Docker Desktop:
```bash
cp .env.example .env    # DOMINIO=localhost
# docker-compose.override.yml (não vai para o Git):
#   services:
#     app:   { ports: ["127.0.0.1:3000:3000"] }
#     caddy: { profiles: ["desligado"] }
docker compose up -d --build
```
Abra `http://localhost:3000`. Para simular o celular: F12 e depois o ícone de dispositivo móvel.

## Ao alterar o código

- Aumente a versão em `public/sw.js` (`const CACHE = 'boletim-v3'`). Assim os celulares recebem o aviso "Nova versão disponível". Arquivos novos também entram na lista `ARQUIVOS`.
- Mudança no banco: crie `server/src/migrations/002_descricao.sql`. Ela é aplicada sozinha quando o app inicia.

## Estrutura

| Arquivo | Função |
|---|---|
| `public/index.html`, `public/css/styles.css` | Estrutura e visual (cores das logos) |
| `public/js/app.js` | Rotas, login, modais, indicador de sincronização, service worker |
| `public/js/db.js` | Armazenamento local (IndexedDB) + fila de alterações pendentes |
| `public/js/sync.js`, `public/js/api.js` | Sincronização com o servidor |
| `public/js/views/*.js` | Telas: início, agenda, viagem, mês, perfil |
| `public/js/pdf.js` | Geração do PDF (jsPDF + autotable em `public/vendor/`) |
| `server/src/index.js` | API (`/api/login`, `/api/cadastro`, `/api/sync`…) e arquivos do app |
| `server/src/sync.js` | Regras da sincronização (quem editou por último vence) |
| `server/src/migrations/` | Estrutura do banco Postgres |
| `Dockerfile`, `docker-compose.yml`, `Caddyfile` | Contêineres: app, Postgres e HTTPS |
