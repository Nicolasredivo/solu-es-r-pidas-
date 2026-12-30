# Contexto do projeto (ler antes de mexer)

Manual enxuto (30/12/2026). Detalhe antigo (só no PC, fora do git; consultar só quando precisar):
- `docs/historico/CONTEXTO-completo-2026-12-30.md`: este manual antes de enxugar (versões publicadas, ids dos fluxos antigos, detalhes por tela).
- `docs/historico/CONTEXTO-completo-2026-11-30.md`: tudo até 22/11/2026 (índice por linha no fim).

Ao fechar um bloco de trabalho: atualizar **Pendente agora** e a seção afetada. Regras de trabalho e lembretes ficam na memória do Claude.

## 1. Dono e jeito de trabalhar

- Soluções Rápidas (manutenção predial, Joinville/SC). Dono **sem formação técnica**: linguagem do dia a dia, solução mais simples que funcione, passos literais, termo de interface em inglês com tradução.
- Formato de resposta: ver `CLAUDE.md`. Etapas pequenas (planejar → confirmar → mostrar funcionando); no máximo 3 perguntas de clique.
- Um commit por funcionalidade (ponto de restauração).
- Nota, cobrança, cadastro etc. pedidos no chat saem **pelo sistema como API** (skill `sistema-api`, `nota-sistema.js`), nunca portal nem clicando na tela.
- Ajudantes (Agent em worktree): pedido médio/grande vai para um (Sonnet: texto/cor/leitura; Opus: dinheiro, NFS-e, segurança, auditoria). Sugerir modelo/esforço e esperar o ok. Ajudante não vê a tela (conferir antes de publicar); mesma tela = mesmo ajudante.

## 2. Arquitetura

PWA em **HTML/CSS/JS puro, sem framework e sem build** (manter). O app é só a tela; automações no **n8n**; dados em **PostgreSQL no PC do dono**.

- Site: https://nicolasredivo.github.io/solu-es-r-pidas-/ (GitHub Pages, repositório **PÚBLICO** `Nicolasredivo/solu-es-r-pidas-`, branch `claude/pwa-n8n-interface-6s1orn`; `main` só tem README).
- Arquivos: `index.html`+`landing.*` (institucional); `sistema.html`+`js/`+`css/` (sistema, um arquivo por assunto; mapa em "Telas e editor"); `conta.html/js/css` (login); `service-worker.js` (subir a versão atualiza o app instalado); `manifest.json`; `pdf-documentos.js`, `ler-crlv.js`, `vendor/` (jsPDF, pdf.js). `config.js`: `N8N_BASE_URL` vazio de propósito (endereço do túnel em `localStorage.n8n_base_url`, via "⚙ Endereço do servidor" no `conta.html`).
- n8n 2.31.5 em `localhost:5678` + Cloudflare Tunnel (`C:\cloudflared`; endereço **muda a cada reinício**). App manda `URLSearchParams` (listas/objetos como texto JSON num campo).
- PostgreSQL 17.11 (`C:\Users\rediv\postgresql`; dados em `C:\Users\rediv\banco-solucoes\dados`; `localhost:5432`, banco `solucoes`, usuário `n8n_app`; senhas em `C:\Users\rediv\senha-banco.txt`).
- **Airtable local** (`banco/airtable-local.js`, `127.0.0.1:5690`, com token): imita a API do Airtable sobre o PostgreSQL (nomes e ids `rec…` mantidos; credencial n8n `yzToTcui3yVtKT5d`). Desconhecido = 422. **Lê tabelas/colunas só ao ligar** (novidade exige reabrir o servidor). Tipos: text, integer, numeric, boolean, date, timestamptz, jsonb, text[]. Tabela nova: `BASES` no `airtable-local.js` + `banco/schema.sql`.
- Anexos em `banco-solucoes\anexos`; fluxo `App - Anexo` (`/webhook/anexo?id=`, sem login: o código é a chave). Webhooks respondem com `CSP: sandbox`: PDF vai por `fetch` + `blob:` (`abrirPdfEmNovaAba`).
- **Serviço de notas** (`banco/nfse-local.js`, `127.0.0.1:5691`): ver seção 5.
- Servidores: atalho do dono **"Servidor (ligar e desligar)"** (`n8n-launcher\servidor.ps1`). **Eu nunca ligo/reinicio** (morrem com a sessão): pedir ao dono.

