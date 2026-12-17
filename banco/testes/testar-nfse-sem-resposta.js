// NFS-e: o que o serviço faz quando o governo não responde (17/12/2026).
// Tudo com um governo SIMULADO e um relógio de mentira: nada sai do PC, nenhuma nota é emitida (nem de teste).
// Confere que o serviço resolve sozinho (conferindo e reenviando a MESMA DPS), que nunca manda outro número, que
// cabe no prazo e que, quando não dá para saber, continua respondendo "sem resposta".
// Uso: node banco/testes/testar-nfse-sem-resposta.js
process.env.NFSE_AMBIENTE = 'restrita'; // trava extra: mesmo se algo escapasse da simulação, nunca seria produção
const zlib = require('zlib');
const { emitir } = require('../nfse-local.js');

let ok = 0;
let falhas = 0;
const confere = (nome, cond, extra) => {
  if (cond) { ok++; console.log('ok   ', nome); } else { falhas++; console.log('FALHA', nome, extra === undefined ? '' : JSON.stringify(extra).slice(0, 600)); }
};

const END = { cep: '89201000', logradouro: 'Rua de Teste', numero: '1', bairro: 'Centro' };
const PEDIDO = {
  numero: 777, descricao: 'TESTE SIMULADO. Valor total = R$ 1,00.', valor: '1.00',
  tomador: { cnpj: '11222333000181', nome: 'CLIENTE FICTICIO', endereco: { ...END, municipioIbge: '4209102' } }, obra: END,
};
const CHAVE = '4'.repeat(50);
const notaGz = zlib.gzipSync(Buffer.from(`<NFSe><infNFSe><nNFSe>77</nNFSe><cStat>107</cStat></infNFSe></NFSe>`, 'utf8')).toString('base64');
const aceito = () => ({ status: 201, corpo: JSON.stringify({ chaveAcesso: CHAVE, nfseXmlGZipB64: notaGz, tipoAmbiente: 2 }) });
const recusado = (codigo) => ({ status: 400, corpo: JSON.stringify({ erros: [{ Codigo: codigo, Descricao: 'recusa ' + codigo }] }) });
const naoTem = () => ({ status: 404, corpo: JSON.stringify({ erro: { codigo: 'E2404' } }) });
const temDps = () => ({ status: 200, corpo: JSON.stringify({ chaveAcesso: CHAVE }) });
const notaCompleta = () => ({ status: 200, corpo: JSON.stringify({ nfseXmlGZipB64: notaGz }) });
const caiu = () => ({ falha: 'O tempo limite da operação foi atingido' });

// Governo de mentira: "roteiro" responde cada chamada; cada chamada gasta tempo no relógio falso.
// Sem roteiro para a chamada: falha (assim um caminho não previsto aparece no teste).
function simular(roteiro) {
  let agora = 1_000_000;
  const chamadas = [];
  const relogio = { agora: () => agora, esperar: async (ms) => { agora += ms; } };
  const enviar = async (pedido) => {
    const tipo = pedido.metodo === 'POST' ? 'envio' : pedido.caminho.startsWith('/dps/') ? 'consulta' : 'nota';
    const n = chamadas.filter((c) => c.tipo === tipo).length;
    const passo = (roteiro[tipo] || [])[n] || { r: { falha: 'sem roteiro' }, ms: 1000 };
    chamadas.push({ tipo, id: pedido.id || pedido.caminho, xml: pedido.xml, limite: pedido.limite });
    // Demorou mais que o limite: o assinador desiste (como o PowerShell faz) e conta só o limite + a folga.
    const gasto = Math.min(passo.ms, (pedido.limite || 60000) + 5000);
    agora += gasto;
    return passo.ms > (pedido.limite || 60000) ? caiu() : passo.r;
  };
  return { enviar, relogio, chamadas, gasto: () => agora - 1_000_000 };
}
const rodar = async (roteiro) => {
  const s = simular(roteiro);
  const r = await emitir(PEDIDO, s.enviar, s.relogio);
  return { r, ...s };
};
// Regras que valem em todo cenário.
const sempre = (nome, x) => {
  const envios = x.chamadas.filter((c) => c.tipo === 'envio');
  confere(`${nome}: todo envio usa o MESMO identificador de DPS`, envios.every((c) => c.id === envios[0].id), envios.map((c) => c.id));
  confere(`${nome}: dentro do prazo (o n8n espera 100 s): ${Math.round(x.gasto() / 1000)} s`, x.gasto() <= 95000, x.gasto());
  confere(`${nome}: no máximo 3 envios`, envios.length <= 3, envios.length);
  confere(`${nome}: toda chamada tem limite de espera de até 60 s`, x.chamadas.every((c) => c.limite > 0 && c.limite <= 60000), x.chamadas.map((c) => c.limite));
};
const emitida = (r) => r.http === 201 && r.ok === true && r.chaveAcesso === CHAVE && r.numeroNota === '77' && r.situacao === '107' && /<nNFSe>77/.test(r.nfseXml);

