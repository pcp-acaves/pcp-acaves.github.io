// Funções que mexem em vários registros de uma vez. Sem tela aqui, para poder testar sozinho.
(() => {
"use strict";
const novo = () => Nucleo.novoId();
const iso = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const deIso = s => { const [a, m, d] = s.split("-").map(Number); return new Date(a, m - 1, d); };
const somaDias = (s, n) => { const d = deIso(s); d.setDate(d.getDate() + n); return iso(d); };
const vivos = (db, lista) => db.listar("cartao", c => c.lista === lista && !c.arquivado);
const campos = (o, fora) => Object.fromEntries(Object.entries(o).filter(([k, v]) => k !== "id" && !fora.includes(k) && v !== null));

function copiarCartao(db, id, extra = {}, ordem) {
  const c = db.ler("cartao", id), n = novo(), mapa = {};
  const f = { ...campos(c, ["arquivado", "apagado", "modelo"]), ...extra };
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
  for (const r of db.listar("regra", r => r.quadro === id)) db.gravar("regra", novo(), { ...campos(r, []), quadro: n, alvo: de[r.alvo] || r.alvo || null, valor: de[r.valor] || r.valor || null });
  return n;
}
function moverTodos(db, de, para) {
  const d = db.ler("lista", para); let o = Math.max(0, ...vivos(db, para).map(c => c.ordem || 0));
  for (const c of vivos(db, de)) db.gravar("cartao", c.id, { lista: para, quadro: d.quadro, ordem: o += 1000 });
}
function ordenar(db, lista, por) {
  const f = { nome: c => (c.titulo || "").toLocaleLowerCase("pt-BR"), prazo: c => c.prazo || "9999", novo: c => -(c.criado || 0), antigo: c => c.criado || 0, votos: c => -Object.keys(c).filter(k => k.startsWith("v_") && c[k]).length }[por];
  vivos(db, lista).map(c => [f(c), c]).sort(([a], [b]) => typeof a === "string" ? a.localeCompare(b, "pt-BR", { numeric: true }) : a - b).forEach(([, c], i) => db.gravar("cartao", c.id, { ordem: i * 1000 }));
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
  db.gravar("cartao", id, { feito: sim, feitoEm: sim ? Date.now() : null });
  if (!sim || !c.repete || !c.prazo) return null;
  const p = proxima(c.prazo, c.repete), dif = c.inicio ? Math.round((deIso(c.prazo) - deIso(c.inicio)) / 864e5) : null;
  const n = copiarCartao(db, id, { feito: false, feitoEm: null, prazo: p, inicio: dif === null ? null : somaDias(p, -dif), criado: Date.now() });
  for (const i of db.listar("item", i => i.cartao === n && i.feito)) db.gravar("item", i.id, { feito: false });
  db.gravar("cartao", id, { repete: null });
  return n;
}

/* automações: rodam no aparelho de quem fez a ação. Uma regra não roda duas vezes na mesma ação, então não entram em círculo. */
function automatizar(db, evento, id, alvo = null, usadas = new Set(), feitas = []) {
  const c = db.ler("cartao", id); if (!c || usadas.size > 40) return feitas;
  for (const r of db.listar("regra", r => r.quadro === c.quadro && r.ativa !== false && r.quando === evento && (!r.alvo || r.alvo === alvo))) {
    if (usadas.has(r.id)) continue; usadas.add(r.id);
    if (aplicar(db, r, id, usadas, feitas)) feitas.push(r.id);
  }
  return feitas;
}
function aplicar(db, r, id, usadas = new Set([r.id]), feitas = []) {
  const v = r.valor, g = o => db.gravar("cartao", id, o), segue = (e, a) => automatizar(db, e, id, a, usadas, feitas);
  if (r.faz === "mover") { const l = db.ler("lista", v); if (!l || l.arquivado || db.ler("cartao", id).lista === v) return false; const d = vivos(db, v); db.posicionar("cartao", id, d, d.length, { lista: v, quadro: l.quadro }); segue("entra", v); }
  else if (r.faz === "concluir") { if (db.ler("cartao", id).feito) return false; concluir(db, id, true); segue("concluido"); }
  else if (r.faz === "etiqueta") { if (db.ler("cartao", id)["e_" + v]) return false; g({ ["e_" + v]: true }); segue("etiqueta", v); }
  else if (r.faz === "pessoa") g({ ["r_" + v]: true });
  else if (r.faz === "prazo") g({ prazo: somaDias(iso(new Date()), Number(v) || 0) });
  else if (r.faz === "checklist") { const k = novo(); db.gravar("checklist", k, { cartao: id, nome: "Checklist", ordem: Date.now() }); String(v).split("\n").map(x => x.trim()).filter(Boolean).forEach((t, i) => db.gravar("item", novo(), { cartao: id, checklist: k, texto: t, ordem: i * 1000 })); }
  else if (r.faz === "arquivar") g({ arquivado: true });
  else return false;
  return true;
}

/* histórico: recebe tudo que foi gravado numa ação e devolve, em texto, o que mudou, com o valor de antes para poder desfazer */
const TIPOS = { quadro: "o quadro", lista: "a lista", cartao: "o cartão", item: "o item", nota: "o comentário", checklist: "a checklist", anexo: "o anexo", campo: "o campo", etiqueta: "a etiqueta", regra: "a automação" };
const NOMES = { titulo: "o título", nome: "o nome", prazo: "o prazo", inicio: "o começo", capa: "a capa", repete: "a repetição", limite: "o limite de cartões", local: "o local", pessoa: "o responsável", cor: "a cor" };
const MUDO = /^(ordem|feitoEm|criado|quadro|cartao|checklist|autor|editado|opcoes|tipo|visto|url|[sfxz]_.*)$/;
const curto = v => { const t = String(v); return t.length > 80 ? t.slice(0, 80) + "..." : t; };
function historico(db, reg) {
  const m = new Map();
  for (const r of reg) { const k = r.tipo + "/" + r.id, a = m.get(k); if (a) Object.assign(a.cs, r.cs); else m.set(k, { ...r, cs: { ...r.cs } }); }
  const novo = (t, id) => id && m.has(t + "/" + id) && !m.get(t + "/" + id).antes, l = [], nome = (t, id) => { const o = db.ler(t, id) || {}; return o.nome || o.titulo || "?"; };
  const valor = (k, v) => v === null || v === undefined || v === "" ? "vazio" : v === true ? "sim" : v === false ? "não" : k === "pessoa" ? nome("pessoa", v) : /^\d{4}-\d\d-\d\d$/.test(v) ? v.split("-").reverse().join("/") : k === "repete" ? { dia: "todo dia", semana: "toda semana", mes: "todo mês" }[v] || v : '"' + curto(v) + '"';
  for (const { tipo, id, antes, cs, auto } of m.values()) {
    if (!TIPOS[tipo]) continue;
    const o = db.ler(tipo, id), cartao = tipo === "cartao" ? id : o.cartao || null, q = tipo === "quadro" ? id : o.quadro || (cartao && (db.ler("cartao", cartao) || {}).quadro) || null;
    if (tipo !== "quadro" && novo("quadro", q) || tipo === "cartao" && novo("lista", o.lista) || tipo !== "cartao" && novo("cartao", cartao) || tipo === "item" && !antes && novo("checklist", o.checklist)) continue;
    const k = m.get("checklist/" + o.checklist); if (tipo === "item" && k && "apagado" in k.cs) continue;
    const eu = TIPOS[tipo] + ' "' + curto(o.titulo || o.nome || o.texto || "") + '"', poe = (texto, campo, de) => { const cabe = !(typeof de === "string" && de.length > 4000); l.push({ quadro: q, cartao, texto: (texto + (auto ? " (automação)" : "")).slice(0, 400), ordem: -(Date.now() + l.length / 1000), tp: campo && cabe ? tipo : null, al: campo && cabe ? id : null, cp: campo && cabe ? campo : null, de: campo && cabe ? de ?? null : null }); };
    if (!antes) { poe(tipo === "nota" ? "comentou: " + String(o.texto).slice(0, 300) : tipo === "anexo" ? "anexou " + curto(o.nome) : tipo === "item" ? "adicionou " + eu : "criou " + eu + (tipo === "cartao" ? " em " + nome("lista", o.lista) : "")); continue; }
    for (const [c, v] of Object.entries(cs)) {
      const de = antes[c]; if (MUDO.test(c) || (de || "") === (v || "")) continue;
      const p = c.slice(0, 2), a = c.slice(2), daqui = tipo === "cartao" ? "" : " d" + eu;
      poe(c === "apagado" ? (v ? "tirou " : "trouxe de volta ") + eu : c === "arquivado" ? (v ? "arquivou " : "restaurou ") + eu : c === "feito" ? tipo === "item" ? (v ? "marcou " : "desmarcou ") + eu : v ? "concluiu" : "reabriu"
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
  const ex = {}; if (a.cp === "lista") { const l = db.ler("lista", a.de); if (!l || l.apagado) return false; ex.quadro = l.quadro; }
  db.gravar(a.tp, a.al, { [a.cp]: a.de ?? null, ...ex }); return true;
}

function indicadores(db, q, hoje = iso(new Date())) {
  const cs = db.listar("cartao", c => c.quadro === q && !c.arquivado), ls = db.listar("lista", l => l.quadro === q && !l.arquivado), ids = new Set(ls.map(l => l.id)), v = cs.filter(c => ids.has(c.lista)), ab = v.filter(c => !c.feito);
  return { total: v.length, feitos: v.length - ab.length, atrasados: ab.filter(c => c.prazo && c.prazo < hoje).length, semana: ab.filter(c => c.prazo && c.prazo >= hoje && c.prazo <= somaDias(hoje, 7)).length, semPrazo: ab.filter(c => !c.prazo).length,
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
    const o = { quadro: q, lista: L[c.idList], titulo: t(c.name, 500) || "Sem título", texto: t(c.desc), ordem: i * 1000, arquivado: !!c.closed, feito: !!c.dueComplete, prazo: data(c.due), inicio: data(c.start), criado: Date.now() };
    for (const e of c.idLabels || []) if (E[e]) o["e_" + E[e]] = true;
    db.gravar("cartao", C[c.id] = novo(), o);
    for (const a of c.attachments || []) if (/^https?:\/\//i.test(a.url)) db.gravar("anexo", novo(), { cartao: C[c.id], nome: t(a.name || a.url, 200), url: t(a.url, 2000), ordem: 0 });
  });
  for (const k of j.checklists || []) if (C[k.idCard]) { db.gravar("checklist", K[k.id] = novo(), { cartao: C[k.idCard], nome: t(k.name, 80), ordem: k.pos || 0 }); for (const i of k.checkItems || []) db.gravar("item", novo(), { cartao: C[k.idCard], checklist: K[k.id], texto: t(i.name, 300), feito: i.state === "complete", ordem: i.pos || 0 }); }
  let notas = 0;
  for (const a of j.actions || []) if (a.type === "commentCard" && a.data && a.data.card && C[a.data.card.id]) { notas++; db.gravar("nota", novo(), { cartao: C[a.data.card.id], texto: t(((a.memberCreator && a.memberCreator.fullName) || "Alguém") + ": " + a.data.text), autor: eu, ordem: -new Date(a.date).getTime() }); }
  return { quadro: q, listas: Object.keys(L).length, cartoes: n, notas };
}
globalThis.Funcoes = { iso, deIso, somaDias, copiarCartao, copiarLista, copiarQuadro, moverTodos, ordenar, proxima, concluir, automatizar, aplicar, indicadores, csv, importar, historico, voltar };
})();