### Bases e tabelas
- Cadastro `app6PyYmtFduIMp7B`: `Entidades_Cadastradas` `tbl5Joji6gAir3mNh` (clientes, "mãe"), `Locais_Atendimento` `tblffVczCf1VeNxs7`, `Contatos_Solicitantes` `tblXXOEOCwQnC2qFX`, `Chamados` `tbltipxOIw8F96QHO`.
- Financeiro `appjAmWXV7Zr33UqE`: `Despesas` `tblNduEKl2jY280V0`, `Fornecedores` `tblhsabIIg8SLqMMj`, `Recorrentes` `tblb8QplhcGRP6SZ7`, `Recebimentos` `tbl4tMnm3t3peeLYo`, `Config_Financeiro` `tbl3uT9h7ZYXnfR7E` (UMA linha `Chave='principal'`, a real é `rec0srmyjsL0XmrBv`), `Conferencias` `tblIrMrXYI6FZdKfS`, `Retiradas` `tblh3m5JB6N2sNs5i`, `Cartoes` `tblzJwNGcTpvGmYiM`, `Pagamentos_Fatura` `tbldfftPos0qX7nlm`.
- Outras: `Usuarios`, `Sessoes`, `Visitas` `tblmeNdVfOE9AYptk`, `Emails` `tblEmailsCadast01`, `Sindicaturas`, `Administradoras`, `Empresas_Emissoras` `tblEmpresasEmiss1`, `Notas_Fiscais` `tblNotasFiscais1`, `Veiculos` `tblVeiculosFrota1`, `Pneus` `tblPneusVeiculo01`, `Geo_Enderecos` `tblGeoEnderecos01`, `Arquivos_Cliente` `tblArquivosClie01`, `Cobranca_Eventos`, `Conciliacao`, `Cobranca_Estado`, `Login_Tentativas`, `Extrato_Saidas`.
- A base "ERP Soluções Rápidas - Produção" (`appvRrT2s6rK7jOKh`) não é usada nem base para construir.

### Armadilhas de dados e n8n
- Vínculo só no lado "filho"; `Usuarios.Email` e `Chamados.Numero_Chamado` únicos; `Contatos_Solicitantes.Entidades_Vinculadas` é `text[]`.
- Caixinha desmarcada **não vem** (usar `Boolean(campo)`); 10 registros por gravação; "search" com `alwaysOutputData` sempre emite 1 item (checar `registro.id`); nó Airtable 2.2 (campos em `.fields`).
- n8n roda um nó por vez e o passo seguinte **uma vez por item** (juntar em um item entre buscas). Cópia de teste de fluxo: apagar só após ~40 s.

### Credenciais n8n
Asaas CNPJ 1 `99sqJeNJjk6jJRgZ`; Asaas CNPJ 2 `zu74V1t3VpbrGzBO` (chave em `chave-asaas-cnpj2.txt`; nunca exibir); "Banco local - n8n_app (cobrancas)"; SMTP "Gmail - Recuperacao de senha (Solucoes Rapidas)" (`adm.solucoes.rapidas@gmail.com`); Anthropic (botão Aprimorar, fluxo `aprimorar-texto`).

