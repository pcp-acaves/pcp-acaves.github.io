(() => {
"use strict";
const { Base, novoId } = Nucleo, { Demo, Drive, SemLogin, ler, por } = Nuvem, CFG = window.TRILHO_CONFIG, F = Funcoes;
const QS = new URLSearchParams(location.search), DEMO = QS.has("demo") || !CFG.CLIENT_ID || !CFG.PASTA;
const $ = s => document.querySelector(s);
const CORES = { brasa: ["#c8101a", "Urgente"], musgo: ["#1c7a3a", "Cliente"], lago: ["#1358a8", "Projeto"], ameixa: ["#6f2f9c", "Compra"], terra: ["#9a5200", "Fábrica"], pedra: ["#5a5a5a", "Esperando"] };
// Cria elemento; texto entra sempre como texto, nunca como HTML
function h(tag, at = {}, ...f) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(at)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (k === "value" || k === "checked") e[k] = v; else if (k === "cor") e.style.setProperty("--c", v); else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...f.flat().filter(x => x !== null && x !== undefined && x !== false));
  return e;
}
let ap, eu, db, nuvem, quadro = null, ficha = null, busca = "", dePessoa = "", novaEm = null, arrasto = null, sujo = false, estado = "", temporizador, apertado = false, pendente = false, faltou = false, autom = false, indice = {};
let visao = "quadro", filtro = { etiqueta: "", prazo: "" }, filtrosAbertos = false, tudoNaTabela = false, ordemTab = { c: "", s: 1 }, calRef = F.iso(new Date()), calModo = "mes", tempoRef = F.somaDias(calRef, -7), tempoPor = "lista", histMax = 100, regraNova = { quando: "entra", faz: "concluir" };
const nomeDe = id => (db.ler("pessoa", id) || {}).nome || "Alguém";
const iniciais = n => n.trim().split(/\s+/).map(x => x[0]).filter((_, i, l) => !i || i === l.length - 1).join("").toUpperCase();
const hoje = () => new Date().toLocaleDateString("sv");
const dia = p => p.split("-").reverse().slice(0, 2).join("/");
const listas = () => db.listar("lista", l => l.quadro === quadro && !l.arquivado);
const cartoes = l => db.listar("cartao", c => c.lista === l && !c.arquivado);
const marcados = (o, p) => Object.keys(o).filter(k => k.startsWith(p) && o[k] === true).map(k => k.slice(p.length));

