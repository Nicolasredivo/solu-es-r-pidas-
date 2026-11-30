// Testes dos fluxos "App - Cobrancas" e "Cobrancas - Sincronizar" (20/11/2026), em CÓPIAS temporárias que chamam um
// Asaas SIMULADO (nada sai para a internet) e não mandam e-mail. Cliente, nota e usuário de TESTE, apagados no fim;
// o estado real das cobranças (saldo, última sincronização) é guardado antes e devolvido.
// Uso: node banco/testes/testar-fluxo-cobrancas.js
const fs = require('fs');
const crypto = require('crypto');
const t = require('./comum');
const { Client } = require('C:/Users/rediv/AppData/Roaming/npm/node_modules/n8n/node_modules/pg');
const seg = fs.readFileSync('C:/Users/rediv/senha-banco.txt', 'utf8');
const db = new Client({ host: '127.0.0.1', port: 5432, database: 'solucoes', user: 'n8n_app', password: seg.match(/^senha do n8n:\s*(\S+)/m)[1] });
const q = async (sql, params) => (await db.query(sql, params)).rows;
const { chamar, confere } = t;

const SIMULADOR = `return $input.all().map((i) => {
  const p = i.json || {};
  if (p.pular) return { json: { pulado: true } };
  if (!['CNPJ 1', 'CNPJ 2'].includes(p.conta)) return { json: { error: { message: 'conta desconhecida' } } };
  const m = String(p.metodo || '').toUpperCase();
  const c = String(p.url || '').replace('https://api.asaas.com/v3', '');
  const b = p.corpo || {};
  const rnd = () => Math.random().toString(36).slice(2, 10);
  // 30/11/2026: só cobrança criada por este simulador (pay_simflx...) é atendida; cobrança REAL vira erro e nada muda.
  const doTeste = /^\\/payments\\/pay_simflx/.test(c);
  const real = { json: { error: { message: 'simulador: cobrança real não pode ser usada no teste: ' + m + ' ' + c } } };
  if (/^\\/payments\\/[^?]/.test(c) && !doTeste) return real;
  if (m === 'POST' && c === '/payments') return { json: { id: 'pay_simflx' + rnd(), status: 'PENDING', customer: b.customer, value: b.value, dueDate: b.dueDate,
    invoiceUrl: 'https://www.asaas.com/i/sim' + rnd(), bankSlipUrl: 'https://www.asaas.com/b/pdf/sim' + rnd(), fine: b.fine, interest: b.interest } };
  if (m === 'GET' && /^\\/payments\\?externalReference=/.test(c)) return { json: { data: [] } };
  if (m === 'POST' && /^\\/payments\\/[^/]+\\/receiveInCash$/.test(c)) return { json: { id: c.split('/')[2], status: 'RECEIVED_IN_CASH' } };
  if (m === 'POST' && /^\\/payments\\/[^/?]+$/.test(c)) return { json: { id: c.split('/')[2], status: 'PENDING', dueDate: b.dueDate } };
  if (m === 'DELETE' && /^\\/payments\\//.test(c)) return { json: { deleted: true, id: c.split('/')[2] } };
  if (m === 'GET' && c === '/finance/balance') return { json: { balance: 10 } };
  if (m === 'GET' && /^\\/pix\\/addressKeys/.test(c)) return { json: { data: p.conta === 'CNPJ 2' ? [{ id: 'k', type: 'CNPJ', status: 'ACTIVE' }] : [] } };
  if (m === 'GET' && /^\\/payments\\?/.test(c)) return { json: { data: [] } };
  if (m === 'GET' && /^\\/financialTransactions/.test(c)) return { json: { data: [] } };
  if (m === 'GET' && c === '/myAccount/accountNumber') return { json: { agency: '0001', account: '9999999', accountDigit: '9' } };
  if (m === 'GET' && c === '/myAccount/fees') return { json: { payment: { bankSlip: { defaultValue: 1.99, discountValue: 0.99, expirationDate: '2000-01-01 00:00:00' } }, notification: { messagingFeeValue: 0.99 } } };
  if (m === 'GET' && /^\\/payments\\/[^/]+\\/viewingInfo$/.test(c)) return { json: { invoiceViewedDate: '2026-11-20 08:00:00' } };
  if (m === 'GET' && /^\\/payments\\/[^/?]+$/.test(c)) return { json: { id: c.split('/')[2], status: 'RECEIVED', value: 200, netValue: 198.01, paymentDate: '2026-11-20', billingType: 'BOLETO' } };
  return { json: { error: { message: 'simulador: chamada inesperada ' + m + ' ' + c } } };
});`;

