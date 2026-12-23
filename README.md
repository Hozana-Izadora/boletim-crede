# Boletim Diário de Tráfego: CREDE 18 Crato

App (PWA) para o motorista registrar viagens, acompanhar a km rodada e gerar o boletim mensal em PDF (frente e verso), no modelo da folha impressa do Boletim Diário de Tráfego.

- **Vários veículos:** cada um tem apelido, tipo, modelo e placa (cadastro em *Perfil*). Cada viagem, abastecimento, troca de óleo e verso pertence a um veículo. No fim do mês sai **um PDF por veículo usado**.
- Funciona **sem internet**. Os dados ficam no celular (IndexedDB).
- Backup manual: em **Perfil**, toque em **Fazer backup** e escolha *Drive* no menu de compartilhar.
- O PDF tem 2 páginas. Imprima frente e verso.

## Testar no computador

```
python -m http.server 8080
```
Abra `http://localhost:8080` no Chrome. Para simular o celular: F12 e depois o ícone de dispositivo móvel.

## Publicar (grátis) e instalar no celular

O service worker exige HTTPS, então use o GitHub Pages:
1. Crie um repositório no GitHub e envie todos os arquivos desta pasta.
2. No repositório, abra **Settings → Pages**. Em *Branch*, escolha `main` / `root` e salve.
3. No celular, abra no Chrome a URL `https://SEU-USUARIO.github.io/NOME-DO-REPO/`.
4. Toque no menu ⋮ e depois em **Instalar app** (ou "Adicionar à tela inicial").

## Ao alterar o código

Aumente a versão em `sw.js` (`const CACHE = 'boletim-v2'`). Assim os celulares recebem o aviso "Nova versão disponível".
Se criar arquivos novos, inclua-os também na lista `ARQUIVOS` do `sw.js`.

## Estrutura

| Arquivo | Função |
|---|---|
| `index.html`, `css/styles.css` | Estrutura e visual (cores das logos) |
| `js/app.js` | Rotas, primeiro acesso, modais, service worker |
| `js/db.js` | Armazenamento local (IndexedDB) + migração dos dados antigos |
| `js/veiculos.js` | Cadastro de veículos (tipos, formulário, modal) |
| `js/views/*.js` | Telas: início, viagem, mês, perfil |
| `js/pdf.js` | Geração do PDF (jsPDF + autotable em `vendor/`) |
| `js/backup.js` | Backup/restauração em arquivo JSON |
| `sw.js`, `manifest.webmanifest` | Funcionamento offline e instalação |
