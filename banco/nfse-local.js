// "NFS-e local": monta a DPS (o pedido de nota) e entrega ao banco/nfse-assinar.ps1, que assina com o
// certificado instalado no Windows e envia à Sefin Nacional. Os fluxos do n8n falam só com este serviço.
//
// O ambiente vem do "ambiente" em nfse-config.json: "restrita" (testes do governo, tpAmb 2, sem
// validade; é o padrão) ou "producao" (nota de verdade, tpAmb 1). Os dois têm layout próprio.
//
// Escuta só em 127.0.0.1 e exige o token do Airtable local (C:\Users\rediv\senha-banco.txt).
// Os CNPJs dos emissores ("CNPJ 1" e "CNPJ 2") ficam em C:\Users\rediv\nfse-config.json, fora do repositório.
// O pedido de emissão traz "emissor" (padrão "CNPJ 1"); o certificado A1 é escolhido pelo CNPJ dele.
// Uso: node banco/nfse-local.js

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn } = require('child_process');

const PORTA = Number(process.env.NFSE_PORTA) || 5691;
const LIMITE_CORPO = 256 * 1024;
const LIMITE_DESCRICAO = 1100; // regra do dono: acima disso o PDF da nota pode cortar o texto
const SCRIPT = path.join(__dirname, 'nfse-assinar.ps1');
const NS = 'http://www.sped.fazenda.gov.br/nfse';

const TOKEN = fs.readFileSync('C:/Users/rediv/senha-banco.txt', 'utf8').match(/^token do airtable local:\s*(\S+)/m)[1];
const CONFIG = JSON.parse(fs.readFileSync('C:/Users/rediv/nfse-config.json', 'utf8').replace(/^\uFEFF/, ''));
// NFSE_AMBIENTE força o ambiente (só os testes usam, para nunca emitir nota de verdade por engano);
// o atalho "Servidor n8n" não define, então vale o "ambiente" do nfse-config.json.
const AMBIENTE = process.env.NFSE_AMBIENTE || (CONFIG.ambiente === undefined ? 'restrita' : CONFIG.ambiente);
if (!['restrita', 'producao'].includes(AMBIENTE)) throw new Error('ambiente desconhecido em nfse-config.json');

// Os dois MEIs (fase 4, 13/11/2026): cada emissor tem CNPJ, série, telefone e e-mail próprios, com
// numeração própria. Config antiga, sem "emissores", vale só como "CNPJ 1".
const EMISSORES = CONFIG.emissores || { 'CNPJ 1': { cnpj: CONFIG.cnpj, serie: CONFIG.serie, fone: CONFIG.fone, email: CONFIG.email } };
for (const [nome, e] of Object.entries(EMISSORES)) {
  if (!/^\d{14}$/.test(String(e.cnpj || ''))) throw new Error(`emissor ${nome}: CNPJ inválido em nfse-config.json`);
  if (!/^\d{1,5}$/.test(String(e.serie || ''))) throw new Error(`emissor ${nome}: série inválida em nfse-config.json`);
}
const emissorDe = (nome) => EMISSORES[nome === undefined || nome === '' ? 'CNPJ 1' : nome];

const escapar = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const so = (v) => String(v == null ? '' : v).replace(/\D/g, '');

