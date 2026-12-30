# Soluções Rápidas

Sistema (PWA) de manutenção predial: cadastro, chamados, agenda, documentos, notas fiscais, cobranças e veículo.
A tela é publicada pelo GitHub Pages; os fluxos (n8n) e o banco (PostgreSQL) rodam no computador do dono,
expostos por um Cloudflare Tunnel.

- `index.html`, `landing.css`, `landing.js`: site institucional (a raiz `/`)
- `conta.html`: entrar, criar conta por convite e recuperar senha (e-mail e senha)
- `sistema.html`, `css/`, `js/`: o sistema (um arquivo por assunto)
- `n8n/`: fluxos; `banco/`: banco de dados, serviços locais e testes
- `manifest.json`, `service-worker.js`, `icons/`: instalação como app
- `CONTEXTO.md`: o manual do projeto

## Ligar

1. No computador do servidor, abrir o atalho **"Servidor (ligar e desligar)"**.
2. O endereço do túnel muda a cada vez que liga: colar o novo em "⚙ Endereço do servidor", no pé da tela
   de entrada, em cada aparelho.

O endereço do túnel, senhas e chaves nunca entram neste repositório (ele é público).
