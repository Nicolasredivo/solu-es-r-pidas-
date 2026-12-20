// Backup do que NÃO está no banco nem no GitHub (20/12/2026, pedido do dono): memória e habilidades do Claude,
// automações do n8n com as senhas delas, os arquivos de senhas e chaves deste PC e a configuração das notas.
//
// - Vai SÓ para o Google Drive, numa pasta própria (nunca para o OneDrive nem para o repositório, que é público).
// - Um arquivo por dia, "claude-n8n-chaves-AAAA-MM-DD.zip"; no mesmo dia, a cópia nova troca a anterior.
//   Guarda: as 30 mais novas e mais uma por mês dos últimos 12 meses (igual ao backup do banco).
// - O zip NÃO tem senha: quem entrar no Google Drive do dono consegue ler as chaves.
// - A cópia só vale depois de CONFERIDA: o zip é aberto de novo, o banco do n8n passa no teste de integridade e
//   todas as senhas guardadas nele abrem com a chave que vai junto.
// - O histórico de execuções do n8n fica de fora (é grande, tem dados de clientes e não serve para restaurar).
// - Nada do conteúdo é escrito na tela nem no registro: só nomes e quantidades.
//
// Roda sozinho: o "Airtable local" chama ao ligar e de 6 em 6 horas, em processo separado (copiar o banco do n8n
// leva alguns segundos e travaria o servidor). À mão: node banco/backup-claude-n8n.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const { raizesDoDrive, sobrando, hojeBrasilia } = require('./backup-banco.js');

const CASA = 'C:/Users/rediv';
const TAR = 'C:/Windows/System32/tar.exe'; // o do Windows faz zip; o do Git Bash não
const PASTA_TEMP = `${CASA}/banco-solucoes/backups/_temp-claude-n8n`; // fora do OneDrive
const NOME_NA_NUVEM = 'Backup Claude, n8n e chaves';
const PREFIXO = 'claude-n8n-chaves-';
const RE_ZIP = /^claude-n8n-chaves-(\d{4}-\d{2}-\d{2})\.zip$/;
const RE_SEGREDO = /^(chave|senha|token)-.*\.txt$/i;

const LEIA_ME = `BACKUP DO CLAUDE, DO N8N E DAS CHAVES - Soluções Rápidas

Esta pasta é preenchida sozinha pelo sistema. Não precisa mexer em nada aqui.

ATENÇÃO: os arquivos têm SENHAS E CHAVES e não são trancados. Nunca compartilhe esta pasta nem envie
um arquivo dela para ninguém.

O QUE TEM EM CADA ZIP
- claude-memoria: o que o Claude sabe sobre o projeto e o jeito de trabalhar.
- claude-habilidades: as habilidades (emitir nota, PDFs, cadastrar cliente...).
- n8n: todas as automações, com as senhas delas, a chave que abre essas senhas e o atalho que liga tudo.
- senhas-e-chaves: os arquivos de senhas e chaves que ficam no computador.
- notas-fiscais: a configuração da emissão de notas (nfse-config.json, vai em C:\\Users\\rediv).

QUANDO É FEITO
Sozinho, ao ligar o "Servidor n8n" e de 6 em 6 horas. Fica um arquivo por dia: os 30 mais novos e mais um
por mês dos últimos 12 meses.

PARA RECUPERAR
Peça ao Claude: "restaurar o backup do n8n e das chaves", e diga de que dia.
O n8n precisa dos DOIS arquivos juntos (database.sqlite e config), em C:\\Users\\rediv\\.n8n, com ele fechado.
`;

// Senha guardada pelo n8n (AES-256-CBC, "Salted__"): abre com a chave do arquivo config?
function abreCredencial(dados, chave) {
  try {
    const b = Buffer.from(dados, 'base64');
    const senha = Buffer.concat([Buffer.from(chave, 'binary'), b.subarray(8, 16)]);
    const md5 = (x) => crypto.createHash('md5').update(x).digest();
    const h1 = md5(senha), h2 = md5(Buffer.concat([h1, senha])), iv = md5(Buffer.concat([h2, senha]));
    const d = crypto.createDecipheriv('aes-256-cbc', Buffer.concat([h1, h2]), iv);
    JSON.parse(Buffer.concat([d.update(b.subarray(16)), d.final()]).toString('utf8'));
    return true;
  } catch (e) { return false; }
}

// Retrato do banco do n8n, mesmo com ele ligado (só lê o original), sem o histórico de execuções.
function copiarBancoDoN8n(origem, destino) {
  const original = new DatabaseSync(origem, { readOnly: true });
  try {
    original.exec('PRAGMA busy_timeout = 15000');
    original.prepare('VACUUM INTO ?').run(destino);
  } finally { original.close(); }
  const copia = new DatabaseSync(destino);
  try {
    copia.exec('PRAGMA foreign_keys = ON; DELETE FROM execution_data; DELETE FROM execution_entity; VACUUM');
  } finally { copia.close(); }
}