function cnpjValido(c) {
  if (!/^\d{14}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
  const dv = (n) => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(c[i]) * ((n - i - 1) % 8 + 2);
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(c[12]) && dv(13) === Number(c[13]);
}

function cpfValido(c) {
  if (!/^\d{11}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
  const dv = (n) => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(c[i]) * (n + 1 - i);
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

// Hora de Brasília. A Sefin recusa emissão no futuro; a folga cobre relógio um pouco adiantado.
function agoraBrasilia() {
  const d = new Date(Date.now() - 3 * 3600 * 1000 - 60 * 1000).toISOString();
  return { dhEmi: d.slice(0, 19) + '-03:00', dCompet: d.slice(0, 10) };
}

function enderecoXml(e) {
  return `<xLgr>${escapar(e.logradouro)}</xLgr><nro>${escapar(e.numero)}</nro>`
    + (e.complemento ? `<xCpl>${escapar(e.complemento)}</xCpl>` : '') + `<xBairro>${escapar(e.bairro)}</xBairro>`;
}

function conferirEndereco(e, nome, erros) {
  if (!e || !/^\d{8}$/.test(so(e.cep))) erros.push(`${nome}: CEP inválido`);
  if (!e || !String(e.logradouro || '').trim()) erros.push(`${nome}: falta a rua`);
  if (!e || !String(e.numero || '').trim()) erros.push(`${nome}: falta o número`);
  if (!e || !String(e.bairro || '').trim()) erros.push(`${nome}: falta o bairro`);
}

// Devolve a lista do que está faltando ou errado, em português, antes de gastar uma ida ao governo.
function conferirPedido(p) {
  const erros = [];
  if (!emissorDe(p.emissor)) erros.push('emissor desconhecido ou sem configuração neste servidor');
  if (!/^[1-9]\d{0,14}$/.test(String(p.numero == null ? '' : p.numero))) erros.push('número da DPS inválido');
  if (!String(p.descricao || '').trim()) erros.push('falta a descrição do serviço');
  if (String(p.descricao || '').length > LIMITE_DESCRICAO) erros.push(`descrição acima de ${LIMITE_DESCRICAO} caracteres`);
  if (!/^\d+\.\d{2}$/.test(String(p.valor || '')) || Number(p.valor) <= 0) erros.push('valor inválido (formato 123.45)');
  if (p.tomador) {
    if (p.tomador.cpf ? !cpfValido(so(p.tomador.cpf)) : !cnpjValido(so(p.tomador.cnpj))) erros.push(p.tomador.cpf ? 'tomador: CPF inválido' : 'tomador: CNPJ inválido');
    if (!String(p.tomador.nome || '').trim()) erros.push('tomador: falta o nome');
    conferirEndereco(p.tomador.endereco, 'tomador', erros);
    if (!/^\d{7}$/.test(so(p.tomador.endereco && p.tomador.endereco.municipioIbge))) erros.push('tomador: código do município inválido');
  }
  conferirEndereco(p.obra, 'obra', erros); // obrigatória no 070501
  return erros;
}

function idDaDps(numero, emissor) {
  const em = emissorDe(emissor);
  return 'DPS' + CONFIG.municipioIbge + '2' + em.cnpj + String(em.serie).padStart(5, '0') + String(numero).padStart(15, '0');
}

// ---------- Qual formato da DPS usar: a regra fica SÓ aqui (30/11/2026; formato 1.02 em 20/12/2026) ----------
// Formato 1.01 (NT 004) = o da produção de hoje, no endereço antigo. Não pede IBS/CBS.
// Formato 1.02 (NT 009, reforma tributária) = endereço NOVO na produção (sefin.nfse.gov.br/v2, no ar desde
//   08/12/2026) e o único aceito na Produção Restrita. Diferenças para a nossa nota:
//   - finNFSe (0 = nota regular) logo depois de tpEmit; cNBS ANTES da descrição do serviço;
//   - indDest logo depois do tomador e antes de <serv>. 0 = o destinatário é o próprio tomador (sempre o caso aqui);
//     com 0 o grupo <dest> NÃO pode ir (E0908);
//   - grupo IBSCBS no fim (ver comIbsCbs, abaixo). Vão só os códigos, sem valores: o MEI é dispensado de destacar
//     os valores (Res. CGSN 190/2026, art. 106, § 1º, V); o IBS e a CBS dele são fixos, no DAS.
// Elemento a mais, a menos ou fora de ordem dá E1235 (falha de esquema). Se o 1.02 for recusado assim, emitir() tenta
// uma vez o 1.01 (recusa não cria nota, não duplica). O contrário não: nota no 1.02 só sai depois da data liberada.
// A produção só passa para o 1.02 quando o nfse-config.json tiver "leiauteNovoProducaoDesde": "AAAA-MM-DD". O governo
// recomenda migrar até 01/01/2027; o endereço antigo segue no ar, sem data para desligar.
const LEIAUTE_NOVO_PRODUCAO_DESDE = CONFIG.leiauteNovoProducaoDesde;
function usaLeiauteNovo(ambiente, dia) {
  if (ambiente !== 'producao') return true; // Produção Restrita: só aceita o formato novo
  return typeof LEIAUTE_NOVO_PRODUCAO_DESDE === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(LEIAUTE_NOVO_PRODUCAO_DESDE) && dia >= LEIAUTE_NOVO_PRODUCAO_DESDE;
}
const versaoDoDia = () => (usaLeiauteNovo(AMBIENTE, agoraBrasilia().dCompet) ? '1.02' : '1.01');

// Códigos de IBS/CBS do serviço 07.05.01 com o NBS 1.0101.12.00, da tabela oficial do governo (Anexo VIII v1.02.00,
// 26/10/2026): 020201 = serviço prestado fisicamente sobre bem imóvel; 200046 = operações com bens imóveis.
// O CST são os 3 primeiros dígitos da classificação (E0959).
const IBSCBS = { cIndOp: '020201', cClassTrib: '200046' };
// Para MEI o grupo só é obrigatório a partir de 01/01/2027 (perguntas frequentes do governo, 15.1 e 15.4; a Produção
// Restrita aceitou sem ele em 20/12/2026). Antes disso não vai na produção: com o grupo o governo calcula a CBS como a
// de uma empresa comum e imprime na nota. Na Produção Restrita vai sempre, para o teste exercitar o grupo.
// ATENÇÃO antes de virar a produção: em 2027 o total da nota passa a ser vLiq + vCBS + vIBSTot (vTotNF). Só virar
// depois de conferir na Produção Restrita, com o Release 4 (Simples Nacional, previsto para 24/12/2026), que a nota
// do MEI sai com o total certo.
const IBSCBS_DESDE = '2027-01-01';
const comIbsCbs = (ambiente, dia) => ambiente !== 'producao' || dia >= IBSCBS_DESDE;

function montarDps(p, ambiente = AMBIENTE, leiauteNovo) {
  const producao = ambiente === 'producao';
  const em = emissorDe(p.emissor);
  const id = idDaDps(p.numero, p.emissor);
  const { dhEmi, dCompet } = agoraBrasilia();
  const novo = leiauteNovo === undefined ? usaLeiauteNovo(ambiente, dCompet) : leiauteNovo;
  const toma = p.tomador
    ? `<toma>${p.tomador.cpf ? `<CPF>${so(p.tomador.cpf)}</CPF>` : `<CNPJ>${so(p.tomador.cnpj)}</CNPJ>`}<xNome>${escapar(p.tomador.nome)}</xNome><end><endNac><cMun>${so(p.tomador.endereco.municipioIbge)}</cMun><CEP>${so(p.tomador.endereco.cep)}</CEP></endNac>${enderecoXml(p.tomador.endereco)}</end></toma>`
    : '';
  const contato = (em.fone ? `<fone>${escapar(em.fone)}</fone>` : '') + (em.email ? `<email>${escapar(em.email)}</email>` : '');
  const descricao = `<xDescServ>${escapar(p.descricao)}</xDescServ>`;
  const versao = novo ? '1.02' : '1.01';
  const ibsCbs = `<IBSCBS><cIndOp>${IBSCBS.cIndOp}</cIndOp><valores><trib><CST>${IBSCBS.cClassTrib.slice(0, 3)}</CST><cClassTrib>${IBSCBS.cClassTrib}</cClassTrib></trib></valores></IBSCBS>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?><DPS versao="${versao}" xmlns="${NS}"><infDPS Id="${id}">`
    + `<tpAmb>${producao ? 1 : 2}</tpAmb><dhEmi>${dhEmi}</dhEmi><verAplic>SolRapidas_1.0</verAplic><serie>${em.serie}</serie><nDPS>${p.numero}</nDPS>`
    + `<dCompet>${dCompet}</dCompet><tpEmit>1</tpEmit>${novo ? '<finNFSe>0</finNFSe>' : ''}<cLocEmi>${CONFIG.municipioIbge}</cLocEmi>`
    + `<prest><CNPJ>${em.cnpj}</CNPJ>${contato}<regTrib><opSimpNac>2</opSimpNac><regEspTrib>0</regEspTrib></regTrib></prest>${toma}${novo ? '<indDest>0</indDest>' : ''}`
    + `<serv><locPrest><cLocPrestacao>${CONFIG.municipioIbge}</cLocPrestacao></locPrest>`
    + `<cServ><cTribNac>070501</cTribNac>${novo ? `<cNBS>101011200</cNBS>${descricao}` : `${descricao}<cNBS>101011200</cNBS>`}</cServ>`
    + `<obra><end><CEP>${so(p.obra.cep)}</CEP>${enderecoXml(p.obra)}</end></obra></serv>`
    + `<valores><vServPrest><vServ>${p.valor}</vServ></vServPrest><trib><tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun><totTrib><indTotTrib>0</indTotTrib></totTrib></trib></valores>`
    + (novo && comIbsCbs(ambiente, dCompet) ? ibsCbs : '') + '</infDPS></DPS>';
  return { id, xml, versao };
}

// pedido.limite (ms, opcional): quanto o assinador espera pelo governo; o processo é encerrado logo depois disso.
function falarComSefin(pedido, emissor) {
  return new Promise((resolve) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT], { windowsHide: true });
    const saida = [];
    const relogio = setTimeout(() => ps.kill(), pedido.limite ? pedido.limite + 5000 : 90000);
    ps.stdout.on('data', (b) => saida.push(b));
    ps.stderr.on('data', () => {});
    ps.on('error', (e) => { clearTimeout(relogio); resolve({ falha: e.message }); });
    ps.on('close', () => {
      clearTimeout(relogio);
      try { resolve(JSON.parse(Buffer.concat(saida).toString('utf8'))); } catch (e) { resolve({ falha: 'sem resposta do assinador' }); }
    });
    ps.stdin.end(JSON.stringify({ cnpj: emissorDe(emissor).cnpj, ambiente: AMBIENTE, ...pedido }));
  });
}