(async () => {
  const resposta = (x, ms = 1500) => ({ r: x, ms });

  let x = await rodar({ envio: [resposta(aceito())] });
  confere('normal: emitida de primeira, sem consultar', emitida(x.r) && !x.r.recuperada && x.chamadas.length === 1, x.r);
  sempre('normal', x);

  // O caso de 15/12/2026: o governo demora mais que a espera, mas a nota sai.
  x = await rodar({ envio: [resposta(aceito(), 70000)], consulta: [resposta(temDps())], nota: [resposta(notaCompleta())] });
  confere('governo lento (caso de 15/12): a consulta acha a nota e responde EMITIDA (201)', emitida(x.r) && x.r.recuperada === true, x.r);
  confere('governo lento: não reenviou (a nota já existia)', x.chamadas.filter((c) => c.tipo === 'envio').length === 1);
  confere('governo lento: primeiro envio espera 45 s', x.chamadas[0].limite === 45000, x.chamadas[0].limite);
  sempre('governo lento', x);

  x = await rodar({ envio: [resposta(caiu()), resposta(aceito())], consulta: [resposta(naoTem())] });
  confere('caiu e a nota não existe: reenvia a mesma DPS e emite', emitida(x.r) && x.r.recuperada === true, x.r);
  const env = x.chamadas.filter((c) => c.tipo === 'envio');
  confere('reenvio: o XML é exatamente o mesmo', env.length === 2 && env[0].xml === env[1].xml);
  sempre('reenvio', x);

  // O primeiro envio chegou atrasado: o reenvio é recusado por número repetido e a consulta seguinte acha a nota.
  x = await rodar({ envio: [resposta(caiu()), resposta(recusado('E0014'))], consulta: [resposta(naoTem()), resposta(temDps())], nota: [resposta(notaCompleta())] });
  confere('reenvio recusado por número repetido (E0014): acha a nota do 1º envio, sem nota em dobro', emitida(x.r) && x.r.recuperada === true, x.r);
  sempre('E0014', x);

  x = await rodar({ envio: [resposta(caiu()), resposta(recusado('E0303'))], consulta: [resposta(naoTem()), resposta(naoTem())] });
  confere('reenvio recusado por outro motivo e a nota não existe: devolve a RECUSA (422)', x.r.http === 422 && !x.r.ok && x.r.erros[0].codigo === 'E0303' && !x.r.semResposta, x.r);
  sempre('recusa no reenvio', x);

  x = await rodar({ envio: [resposta(caiu()), resposta(recusado('E0303'))], consulta: [resposta(naoTem()), resposta(temDps())], nota: [resposta(notaCompleta())] });
  confere('reenvio recusado mas a consulta acha a nota: vale a NOTA (a recusa só vale depois de conferir)', emitida(x.r), x.r);
  sempre('recusa e nota', x);

  // Governo fora do ar o tempo todo: não dá para saber; continua "sem resposta" (o dono confere depois).
  const fora = { r: caiu(), ms: 999999 };
  x = await rodar({ envio: [fora, fora, fora], consulta: Array(20).fill(fora), nota: Array(20).fill(fora) });
  confere('governo fora do ar: continua "sem resposta" (502), nunca "recusada"', x.r.http === 502 && x.r.semResposta === true, x.r);
  sempre('governo fora', x);

  // Consulta sempre respondendo "não tem" e envios sem resposta: reenvia no máximo 2 vezes e para no prazo.
  x = await rodar({ envio: [fora, fora, fora], consulta: Array(20).fill(resposta(naoTem())) });
  confere('envios sem resposta e governo diz que não tem: "sem resposta" (pode chegar atrasada)', x.r.http === 502 && x.r.semResposta === true, x.r);
  sempre('sem confirmação', x);

  // Falha local (ex.: certificado vencido): nada chega ao governo; desiste rápido.
  const local = { r: { falha: 'certificado da empresa nao encontrado ou vencido' }, ms: 800 };
  x = await rodar({ envio: [local], consulta: [local, local, local, local] });
  confere('falha local (certificado): "sem resposta" com o motivo, em poucos segundos', x.r.semResposta === true && /certificado/.test(x.r.erros[0].descricao) && x.gasto() < 20000, { r: x.r, gasto: x.gasto() });
  confere('falha local: no máximo 3 consultas', x.chamadas.filter((c) => c.tipo === 'consulta').length <= 3, x.chamadas.length);
  sempre('falha local', x);

  // Erro do lado do governo (503): antes virava "recusada" e o dono podia emitir outra; agora é conferido.
  x = await rodar({ envio: [resposta({ status: 503, corpo: 'Service Unavailable' })], consulta: [resposta(temDps())], nota: [resposta(notaCompleta())] });
  confere('HTTP 503 no envio: confere e acha a nota (não marca recusada)', emitida(x.r) && x.r.recuperada === true, x.r);
  sempre('503', x);
  x = await rodar({ envio: [resposta({ status: 504, corpo: '' }), resposta(aceito())], consulta: [resposta(naoTem())] });
  confere('HTTP 504 e a nota não existe: reenvia a mesma DPS e emite', emitida(x.r), x.r);
  sempre('504', x);

  x = await rodar({ envio: [resposta({ status: 201, corpo: JSON.stringify({ chaveAcesso: CHAVE }) })], consulta: [resposta(temDps())], nota: [resposta(notaCompleta())] });
  confere('aceite sem a nota junto: busca a nota pela consulta', emitida(x.r), x.r);
  sempre('aceite incompleto', x);

  x = await rodar({ envio: [resposta(caiu())], consulta: [resposta(temDps()), resposta(temDps())], nota: [resposta({ falha: 'caiu' }), resposta(notaCompleta())] });
  confere('a nota existe mas o XML não veio na 1ª consulta: busca de novo', emitida(x.r), x.r);
  sempre('XML na 2ª', x);

  // Recusa clara no primeiro envio: igual a antes (nada é conferido nem reenviado).
  x = await rodar({ envio: [resposta(recusado('E0303'))] });
  confere('recusa no primeiro envio: 422 na hora, sem consultar', x.r.http === 422 && x.r.erros[0].codigo === 'E0303' && x.chamadas.length === 1, x.r);
  x = await rodar({ envio: [resposta(recusado('E0014'))] });
  confere('número repetido no PRIMEIRO envio continua recusa (é outra nota com esse número)', x.r.http === 422 && x.r.erros[0].codigo === 'E0014' && x.chamadas.length === 1, x.r);

  // Troca de formato (já existia): E1235 no primeiro, o outro formato passa.
  x = await rodar({ envio: [resposta(recusado('E1235')), resposta(aceito())] });
  const e2 = x.chamadas.filter((c) => c.tipo === 'envio');
  confere('formato recusado (E1235): tenta o outro formato, mesmo identificador', emitida(x.r) && e2.length === 2 && e2[0].xml !== e2[1].xml && e2[0].id === e2[1].id, x.r);
  x = await rodar({ envio: [resposta(recusado('E1235')), resposta(caiu()), resposta(aceito())], consulta: [resposta(naoTem())] });
  const e3 = x.chamadas.filter((c) => c.tipo === 'envio');
  confere('outro formato sem resposta: o reenvio usa o formato do 2º envio', emitida(x.r) && e3.length === 3 && e3[2].xml === e3[1].xml && e3[2].xml !== e3[0].xml, e3.map((c) => c.xml.length));
  sempre('formato', x);

  console.log(`\n${ok} ok, ${falhas} falha(s).`);
  process.exitCode = falhas ? 1 : 0;
})().catch((e) => { console.error('ERRO', e); process.exitCode = 1; });