function conferir(pasta, esperado) {
  const banco = new DatabaseSync(path.join(pasta, 'n8n/database.sqlite'), { readOnly: true });
  try {
    if (banco.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('o banco do n8n veio com defeito');
    const automacoes = banco.prepare('SELECT count(*) c FROM workflow_entity').get().c;
    const credenciais = banco.prepare('SELECT data FROM credentials_entity').all();
    const chave = JSON.parse(fs.readFileSync(path.join(pasta, 'n8n/config'), 'utf8')).encryptionKey;
    const abertas = credenciais.filter((c) => abreCredencial(c.data, chave)).length;
    if (!automacoes || !credenciais.length) throw new Error('a cópia do n8n veio vazia');
    if (abertas !== credenciais.length) throw new Error(`só ${abertas} de ${credenciais.length} senhas do n8n abrem com a chave copiada`);
    const notas = JSON.parse(fs.readFileSync(path.join(pasta, 'notas-fiscais/nfse-config.json'), 'utf8').replace(/^\uFEFF/, ''));
    if (!notas.emissores) throw new Error('a configuração das notas veio incompleta');
    const contar = (p) => fs.readdirSync(path.join(pasta, p), { recursive: true, withFileTypes: true }).filter((x) => x.isFile()).length;
    const r = { automacoes, senhasDoN8n: abertas, memoria: contar('claude-memoria'), habilidades: contar('claude-habilidades'), arquivosDeChave: contar('senhas-e-chaves'), configDasNotas: contar('notas-fiscais') };
    for (const k of Object.keys(esperado)) if (!r[k] || r[k] !== esperado[k]) throw new Error(`faltou arquivo na cópia (${k}: ${r[k]} de ${esperado[k]})`);
    return r;
  } finally { banco.close(); }
}

// Nunca lança erro: devolve { ok, ... }. opcoes (os testes usam): casa, pastas, temp, agora.
function fazerBackup(opcoes = {}) {
  const casa = opcoes.casa || CASA;
  const temp = opcoes.temp || PASTA_TEMP;
  const hoje = hojeBrasilia(opcoes.agora || new Date());
  const pastas = opcoes.pastas || raizesDoDrive().map((r) => `${r}/${NOME_NA_NUVEM}`);
  const nome = `${PREFIXO}${hoje}.zip`;
  const resumo = { ok: false, arquivo: nome, tamanho: 0, pastas: [], falhas: [] };
  const apagarTemp = () => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  try {
    if (!pastas.length) throw new Error('o Google Drive não está montado');
    apagarTemp();
    const monta = path.join(temp, 'monta'), abre = path.join(temp, 'abre');
    for (const p of ['n8n', 'senhas-e-chaves', 'notas-fiscais']) fs.mkdirSync(path.join(monta, p), { recursive: true });
    fs.mkdirSync(abre, { recursive: true });

    fs.cpSync(`${casa}/.claude/projects/C--Users-rediv-OneDrive-Desktop-projeto-local-sistema/memory`, path.join(monta, 'claude-memoria'), { recursive: true });
    fs.cpSync(`${casa}/.claude/skills`, path.join(monta, 'claude-habilidades'), { recursive: true });
    copiarBancoDoN8n(`${casa}/.n8n/database.sqlite`, path.join(monta, 'n8n/database.sqlite'));
    fs.copyFileSync(`${casa}/.n8n/config`, path.join(monta, 'n8n/config'));
    for (const f of ['iniciar_n8n.ps1', 'ligar-banco.ps1']) fs.copyFileSync(`${casa}/n8n-launcher/${f}`, path.join(monta, 'n8n', f));
    for (const f of fs.readdirSync(casa).filter((f) => RE_SEGREDO.test(f))) fs.copyFileSync(`${casa}/${f}`, path.join(monta, 'senhas-e-chaves', f));
    fs.copyFileSync(`${casa}/nfse-config.json`, path.join(monta, 'notas-fiscais/nfse-config.json'));
    const esperado = conferir(monta, {});

    const zip = path.join(temp, nome);
    for (const args of [['-a', '-cf', zip, '-C', monta, '.'], ['-xf', zip, '-C', abre]]) {
      const r = spawnSync(TAR, args, { windowsHide: true, encoding: 'utf8' });
      if (r.status !== 0) throw new Error('o zip falhou: ' + String(r.stderr || r.error).slice(0, 200));
    }
    Object.assign(resumo, conferir(abre, esperado), { tamanho: fs.statSync(zip).size });

    for (const pasta of pastas) {
      try {
        fs.mkdirSync(pasta, { recursive: true });
        const destino = path.join(pasta, nome);
        fs.copyFileSync(zip, destino + '.novo');
        fs.renameSync(destino + '.novo', destino);
        fs.writeFileSync(path.join(pasta, 'LEIA-ME.txt'), LEIA_ME);
        // "sobrando" conhece os nomes do backup do banco: traduz a data na ida e na volta.
        const datas = fs.readdirSync(pasta).map((n) => (RE_ZIP.exec(n) || [])[1]).filter(Boolean);
        for (const s of sobrando(datas.map((d) => `banco-${d}.dump`), hoje)) {
          try { fs.unlinkSync(path.join(pasta, PREFIXO + s.slice(6, 16) + '.zip')); } catch (e) { /* em uso: fica para a próxima */ }
        }
        resumo.pastas.push(pasta);
      } catch (e) { resumo.falhas.push({ pasta, erro: String(e && e.message).slice(0, 200) }); }
    }
    resumo.ok = resumo.pastas.length > 0;
  } catch (e) {
    resumo.erro = String(e && e.message).slice(0, 300);
  } finally {
    try { apagarTemp(); } catch (e) { resumo.falhas.push({ pasta: temp, erro: 'não consegui apagar a pasta temporária' }); }
  }
  return resumo;
}

if (require.main === module) {
  const r = fazerBackup();
  console.log(JSON.stringify(r));
  process.exitCode = r.ok ? 0 : 1;
}

module.exports = { fazerBackup, NOME_NA_NUVEM };