const tag = (xml, nome) => (xml.match(new RegExp(`<${nome}>([^<]*)</${nome}>`)) || [])[1] || '';

const lerCorpo = (r) => { try { return JSON.parse(r.corpo) || {}; } catch (e) { return {}; } };
// O governo manda os erros ora em lista ("erros"), ora um só ("erro"), com maiúscula ou minúscula.
const errosDe = (j) => [].concat(j.erros || j.Erros || j.erro || j.Erro || [])
  .map((e) => ({ Codigo: e.Codigo || e.codigo, Descricao: e.Descricao || e.descricao, Complemento: e.Complemento || e.complemento }));
const falhaDeEsquema = (r) => !r.falha && r.status !== 201 && errosDe(lerCorpo(r)).some((e) => e.Codigo === 'E1235');

// ---------- Emissão que se resolve sozinha quando o governo não responde (17/12/2026) ----------
// Em 15/12/2026 o governo levou mais de 60 s para responder, a espera acabou e a tela ficou em "Não sei se a nota
// saiu" (o dono teve de conferir e emitir de novo). Agora, sem resposta clara, o próprio serviço confere no governo
// se a DPS virou nota e, se não virou, REENVIA A MESMA DPS (mesmo número e identificador). Isso não duplica: o
// governo recusa número repetido (E0014, visto nos testes), então no pior caso o reenvio é recusado e a consulta
// seguinte acha a nota do primeiro envio. Tudo cabe em PRAZO_EMISSAO, abaixo dos 100 s que o n8n espera por este
// serviço (e o túnel, pelo n8n). Se nem assim der para saber, a resposta continua "sem resposta", como antes.
const PRAZO_EMISSAO = 85000;
const LIMITE_ENVIO = 45000;   // 1º envio (antes eram 60 s)
const LIMITE_REENVIO = 25000;
const LIMITE_CONSULTA = 10000;
const PAUSA_CONSULTA = 3000;
const MAX_REENVIOS = 2;
const MAX_CONSULTAS_FALHAS = 3; // consulta que não chega ao governo três vezes seguidas: para (internet fora, certificado)
const RELOGIO = { agora: () => Date.now(), esperar: (ms) => new Promise((ok) => setTimeout(ok, ms)) };