### n8n pela API
- Chave em `C:\Users\rediv\chave-n8n.txt`; `localhost:5678/api/v1/...` com `X-N8N-API-KEY`. **`PUT` despublica** (republicar com `/activate`). `settings` só aceita `executionOrder`, `saveDataSuccessExecution`, `saveDataErrorExecution`. Depurar: `/executions?workflowId=..&includeData=true`.
- Nunca expressão no "Send Body" do nó HTTP. BrasilAPI limita por minuto (429) e exige `User-Agent`. Fluxo de autenticação: publicar pela UI, com o dono.
- Cópias em `n8n/*.json` (senha/JWT viram `TROQUE-…`). `node n8n/exportar.js` regrava; `node n8n/conferir-segredos.js` **antes de todo commit**.
- Ids: testar-conexao `cgtZoemwpad0tVTN`; consultar-documento `jIZWUEwHUU8KnCVR`; salvar-entidade `dFV53YYjsktzuEWw`; listar-cadastros `cfcdcr5qYWIVtko2`; detalhe-cadastro `fknumisB42zBZNjS`; listar-locais `guRASaILS9KHOVpW`; listar-contatos `Se7DavX4vQrwpmsI`; atualizar-cadastro `1UbdhChF8Pfse0of`; excluir-cadastro `Zeyk3CwEDKeHjf3G`; consultar-cnpj `RBtMasPgT2AtZKMv`; contatos `E5iBUS3bqsfjm4R2`; emails `Fo4bM68iGJwROX07`; anexo `hR3mriNGyScrMXUY`; veiculo `PYsZNBI1i5To85Er`; gasto-deslocamento `vRhd7zPmjs2qzwZP`; notas-fiscais `5mzezwjoh0sxzgD7`; cobrancas `lXbLrAixxGN3thpD`; Cobrancas-Sincronizar `Ix4CN4bzAxoxIo1M`; Asaas-Chamada `IFZw1TAX7fpYHiU6`; Asaas-Sincroniza cliente `rEvmpX8l5uCa0VJn`. Demais: nome = `n8n/<caminho>.json`.
- `App - Backup de tudo`/`fazer-backup`: desligado, não religar.

## 3. Segurança (vale sempre)

