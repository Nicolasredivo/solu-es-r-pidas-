// Testa banco/backup-claude-n8n.js numa pasta temporária: nada vai para o Google Drive e o n8n real só é lido.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fazerBackup } = require('../backup-claude-n8n.js');

let ok = 0, falhou = 0;
const confere = (nome, v) => { if (v) ok++; else { falhou++; console.log('FALHOU:', nome); } };

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'teste-backup-'));
const destino = path.join(base, 'nuvem'), temp = path.join(base, 'temp');
try {
  fs.mkdirSync(destino);
  for (let i = 1; i <= 31; i++) fs.writeFileSync(path.join(destino, `claude-n8n-chaves-2026-10-${String(i).padStart(2, '0')}.zip`), 'x');
  fs.writeFileSync(path.join(destino, 'outra coisa.txt'), 'x');
  const agora = new Date('2026-12-20T15:00:00Z');
  const r = fazerBackup({ pastas: [destino], temp, agora });
  console.log(JSON.stringify({ ...r, pastas: r.pastas.length }));
  confere('deu certo', r.ok && !r.erro && !r.falhas.length);
  confere('tem automações, senhas, memória, habilidades e chaves', r.automacoes > 50 && r.senhasDoN8n > 0 && r.memoria > 5 && r.habilidades > 5 && r.arquivosDeChave >= 4 && r.configDasNotas === 1);
  const nomes = fs.readdirSync(destino);
  confere('zip do dia no destino', nomes.includes('claude-n8n-chaves-2026-12-20.zip'));
  confere('leia-me no destino', nomes.includes('LEIA-ME.txt'));
  confere('guarda 30 + a primeira do mês', nomes.filter((n) => n.endsWith('.zip')).length === 31 && nomes.includes('claude-n8n-chaves-2026-10-01.zip') && !nomes.includes('claude-n8n-chaves-2026-10-02.zip'));
  confere('não mexe em arquivo de fora', nomes.includes('outra coisa.txt'));
  confere('pasta temporária apagada', !fs.existsSync(temp));
  // Falha no meio (pasta sem os arquivos): não pode trocar a cópia boa.
  const antes = fs.statSync(path.join(destino, 'claude-n8n-chaves-2026-12-20.zip')).mtimeMs;
  const ruim = fazerBackup({ casa: path.join(base, 'vazia'), pastas: [destino], temp, agora });
  confere('falha é avisada', !ruim.ok && !!ruim.erro);
  confere('falha não troca a cópia boa', fs.statSync(path.join(destino, 'claude-n8n-chaves-2026-12-20.zip')).mtimeMs === antes);
  confere('falha também apaga a temporária', !fs.existsSync(temp));
  confere('sem Google Drive: avisa', /Google Drive/.test(fazerBackup({ pastas: [], temp }).erro));
} finally { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
console.log(`${ok} ok, ${falhou} com falha`);
process.exitCode = falhou ? 1 : 0;