// Nota pronta na resposta de um envio (201 com chave e XML); senão, null.
function notaDaResposta(r) {
  if (!r || r.falha || r.status !== 201) return null;
  const j = lerCorpo(r);
  if (!j.chaveAcesso || !j.nfseXmlGZipB64) return null;
  try {
    const nota = zlib.gunzipSync(Buffer.from(j.nfseXmlGZipB64, 'base64')).toString('utf8');
    return { chaveAcesso: j.chaveAcesso, ambiente: j.tipoAmbiente, numeroNota: tag(nota, 'nNFSe'), situacao: tag(nota, 'cStat'), nfseXml: nota, alertas: j.alertas || [] };
  } catch (e) { return null; }
}
// Sem resposta clara, a nota pode ter saído: o envio caiu/demorou, o governo deu erro do lado dele (5xx) ou disse
// que aceitou mas a nota não veio junto.
const respostaIncerta = (r) => Boolean(r.falha) || !(r.status >= 400 && r.status < 500) && !notaDaResposta(r);
const numeroRepetido = (r) => !r.falha && errosDe(lerCorpo(r)).some((e) => e.Codigo === 'E0014');

// "enviar" e "relogio" só são trocados nos testes, para simular o governo sem falar com ele.
async function emitir(p, enviar = falarComSefin, relogio = RELOGIO) {
  const erros = conferirPedido(p);
  if (erros.length) return { http: 400, ok: false, erros: erros.map((d) => ({ descricao: d })) };
  const inicio = relogio.agora();
  const resta = () => inicio + PRAZO_EMISSAO - relogio.agora();
  const dps = montarDps(p);
  const { id } = dps;
  // Cada formato tem o seu endereço no governo: a versão vai junto e o assinador escolhe.
  const mandar = (d, limite) => enviar({ metodo: 'POST', caminho: '/nfse', id, xml: d.xml, versao: d.versao, limite }, p.emissor);
  let enviado = dps;
  let r = await mandar(dps, LIMITE_ENVIO);
  if (falhaDeEsquema(r) && dps.versao === '1.02') {
    // Recusada pelo formato (nada foi criado): tenta uma vez o outro leiaute.
    const outro = montarDps(p, AMBIENTE, false);
    const r2 = await mandar(outro, Math.max(5000, Math.min(LIMITE_ENVIO, resta() - 40000)));
    if (!falhaDeEsquema(r2)) { r = r2; enviado = outro; } // os dois recusados pelo formato: vale o erro do primeiro
  }
  // Campos escolhidos um a um: a consulta devolve http 200, e quem chamou só reconhece nota emitida com 201.
  const emitida = (n, extra) => ({
    http: 201, ok: true, idDps: id, chaveAcesso: n.chaveAcesso, ambiente: n.ambiente || (AMBIENTE === 'producao' ? 1 : 2),
    numeroNota: n.numeroNota, situacao: n.situacao, nfseXml: n.nfseXml, alertas: n.alertas || [], ...extra,
  });
  const pronta = notaDaResposta(r);
  if (pronta) return emitida(pronta);
  if (respostaIncerta(r)) {
    const nota = await recuperar(id, p.emissor, enviado.versao, (limite) => mandar(enviado, limite), enviar, relogio, resta, r);
    if (nota.emitida) return emitida(nota.emitida, { recuperada: true });
    if (nota.recusa) r = nota.recusa;
    else {
      // Nem consultando deu para saber: quem chamou confere /dps/<id> depois, antes de tentar de novo.
      return { http: 502, ok: false, idDps: id, semResposta: true, erros: [{ descricao: motivoIncerto(r) }] };
    }
  }
  const lista = errosDe(lerCorpo(r));
  return {
    http: 422, ok: false, idDps: id, statusSefin: r.status,
    erros: lista.length ? lista.map((e) => ({ codigo: e.Codigo, descricao: e.Descricao, complemento: e.Complemento })) : [{ descricao: `resposta inesperada (HTTP ${r.status})` }],
  };
}

const motivoIncerto = (r) => r.falha || `o governo não confirmou (HTTP ${r.status})`;

// Confere e reenvia até saber o que aconteceu, dentro do prazo. Devolve { emitida } (a nota existe no governo),
// { recusa } (o governo diz que não tem a nota e recusou o reenvio por outro motivo) ou {} (não deu para saber).
async function recuperar(id, emissor, versao, reenviar, enviar, relogio, resta, primeira) {
  const registro = (texto) => console.log(new Date(relogio.agora()).toISOString(), `emissão sem resposta (${id.slice(-6)}):`, texto);
  registro(motivoIncerto(primeira));
  let reenvios = 0, falhasSeguidas = 0, recusa = null;
  while (resta() > PAUSA_CONSULTA + 5000) {
    await relogio.esperar(PAUSA_CONSULTA);
    // Consulta curta perto do fim do prazo (ela pode fazer duas chamadas: a DPS e a nota).
    const c = await consultarDps(id, emissor, enviar, Math.max(4000, Math.min(LIMITE_CONSULTA, Math.floor((resta() - 6000) / 2))), versao);
    if (c.existe && c.nfseXml) { registro('a nota existe no governo: resolvido sem intervenção'); return { emitida: c }; }
    if (c.existe) continue; // existe, mas a nota não veio junto: busca de novo
    if (!c.ok) {
      if (++falhasSeguidas >= MAX_CONSULTAS_FALHAS) break;
      continue;
    }
    falhasSeguidas = 0;
    if (recusa) { registro('o governo não tem a nota e recusou o reenvio'); return { recusa }; }
    if (reenvios >= MAX_REENVIOS || resta() < 30000) continue; // sem tempo para reenviar: só consulta (pode chegar atrasada)
    reenvios += 1;
    registro(`o governo ainda não tem a nota: reenviando a mesma DPS (${reenvios}ª vez)`);
    const r = await reenviar(Math.min(LIMITE_REENVIO, resta() - 15000));
    const n = notaDaResposta(r);
    if (n) { registro('reenvio aceito: resolvido sem intervenção'); return { emitida: n }; }
    // Recusa clara (que não seja "número repetido") vale só depois de uma consulta confirmar que não há nota.
    if (!respostaIncerta(r) && !numeroRepetido(r)) recusa = r;
  }
  registro('prazo esgotado sem confirmação: fica "sem resposta" para conferir depois');
  return {};
}