- Repositório público: **nenhum** segredo, nome real de cliente/contato/empresa, valor de faturamento, dados do titular do CNPJ 2 ou endereço de túnel em código, testes, docs ou commits.
- Chaves só em credencial n8n ou arquivo local (`chave-*.txt`, `senha-*.txt`, `banco-solucoes\`); o dono cola; eu não vejo, não peço print, não digito.
- Toda ação é conferida pelo n8n (`verificar-sessao` guarda o segredo JWT; republicar exige reinjetar os marcadores). Webhooks exigem login, CORS só para o site e `localhost/127.0.0.1:8099` (menos `anexo`); outro endereço = telas param.
- Banco e Airtable local só em localhost; único acesso externo é o túnel.
- **Dados:** não perder dado recente; nada irreversível sem avisar; antes de apagar dado real, perguntar e fazer backup; nunca gravar em config de linha única para testar; gravação parcial só grava o campo enviado (`hasOwnProperty`).
- **Teste escreve no real** (já deu boleto real como pago): ler o que o teste faz na tabela inteira, backup, comparar antes/depois, nunca perto de :00/:30; ajudante não roda `banco/testes` sem ordem.
- Login: só e-mail/senha; JWT 30 min + sessão 60 dias por aparelho; hash scrypt (`NODE_FUNCTION_ALLOW_BUILTIN=crypto`); código de 6 dígitos (10 min); mensagens genéricas; por convite; hoje só papel Dono. 5 erros/15 min bloqueiam 15 min. Registro do dono `recvPfSYwBdPzEkXG`: nunca mexer em teste (falsos: `adm.solucoes.rapidas+teste@gmail.com`). Dono bloqueado: `banco-solucoes\backups\manual\voltar-login-2026-11-29.js`. Script que assina token próprio foi negado: não repetir.
- **Kaspersky:** servidor cai sem erro → log de eventos (`avp`, id 4662), comparar SHA-256 com `git show HEAD:`; restaurar do git só com o ok do dono. Exceções: pasta `banco\`, `node.exe`, domínios `*.nfse.gov.br` e `api.anthropic.com`. Nunca "Ignore SSL issues". Serviço 5691 mudo: ver `git status` primeiro.

## 4. Regras do dono por área

**Cadastros**
- `Contatos_Solicitantes.Empresas` = onde a pessoa **trabalha**. Sindicatura ↔ contato (por nome em `Empresas`); administradora ↔ cliente (`Administradora`); renomear troca nos dois lados.
- E-mail editado/excluído muda em todo uso (chamados guardam cópia histórica); e-mail de contato só entra no financeiro do cliente quando é novo.
- Cliente: "Atendido por" CNPJ 1/2, chaves "Gera boletos" e "Exige nota / Apenas recibo" (em cliente existente pede "Tem certeza?"). Cadastro abre em "Consultar".

**Layout (toda tela)**
- Nome do campo colado (4px; 16px entre campos); leitura parece texto (sem caixa, vazio "—"); sem título repetido.
- **Sem lápis nem "Editar":** tocar no dado edita; "Salvar as alterações?" ao sair; ↺ por bloco.
- Hierarquia visual e cada informação com cara própria; estado vazio com convite; ações perigosas `.botao-perigo`.
- PC ultrawide 3440x1440: largura toda (só `min-width`; `css/telas.css`), testar 3440 e 1920; celular 375px sem rolagem lateral. Blocos simétricos; listas longas começam fechadas; vãos como os dos cartões (8px).
- Nunca nomes reais em exemplos. CSS de ajuste vai em bloco comentado no fim do arquivo do assunto em `css/` (visual atual: `agenda.css`, `chamados.css`, `financeiro.css`).

**Agenda/Chamados**
- Uma agenda só, horário de Brasília; conflito = `novoInicio < outroFim && novoFim > outroInicio`; servidor recusa e sugere, nunca move sozinho; passado bloqueado.
- Fim é estimativa editável; empurrão em cadeia (Em andamento não é empurrado); Concluído não sai da Agenda; Iniciar leva o bloco à hora real (`Visitas.Reservado_Antes` para desfazer).
- Status: Aguardando confirmação de data (na tela "Aguardando agendamento") → Agendado → Em andamento → Concluído; Cancelado some de tudo, visível só em "Cancelados n". Fila = sem `Reservado_Inicio`; dia sem horário = 00:00 sem `Reservado_Fim`.
- Cores: agendado verde, aguardando vermelho, em andamento laranja, concluído cinza. Só visão Semana em colunas.
- `reagendar-chamado` é o endereço único de agendamento. Anexos 5 MB.
- **Não fazer sem pedido:** equipes, agenda por pessoa, roteirização, cascata ao terminar fora do horário.
- Cuidados: `setTimeout` em cadeia (não `requestAnimationFrame`); "segurar parado" não depende de `pointermove`; fantasma `position:fixed`.

**Atendimento** (fase 1): `Visitas`, webhook `atendimento`, faixa "▶ Em atendimento"; botão "Navegar até lá" foi descartado em 30/11 (não recriar).

**Veículo:** Saveiro 1.6 2020; consumo fixo 9,5 km/l; custo/km ≈ R$1,466 (combustível, pneus, manutenção, IPVA, seguro); fluxo `Veículo - Gasto do dia` de hora em hora (calcula às 23h, recupera 30 dias); base Rua Canelinha, 68. Nada novo na aba sem pedido. Pendente: botão recalcular.

**Documentos/Arquivos:** abas PDFs, Notas fiscais, Arquivos. `pdf-documentos.js` é cópia fiel do `gerar_documento.py` (skill pdf-solucoes-rapidas): mudar nos **dois**. Texto longo encolhe e vai para 2ª página. Recibo entra no A receber na hora.

**Dois MEIs:** dados do CNPJ 2 só no banco/memória. Documentos iguais nos dois; mudam CNPJ e pagamento. Cliente fica no Asaas do CNPJ que o atende (trocar move; cobrança aberta bloqueia). Financeiro **soma os dois** (ajustar: barra "limite do ano" compara a soma com um teto só). Dividir a empresa: avisar que passa pelo contador.

## 5. NFS-e (em PRODUÇÃO)

- Sefin Nacional com certificado A1 (`nfse-local.js`, `nfse-assinar.ps1`, `nfse-danfse.js` para o PDF); config em `C:\Users\rediv\nfse-config.json`. Fluxo `App - Notas fiscais` (só Dono): `listar`, `preparar`, `emitir` (`confirmar=1`; repetida no dia `confirmarRepetida=1`), `conferir`, `faturamento`.
- Modelo: Joinville, ISS 0% não retido, código **070501**, NBS **1.0101.12.00**, grupo obra (endereço do condomínio), série 1. Cancelar: e101101. Substituição não feita (cancelar e reemitir).
- **Sem resposta:** `emitir()` consulta `/dps/<id>` e reenvia a mesma DPS sozinho (~85 s). Se continuar "Sem resposta": conferir antes de emitir de novo. Log `banco-solucoes\nfse-local.log`.
- **Formato 1.02 (IBS/CBS): pronto e DESLIGADO.** Liga com `leiauteNovoProducaoDesde` no config + reabrir servidor, **só com o sim do dono**. Antes: conferir Release 4 (a CBS do MEI sai como empresa comum e `vTotNF` somaria impostos), ver XSD, rodar `testar-nfse-local.js`.
- Com produção ligada os testes de nota se recusam a rodar. Não baixar DANFSe do portal por programa.
- Regras pelo chat: reescrevo a descrição em linguagem técnica e formal, sem inventar nem tirar (mudou o sentido = perguntar), ≤ **1100 caracteres**; "Valor material / mão de obra / total"; competência = hoje; **mostrar e só emitir com o "sim"**.
- Pagamento na descrição (`nota-sistema.js`): com boleto = "boleto bancário (vence …)" + dados da conta, **sem PIX**, taxa somada ao valor; sem boleto = chave PIX primeiro, depois conta Asaas (dados de `Empresas_Emissoras`), nunca Inter. CNPJ 2 usa só a conta do 2. Depois perguntar se envia por e-mail. "Outra igual" não soma a taxa de novo.
- Portal (Claude in Chrome) só como último recurso, avisando; o dono clica Emitir.

## 6. Cobranças (Asaas)

- SQL em `banco/cobrancas.sql` (`cob_*`, reexecutável). Fluxos `App - Cobrancas` e `Cobrancas - Sincronizar` (30 min: baixa, e-mails, `receiveInCash` para PIX direto).
- Ciclo: **nota ou recibo primeiro**, boleto depois, mesma conta (`recebimentoId`); nota recusada = sem boleto; repetir nunca duplica. Chat: `nota-sistema.js preparar|emitir|email`; cancelar nota `nota.js cancelar` só com "sim".
- Boleto: 7 dias (atalhos 7/15/30; 1–12 parcelas), multa 2% + juros 1% a.m., pagável até 30 dias após vencer, `externalReference` = id do A receber. Taxa (promo R$0,99 até 21/11/2026 no CNPJ 1 e 02/02/2027 no 2; depois 1,99) somada ao valor e lançada como despesa "Taxas do Asaas". `/pix/transactions` dá 403 no CNPJ 2.
- **Avisos do Asaas desligados; e-mails saem pelo sistema:** boleto criado (com anexos), véspera, atraso a cada 3 dias até o 29º, 30º só ao dono; lembretes 8h–20h; 1º no Para, resto no Cc. **Nunca ligar aviso/SMS/WhatsApp sem pedido** (desfazer: `ajustes/aplicar-avisos-desligados.js --voltar`). Boleto feito à mão no Asaas: preencher multa, juros e 30 dias.
- Conciliação por regra: mesma conta e valor + mesmo pagador = baixa; só valor = sugestão; nada = "entrou sem cobrança". PIX do próprio dono nunca vira baixa.
- Antes de propor regra nova, ver se o painel do Asaas/portal já resolve.

## 7. Financeiro hoje

- Só **A receber**. Painel, A pagar, Contas fixas, Divisão e Ajustes saíram (dados no banco, código no git, fluxos quase todos desativados): **não recriar sem pedido**. Cartão "Contas a pagar" do Início fica.
- Cartões: Saldo no Asaas (abre Extrato), Recebido no mês, Tudo a receber (com "Lançar à mão"), Boletos expirados (sino), Boletos pagos, Vai entrar, Limite do MEI. "Precisa de você" (inclui saídas sem explicação, `Extrato_Saidas`) e "Entradas anotadas".
- Extrato: 30 dias + "Exibir mais", período, pesquisa, Ordenar/Filtrar/Limpar, saldo por CNPJ. **Testar sempre com itens.**
- Início: painel do dia (chamados, contas a pagar, faturado, quanto cabe no MEI: amarelo ≥70%, vermelho ≥90%).
- App publicado: **2026.12.30a**.
- **Onde fica cada peça do Financeiro** (temporário, 30/12/2026: apagar este bloco ao editar a próxima tela; confira com `grep` antes de confiar):
  - `js/cobrancas-janela.js`: cartões "Recebido no mês", "Tudo a receber", "Boletos expirados", "Entradas anotadas", "Precisa de você".
  - `js/cobrancas-lista.js`: listas que abrem dos cartões "Tudo a receber" e "Entradas anotadas".
  - `js/cobrancas-fila.js`: "Precisa de você" e "Boletos pagos".
  - `js/cobrancas.js`: "Saldo no Asaas".
  - `js/extrato.js`: tela do Extrato.
  - `js/receitas.js`: "Lançar à mão".
  - `js/inicio.js`: "Limite do MEI" no Início.
  - `css/financeiro.css`: visual de tudo acima.

### Telas e editor
- **Mapa do código** (30/12/2026; antes era um `app.js` e um `style.css`). A 1ª linha de cada arquivo diz o que tem nele. São scripts comuns, sem módulos: tudo se enxerga, então **não repetir nome** entre arquivos.
  - `js/`: base `nucleo` `utilitarios` `menu` `entrada` `salvar-antes` `navegacao` `campos` `desfazer` `busca` `voz-e-texto` `atualizacao` `partida`; `inicio`; cadastros `cadastro` `clientes` `contatos` `administradoras` `emails`; `chamado-novo` `chamados` `chamado-editar` `agenda` `agenda-semana` `lembretes` `atendimento`; `documentos` `notas` `notas-lista` `arquivos`; Financeiro `cobrancas` `cobrancas-paginas` `cobrancas-fila` `cobrancas-lista` `cobrancas-janela` `extrato` `receitas`; `veiculo` `veiculo-pneus`; `usuarios`.
  - `css/`: `base` e `visual` (geral), `avisos`, `telas` (tamanhos de tela) e um por assunto. Chamados e Agenda têm dois: `-base` (estrutura) e o visual atual, que vem depois e vence.
  - **A ordem em `sistema.html` importa** (`partida.js` é o último; no CSS, regra igual vale a de baixo). Arquivo novo: pôr em `sistema.html` **e** na lista do `service-worker.js`.
  - Bloco de CSS com "para desfazer: apagar até FIM": valores antigos que já não valiam saíram; para voltar ao visual anterior, usar o git.
- Visual neutro (fundo preto, cinzas; menu e "Rápidas" azuis; cores de situação mantidas). Menu esquerdo: busca, setas ← → ↻, conexão e aviso de servidor fora; largura ajustável. No celular, barra no topo.
- "Editar tela" em `_editor/` (só neste PC): grava CSS em `_editor/edicoes.json` só quando o dono clica **Salvar**. `_demo-agenda.html`: sistema com dados inventados (fora do git).
- Teste visual sem login: em `localhost:8099`, `sr_sessao` falso e `n8n_base_url=http://127.0.0.1:9`, desregistrar o service worker e limpar caches.

## 8. Backups

- **Banco** (`banco/backup-banco.js`): após gravação, ao ligar e a cada 6 h; `banco-solucoes\backups\diario`, OneDrive e `G:\Meu Drive\Backup do sistema` (anexos só no Drive); 30 diários + 12 mensais. `POST :5690/backup-banco` faz na hora.
  - Restaurar: fechar servidor e Airtable local; `pg_restore -h 127.0.0.1 -U <admin> -d solucoes --clean --if-exists banco-AAAA-MM-DD.dump`; copiar `anexos`; religar.
- **Claude, n8n e chaves** (`banco/backup-claude-n8n.js`): só no Drive, zip diário sem senha. Restaurar n8n: fechado, `database.sqlite` + `config` juntos em `.n8n` (tirar `-wal/-shm`). Não inclui certificados.
- **Cadastros em Excel** (`banco/backup-excel.js`): OneDrive e Drive; refaz após gravação.
- **Não apagar:** `.claude/worktrees/sr-image-visualization-de1648` e `banco-solucoes\backups\manual\antes-apagar-copias-2026-12-27`.

## 9. Testar e publicar

- Testes em `banco/testes/` (`comum.js`: `t.chamar`; usuário temporário; Asaas/e-mail simulados). Mudou Airtable local → rodar todos; contato → `testar-fluxo-contatos.js` e `testar-contato-varias-empresas.js`; cobrança → `testar-cobrancas.js`.
- Só registro de teste, apagado no fim; nunca boleto ou nota real. Telas: conferir por texto/código, no máximo 1 print reduzido; PC e celular.
- **Publicar só quando o dono pedir:** `exportar.js` se mexeu em fluxo → `js/` sem linhas só-locais → `conferir-segredos.js` → subir a versão (`CACHE_NAME` no `service-worker.js` e `APP_VERSION` no `js/nucleo.js`, **junto com o código**, senão o app instalado pode abrir pela metade) → commit por assunto (`git commit -q -F <arquivo>`) → **push em chamada separada** → conferir o site.
- `.claude/launch.json` nunca vai no commit.
- Schema: backup (`pg_dump`), `alter table` + `schema.sql`, reiniciar Airtable local; conferir o esquema real antes de publicar.
- Máquina: sem `gh`, ImageMagick nem Python; há `node`, `git`, PowerShell. Pode haver duas sessões na mesma pasta: ver `git status` no início.

## 10. Pendente agora (30/12/2026)

- **Lembrar o dono:** webhook do Asaas (quando houver domínio fixo e servidor sempre ligado); Atendimento fase 2 (fotos antes/depois); chat/assistente no sistema (mesma senha, voz→texto, IA no n8n, confirmar ação com dinheiro); ver/derrubar aparelhos conectados.
- Domínio fixo (.com.br + Cloudflare com túnel nomeado): registrar/pagar é com o dono; não insistir.
- Refazer Painel/A pagar/Contas fixas/Divisão do Financeiro (lógica do dono; perguntar antes). Captura de compras: só desenhada.
- Cobranças: pasta "Atendimento" em Documentos, concluir atendimento já faturando, relatório ao síndico, vencimento por administradora, pasta Boletos.
- Cadastro: página de empresa; editar administradora; excluir/renomear sindicatura/administradora; filtro por Status; "Tipo" ao trocar CPF/CNPJ.
- Documentos: definir "Serviços" e "Relatório técnico".
- Login: permissões por papel; limite por IP; túnel só para `/webhook/`.
- Contador: NBS, Release 4, dividir em dois MEIs.
