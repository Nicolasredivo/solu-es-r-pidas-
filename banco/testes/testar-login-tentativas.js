// Testa a função login_limite (banco/login-tentativas.sql) direto no banco, numa transação que é desfeita no fim:
// nada fica gravado. A passagem do tempo é simulada mexendo nas datas da linha de teste.
// Uso: node banco/testes/testar-login-tentativas.js
const fs = require('fs');
const { Client } = require('C:/Users/rediv/AppData/Roaming/npm/node_modules/n8n/node_modules/pg');
const seg = fs.readFileSync('C:/Users/rediv/senha-banco.txt', 'utf8');
const pega = (rot) => (seg.match(new RegExp('^' + rot + ':\\s*(\\S+)', 'm')) || [])[1];

let ok = 0, falhas = 0;
const confere = (nome, cond, det) => { if (cond) { ok++; console.log('ok    ', nome); } else { falhas++; console.log('FALHOU', nome, det === undefined ? '' : JSON.stringify(det)); } };

(async () => {
  const cli = new Client({ host: '127.0.0.1', port: Number(pega('porta') || 5432), database: pega('banco') || 'solucoes', user: pega('usuario'), password: pega('senha') });
  await cli.connect();
  await cli.query('begin');
  const L = async (acao, email) => (await cli.query('select login_limite($1::jsonb) as r', [JSON.stringify({ acao, email })])).rows[0].r;
  const voltarNoTempo = (chave, intervalo) => cli.query(
    `update "Login_Tentativas" set "Janela_Inicio" = "Janela_Inicio" - $2::interval, "Ultima_Em" = "Ultima_Em" - $2::interval,
       "Bloqueado_Ate" = "Bloqueado_Ate" - $2::interval where "Chave" = $1`, [chave, intervalo]);
  try {
    const A = 'teste-limite-a@exemplo.invalid', B = 'teste-limite-b@exemplo.invalid';
    // login
    for (let i = 1; i <= 5; i++) confere('login: tentativa ' + i + ' passa', (await L('tentar_login', A)).bloqueado === false);
    confere('login: 6ª bloqueada', (await L('tentar_login', A)).bloqueado === true);
    confere('login: e-mail com maiúscula e espaço conta junto', (await L('tentar_login', '  Teste-Limite-A@Exemplo.INVALID ')).bloqueado === true);
    confere('login: outro e-mail livre', (await L('tentar_login', B)).bloqueado === false);
    await voltarNoTempo('login:' + A, '16 minutes');
    confere('login: depois de 15 min libera', (await L('tentar_login', A)).bloqueado === false);
    confere('login: e recomeça a contagem', (await cli.query(`select "Falhas" from "Login_Tentativas" where "Chave" = $1`, ['login:' + A])).rows[0].Falhas === 1);
    for (let i = 0; i < 3; i++) await L('tentar_login', A);
    await L('login_ok', A);
    confere('login: certo zera (linha some)', (await cli.query(`select count(*)::int n from "Login_Tentativas" where "Chave" = $1`, ['login:' + A])).rows[0].n === 0);
    // 5ª certa desbloqueia
    for (let i = 0; i < 5; i++) await L('tentar_login', B);
    await L('login_ok', B);
    confere('login: 5ª tentativa certa não deixa bloqueado', (await L('tentar_login', B)).bloqueado === false);

    // pedidos de código
    confere('pedido 1 permitido', (await L('pedir_codigo', A)).permitido === true);
    const p2 = await L('pedir_codigo', A);
    confere('pedido 2 antes de 60 s recusado (espera)', p2.permitido === false && p2.motivo === 'espera', p2);
    await voltarNoTempo('pedido:' + A, '61 seconds');
    confere('pedido 2 depois de 60 s permitido', (await L('pedir_codigo', A)).permitido === true);
    await voltarNoTempo('pedido:' + A, '61 seconds');
    confere('pedido 3 permitido', (await L('pedir_codigo', A)).permitido === true);
    await voltarNoTempo('pedido:' + A, '61 seconds');
    const p4 = await L('pedir_codigo', A);
    confere('pedido 4 na mesma hora recusado (limite)', p4.permitido === false && p4.motivo === 'limite', p4);
    await voltarNoTempo('pedido:' + A, '1 hour');
    confere('pedido depois de 1 hora permitido', (await L('pedir_codigo', A)).permitido === true);

    const Lf = async (fluxo, email) => (await cli.query('select login_limite($1::jsonb) as r', [JSON.stringify({ acao: 'pedir_codigo', email, fluxo })])).rows[0].r;
    confere('pedido "criar" permitido', (await Lf('criar', B)).permitido === true);
    confere('pedido "esqueci" logo depois, mesmo e-mail: conta separada, permitido', (await Lf('esqueci', B)).permitido === true);
    confere('pedido "criar" de novo antes de 60 s: recusado', (await Lf('criar', B)).permitido === false);

    // códigos
    for (let i = 1; i <= 5; i++) confere('código: tentativa ' + i + ' passa', (await L('tentar_codigo', A)).bloqueado === false);
    confere('código: 6ª bloqueada', (await L('tentar_codigo', A)).bloqueado === true);
    await voltarNoTempo('pedido:' + A, '2 hours');
    await L('pedir_codigo', A);
    confere('código: pedir código novo não zera', (await L('tentar_codigo', A)).bloqueado === true);
    await voltarNoTempo('codigo:' + A, '61 minutes');
    confere('código: depois de 1 hora libera', (await L('tentar_codigo', A)).bloqueado === false);
    await L('codigo_ok', A);
    confere('código: acertar zera', (await cli.query(`select count(*)::int n from "Login_Tentativas" where "Chave" = $1`, ['codigo:' + A])).rows[0].n === 0);
    confere('ação desconhecida recusada', (await L('qualquer', A)).ok === false);
  } finally {
    await cli.query('rollback');
    await cli.end();
  }
  console.log(`\n${ok} ok, ${falhas} falhas`);
  if (falhas) process.exitCode = 1;
})().catch((e) => { console.error('ERRO', e.message); process.exitCode = 1; });