// O governo tem a nota desta DPS? "versao" = consultar só no endereço daquele formato (a emissão em andamento, que
// sabe para onde mandou). Sem ela, na produção, só responde "não existe" se NENHUM dos dois endereços tiver a nota:
// um "não existe" errado faria o dono emitir de novo. Cada ida espera até 25 s: três cabem nos 100 s do n8n.
async function consultarDps(id, emissor, enviar = falarComSefin, limite = 25000, versao) {
  if (versao || AMBIENTE !== 'producao') return consultarDpsEm(id, emissor, enviar, limite, versao || '1.02');
  const hoje = versaoDoDia();
  const r = await consultarDpsEm(id, emissor, enviar, limite, hoje);
  if (!r.ok || r.existe) return r;
  return consultarDpsEm(id, emissor, enviar, limite, hoje === '1.02' ? '1.01' : '1.02');
}

async function consultarDpsEm(id, emissor, enviar, limite, versao) {
  if (!/^DPS\d{42}$/.test(id)) return { http: 400, ok: false, erros: [{ descricao: 'identificador inválido' }] };
  if (!emissorDe(emissor)) return { http: 400, ok: false, erros: [{ descricao: 'emissor desconhecido' }] };
  // Só os 42 números, sem o "DPS": o endereço do 1.02 recusa com o prefixo (E2400); o antigo aceita dos dois jeitos.
  const r = await enviar({ metodo: 'GET', caminho: '/dps/' + id.slice(3), versao, limite }, emissor);
  if (r.falha) return { http: 502, ok: false, erros: [{ descricao: r.falha }] };
  let j = {};
  try { j = JSON.parse(r.corpo); } catch (e) { /* fica sem chave */ }
  if (r.status !== 200 && r.status !== 404) return { http: 502, ok: false, erros: [{ descricao: `resposta inesperada (HTTP ${r.status})` }] };
  const existe = r.status === 200 && Boolean(j.chaveAcesso);
  const resposta = { http: 200, ok: true, existe, chaveAcesso: j.chaveAcesso || '', statusSefin: r.status };
  if (!existe) return resposta;
  // A nota existe: traz número e XML para quem ficou sem resposta na hora de emitir.
  const n = await enviar({ metodo: 'GET', caminho: '/nfse/' + j.chaveAcesso, versao, limite }, emissor);
  try {
    const nota = zlib.gunzipSync(Buffer.from(JSON.parse(n.corpo).nfseXmlGZipB64, 'base64')).toString('utf8');
    return { ...resposta, numeroNota: tag(nota, 'nNFSe'), situacao: tag(nota, 'cStat'), nfseXml: nota };
  } catch (e) { return resposta; }
}

// ---------- Cancelamento (16/11/2026) ----------
// Evento e101101: "PRE" + chave(50) + tipo do evento(6) = Id de 59 caracteres (o 1.01 tirou o nPedRegEvento). Vai
// assinado, como a DPS, para POST /nfse/<chave>/eventos. No formato 1.02 só mudam a versão e o endereço; se o do dia
// for recusado pelo esquema (E1235), tenta uma vez o outro. Motivos do governo: 1 = erro na emissão, 2 = serviço não
// prestado, 9 = outros; a justificativa tem de 15 a 255 caracteres.
// 50 posições; a NT 009 (Release 3) passa a usar letras maiúsculas no código final da chave.
const CHAVE_ACESSO = /^[0-9A-Z]{50}$/;
const MOTIVOS_CANCELAMENTO = { 1: 'Erro na emissão', 2: 'Serviço não prestado', 9: 'Outros' };
const limparJustificativa = (v) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();

function conferirCancelamento(p) {
  const erros = [];
  const em = emissorDe(p.emissor);
  if (!em) erros.push('emissor desconhecido ou sem configuração neste servidor');
  const chave = String(p.chave || '');
  if (!CHAVE_ACESSO.test(chave)) erros.push('chave de acesso inválida');
  // A chave leva o CNPJ de quem emitiu (posições 10 a 23): nota de um CNPJ nunca é cancelada pelo certificado do outro.
  else if (em && chave.slice(9, 23) !== em.cnpj) erros.push('a chave não é deste emissor');
  if (!MOTIVOS_CANCELAMENTO[p.motivo]) erros.push('motivo inválido (1, 2 ou 9)');
  const j = limparJustificativa(p.justificativa);
  if (j.length < 15 || j.length > 255) erros.push('a justificativa precisa ter de 15 a 255 caracteres');
  return erros;
}