const auto = (...a) => { autom = true; try { return F.automatizar(db, ...a); } finally { autom = false; } };
const limpo = t => (t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// filhos de um cartão (itens, comentários...), agrupados uma vez por desenho de tela
const filhos = (t, id) => (indice[t] ||= Map.groupBy ? Map.groupBy(db.listar(t), x => x.cartao) : db.listar(t).reduce((m, x) => m.set(x.cartao, [...(m.get(x.cartao) || []), x]), new Map())).get(id) || [];

/* ---------- gravação e sincronia ---------- */
// Toda mudança passa por aqui: grava, registra no histórico e agenda o envio
function guardar(f) {
  const reg = [], g = db.gravar;
  db.gravar = (tipo, id, cs) => { reg.push({ tipo, id, antes: db.ler(tipo, id), cs, auto: autom }); return g.call(db, tipo, id, cs); };
  try { f(); } finally { delete db.gravar; }
  for (const a of F.historico(db, reg)) db.gravar("acao", novoId(), { ...a, quem: eu });
  sujo = true;
  try { por((DEMO ? "trilhoDemo_meu_" : "trilho_meu_") + ap, db.exportar()); } catch { recado("Este navegador está sem espaço. As mudanças sobem para o Drive, mas não feche a página antes disso."); }
  desenhar(); clearTimeout(temporizador); temporizador = setTimeout(sincronizar, DEMO ? 50 : 1200);
}
let ocupado = false;
async function sincronizar() {
  if (ocupado) { clearTimeout(temporizador); temporizador = setTimeout(sincronizar, 500); return; }
  ocupado = true;
  try {
    let mudou = false;
    for (const a of await nuvem.baixar()) mudou = db.juntar(a) || mudou;
    if (sujo) { sujo = false; try { await nuvem.subir(db.exportar()); } catch (e) { sujo = true; throw e; } }
    estado = ""; rodarVencidos();
    if (mudou || faltou) desenhar();
  } catch (e) { estado = e instanceof SemLogin ? "login" : navigator.onLine ? "erro" : "fora"; }
  ocupado = false; avisar();
}
function avisar() {
  const a = $("#aviso"); a.replaceChildren();
  if (DEMO) a.append("Demonstração: os dados ficam só neste navegador. ");
  if (estado === "login") a.append("Seu acesso ao Google venceu. Suas mudanças estão guardadas neste aparelho.", h("button", { onclick: () => Drive.entrar(CFG) }, "Entrar de novo"));
  if (estado === "fora") a.append("Sem internet. Suas mudanças sobem quando a conexão voltar.");
  if (estado === "erro") a.append("Não consegui falar com o Drive. Vou tentar de novo sozinho.");
}
function recado(t, desfazer) {
  const r = $("#recado"); r.replaceChildren(t, ...(desfazer ? [h("button", { onclick: () => { desfazer(); r.replaceChildren(); } }, "Desfazer")] : []));
  clearTimeout(recado.t); recado.t = setTimeout(() => r.replaceChildren(), 6000);
}

/* ---------- telas ---------- */
function irPara(q) { location.hash = q ? "q=" + q : ""; }
function lerEndereco() {
  const p = new URLSearchParams(location.hash.slice(1)), q = p.get("q"), c = p.get("c");
  if (q !== quadro || !$("#topo").childNodes.length) { quadro = q; busca = ""; dePessoa = ""; filtro = { etiqueta: "", prazo: "" }; tudoNaTabela = false; }
  visao = VISOES[p.get("v")] ? p.get("v") : "quadro"; novaEm = null; histMax = 100;
  ficha = c && db.ler("cartao", c) ? { tipo: "cartao", id: c } : null; topo(); desenhar();
}
function topo() {
  $("#topo").replaceChildren(h("button", { class: "marca", onclick: () => irPara(""), title: "Ver todos os quadros" }, "PCP AC AVES"),
    ...(quadro ? [h("input", { type: "search", placeholder: "Buscar cartão", "aria-label": "Buscar cartão", value: busca, oninput: e => { busca = e.target.value; desenhar(); } })] : [h("span", { style: "margin-left:auto" })]),
    h("button", { class: "tb", id: "btAvisos", onclick: verAvisos }, "Avisos"), h("button", { class: "tb", onclick: () => { ficha = { tipo: "visual" }; telaFicha(); } }, "Visual"), h("span", { class: "eu" }, nomeDe(eu)));
}
function desenhar() {
  indice = {};
  if (arrasto) return;
  if (apertado) { pendente = true; return; }   // redesenhar entre apertar e soltar faria o clique se perder
  const q = quadro && db.ler("quadro", quadro);
  // não troca a tela enquanto a pessoa escreve nela
  const at = document.activeElement, escreve = onde => $(onde).contains(at) && /INPUT|TEXTAREA/.test(at.tagName) && at.type !== "checkbox" && at.id !== "novoCartao";
  faltou = escreve("#tela") || escreve("#ficha");   // o que ficou sem atualizar é refeito quando a pessoa sair do campo
  if (!escreve("#tela")) q ? telaQuadro(q) : telaInicio();
  if (!escreve("#ficha")) telaFicha();
  const b = $("#btAvisos"); if (b) { const n = avisos().novos; b.textContent = "Avisos" + (n ? " (" + n + ")" : ""); b.classList.toggle("tem", n > 0); }
}
const soltar = () => document.activeElement && document.activeElement.blur();
function telaInicio() {
  const vivos = db.listar("quadro", q => !q.arquivado).sort((a, b) => !!b["f_" + eu] - !!a["f_" + eu]), meus = db.listar("cartao", c => c["r_" + eu] === true && !c.feito && !c.arquivado && !(db.ler("lista", c.lista) || {}).arquivado && !(db.ler("quadro", c.quadro) || {}).arquivado).sort((a, b) => (a.prazo || "9999").localeCompare(b.prazo || "9999")), arq = db.listar("quadro", q => q.arquivado);
  const linha = q => h("li", {}, h("button", { class: "abre", onclick: () => q.arquivado ? guardar(() => db.gravar("quadro", q.id, { arquivado: false })) : irPara(q.id) }, q.nome || "Sem nome", h("small", {}, (q["f_" + eu] ? "Favorito, " : "") + (q.modelo ? "modelo, " : ""), q.arquivado ? "Restaurar" : db.listar("lista", l => l.quadro === q.id && !l.arquivado).length + " listas")));
  $("#tela").replaceChildren(h("section", { class: "inicio" }, h("h1", {}, "Quadros"),
    h("form", { onsubmit: e => { e.preventDefault(); const n = e.target.n.value.trim(); if (!n) return; soltar(); const id = novoId(); guardar(() => { db.gravar("quadro", id, { nome: n, ordem: Date.now() }); ["A fazer", "Fazendo", "Pronto"].forEach((x, i) => db.gravar("lista", novoId(), { quadro: id, nome: x, ordem: i * 1000 })); }); irPara(id); } },
      h("input", { name: "n", placeholder: "Nome do quadro novo", "aria-label": "Nome do quadro novo", maxlength: 80 }), h("button", { class: "cheio" }, "Criar")),
    vivos.length ? h("ul", { class: "quadros" }, vivos.map(linha)) : h("p", { class: "vazio" }, "Nenhum quadro ainda. Crie o primeiro acima."),
    h("label", { class: "campo importar" }, "Trazer um quadro do Trello (arquivo JSON exportado por ele)", h("input", { type: "file", accept: ".json,application/json", onchange: trazer })),
    h("h2", { style: "margin-top:28px" }, "Meus cartões"), meus.length ? h("ul", { class: "quadros" }, meus.map(c => h("li", {}, h("button", { class: "abre", onclick: () => { location.hash = "q=" + c.quadro + "&c=" + c.id; } }, c.titulo, h("small", { class: atrasado(c) ? "atrasado" : "" }, (c.prazo ? (atrasado(c) ? "Atrasado, " : "Prazo ") + data(c.prazo) + ", " : "") + (db.ler("quadro", c.quadro) || {}).nome))))) : h("p", { class: "vazio" }, "Nenhum cartão aberto com você como responsável."),
    arq.length ? h("details", { style: "margin-top:24px" }, h("summary", {}, "Arquivados (" + arq.length + ")"), h("ul", { class: "quadros" }, arq.map(linha))) : null));
}
async function trazer(e) {
  const a = e.target.files[0]; if (!a) return; soltar();
  try { const j = JSON.parse(await a.text()); let r; guardar(() => { r = F.importar(db, j, eu); }); irPara(r.quadro); recado("Quadro trazido: " + r.listas + " listas, " + r.cartoes + " cartões e " + r.notas + " comentários."); }
  catch { recado("Este arquivo não é um quadro exportado do Trello em JSON."); }
}
function passa(c) {
  if (dePessoa && c["r_" + dePessoa] !== true) return false;
  if (filtro.etiqueta && c["e_" + filtro.etiqueta] !== true) return false;
  const p = filtro.prazo, d = hoje();
  if (p && !{ atrasado: atrasado(c), hoje: c.prazo === d, semana: c.prazo && c.prazo >= d && c.prazo <= F.somaDias(d, 7), sem: !c.prazo, aberto: !c.feito, feito: c.feito }[p]) return false;
  const b = limpo(busca.trim());
  return !b || limpo([c.titulo, c.texto, ...etiquetas(c.quadro).filter(t => c["e_" + t.id]).map(t => t.nome)].join(" ")).includes(b);
}
function telaQuadro(q) {
  if (visao !== "quadro") {
    const a = $(".visao"), y = a && a.dataset.v === visao ? a.scrollTop : 0, r = a && a.querySelector(".rolax"), x = r ? r.scrollLeft : 0;
    const corpo = h("div", { class: "visao", "data-v": visao }, { tabela: visaoTabela, calendario: visaoCalendario, tempo: visaoTempo, painel: visaoPainel, locais: visaoLocais, regras: visaoRegras, historico: visaoHistorico }[visao]());
    $("#tela").replaceChildren(h("div", { class: "barra" }, h("h1", {}, q.nome), ...(["painel", "regras", "historico"].includes(visao) ? [] : filtros()), h("button", { onclick: () => { ficha = { tipo: "quadro" }; telaFicha(); } }, "Ajustes")), abas(), corpo);
    corpo.scrollTop = y; const n = corpo.querySelector(".rolax"); if (n) n.scrollLeft = x; return;
  }
  const nc = $("#novoCartao"), rasc = nc && novaEm ? { v: nc.value, a: nc.selectionStart, b: nc.selectionEnd, foco: document.activeElement === nc } : null;
  const antes = $(".linha"), x = antes && antes.dataset.q === quadro ? antes.scrollLeft : 0, y0 = antes && antes.dataset.q === quadro ? antes.scrollTop : 0, ys = {};
  document.querySelectorAll(".pilha").forEach(p => ys[p.dataset.lista] = p.scrollTop);
  const ls = listas();
  const linha = h("div", { class: "linha", "data-q": quadro }, ls.map((l, i) => via(l, i, ls)),
    h("section", { class: "via" }, h("div", { class: "estacao" }), h("form", { onsubmit: e => { e.preventDefault(); const n = e.target.n.value.trim(); if (!n) return; soltar(); guardar(() => db.posicionar("lista", novoId(), listas(), ls.length, { quadro, nome: n })); } }, h("input", { name: "n", placeholder: "Nova lista", "aria-label": "Nome da nova lista", maxlength: 80 }), h("div", {}, h("button", {}, "Adicionar lista")))));
  $("#tela").replaceChildren(h("div", { class: "barra" }, h("h1", {}, q.nome),
    ...filtros(),
    h("button", { onclick: () => { ficha = { tipo: "quadro" }; telaFicha(); } }, "Ajustes")), abas(), linha);
  linha.scrollLeft = x; linha.scrollTop = y0; document.querySelectorAll(".pilha").forEach(p => p.scrollTop = ys[p.dataset.lista] || 0);
  if (novaEm) { const t = $("#novoCartao"); if (t) { if (rasc) t.value = rasc.v; if (!rasc || rasc.foco) t.focus({ preventScroll: true }); if (rasc) t.setSelectionRange(rasc.a, rasc.b); } }
}
function via(l, i, ls) {
  const cs = cartoes(l.id), vis = cs.filter(passa);
  const criar = e => { e.preventDefault(); const t = $("#novoCartao"), v = t.value.trim(); if (!v) return; t.value = ""; guardar(() => { const id = novoId(); db.posicionar("cartao", id, cs, cs.length, { titulo: v, lista: l.id, quadro, criado: Date.now() }); auto("criado", id, l.id); }); const p = document.querySelector(`[data-lista="${l.id}"]`); if (p) p.scrollTop = p.scrollHeight; };
  if (l.fechada) return h("section", { class: "via recolhida", "aria-label": l.nome }, h("div", { class: "estacao" }), h("button", { class: "liso", onclick: () => guardar(() => db.gravar("lista", l.id, { fechada: false })) }, l.nome + " (" + cs.length + ")"));
  const cheia = l.limite && cs.length > l.limite;
  return h("section", { class: "via" + (cheia ? " cheia" : ""), "aria-label": l.nome }, h("div", { class: "estacao" }),
    h("header", {}, h("h2", {}, l.nome, h("span", { class: "n" }, cheia ? cs.length + " (limite " + l.limite + ")" : vis.length === cs.length ? cs.length : vis.length + " de " + cs.length)), h("button", { class: "liso", "aria-label": "Opções da lista " + l.nome, onclick: () => { ficha = { tipo: "lista", id: l.id }; telaFicha(); } }, "⋯")),
    h("div", { class: "pilha", "data-lista": l.id }, vis.map(peca)),
    novaEm === l.id ? h("form", { onsubmit: criar }, h("textarea", { id: "novoCartao", "aria-label": "Título do cartão", placeholder: "O que precisa ser feito?", maxlength: 500, onkeydown: e => { if (e.key === "Enter" && !e.shiftKey) criar(e); if (e.key === "Escape") { novaEm = null; soltar(); desenhar(); } } }), h("div", {}, h("button", { class: "cheio" }, "Adicionar"), h("button", { type: "button", class: "liso", onclick: () => { novaEm = null; desenhar(); } }, "Fechar")))
      : h("button", { class: "liso novo", onclick: () => { const t = $("#novoCartao"); if (t) t.remove(); novaEm = l.id; desenhar(); } }, "+ Cartão"));
}
function peca(c) {
  const its = filhos("item", c.id), notas = filhos("nota", c.id).length, gente = marcados(c, "r_");
  const tags = etiquetas(c.quadro).filter(t => c["e_" + t.id]), votos = marcados(c, "v_").length, anexos = filhos("anexo", c.id).length, ct = (tags[0] || {}).cor || (CORES[c.capa] || [])[0];
  return h("div", { class: "cartao" + (c.feito ? " feito" : ""), "data-id": c.id, style: (ct ? "--ct:" + ct + ";" : "") + (its.length ? "--p:" + its.filter(i => i.feito).length / its.length : "") || null, tabindex: 0, role: "button", onkeydown: e => { if (e.key === "Enter") abrir(c.id); }, onpointerdown: e => pegar(e, c.id), oncontextmenu: e => e.pointerType !== "mouse" && e.preventDefault() },
    c.capa && CORES[c.capa] ? h("div", { class: "capa", cor: CORES[c.capa][0] }) : null, tags.length ? h("div", { class: "tags" }, tags.map(t => h("span", { class: "tag", cor: t.cor }, t.nome))) : null,
    h("div", { class: "nome" }, c.titulo),
    c.prazo || its.length || notas || gente.length || votos || anexos || c.modelo ? h("div", { class: "pe" }, c.prazo ? h("span", { class: !c.feito && c.prazo < hoje() ? "atrasado" : "" }, (!c.feito && c.prazo < hoje() ? "Atrasado " : "Prazo ") + dia(c.prazo)) : null, its.length ? h("span", {}, "✓ " + its.filter(i => i.feito).length + "/" + its.length) : null, notas ? h("span", {}, notas + (notas > 1 ? " comentários" : " comentário")) : null, anexos ? h("span", {}, anexos + (anexos > 1 ? " anexos" : " anexo")) : null, votos ? h("span", {}, votos + (votos > 1 ? " votos" : " voto")) : null, c.modelo ? h("span", {}, "Modelo") : null, h("span", { class: "gente" }, gente.map(p => h("span", { class: "ini", title: nomeDe(p) }, iniciais(nomeDe(p)))))) : null,
    its.length ? h("i", { class: "med", "aria-hidden": "true" }) : null);
}
function abrir(id) { ficha = { tipo: "cartao", id }; telaFicha(); $("#ficha .fechar").focus(); }
function fechar() { soltar(); ficha = null; desenhar(); }

/* ---------- ficha lateral ---------- */
function telaFicha() {
  const f = $("#ficha"), y = f.scrollTop; f.hidden = !ficha; if (!ficha) return f.replaceChildren();
  const x = h("button", { class: "fechar", onclick: fechar }, "Fechar");
  const livre = { avisos: fichaAvisos, visual: fichaVisual }[ficha.tipo];
  if (livre) { f.replaceChildren(...livre(null, x)); f.scrollTop = y; return; }
  const o = ficha.tipo === "quadro" ? db.ler("quadro", quadro) : db.ler(ficha.tipo, ficha.id);
  if (!o) { ficha = null; f.hidden = true; return; }
  f.replaceChildren(...{ cartao: fichaCartao, lista: fichaLista, quadro: fichaQuadro }[ficha.tipo](o, x)); f.scrollTop = y;
}
const campo = (tipo, o, c) => e => { const v = e.target.value.trim(); if (v !== (o[c] || "") && (v || !["titulo", "nome"].includes(c))) guardar(() => db.gravar(tipo, o.id, { [c]: v })); };
const etiquetas = q => [...Object.entries(CORES).map(([id, [cor, nome]]) => ({ id, cor, nome: (db.ler("quadro", q) || {})["tag_" + id] || nome, fixa: true })), ...db.listar("etiqueta", e => e.quadro === q)];
const nomeLista = id => (db.ler("lista", id) || {}).nome || "lista";
// Tudo que muda um cartão de lista passa por aqui: histórico e automações juntos
function mudarLista(id, lista, i) {
  const antes = db.ler("cartao", id).lista, d = cartoes(lista).filter(c => c.id !== id), q = db.ler("lista", lista).quadro;
  db.posicionar("cartao", id, d, i === undefined ? d.length : i, { lista, quadro: q });
  if (antes !== lista) { auto("entra", id, lista); }
}
function marcarFeito(id, sim) { const n = F.concluir(db, id, sim); if (sim) auto("concluido", id); if (n) recado("Próxima repetição criada para " + dia(db.ler("cartao", n).prazo) + "."); }
// Texto com links clicáveis; só http e https viram link
const comLinks = t => String(t).split(/(https?:\/\/[^\s<>"]+)/).map((p, i) => i % 2 ? h("a", { href: p, target: "_blank", rel: "noopener noreferrer" }, p) : p);
const secao = (t, ...f) => [h("h3", {}, t), ...f];
const linhaForm = (nome, dica, botao, faz, max = 300) => h("form", { class: "junto", onsubmit: e => { e.preventDefault(); const v = e.target[nome].value.trim(); if (!v) return; soltar(); if (faz(v) === false) return; const r = $("#ficha [name=" + nome + "]"); if (r) r.focus(); } }, h("input", { name: nome, placeholder: dica, "aria-label": dica, maxlength: max }), h("button", {}, botao));

function fichaCartao(c, x) {
  const g = cs => guardar(() => db.gravar("cartao", c.id, cs)), todos = db.listar("item", i => i.cartao === c.id), mesma = cartoes(c.lista), pos = mesma.findIndex(k => k.id === c.id);
  const mover = d => guardar(() => db.posicionar("cartao", c.id, mesma, pos + d)), ks = db.listar("checklist", k => k.cartao === c.id), soltos = todos.filter(i => !ks.some(k => k.id === i.checklist));
  const marca = (k, evento, id, sim) => guardar(() => { db.gravar("cartao", c.id, { [k]: sim }); if (sim && evento) auto(evento, c.id, id); });
  const item = i => h("div", { class: "item" }, h("input", { type: "checkbox", checked: !!i.feito, "aria-label": i.texto, onchange: e => guardar(() => { db.gravar("item", i.id, { feito: e.target.checked }); const t = db.listar("item", k => k.cartao === c.id); if (e.target.checked && t.every(k => k.feito)) auto("checklist", c.id); }) }), h("span", {}, i.texto, i.prazo ? " (até " + dia(i.prazo) + ")" : "", i.pessoa ? ", " + nomeDe(i.pessoa) : ""),
    h("select", { class: "mini", "aria-label": "Opções de " + i.texto, onchange: e => { const v = e.target.value; soltar(); guardar(() => { if (v === "tirar") db.gravar("item", i.id, { apagado: true }); else if (v === "cartao") { const d = cartoes(c.lista); db.posicionar("cartao", novoId(), d, d.length, { titulo: i.texto, lista: c.lista, quadro: c.quadro, criado: Date.now(), prazo: i.prazo || null }); db.gravar("item", i.id, { apagado: true }); } else if (v.startsWith("p:")) db.gravar("item", i.id, { pessoa: v.slice(2) || null }); else if (v.startsWith("d:")) db.gravar("item", i.id, { prazo: F.somaDias(hoje(), Number(v.slice(2))) }); }); } },
      h("option", { value: "" }, "Opções"), h("option", { value: "cartao" }, "Virar cartão"), db.listar("pessoa").map(p => h("option", { value: "p:" + p.id }, "Dar para " + p.nome)), [["0", "Para hoje"], ["1", "Para amanhã"], ["7", "Para daqui a 7 dias"]].map(([d, t]) => h("option", { value: "d:" + d }, t)), h("option", { value: "tirar" }, "Tirar")));
  const bloco = (k, its) => [h("div", { class: "cabk" }, h("h3", {}, (k ? k.nome : "Checklist") + (its.length ? " (" + its.filter(i => i.feito).length + " de " + its.length + ")" : "")), k ? h("button", { class: "liso", onclick: () => { guardar(() => { db.gravar("checklist", k.id, { apagado: true }); its.forEach(i => db.gravar("item", i.id, { apagado: true })); }); recado("Checklist tirada.", () => guardar(() => { db.gravar("checklist", k.id, { apagado: false }); its.forEach(i => db.gravar("item", i.id, { apagado: false })); })); } }, "Tirar") : null),
    its.length ? h("progress", { max: its.length, value: its.filter(i => i.feito).length }) : null, ...its.map(item), linhaForm("t" + (k ? k.id.slice(0, 6) : ""), "Novo item", "Adicionar", v => guardar(() => db.posicionar("item", novoId(), its, its.length, { cartao: c.id, checklist: k ? k.id : null, texto: v })))];
  const cps = db.listar("campo", k => k.quadro === c.quadro), votos = marcados(c, "v_"), botoes = db.listar("regra", r => r.quadro === c.quadro && r.quando === "botao" && r.ativa !== false), anexos = db.listar("anexo", a => a.cartao === c.id);
  const destinos = db.listar("quadro", q => !q.arquivado).flatMap(q => db.listar("lista", l => l.quadro === q.id && !l.arquivado).map(l => ({ id: l.id, nome: (q.id === c.quadro ? "" : q.nome + ": ") + l.nome, aqui: q.id === c.quadro }))).sort((a, b) => b.aqui - a.aqui);
  return [h("div", { class: "cab" }, h("textarea", { rows: 1, "aria-label": "Título", maxlength: 500, onchange: campo("cartao", c, "titulo"), value: c.titulo }), x),
    h("label", { class: "cheque" }, h("input", { type: "checkbox", checked: !!c.feito, onchange: e => guardar(() => marcarFeito(c.id, e.target.checked)) }), "Concluído"),
    h("div", { class: "dupla" }, h("label", {}, "Lista", h("select", { onchange: e => { const v = e.target.value; soltar(); guardar(() => mudarLista(c.id, v)); } }, destinos.map(l => h("option", { value: l.id, selected: l.id === c.lista }, l.nome)))),
      h("label", {}, "Repetir", h("select", { onchange: e => { const v = e.target.value; soltar(); g({ repete: v || null }); if (v && !c.prazo) recado("Coloque um prazo para a repetição funcionar."); } }, [["", "Não repete"], ["dia", "Todo dia"], ["semana", "Toda semana"], ["mes", "Todo mês"]].map(([v, t]) => h("option", { value: v, selected: v === (c.repete || "") }, t)))),
      ...[["inicio", "Começo"], ["prazo", "Prazo"]].map(([k, t]) => h("label", {}, t, h("input", { type: "date", value: c[k] || "", onchange: e => { const v = e.target.value; soltar(); guardar(() => { db.gravar("cartao", c.id, { [k]: v || null }); }); } })))),
    h("div", { class: "junto" }, h("button", { disabled: pos <= 0, onclick: () => mover(-1) }, "Subir"), h("button", { disabled: pos >= mesma.length - 1, onclick: () => mover(1) }, "Descer"), h("button", { "aria-pressed": String(c["s_" + eu] === true), onclick: () => g({ ["s_" + eu]: c["s_" + eu] !== true }) }, c["s_" + eu] ? "Seguindo" : "Seguir"), h("button", { "aria-pressed": String(c["v_" + eu] === true), onclick: () => g({ ["v_" + eu]: c["v_" + eu] !== true }) }, "Votar" + (votos.length ? " (" + votos.length + ")" : ""))),
    ...(botoes.length ? [h("div", { class: "escolhas", style: "margin-top:10px" }, botoes.map(r => h("button", { onclick: () => guardar(() => { autom = true; try { F.aplicar(db, r, c.id); } finally { autom = false; } }) }, r.rotulo)))] : []),
    ...secao("Responsáveis", h("div", { class: "escolhas" }, db.listar("pessoa").map(p => h("button", { "aria-pressed": String(c["r_" + p.id] === true), onclick: () => marca("r_" + p.id, null, p.id, c["r_" + p.id] !== true) }, p.nome)))),
    ...secao("Etiquetas", h("div", { class: "escolhas" }, etiquetas(c.quadro).map(t => h("button", { cor: t.cor, "aria-pressed": String(c["e_" + t.id] === true), onclick: () => marca("e_" + t.id, "etiqueta", t.id, c["e_" + t.id] !== true) }, t.nome)))),
    ...secao("Detalhes", h("textarea", { "aria-label": "Detalhes", maxlength: 15000, placeholder: "Medidas, material, contato...", value: c.texto || "", onchange: campo("cartao", c, "texto") }), /https?:\/\//.test(c.texto || "") ? h("p", { class: "links" }, comLinks(c.texto)) : null),
    ...secao("Local", h("input", { "aria-label": "Local", placeholder: "Cidade ou endereço", maxlength: 200, value: c.local || "", onchange: campo("cartao", c, "local") }), c.local ? h("p", { class: "links" }, h("a", { href: mapa(c.local), target: "_blank", rel: "noopener noreferrer" }, "Abrir no Google Maps")) : null),
    ...(cps.length ? secao("Campos", h("div", { class: "dupla" }, cps.map(k => { const v = c["c_" + k.id], muda = n => g({ ["c_" + k.id]: n });
      return h("label", {}, k.nome, k.tipo === "sim" ? h("input", { type: "checkbox", checked: v === true, onchange: e => muda(e.target.checked) }) : k.tipo === "lista" ? h("select", { onchange: e => { const n = e.target.value; soltar(); muda(n || null); } }, ["", ...String(k.opcoes || "").split("\n").filter(Boolean)].map(o => h("option", { value: o, selected: o === (v || "") }, o || "-"))) : h("input", { type: { numero: "number", data: "date" }[k.tipo] || "text", step: "any", value: v ?? "", maxlength: 500, onchange: e => muda(e.target.value === "" ? null : k.tipo === "numero" ? Number(e.target.value) : e.target.value) })); }))) : []),
    ...(soltos.length || !ks.length ? bloco(null, soltos) : []), ...ks.flatMap(k => bloco(k, todos.filter(i => i.checklist === k.id))), linhaForm("nk", "Nome da checklist nova", "Criar checklist", v => guardar(() => db.gravar("checklist", novoId(), { cartao: c.id, nome: v, ordem: Date.now() })), 80),
    ...secao("Anexos", ...anexos.map(a => h("div", { class: "item" }, h("a", { href: /^https?:\/\//i.test(a.url) ? a.url : null, target: "_blank", rel: "noopener noreferrer" }, a.nome), h("button", { class: "liso", onclick: () => { guardar(() => db.gravar("anexo", a.id, { apagado: true })); recado("Anexo tirado.", () => guardar(() => db.gravar("anexo", a.id, { apagado: false }))); } }, "Tirar"))),
      linhaForm("lk", "Colar link do arquivo (Drive, site...)", "Anexar", v => { if (!/^https?:\/\/\S+$/i.test(v)) { recado("O link precisa começar com http:// ou https://"); return false; } guardar(() => { db.gravar("anexo", novoId(), { cartao: c.id, url: v, nome: decodeURIComponentOk(v.replace(/^https?:\/\//i, "")).slice(0, 80), ordem: Date.now() }); }); }, 2000)),
    h("label", { class: "campo", style: "margin-top:8px" }, "Ou escolher um arquivo deste aparelho", h("input", { type: "file", onchange: e => anexarArquivo(c.id, e.target) })),
    ...secao("Capa", h("div", { class: "escolhas" }, h("button", { "aria-pressed": String(!c.capa), onclick: () => g({ capa: null }) }, "Sem capa"), Object.entries(CORES).map(([k, [cor]]) => h("button", { class: "amostra", cor, title: "Capa " + (Object.keys(CORES).indexOf(k) + 1), "aria-label": "Capa " + (Object.keys(CORES).indexOf(k) + 1), "aria-pressed": String(c.capa === k), onclick: () => g({ capa: k }) })))),
    ...secao("Comentários", linhaForm("n", "Escrever comentário", "Enviar", v => guardar(() => db.gravar("nota", novoId(), { cartao: c.id, texto: v, autor: eu, ordem: -Date.now() })), 4000),
      ...db.listar("nota", n => n.cartao === c.id).map(n => h("div", { class: "nota" }, h("small", {}, nomeDe(n.autor) + ", " + quando(-n.ordem) + (n.editado ? " (editado)" : "")), h("div", {}, comLinks(n.texto)), h("button", { class: "liso", "aria-pressed": String(n["x_" + eu] === true), onclick: () => guardar(() => db.gravar("nota", n.id, { ["x_" + eu]: n["x_" + eu] !== true })) }, "Curtir" + (marcados(n, "x_").length ? " (" + marcados(n, "x_").length + ")" : "")), n.autor === eu ? h("div", {}, h("button", { class: "liso", onclick: () => { const v = prompt("Mudar o comentário", n.texto); if (v && v.trim() && v !== n.texto) guardar(() => db.gravar("nota", n.id, { texto: v.trim().slice(0, 4000), editado: true })); } }, "Mudar"), h("button", { class: "liso", onclick: () => { guardar(() => db.gravar("nota", n.id, { apagado: true })); recado("Comentário apagado.", () => guardar(() => db.gravar("nota", n.id, { apagado: false }))); } }, "Apagar")) : null))),
    h("details", { open: ficha.hist, ontoggle: e => { if (ficha) ficha.hist = e.target.open; } }, h("summary", {}, "Histórico"), db.listar("acao", a => a.cartao === c.id).slice(0, 100).map(a => linhaAcao(a))),
    h("div", { class: "acoes" }, h("button", { onclick: () => { let n; guardar(() => { n = F.copiarCartao(db, c.id, { titulo: c.titulo + " (cópia)", criado: Date.now(), feito: false }, (c.ordem || 0) + .5); }); abrir(n); } }, "Copiar cartão"), h("button", { "aria-pressed": String(!!c.modelo), onclick: () => g({ modelo: !c.modelo }) }, c.modelo ? "É um modelo" : "Usar como modelo"),
      h("button", { onclick: async () => { try { await navigator.clipboard.writeText(location.origin + location.pathname + "#q=" + c.quadro + "&c=" + c.id); recado("Link do cartão copiado."); } catch { recado("O navegador não deixou copiar o link."); } } }, "Copiar link"), h("button", { onclick: () => { arquivar("cartao", c.id, "Cartão arquivado."); } }, "Arquivar cartão"))].flat();
}
async function anexarArquivo(id, campo) {
  const a = campo.files[0]; if (!a) return; soltar();
  if (DEMO) return recado("Na demonstração não dá para mandar arquivo. No programa ligado ao Drive, dá.");
  if (a.size > 50e6) return recado("O arquivo passa de 50 MB. Coloque no Drive e cole o link.");
  recado("Mandando " + a.name + " para o Drive...");
  try { const url = await nuvem.anexar(a); guardar(() => db.gravar("anexo", novoId(), { cartao: id, url, nome: a.name.slice(0, 200), ordem: Date.now() })); recado("Arquivo anexado."); }
  catch (e) { recado(e instanceof SemLogin ? "Seu acesso ao Google venceu. Entre de novo e anexe outra vez." : "Não consegui mandar o arquivo. Confira a internet e tente de novo."); }
}
const decodeURIComponentOk = t => { try { return decodeURIComponent(t); } catch { return t; } };
const quando = t => new Date(t).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
function arquivar(tipo, id, t) { soltar(); ficha = null; guardar(() => db.gravar(tipo, id, { arquivado: true })); recado(t, () => guardar(() => db.gravar(tipo, id, { arquivado: false }))); }
function fichaLista(l, x) {
  const ls = listas(), i = ls.findIndex(k => k.id === l.id), m = d => guardar(() => db.posicionar("lista", l.id, ls, i + d)), cs = cartoes(l.id);
  const escolhe = (rotulo, ops, faz) => h("label", { class: "campo" }, rotulo, h("select", { onchange: e => { const v = e.target.value; soltar(); if (v) faz(v); } }, h("option", { value: "" }, "Escolher"), ops.map(([v, t]) => h("option", { value: v }, t))));
  return [h("div", { class: "cab" }, h("textarea", { rows: 1, "aria-label": "Nome da lista", maxlength: 80, value: l.nome, onchange: campo("lista", l, "nome") }), x),
    h("div", { class: "acoes" }, h("button", { disabled: i <= 0, onclick: () => m(-1) }, "Mover para a esquerda"), h("button", { disabled: i >= ls.length - 1, onclick: () => m(1) }, "Mover para a direita"), h("button", { onclick: () => { guardar(() => F.copiarLista(db, l.id, { nome: l.nome + " (cópia)" })); fechar(); } }, "Copiar lista"), h("button", { "aria-pressed": String(!!l.fechada), onclick: () => guardar(() => db.gravar("lista", l.id, { fechada: !l.fechada })) }, l.fechada ? "Abrir lista" : "Recolher lista")),
    h("div", { class: "pilhaf" }, h("label", { class: "campo" }, "Limite de cartões (0 = sem limite)", h("input", { type: "number", min: 0, max: 999, value: l.limite || 0, onchange: e => guardar(() => db.gravar("lista", l.id, { limite: Math.max(0, Math.round(Number(e.target.value) || 0)) })) })),
      escolhe("Ordenar cartões por", [["prazo", "Prazo mais perto"], ["nome", "Nome"], ["novo", "Mais novos"], ["antigo", "Mais antigos"], ["votos", "Mais votados"]], v => guardar(() => F.ordenar(db, l.id, v))),
      escolhe("Levar todos os cartões para", ls.filter(k => k.id !== l.id).map(k => [k.id, k.nome]), v => { guardar(() => F.moverTodos(db, l.id, v)); recado(cs.length + " cartões movidos."); }),
      escolhe("Levar a lista para outro quadro", db.listar("quadro", q => !q.arquivado && q.id !== quadro).map(q => [q.id, q.nome]), v => { guardar(() => { db.gravar("lista", l.id, { quadro: v, ordem: Date.now() }); db.listar("cartao", c => c.lista === l.id).forEach(c => db.gravar("cartao", c.id, { quadro: v })); }); fechar(); })),
    h("div", { class: "acoes" }, h("button", { disabled: !cs.length, onclick: () => { guardar(() => cs.forEach(c => db.gravar("cartao", c.id, { arquivado: true }))); recado(cs.length + " cartões arquivados.", () => guardar(() => cs.forEach(c => db.gravar("cartao", c.id, { arquivado: false })))); } }, "Arquivar todos os cartões"), h("button", { onclick: () => arquivar("lista", l.id, "Lista arquivada com os cartões dela.") }, "Arquivar lista"))];
}
function baixar(nome, texto, tipo) { const a = h("a", { href: URL.createObjectURL(new Blob([texto], { type: tipo })), download: nome.replace(/[\\/:*?"<>|]/g, "-") }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
function planilha(q) {
  const cps = db.listar("campo", k => k.quadro === q.id), et = etiquetas(q.id);
  return F.csv([["Lista", "Cartão", "Responsáveis", "Etiquetas", "Começo", "Prazo", "Concluído", "Detalhes", ...cps.map(k => k.nome)], ...listas().flatMap(l => cartoes(l.id).map(c => [l.nome, c.titulo, marcados(c, "r_").map(nomeDe).join(", "), et.filter(t => c["e_" + t.id]).map(t => t.nome).join(", "), c.inicio, c.prazo, c.feito ? "Sim" : "Não", c.texto, ...cps.map(k => c["c_" + k.id] === true ? "Sim" : c["c_" + k.id])]))]);
}
function fichaQuadro(q, x) {
  const volta = (tipo, o, n) => h("div", { class: "item" }, h("span", {}, n), h("button", { onclick: () => guardar(() => db.gravar(tipo, o.id, { arquivado: false })) }, "Restaurar"));
  const la = db.listar("lista", l => l.quadro === q.id && l.arquivado), ca = db.listar("cartao", c => c.quadro === q.id && c.arquivado), g = o => guardar(() => db.gravar("quadro", q.id, o));
  const tira = (tipo, o, t) => h("button", { class: "liso", onclick: () => { guardar(() => db.gravar(tipo, o.id, { apagado: true })); recado(t, () => guardar(() => db.gravar(tipo, o.id, { apagado: false }))); } }, "Tirar");
  return [h("div", { class: "cab" }, h("textarea", { rows: 1, "aria-label": "Nome do quadro", maxlength: 80, value: q.nome, onchange: campo("quadro", q, "nome") }), x),
    h("textarea", { "aria-label": "Sobre o quadro", placeholder: "Para que serve este quadro?", maxlength: 4000, value: q.texto || "", onchange: campo("quadro", q, "texto") }),
    h("div", { class: "acoes" }, h("button", { "aria-pressed": String(q["f_" + eu] === true), onclick: () => g({ ["f_" + eu]: q["f_" + eu] !== true }) }, q["f_" + eu] ? "Nos favoritos" : "Favoritar"), h("button", { "aria-pressed": String(!!q.modelo), onclick: () => g({ modelo: !q.modelo }) }, q.modelo ? "É um modelo" : "Usar como modelo"), h("button", { onclick: () => { let n; soltar(); guardar(() => { n = F.copiarQuadro(db, q.id, q.nome + " (cópia)"); }); irPara(n); } }, "Copiar quadro"), h("button", { onclick: () => { let n; soltar(); guardar(() => { n = F.copiarQuadro(db, q.id, q.nome + " (novo)", false); }); irPara(n); } }, "Copiar só as listas"), h("button", { onclick: () => baixar(q.nome + ".csv", planilha(q), "text/csv;charset=utf-8") }, "Baixar planilha"), h("button", { onclick: () => { fechar(); setTimeout(() => window.print(), 100); } }, "Imprimir")),
    h("p", { class: "vazio" }, "Atalhos do teclado: / busca, N cria cartão, M mostra só os seus, Esc fecha."),
    ...secao("Etiquetas", ...etiquetas(q.id).map(t => h("div", { class: "junto" }, h("span", { class: "tag", cor: t.cor, style: "width:28px" }), h("input", { "aria-label": "Nome da etiqueta " + t.nome, value: t.nome, maxlength: 30, onchange: e => { const v = e.target.value.trim(); if (v) guardar(() => t.fixa ? db.gravar("quadro", q.id, { ["tag_" + t.id]: v }) : db.gravar("etiqueta", t.id, { nome: v })); } }), t.fixa ? null : tira("etiqueta", t, "Etiqueta tirada."))),
      linhaForm("ne", "Etiqueta nova", "Criar", v => guardar(() => { const n = db.listar("etiqueta", e => e.quadro === q.id).length; db.gravar("etiqueta", novoId(), { quadro: q.id, nome: v, cor: ["#34507a", "#8a3324", "#2f6b4f", "#6b4a86", "#806000", "#3b3f45"][n % 6], ordem: n }); }), 30)),
    ...secao("Campos dos cartões", ...db.listar("campo", k => k.quadro === q.id).map(k => h("div", { class: "item" }, h("span", {}, k.nome + " (" + ({ texto: "texto", numero: "número", data: "data", sim: "sim ou não", lista: "opções" }[k.tipo]) + ")"), tira("campo", k, "Campo tirado."))),
      h("form", { class: "pilhaf", onsubmit: e => { e.preventDefault(); const f = e.target, n = f.nc.value.trim(), tipo = f.tp.value, op = f.op.value.split(",").map(s => s.trim()).filter(Boolean).join("\n"); if (!n) return; if (tipo === "lista" && !op) return recado("Escreva as opções separadas por vírgula."); soltar(); guardar(() => db.gravar("campo", novoId(), { quadro: q.id, nome: n, tipo, opcoes: op || null, ordem: Date.now() })); } }, h("input", { name: "nc", placeholder: "Nome do campo (ex.: Nº da OP)", "aria-label": "Nome do campo", maxlength: 40 }), h("select", { name: "tp", "aria-label": "Tipo do campo" }, [["texto", "Texto"], ["numero", "Número"], ["data", "Data"], ["sim", "Sim ou não"], ["lista", "Lista de opções"]].map(([v, t]) => h("option", { value: v }, t))), h("input", { name: "op", placeholder: "Opções, separadas por vírgula", "aria-label": "Opções do campo", maxlength: 500 }), h("button", {}, "Criar campo"))),
    ...secao("Arquivados", ...(la.length + ca.length ? [...la.map(l => volta("lista", l, "Lista: " + l.nome)), ...ca.map(c => volta("cartao", c, c.titulo))] : [h("p", { class: "vazio" }, "Nada arquivado.")])),
    h("div", { class: "acoes" }, h("button", { onclick: () => { arquivar("quadro", q.id, "Quadro arquivado."); irPara(""); } }, "Arquivar quadro"))];
}

/* ---------- visões do quadro ---------- */
const VISOES = { quadro: "Quadro", tabela: "Tabela", calendario: "Calendário", tempo: "Linha do tempo", painel: "Painel", locais: "Locais", regras: "Automações", historico: "Histórico" };
const endereco = v => "q=" + quadro + (v && v !== "quadro" ? "&v=" + v : "");
const abas = () => h("nav", { class: "visoes", "aria-label": "Visões do quadro" }, Object.entries(VISOES).map(([k, t]) => h("button", { "aria-current": visao === k ? "page" : null, onclick: () => { location.hash = endereco(k); } }, t)));
const doQuadro = () => { const ls = new Map((visao === "tabela" && tudoNaTabela ? db.listar("lista", l => !l.arquivado && !(db.ler("quadro", l.quadro) || {}).arquivado) : listas()).map((l, i) => [l.id, { ...l, i }])); return db.listar("cartao", c => !c.arquivado && ls.has(c.lista) && passa(c)).sort((a, b) => ls.get(a.lista).i - ls.get(b.lista).i); };
const data = p => p ? p.split("-").reverse().join("/") : "";
const ligacao = c => h("button", { class: "abrec", onclick: () => abrir(c.id) }, c.titulo);
const escolha = (rotulo, valor, ops, faz) => h("select", { "aria-label": rotulo, onchange: e => { const v = e.target.value; soltar(); faz(v); } }, ops.map(([v, t]) => h("option", { value: v, selected: v === valor }, t)));
function filtros() {
  const n = [dePessoa, filtro.etiqueta, filtro.prazo].filter(Boolean).length;
  return [h("button", { "aria-expanded": String(filtrosAbertos), onclick: () => { filtrosAbertos = !filtrosAbertos; desenhar(); } }, "Filtrar" + (n ? " (" + n + ")" : "")),
    filtrosAbertos ? h("div", { class: "filtros" }, escolha("Pessoa", dePessoa, [["", "Todas as pessoas"], ...db.listar("pessoa").map(p => [p.id, p.nome])], v => { dePessoa = v; desenhar(); }), escolha("Etiqueta", filtro.etiqueta, [["", "Todas as etiquetas"], ...etiquetas(quadro).map(t => [t.id, t.nome])], v => { filtro.etiqueta = v; desenhar(); }),
      escolha("Prazo", filtro.prazo, [["", "Qualquer prazo"], ["atrasado", "Atrasados"], ["hoje", "Para hoje"], ["semana", "Próximos 7 dias"], ["sem", "Sem prazo"], ["aberto", "Não concluídos"], ["feito", "Concluídos"]], v => { filtro.prazo = v; desenhar(); }), n ? h("button", { class: "liso", onclick: () => { dePessoa = ""; filtro = { etiqueta: "", prazo: "" }; desenhar(); } }, "Limpar") : null) : null];
}
function visaoTabela() {
  const cols = [["feito", "Feito"], ["titulo", "Cartão"], ["lista", "Lista"], ["gente", "Responsáveis"], ["prazo", "Prazo"], ["etiqueta", "Etiquetas"]], nomes = c => ({ titulo: c.titulo, lista: (tudoNaTabela ? (db.ler("quadro", c.quadro) || {}).nome + ": " : "") + nomeLista(c.lista), gente: marcados(c, "r_").map(nomeDe).join(", "), prazo: c.prazo || "9999", etiqueta: etiquetas(c.quadro).filter(t => c["e_" + t.id]).map(t => t.nome).join(", "), feito: c.feito ? "1" : "0" });
  let l = doQuadro().map(c => [c, nomes(c)]); if (ordemTab.c) l.sort((a, b) => a[1][ordemTab.c].localeCompare(b[1][ordemTab.c], "pt-BR", { numeric: true }) * ordemTab.s);
  return [h("label", { class: "cheque" }, h("input", { type: "checkbox", checked: tudoNaTabela, onchange: e => { tudoNaTabela = e.target.checked; soltar(); desenhar(); } }), "Mostrar os cartões de todos os quadros"),
    l.length ? h("div", { class: "rolax" }, h("table", {}, h("thead", {}, h("tr", {}, cols.map(([k, t]) => h("th", { "aria-sort": ordemTab.c === k ? ordemTab.s > 0 ? "ascending" : "descending" : null }, h("button", { class: "liso", onclick: () => { ordemTab = { c: k, s: ordemTab.c === k ? -ordemTab.s : 1 }; desenhar(); } }, t))))),
      h("tbody", {}, l.map(([c, n]) => h("tr", { class: c.feito ? "feito" : "" }, h("td", {}, h("input", { type: "checkbox", checked: !!c.feito, "aria-label": "Concluir " + c.titulo, onchange: e => guardar(() => marcarFeito(c.id, e.target.checked)) })), h("td", {}, ligacao(c)), h("td", {}, n.lista), h("td", {}, n.gente), h("td", { class: atrasado(c) ? "atrasado" : "" }, data(c.prazo)), h("td", {}, n.etiqueta)))))) : h("p", { class: "vazio" }, "Nenhum cartão para mostrar.")];
}
const atrasado = c => !c.feito && c.prazo && c.prazo < hoje();
function visaoCalendario() {
  const ref = F.deIso(calRef), mes = calModo === "mes", ini = mes ? new Date(ref.getFullYear(), ref.getMonth(), 1) : ref, p0 = F.somaDias(F.iso(ini), -ini.getDay()), fimMes = new Date(ref.getFullYear(), ref.getMonth() + 1, 0), n = mes ? Math.ceil((ini.getDay() + fimMes.getDate()) / 7) * 7 : 7;
  const por = {}; for (const c of doQuadro()) if (c.prazo) (por[c.prazo] ||= []).push(c);
  const anda = s => { calRef = mes ? F.iso(new Date(ref.getFullYear(), ref.getMonth() + s, 1)) : F.somaDias(calRef, 7 * s); desenhar(); }, solta = d => e => { e.preventDefault(); const c = db.ler("cartao", e.dataTransfer.getData("text/plain")); if (!c || c.prazo === d) return; const dif = c.inicio && c.prazo ? Math.round((F.deIso(d) - F.deIso(c.prazo)) / 864e5) : 0; guardar(() => db.gravar("cartao", c.id, { prazo: d, ...(dif ? { inicio: F.somaDias(c.inicio, dif) } : {}) })); };
  return [h("div", { class: "barrinha" }, h("button", { "aria-label": mes ? "Mês anterior" : "Semana anterior", onclick: () => anda(-1) }, "‹"), h("h2", {}, mes ? ref.toLocaleDateString("pt-BR", { month: "long", year: "numeric" }) : data(p0) + " a " + data(F.somaDias(p0, 6))), h("button", { "aria-label": mes ? "Próximo mês" : "Próxima semana", onclick: () => anda(1) }, "›"), h("button", { onclick: () => { calRef = hoje(); desenhar(); } }, "Hoje"), escolha("Período", calModo, [["mes", "Mês"], ["semana", "Semana"]], v => { calModo = v; desenhar(); })),
    h("div", { class: "cal" }, ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map(t => h("div", { class: "cald" }, t)), Array.from({ length: n }, (_, i) => { const d = F.somaDias(p0, i), cs = por[d] || []; return h("div", { class: "calc" + (d === hoje() ? " hoje" : "") + (mes && F.deIso(d).getMonth() !== ref.getMonth() ? " fora" : "") + (cs.length ? "" : " nada"), ondragover: e => e.preventDefault(), ondrop: solta(d) }, h("small", {}, h("span", {}, F.deIso(d).getDate()), h("span", { class: "soc" }, F.deIso(d).toLocaleDateString("pt-BR", { weekday: "long" }))), cs.map(c => h("button", { class: "chip" + (c.feito ? " feito" : atrasado(c) ? " atrasado" : ""), draggable: "true", ondragstart: e => e.dataTransfer.setData("text/plain", c.id), onclick: () => abrir(c.id) }, c.titulo))); })),
    h("p", { class: "vazio" }, "Arraste um cartão para outro dia para mudar o prazo. No celular, abra o cartão.")];
}
function visaoTempo() {
  const N = 35, fim = F.somaDias(tempoRef, N - 1), cs = doQuadro().filter(c => c.prazo), dif = (a, b) => Math.round((F.deIso(a) - F.deIso(b)) / 864e5), dias = Array.from({ length: N }, (_, i) => F.somaDias(tempoRef, i));
  const grupos = tempoPor === "pessoa" ? [...db.listar("pessoa").map(p => [p.nome, cs.filter(c => c["r_" + p.id])]), ["Sem responsável", cs.filter(c => !marcados(c, "r_").length)]] : listas().map(l => [l.nome, cs.filter(c => c.lista === l.id)]);
  const vis = grupos.map(([n, l]) => [n, l.filter(c => (c.inicio || c.prazo) <= fim && c.prazo >= tempoRef)]).filter(([, l]) => l.length), sem = doQuadro().length - cs.length;
  return [h("div", { class: "barrinha" }, h("button", { "aria-label": "Voltar duas semanas", onclick: () => { tempoRef = F.somaDias(tempoRef, -14); desenhar(); } }, "‹"), h("h2", {}, data(tempoRef) + " a " + data(fim)), h("button", { "aria-label": "Avançar duas semanas", onclick: () => { tempoRef = F.somaDias(tempoRef, 14); desenhar(); } }, "›"), h("button", { onclick: () => { tempoRef = F.somaDias(hoje(), -7); desenhar(); } }, "Hoje"), escolha("Agrupar", tempoPor, [["lista", "Por lista"], ["pessoa", "Por pessoa"]], v => { tempoPor = v; desenhar(); })),
    vis.length ? h("div", { class: "rolax" }, h("div", { class: "lt" }, h("div", { class: "ltg" }, dias.map(d => h("span", { class: d === hoje() ? "hoje" : "" }, F.deIso(d).getDate()))), vis.map(([n, l]) => [h("h3", {}, n), l.map(c => { const a = Math.max(0, dif(c.inicio && c.inicio <= c.prazo ? c.inicio : c.prazo, tempoRef)), b = Math.min(N - 1, dif(c.prazo, tempoRef)); return h("div", { class: "ltg" }, h("button", { class: "chip" + (c.feito ? " feito" : atrasado(c) ? " atrasado" : ""), style: "grid-column:" + (a + 1) + "/" + (b + 2), title: c.titulo + ", até " + data(c.prazo), onclick: () => abrir(c.id) }, c.titulo)); })]).flat(2))) : h("p", { class: "vazio" }, "Nenhum cartão com prazo neste período."),
    sem ? h("p", { class: "vazio" }, sem + (sem > 1 ? " cartões estão" : " cartão está") + " sem prazo e não aparece" + (sem > 1 ? "m" : "") + " aqui.") : null];
}
function visaoPainel() {
  const i = F.indicadores(db, quadro), ab = i.total - i.feitos, pl = (n, a, b) => n + " " + (n === 1 ? a : b);
  const barras = (t, l) => { const m = Math.max(1, ...l.map(x => x[1])); return h("section", {}, h("h2", {}, t), l.map(([n, v]) => h("div", { class: "barrah" }, h("span", {}, n), h("i", {}, h("b", { style: "width:" + v / m * 100 + "%" })), h("span", {}, v)))); };
  const cs = db.listar("cartao", c => c.quadro === quadro && !c.arquivado && !c.feito);
  return [h("p", { class: "frase" }, pl(ab, "cartão aberto", "cartões abertos") + ", " + pl(i.atrasados, "atrasado", "atrasados") + " e " + pl(i.semana, "vence", "vencem") + " nos próximos 7 dias. " + pl(i.feitos, "já foi concluído", "já foram concluídos") + "."),
    h("div", { class: "painel" }, barras("Cartões em cada lista", i.listas), barras("Cartões abertos por pessoa", i.pessoas), barras("Cartões abertos por etiqueta", etiquetas(quadro).map(t => [t.nome, cs.filter(c => c["e_" + t.id]).length])), barras("Prazos dos cartões abertos", [["Atrasados", i.atrasados], ["Próximos 7 dias", i.semana], ["Mais para frente", ab - i.atrasados - i.semana - i.semPrazo], ["Sem prazo", i.semPrazo]]))];
}
function visaoLocais() {
  const g = new Map(); for (const c of doQuadro()) if (c.local) g.set(c.local, [...(g.get(c.local) || []), c]);
  return g.size ? [...g].sort((a, b) => a[0].localeCompare(b[0], "pt-BR")).map(([l, cs]) => h("section", { class: "grupo" }, h("h2", {}, l), h("a", { href: mapa(l), target: "_blank", rel: "noopener noreferrer" }, "Abrir no Google Maps"), cs.map(c => h("div", {}, ligacao(c))))) : [h("p", { class: "vazio" }, "Nenhum cartão tem local. Abra um cartão e preencha o campo Local com a cidade ou o endereço.")];
}
const mapa = l => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(l);

/* ---------- automações ---------- */
const QUANDO = { entra: "um cartão entrar na lista", criado: "um cartão for criado na lista", concluido: "um cartão for concluído", checklist: "a checklist do cartão ficar completa", etiqueta: "o cartão receber a etiqueta", vencido: "o prazo do cartão vencer", botao: "alguém apertar o botão no cartão" };
const FAZ = { mover: "mover para a lista", concluir: "marcar como concluído", etiqueta: "pôr a etiqueta", pessoa: "pôr como responsável", prazo: "marcar o prazo para daqui a quantos dias", checklist: "criar uma checklist com os itens", arquivar: "arquivar o cartão" };
function visaoRegras() {
  const L = listas().map(l => [l.id, l.nome]), E = etiquetas(quadro).map(t => [t.id, t.nome]), P = db.listar("pessoa").map(p => [p.id, p.nome]), R = regraNova, alvos = { entra: L, criado: L, etiqueta: E }[R.quando], valores = { mover: L, etiqueta: E, pessoa: P }[R.faz];
  const nome = (l, id) => (l.find(x => x[0] === id) || [])[1] || "";
  const salva = e => { e.preventDefault(); const f = e.target, alvo = f.alvo ? f.alvo.value.trim() : null, valor = f.valor ? f.valor.value.trim() : null;
    if (f.alvo && !alvo || f.valor && !valor) return recado("Preencha todos os campos da automação.");
    const n = (R.quando === "botao" ? "Botão " + alvo : "Quando " + QUANDO[R.quando] + (alvos ? " " + nome(alvos, alvo) : "")) + ", " + FAZ[R.faz].replace(" para daqui a quantos dias", "") + (valores ? " " + nome(valores, valor) : R.faz === "prazo" ? " para daqui a " + valor + " dias" : R.faz === "checklist" ? " " + valor.split("\n").join(", ") : "");
    soltar(); guardar(() => db.gravar("regra", novoId(), { quadro, quando: R.quando, alvo: R.quando === "botao" ? null : alvo, rotulo: R.quando === "botao" ? alvo : null, faz: R.faz, valor, ativa: true, nome: n.slice(0, 300), ordem: Date.now() })); recado("Automação criada."); };
  const rs = db.listar("regra", r => r.quadro === quadro);
  return [h("form", { class: "regra", onsubmit: salva }, h("label", {}, "Quando", escolha("Quando", R.quando, Object.entries(QUANDO), v => { R.quando = v; desenhar(); })), alvos ? h("label", {}, R.quando === "etiqueta" ? "Qual etiqueta" : "Qual lista", h("select", { name: "alvo" }, alvos.map(([v, t]) => h("option", { value: v }, t)))) : R.quando === "botao" ? h("label", {}, "Nome do botão", h("input", { name: "alvo", maxlength: 40, placeholder: "Ex.: Mandar para o corte" })) : null,
      h("label", {}, "Fazer", escolha("Fazer", R.faz, Object.entries(FAZ), v => { R.faz = v; desenhar(); })), valores ? h("label", {}, "Qual", h("select", { name: "valor" }, valores.map(([v, t]) => h("option", { value: v }, t)))) : R.faz === "prazo" ? h("label", {}, "Dias", h("input", { name: "valor", type: "number", min: 0, max: 999, value: 3 })) : R.faz === "checklist" ? h("label", {}, "Itens, um por linha", h("textarea", { name: "valor", maxlength: 3000 })) : null, h("button", { class: "cheio" }, "Criar automação")),
    ...(rs.length ? rs.map(r => h("div", { class: "item linhar" }, h("input", { type: "checkbox", checked: r.ativa !== false, "aria-label": "Ligada", onchange: e => guardar(() => db.gravar("regra", r.id, { ativa: e.target.checked })) }), h("span", {}, r.nome || "Automação"), h("button", { class: "liso", onclick: () => { guardar(() => db.gravar("regra", r.id, { apagado: true })); recado("Automação tirada.", () => guardar(() => db.gravar("regra", r.id, { apagado: false }))); } }, "Tirar"))) : [h("p", { class: "vazio" }, "Nenhuma automação neste quadro.")])];
}
function rodarVencidos() {
  const h0 = hoje(), rs = db.listar("regra", r => r.quando === "vencido" && r.ativa !== false); if (!rs.length) return;
  const alvo = rs.flatMap(r => db.listar("cartao", c => c.quadro === r.quadro && !c.arquivado && !c.feito && c.prazo && c.prazo < h0 && c["z_" + r.id] !== c.prazo).map(c => [r, c]));
  if (alvo.length) guardar(() => { autom = true; try { for (const [r, c] of alvo) { db.gravar("cartao", c.id, { ["z_" + r.id]: c.prazo }); F.aplicar(db, r, c.id); } } finally { autom = false; } });
}

/* ---------- histórico e avisos ---------- */
const linhaAcao = (a, comCartao) => { const c = a.cartao && db.ler("cartao", a.cartao), o = a.cp && db.ler(a.tp, a.al), pode = o && (o[a.cp] || "") !== (a.de || "");
  return h("div", { class: "nota" }, h("small", {}, quando(-a.ordem)), h("strong", {}, nomeDe(a.quem)), " " + a.texto, comCartao && c ? [h("br"), ligacao(c)] : null, pode ? h("div", {}, h("button", { class: "liso", onclick: () => { let ok; guardar(() => { ok = F.voltar(db, a); }); recado(ok ? "Voltou como estava antes." : "Não dá mais para desfazer: a lista não existe."); } }, "Voltar como estava antes")) : null); };
function visaoHistorico() {
  const b = limpo(busca.trim()), l = db.listar("acao", a => a.quadro === quadro && (!dePessoa || a.quem === dePessoa) && (!b || limpo(a.texto + " " + (a.cartao ? (db.ler("cartao", a.cartao) || {}).titulo : "")).includes(b))), dias = new Map();
  for (const a of l.slice(0, histMax)) { const d = new Date(-a.ordem).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); dias.set(d, [...(dias.get(d) || []), a]); }
  return [h("div", { class: "barrinha" }, escolha("Mudanças de", dePessoa, [["", "Mudanças de todos"], ...db.listar("pessoa").map(p => [p.id, "Mudanças de " + p.nome])], v => { dePessoa = v; desenhar(); }), h("button", { onclick: () => baixar("Histórico " + db.ler("quadro", quadro).nome + ".csv", F.csv([["Quando", "Quem", "Cartão", "O que mudou"], ...l.map(a => [quando(-a.ordem), nomeDe(a.quem), a.cartao ? (db.ler("cartao", a.cartao) || {}).titulo : "", a.texto])]), "text/csv;charset=utf-8") }, "Baixar histórico")),
    ...(l.length ? [...dias].map(([d, as]) => h("section", { class: "grupo" }, h("h2", {}, d), as.map(a => linhaAcao(a, true)))) : [h("p", { class: "vazio" }, "Nenhuma mudança registrada com este filtro.")]), l.length > histMax ? h("button", { onclick: () => { histMax += 100; desenhar(); } }, "Mostrar mais antigas") : null];
}
function avisos() {
  const eu1 = "@" + limpo(nomeDe(eu).split(" ")[0]), meu = id => { const c = db.ler("cartao", id); return c && (c["r_" + eu] || c["s_" + eu]); };
  const l = db.listar("acao", a => a.quem !== eu && a.cartao && (a.cp === "r_" + eu || limpo(a.texto).includes(eu1) || meu(a.cartao))).slice(0, 80);
  const vence = db.listar("cartao", c => !c.arquivado && !c.feito && c.prazo && c.prazo <= F.somaDias(hoje(), 1) && (c["r_" + eu] || c["s_" + eu]));
  return { l, vence, novos: l.filter(a => -a.ordem > ((db.ler("pessoa", eu) || {}).visto || 0)).length };
}
function fichaAvisos(_, x) {
  const { l, vence } = avisos();
  return [h("div", { class: "cab" }, h("h2", { style: "flex:1" }, "Avisos"), x), ...secao("Prazos seus", ...(vence.length ? vence.map(c => h("div", { class: "nota" }, h("small", { class: atrasado(c) ? "atrasado" : "" }, (atrasado(c) ? "Atrasado desde " : "Vence em ") + data(c.prazo)), ligacao(c))) : [h("p", { class: "vazio" }, "Nada seu vence até amanhã.")])), ...secao("Mudanças nos seus cartões", ...(l.length ? l.map(a => linhaAcao(a, true)) : [h("p", { class: "vazio" }, "Aparece aqui quando alguém mexer num cartão seu, num que você segue, ou escrever " + "@" + nomeDe(eu).split(" ")[0] + " num comentário.")]))];
}
function verAvisos() { ficha = { tipo: "avisos" }; guardar(() => db.gravar("pessoa", eu, { visto: Date.now() })); }

/* ---------- visual ---------- */
const VISUAIS = { "ft-cabine": ["Cabine", "Painel de instrumentos com luzes de andamento", ["#05202a", "#0f4352", "#7fe7ff"]], "ft-ponte": ["Ponte de comando", "Telas curvas em volta de você, horizonte ao fundo", ["#152850", "#5a5f93", "#ffb27a"]], "ft-casulo": ["Casulo", "Claro, arredondado, com anel de andamento", ["#ffffff", "#d3dde3", "#f05a00"]], "ft-laser": ["Laser", "O feixe avança conforme os itens ficam prontos", ["#1c080b", "#42191f", "#ff5a45"]], "ft-fluxo": ["Fluxo", "Setas de produção no verde da marca", ["#00452a", "#2db577", "#7bf7b8"]], "ft-sinal": ["Sinal", "Número gigante por lista, em azul elétrico", ["#1a22e0", "#ffffff", "#fff04a"]], "ac-logo": ["AC Aves", "Fundo branco, verde e vermelho da logo", ["#00693c", "#ffffff", "#ed1c24"]], "ac-pinto": ["Pintinho", "Amarelo do pintinho com verde da marca", ["#f9df5b", "#ffffff", "#00693c"]], "ac-verde": ["Verde cheio", "Fundo todo no verde da marca", ["#00502e", "#00693c", "#ffffff"]], "ac-planilha": ["Planilha", "Grade apertada, cabe mais na tela", ["#1b6e3c", "#ffffff", "#e4e4e4"]], "ac-sistema": ["Sistema", "Cinza e azul, como programa antigo de Windows", ["#0a246a", "#d4d0c8", "#ffffff"]], "ac-cheia": ["Etiqueta cheia", "O cartão inteiro na cor da etiqueta", ["#c8101a", "#1358a8", "#1c7a3a"]], "ac-azul": ["Azul e laranja", "Fundo azul forte, barra laranja", ["#ff8a00", "#0b4ea2", "#ffffff"]], "ac-vermelho": ["Vermelho", "Vermelho e cinza claro", ["#c4121a", "#ececec", "#ffffff"]], "ac-preto": ["Preto no branco", "Só a etiqueta e o atraso têm cor", ["#000000", "#ffffff", "#c8101a"]], "ac-cinza": ["Cinza escuro", "Escuro neutro com nomes em amarelo", ["#1f1f1f", "#444444", "#f3d64e"]], trilho: ["Trilho", "Linha de produção com uma estação por lista", ["#173f35", "#e9ede6", "#c9531c"]], chapa: ["Chapa", "Aço escovado, canto cortado e linha de dobra", ["#2d3a43", "#c3ccd2", "#0f62a8"]], prancha: ["Prancha", "Desenho técnico em azul sobre papel milimetrado", ["#1c3c8c", "#f4f8ff", "#c8321f"]], expedicao: ["Expedição", "Etiquetas de papelão com furo e letra de estêncil", ["#3d4c50", "#d8b687", "#a3341d"]], fichas: ["Porta-fichas", "Fichas em T no quadro de metal, coloridas pela etiqueta", ["#39424b", "#87919a", "#f1e9b8"]], faixas: ["Faixas", "Listas deitadas, uma embaixo da outra, para ver muito de uma vez", ["#22314a", "#ffffff", "#a3195b"]], noite: ["Turno da noite", "Escuro, descansa a vista", ["#121d30", "#2a3c58", "#e0ad4b"]], aviario: ["Aviário", "Cada lista é um galpão com telhado", ["#8e2f23", "#cfe3ea", "#6f8f3d"]], caderno: ["Caderno", "Folha pautada, cartões escritos em linha", ["#4d6484", "#ffffff", "#d0455a"]], placa: ["Placa", "Letra grande e alto contraste, para ler de longe na fábrica", ["#111111", "#f7c600", "#ffffff"]] };
function vestir(v) { if (!VISUAIS[v]) v = "ft-casulo"; document.documentElement.dataset.visual = v; document.querySelector("meta[name=theme-color]").content = VISUAIS[v][2][0]; return v; }
vestir(QS.get("visual") || ler("pcp_visual", "ft-casulo"));
const botaoVisual = ([k, [n, t, cs]]) => h("button", { "aria-pressed": String(document.documentElement.dataset.visual === k), onclick: () => { por("pcp_visual", vestir(k)); telaFicha(); } }, h("span", { class: "tiras" }, cs.map(c => h("i", { cor: c }))), h("span", {}, h("strong", {}, n), h("small", {}, t)));
const fichaVisual = (_, x) => [h("div", { class: "cab" }, h("h2", { style: "flex:1" }, "Visual"), x), h("p", {}, "Vale só para este aparelho. Cada pessoa escolhe o seu."), h("div", { class: "visuais" }, Object.entries(VISUAIS).filter(([k]) => k.startsWith("ft-")).map(botaoVisual)), h("details", { open: !document.documentElement.dataset.visual.startsWith("ft-") }, h("summary", {}, "Visuais anteriores"), h("div", { class: "visuais" }, Object.entries(VISUAIS).filter(([k]) => !k.startsWith("ft-")).map(botaoVisual)))];

/* ---------- arrastar: mouse sai andando; dedo precisa segurar um instante, para não brigar com a rolagem ---------- */
function pegar(e, id) {
  if (e.button || arrasto) return;
  const el = e.currentTarget, x0 = e.clientX, y0 = e.clientY, dedo = e.pointerType !== "mouse"; let ativo = false, fim = false, px = x0, py = y0, espera, quadroAnim;
  const deitado = getComputedStyle($(".linha")).flexDirection === "column";
  const caixa = el.getBoundingClientRect(), voa = el.cloneNode(true), vaga = h("div", { class: "vaga", style: "height:" + caixa.height + "px" });
  const comeca = () => { ativo = true; arrasto = id; document.body.classList.add("arrastando"); voa.classList.add("voa"); voa.style.width = caixa.width + "px"; document.body.append(voa); el.after(vaga); el.hidden = true; if (dedo && navigator.vibrate) navigator.vibrate(15); anda(); rola(); };
  const anda = () => {
    voa.style.left = px - (x0 - caixa.left) + "px"; voa.style.top = py - (y0 - caixa.top) + "px";
    const v = [...document.querySelectorAll(".via")].find(s => { const r = s.getBoundingClientRect(); return px >= r.left && px < r.right && (!deitado || py >= r.top && py < r.bottom); }), p = v && v.querySelector(".pilha");
    if (!p) return;
    const lado = getComputedStyle(p).flexDirection.startsWith("row");
    const prox = [...p.querySelectorAll(".cartao:not([hidden])")].find(k => { const r = k.getBoundingClientRect(); return lado ? py < r.top || py < r.bottom && px < r.left + r.width / 2 : py < r.top + r.height / 2; });
    if (prox ? vaga.nextSibling !== prox : vaga.parentNode !== p || vaga.nextSibling) p.insertBefore(vaga, prox || null);
  };
  const rola = () => {
    if (!ativo) return;
    const l = $(".linha"), p = vaga.parentNode, r = p && p.getBoundingClientRect(), m = 48;
    if (deitado) { const q = l.getBoundingClientRect(); if (py < q.top + m) l.scrollTop -= 10; else if (py > q.bottom - m) l.scrollTop += 10; }
    else if (px < m) l.scrollLeft -= 10; else if (px > innerWidth - m) l.scrollLeft += 10;
    if (r) { if (py < r.top + 30) p.scrollTop -= 8; else if (py > r.bottom - 30) p.scrollTop += 8; }
    anda(); quadroAnim = requestAnimationFrame(rola);
  };
  const move = ev => { if (ev.pointerId !== e.pointerId) return; px = ev.clientX; py = ev.clientY; if (ativo) return anda(); if (Math.hypot(px - x0, py - y0) > 6) dedo ? acaba(false) : comeca(); };
  const trava = ev => { if (ativo) ev.preventDefault(); };
  const acaba = solta => {
    if (fim) return; fim = true; clearTimeout(espera); cancelAnimationFrame(quadroAnim);
    removeEventListener("pointermove", move); removeEventListener("pointerup", sobe); removeEventListener("pointercancel", cancela); removeEventListener("touchmove", trava); removeEventListener("keydown", tecla);
    if (!ativo) return;
    ativo = false; arrasto = null; document.body.classList.remove("arrastando"); voa.remove();
    const p = vaga.parentNode;
    let prox = vaga.nextElementSibling; while (prox && prox.hidden) prox = prox.nextElementSibling;
    vaga.remove(); el.hidden = false;
    if (!solta || !p) return desenhar();
    const lista = p.dataset.lista, irmaos = cartoes(lista).filter(c => c.id !== id), i = prox ? irmaos.findIndex(c => c.id === prox.dataset.id) : irmaos.length;
    guardar(() => mudarLista(id, lista, i < 0 ? irmaos.length : i));
  };
  const sobe = ev => { if (ev.pointerId !== e.pointerId) return; const clique = !ativo && !fim; acaba(true); if (!clique) return;
    // no visual Caderno o quadradinho da margem conclui o cartão
    if (document.documentElement.dataset.visual === "caderno" && x0 - caixa.left < 33) guardar(() => marcarFeito(id, !db.ler("cartao", id).feito)); else abrir(id); };
  const cancela = ev => ev.pointerId === e.pointerId && acaba(false), tecla = ev => ev.key === "Escape" && acaba(false);
  addEventListener("pointermove", move); addEventListener("pointerup", sobe); addEventListener("pointercancel", cancela); addEventListener("touchmove", trava, { passive: false }); addEventListener("keydown", tecla);
  if (dedo) espera = setTimeout(comeca, 260);
}

/* ---------- início ---------- */
function exemplo() {   // hora 1 = nunca ganha de uma mudança de verdade
  const r = { "quadro/exemplo": { nome: ["Exemplo: produção", 1], ordem: [0, 1] } }, em = n => F.somaDias(hoje(), n);
  for (let i = 1; i < 6; i++) r["pessoa/p" + i] = { nome: ["Pessoa " + i, 1], ordem: [i, 1] };
  ["A programar", "Corte a laser", "Dobra", "Montagem", "Pronto"].forEach((n, i) => r["lista/l" + i] = { quadro: ["exemplo", 1], nome: [n, 1], ordem: [i * 1000, 1] });
  // título, lista, etiqueta, pessoas, começo e prazo em dias a partir de hoje, itens de checklist (prontos, total)
  [["Conferir lista de peças do pedido", 0, "terra", [1], 0, 2, 1, 4], ["Pedir preço de mancais e rodízios", 0, "ameixa", [4], null, 5], ["Confirmar medidas com o cliente", 0, "musgo", [2], null, 1], ["Separar chapas de 3,00 mm", 0, "", [], null, null], ["Laterais, chapa 2,65 mm", 1, "terra", [3], -1, 1, 2, 3], ["Suportes do motor", 1, "brasa", [3, 1], -4, -1], ["Tampas de proteção", 1, "", [3], 1, 4], ["Bandeja inferior", 2, "terra", [5], 0, 3], ["Refazer a dobra do suporte", 2, "brasa", [5], null, 0], ["Montar o conjunto da rosca", 3, "lago", [1, 2], 2, 8, 0, 5], ["Esperar motor do fornecedor", 3, "pedra", [4], null, 10], ["Pasta do projeto conferida", 4, "lago", [2], -9, -6, 3, 3], ["Desenhos liberados", 4, "", [2], -12, -8]].forEach(([t, l, e, ps, ini, fim, a, b], i) => {
    const c = r["cartao/c" + i] = { titulo: [t, 1], lista: ["l" + l, 1], quadro: ["exemplo", 1], ordem: [i * 1000, 1], feito: [l === 4, 1] };
    if (e) c["e_" + e] = [true, 1]; for (const p of ps) c["r_p" + p] = [true, 1]; if (ini !== null) c.inicio = [em(ini), 1]; if (fim !== null) c.prazo = [em(fim), 1];
    for (let k = 0; k < (b || 0); k++) r["item/i" + i + "-" + k] = { cartao: ["c" + i, 1], texto: ["Item " + (k + 1), 1], feito: [k < a, 1], ordem: [k * 1000, 1] };
  });
  return { formato: "trilho-1", aparelho: "exemplo", registros: r };
}
async function ligar() {
  if (DEMO) { const n = Math.min(5, Math.max(1, Number(QS.get("pessoa")) || 1)); eu = "p" + n; ap = "demo-" + eu; nuvem = new Demo(ap); }
  else {
    Drive.lerRetorno();
    ap = ler("trilho_aparelho", null) || novoId(); por("trilho_aparelho", ap);
    nuvem = new Drive(CFG, ap); eu = ler("trilho_eu", null);
    if (!eu && !Drive.token()) return $("#tela").replaceChildren(h("section", { class: "inicio" }, h("h1", {}, "PCP AC AVES"), h("p", {}, "Entre com a conta Google que tem acesso à pasta da equipe."), h("button", { class: "cheio", onclick: () => Drive.entrar(CFG) }, "Entrar com Google")));
  }
  db = new Base(ap);
  if (DEMO) db.juntar(exemplo());
  const meu = ler((DEMO ? "trilhoDemo_meu_" : "trilho_meu_") + ap, null); if (meu) { db.juntar(meu); sujo = true; }
  if (!DEMO && !eu) {
    try { const u = await nuvem.quemSou(); eu = u.permissionId; por("trilho_eu", eu); por("trilho_email", u.emailAddress); db.gravar("pessoa", eu, { nome: u.displayName || u.emailAddress }); sujo = true; }
    catch { return $("#tela").replaceChildren(h("section", { class: "inicio" }, h("p", {}, "Não consegui confirmar sua conta no Google."), h("button", { onclick: () => location.reload() }, "Tentar de novo"))); }
  }
  await sincronizar(); lerEndereco();
  addEventListener("hashchange", lerEndereco); addEventListener("online", sincronizar);
  addEventListener("storage", () => DEMO && sincronizar());
  addEventListener("keydown", e => { if (e.key === "Escape" && ficha && !arrasto) fechar(); });
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && sincronizar());
  addEventListener("keydown", e => {   // atalhos: / busca, n cartão novo, m só os meus
    if (e.ctrlKey || e.metaKey || e.altKey || arrasto || !quadro || ficha || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    if (e.key === "/") { e.preventDefault(); $("#topo input").focus(); }
    if (e.key === "n" && visao === "quadro" && listas()[0]) { e.preventDefault(); novaEm = listas()[0].id; desenhar(); }
    if (e.key === "m") { dePessoa = dePessoa === eu ? "" : eu; desenhar(); }
  });
  addEventListener("pointerdown", () => { apertado = true; }, true);
  for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => { apertado = false; setTimeout(() => { if (pendente && !apertado) { pendente = false; desenhar(); } }, 60); }, true);
  // tocar num botão encerra a escrita no campo (no iPhone o cursor continuaria lá e a tela não atualizaria)
  document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("button"), at = document.activeElement; if (b && /INPUT|TEXTAREA/.test(at.tagName) && at.type !== "checkbox" && !(at.form && at.form.contains(b))) at.blur(); }, true);
  document.addEventListener("focusout", () => setTimeout(desenhar, 0));
  setInterval(() => document.visibilityState === "visible" && estado !== "login" && sincronizar(), DEMO ? 3000 : 12000);
}
ligar();
if ("serviceWorker" in navigator && !["localhost", "127.0.0.1"].includes(location.hostname)) navigator.serviceWorker.register("sw.js");
})();
