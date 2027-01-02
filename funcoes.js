// Funções que mexem em vários registros de uma vez. Sem tela aqui, para poder testar sozinho.
(() => {
"use strict";
const novo = () => Nucleo.novoId();
const iso = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const deIso = s => { const [a, m, d] = s.split("-").map(Number); return new Date(a, m - 1, d); };
const somaDias = (s, n) => { const d = deIso(s); d.setDate(d.getDate() + n); return iso(d); };
const vivos = (db, lista) => db.listar("cartao", c => c.lista === lista && !c.arquivado);
// cartão espelhado: um registro que só guarda onde aparece; o conteúdo é o do original
const alvo = (db, id) => { const c = db.ler("cartao", id); return c && c.espelho ? c.espelho : id; };
function espelhar(db, id, lista) {
  const o = alvo(db, id), l = db.ler("lista", lista), c = db.ler("cartao", o), n = novo(), d = vivos(db, lista);
  if (!c || !l || c.lista === lista || d.some(k => k.espelho === o)) return null;
  db.posicionar("cartao", n, d, d.length, { espelho: o, titulo: c.titulo, lista, quadro: l.quadro, criado: Date.now() }); return n;
}
const separador = c => /^-{3,}/.test(c.titulo || "");
const campos = (o, fora) => Object.fromEntries(Object.entries(o).filter(([k, v]) => k !== "id" && !fora.includes(k) && v !== null));

function copiarCartao(db, id, extra = {}, ordem) {
  const c = db.ler("cartao", id), n = novo(), mapa = {};
  const f = { ...campos(c, ["arquivado", "apagado", "modelo", "pai", "etapa", "np", "veio", "maq", "cancelado", "excluido", "pedido", "junto", ...Object.keys(c).filter(k => k.startsWith("d_"))]), ...extra };
  if (ordem !== undefined) f.ordem = ordem;
  db.gravar("cartao", n, f);
  for (const k of db.listar("checklist", x => x.cartao === id)) db.gravar("checklist", mapa[k.id] = novo(), { ...campos(k, []), cartao: n });
  for (const i of db.listar("item", x => x.cartao === id)) db.gravar("item", novo(), { ...campos(i, []), cartao: n, ...(i.checklist ? { checklist: mapa[i.checklist] || null } : {}) });
  for (const a of db.listar("anexo", x => x.cartao === id)) db.gravar("anexo", novo(), { ...campos(a, []), cartao: n });
  return n;
}
function copiarLista(db, id, extra = {}, comCartoes = true) {
  const l = db.ler("lista", id), n = novo(), q = extra.quadro || l.quadro;
  db.gravar("lista", n, { ...campos(l, ["arquivado"]), ordem: (l.ordem || 0) + .5, ...extra });
  if (comCartoes) for (const c of vivos(db, id)) copiarCartao(db, c.id, { lista: n, quadro: q });
  return n;
}
function copiarQuadro(db, id, nome, comCartoes = true) {
  const n = novo(), de = {};
  db.gravar("quadro", n, { ...campos(db.ler("quadro", id), ["arquivado", "modelo"]), nome, ordem: Date.now() });
  for (const t of ["etiqueta", "campo"]) for (const x of db.listar(t, x => x.quadro === id)) db.gravar(t, de[x.id] = novo(), { ...campos(x, []), quadro: n });
  for (const l of db.listar("lista", l => l.quadro === id && !l.arquivado)) de[l.id] = copiarLista(db, l.id, { quadro: n, ordem: l.ordem || 0 }, comCartoes);
  // etiquetas, campos e regras copiados apontam para os registros novos
  for (const c of db.listar("cartao", c => c.quadro === n)) for (const [k, v] of Object.entries(c)) { const p = k.slice(0, 2), a = k.slice(2); if ((p === "e_" || p === "c_") && de[a] && v !== null) db.gravar("cartao", c.id, { [k]: null, [p + de[a]]: v }); }
  for (const r of db.listar("regra", r => r.quadro === id)) db.gravar("regra", novo(), { ...campos(r, []), quadro: n, alvo: de[r.alvo] || r.alvo || null, valor: de[r.valor] || r.valor || null, lista: de[r.lista] || r.lista || null, mais: r.mais ? JSON.stringify(extras(r).map(([f, v]) => [f, de[v] || v])) : null });
  return n;
}
function moverTodos(db, de, para) {
  const d = db.ler("lista", para); let o = Math.max(0, ...vivos(db, para).map(c => c.ordem || 0));
  for (const c of vivos(db, de)) db.gravar("cartao", c.id, { lista: para, quadro: d.quadro, ordem: o += 1000 });
}
function ordenar(db, lista, por) {
  const f = { nome: c => (c.titulo || "").toLocaleLowerCase("pt-BR"), prazo: c => c.prazo || "9999", novo: c => -(c.criado || 0), antigo: c => c.criado || 0, votos: c => -Object.keys(c).filter(k => k.startsWith("v_") && c[k]).length }[por];
  vivos(db, lista).map(c => [f(db.ler("cartao", alvo(db, c.id)) || c), c]).sort(([a], [b]) => typeof a === "string" ? a.localeCompare(b, "pt-BR", { numeric: true }) : a - b).forEach(([, c], i) => db.gravar("cartao", c.id, { ordem: i * 1000 }));
}

/* repetição: a próxima data nunca cai no passado */
function proxima(data, repete, hoje = iso(new Date())) {
  const dia = deIso(data).getDate(); let d = data, n = 0;
  do {
    n++;
    if (repete === "dia") d = somaDias(data, n);
    else if (repete === "semana") d = somaDias(data, 7 * n);
    else if (repete === "mes") { const b = deIso(data), m = new Date(b.getFullYear(), b.getMonth() + n, 1); m.setDate(Math.min(dia, new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate())); d = iso(m); }
    else return null;
  } while (d < hoje && n < 5000);
  return d;
}
function concluir(db, id, sim) {
  const c = db.ler("cartao", id);
  if (c.pedido) {   // o pedido fecha pelas etapas: não conclui com etapa aberta, e reabrir volta para a última etapa
    const et = etapasDoPedido(db, id); if (sim && et.some(k => !k.feito)) return null;
    if (!sim && c.feito && et.length) return concluir(db, et[et.length - 1].id, false);
  }
  else if (sim && faltaAntes(db, id).length) return null;   // etapa não conclui antes das anteriores
  db.gravar("cartao", id, { feito: sim, feitoEm: sim ? Date.now() : null });
  if (c.pedido) guardarPedido(db, id, sim); else andar(db, id, sim);
  if (!sim || !c.repete || !c.prazo) return null;
  const p = proxima(c.prazo, c.repete), dif = c.inicio ? Math.round((deIso(c.prazo) - deIso(c.inicio)) / 864e5) : null;
  const n = copiarCartao(db, id, { feito: false, feitoEm: null, prazo: p, inicio: dif === null ? null : somaDias(p, -dif), criado: Date.now() });
  for (const i of db.listar("item", i => i.cartao === n && i.feito)) db.gravar("item", i.id, { feito: false });
  db.gravar("cartao", id, { repete: null });
  return n;
}

/* pedidos: um cartão do cliente e um cartão por etapa. Etapa pronta se junta à seguinte; "d_<código>" diz de quem ela depende. */
const chave = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const etapasDe = e => { try { const l = JSON.parse((e || {}).etapas || "[]"); return Array.isArray(l) ? l.filter(x => x && typeof x.n === "string" && x.n.trim()).map((x, i) => ({ n: x.n, j: (Array.isArray(x.j) ? x.j : []).filter(k => Number.isInteger(k) && k >= 0 && k < i) })) : []; } catch { return []; } };
function listaPorNome(db, q, nome) {
  const ls = db.listar("lista", l => l.quadro === q && !l.arquivado), a = ls.find(l => chave(l.nome) === chave(nome)); if (a) return a.id;
  const n = novo(); db.posicionar("lista", n, ls, ls.length, { quadro: q, nome }); return n;
}
const PRONTOS = "Concluídos";
function criarPedido(db, q, equip, cliente, prazo = null, num = 0) {
  const e = db.ler("equip", equip), et = etapasDe(e); if (!et.length || !cliente) return null;
  const maq = e.nome + (num ? " nº " + num : "");
  const poe = (lista, o) => { const id = novo(), d = vivos(db, lista); db.posicionar("cartao", id, d, d.length, { lista, quadro: q, criado: Date.now(), ...o }); return id; };
  const pai = poe(listaPorNome(db, q, "Pedidos"), { titulo: cliente + ", " + maq, pedido: true, prazo, maq: equip }), ids = [];
  et.forEach((x, i) => ids.push(poe(listaPorNome(db, q, x.n), { titulo: x.n + ": " + cliente + ", " + maq, etapa: x.n, np: i, pai, ...Object.fromEntries(x.j.map(k => ["d_" + ids[k], true])) })));
  listaPorNome(db, q, PRONTOS);
  return { pai, etapas: ids };
}
const etapasDoPedido = (db, pai) => db.listar("cartao", c => c.pai === pai && !c.arquivado).sort((a, b) => (a.np || 0) - (b.np || 0));
// cancelar guarda o pedido e as etapas dele fora das listas; reativar devolve tudo como estava
const cancelado = c => !!(c && c.cancelado && c.arquivado && !c.apagado);
function cancelarPedido(db, id, sim) {
  const p = db.ler("cartao", id); if (!p || !p.pedido || p.apagado || cancelado(p) === sim) return false;
  const meus = [p, ...db.listar("cartao", c => c.pai === id && (sim ? !c.arquivado : c.cancelado))], ids = new Set(meus.map(c => c.id));
  // cartão de outro pedido que estava junto aqui volta para a lista dele
  if (sim) for (const k of db.listar("cartao", c => c.junto && ids.has(c.junto) && !ids.has(c.id))) db.gravar("cartao", k.id, { junto: null });
  for (const c of meus) db.gravar("cartao", c.id, { arquivado: sim, cancelado: sim ? Date.now() : null });
  return true;
}
// excluir some com o cartão (e, no pedido, com as etapas dele); o Histórico ainda consegue trazer de volta
function excluir(db, id) {
  const c = db.ler("cartao", id); if (!c || c.apagado) return false;
  const meus = [c, ...(c.pedido ? db.listar("cartao", k => k.pai === id) : [])], ids = new Set(meus.map(k => k.id)), p = !c.pedido && c.pai ? db.ler("cartao", c.pai) : null;
  // etapa excluída no meio do pedido: as seguintes passam a esperar o que ela esperava
  const seg = p ? db.listar("cartao", k => k.pai === c.pai && k["d_" + id] === true) : [], antes = Object.keys(c).filter(k => k.startsWith("d_") && c[k] === true);
  for (const k of seg) db.gravar("cartao", k.id, { ["d_" + id]: null, ...Object.fromEntries(antes.map(d => [d, true])) });
  for (const k of db.listar("cartao", k => k.junto && ids.has(k.junto) && !ids.has(k.id))) db.gravar("cartao", k.id, { junto: k.pai && k.pai === c.pai && k.feito ? (seg[0] || {}).id || c.junto || null : null });
  const hora = Date.now(); for (const k of meus) db.gravar("cartao", k.id, { apagado: true, arquivado: true, excluido: hora });
  if (vale(p)) { const et = etapasDoPedido(db, p.id), todas = et.length > 0 && et.every(k => k.feito); if (et.length && !!p.feito !== todas) { db.gravar("cartao", p.id, { feito: todas, feitoEm: todas ? hora : null }); guardarPedido(db, p.id, todas); } }
  return true;
}
function trazer(db, id) {
  const c = db.ler("cartao", id); if (!c || !c.apagado) return false;
  const filhos = c.pedido && c.excluido ? [...db.tipos.cartao].map(k => db.ler("cartao", k.slice(7))).filter(k => k.pai === id && k.apagado && k.excluido === c.excluido) : [];
  for (const k of [c, ...filhos]) db.gravar("cartao", k.id, { apagado: false, arquivado: false, excluido: null, cancelado: null });
  return true;
}
// excluir o quadro marca só o quadro: listas e cartões ficam como estavam e voltam inteiros no Desfazer
function excluirQuadro(db, id) { const q = db.ler("quadro", id); if (!q || q.apagado) return false; db.gravar("quadro", id, { apagado: true, arquivado: true, excluido: Date.now() }); return true; }
const semQuadro = (db, x) => !!(db.ler("quadro", x.quadro) || {}).apagado;
const vale = c => c && !c.apagado && !c.arquivado;
const espera = (db, c) => Object.keys(c).filter(k => k.startsWith("d_") && c[k] === true).map(k => db.ler("cartao", k.slice(2))).filter(d => vale(d) && !d.feito && !contem(db, c.id, d));   // o que já está junto no próprio cartão não segura ninguém
function contem(db, em, d) { const v = new Set(); while (d && d.junto && !v.has(d.id)) { v.add(d.id); if (d.junto === em) return true; d = db.ler("cartao", d.junto); } return false; }
// tudo que precisa estar pronto antes: as etapas anteriores, até a primeira, e também as dos cartões que estão juntos neste (concluem com ele)
function faltaAntes(db, id) {
  const c = db.ler("cartao", id), todos = c ? db.listar("cartao", k => k.junto && !k.arquivado && !k.feito && k.id !== id && contem(db, id, k)) : [], visto = new Set(), falta = [], fila = c ? [c, ...todos] : [];
  for (const k of fila) for (const x of Object.keys(k)) {
    if (!x.startsWith("d_") || k[x] !== true || visto.has(x)) continue; visto.add(x);
    const a = db.ler("cartao", x.slice(2)); if (!vale(a) || a.id === id) continue; fila.push(a); if (!a.feito && !contem(db, id, a)) falta.push(a);
  }
  return falta.sort((a, b) => (a.np || 0) - (b.np || 0));
}
// segue de cartão em cartão até onde ele está junto; uma volta em círculo não conta
function dentroDe(db, id) { const visto = new Set(); let c = db.ler("cartao", id), alvo = null; while (c && c.junto && !visto.has(c.id)) { visto.add(c.id); const n = db.ler("cartao", c.junto); if (!n || n.apagado) break; if (visto.has(n.id)) return null; alvo = n.id; c = n; } return alvo; }
function juntar(db, id, em) {
  if (id === em || !vale(db.ler("cartao", em)) || !vale(db.ler("cartao", id))) return false;
  for (let c = db.ler("cartao", em), v = new Set(); c && c.junto && !v.has(c.id); c = db.ler("cartao", c.junto)) { v.add(c.id); if (c.junto === id) return false; }
  db.gravar("cartao", id, { junto: em }); return true;
}
function andar(db, id, sim) {
  const c = db.ler("cartao", id), pais = new Set([c.pai]);
  if (sim) {
    // concluir um cartão conclui também os que estão juntos nele
    const v = new Set([id]), fila = [id];
    for (const em of fila) for (const k of db.listar("cartao", k => k.junto === em && !k.arquivado)) if (!v.has(k.id)) { v.add(k.id); fila.push(k.id); pais.add(k.pai); if (!k.feito) db.gravar("cartao", k.id, { feito: true, feitoEm: Date.now() }); }
    const n = c.pai && db.listar("cartao", k => k.pai === c.pai && k["d_" + id] === true && !k.arquivado && !k.feito)[0]; if (n && !c.junto) juntar(db, id, n.id);
  } else if (c.pai && c.junto) db.gravar("cartao", id, { junto: null });
  for (const pai of pais) { const p = pai && db.ler("cartao", pai); if (!vale(p)) continue; const todas = etapasDoPedido(db, pai).every(k => k.feito); if (!!p.feito !== todas) { db.gravar("cartao", pai, { feito: todas, feitoEm: todas ? Date.now() : null }); guardarPedido(db, pai, todas); } }
}
// pedido pronto: sai de todas as listas e fica um cartão só em "Concluídos"; reaberto, volta para onde estava
function guardarPedido(db, id, sim) {
  const p = db.ler("cartao", id), et = etapasDoPedido(db, id), vai = (lista, extra) => { const d = vivos(db, lista); db.posicionar("cartao", id, d, 0, { lista, ...extra }); };
  if (sim) {
    const l = listaPorNome(db, p.quadro, PRONTOS); if (p.lista !== l) vai(l, { veio: p.lista });
    for (const k of et) if (!dentroDe(db, k.id)) juntar(db, k.id, id);
  } else {
    for (const k of et) if (k.junto === id) db.gravar("cartao", k.id, { junto: null });
    const l = p.veio && db.ler("lista", p.veio); if (l && !l.apagado && !l.arquivado) vai(l.id, { veio: null });
  }
}

// lugar de cada etapa no desenho, a partir de quem vem antes: coluna = quantas vêm antes; fileira = a mesma da anterior (no meio, quando várias se juntam)
function lugares(js) {
  const pos = [], cheia = new Set(); let nova = 0;
  js.forEach((j, i) => {
    const ps = j.filter(a => a < i).map(a => pos[a]), col = ps.length ? Math.max(...ps.map(p => p.col)) + 1 : 0;
    let fil = ps.length ? ps.map(p => p.fil).sort((a, b) => a - b)[Math.floor(ps.length / 2)] : nova++;
    while (cheia.has(col + "," + fil)) fil++;
    cheia.add(col + "," + fil); nova = Math.max(nova, fil + 1); pos.push({ col, fil });
  });
  return pos;
}
function fluxo(db, pai) {
  const et = etapasDoPedido(db, pai), js = et.map((k, i) => et.slice(0, i).flatMap((a, n) => k["d_" + a.id] === true ? [n] : [])), ps = lugares(js);
  return et.map((k, i) => ({ c: k, ...ps[i], de: js[i].map(n => et[n].id), estado: k.feito ? "pronta" : faltaAntes(db, k.id).length ? "espera" : "livre" }));
}
/* montar as etapas do equipamento. Cada função devolve { et, foco } já em ordem, ou null se a ligação fecharia um círculo. */
function emOrdem(et, foco) {
  const fila = [], resta = et.map((_, i) => i);
  while (resta.length) { const k = resta.findIndex(i => et[i].j.every(a => fila.includes(a))); if (k < 0) return null; fila.push(resta.splice(k, 1)[0]); }
  const r = fila.map(i => ({ n: et[i].n, j: [...new Set(et[i].j.map(a => fila.indexOf(a)))].sort((a, b) => a - b) })), antes = r.map(() => new Set());
  // ligação que já está garantida por outro caminho sai: Corte > Dobra > Solda dispensa Corte > Solda
  r.forEach((x, i) => { x.j = x.j.filter(a => !x.j.some(b => b !== a && antes[b].has(a))); for (const a of x.j) { antes[i].add(a); antes[a].forEach(z => antes[i].add(z)); } });
  return { et: r, foco: fila.indexOf(foco) };
}
const vemAntes = (et, a, b) => et[b].j.some(k => k === a || vemAntes(et, a, k));
const ligarEtapas = (et, a, b) => a === b ? null : emOrdem(et.map((x, i) => i === b ? { ...x, j: [...x.j, a] } : x), b);
const soltarEtapas = (et, a, b) => emOrdem(et.map((x, i) => i === b ? { ...x, j: x.j.filter(k => k !== a) } : x), b);
// dep = -1 é o início. "entre": a nova entra no caminho, antes das que vinham depois de dep
function etapaNova(et, dep, n, entre) {
  const novo = et.length, r = et.map(x => !entre ? x : dep < 0 ? (x.j.length ? x : { ...x, j: [novo] }) : x.j.includes(dep) ? { ...x, j: x.j.map(k => k === dep ? novo : k) } : x);
  return emOrdem([...r, { n, j: dep < 0 ? [] : [dep] }], novo);
}
// quem vinha depois da etapa tirada passa a vir depois de quem estava antes dela
function tirarEtapa(et, i) {
  const r = et.map(x => x.j.includes(i) ? { ...x, j: [...x.j.filter(k => k !== i), ...et[i].j] } : x).filter((_, k) => k !== i).map(x => ({ n: x.n, j: x.j.map(a => a > i ? a - 1 : a) })), a = et[i].j[0];
  return emOrdem(r, a === undefined ? -1 : a > i ? a - 1 : a);
}
// em que parte da produção o pedido está: etapas liberadas que ainda não terminaram
const ondeEsta = (db, pai) => fluxo(db, pai).filter(e => e.estado === "livre" && !dentroDe(db, e.c.id)).map(e => e.c.etapa);

/* automações: rodam no aparelho de quem fez a ação. Uma regra não roda duas vezes na mesma ação, então não entram em círculo. */
function automatizar(db, evento, id, alvo = null, usadas = new Set(), feitas = []) {
  const c = db.ler("cartao", id); if (!c || usadas.size > 40) return feitas;
  for (const r of db.listar("regra", r => r.quadro === c.quadro && r.ativa !== false && r.quando === evento && (!r.alvo || r.alvo === alvo))) {
    if (usadas.has(r.id)) continue; usadas.add(r.id);
    if (aplicar(db, r, id, usadas, feitas)) feitas.push(r.id);
  }
  return feitas;
}
const extras = r => { try { const l = JSON.parse(r.mais || "[]"); return Array.isArray(l) ? l.filter(x => Array.isArray(x) && x.length === 2) : []; } catch { return []; } };
function aplicar(db, r, id, usadas = new Set([r.id]), feitas = []) {
  let fez = false;
  for (const [faz, valor] of [[r.faz, r.valor], ...extras(r)]) fez = passo(db, faz, valor, ["mover", "arquivar"].includes(faz) ? id : alvo(db, id), usadas, feitas) || fez;
  return fez;
}
function passo(db, faz, v, id, usadas, feitas) {
  if (!db.ler("cartao", id)) return false;
  const g = o => db.gravar("cartao", id, o), segue = (e, a) => automatizar(db, e, id, a, usadas, feitas);
  if (faz === "mover") { const l = db.ler("lista", v); if (!l || l.arquivado || semQuadro(db, l) || db.ler("cartao", id).lista === v) return false; const d = vivos(db, v); db.posicionar("cartao", id, d, d.length, { lista: v, quadro: l.quadro }); segue("entra", v); }
  else if (faz === "concluir") { if (db.ler("cartao", id).feito) return false; concluir(db, id, true); if (!db.ler("cartao", id).feito) return false; segue("concluido"); }
  else if (faz === "etiqueta") { if (db.ler("cartao", id)["e_" + v]) return false; g({ ["e_" + v]: true }); segue("etiqueta", v); }
  else if (faz === "pessoa") g({ ["r_" + v]: true });
  else if (faz === "prazo") g({ prazo: somaDias(iso(new Date()), Number(v) || 0) });
  else if (faz === "checklist") { const k = novo(); db.gravar("checklist", k, { cartao: id, nome: "Checklist", ordem: Date.now() }); String(v).split("\n").map(x => x.trim()).filter(Boolean).forEach((t, i) => db.gravar("item", novo(), { cartao: id, checklist: k, texto: t, ordem: i * 1000 })); }
  else if (faz === "arquivar") g({ arquivado: true });
  else if (faz === "tiraretiqueta") { if (!db.ler("cartao", id)["e_" + v]) return false; g({ ["e_" + v]: false }); }
  else if (faz === "tirarpessoa") { if (!db.ler("cartao", id)["r_" + v]) return false; g({ ["r_" + v]: false }); }
  else if (faz === "comentar") db.gravar("nota", novo(), { cartao: id, texto: String(v), autor: "automacao", ordem: -Date.now() });
  else return false;
  return true;
}

/* agenda: "dia", "uteis", s0 a s6 (domingo a sábado) ou m1 a m31. Devolve a última data que já chegou. */
function ultima(quando, hoje) {
  const d = deIso(hoje);
  if (quando === "dia") return hoje;
  if (quando === "uteis") { while (d.getDay() % 6 === 0) d.setDate(d.getDate() - 1); return iso(d); }
  const n = Number(String(quando).slice(1));
  if (/^s[0-6]$/.test(quando)) { d.setDate(d.getDate() - (d.getDay() - n + 7) % 7); return iso(d); }
  if (/^m([1-9]|[12]\d|3[01])$/.test(quando)) for (let i = 0; i < 2; i++) { const m = new Date(d.getFullYear(), d.getMonth() - i, 1); m.setDate(Math.min(n, new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate())); if (iso(m) <= hoje) return iso(m); }
  return null;
}
// O código do cartão criado sai da automação e da data: dois aparelhos abertos juntos criam o mesmo cartão, não dois
function agenda(db, hoje) {
  let n = 0;
  for (const r of db.listar("regra", r => r.quando === "agenda" && r.ativa !== false)) {
    const q = db.ler("quadro", r.quadro), d = ultima(r.alvo, hoje); if (!d || d <= (r.ult || "") || !q || q.arquivado || q.apagado) continue;
    db.gravar("regra", r.id, { ult: d });
    const l = r.lista && db.ler("lista", r.lista); if (r.lista && (!l || l.arquivado || l.apagado || semQuadro(db, l))) continue;
    if (r.faz === "criar") { const id = "ag-" + r.id + "-" + d; if (db.ler("cartao", id)) continue; const k = vivos(db, r.lista); db.posicionar("cartao", id, k, k.length, { titulo: r.valor, lista: r.lista, quadro: r.quadro, criado: Date.now() }); n++; }
    else if (r.faz === "arqfeitos") for (const c of db.listar("cartao", c => c.quadro === r.quadro && !c.arquivado && (!r.lista || c.lista === r.lista))) if ((db.ler("cartao", alvo(db, c.id)) || {}).feito) { db.gravar("cartao", c.id, { arquivado: true }); n++; }
  }
  return n;
}

/* prazo com hora, lembrete e cartão parado */
const instante = (d, hm) => { const [h, m] = hm.split(":").map(Number), x = deIso(d); x.setHours(h, m, 0, 0); return x.getTime(); };
const atrasado = (c, agora = Date.now()) => !c.feito && !!c.prazo && (c.hora ? instante(c.prazo, c.hora) < agora : c.prazo < iso(new Date(agora)));
const temAviso = c => typeof c.avisa === "number";
// sem hora marcada, o lembrete conta a partir das 8h do dia do prazo; depois de um dia vencido, não avisa mais
const lembrar = (c, agora = Date.now()) => { if (c.feito || c.arquivado || !c.prazo || !temAviso(c)) return false; const t = instante(c.prazo, c.hora || "08:00"); return agora >= t - c.avisa * 60000 && agora < t + 864e5; };
const diasNaLista = (c, agora = Date.now()) => { const d = c.desde || c.criado; return d ? Math.max(0, Math.floor((agora - d) / 864e5)) : 0; };

// Volta um conjunto de mudanças de uma vez (as gravações de uma ação, na ordem em que foram feitas)
function desfazer(db, reg) {
  for (const { tipo, id, antes, cs } of [...reg].reverse()) if (tipo !== "acao") db.gravar(tipo, id, antes ? Object.fromEntries(Object.keys(cs).map(k => [k, antes[k] ?? null])) : { apagado: true });
}

/* texto com **negrito**, *inclinado*, ~~riscado~~, "- " lista e "# " título. Devolve blocos; a tela monta os elementos. */
function partes(t) {
  const l = []; let i = 0;
  for (const m of String(t).matchAll(/(https?:\/\/[^\s<>"]+)|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|(?<![\w*])\*([^*\s][^*\n]*)\*(?![\w*])/g)) {
    if (m.index > i) l.push({ t: t.slice(i, m.index) });
    l.push(m[1] ? { t: m[1], url: m[1] } : m[2] ? { t: m[2], b: 1 } : m[3] ? { t: m[3], s: 1 } : { t: m[4], i: 1 }); i = m.index + m[0].length;
  }
  if (i < t.length) l.push({ t: t.slice(i) });
  return l;
}
const blocos = t => String(t || "").split("\n").map(l => { const m = /^(#{1,3} |[-*] |\d{1,3}[.)] )(.*)$/.exec(l); return m ? { tipo: m[1][0] === "#" ? "h" : /\d/.test(m[1]) ? "n" : "li", marca: m[1].trim(), partes: partes(m[2]) } : { tipo: "p", partes: partes(l) }; });

/* histórico: recebe tudo que foi gravado numa ação e devolve, em texto, o que mudou, com o valor de antes para poder desfazer */
const TIPOS = { quadro: "o quadro", lista: "a lista", cartao: "o cartão", item: "o item", nota: "o comentário", checklist: "a checklist", anexo: "o anexo", campo: "o campo", etiqueta: "a etiqueta", regra: "a automação", equip: "o equipamento" };
const NOMES = { titulo: "o título", nome: "o nome", prazo: "o prazo", inicio: "o começo", capa: "a capa", repete: "a repetição", limite: "o limite de cartões", local: "o local", etapa: "o nome da etapa", hora: "a hora", parado: "o aviso de cartão parado", pessoa: "o responsável", cor: "a cor" };
const MUDO = /^(veio|np|maq|ordem|etapas|desde|ult|mais|espelho|feitoEm|criado|quadro|cartao|checklist|autor|editado|opcoes|tipo|visto|url|[dsfxz]_.*)$/;
const curto = v => { const t = String(v); return t.length > 80 ? t.slice(0, 80) + "..." : t; };
function historico(db, reg) {
  const m = new Map();
  for (const r of reg) { const k = r.tipo + "/" + r.id, a = m.get(k); if (a) Object.assign(a.cs, r.cs); else m.set(k, { ...r, cs: { ...r.cs } }); }
  const novo = (t, id) => id && m.has(t + "/" + id) && !m.get(t + "/" + id).antes, l = [], nome = (t, id) => { if (t === "lista" && String(id).startsWith("cx-")) return "Caixa de entrada"; const o = db.ler(t, id) || {}; return o.nome || o.titulo || "?"; };
  const valor = (k, v) => v === null || v === undefined || v === "" ? "vazio" : v === true ? "sim" : v === false ? "não" : k === "pessoa" ? nome("pessoa", v) : /^\d{4}-\d\d-\d\d$/.test(v) ? v.split("-").reverse().join("/") : k === "repete" ? { dia: "todo dia", semana: "toda semana", mes: "todo mês" }[v] || v : '"' + curto(v) + '"';
  for (const { tipo, id, antes, cs, auto } of m.values()) {
    if (!TIPOS[tipo]) continue;
    const o = db.ler(tipo, id), cartao = tipo === "cartao" ? id : o.cartao || null, q = tipo === "quadro" ? id : o.quadro || (cartao && (db.ler("cartao", cartao) || {}).quadro) || null;
    if (tipo !== "quadro" && novo("quadro", q) || tipo === "cartao" && novo("lista", o.lista) || tipo !== "cartao" && novo("cartao", cartao) || tipo === "item" && !antes && novo("checklist", o.checklist)) continue;
    const k = m.get("checklist/" + o.checklist); if (tipo === "item" && k && "apagado" in k.cs) continue;
    if (tipo === "cartao" && "excluido" in cs && o.pai && m.has("cartao/" + o.pai) && "excluido" in m.get("cartao/" + o.pai).cs) continue;   // as etapas vão junto com o pedido
    const eu = TIPOS[tipo] + ' "' + curto(o.titulo || o.nome || o.texto || "") + '"', poe = (texto, campo, de) => { const cabe = !(typeof de === "string" && de.length > 4000); l.push({ quadro: q, cartao, texto: (texto + (auto ? " (automação)" : "")).slice(0, 400), ordem: -(Date.now() + l.length / 1000), tp: campo && cabe ? tipo : null, al: campo && cabe ? id : null, cp: campo && cabe ? campo : null, de: campo && cabe ? de ?? null : null }); };
    if (!antes) { poe(tipo === "nota" ? "comentou: " + String(o.texto).slice(0, 300) : tipo === "anexo" ? "anexou " + curto(o.nome) : tipo === "item" ? "adicionou " + eu : (o.espelho ? "espelhou " : "criou ") + eu + (tipo === "cartao" ? " em " + nome("lista", o.lista) : "")); continue; }
    for (const [c, v] of Object.entries(cs)) {
      const de = antes[c]; if ("excluido" in cs && c !== "apagado" || MUDO.test(c) || (de || "") === (v || "")) continue;
      const p = c.slice(0, 2), a = c.slice(2), daqui = tipo === "cartao" ? "" : " d" + eu;
      if (c === "foto") { poe(v ? "pôs uma foto na frente do cartão" : "tirou a foto da frente do cartão"); continue; }
      if (c === "cancelado") { poe(v ? "cancelou" : "reativou", c, de); continue; }
      if (c === "junto") { poe(v ? 'juntou em "' + curto(nome("cartao", v)) + '"' : "separou do outro cartão", c, de); continue; }
      if (c === "avisa" || c === "fig" || c === "fundo" || c === "cor" && tipo === "lista") { poe("mudou " + { avisa: "o lembrete", fig: "as figurinhas", fundo: "o fundo do quadro", cor: "a cor da lista" }[c] + (tipo === "lista" ? ' "' + curto(o.nome) + '"' : ""), c === "fundo" ? undefined : c, de); continue; }
      poe(c === "apagado" ? (v ? tipo === "cartao" || tipo === "quadro" ? "excluiu " : "tirou " : "trouxe de volta ") + eu : c === "arquivado" ? (v ? "arquivou " : "restaurou ") + eu : c === "feito" ? tipo === "item" ? (v ? "marcou " : "desmarcou ") + eu : v ? "concluiu" : "reabriu"
        : c === "lista" ? "moveu de " + nome("lista", de) + " para " + nome("lista", v) : c === "modelo" ? v ? "marcou como modelo" : "deixou de usar como modelo" : c === "fechada" ? (v ? "recolheu " : "abriu ") + eu : c === "ativa" ? (v ? "ligou " : "desligou ") + eu
        : p === "e_" ? (v ? "pôs" : "tirou") + " a etiqueta " + (db.ler("etiqueta", a) ? nome("etiqueta", a) : (db.ler("quadro", q) || {})["tag_" + a] || FIXAS[a] || a) : p === "r_" ? v ? "pôs " + nome("pessoa", a) + " como responsável" : "tirou " + nome("pessoa", a) + " dos responsáveis" : p === "v_" ? v ? "votou" : "tirou o voto"
        : p === "c_" ? "mudou " + nome("campo", a) + " de " + valor(c, de) + " para " + valor(c, v) : c.startsWith("tag_") ? "mudou o nome da etiqueta de " + valor(c, de || FIXAS[c.slice(4)]) + " para " + valor(c, v) : c === "texto" ? "mudou " + (tipo === "cartao" ? "os detalhes" : tipo === "quadro" ? "a descrição do quadro" : eu)
        : "mudou " + (NOMES[c] || c) + daqui + " de " + valor(c, de) + " para " + valor(c, v), c, de);
    }
  }
  return l;
}
const FIXAS = { brasa: "Urgente", musgo: "Cliente", lago: "Projeto", ameixa: "Compra", terra: "Fábrica", pedra: "Esperando" };
function voltar(db, a) {
  if (!a.cp) return false; const o = db.ler(a.tp, a.al); if (!o || (o[a.cp] || "") === (a.de || "")) return false;
  if (a.tp === "cartao" && a.cp === "apagado" && o.apagado) return trazer(db, a.al);
  const ex = {}; if (a.cp === "lista") { const l = db.ler("lista", a.de); if (!l || l.apagado) return false; ex.quadro = l.quadro; }
  db.gravar(a.tp, a.al, { [a.cp]: a.de ?? null, ...ex }); return true;
}

function indicadores(db, q, hoje = iso(new Date()), hm = "00:00") {
  const cs = db.listar("cartao", c => c.quadro === q && !c.arquivado && !c.espelho && !separador(c)), atrasa = c => c.prazo && (c.prazo < hoje || c.prazo === hoje && c.hora && c.hora < hm), ls = db.listar("lista", l => l.quadro === q && !l.arquivado), ids = new Set(ls.map(l => l.id)), v = cs.filter(c => ids.has(c.lista)), ab = v.filter(c => !c.feito);
  return { total: v.length, feitos: v.length - ab.length, atrasados: ab.filter(atrasa).length, semana: ab.filter(c => c.prazo && !atrasa(c) && c.prazo >= hoje && c.prazo <= somaDias(hoje, 7)).length, semPrazo: ab.filter(c => !c.prazo).length,
    listas: ls.map(l => [l.nome, v.filter(c => c.lista === l.id).length]), pessoas: db.listar("pessoa").map(p => [p.nome, ab.filter(c => c["r_" + p.id]).length]) };
}
// Texto que começa com = + - @ viraria fórmula no Excel: leva um apóstrofo na frente
const celula = v => { let t = String(v ?? ""); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
const csv = linhas => "\ufeff" + linhas.map(l => l.map(celula).join(";")).join("\r\n");

/* importa o arquivo de quadro exportado pelo próprio usuário (JSON) */
const CORTE = { green: "#4c6b1f", yellow: "#8a6a00", orange: "#b8481a", red: "#a32912", purple: "#7a3b69", blue: "#1d5a88", sky: "#1d6a78", lime: "#5c7a12", pink: "#a8386b", black: "#3a3f44" };
function importar(db, j, eu) {
  if (!j || typeof j.name !== "string" || !Array.isArray(j.lists) || !Array.isArray(j.cards)) throw new Error("Este arquivo não é um quadro exportado.");
  const q = novo(), L = {}, C = {}, E = {}, K = {}, t = (v, n = 15000) => String(v ?? "").slice(0, n), data = v => v && !isNaN(new Date(v)) ? iso(new Date(v)) : null;
  db.gravar("quadro", q, { nome: t(j.name, 80), ordem: Date.now() });
  (j.labels || []).forEach((e, i) => db.gravar("etiqueta", E[e.id] = novo(), { quadro: q, nome: t(e.name || "Etiqueta " + (i + 1), 30), cor: CORTE[String(e.color).split("_")[0]] || "#56616b", ordem: i }));
  [...j.lists].sort((a, b) => a.pos - b.pos).forEach((l, i) => db.gravar("lista", L[l.id] = novo(), { quadro: q, nome: t(l.name, 80), ordem: i * 1000, arquivado: !!l.closed }));
  let n = 0;
  [...j.cards].sort((a, b) => a.pos - b.pos).forEach((c, i) => {
    if (!L[c.idList]) return; n++;
    const o = { quadro: q, lista: L[c.idList], titulo: t(c.name, 500) || "Sem título", texto: t(c.desc), ordem: i * 1000, arquivado: !!c.closed, feito: !!c.dueComplete, prazo: data(c.due), hora: data(c.due) ? new Date(c.due).toTimeString().slice(0, 5) : null, inicio: data(c.start), criado: Date.now() };
    for (const e of c.idLabels || []) if (E[e]) o["e_" + E[e]] = true;
    db.gravar("cartao", C[c.id] = novo(), o);
    for (const a of c.attachments || []) if (/^https?:\/\//i.test(a.url)) db.gravar("anexo", novo(), { cartao: C[c.id], nome: t(a.name || a.url, 200), url: t(a.url, 2000), ordem: 0 });
  });
  for (const k of j.checklists || []) if (C[k.idCard]) { db.gravar("checklist", K[k.id] = novo(), { cartao: C[k.idCard], nome: t(k.name, 80), ordem: k.pos || 0 }); for (const i of k.checkItems || []) db.gravar("item", novo(), { cartao: C[k.idCard], checklist: K[k.id], texto: t(i.name, 300), feito: i.state === "complete", ordem: i.pos || 0 }); }
  let notas = 0;
  for (const a of j.actions || []) if (a.type === "commentCard" && a.data && a.data.card && C[a.data.card.id]) { notas++; db.gravar("nota", novo(), { cartao: C[a.data.card.id], texto: t(((a.memberCreator && a.memberCreator.fullName) || "Alguém") + ": " + a.data.text), autor: eu, ordem: -new Date(a.date).getTime() }); }
  return { quadro: q, listas: Object.keys(L).length, cartoes: n, notas };
}
globalThis.Funcoes = { excluirQuadro, semQuadro, faltaAntes, iso, deIso, somaDias, copiarCartao, copiarLista, copiarQuadro, moverTodos, ordenar, proxima, concluir, automatizar, aplicar, indicadores, csv, importar, historico, voltar, alvo, espelhar, separador, extras, ultima, agenda, instante, atrasado, temAviso, lembrar, diasNaLista, desfazer, blocos, etapasDe, criarPedido, etapasDoPedido, espera, dentroDe, juntar, fluxo, lugares, vemAntes, ligarEtapas, soltarEtapas, etapaNova, tirarEtapa, ondeEsta, cancelado, cancelarPedido, excluir, trazer };
})();