function montarCancelamento(p, ambiente = AMBIENTE, versao = usaLeiauteNovo(ambiente, agoraBrasilia().dCompet) ? '1.02' : '1.01') {
  const em = emissorDe(p.emissor);
  const id = 'PRE' + p.chave + '101101';
  const xml = `<?xml version="1.0" encoding="UTF-8"?><pedRegEvento versao="${versao}" xmlns="${NS}"><infPedReg Id="${id}">`
    + `<tpAmb>${ambiente === 'producao' ? 1 : 2}</tpAmb><verAplic>SolRapidas_1.0</verAplic><dhEvento>${agoraBrasilia().dhEmi}</dhEvento>`
    + `<CNPJAutor>${em.cnpj}</CNPJAutor><chNFSe>${p.chave}</chNFSe>`
    + `<e101101><xDesc>Cancelamento de NFS-e</xDesc><cMotivo>${Number(p.motivo)}</cMotivo><xMotivo>${escapar(limparJustificativa(p.justificativa))}</xMotivo></e101101>`
    + '</infPedReg></pedRegEvento>';
  return { id, xml, versao };
}

async function cancelar(p, enviar = falarComSefin) {
  const erros = conferirCancelamento(p);
  if (erros.length) return { http: 400, ok: false, erros: erros.map((d) => ({ descricao: d })) };
  const mandar = ({ id, xml, versao }, limite) => enviar({ metodo: 'POST', caminho: `/nfse/${p.chave}/eventos`, id, xml, versao, limite }, p.emissor);
  const pedido = montarCancelamento(p);
  let r = await mandar(pedido, 45000);
  if (falhaDeEsquema(r)) {
    const r2 = await mandar(montarCancelamento(p, AMBIENTE, pedido.versao === '1.02' ? '1.01' : '1.02'), 40000);
    if (!falhaDeEsquema(r2)) r = r2;
  }
  // Sem resposta o cancelamento pode ter sido registrado: quem chamou confere no portal antes de tentar de novo.
  if (r.falha) return { http: 502, ok: false, semResposta: true, erros: [{ descricao: r.falha }] };
  let j = {};
  try { j = JSON.parse(r.corpo); } catch (e) { /* resposta fora do padrão: cai no erro abaixo */ }
  if (r.status === 201 || r.status === 200) {
    let evento = '';
    try { evento = j.eventoXmlGZipB64 ? zlib.gunzipSync(Buffer.from(j.eventoXmlGZipB64, 'base64')).toString('utf8') : ''; } catch (e) { /* fica sem o XML */ }
    return { http: 201, ok: true, eventoXml: evento, dataHora: j.dataHoraProcessamento || '' };
  }
  const lista = [].concat(j.erros || j.Erros || j.erro || j.Erro || []);
  return {
    http: 422, ok: false, statusSefin: r.status,
    erros: lista.length ? lista.map((e) => ({ codigo: e.Codigo || e.codigo, descricao: e.Descricao || e.descricao || JSON.stringify(e).slice(0, 300), complemento: e.Complemento || e.complemento }))
      : [{ descricao: `resposta inesperada (HTTP ${r.status})${r.corpo ? ': ' + String(r.corpo).slice(0, 300) : ''}` }],
  };
}

// ---------- Faturamento do ano: o medidor do limite do MEI (16/11/2026) ----------
// Soma as notas de cada CNPJ direto no Ambiente de Dados Nacional (ADN), que tem TODAS as notas do CNPJ: as
// emitidas por este sistema e as feitas no portal. É só leitura (GET), com o mesmo certificado da emissão.
// O ADN entrega os documentos em fila, numerados (NSU), 50 por vez: nota emitida e evento (cancelamento) são
// documentos separados. Para não reler a fila inteira a cada vez, o que já foi lido fica guardado em
// C:\Users\rediv\banco-solucoes\nfse-faturamento (um arquivo por CNPJ e ambiente, fora do repositório): cada
// leitura continua do último número visto. Quem pede "/faturamento" recebe o que está guardado se a última
// leitura tem menos de meia hora (ou pede "atualizar=1" para ler de novo agora).
// O limite anual de cada emissor vem de "limiteAnual" no nfse-config.json (MEI aberto no meio do ano tem limite
// proporcional); sem isso vale o limite cheio do MEI.
const PASTA_FATURAMENTO = process.env.NFSE_PASTA_FATURAMENTO || 'C:/Users/rediv/banco-solucoes/nfse-faturamento';
const LIMITE_MEI = 81000;
const FAT_VALIDADE_MS = 30 * 60 * 1000;
const FAT_MAX_PAGINAS = 60; // 3.000 documentos por leitura: sobra para anos de notas de um MEI
const FAT_CANCELAMENTOS = /<e(101101|105102|105104|305101)>/; // cancelamento, por substituição, por análise fiscal, de ofício
const fatEmCurso = {}; // emissor -> leitura em andamento (uma por vez; quem chega junto espera a mesma)

const fatArquivo = (emissor) => path.join(PASTA_FATURAMENTO, `${emissorDe(emissor).cnpj}-${AMBIENTE}.json`);

function fatLer(emissor) {
  try {
    const d = JSON.parse(fs.readFileSync(fatArquivo(emissor), 'utf8'));
    if (d && typeof d.notas === 'object' && typeof d.canceladas === 'object') return d;
  } catch (e) { /* ainda não existe (ou veio quebrado): começa do zero */ }
  return { ultimoNsu: 0, notas: {}, canceladas: {}, sincronizadoEm: '' };
}

// Grava num arquivo ao lado e troca de uma vez: queda de luz no meio não deixa o arquivo pela metade.
function fatGravar(emissor, dados) {
  fs.mkdirSync(PASTA_FATURAMENTO, { recursive: true });
  const arq = fatArquivo(emissor);
  fs.writeFileSync(arq + '.novo', JSON.stringify(dados));
  fs.renameSync(arq + '.novo', arq);
}

