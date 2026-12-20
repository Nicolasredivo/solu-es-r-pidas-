// NFS-e no formato 1.02 (NT 009, reforma tributária, 20/12/2026): quando vai cada formato, para qual endereço e com o quê.
// Tudo SIMULADO, inclusive a "produção": o governo é de mentira, a configuração é inventada (CNPJ de exemplo) e o
// programa que fala com o governo fica proibido de abrir. Nenhuma nota é emitida, nem de teste.
// Uso: node banco/testes/testar-nfse-formato-102.js
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const ESTE = __filename;

if (!process.env.NFSE_CENARIO) {
  // Cada cenário roda num processo próprio: o ambiente e a data da virada são lidos quando o serviço carrega.
  const cenarios = [
    { nome: 'produção de hoje', ambiente: 'producao', dia: '2026-12-20' },
    { nome: 'produção em 2027 sem data liberada', ambiente: 'producao', dia: '2027-01-05' },
    { nome: 'produção liberada, ainda em 2026', ambiente: 'producao', dia: '2026-12-28', desde: '2026-12-26' },
    { nome: 'produção liberada, véspera da data', ambiente: 'producao', dia: '2026-12-25', desde: '2026-12-26' },
    { nome: 'produção liberada, em 2027', ambiente: 'producao', dia: '2027-01-05', desde: '2026-12-26' },
    { nome: 'ambiente de testes', ambiente: 'restrita', dia: '2026-12-20' },
  ];
  let falhou = 0;
  for (const c of cenarios) {
    console.log(`\n== ${c.nome}`);
    const r = spawnSync('node', [ESTE], { env: { ...process.env, NFSE_CENARIO: JSON.stringify(c), NFSE_AMBIENTE: c.ambiente }, encoding: 'utf8' });
    process.stdout.write(r.stdout);
    if (r.status !== 0) { falhou++; process.stdout.write(r.stderr); }
  }
  console.log(falhou ? `\n${falhou} cenário(s) com falha.` : '\nTodos os cenários ok.');
  process.exitCode = falhou ? 1 : 0;
} else {
  const c = JSON.parse(process.env.NFSE_CENARIO);
  // Travas: nada pode sair do PC, e a configuração de verdade não é usada.
  require('child_process').spawn = () => { throw new Error('PARADO: o teste tentou falar com o governo'); };
  const lerDeVerdade = fs.readFileSync;
  const CONFIG = { municipioIbge: '4209102', ambiente: c.ambiente, emissores: { 'CNPJ 1': { cnpj: '11222333000181', serie: 1, fone: '4733334444', email: 'teste@exemplo.invalid' } } };
  if (c.desde) CONFIG.leiauteNovoProducaoDesde = c.desde;
  fs.readFileSync = (arq, ...resto) => {
    if (/nfse-config\.json$/.test(String(arq))) return JSON.stringify(CONFIG);
    if (/senha-banco\.txt$/.test(String(arq))) return 'token do airtable local: teste\n';
    return lerDeVerdade(arq, ...resto);
  };
  const meioDia = Date.parse(c.dia + 'T15:00:00Z');
  Date.now = () => meioDia;

  const zlib = require('zlib');
  const { emitir, cancelar, consultarDps, montarDps } = require(path.join(__dirname, '..', 'nfse-local.js'));
  let ok = 0, falhas = 0;
  const confere = (nome, cond, extra) => {
    if (cond) { ok++; console.log('ok   ', nome); } else { falhas++; console.log('FALHA', nome, extra === undefined ? '' : JSON.stringify(extra).slice(0, 500)); }
  };
  const END = { cep: '89201000', logradouro: 'Rua de Teste', numero: '1', bairro: 'Centro' };
  const PEDIDO = { numero: 777, descricao: 'TESTE SIMULADO.', valor: '1.00', tomador: { cnpj: '11222333000181', nome: 'CLIENTE FICTICIO', endereco: { ...END, municipioIbge: '4209102' } }, obra: END };
  const CHAVE = '4209102' + '2' + '2' + '11222333000181' + '0000000000077' + '2612' + '00001' + '7YTR' + '0'; // com letras, como no 1.02
  const gz = (t) => zlib.gzipSync(Buffer.from(t, 'utf8')).toString('base64');
  const aceito = { status: 201, corpo: JSON.stringify({ chaveAcesso: CHAVE, nfseXmlGZipB64: gz('<NFSe><infNFSe><nNFSe>77</nNFSe><cStat>107</cStat></infNFSe></NFSe>') }) };
  const esquema = { status: 400, corpo: JSON.stringify({ erros: [{ Codigo: 'E1235', Descricao: 'falha no esquema' }] }) };
  const naoTem = { status: 404, corpo: JSON.stringify({ erro: { codigo: 'E2404' } }) };
  const temDps = { status: 200, corpo: JSON.stringify({ chaveAcesso: CHAVE }) };
  const nota = { status: 200, corpo: JSON.stringify({ nfseXmlGZipB64: gz('<NFSe><infNFSe><nNFSe>77</nNFSe><cStat>107</cStat></infNFSe></NFSe>') }) };
  const caiu = { falha: 'O tempo limite da operação foi atingido' };
  const governo = (...respostas) => { const g = async (p) => { g.chamadas.push(p); return respostas[g.chamadas.length - 1] || caiu; }; g.chamadas = []; return g; };
  const relogio = () => { let t = 0; return { agora: () => (t += 500), esperar: async (ms) => { t += ms; } }; };

  const novo = c.ambiente === 'restrita' || Boolean(c.desde && c.dia >= c.desde);
  const comGrupo = novo && (c.ambiente === 'restrita' || c.dia >= '2027-01-01');
  const versao = novo ? '1.02' : '1.01';

  (async () => {
    // ---- o XML ----
    const { xml } = montarDps(PEDIDO);
    confere(`formato ${versao} na DPS`, xml.includes(`<DPS versao="${versao}"`), xml.slice(0, 120));
    confere(novo ? 'tem finNFSe, indDest e NBS antes da descrição' : 'sem nenhum campo novo (igual às notas de hoje)',
      novo ? /<finNFSe>0<\/finNFSe>/.test(xml) && /<\/toma><indDest>0<\/indDest><serv>/.test(xml) && /<\/cNBS><xDescServ>/.test(xml) : !/finNFSe|indDest|IBSCBS/.test(xml), xml);
    confere(comGrupo ? 'leva os códigos de IBS/CBS no fim' : 'não leva IBS/CBS', comGrupo
      ? xml.endsWith('</valores><IBSCBS><cIndOp>020201</cIndOp><valores><trib><CST>200</CST><cClassTrib>200046</cClassTrib></trib></valores></IBSCBS></infDPS></DPS>')
      : !xml.includes('IBSCBS'), xml.slice(-260));

    // ---- emissão: a versão vai junto do pedido, é ela que escolhe o endereço ----
    let g = governo(aceito);
    let r = await emitir(PEDIDO, g, relogio());
    confere('emite de primeira no formato do dia', r.http === 201 && r.chaveAcesso === CHAVE && g.chamadas.length === 1 && g.chamadas[0].versao === versao && g.chamadas[0].xml.includes(`<DPS versao="${versao}"`), g.chamadas.map((x) => x.versao));

    g = governo(esquema, aceito);
    r = await emitir(PEDIDO, g, relogio());
    if (novo) {
      confere('1.02 recusado pelo esquema: tenta uma vez o 1.01, no endereço dele', r.http === 201 && g.chamadas.length === 2 && g.chamadas[1].versao === '1.01' && g.chamadas[1].xml.includes('versao="1.01"') && !/IBSCBS|indDest/.test(g.chamadas[1].xml), g.chamadas.map((x) => x.versao));
      confere('a segunda tentativa usa o mesmo número de DPS', g.chamadas[0].id === g.chamadas[1].id);
    } else {
      confere('1.01 recusado pelo esquema: NÃO emite no 1.02 sem a data liberada', r.http === 422 && g.chamadas.length === 1 && r.erros[0].codigo === 'E1235', { r, n: g.chamadas.length });
    }

    g = governo(caiu, temDps, nota);
    r = await emitir(PEDIDO, g, relogio());
    confere('sem resposta: confere no mesmo endereço do envio', r.http === 201 && r.recuperada === true && g.chamadas.length === 3 && g.chamadas.every((x) => x.versao === versao), g.chamadas.map((x) => [x.caminho, x.versao]));
    confere('a consulta vai só com os 42 números (o 1.02 recusa o prefixo "DPS")', /^\/dps\/\d{42}$/.test(g.chamadas[1].caminho), g.chamadas[1].caminho);

    // ---- consulta avulsa (botão "Conferir") ----
    const ID = g.chamadas[0].id;
    g = governo(temDps, nota);
    r = await consultarDps(ID, 'CNPJ 1', g);
    confere('consulta: achou no formato do dia, não pergunta no outro', r.existe === true && r.chaveAcesso === CHAVE && g.chamadas.every((x) => x.versao === versao), r);
    if (c.ambiente === 'producao') {
      const outra = novo ? '1.01' : '1.02';
      g = governo(naoTem, temDps, nota);
      r = await consultarDps(ID, 'CNPJ 1', g);
      confere('consulta: não achou num endereço, acha no outro', r.existe === true && g.chamadas[0].versao === versao && g.chamadas[1].versao === outra && g.chamadas[2].versao === outra, g.chamadas.map((x) => x.versao));
      g = governo(naoTem, naoTem);
      r = await consultarDps(ID, 'CNPJ 1', g);
      confere('consulta: só diz "não existe" depois de ver os dois', r.ok === true && r.existe === false && g.chamadas.length === 2, r);
      g = governo(naoTem, caiu);
      r = await consultarDps(ID, 'CNPJ 1', g);
      confere('consulta: se o outro endereço não responde, não diz "não existe"', !(r.ok === true && r.existe === false), r);
    }

    // ---- cancelamento ----
    const evento = { status: 201, corpo: JSON.stringify({ eventoXmlGZipB64: gz('<evento/>') }) };
    const canc = { emissor: 'CNPJ 1', chave: CHAVE, motivo: 1, justificativa: 'Teste de cancelamento simulado.' };
    g = governo(evento);
    r = await cancelar(canc, g);
    confere('cancelamento: no formato do dia, e aceita chave com letras', r.http === 201 && g.chamadas[0].versao === versao && g.chamadas[0].xml.includes(`<pedRegEvento versao="${versao}"`), r);
    g = governo(esquema, evento);
    r = await cancelar(canc, g);
    confere('cancelamento recusado pelo esquema: tenta uma vez no outro formato', r.http === 201 && g.chamadas.length === 2 && g.chamadas[1].versao !== versao, g.chamadas.map((x) => x.versao));

    console.log(`${ok} ok, ${falhas} falha(s).`);
    process.exit(falhas ? 1 : 0);
  })().catch((e) => { console.error('ERRO', e); process.exit(1); });
}
