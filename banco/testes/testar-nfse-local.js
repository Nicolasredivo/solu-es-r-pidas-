// NFS-e local: emite notas só no ambiente de testes do governo (sem validade), com cliente e endereço
// fictícios. Liga o serviço numa porta própria durante o teste e desliga no fim.
// Uso: node banco/testes/testar-nfse-local.js
// O teste nunca pode emitir nota de verdade: força o ambiente de testes mesmo com o config em produção.
process.env.NFSE_AMBIENTE = 'restrita';
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const PORTA = 5699;
const BASE = `http://127.0.0.1:${PORTA}`;
const TOKEN = fs.readFileSync('C:/Users/rediv/senha-banco.txt', 'utf8').match(/^token do airtable local:\s*(\S+)/m)[1];
let ok = 0;
let falhas = 0;
const confere = (nome, cond, extra) => {
  if (cond) { ok++; console.log('ok   ', nome); } else { falhas++; console.log('FALHA', nome, extra === undefined ? '' : JSON.stringify(extra).slice(0, 600)); }
};
const pedir = async (caminho, corpo, token = TOKEN) => {
  const r = await fetch(BASE + caminho, {
    method: corpo ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  return { status: r.status, ...(await r.json()) };
};

const END = { cep: '89201000', logradouro: 'Rua de Teste', numero: '1', bairro: 'Centro' };
const TOMADOR = { cnpj: '11222333000181', nome: 'CLIENTE FICTICIO DE TESTE', endereco: { ...END, municipioIbge: '4209102' } };
// O governo confere a cidade do CNPJ do tomador no cadastro dele (E0244): CNPJ de exemplo é recusado. Nas notas que vão
// mesmo para o ambiente de testes, o tomador é o outro CNPJ do dono, lido do nfse-config.json (nunca escrito aqui).
const EMISSORES = JSON.parse(fs.readFileSync('C:/Users/rediv/nfse-config.json', 'utf8').replace(/^\uFEFF/, '')).emissores;
const tomadorPara = (emissor) => ({ ...TOMADOR, cnpj: EMISSORES[emissor === 'CNPJ 2' ? 'CNPJ 1' : 'CNPJ 2'].cnpj });
const NUMERO = 500000 + Math.floor(Math.random() * 400000);
const pedido = (extra) => ({
  numero: NUMERO, descricao: 'TESTE SEM VALIDADE JURIDICA. Valor total = R$ 1,00. Texto com & e acentuação.',
  valor: '1.00', tomador: TOMADOR, obra: END, ...extra,
});

(async () => {
  // O que o medidor do MEI guarda (a fila já lida) vai para uma pasta temporária: o teste não mexe na de verdade.
  const pastaFaturamento = fs.mkdtempSync(path.join(require('os').tmpdir(), 'nfse-faturamento-teste-'));
  const serv = spawn('node', [path.join(__dirname, '..', 'nfse-local.js')], { env: { ...process.env, NFSE_PORTA: String(PORTA), NFSE_AMBIENTE: 'restrita', NFSE_PASTA_FATURAMENTO: pastaFaturamento }, windowsHide: true });
  try {
    for (let i = 0; i < 30; i++) {
      try { if ((await fetch(BASE + '/saude')).ok) break; } catch (e) { /* ainda ligando */ }
      await new Promise((r) => setTimeout(r, 200));
    }
    const montarDpsPronto = (p) => require('../nfse-local.js').montarDps(p, 'restrita');
    const saude = await pedir('/saude');
    confere('saude: só ambiente de testes', saude.ok && saude.ambiente === 'restrita', saude);
    if (saude.ambiente !== 'restrita') throw new Error('PARADO: o serviço de teste não está no ambiente de testes do governo');
    confere('saude: informa a série', saude.serie === 1, saude);
    confere('saude: informa os dois emissores', saude.emissores && saude.emissores['CNPJ 1'] && saude.emissores['CNPJ 2'] && saude.emissores['CNPJ 2'].serie === 1, saude);
    confere('sem o token é recusado', (await pedir('/emitir', pedido(), 'errado')).status === 401);

    // ---- conferência antes de ir ao governo ----
    const recusa = async (nome, extra) => confere(`recusa local: ${nome}`, (await pedir('/emitir', pedido(extra))).status === 400);
    await recusa('CNPJ do tomador inválido', { tomador: { ...TOMADOR, cnpj: '11222333000182' } });
    await recusa('sem endereço da obra', { obra: null });
    await recusa('obra sem CEP', { obra: { ...END, cep: '123' } });
    await recusa('valor zero', { valor: '0.00' });
    await recusa('valor com vírgula', { valor: '1,00' });
    await recusa('descrição vazia', { descricao: '  ' });
    await recusa('descrição acima de 1100', { descricao: 'x'.repeat(1101) });
    await recusa('número da DPS inválido', { numero: 'abc' });
    await recusa('CPF do tomador inválido', { tomador: { nome: 'X', cpf: '52998224726', endereco: TOMADOR.endereco } });
    await recusa('CPF com todos os dígitos iguais', { tomador: { nome: 'X', cpf: '11111111111', endereco: TOMADOR.endereco } });

    // ---- nota de teste com tomador ----
    const n = await pedir('/emitir', pedido({ tomador: tomadorPara('CNPJ 1') }));
    confere('emitiu no ambiente de testes', n.status === 201 && n.ok && n.chaveAcesso, n);
    confere('ambiente devolvido = 2 (testes)', n.ambiente === 2, n.ambiente);
    confere('situação 107 (NFS-e MEI)', n.situacao === '107', n.situacao);
    const xml = n.nfseXml || '';
    confere('nota tem tpAmb 2', xml.includes('<tpAmb>2</tpAmb>'));
    confere('nota tem o tomador', xml.includes('<xNome>CLIENTE FICTICIO DE TESTE</xNome>'));
    confere('nota tem a obra', xml.includes('<obra>') && xml.includes('Rua de Teste'));
    confere('nota tem o valor', xml.includes('<vServ>1.00</vServ>'));
    confere('caractere especial na descrição', xml.includes('&amp; e acentuação'));
    // Formato 1.02 com IBS/CBS (20/12/2026): o governo aceita os códigos do 07.05.01 e devolve a nota com o cálculo dele.
    confere('a nota volta no formato 1.02, com os códigos de IBS/CBS', /<NFSe[^>]*versao="1\.02"/.test(xml) && xml.includes('<CST>200</CST><cClassTrib>200046</cClassTrib>') && xml.includes('<cIndOp>020201</cIndOp>'), xml.slice(0, 200));
    const totNf = Number((xml.match(/<vTotNF>([\d.]+)/) || [])[1]);
    const vLiq = Number((xml.match(/<vLiq>([\d.]+)/) || [])[1]);
    // Em 2027 o governo passa a somar IBS/CBS no total. Se isto falhar, NÃO virar a produção para o 1.02.
    confere(`o total da nota do MEI é o valor do serviço, sem imposto por cima (vTotNF ${totNf}, vLiq ${vLiq})`, totNf === 1 && vLiq === 1, { totNf, vLiq });
    confere('o PDF da nota 1.02 sai no DANFSe v2.1', require('../nfse-danfse.js').gerarDanfse(xml, { compactar: false }).toString('latin1').includes('DANFSe v2.1'));

    // ---- segundo emissor (CNPJ 2, fase 4, 13/11/2026): certificado e numeração próprios ----
    const cnpj2 = JSON.parse(fs.readFileSync('C:/Users/rediv/nfse-config.json', 'utf8').replace(/^﻿/, '')).emissores['CNPJ 2'].cnpj;
    const cnpj1 = JSON.parse(fs.readFileSync('C:/Users/rediv/nfse-config.json', 'utf8').replace(/^﻿/, '')).emissores['CNPJ 1'].cnpj;
    await recusa('emissor desconhecido', { emissor: 'CNPJ 3' });
    const e2 = await pedir('/emitir', pedido({ emissor: 'CNPJ 2', numero: NUMERO + 2, tomador: tomadorPara('CNPJ 2') }));
    confere('CNPJ 2 emitiu no ambiente de testes', e2.status === 201 && e2.ok && e2.chaveAcesso, e2);
    confere('CNPJ 2: o prestador da nota é o CNPJ 2', String(e2.nfseXml).includes(`<CNPJ>${cnpj2}</CNPJ>`) && !String(e2.nfseXml).includes(`<emit><CNPJ>${cnpj1}`), String(e2.nfseXml).slice(0, 300));
    confere('CNPJ 2: o identificador leva o CNPJ 2', String(e2.idDps).includes(cnpj2) && !String(e2.idDps).includes(cnpj1), e2.idDps);
    const c2 = await pedir('/dps/' + e2.idDps + '?emissor=CNPJ%202');
    confere('CNPJ 2: consulta acha a nota pelo emissor', c2.existe && c2.chaveAcesso === e2.chaveAcesso, c2);
    const c2n = await pedir('/dps-numero/' + (NUMERO + 2) + '?emissor=CNPJ%202');
    confere('CNPJ 2: consulta pelo número acha a nota', c2n.existe && c2n.chaveAcesso === e2.chaveAcesso, c2n);
    const c1n = await pedir('/dps-numero/' + (NUMERO + 2));
    confere('o mesmo número no CNPJ 1 não existe (numeração separada)', c1n.ok && !c1n.existe, c1n);
    const d1 = montarDpsPronto(pedido());
    const d2 = montarDpsPronto(pedido({ emissor: 'CNPJ 2' }));
    confere('XML do CNPJ 1 e do CNPJ 2 só diferem no prestador e no identificador', d1.xml.replace(new RegExp(cnpj1, 'g'), 'X') === d2.xml.replace(new RegExp(cnpj2, 'g'), 'X'), { a: d1.id, b: d2.id });

    // ---- tomador com CPF ----
    const nCpf = await pedir('/emitir', pedido({ numero: NUMERO + 1, tomador: { cpf: '52998224725', nome: 'PESSOA FICTICIA DE TESTE', endereco: TOMADOR.endereco } }));
    // O governo confere o CPF na Receita: CPF fictício só chega até esta recusa, que prova que o XML foi entendido.
    confere('CPF: o governo entende o campo e consulta a Receita (E0207)', nCpf.status === 422 && nCpf.erros.some((e) => e.codigo === 'E0207'), nCpf);

    // ---- não duplica, e dá para saber se a nota saiu ----
    const rep = await pedir('/emitir', pedido({ tomador: tomadorPara('CNPJ 1') }));
    confere('mesmo número é recusado (E0014)', rep.status === 422 && rep.erros.some((e) => e.codigo === 'E0014'), rep);
    const c = await pedir('/dps/' + n.idDps);
    confere('consulta acha a nota pelo número', c.existe && c.chaveAcesso === n.chaveAcesso, c);
    confere('consulta traz número e XML da nota', c.numeroNota === n.numeroNota && c.situacao === '107' && String(c.nfseXml).includes(n.chaveAcesso), { numero: c.numeroNota, situacao: c.situacao });
    const nada = await pedir('/dps/' + n.idDps.slice(0, -6) + '999999');
    confere('consulta de número não usado: não existe', nada.ok && !nada.existe, nada);
    confere('consulta com id inválido é recusada', (await pedir('/dps/abc')).status === 400);

    // ---- cancelamento (16/11/2026): evento e101101, só no ambiente de testes ----
    confere('saude: diz que sabe cancelar', saude.cancela === true, saude);
    const canc = (extra) => pedir('/cancelar', { emissor: 'CNPJ 1', chave: n.chaveAcesso, motivo: 1, justificativa: 'Teste de cancelamento: erro na emissão.', ...extra });
    confere('cancelar sem o token é recusado', (await pedir('/cancelar', { chave: n.chaveAcesso }, 'errado')).status === 401);
    confere('cancelar: justificativa curta é recusada aqui', (await canc({ justificativa: 'curta' })).status === 400);
    confere('cancelar: motivo fora da lista é recusado aqui', (await canc({ motivo: 3 })).status === 400);
    confere('cancelar: chave inválida é recusada aqui', (await canc({ chave: '123' })).status === 400);
    confere('cancelar: nota do CNPJ 1 não é cancelada pelo CNPJ 2', (await canc({ emissor: 'CNPJ 2' })).status === 400);
    const idEvt = require('../nfse-local.js').montarCancelamento({ emissor: 'CNPJ 1', chave: n.chaveAcesso, motivo: 1, justificativa: 'Teste de cancelamento.' }, 'restrita').id;
    confere('cancelar: Id do pedido com 59 caracteres (PRE + chave + 101101)', idEvt.length === 59 && idEvt === 'PRE' + n.chaveAcesso + '101101', idEvt);
    const cOk = await canc();
    confere('cancelar: o governo aceita e devolve o evento', cOk.status === 201 && cOk.ok && /<e101101>/.test(cOk.eventoXml) && cOk.eventoXml.includes(n.chaveAcesso), { ...cOk, eventoXml: String(cOk.eventoXml || '').slice(0, 120) });
    const cDe = await canc();
    confere('cancelar de novo: o governo responde E0840 (já cancelada)', cDe.status === 422 && cDe.erros.some((e) => e.codigo === 'E0840'), cDe);
    const cDois = await pedir('/cancelar', { emissor: 'CNPJ 2', chave: e2.chaveAcesso, motivo: 2, justificativa: 'Serviço não prestado (teste do CNPJ 2).' });
    confere('cancelar: CNPJ 2 cancela a nota dele', cDois.status === 201 && cDois.ok && cDois.eventoXml.includes(`<CNPJAutor>${cnpj2}</CNPJAutor>`), { ...cDois, eventoXml: String(cDois.eventoXml || '').slice(0, 120) });
    const pedidoProd = require('../nfse-local.js').montarCancelamento({ emissor: 'CNPJ 1', chave: n.chaveAcesso, motivo: 1, justificativa: 'Teste de cancelamento.' }, 'producao').xml;
    confere('cancelar: pedido de produção sai com tpAmb 1 (só montado, nunca enviado)', pedidoProd.includes('<tpAmb>1</tpAmb>'));

    // ---- faturamento do ano (medidor do limite do MEI, 16/11/2026): leitura da fila do ADN, no ambiente de testes ----
    confere('saude: diz que sabe somar o faturamento', saude.faturamento === true, saude);
    confere('faturamento sem o token é recusado', (await pedir('/faturamento', null, 'errado')).status === 401);
    const t1 = Date.now();
    const f1 = await pedir('/faturamento');
    const ms1 = Date.now() - t1;
    const e1 = (f1.emissores || {})['CNPJ 1'] || {};
    const e2f = (f1.emissores || {})['CNPJ 2'] || {};
    const soma = (lista) => Math.round((lista || []).reduce((s, v) => s + v, 0) * 100) / 100;
    confere('faturamento: responde com os dois CNPJs e o ano de hoje', f1.ok === true && f1.ambiente === 'restrita' && f1.ano === new Date().getFullYear() && Boolean(e1.porMes) && Boolean(e2f.porMes), { ...f1, emissores: undefined });
    confere('faturamento: doze meses, e o total é a soma deles', e1.porMes.length === 12 && e1.notasPorMes.length === 12 && soma(e1.porMes) === e1.total && e1.notasPorMes.reduce((s, v) => s + v, 0) === e1.notas, e1);
    confere('faturamento: achou notas de teste e descontou as canceladas (CNPJ 1)', e1.notas >= 1 && e1.canceladas >= 1 && e1.totalCanceladas > 0 && !e1.erro, e1);
    confere('faturamento: o CNPJ 2 tem a conta dele, separada', e2f.notas >= 1 && soma(e2f.porMes) === e2f.total && !e2f.erro, e2f);
    confere('faturamento: limite do MEI em cada emissor', e1.limite === 81000 && e2f.limite === 81000, { a: e1.limite, b: e2f.limite });
    confere('faturamento: guardou a fila lida fora do repositório, um arquivo por CNPJ', fs.readdirSync(pastaFaturamento).filter((f) => /^\d{14}-restrita\.json$/.test(f)).length === 2, fs.readdirSync(pastaFaturamento).length);
    const t2 = Date.now();
    const f2 = await pedir('/faturamento');
    const ms2 = Date.now() - t2;
    confere(`faturamento: a segunda consulta vem do guardado (${ms1} ms → ${ms2} ms) e é igual`, ms2 < 1000 && JSON.stringify(f2.emissores) === JSON.stringify(f1.emissores), { ms1, ms2 });
    const f3 = await pedir('/faturamento?atualizar=1&ano=2019');
    confere('faturamento: "atualizar" lê de novo, e ano sem nota dá zero', f3.ok === true && f3.ano === 2019 && f3.emissores['CNPJ 1'].total === 0 && f3.emissores['CNPJ 1'].notas === 0 && f3.emissores['CNPJ 1'].sincronizadoEm >= f1.emissores['CNPJ 1'].sincronizadoEm, f3);
    // Contas feitas à mão, sem governo: cancelada não soma, outro ano não entra, cada nota cai no seu mês.
    const { fatResumo, fatProcessar } = require('../nfse-local.js');
    const resumo = fatResumo({ notas: { a: { e: '2026-01-10', v: 100.1 }, b: { e: '2026-01-20', v: 200.2 }, c: { e: '2026-11-05', v: 50 }, d: { e: '2025-12-31', v: 999 }, x: { e: '2026-03-03', v: 70 } }, canceladas: { x: true } }, '2026');
    confere('faturamento (conta): soma por mês, sem a cancelada e sem o outro ano', resumo.total === 350.3 && resumo.notas === 3 && resumo.porMes[0] === 300.3 && resumo.porMes[10] === 50 && resumo.porMes[2] === 0 && resumo.canceladas === 1 && resumo.totalCanceladas === 70, resumo);
    const emGzip = (texto) => require('zlib').gzipSync(Buffer.from(texto, 'utf8')).toString('base64');
    const chaveA = '4'.repeat(50), chaveB = '5'.repeat(50);
    const fila = { notas: {}, canceladas: {} };
    const notaXml = (emitente, valor) => `<NFSe><infNFSe Id="NFS${chaveA}"><emit><CNPJ>${emitente}</CNPJ></emit><DPS><infDPS><dhEmi>2026-11-16T10:00:00-03:00</dhEmi><valores><vServPrest><vServ>${valor}</vServ></vServPrest></valores></infDPS></DPS></infNFSe></NFSe>`;
    fatProcessar(fila, { NSU: 1, ChaveAcesso: chaveA, ArquivoXml: emGzip(notaXml('11222333000181', '123.45')) }, '11222333000181');
    fatProcessar(fila, { NSU: 2, ChaveAcesso: chaveB, ArquivoXml: emGzip(notaXml('99999999000191', '999.00')) }, '11222333000181');
    fatProcessar(fila, { NSU: 3, ChaveAcesso: chaveB, ArquivoXml: emGzip(`<evento><infEvento><pedRegEvento><infPedReg><chNFSe>${chaveA}</chNFSe><e101101><xDesc>Cancelamento de NFS-e</xDesc></e101101></infPedReg></pedRegEvento></infEvento></evento>`) }, '11222333000181');
    fatProcessar(fila, { NSU: 4, ChaveAcesso: chaveB, ArquivoXml: 'isto não é gzip' }, '11222333000181');
    confere('faturamento (fila): guarda a nota própria, ignora a recebida de outro CNPJ e marca o cancelamento', JSON.stringify(fila.notas) === JSON.stringify({ [chaveA]: { e: '2026-11-16', v: 123.45 } }) && fila.canceladas[chaveA] === true && Object.keys(fila.canceladas).length === 1, fila);
    const assinadorAdn = (entrada) => JSON.parse(spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, '..', 'nfse-assinar.ps1')], { input: JSON.stringify({ cnpj: '11222333000181', ambiente: 'restrita', servico: 'adn', ...entrada }) }).stdout.toString('utf8')).falha || '';
    confere('assinador: o ADN é só leitura (POST recusado)', /so para leitura/.test(assinadorAdn({ metodo: 'POST', caminho: '/contribuintes/DFe/1', xml: '<x/>' })));
    confere('assinador: o ADN só aceita o caminho da fila de documentos', /caminho nao permitido/.test(assinadorAdn({ metodo: 'GET', caminho: '/contribuintes/DFe/1/../../outra' })) && /caminho nao permitido/.test(assinadorAdn({ metodo: 'GET', caminho: '/nfse' })));

    // ---- produção: nada é enviado; só o XML montado e as travas do assinador ----
    const { montarDps } = require('../nfse-local.js');
    const REAL = 'C:/Users/rediv/nfse-notas-api/dps-1.enviada'; // a nota real aceita em 04/11/2026
    if (fs.existsSync(REAL)) {
      const x = fs.readFileSync(REAL, 'utf8');
      const t = (nome) => (x.match(new RegExp(`<${nome}>([^<]*)</${nome}>`)) || [])[1];
      const end = { cep: t('CEP'), logradouro: t('xLgr'), numero: t('nro'), bairro: t('xBairro') };
      const montado = montarDps({ numero: t('nDPS'), descricao: t('xDescServ'), valor: t('vServ'),
        tomador: { cnpj: x.match(/<toma><CNPJ>(\d+)/)[1], nome: x.match(/<toma><CNPJ>\d+<\/CNPJ><xNome>([^<]*)/)[1], endereco: { ...end, municipioIbge: t('cMun') } }, obra: end }, 'producao');
      const semData = (s) => s.replace(/<dhEmi>[^<]*/, '<dhEmi>').replace(/<dCompet>[^<]*/, '<dCompet>');
      // Depois da virada da produção para o leiaute novo (NT 009) o XML muda de propósito: a comparação deixa de valer.
      if (!require('../nfse-local.js').usaLeiauteNovo('producao', new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10))) {
        confere('XML de produção é igual ao da nota real aceita', semData(montado.xml) === semData(x), montado.xml.slice(0, 400));
      } else console.log('(produção já no leiaute novo: comparação com a nota real de 04/11 pulada)');
    } else console.log('(sem o arquivo da nota real: comparação de produção pulada)');

    // ---- leiaute novo (NT 009, 30/11/2026): indDest depois do tomador, só onde o governo já cobra ----
    const { usaLeiauteNovo } = require('../nfse-local.js');
    const xr = montarDps(pedido(), 'restrita').xml;
    confere('leiaute novo: indDest = 0 logo depois do tomador e antes de <serv>', /<\/toma><indDest>0<\/indDest><serv>/.test(xr), xr.slice(0, 900));
    confere('leiaute novo: versão 1.02 e IBS/CBS por último', xr.includes('<DPS versao="1.02"') && /<\/IBSCBS><\/infDPS><\/DPS>$/.test(xr), xr.slice(-200));
    confere('leiaute novo: sem o grupo <dest> (proibido com indDest 0, E0908)', !/<dest>/.test(xr));
    const xs = montarDps(pedido({ tomador: null }), 'restrita').xml;
    confere('leiaute novo: sem tomador, indDest vem logo depois do prestador', /<\/prest><indDest>0<\/indDest><serv>/.test(xs));
    confere('a regra do leiaute: restrita sempre nova; produção no antigo (endereço atual segue 1.01)',
      usaLeiauteNovo('restrita', '2026-11-30') && !usaLeiauteNovo('producao', '2026-12-08'));
    if (!usaLeiauteNovo('producao', new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10))) {
      const xp = montarDps(pedido(), 'producao').xml;
      confere('produção de hoje: 1.01, sem indDest, finNFSe e IBS/CBS (o esquema de produção recusaria)', xp.includes('<DPS versao="1.01"') && !/indDest|finNFSe|IBSCBS/.test(xp) && /<\/toma><serv>/.test(xp));
    }
    const padrao = montarDps(pedido());
    confere('sem pedir produção, o XML sai como teste', padrao.xml.includes('<tpAmb>2</tpAmb>') && padrao.xml.includes('<finNFSe>0</finNFSe>'));
    const assinador = (entrada) => JSON.parse(spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, '..', 'nfse-assinar.ps1')], { input: JSON.stringify(entrada) }).stdout.toString('utf8'));
    const trava = (e) => assinador({ cnpj: '11222333000181', metodo: 'POST', caminho: '/nfse', id: 'X', ...e }).falha || '';
    confere('assinador: nota de teste não vai para produção', /nao e deste ambiente|certificado/.test(trava({ ambiente: 'producao', xml: '<x><tpAmb>2</tpAmb></x>' })));
    confere('assinador: ambiente desconhecido é recusado', /ambiente desconhecido/.test(trava({ ambiente: 'outro', xml: '<x/>' })));
    confere('assinador: "Producao" com maiúscula é recusado', /ambiente desconhecido/.test(trava({ ambiente: 'Producao', xml: '<x/>' })));
  } finally {
    serv.kill();
    fs.rmSync(pastaFaturamento, { recursive: true, force: true });
  }
  console.log(`\n${ok} ok, ${falhas} falha(s).`);
  process.exitCode = falhas ? 1 : 0;
})().catch((e) => { console.error('ERRO', e); process.exitCode = 1; });