// Um documento da fila: nota emitida pelo próprio CNPJ entra em "notas" (data de emissão e valor do serviço);
// evento de cancelamento marca a chave em "canceladas". Nota recebida de outro emissor e os outros eventos não contam.
function fatProcessar(dados, doc, cnpj) {
  let xml = '';
  try { xml = zlib.gunzipSync(Buffer.from(String(doc.ArquivoXml || ''), 'base64')).toString('utf8'); } catch (e) { return; }
  if (FAT_CANCELAMENTOS.test(xml)) {
    const chave = (xml.match(/<chNFSe>([0-9A-Z]{50})<\/chNFSe>/) || [])[1];
    if (chave) dados.canceladas[chave] = true;
    return;
  }
  if (!/<infNFSe[\s>]/.test(xml)) return;
  if ((xml.match(/<emit>\s*<CNPJ>(\d{14})<\/CNPJ>/) || [])[1] !== cnpj) return;
  const chave = CHAVE_ACESSO.test(String(doc.ChaveAcesso || '')) ? String(doc.ChaveAcesso) : (xml.match(/<infNFSe[^>]*Id="NFS([0-9A-Z]{50})"/) || [])[1];
  const emissao = tag(xml, 'dhEmi').slice(0, 10);
  const valor = Number(tag(xml, 'vServ'));
  if (!chave || !/^\d{4}-\d{2}-\d{2}$/.test(emissao) || !isFinite(valor)) return;
  dados.notas[chave] = { e: emissao, v: valor };
}

async function fatSincronizar(emissor) {
  const cnpj = emissorDe(emissor).cnpj;
  const dados = fatLer(emissor);
  let nsu = Number(dados.ultimoNsu) || 0;
  for (let pagina = 0; pagina < FAT_MAX_PAGINAS; pagina++) {
    const r = await falarComSefin({ servico: 'adn', metodo: 'GET', caminho: '/contribuintes/DFe/' + (nsu + 1) }, emissor);
    if (r.falha) throw new Error(r.falha);
    let j = {};
    try { j = JSON.parse(r.corpo); } catch (e) { /* cai no erro abaixo */ }
    const lote = Array.isArray(j.LoteDFe) ? j.LoteDFe : [];
    // Fim da fila: o ADN responde 404 "nenhum documento localizado" (é o normal, não um erro).
    if (r.status === 404 || (r.status === 200 && !lote.length)) break;
    if (r.status !== 200) throw new Error(`resposta inesperada do ADN (HTTP ${r.status})`);
    let maior = nsu;
    for (const doc of lote) {
      maior = Math.max(maior, Number(doc.NSU) || 0);
      fatProcessar(dados, doc, cnpj);
    }
    if (maior <= nsu) break; // a fila não andou: para, em vez de pedir o mesmo trecho para sempre
    nsu = maior;
    dados.ultimoNsu = nsu;
    fatGravar(emissor, dados); // cada trecho lido já fica guardado: uma falha adiante não perde o que veio
    await new Promise((ok) => setTimeout(ok, 400)); // sem pressa: o serviço do governo é compartilhado
  }
  dados.sincronizadoEm = new Date().toISOString();
  fatGravar(emissor, dados);
  return dados;
}

const centavos = (v) => Math.round(v * 100) / 100;

function fatResumo(dados, ano) {
  const porMes = Array(12).fill(0);
  const notasPorMes = Array(12).fill(0);
  let total = 0, notas = 0, canceladas = 0, totalCanceladas = 0;
  for (const [chave, n] of Object.entries(dados.notas)) {
    if (String(n.e).slice(0, 4) !== ano) continue;
    if (dados.canceladas[chave]) { canceladas++; totalCanceladas += n.v; continue; }
    const mes = Number(String(n.e).slice(5, 7)) - 1;
    porMes[mes] += n.v;
    notasPorMes[mes]++;
    total += n.v;
    notas++;
  }
  return { total: centavos(total), notas, canceladas, totalCanceladas: centavos(totalCanceladas), porMes: porMes.map(centavos), notasPorMes };
}

async function faturamento(parametros) {
  const anoPedido = parametros.get('ano') || '';
  const ano = /^20\d{2}$/.test(anoPedido) ? anoPedido : new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 4);
  const atualizar = parametros.get('atualizar') === '1';
  const emissores = {};
  for (const nome of Object.keys(EMISSORES)) {
    let dados = fatLer(nome);
    let erro = '';
    const vencido = !dados.sincronizadoEm || Date.now() - new Date(dados.sincronizadoEm).getTime() > FAT_VALIDADE_MS;
    if (atualizar || vencido) {
      try {
        if (!fatEmCurso[nome]) fatEmCurso[nome] = fatSincronizar(nome).finally(() => { delete fatEmCurso[nome]; });
        dados = await fatEmCurso[nome];
      } catch (e) {
        // O governo fora do ar não apaga o que já se sabe: responde o guardado e diz que não conseguiu atualizar.
        erro = String((e && e.message) || e).slice(0, 300);
        dados = fatLer(nome);
      }
    }
    const limite = Number(emissorDe(nome).limiteAnual) > 0 ? Number(emissorDe(nome).limiteAnual) : LIMITE_MEI;
    emissores[nome] = { ...fatResumo(dados, ano), limite, sincronizadoEm: dados.sincronizadoEm || '', erro };
  }
  return { http: 200, ok: true, ano: Number(ano), ambiente: AMBIENTE, emissores };
}