async function criarSimulador() {
  const w = await t.n8n('POST', '/workflows', {
    name: 'TMP teste - Simulador do Asaas (cobrancas)', settings: { executionOrder: 'v1', saveDataErrorExecution: 'all', saveDataSuccessExecution: 'all' },
    nodes: [
      { id: crypto.randomUUID(), name: 'Recebe pedido', type: 'n8n-nodes-base.executeWorkflowTrigger', typeVersion: 1.1, position: [0, 0], parameters: { inputSource: 'passthrough' } },
      { id: crypto.randomUUID(), name: 'Simula', type: 'n8n-nodes-base.code', typeVersion: 2, position: [220, 0], parameters: { jsCode: SIMULADOR } },
    ],
    connections: { 'Recebe pedido': { main: [[{ node: 'Simula', type: 'main', index: 0 }]] } },
  });
  await t.n8n('POST', '/workflows/' + w.id + '/activate');
  return w.id;
}

(async () => {
  const inicio = new Date().toISOString();
  // 30/11/2026: a sincronização real roda de 30 em 30 minutos (:00 e :30). O teste mexe na trava e no estado da conta
  // por alguns segundos; perto desse horário as duas podiam se cruzar. Fora da janela, segue.
  const minuto = new Date().getMinutes() % 30;
  if (minuto >= 25 || minuto < 3) { console.log('Espere: rode entre :03-:24 ou :33-:54 (a sincronização real roda às :00 e :30).'); process.exit(1); }
  await db.connect();
  const estadoAntes = await q(`select id, "Valor" from "Cobranca_Estado"`);
  // 30/11/2026: o teste SEGURA a trava da sincronização real do começo ao fim: a real (de 30 em 30 min ou pelo botão
  // Atualizar) fica de fora e não pega as cobranças de teste. Se a real estiver rodando agora, o teste nem começa.
  const pegarTrava = async () => (await q(`insert into "Cobranca_Estado" (id, "Valor") values ('sinc:trava', jsonb_build_object('ate', now() + interval '10 minutes', 'teste', true))
      on conflict (id) do update set "Valor" = excluded."Valor" where ("Cobranca_Estado"."Valor" ->> 'ate')::timestamptz < now() returning 1`)).length > 0;
  const soltarTrava = () => q(`update "Cobranca_Estado" set "Valor" = jsonb_build_object('ate', now() - interval '1 second') where id = 'sinc:trava'`);
  if (!(await pegarTrava())) { console.log('A sincronização real está rodando agora: rode o teste daqui a alguns minutos.'); await db.end(); process.exit(1); }
  const copias = [];
  let idSimulador = null;
  const ids = { clientes: [], notas: [] };
  try {
    idSimulador = await criarSimulador();
    await t.entrarComUsuarioDeTeste();
    const lista = (await t.n8n('GET', '/workflows?limit=250')).data;
    const idDe = (nome) => lista.find((w) => w.name === nome).id;
    const app = await t.copiaDeTeste(idDe('App - Cobrancas'), { sincroniza: idSimulador, simulacoes: { 'Dispara sincronizacao': 'return [{ json: {} }];', 'Dispara sincronizacao (PDF)': 'return [{ json: { simulado: true } }];',
      'Baixa anexos (e-mail)': 'return $input.all().map((i) => ({ json: { ...i.json, anexosOk: (i.json.anexos || []).length } }));',
      'Manda e-mail': 'return $input.all().map((i) => ({ json: { accepted: [i.json.para], cc: i.json.cc, cco: i.json.cco } }));' } });
    copias.push(app);
    const caminhoSinc = 'teste-sinc-' + crypto.randomBytes(4).toString('hex');
    const sinc = await t.copiaDeTeste(idDe('Cobrancas - Sincronizar'), {
      sincroniza: idSimulador,
      simulacoes: { 'Manda lembrete': 'return $input.all().map(() => ({ json: { enviado: true } }));', 'A cada 30 minutos': 'return [{ json: {} }];',
        'Baixa anexos': 'return $input.all().map((i) => ({ json: { ...i.json, anexosOk: (i.json.anexos || []).length } }));' },
      ajustar: (nodes, con) => {
        // 30/11/2026: a cópia SÓ olha as cobranças de teste. O plano recebe os ids no corpo do pedido (sem ids = nenhuma)
        // e a gravação recebe a mesma lista (so). Em 29/11 a cópia olhou as cobranças reais e deu 4 boletos como pagos.
        const plano = nodes.find((n) => n.name === 'Plano');
        const grava = nodes.find((n) => n.name === 'Grava');
        if (!plano || !grava || plano.parameters.query !== "select cob_sinc_plano('{}'::jsonb) as r"
            || grava.parameters.query !== 'select cob_sinc_gravar($1::jsonb) as r' || (grava.parameters.options || {}).queryReplacement !== '={{ [ $json.p ] }}') {
          throw new Error('o fluxo "Cobrancas - Sincronizar" mudou: não dá para limitar a cópia às cobranças de teste (PARADO)');
        }
        plano.parameters = { ...plano.parameters, query: 'select cob_sinc_plano($1::jsonb) as r', options: { ...(plano.parameters.options || {}),
          queryReplacement: "={{ [ { ids: ($json.body && Array.isArray($json.body.ids) && $json.body.ids.length) ? $json.body.ids : ['nenhum'] } ] }}" } };
        grava.parameters = { ...grava.parameters, options: { ...(grava.parameters.options || {}),
          queryReplacement: "={{ [ Object.assign({}, $json.p, { so: (($('Plano').first().json.r || {}).so) || ['nenhum'] }) ] }}" } };
        nodes.push({ id: crypto.randomUUID(), name: 'Recebe teste', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, 700], webhookId: crypto.randomUUID(),
          parameters: { httpMethod: 'POST', path: caminhoSinc, responseMode: 'lastNode', options: {} } });
        return { nodes, connections: { ...con, 'Recebe teste': { main: [[{ node: 'Plano', type: 'main', index: 0 }]] } } };
      },
    });
    copias.push(sinc);

    const c1 = (await q(`insert into "Entidades_Cadastradas" ("CPF_CNPJ", "Razao_Social_Nome", "Exigencia_Fiscal", "Emails_Financeiro_NFE", "Status", "Asaas_Customer_Id", "Atendido_Por", "Asaas_Conta", "Gera_Boleto")
        values ('99999999000353', 'TESTE FLUXO COBRANCAS', 'Exige Nota Fiscal', 'fin@example.com', 'Ativo', 'cus_teste_flx', 'CNPJ 2', 'CNPJ 2', true) returning id`))[0].id;
    ids.clientes.push(c1);
    const nota = (await q(`insert into "Notas_Fiscais" ("Ambiente", "Serie", "Numero_DPS", "Status", "Numero_NFSe", "Cliente_Ref", "Tomador_Nome", "Descricao", "Valor", "Emissor", "Emitida_Em")
        values ('Testes', 998, (random() * 1000000)::int + 1, 'Emitida', '9101', $1, 'TESTE FLUXO', 'Serviço de teste. Valor total = R$ 200,00.', 200, 'CNPJ 2', now()) returning id`, [c1]))[0].id;
    ids.notas.push(nota);
    const hoje = (await q('select cob_hoje()::text as h'))[0].h;
    const dia = (n) => { const d = new Date(hoje + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

    // ---------- acesso e entrada ----------
    const semToken = await fetch('http://localhost:5678/webhook/' + app.caminho, { method: 'POST', body: new URLSearchParams({ acao: 'painel' }) }).then((r) => r.json());
    confere('sem login: acesso negado', semToken.ok === false && semToken.acessoNegado === true, semToken);
    const inv = await chamar(app.caminho, { acao: 'apagar' });
    confere('ação inválida recusada', inv.ok === false && /Ação inválida/.test(inv.mensagem), inv);
    const pa = await chamar(app.caminho, { acao: 'painel' });
    confere('painel responde', pa.ok === true && Array.isArray(pa.recebimentos) && Array.isArray(pa.notasSemConta), Object.keys(pa));

    // ---------- conferir e gerar ----------
    const venc = JSON.stringify([dia(7), dia(37)]);
    const pre = await chamar(app.caminho, { acao: 'preparar', clienteId: c1, valor: '200,00', material: '0', parcelas: '2', vencimentos: venc });
    confere('preparar pelo fluxo: pode gerar 2 boletos de 100', pre.ok && pre.podeGerar && pre.parcelas.length === 2 && Number(pre.parcelas[0].valor) === 100, pre);
    const grupo = crypto.randomUUID();
    const cr = await chamar(app.caminho, { acao: 'criar', grupo, clienteId: c1, origem: 'nota', servico: 'Serviço de teste', valor: '200', parcelas: '2', vencimentos: venc });
    confere('criar pelo fluxo: 2 boletos com link', cr.ok === true && cr.cobrancas.length === 2 && cr.cobrancas.every((x) => /^https:\/\/www\.asaas\.com\/i\//.test(x.link)), cr);
    const cr2 = await chamar(app.caminho, { acao: 'criar', grupo, clienteId: c1, origem: 'nota', servico: 'Serviço de teste', valor: '200', parcelas: '2', vencimentos: venc });
    confere('criar de novo (mesmo pedido): os mesmos boletos, sem duplicar', cr2.ok === true && cr2.cobrancas.map((x) => x.asaasId).join() === cr.cobrancas.map((x) => x.asaasId).join(), cr2);
    const li = await chamar(app.caminho, { acao: 'ligar-nota', grupo, notaId: nota });
    confere('ligar à nota pelo fluxo', li.ok === true && li.cobrancas.every((x) => x.notaId === nota), li);
    const [b1, b2] = cr.cobrancas;
    const bx = await chamar(app.caminho, { acao: 'baixa', id: b1.id, data: hoje, valor: '100,00', forma: 'PIX' });
    confere('recebi por fora: baixa no Asaas e no sistema', bx.ok === true && bx.item.status === 'Recebido' && bx.item.asaasStatus === 'RECEIVED_IN_CASH', bx);
    const pr = await chamar(app.caminho, { acao: 'prorrogar', id: b2.id, vencimento: dia(40) });
    confere('mudar vencimento pelo fluxo', pr.ok === true && pr.item.vencimento === dia(40), pr);
    const hi = await chamar(app.caminho, { acao: 'historico', id: b2.id });
    confere('histórico pelo fluxo', hi.ok === true && hi.eventos.length >= 3, hi);

    // ---------- sincronização (cópia, Asaas simulado): o boleto aberto foi pago ----------
    // (30/11/2026: em modo teste o plano sempre pede taxas e agência/conta, e grava em 'conta-teste:*', nunca em 'conta:*'.)
    const contaRealAntes = (await q(`select "Valor" from "Cobranca_Estado" where id = 'conta:CNPJ 2'`))[0];
    const empAntes = await q(`select "Codigo", "Banco", "Conta", "Chave_PIX" from "Empresas_Emissoras" order by 1`);
    // 30/11/2026: só as cobranças de teste entram. Antes de rodar, o plano é conferido sem gravar nada (begin/rollback):
    // se olhar qualquer cobrança real ou reservar lembrete de cliente real, o teste PARA aqui.
    const idsTeste = cr.cobrancas.map((x) => x.id);
    let planoTeste;
    await db.query('begin');
    try {
      await soltarTrava(); // só dentro desta transação desfeita: a trava do teste continua valendo
      planoTeste = (await q(`select cob_sinc_plano($1::jsonb) as r`, [JSON.stringify({ ids: idsTeste })]))[0].r;
    } finally { await db.query('rollback'); }
    const olhaReal = [...(planoTeste.chamadas || []).filter((c) => c.ref && c.ref.id).map((c) => c.ref.id), ...(planoTeste.lembretes || []).map((l) => l.id)]
      .filter((id) => !idsTeste.includes(id));
    if (planoTeste.ocupado || olhaReal.length) throw new Error('PARADO antes da sincronização de teste: ela olharia cobranças reais ' + JSON.stringify(olhaReal.slice(0, 5)));
    confere('sincronizar: o plano de teste só olha as cobranças de teste', JSON.stringify(planoTeste.so) === JSON.stringify(idsTeste), planoTeste.so);
    // Foto do que é real (cobranças, histórico, conciliação, despesas): tem que estar igual depois da sincronização de teste.
    const fotoReal = async () => JSON.stringify([
      await q(`select id, "Status", "Asaas_Status", "Valor", "Vencimento", "Data_Recebimento", "Valor_Pago", "Valor_Liquido", "Taxa", "Visto_Em", "Aviso", "Baixa_Por", "Baixa_Ref"
        from "Recebimentos" where not (id = any($1)) and coalesce("Cliente_Ref", '') <> all($2) order by id`, [idsTeste, ids.clientes]),
      await q(`select count(*)::int as n, max("Quando") as m from "Cobranca_Eventos" where not ("Recebimento_Ref" = any($1))`, [idsTeste]),
      await q(`select id, "Status", "Recebimento_Ref" from "Conciliacao" order by id`),
      await q(`select count(*)::int as n from "Despesas" where coalesce("Servico_Ref", '') <> all($1)`, [idsTeste]),
    ]);
    const fotoAntes = await fotoReal();
    // A trava passa para a cópia só durante a chamada (ela pega e solta) e volta para o teste logo depois.
    await soltarTrava();
    const sr = await fetch('http://localhost:5678/webhook/' + caminhoSinc, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: idsTeste }) })
      .then((r) => r.json()).catch((e) => ({ erro: e.message }));
    const trava = (await q(`select "Valor" from "Cobranca_Estado" where id = 'sinc:trava'`))[0];
    const travaDeNovo = await pegarTrava();
    confere('sincronizar: o teste volta a segurar a trava (a sincronização real não entrou no meio)', travaDeNovo, trava);
    confere('sincronizar: NADA real mudou (cobranças, histórico, conciliação, despesas)', fotoAntes === await fotoReal(), 'compare as fotos antes/depois');
    const contaRealDepois = (await q(`select "Valor" from "Cobranca_Estado" where id = 'conta:CNPJ 2'`))[0];
    confere('sincronizar: saldo/conta REAIS do Asaas não mudam (o simulado vai para conta-teste)', JSON.stringify(contaRealAntes) === JSON.stringify(contaRealDepois), contaRealDepois);
    const b2d = (await q(`select * from "Recebimentos" where id = $1`, [b2.id]))[0];
    confere('sincronizar: boleto pago vira Recebido com taxa', b2d.Status === 'Recebido' && Number(b2d.Taxa) === 1.99 && b2d.Visto_Em !== null, { sr, b2d });
    const est = (await q(`select "Valor" from "Cobranca_Estado" where id = 'conta-teste:CNPJ 2'`))[0];
    confere('sincronizar: saldo, PIX e taxa da conta', est && Number(est.Valor.saldo) === 10 && est.Valor.pix === true && Number(est.Valor.taxaBoleto) === 1.99, est);
    confere('sincronizar: guarda agência/conta do Asaas e as chaves PIX', est && est.Valor.conta === '9999999-9' && est.Valor.agencia === '0001'
      && Array.isArray(est.Valor.pixChaves) && est.Valor.pixChaves[0].tipo === 'CNPJ', est);
    // A sincronização de teste nunca mexe nos dados de pagamento reais (desde 30/11/2026 ela nem chama cob_banco_asaas).
    const empDepois = await q(`select "Codigo", "Banco", "Conta", "Chave_PIX" from "Empresas_Emissoras" order by 1`);
    confere('sincronizar: dados de pagamento das empresas não mudam sem a chave do próprio CNPJ', JSON.stringify(empAntes) === JSON.stringify(empDepois), empDepois);
    confere('sincronizar: trava solta no fim', trava && new Date(trava.Valor.ate) <= new Date(Date.now() + 2000), trava);

    // ---------- nota por e-mail ao financeiro (22/11/2026) ----------
    await q(`update "Entidades_Cadastradas" set "Emails_Financeiro_NFE" = E'fin@example.com\nsindico@example.com\nadm@example.com' where id = $1`, [c1]);
    const pe0 = await chamar(app.caminho, { acao: 'preparar-email', notaId: nota });
    confere('preparar e-mail: 1º no Para, os outros no Cc, na ordem do cadastro', pe0.ok === true && pe0.destinos.para === 'fin@example.com'
      && pe0.destinos.cc === 'sindico@example.com, adm@example.com' && pe0.destinos.cco === '' && pe0.temPdf === false, pe0);
    const semPdf = await chamar(app.caminho, { acao: 'enviar-nota', notaId: nota, documentos: '[]', pedido: crypto.randomUUID() });
    confere('nota sem PDF ainda: não manda e avisa', semPdf.ok === false && /PDF da nota ainda não está pronto/.test(semPdf.mensagem), semPdf);
    await q(`update "Notas_Fiscais" set "Pdf_Nota" = $2::jsonb where id = $1`, [nota, JSON.stringify([{ id: 'att' + crypto.randomBytes(16).toString('hex'), filename: 'NFS-e 9101.pdf', type: 'application/pdf', size: 10 }])]);
    const pedidoE = crypto.randomUUID();
    const en = await chamar(app.caminho, { acao: 'enviar-nota', notaId: nota, documentos: '[]', pedido: pedidoE });
    confere('enviar a nota: e-mail sai com a nota anexa, para os 3 destinos', en.ok === true && en.anexos === 1 && en.para === 'fin@example.com' && en.cc === 'sindico@example.com, adm@example.com' && !en.cco && /E-mail enviado/.test(en.mensagem), en);
    const en2 = await chamar(app.caminho, { acao: 'enviar-nota', notaId: nota, documentos: '[]', pedido: pedidoE });
    confere('clique duplo (mesmo pedido): não manda de novo', en2.ok === false && /já foi pedido/.test(en2.mensagem), en2);
    const evN = await q(`select e."Texto" from "Cobranca_Eventos" e join "Recebimentos" r on r.id = e."Recebimento_Ref" where r."Nota_Ref" = $1 and e."Tipo" = 'email-nota'`, [nota]);
    confere('envio fica no histórico da conta', evN.length === 1 && /enviada por e-mail para fin@example\.com \(Cc: sindico@example\.com, adm@example\.com\), com 1 anexo/.test(evN[0].Texto), evN);

    // ---------- saída do Asaas explicada pelo dono (29/11/2026) ----------
    // Uma saída de TESTE (não é transação real do extrato). Foto de 1 pixel; o anexo, se guardado, é apagado no fim.
    const tidS = 'ft_teste_saida_flx' + Date.now();
    const sid = (await q(`insert into "Extrato_Saidas" ("Conta", "Transacao_Id", "Data", "Valor", "Tipo", "Descricao", "Status")
        values ('CNPJ 2', $1, $2, 12.34, 'TRANSFER', 'TESTE saída do fluxo', 'pendente') returning id`, [tidS, hoje]))[0].id;
    ids.saida = sid;
    const paS = await chamar(app.caminho, { acao: 'painel' });
    confere('painel pelo fluxo: traz a saída sem explicação', (paS.saidas || []).some((x) => x.id === sid && Number(x.valor) === 12.34), paS.saidas);
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const umaFoto = (nome) => ({ filename: nome, contentType: 'image/png', base64: PNG });
    const falso = await chamar(app.caminho, { acao: 'responder-saida', saidaId: sid, texto: 'TESTE', anexos: JSON.stringify([{ filename: 'pagina.jpg', contentType: 'image/jpeg', base64: Buffer.from('<html>oi</html>').toString('base64') }]) });
    confere('responder: arquivo que não é foto nem PDF é recusado (pelo conteúdo)', falso.ok === false && /não é foto nem PDF/.test(falso.mensagem), falso);
    const semTx = await chamar(app.caminho, { acao: 'responder-saida', saidaId: sid, texto: '  ', anexos: '[]' });
    confere('responder: sem texto é recusado', semTx.ok === false && /Escreva do que se trata/.test(semTx.mensagem), semTx);
    const seis = await chamar(app.caminho, { acao: 'responder-saida', saidaId: sid, texto: 'TESTE', anexos: JSON.stringify([1, 2, 3, 4, 5, 6].map((i) => umaFoto('f' + i + '.png'))) });
    confere('responder: mais de 5 anexos é recusado', seis.ok === false && /máximo 5/.test(seis.mensagem), seis);
    const comFoto = await chamar(app.caminho, { acao: 'responder-saida', saidaId: sid, texto: 'TESTE pagamento do ajudante', anexos: JSON.stringify([umaFoto('comprovante teste.png')]) });
    const linhaS = (await q(`select "Status", "Anexos" from "Extrato_Saidas" where id = $1`, [sid]))[0];
    if (comFoto.ok) {
      const a = linhaS.Anexos[0] || {};
      confere('responder com foto: guarda o anexo (pasta de anexos) e anota no extrato', linhaS.Status === 'respondida' && linhaS.Anexos.length === 1
        && a.type === 'image/png' && fs.existsSync('C:/Users/rediv/banco-solucoes/anexos/' + a.id) && /1 anexo/.test(comFoto.mensagem), { comFoto, linhaS });
    } else {
      // Airtable local ainda sem a tabela nova (o atalho "Servidor n8n" não foi reaberto): avisa e não salva nada.
      confere('responder com foto (Airtable local antes de reabrir o atalho): avisa e não salva nada', /nada foi salvo/.test(comFoto.mensagem) && linhaS.Status === 'pendente', { comFoto, linhaS });
      const soTexto = await chamar(app.caminho, { acao: 'responder-saida', saidaId: sid, texto: 'TESTE pagamento do ajudante', anexos: '[]' });
      confere('responder só com texto: anota no extrato e sai da fila', soTexto.ok === true && (await q(`select "Status" from "Extrato_Saidas" where id = $1`, [sid]))[0].Status === 'respondida', soTexto);
    }
    const obsS = (await q(`select "Texto" from "Extrato_Observacoes" where id = $1`, ['CNPJ 2:' + tidS]))[0];
    const paS2 = await chamar(app.caminho, { acao: 'painel' });
    confere('a resposta vira a observação do extrato e a saída some do "Precisa de você"', obsS && obsS.Texto === 'TESTE pagamento do ajudante' && !(paS2.saidas || []).some((x) => x.id === sid), obsS);

    // ---------- cancelar ----------
    const grupo2 = crypto.randomUUID();
    const cr3 = await chamar(app.caminho, { acao: 'criar', grupo: grupo2, clienteId: c1, origem: 'avulsa', servico: 'Avulso de teste', valor: '50', parcelas: '1', vencimentos: JSON.stringify([dia(10)]) });
    const ca = await chamar(app.caminho, { acao: 'cancelar', id: cr3.cobrancas[0].id });
    confere('cancelar pelo fluxo', ca.ok === true, ca);
    const erros = await t.errosDesde(inicio);
    confere('nenhuma execução com erro no n8n', !erros.length, erros);
  } catch (e) {
    t.confere('sem erro inesperado', false, e.message);
  } finally {
    try {
      // A taxa do boleto pago vira despesa (Taxas do Asaas): sai antes da conta de teste, senão fica órfã no Financeiro.
      await q(`delete from "Despesas" where "Servico_Ref" in (select id from "Recebimentos" where "Cliente_Ref" = any($1) or "Nota_Ref" = any($2) or "Asaas_Cobranca_Id" like 'pay_simflx%')`, [ids.clientes, ids.notas]);
      await q(`delete from "Recebimentos" where "Cliente_Ref" = any($1) or "Nota_Ref" = any($2) or "Asaas_Cobranca_Id" like 'pay_simflx%'`, [ids.clientes, ids.notas]);
      await q(`delete from "Despesas" where "Categoria" = 'Taxas do Asaas' and "Descricao" like 'Taxa do boleto · TESTE %' and "Criado_Em" >= $1`, [inicio]);
      const sobra = (await q(`select count(*)::int as n from "Despesas" where "Descricao" like 'Taxa do boleto · TESTE %'`))[0].n;
      confere('limpeza: nenhuma despesa de teste no Financeiro', sobra === 0, sobra);
      if (ids.notas.length) await q(`delete from "Notas_Fiscais" where id = any($1)`, [ids.notas]);
      if (ids.clientes.length) await q(`delete from "Entidades_Cadastradas" where id = any($1)`, [ids.clientes]);
      // Saída de teste: os arquivos dos anexos (se guardados), a linha e a observação.
      for (const s of await q(`select "Anexos" from "Extrato_Saidas" where "Transacao_Id" like 'ft_teste_saida_flx%'`)) {
        for (const a of s.Anexos || []) {
          if (!/^att[0-9a-f]{32}$/.test(String(a.id || ''))) continue;
          for (const f of [a.id, a.id + '.json']) { try { fs.unlinkSync('C:/Users/rediv/banco-solucoes/anexos/' + f); } catch (e) { /* não foi guardado */ } }
        }
      }
      await q(`delete from "Extrato_Saidas" where "Transacao_Id" like 'ft_teste_saida_flx%'`);
      await q(`delete from "Extrato_Observacoes" where "Transacao_Id" like 'ft_teste_saida_flx%'`);
      // Volta SÓ o que o teste mexe (30/11/2026): a trava e o "sinc" como estavam, e some o 'conta-teste:*'. O resto do
      // estado real não é regravado (antes apagava tudo e regravava o retrato antigo, por cima do que mudasse no meio).
      await db.query('begin');
      try {
        await q(`delete from "Cobranca_Estado" where id like 'conta-teste:%'`);
        for (const k of ['sinc', 'sinc:trava']) {
          const e = estadoAntes.find((x) => x.id === k);
          if (e) await q(`insert into "Cobranca_Estado" (id, "Valor") values ($1, $2) on conflict (id) do update set "Valor" = excluded."Valor"`, [k, JSON.stringify(e.Valor)]);
          else await q(`delete from "Cobranca_Estado" where id = $1`, [k]);
        }
        await db.query('commit');
      } catch (e) { await db.query('rollback'); throw e; }
      const estadoDepois = await q(`select id, "Valor" from "Cobranca_Estado"`);
      const mapaE = (l) => Object.fromEntries(l.map((x) => [x.id, JSON.stringify(x.Valor)]));
      const ea = mapaE(estadoAntes), ed = mapaE(estadoDepois);
      const mudou = Object.keys({ ...ea, ...ed }).filter((k) => ea[k] !== ed[k]);
      confere('limpeza: o estado real das cobranças ficou igual ao de antes', !mudou.length, mudou);
    } catch (e) { console.log('ERRO na limpeza do banco', e.message); }
    await db.end();
    await t.sairEApagarUsuarioDeTeste().catch(() => {});
    if (idSimulador) copias.push({ id: idSimulador });
    await t.apagarCopias(copias);
    t.placar && t.placar();
  }
})();