function autorizado(req) {
  const recebido = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  const esperado = Buffer.from(TOKEN);
  return recebido.length === esperado.length && crypto.timingSafeEqual(recebido, esperado);
}

function responder(res, obj) {
  const { http: status = 200, ...resto } = obj;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(resto));
}

// Erro que ninguém previu ao atender um pedido: responde "erro" (se ainda der) e o serviço continua de pé.
function falhou(res, e) {
  console.error(new Date().toISOString(), 'ERRO ao atender pedido:', e && (e.stack || e));
  if (res.headersSent) return res.destroy();
  return responder(res, { http: 500, ok: false, erros: [{ descricao: 'erro no serviço de notas' }] });
}

const servidor = http.createServer((req, res) => {
  let url;
  // Endereço fora do padrão (ex.: "//"): antes isto derrubava o serviço inteiro.
  try { url = new URL(req.url, 'http://127.0.0.1'); } catch (e) { return responder(res, { http: 400, ok: false, erros: [{ descricao: 'endereço inválido' }] }); }
  if (req.method === 'GET' && url.pathname === '/saude') {
    // "cancela" e "faturamento": o que este serviço já sabe fazer (16/11/2026); o fluxo só oferece o cancelamento
    // e o medidor do MEI quando ele diz que sim (serviço antigo, ainda não reaberto pelo atalho, não diz).
    return responder(res, { ok: true, ambiente: AMBIENTE, serie: Number(emissorDe('CNPJ 1').serie), cancela: true, faturamento: true,
      emissores: Object.fromEntries(Object.entries(EMISSORES).map(([nome, e]) => [nome, { serie: Number(e.serie) }])) });
  }
  if (!autorizado(req)) return responder(res, { http: 401, ok: false, erros: [{ descricao: 'não autorizado' }] });
  if (req.method === 'GET' && url.pathname === '/faturamento') return faturamento(url.searchParams).then((r) => responder(res, r)).catch((e) => falhou(res, e));
  const dps = url.pathname.match(/^\/dps\/([A-Za-z0-9]+)$/);
  const emissorPedido = url.searchParams.get('emissor') || 'CNPJ 1';
  if (req.method === 'GET' && dps) return consultarDps(dps[1], emissorPedido).then((r) => responder(res, r)).catch((e) => falhou(res, e));
  // Pelo número: quem ficou sem resposta na hora de emitir não chegou a receber o identificador.
  const porNumero = url.pathname.match(/^\/dps-numero\/([1-9]\d{0,14})$/);
  if (req.method === 'GET' && porNumero) {
    if (!emissorDe(emissorPedido)) return responder(res, { http: 400, ok: false, erros: [{ descricao: 'emissor desconhecido' }] });
    return consultarDps(idDaDps(porNumero[1], emissorPedido), emissorPedido).then((r) => responder(res, r)).catch((e) => falhou(res, e));
  }
  const acoesPost = { '/emitir': emitir, '/cancelar': cancelar };
  if (req.method !== 'POST' || !acoesPost[url.pathname]) return responder(res, { http: 404, ok: false, erros: [{ descricao: 'rota inexistente' }] });
  const partes = [];
  let tamanho = 0;
  req.on('data', (b) => { tamanho += b.length; if (tamanho <= LIMITE_CORPO) partes.push(b); });
  req.on('end', () => {
    let pedido;
    try {
      if (tamanho > LIMITE_CORPO) throw new Error('grande');
      pedido = JSON.parse(Buffer.concat(partes).toString('utf8'));
    } catch (e) { return responder(res, { http: 400, ok: false, erros: [{ descricao: 'pedido inválido' }] }); }
    return acoesPost[url.pathname](pedido).then((r) => responder(res, r)).catch((e) => {
      console.error(new Date().toISOString(), 'ERRO em ' + url.pathname + ':', e && (e.stack || e));
      if (res.headersSent) return res.destroy();
      // Mesma resposta de antes (500 com o motivo): quem chamou consulta a DPS antes de tentar de novo.
      return responder(res, { http: 500, ok: false, erros: [{ descricao: e.message }] });
    });
  });
  return undefined;
});

if (require.main === module) {
  // Rede de segurança (auditoria de 13/11/2026), só quando roda como serviço (os testes carregam este arquivo
  // como módulo e não devem herdar isto): erro solto fica no arquivo de erros e o serviço continua atendendo.
  process.on('uncaughtException', (e) => console.error(new Date().toISOString(), 'ERRO NÃO PREVISTO (segue ligado):', e && e.stack));
  process.on('unhandledRejection', (e) => console.error(new Date().toISOString(), 'ERRO NÃO PREVISTO em promessa (segue ligado):', e && (e.stack || e)));
  // Mesmo motivo do Airtable local: quem fecha a conexão reaproveitada é sempre o n8n, nunca este serviço.
  servidor.keepAliveTimeout = 65000;
  servidor.headersTimeout = 70000;
  servidor.on('error', (e) => {
    console.error(new Date().toISOString(), 'erro no servidor (porta ' + PORTA + '):', e && e.message);
    if (!servidor.listening) process.exit(1);
  });
  servidor.listen(PORTA, '127.0.0.1', () => console.log(new Date().toISOString(), `NFS-e local ouvindo em http://127.0.0.1:${PORTA} (ambiente: ${AMBIENTE})`));
}
module.exports = { emitir, cancelar, consultarDps, comIbsCbs, montarDps, usaLeiauteNovo, conferirPedido, montarCancelamento, conferirCancelamento, fatProcessar, fatResumo };
