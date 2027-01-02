(() => {
"use strict";
const { Base, novoId } = Nucleo, { Demo, Drive, SemLogin, ler, por } = Nuvem, CFG = window.TRILHO_CONFIG, F = Funcoes;
const QS = new URLSearchParams(location.search), DEMO = QS.has("demo") || !CFG.CLIENT_ID || !CFG.PASTA;
const PEDIDOS = true;   // pedidos por cliente ligados no programa em 01/01/2027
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
let visao = "quadro", filtro = { etiqueta: "", prazo: "" }, filtrosAbertos = false, tudoNaTabela = false, ordemTab = { c: "", s: 1 }, calRef = F.iso(new Date()), calModo = "mes", tempoRef = F.somaDias(calRef, -7), tempoPor = "lista", histMax = 100, regraNova = { quando: "entra", acoes: [{ faz: "concluir" }] }, sel = new Set(), selecionando = false;
const nomeDe = id => id === "automacao" ? "Automação" : (db.ler("pessoa", id) || {}).nome || "Alguém";
const iniciais = n => n.trim().split(/\s+/).map(x => x[0]).filter((_, i, l) => !i || i === l.length - 1).join("").toUpperCase();
const hoje = () => new Date().toLocaleDateString("sv");
const dia = p => p.split("-").reverse().slice(0, 2).join("/");
const listas = () => db.listar("lista", l => l.quadro === quadro && !l.arquivado);
// cartão espelhado mostra o conteúdo do original; some enquanto o original estiver arquivado
const vivo = c => { if (c.junto && F.dentroDe(db, c.id)) return false; if (!c.espelho) return true; const o = db.ler("cartao", c.espelho); return !!o && !o.arquivado && !o.apagado && !F.semQuadro(db, o); };
const vista = c => c.espelho ? { ...db.ler("cartao", c.espelho), lista: c.lista, esp: c.id } : c;
const cartoes = l => db.listar("cartao", c => c.lista === l && !c.arquivado && vivo(c));
const atrasado = c => F.atrasado(c), hm = () => new Date().toTimeString().slice(0, 5);
const ehUrl = t => /^https?:\/\/\S+$/i.test(t || "");
// título que é só um endereço: mostra o nome do quadro ou do site
function nomeCartao(c) {
  if (c.etapa && c.pai) return c.etapa + ": " + ((db.ler("cartao", c.pai) || {}).titulo || c.titulo);
  if (!ehUrl(c.titulo)) return c.titulo;
  const m = c.titulo.startsWith(location.origin) && /[#&]q=([\w-]+)/.exec(c.titulo), q = m && db.ler("quadro", m[1]);
  return q ? "Quadro: " + q.nome : decodeURIComponentOk(c.titulo.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""));
}
const destinos = (daqui, fora) => db.listar("quadro", q => !q.arquivado).flatMap(q => db.listar("lista", l => l.quadro === q.id && !l.arquivado && l.id !== fora).map(l => ({ id: l.id, nome: (q.id === daqui ? "" : q.nome + ": ") + l.nome, aqui: q.id === daqui }))).sort((a, b) => b.aqui - a.aqui);
const marcados = (o, p) => Object.keys(o).filter(k => k.startsWith(p) && o[k] === true).map(k => k.slice(p.length));

const auto = (...a) => { autom = true; try { return F.automatizar(db, ...a); } finally { autom = false; } };
const limpo = t => (t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// filhos de um cartão (itens, comentários...), agrupados uma vez por desenho de tela
const filhos = (t, id) => (indice[t] ||= Map.groupBy ? Map.groupBy(db.listar(t), x => x.cartao) : db.listar(t).reduce((m, x) => m.set(x.cartao, [...(m.get(x.cartao) || []), x]), new Map())).get(id) || [];

/* ---------- gravação e sincronia ---------- */
// Toda mudança passa por aqui: grava, registra no histórico e agenda o envio
function guardar(f) {
  const reg = [], g = db.gravar;
  db.gravar = (tipo, id, cs) => { const antes = db.ler(tipo, id); if (tipo === "cartao" && cs.lista && !("desde" in cs) && (!antes || antes.lista !== cs.lista)) cs = { ...cs, desde: Date.now() }; reg.push({ tipo, id, antes, cs, auto: autom }); return g.call(db, tipo, id, cs); };
  try { f(); } finally { delete db.gravar; }
  for (const a of F.historico(db, reg)) db.gravar("acao", novoId(), { ...a, quem: eu });
  sujo = true;
  try { por((DEMO ? "trilhoDemo_meu_" : "trilho_meu_") + ap, db.exportar()); } catch { recado("Este navegador está sem espaço. As mudanças sobem para o Drive, mas não feche a página antes disso."); }
  desenhar(); clearTimeout(temporizador); temporizador = setTimeout(sincronizar, DEMO ? 50 : 300); return reg;
}
// faz a mudança e oferece desfazer tudo de uma vez
const comVolta = (f, texto, ms) => { const reg = guardar(f); recado(texto, () => guardar(() => F.desfazer(db, reg)), ms); };
let ocupado = false, denovo = false;
const enviar = async () => { if (!sujo) return; sujo = false; try { await nuvem.subir(db.exportar()); } catch (e) { sujo = true; throw e; } };
// Manda primeiro o que mudou aqui e depois busca o dos outros. Com o app na tela, repete a cada 3 segundos.
async function sincronizar() {
  clearTimeout(temporizador);
  if (ocupado) { denovo = true; return; }
  ocupado = true; denovo = false;
  try {
    let mudou = false;
    if (nuvem.meu !== null) await enviar();   // na primeira volta ainda não se sabe qual é o arquivo deste aparelho
    for (const a of await nuvem.baixar()) mudou = db.juntar(a) || mudou;
    await enviar();
    estado = ""; salvoAs = new Date().toTimeString().slice(0, 5); rodarVencidos(); lembretes();
    if (mudou || faltou) desenhar();
  } catch (e) { estado = e instanceof SemLogin ? "login" : navigator.onLine ? "erro" : "fora"; }
  ocupado = false; avisar();
  clearTimeout(temporizador);
  if (denovo) temporizador = setTimeout(sincronizar, 50);
  else if (document.visibilityState === "visible" && estado !== "login") temporizador = setTimeout(sincronizar, estado ? 12000 : 3000);
}
function avisar() {
  rodape(); const a = $("#aviso"); a.replaceChildren();
  if (DEMO) a.append("Demonstração: os dados ficam só neste navegador. ");
  if (estado === "login") a.append("Seu acesso ao Google venceu. Suas mudanças estão guardadas neste aparelho.", h("button", { onclick: () => Drive.entrar(CFG) }, "Entrar de novo"));
  if (estado === "fora") a.append("Sem internet. Suas mudanças sobem quando a conexão voltar.");
  if (estado === "erro") a.append("Não consegui falar com o Drive. Vou tentar de novo sozinho.");
}
function recado(t, desfazer, ms = 6000) {
  const r = $("#recado"); r.replaceChildren(t, ...(desfazer ? [h("button", { onclick: () => { desfazer(); r.replaceChildren(); } }, "Desfazer")] : []));
  clearTimeout(recado.t); recado.t = setTimeout(() => r.replaceChildren(), ms);
}

/* ---------- casca de programa: menu lateral, barra de status e movimento ---------- */
const TRACOS = { clientes: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM3 20c0-3.6 2.6-6 6-6s6 2.4 6 6M16 4.6a3.5 3.5 0 0 1 0 5.9M18 14.6c1.9.8 3 2.8 3 5.4", status: "M4 6h16M4 12h10M4 18h6", quadro: "M4 4h4.5v16H4zM9.8 4h4.5v10H9.8zM15.5 4H20v13h-4.500z", equipamentos: "M4 20V9l8-5 8 5v11zM8 20v-6h8v6M8 17h8", tabela: "M4 5h16v14H4zM4 10h16M10 5v14", calendario: "M4 6h16v14H4zM4 10.500h16M8 3.500v4M16 3.500v4", tempo: "M4 6h8M8 12h9M13 18h7", painel: "M4 20V11M9.300 20V5M14.700 20v-7M20 20V8", locais: "M12 21s6.500-6 6.500-11a6.500 6.500 0 0 0-13 0c0 5 6.500 11 6.500 11ZM12 12.200a2.200 2.200 0 1 0 0-4.400 2.200 2.200 0 0 0 0 4.400Z", regras: "M13 3 5 13.500h6L10.500 21 19 10h-6z", historico: "M4 5v5h5M4.600 10A8 8 0 1 1 4 13M12 8v4.500l3 2", casa: "M4 11l8-7 8 7v9h-5.500v-6h-5v6H4z", mais: "M12 5v14M5 12h14", sino: "M6 17V11a6 6 0 0 1 12 0v6l1.500 1.500h-15zM10 21h4", pincel: "M14.500 4.500 19.500 9.500 11 18l-5 1 1-5zM12 7l5 5", funil: "M4 5h16l-6 7.500V19l-4-2v-4.500z", ajustes: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.200 2.200M16.200 16.200l2.200 2.200M18.400 5.600l-2.200 2.200M7.800 16.200l-2.200 2.200", marcar: "M4 4h16v16H4zM8 12l3 3 5-6", menu: "M4 7h16M4 12h16M4 17h16" };
function icone(n) {
  const N = "http://www.w3.org/2000/svg", s = document.createElementNS(N, "svg"), p = document.createElementNS(N, "path");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("class", "ic ic-" + n); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", TRACOS[n]); s.append(p); return s;
}
const parado = () => document.documentElement.dataset.mov === "nao";
const visoesDoQuadro = () => Object.entries(VISOES).filter(([k]) => k === "equipamentos" ? PEDIDOS : temPedidos(quadro) || !DE_PEDIDO.includes(k));
let ladoFeito = "", salvoAs = "", pousou = null;
function lado() {
  const l = $("#lado"), qs = db.listar("quadro", q => !q.arquivado).sort((a, b) => !!b["f_" + eu] - !!a["f_" + eu]).slice(0, 12), vs = quadro ? visoesDoQuadro() : [], chave = JSON.stringify([quadro, qs.map(q => [q.id, q.nome]), vs.map(v => v[0])]);
  document.body.classList.toggle("noquadro", !!quadro);
  if (chave !== ladoFeito) {
    ladoFeito = chave;
    l.replaceChildren(h("i", { class: "aqui", "aria-hidden": "true" }), h("button", { class: "marca", onclick: () => irPara("") }, "PCP AC AVES"),
      h("button", { class: "it casa", "data-k": "inicio", onclick: () => irPara("") }, icone("casa"), h("span", {}, "Início")),
      ...vs.map(([k, t], i) => h("button", { class: "it" + (i > 3 ? " sobra" : ""), "data-k": k, title: t, onclick: () => { location.hash = endereco(k); } }, icone(k), h("span", {}, t))),
      ...(quadro ? [h("button", { class: "it mais4", "data-k": "menu", onclick: () => { ficha = { tipo: "menu" }; telaFicha(); } }, icone("menu"), h("span", {}, "Mais"))] : []),
      h("div", { class: "qs" }, h("strong", {}, "Quadros"), qs.map(q => h("button", { class: "qd", "data-q": q.id, title: q.nome, onclick: () => irPara(q.id) }, q.nome || "Sem nome"))));
  }
  const k = quadro ? visao : "inicio", b = l.querySelector(`.it[data-k="${k}"]`);
  l.querySelectorAll(".it").forEach(x => x === b || x.classList.contains("mais4") && b && b.classList.contains("sobra") ? x.setAttribute("aria-current", "page") : x.removeAttribute("aria-current"));
  l.querySelectorAll(".qd").forEach(x => x.toggleAttribute("data-aberto", x.dataset.q === quadro));
  const m = l.querySelector(".aqui"); m.hidden = !b; if (b) { m.style.transform = `translateY(${b.offsetTop}px)`; m.style.height = b.offsetHeight + "px"; }
}
function rodape() {
  const r = $("#rodape");
  const txt = estado === "fora" ? "Sem internet. Guardado neste aparelho" : estado === "erro" ? "Sem contato com o Drive. Guardado neste aparelho" : estado === "login" ? "Entre de novo para salvar no Drive" : DEMO ? "Exemplo, nada vai para o Drive" : sujo || !salvoAs ? "Salvando no Drive" : "Salvo no Drive às " + salvoAs;
  let conta = "";
  if (quadro) { const p = temPedidos(quadro), cs = p ? db.listar("cartao", c => c.quadro === quadro && c.pedido && !c.feito && !c.arquivado) : listas().flatMap(l => cartoes(l.id)).filter(c => !F.separador(c) && !c.feito), n = cs.length, a = cs.filter(atrasado).length, s = n === 1 ? "" : "s"; conta = n + (p ? " pedido" : " cartão").replace("cartão", n === 1 ? "cartão" : "cartões").replace("pedido", "pedido" + s) + " em aberto" + (a ? ", " + a + " atrasado" + (a > 1 ? "s" : "") : ""); }
  r.replaceChildren(h("span", { class: "sinal" + (estado ? " ruim" : sujo && !DEMO ? " indo" : "") }, txt), h("span", {}, conta));
}
const fichaMenu = (_, x) => [h("div", { class: "cab" }, h("h2", { style: "flex:1" }, "Ir para"), x), h("div", { class: "irpara" }, visoesDoQuadro().map(([k, t]) => h("button", { "aria-current": visao === k ? "page" : null, onclick: () => { ficha = null; if (visao === k) desenhar(); else location.hash = endereco(k); } }, icone(k), t)))];
// os cartões deslizam do lugar antigo para o novo; o concluído dá um sinal
function fotografar() { const m = new Map(); if (!parado()) document.querySelectorAll("#tela .linha .cartao").forEach(c => { const r = c.getBoundingClientRect(); m.set(c.dataset.id, [r.left, r.top, c.classList.contains("feito")]); }); return m; }
function deslizar(antes) {
  if (!antes.size) return; const so = pousou; pousou = null;
  const ps = [...document.querySelectorAll("#tela .linha .cartao")].map(c => [c, c.getBoundingClientRect(), antes.get(c.dataset.id)]);
  for (const [c, r, a] of ps) {
    if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    if (!a) { c.animate([{ opacity: 0, transform: "scale(.9)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: "cubic-bezier(.2,.9,.3,1.200)" }); continue; }
    if (c.dataset.id === so) c.animate([{ transform: "scale(1.04) rotate(1deg)" }, { transform: "none" }], { duration: 240, easing: "cubic-bezier(.2,.9,.3,1.300)" });
    else if (Math.abs(a[0] - r.left) + Math.abs(a[1] - r.top) > 2) c.animate([{ transform: `translate(${a[0] - r.left}px,${a[1] - r.top}px)` }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" });
    if (!a[2] && c.classList.contains("feito")) c.classList.add("acabou");
  }
}
// toque nos botões: o efeito nasce onde a pessoa tocou e continua mesmo se a tela for redesenhada no meio
function tocar(b, x, y, dec) {
  const r = b.getBoundingClientRect(); b.style.setProperty("--x", (x ? x - r.left : r.width / 2) + "px"); b.style.setProperty("--y", (y ? y - r.top : r.height / 2) + "px"); b.style.setProperty("--dec", -dec + "ms");
  b.classList.remove("tocou"); void b.offsetWidth; b.classList.add("tocou"); setTimeout(() => b.classList.remove("tocou"), 520 - dec);
}
let toque = null;
addEventListener("pointerdown", e => { const b = !e.button && e.target.closest && e.target.closest("button"); toque = null; if (b && !b.disabled) { toque = { b, t: performance.now(), n: b.textContent }; tocar(b, e.clientX, e.clientY, 0); } }, true);
addEventListener("click", e => {
  const b = e.target.closest && e.target.closest("button"); if (!b) return; const q = toque && toque.b === b ? toque : null; if (!q) return tocar(b, 0, 0, 0);
  setTimeout(() => { if (b.isConnected) return; const em = document.elementFromPoint(e.clientX, e.clientY), n = em && em.closest("button"), d = performance.now() - q.t; if (n && n.textContent === q.n && d < 400) tocar(n, e.clientX, e.clientY, d); }, 0);
}, true);

/* ---------- telas ---------- */
function irPara(q) { location.hash = q ? "q=" + q : ""; }
function lerEndereco() {
  const p = new URLSearchParams(location.hash.slice(1)), q = p.get("q"), c = p.get("c");
  if (q !== quadro || !$("#topo").childNodes.length) { quadro = q; busca = ""; dePessoa = ""; filtro = { etiqueta: "", prazo: "" }; tudoNaTabela = false; }
  sel.clear(); selecionando = false; montando = null;
  visao = VISOES[p.get("v")] ? p.get("v") : temPedidos(q) ? "clientes" : "quadro"; if (DE_PEDIDO.includes(visao) && !temPedidos(q)) visao = "quadro"; novaEm = null; histMax = 100;
  ficha = c && db.ler("cartao", c) ? { tipo: "cartao", id: c } : null; topo(); desenhar();
}
function topo() {
  $("#topo").replaceChildren(h("button", { class: "marca", onclick: () => irPara(""), title: "Ver todos os quadros" }, "PCP AC AVES"),
    ...(quadro ? [h("input", { type: "search", placeholder: DE_PEDIDO.includes(visao) ? "Buscar cliente" : visao === "equipamentos" ? "Buscar equipamento" : "Buscar cartão", "aria-label": "Buscar", value: busca, oninput: e => { busca = e.target.value; desenhar(); } })] : [h("span", { style: "margin-left:auto" })]),
    h("button", { class: "tb", id: "btAvisos", onclick: verAvisos }, icone("sino"), h("span", {}, "Avisos")), h("span", { class: "eu" }, nomeDe(eu)));
}
function desenhar() {
  indice = {};
  if (arrasto) return;
  if (apertado) { pendente = true; return; }   // redesenhar entre apertar e soltar faria o clique se perder
  let q = quadro && db.ler("quadro", quadro);
  if (q && q.apagado) { q = null; ficha = null; recado("Este quadro foi excluído."); irPara(""); }   // alguém excluiu com ele aberto, ou o link é antigo
  // não troca a tela enquanto a pessoa escreve nela
  const at = document.activeElement, escreve = onde => $(onde).contains(at) && /INPUT|TEXTAREA/.test(at.tagName) && at.type !== "checkbox" && at.id !== "novoCartao";
  faltou = escreve("#tela") || escreve("#ficha");   // o que ficou sem atualizar é refeito quando a pessoa sair do campo
  const foco = at && at.dataset && at.classList.contains("cartao") ? at.dataset.id : null; vestirFundo(q);
  if (!escreve("#tela")) { q ? telaQuadro(q) : telaInicio(); if (foco) { const c = document.querySelector(`.cartao[data-id="${foco}"]`); if (c) c.focus({ preventScroll: true }); } }
  if (!escreve("#ficha")) telaFicha();
  const b = $("#btAvisos"); if (b) { const n = avisos().novos; b.lastChild.textContent = "Avisos" + (n ? " (" + n + ")" : ""); b.classList.toggle("tem", n > 0); }
  lado(); rodape();
}
const soltar = () => document.activeElement && document.activeElement.blur();
function telaInicio() {
  const vivos = db.listar("quadro", q => !q.arquivado).sort((a, b) => !!b["f_" + eu] - !!a["f_" + eu]), meus = db.listar("cartao", c => c["r_" + eu] === true && !c.feito && !c.arquivado && !(db.ler("lista", c.lista) || {}).arquivado && !(db.ler("quadro", c.quadro) || {}).arquivado).sort((a, b) => (a.prazo || "9999").localeCompare(b.prazo || "9999")), arq = db.listar("quadro", q => q.arquivado);
  const linha = q => h("li", {}, h("button", { class: "abre", onclick: () => q.arquivado ? guardar(() => db.gravar("quadro", q.id, { arquivado: false })) : irPara(q.id) }, q.nome || "Sem nome", h("small", {}, (q["f_" + eu] ? "Favorito, " : "") + (q.modelo ? "modelo, " : ""), q.arquivado ? "Restaurar" : db.listar("lista", l => l.quadro === q.id && !l.arquivado).length + " listas")), h("button", { class: "perigo", "aria-label": "Excluir o quadro " + (q.nome || "Sem nome"), onclick: () => excluirQuadro(q) }, "Excluir"));
  const caixa = "cx-" + eu, soltos = cartoes(caixa);
  $("#tela").replaceChildren(h("section", { class: "inicio" }, h("h1", {}, "Quadros"),
    h("form", { onsubmit: e => { e.preventDefault(); const n = e.target.n.value.trim(); if (!n) return; soltar(); const id = novoId(); guardar(() => { db.gravar("quadro", id, { nome: n, ordem: Date.now() }); ["A fazer", "Fazendo", "Pronto"].forEach((x, i) => db.gravar("lista", novoId(), { quadro: id, nome: x, ordem: i * 1000 })); }); irPara(id); } },
      h("input", { name: "n", placeholder: "Nome do quadro novo", "aria-label": "Nome do quadro novo", maxlength: 80 }), h("button", { class: "cheio" }, "Criar")),
    vivos.length ? h("ul", { class: "quadros" }, vivos.map(linha)) : h("p", { class: "vazio" }, "Nenhum quadro ainda. Crie o primeiro acima."),
    h("h2", { style: "margin-top:28px" }, "Caixa de entrada"), h("p", { class: "vazio" }, "Anote rápido e mande para o quadro depois. Aparece só para você."),
    h("form", { onsubmit: e => { e.preventDefault(); const v = e.target.cx.value.trim(); if (!v) return; soltar(); guardar(() => db.posicionar("cartao", novoId(), soltos, soltos.length, { titulo: v, lista: caixa, quadro: "cx", criado: Date.now() })); $("#tela [name=cx]").focus(); } }, h("input", { name: "cx", placeholder: "O que você não pode esquecer?", "aria-label": "Anotar na caixa de entrada", maxlength: 500 }), h("button", {}, "Anotar")),
    soltos.length ? h("ul", { class: "quadros" }, soltos.map(c => h("li", { class: "solto" }, h("span", {}, c.titulo), escolha("Mandar " + c.titulo + " para", "", [["", "Mandar para"], ...destinos().map(l => [l.id, l.nome])], v => v && comVolta(() => { mudarLista(c.id, v); auto("criado", c.id, v); }, "Mandado para " + nomeLista(v) + ".")), h("button", { class: "liso", onclick: () => comVolta(() => db.gravar("cartao", c.id, { apagado: true }), "Anotação tirada.") }, "Tirar")))) : null,
    h("label", { class: "campo importar" }, "Trazer um quadro do Trello (arquivo JSON exportado por ele)", h("input", { type: "file", accept: ".json,application/json", onchange: trazer })),
    h("h2", { style: "margin-top:28px" }, "Meus cartões"), meus.length ? h("ul", { class: "quadros" }, meus.map(c => h("li", {}, h("button", { class: "abre", onclick: () => { location.hash = "q=" + c.quadro + "&c=" + c.id; } }, nomeCartao(c), h("small", { class: atrasado(c) ? "atrasado" : "" }, (c.prazo ? (atrasado(c) ? "Atrasado, " : "Prazo ") + prazoTxt(c) + ", " : "") + (db.ler("quadro", c.quadro) || {}).nome))))) : h("p", { class: "vazio" }, "Nenhum cartão aberto com você como responsável."),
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
  return !b || limpo([c.titulo, nomeCartao(c), c.texto, ...etiquetas(c.quadro).filter(t => c["e_" + t.id]).map(t => t.nome)].join(" ")).includes(b);
}
function telaQuadro(q) {
  if (visao !== "quadro") {
    const a = $(".visao"), y = a && a.dataset.v === visao ? a.scrollTop : 0, r = a && a.querySelector(".rolax"), x = r ? r.scrollLeft : 0, z = r ? r.scrollTop : 0;
    const corpo = h("div", { class: "visao", "data-v": visao }, { tabela: visaoTabela, calendario: visaoCalendario, tempo: visaoTempo, clientes: visaoClientes, status: visaoStatus, equipamentos: visaoEquipamentos, painel: visaoPainel, locais: visaoLocais, regras: visaoRegras, historico: visaoHistorico }[visao]());
    $("#tela").replaceChildren(h("div", { class: "barra" }, h("h1", {}, q.nome), ...(["painel", "regras", "historico", "equipamentos", ...DE_PEDIDO].includes(visao) ? [] : filtros()), [...DE_PEDIDO, "equipamentos"].includes(visao) && h("button", { class: "cheio", onclick: () => { ficha = { tipo: "pedido" }; telaFicha(); } }, icone("mais"), "Novo pedido"), h("button", { onclick: () => { ficha = { tipo: "quadro" }; telaFicha(); } }, icone("ajustes"), "Ajustes")), abas(), corpo);
    corpo.scrollTop = y; const n = corpo.querySelector(".rolax"); if (n) { n.scrollLeft = x; n.scrollTop = z; } return;
  }
  const nc = $("#novoCartao"), rasc = nc && novaEm ? { v: nc.value, a: nc.selectionStart, b: nc.selectionEnd, foco: document.activeElement === nc } : null;
  const antes = $(".linha"), x = antes && antes.dataset.q === quadro ? antes.scrollLeft : 0, y0 = antes && antes.dataset.q === quadro ? antes.scrollTop : 0, ys = {};
  document.querySelectorAll(".pilha").forEach(p => ys[p.dataset.lista] = p.scrollTop);
  const ls = listas(), fotos = antes && antes.dataset.q === quadro ? fotografar() : new Map();
  const linha = h("div", { class: "linha", "data-q": quadro }, ls.map((l, i) => via(l, i, ls)),
    h("section", { class: "via" }, h("div", { class: "estacao" }), h("form", { onsubmit: e => { e.preventDefault(); const n = e.target.n.value.trim(); if (!n) return; soltar(); guardar(() => db.posicionar("lista", novoId(), listas(), ls.length, { quadro, nome: n })); } }, h("input", { name: "n", placeholder: "Nova lista", "aria-label": "Nome da nova lista", maxlength: 80 }), h("div", {}, h("button", {}, "Adicionar lista")))));
  $("#tela").replaceChildren(h("div", { class: "barra" }, h("h1", {}, q.nome),
    ...filtros(), PEDIDOS && h("button", { class: "cheio", onclick: () => { ficha = { tipo: "pedido" }; telaFicha(); } }, icone("mais"), "Novo pedido"), h("button", { "aria-pressed": String(selecionando), onclick: () => { selecionando = !selecionando; sel.clear(); desenhar(); } }, icone("marcar"), "Selecionar"), ...botoesQuadro(),
    h("button", { onclick: () => { ficha = { tipo: "quadro" }; telaFicha(); } }, icone("ajustes"), "Ajustes")), abas(), linha, ...barraSel());
  linha.scrollLeft = x; linha.scrollTop = y0; document.querySelectorAll(".pilha").forEach(p => p.scrollTop = ys[p.dataset.lista] || 0); deslizar(fotos);
  if (novaEm) { const t = $("#novoCartao"); if (t) { if (rasc) t.value = rasc.v; if (!rasc || rasc.foco) t.focus({ preventScroll: true }); if (rasc) t.setSelectionRange(rasc.a, rasc.b); } }
}
const COR_LISTA = { verde: "#1c7a3a", azul: "#1358a8", vermelho: "#c8101a", laranja: "#b85a00", roxo: "#6f2f9c", cinza: "#5a5a5a" };
// botões do quadro: a automação roda em todos os cartões da lista escolhida (ou do quadro)
const botoesQuadro = () => db.listar("regra", r => r.quadro === quadro && r.quando === "botaoq" && r.ativa !== false).map(r => h("button", { onclick: () => {
  const cs = (r.lista ? [r.lista] : listas().map(l => l.id)).flatMap(cartoes).filter(c => !F.separador(c)); if (!cs.length) return recado("Nenhum cartão para este botão.");
  comVolta(() => { autom = true; try { cs.forEach(c => F.aplicar(db, r, c.id)); } finally { autom = false; } }, r.rotulo + ": " + cs.length + (cs.length > 1 ? " cartões." : " cartão.")); } }, r.rotulo));
/* vários cartões de uma vez */
function marcarSel(id) { selecionando = true; sel.has(id) ? sel.delete(id) : sel.add(id); desenhar(); }
function barraSel() {
  if (!selecionando) return [];
  for (const id of sel) { const c = db.ler("cartao", id); if (!c || c.arquivado || c.apagado) sel.delete(id); }
  const n = sel.size, faz = (f, t) => { const np = id => (db.ler("cartao", id) || {}).np || 0, ids = [...sel].sort((a, b) => np(a) - np(b)); sel.clear(); selecionando = false; comVolta(() => ids.forEach(f), (ids.length > 1 ? ids.length + " cartões " : "1 cartão ") + t); }, em = cs => id => db.gravar("cartao", F.alvo(db, id), cs), d = hoje();
  const visiveis = listas().filter(l => !l.fechada).flatMap(l => cartoes(l.id)).filter(c => passa(vista(c)) && !F.separador(c));
  return [h("div", { class: "selbar", role: "toolbar", "aria-label": "Cartões selecionados" }, h("strong", {}, n ? n + (n > 1 ? " selecionados" : " selecionado") : "Toque nos cartões"), h("button", { onclick: () => { n === visiveis.length ? sel.clear() : visiveis.forEach(c => sel.add(c.id)); desenhar(); } }, n && n === visiveis.length ? "Nenhum" : "Todos"),
    ...(n ? [PEDIDOS && n > 1 ? escolha("Juntar em", "", [["", "Juntar em"], ...[...sel].map(id => [id, nomeCartao(vista(db.ler("cartao", id)))])], v => { if (!v) return; const ids = [...sel].filter(id => id !== v); sel.clear(); selecionando = false; comVolta(() => ids.forEach(id => F.juntar(db, id, v)), ids.length + (ids.length > 1 ? " cartões juntos" : " cartão junto") + " em " + nomeCartao(vista(db.ler("cartao", v))) + "."); }) : null, escolha("Mover para", "", [["", "Mover para"], ...destinos(quadro).map(l => [l.id, l.nome])], v => v && faz(id => mudarLista(id, v), "para " + nomeLista(v) + ".")), escolha("Pôr etiqueta", "", [["", "Etiqueta"], ...etiquetas(quadro).map(e => [e.id, e.nome])], v => v && faz(id => { em({ ["e_" + v]: true })(id); auto("etiqueta", F.alvo(db, id), v); }, "com a etiqueta nova.")), escolha("Pôr responsável", "", [["", "Responsável"], ...db.listar("pessoa").map(p => [p.id, p.nome])], v => v && faz(em({ ["r_" + v]: true }), "com " + nomeDe(v) + ".")),
      escolha("Mudar prazo", "", [["", "Prazo"], ["0", "Hoje"], ["1", "Amanhã"], ["7", "Daqui a 7 dias"], ["14", "Daqui a 14 dias"], ["x", "Sem prazo"]], v => v && faz(em(v === "x" ? { prazo: null, hora: null } : { prazo: F.somaDias(d, Number(v)) }), "com o prazo novo.")), h("button", { onclick: () => faz(id => { const o = F.alvo(db, id); if (!db.ler("cartao", o).feito) marcarFeito(o, true); }, "no concluído.") }, "Concluir"), h("button", { onclick: () => faz(id => db.gravar("cartao", id, { arquivado: true }), "no arquivo.") }, "Arquivar"), h("button", { class: "perigo", onclick: () => { const ids = [...sel], ped = ids.filter(id => (db.ler("cartao", id) || {}).pedido).length; pedeExcluir("Excluir " + (n > 1 ? n + " cartões?" : "1 cartão?"), ids.slice(0, 5).map(id => nomeCartao(vista(db.ler("cartao", id)))).join("; ") + (n > 5 ? " e mais " + (n - 5) : "") + "." + (ped ? " Pedido vai com todas as etapas dele." : ""), ids, n > 1 ? n + " cartões excluídos." : "Cartão excluído."); } }, "Excluir")] : []),
    h("button", { class: "liso", onclick: () => { selecionando = false; sel.clear(); desenhar(); } }, "Sair"))];
}
function via(l, i, ls) {
  const todosC = cartoes(l.id), cs = todosC.filter(c => !F.separador(c)), mostra = todosC.filter(c => passa(vista(c))), vis = mostra.filter(c => !F.separador(c));
  const criar = e => { e.preventDefault(); const t = $("#novoCartao"), v = t.value.trim(); if (!v) return; t.value = ""; guardar(() => { const linhas = e.submitter && e.submitter.name === "varios" ? v.split("\n").map(x => x.trim().slice(0, 500)).filter(Boolean) : [v.slice(0, 500)]; for (const titulo of linhas) { const id = novoId(), d = cartoes(l.id); db.posicionar("cartao", id, d, d.length, { titulo, lista: l.id, quadro, criado: Date.now() }); auto("criado", id, l.id); } }); const p = document.querySelector(`[data-lista="${l.id}"]`); if (p) p.scrollTop = p.scrollHeight; };
  if (l.fechada) return h("section", { class: "via recolhida", "aria-label": l.nome }, h("div", { class: "estacao" }), h("button", { class: "liso", onclick: () => guardar(() => db.gravar("lista", l.id, { fechada: false })) }, l.nome + " (" + cs.length + ")"));
  const cheia = l.limite && cs.length > l.limite;
  return h("section", { class: "via" + (cheia ? " cheia" : "") + (COR_LISTA[l.cor] ? " corada" : ""), style: COR_LISTA[l.cor] ? "--lc:" + COR_LISTA[l.cor] : null, "aria-label": l.nome }, h("div", { class: "estacao" }),
    h("header", {}, h("h2", {}, l.nome, h("span", { class: "n" }, cheia ? cs.length + " (limite " + l.limite + ")" : vis.length === cs.length ? cs.length : vis.length + " de " + cs.length)), h("button", { class: "liso", "aria-label": "Opções da lista " + l.nome, onclick: () => { ficha = { tipo: "lista", id: l.id }; telaFicha(); } }, "⋯")),
    h("div", { class: "pilha", "data-lista": l.id }, mostra.map(peca)),
    novaEm === l.id ? h("form", { onsubmit: criar }, h("textarea", { id: "novoCartao", "aria-label": "Título do cartão", placeholder: "O que precisa ser feito?", maxlength: 4000, oninput: e => { const b = e.target.form.elements.varios, n = e.target.value.split("\n").filter(x => x.trim()).length; b.hidden = n < 2; b.textContent = "Um cartão por linha (" + n + ")"; }, onkeydown: e => { if (e.key === "Enter" && !e.shiftKey) criar(e); if (e.key === "Escape") { novaEm = null; soltar(); desenhar(); } } }), h("div", {}, h("button", { class: "cheio" }, "Adicionar"), h("button", { name: "varios", hidden: true }, ""), h("button", { type: "button", class: "liso", onclick: () => { novaEm = null; desenhar(); } }, "Fechar")))
      : h("button", { class: "liso novo", onclick: () => { const t = $("#novoCartao"); if (t) t.remove(); novaEm = l.id; desenhar(); } }, "+ Cartão"));
}
const FOTO = /^data:image\/(webp|jpeg|png);base64,[\w+/=]+$/, FIGURAS = ["⭐", "❗", "🔥", "✅", "❌", "⏳", "🔧", "🚚"];
const prazoTxt = c => c.prazo ? data(c.prazo) + (c.hora ? " às " + c.hora : "") : "";
function peca(c0) {
  const c = vista(c0), id0 = c0.id, base = { "data-id": id0, tabindex: 0, role: "button", "aria-pressed": selecionando ? String(sel.has(id0)) : null, onkeydown: e => { if (e.key === "Enter") selecionando ? marcarSel(id0) : abrir(c.id); }, onpointerdown: e => pegar(e, id0), oncontextmenu: e => e.pointerType !== "mouse" && e.preventDefault() }, marca = sel.has(id0) ? " marcado" : "";
  if (F.separador(c)) return h("div", { class: "cartao sep" + marca, "aria-label": "Separador", ...base }, h("span", {}, c.titulo.replace(/^-+\s*/, "")));
  const its = filhos("item", c.id), notas = filhos("nota", c.id).length, gente = marcados(c, "r_"), at = atrasado(c), lim = (db.ler("quadro", quadro) || {}).parado ?? 5, dias = c.feito || !lim ? 0 : F.diasNaLista(c0);
  const tags = etiquetas(c.quadro).filter(t => c["e_" + t.id]), votos = marcados(c, "v_").length, anexos = filhos("anexo", c.id).length, ct = (tags[0] || {}).cor || (CORES[c.capa] || [])[0], parado = lim > 0 && dias >= lim, ets = c.pedido ? F.etapasDoPedido(db, c.id) : [], prontas = ets.filter(k => k.feito).length, falta = c.pai ? (e => e.length || c.feito ? e : F.faltaAntes(db, c.id))(F.espera(db, c)) : [], dep = c.pai && Object.keys(c).some(k => k.startsWith("d_") && c[k]), dentro = juntosEm(c.id), entrega = c.pai && (db.ler("cartao", c.pai) || {}).prazo, frac = ets.length ? prontas / ets.length : its.length ? its.filter(i => i.feito).length / its.length : null;
  return h("div", { class: "cartao" + (c.feito ? " feito" : "") + marca, style: (ct ? "--ct:" + ct + ";" : "") + (frac !== null ? "--p:" + frac : "") || null, ...base },
    FOTO.test(c.foto || "") ? h("img", { class: "foto", src: c.foto, alt: "", draggable: "false" }) : c.capa && CORES[c.capa] ? h("div", { class: "capa", cor: CORES[c.capa][0] }) : null, tags.length ? h("div", { class: "tags" }, tags.map(t => h("span", { class: "tag", cor: t.cor }, t.nome))) : null,
    h("div", { class: "nome" }, nomeCartao(c)), c.fig ? h("div", { class: "figs" }, c.fig) : null,
    falta.length ? h("div", { class: "etapa" }, "Esperando " + falta.map(k => k.etapa || nomeCartao(k)).join(", ")) : dep && !c.feito ? h("div", { class: "etapa livre" }, "Liberado para começar") : null, dentro.length && !c.pedido ? h("div", { class: "etapa" }, "Junto aqui: " + dentro.map(k => k.etapa && k.pai === c.pai ? k.etapa : nomeCartao(k)).join(", ")) : null,
    c.prazo || its.length || notas || gente.length || votos || anexos || c.modelo || c.esp || parado || ets.length || entrega ? h("div", { class: "pe" }, c.prazo ? h("span", { class: at ? "atrasado" : "" }, (at ? "Atrasado " : "Prazo ") + dia(c.prazo) + (c.hora ? " " + c.hora : "")) : null, ets.length ? h("span", {}, prontas + " de " + ets.length + " etapas prontas") : null, entrega && !c.feito ? h("span", {}, "Entrega " + dia(entrega)) : null, parado ? h("span", { class: "parado" }, dias + " dias nesta lista") : null, its.length ? h("span", {}, "✓ " + its.filter(i => i.feito).length + "/" + its.length) : null, notas ? h("span", {}, notas + (notas > 1 ? " comentários" : " comentário")) : null, anexos ? h("span", {}, anexos + (anexos > 1 ? " anexos" : " anexo")) : null, votos ? h("span", {}, votos + (votos > 1 ? " votos" : " voto")) : null, c.modelo ? h("span", {}, "Modelo") : null, c.esp ? h("span", {}, "Espelho de " + ((db.ler("quadro", c.quadro) || {}).nome || "outro quadro")) : null, h("span", { class: "gente" }, gente.map(p => h("span", { class: "ini", title: nomeDe(p) }, iniciais(nomeDe(p)))))) : null,
    frac !== null ? h("i", { class: "med", "aria-hidden": "true" }) : null);
}
function abrir(id) { ficha = { tipo: "cartao", id }; telaFicha(); $("#ficha .fechar").focus(); }
function fechar() { soltar(); ficha = null; desenhar(); }

/* ---------- ficha lateral ---------- */
function telaFicha() {
  const f = $("#ficha"), y = f.scrollTop; f.hidden = !ficha; if (!ficha) return f.replaceChildren();
  const x = h("button", { class: "fechar", onclick: fechar }, "Fechar");
  const livre = { avisos: fichaAvisos, ajuda: fichaAjuda, pedido: fichaPedido, excluir: fichaExcluir, menu: fichaMenu }[ficha.tipo];
  if (livre) { f.replaceChildren(...[livre(null, x)].flat(9).filter(e => e || e === 0)); f.scrollTop = y; return; }
  const o = ficha.tipo === "quadro" ? db.ler("quadro", quadro) : db.ler(ficha.tipo, ficha.id);
  if (!o) { ficha = null; f.hidden = true; return; }
  f.replaceChildren(...[{ cartao: fichaCartao, lista: fichaLista, quadro: fichaQuadro }[ficha.tipo](o, x)].flat(9).filter(e => e || e === 0)); f.scrollTop = y;
}
const campo = (tipo, o, c) => e => { const v = e.target.value.trim(); if (v !== (o[c] || "") && (v || !["titulo", "nome", "etapa"].includes(c))) guardar(() => db.gravar(tipo, o.id, { [c]: v })); };
const etiquetas = q => [...Object.entries(CORES).map(([id, [cor, nome]]) => ({ id, cor, nome: (db.ler("quadro", q) || {})["tag_" + id] || nome, fixa: true })), ...db.listar("etiqueta", e => e.quadro === q)];
const nomeLista = id => (db.ler("lista", id) || {}).nome || "lista";
// Tudo que muda um cartão de lista passa por aqui: histórico e automações juntos
function mudarLista(id, lista, i) {
  const antes = db.ler("cartao", id).lista, d = cartoes(lista).filter(c => c.id !== id), q = db.ler("lista", lista).quadro;
  db.posicionar("cartao", id, d, i === undefined ? d.length : i, { lista, quadro: q });
  if (antes !== lista) { auto("entra", id, lista); }
}
function marcarFeito(id, sim) { const ab = sim && (db.ler("cartao", id) || {}).pedido ? F.etapasDoPedido(db, id).filter(k => !k.feito) : []; if (ab.length) return setTimeout(() => { desenhar(); telaFicha(); recado("Este pedido ainda tem etapa aberta: " + ab.map(k => k.etapa).join(", ") + "."); }, 0);
  const falta = sim ? F.faltaAntes(db, id) : []; if (falta.length) return setTimeout(() => { desenhar(); telaFicha(); recado("Ainda não dá para concluir. Falta antes: " + nomesFalta(db.ler("cartao", id), falta) + "."); }, 0);
  const n = F.concluir(db, id, sim); if (sim) auto("concluido", id); if (n) recado("Próxima repetição criada para " + dia(db.ler("cartao", n).prazo) + "."); }
const nomesFalta = (c, l) => l.map(k => k.etapa && k.pai === c.pai ? k.etapa : nomeCartao(k)).join(", ");
// texto formatado: negrito, inclinado, riscado, listas e títulos
const rico = t => h("div", { class: "rico" }, F.blocos(t).map(b => h("div", { class: "b" + b.tipo }, b.tipo === "li" ? "• " : b.tipo === "n" ? b.marca + " " : null, b.partes.length ? b.partes.map(p => p.url ? h("a", { href: p.url, target: "_blank", rel: "noopener noreferrer" }, p.t) : p.b ? h("strong", {}, p.t) : p.i ? h("em", {}, p.t) : p.s ? h("s", {}, p.t) : p.t) : h("br"))));
function formatar(a, b = a) {   // põe a marca em volta da seleção, ou no começo da linha quando b é null
  const x = $("#ficha [name=texto]"), i = x.selectionStart, f = x.selectionEnd;
  if (b === null) { const k = x.value.lastIndexOf("\n", i - 1) + 1, l = x.value.slice(k, f); x.setRangeText(l.split("\n").map(t => a + t).join("\n"), k, f, "end"); }
  else { x.setRangeText(a + x.value.slice(i, f) + b, i, f, "end"); if (i === f) x.selectionStart = x.selectionEnd = i + a.length; }
  x.focus();
}
const AVISA = [["", "Sem lembrete"], ["0", "Na hora"], ["60", "1 hora antes"], ["180", "3 horas antes"], ["1440", "1 dia antes"], ["2880", "2 dias antes"], ["10080", "1 semana antes"]];
// abre a Agenda do Google já preenchida; quem salva é a pessoa
function linkAgenda(c) {
  const n = c.prazo.replace(/-/g, ""), fim = c.hora ? new Date(F.instante(c.prazo, c.hora) + 18e5) : null, dd = c.hora ? n + "T" + c.hora.replace(":", "") + "00/" + F.iso(fim).replace(/-/g, "") + "T" + fim.toTimeString().slice(0, 5).replace(":", "") + "00" : n + "/" + F.somaDias(c.prazo, 1).replace(/-/g, "");
  return "https://calendar.google.com/calendar/render?" + new URLSearchParams({ action: "TEMPLATE", text: nomeCartao(c), dates: dd, ctz: "America/Sao_Paulo", details: location.origin + location.pathname + "#q=" + c.quadro + "&c=" + c.id });
}
const secao = (t, ...f) => [h("h3", {}, t), ...f];
const linhaForm = (nome, dica, botao, faz, max = 300) => h("form", { class: "junto", onsubmit: e => { e.preventDefault(); const v = e.target[nome].value.trim(); if (!v) return; soltar(); if (faz(v) === false) return; const r = $("#ficha [name=" + nome + "]"); if (r) r.focus(); } }, h("input", { name: nome, placeholder: dica, "aria-label": dica, maxlength: max }), h("button", {}, botao));

function fichaCartao(c, x) {
  const g = cs => guardar(() => db.gravar("cartao", c.id, cs)), todos = db.listar("item", i => i.cartao === c.id), mesma = cartoes(c.lista), pos = mesma.findIndex(k => k.id === c.id);
  const mover = d => guardar(() => db.posicionar("cartao", c.id, mesma, pos + d)), ks = db.listar("checklist", k => k.cartao === c.id), soltos = todos.filter(i => !ks.some(k => k.id === i.checklist));
  const marca = (k, evento, id, sim) => guardar(() => { db.gravar("cartao", c.id, { [k]: sim }); if (sim && evento) auto(evento, c.id, id); });
  const item = i => h("div", { class: "item" }, h("input", { type: "checkbox", checked: !!i.feito, "aria-label": i.texto, onchange: e => guardar(() => { db.gravar("item", i.id, { feito: e.target.checked }); const t = db.listar("item", k => k.cartao === c.id); if (e.target.checked && t.every(k => k.feito)) auto("checklist", c.id); }) }), h("span", {}, i.texto, i.prazo ? " (até " + dia(i.prazo) + ")" : "", i.pessoa ? ", " + nomeDe(i.pessoa) : ""),
    h("select", { class: "mini", "aria-label": "Opções de " + i.texto, onchange: e => { const v = e.target.value; soltar(); if (v === "mudar") { const n = prompt("Mudar o item", i.texto); if (n && n.trim()) guardar(() => db.gravar("item", i.id, { texto: n.trim().slice(0, 300) })); return; } guardar(() => { if (v === "sobe" || v === "desce") { const ir = todos.filter(k => (k.checklist || null) === (i.checklist || null)), p = ir.findIndex(k => k.id === i.id) + (v === "sobe" ? -1 : 1); if (p >= 0 && p < ir.length) db.posicionar("item", i.id, ir, p); } else if (v === "tirar") db.gravar("item", i.id, { apagado: true }); else if (v === "cartao") { const d = cartoes(c.lista); db.posicionar("cartao", novoId(), d, d.length, { titulo: i.texto, lista: c.lista, quadro: c.quadro, criado: Date.now(), prazo: i.prazo || null }); db.gravar("item", i.id, { apagado: true }); } else if (v.startsWith("p:")) db.gravar("item", i.id, { pessoa: v.slice(2) || null }); else if (v.startsWith("d:")) db.gravar("item", i.id, { prazo: F.somaDias(hoje(), Number(v.slice(2))) }); }); } },
      h("option", { value: "" }, "Opções"), h("option", { value: "mudar" }, "Mudar o texto"), h("option", { value: "sobe" }, "Subir"), h("option", { value: "desce" }, "Descer"), h("option", { value: "cartao" }, "Virar cartão"), db.listar("pessoa").map(p => h("option", { value: "p:" + p.id }, "Dar para " + p.nome)), [["0", "Para hoje"], ["1", "Para amanhã"], ["7", "Para daqui a 7 dias"]].map(([d, t]) => h("option", { value: "d:" + d }, t)), h("option", { value: "tirar" }, "Tirar")));
  const bloco = (k, its) => [h("div", { class: "cabk" }, h("h3", {}, (k ? k.nome : "Checklist") + (its.length ? " (" + its.filter(i => i.feito).length + " de " + its.length + ")" : "")), k ? h("button", { class: "liso", onclick: () => { guardar(() => { db.gravar("checklist", k.id, { apagado: true }); its.forEach(i => db.gravar("item", i.id, { apagado: true })); }); recado("Checklist tirada.", () => guardar(() => { db.gravar("checklist", k.id, { apagado: false }); its.forEach(i => db.gravar("item", i.id, { apagado: false })); })); } }, "Tirar") : null),
    its.length ? h("progress", { max: its.length, value: its.filter(i => i.feito).length }) : null, ...its.map(item), linhaForm("t" + (k ? k.id.slice(0, 6) : ""), "Novo item", "Adicionar", v => guardar(() => db.posicionar("item", novoId(), its, its.length, { cartao: c.id, checklist: k ? k.id : null, texto: v })))];
  const cps = db.listar("campo", k => k.quadro === c.quadro), votos = marcados(c, "v_"), botoes = db.listar("regra", r => r.quadro === c.quadro && r.quando === "botao" && r.ativa !== false), anexos = db.listar("anexo", a => a.cartao === c.id);
  const dest = destinos(c.quadro), espelhos = db.listar("cartao", k => k.espelho === c.id && !k.arquivado), dias = F.diasNaLista(c);
  return [h("div", { class: "cab" }, h("textarea", { rows: 1, "aria-label": c.pai ? "Nome da etapa" : "Título", maxlength: 500, onchange: campo("cartao", c, c.pai ? "etapa" : "titulo"), value: c.pai ? c.etapa : c.titulo }), h("button", { class: "perigo", onclick: () => excluirCartao(c) }, "Excluir"), x),
    ehUrl(c.titulo) ? h("p", { class: "links" }, h("a", { href: c.titulo, target: c.titulo.startsWith(location.origin) ? null : "_blank", rel: "noopener noreferrer" }, "Abrir " + nomeCartao(c))) : null,
    h("label", { class: "cheque" }, h("input", { type: "checkbox", checked: !!c.feito, onchange: e => guardar(() => marcarFeito(c.id, e.target.checked)) }), "Concluído"),
    h("div", { class: "dupla" }, h("label", {}, "Lista", h("select", { onchange: e => { const v = e.target.value; soltar(); guardar(() => mudarLista(c.id, v)); } }, dest.map(l => h("option", { value: l.id, selected: l.id === c.lista }, l.nome)))),
      h("label", {}, "Repetir", h("select", { onchange: e => { const v = e.target.value; soltar(); g({ repete: v || null }); if (v && !c.prazo) recado("Coloque um prazo para a repetição funcionar."); } }, [["", "Não repete"], ["dia", "Todo dia"], ["semana", "Toda semana"], ["mes", "Todo mês"]].map(([v, t]) => h("option", { value: v, selected: v === (c.repete || "") }, t)))),
      ...[["inicio", "Começo"], ["prazo", "Prazo"]].map(([k, t]) => h("label", {}, t, h("input", { type: "date", value: c[k] || "", onchange: e => { const v = e.target.value; soltar(); guardar(() => { db.gravar("cartao", c.id, { [k]: v || null, ...(k === "prazo" && !v ? { hora: null } : {}) }); }); } }))),
      ...(c.prazo ? [h("label", {}, "Hora do prazo", h("input", { type: "time", value: c.hora || "", onchange: e => g({ hora: e.target.value || null }) })), h("label", {}, "Lembrar", h("select", { onchange: e => { const v = e.target.value; soltar(); g({ avisa: v === "" ? null : Number(v) }); } }, AVISA.map(([v, t]) => h("option", { value: v, selected: v === (F.temAviso(c) ? String(c.avisa) : "") }, t))))] : [])),
    c.prazo ? h("p", { class: "links" }, h("a", { href: linkAgenda(c), target: "_blank", rel: "noopener noreferrer" }, "Pôr na minha Agenda do Google"), F.temAviso(c) ? h("small", {}, "O lembrete aparece para os responsáveis e para quem segue, com o app aberto." + (c.hora ? "" : " Sem hora, conta a partir das 8h.")) : null) : null,
    dias ? h("p", { class: "vazio" }, "Há " + dias + (dias > 1 ? " dias" : " dia") + " na lista " + nomeLista(c.lista) + ".") : null,
    h("div", { class: "junto" }, h("button", { disabled: pos <= 0, onclick: () => mover(-1) }, "Subir"), h("button", { disabled: pos >= mesma.length - 1, onclick: () => mover(1) }, "Descer"), h("button", { "aria-pressed": String(c["s_" + eu] === true), onclick: () => g({ ["s_" + eu]: c["s_" + eu] !== true }) }, c["s_" + eu] ? "Seguindo" : "Seguir"), h("button", { "aria-pressed": String(c["v_" + eu] === true), onclick: () => g({ ["v_" + eu]: c["v_" + eu] !== true }) }, "Votar" + (votos.length ? " (" + votos.length + ")" : ""))),
    ...(botoes.length ? [h("div", { class: "escolhas", style: "margin-top:10px" }, botoes.map(r => h("button", { onclick: () => guardar(() => { autom = true; try { F.aplicar(db, r, c.id); } finally { autom = false; } }) }, r.rotulo)))] : []),
    ...(PEDIDOS ? secaoPedido(c) : []),
    ...secao("Responsáveis", h("div", { class: "escolhas" }, db.listar("pessoa").map(p => h("button", { "aria-pressed": String(c["r_" + p.id] === true), onclick: () => marca("r_" + p.id, null, p.id, c["r_" + p.id] !== true) }, p.nome)))),
    ...secao("Etiquetas", h("div", { class: "escolhas" }, etiquetas(c.quadro).map(t => h("button", { cor: t.cor, "aria-pressed": String(c["e_" + t.id] === true), onclick: () => marca("e_" + t.id, "etiqueta", t.id, c["e_" + t.id] !== true) }, t.nome)))),
    ...secao("Detalhes", ...(c.texto && !ficha.edita ? [rico(c.texto), h("button", { class: "liso", onclick: () => { ficha.edita = true; telaFicha(); $("#ficha [name=texto]").focus(); } }, "Mudar os detalhes")]
      : [h("div", { class: "junto formata", onmousedown: e => e.preventDefault() }, [["Negrito", "**"], ["Riscado", "~~"], ["Lista", "- ", null], ["Título", "# ", null]].map(([n, a, b]) => h("button", { class: "liso", "data-formata": "", onclick: () => formatar(a, b) }, n))),
        h("textarea", { name: "texto", "aria-label": "Detalhes", maxlength: 15000, rows: 6, placeholder: "Medidas, material, contato...", value: c.texto || "", onchange: e => { ficha.edita = false; campo("cartao", c, "texto")(e); } }), c.texto ? h("button", { class: "liso", onclick: () => { if (ficha) ficha.edita = false; telaFicha(); } }, "Pronto") : null])),
    ...secao("Local", h("input", { "aria-label": "Local", placeholder: "Cidade ou endereço", maxlength: 200, value: c.local || "", onchange: campo("cartao", c, "local") }), c.local ? h("p", { class: "links" }, h("a", { href: mapa(c.local), target: "_blank", rel: "noopener noreferrer" }, "Abrir no Google Maps")) : null),
    ...(cps.length ? secao("Campos", h("div", { class: "dupla" }, cps.map(k => { const v = c["c_" + k.id], muda = n => g({ ["c_" + k.id]: n });
      return h("label", {}, k.nome, k.tipo === "sim" ? h("input", { type: "checkbox", checked: v === true, onchange: e => muda(e.target.checked) }) : k.tipo === "lista" ? h("select", { onchange: e => { const n = e.target.value; soltar(); muda(n || null); } }, ["", ...String(k.opcoes || "").split("\n").filter(Boolean)].map(o => h("option", { value: o, selected: o === (v || "") }, o || "-"))) : h("input", { type: { numero: "number", data: "date" }[k.tipo] || "text", step: "any", value: v ?? "", maxlength: 500, onchange: e => muda(e.target.value === "" ? null : k.tipo === "numero" ? Number(e.target.value) : e.target.value) })); }))) : []),
    ...(soltos.length || !ks.length ? bloco(null, soltos) : []), ...ks.flatMap(k => bloco(k, todos.filter(i => i.checklist === k.id))), linhaForm("nk", "Nome da checklist nova", "Criar checklist", v => guardar(() => db.gravar("checklist", novoId(), { cartao: c.id, nome: v, ordem: Date.now() })), 80),
    ...secao("Anexos", ...anexos.map(a => h("div", { class: "item" }, h("a", { href: /^https?:\/\//i.test(a.url) ? a.url : null, target: "_blank", rel: "noopener noreferrer" }, a.nome), h("button", { class: "liso", onclick: () => { guardar(() => db.gravar("anexo", a.id, { apagado: true })); recado("Anexo tirado.", () => guardar(() => db.gravar("anexo", a.id, { apagado: false }))); } }, "Tirar"))),
      linhaForm("lk", "Colar link do arquivo (Drive, site...)", "Anexar", v => { if (!/^https?:\/\/\S+$/i.test(v)) { recado("O link precisa começar com http:// ou https://"); return false; } guardar(() => { db.gravar("anexo", novoId(), { cartao: c.id, url: v, nome: decodeURIComponentOk(v.replace(/^https?:\/\//i, "")).slice(0, 80), ordem: Date.now() }); }); }, 2000)),
    h("label", { class: "campo", style: "margin-top:8px" }, "Ou escolher um arquivo deste aparelho", h("input", { type: "file", onchange: e => { const a = e.target.files[0]; soltar(); anexarArquivo(c.id, a); } })),
    ...secao("Foto", FOTO.test(c.foto || "") ? h("img", { class: "fotog", src: c.foto, alt: "Foto do cartão" }) : null, h("label", { class: "campo" }, c.foto ? "Trocar a foto" : "Tirar ou escolher uma foto (no PC, também dá para colar com Ctrl+V)", h("input", { type: "file", accept: "image/*", onchange: e => { const a = e.target.files[0]; soltar(); anexarArquivo(c.id, a, true); } })), c.foto ? h("button", { class: "liso", onclick: () => comVolta(() => db.gravar("cartao", c.id, { foto: null }), "Foto tirada da frente. O arquivo continua nos anexos.") }, "Tirar da frente") : null),
    ...secao("Figurinhas", h("div", { class: "escolhas" }, FIGURAS.map(f => h("button", { "aria-label": "Figurinha " + f, "aria-pressed": String((c.fig || "").includes(f)), onclick: () => g({ fig: (c.fig || "").includes(f) ? c.fig.replace(f, "") || null : (c.fig || "") + f }) }, f)))),
    ...secao("Mostrar também em", ...espelhos.map(k => h("div", { class: "item" }, h("span", {}, ((db.ler("quadro", k.quadro) || {}).nome || "?") + ": " + nomeLista(k.lista)), h("button", { class: "liso", onclick: () => comVolta(() => db.gravar("cartao", k.id, { apagado: true }), "Espelho tirado.") }, "Tirar"))),
      escolha("Espelhar em", "", [["", "Escolher a lista"], ...dest.filter(l => l.id !== c.lista && !espelhos.some(k => k.lista === l.id)).map(l => [l.id, l.nome])], v => v && guardar(() => F.espelhar(db, c.id, v))), h("small", { class: "dica" }, "É o mesmo cartão em dois lugares: o que mudar em um muda no outro.")),
    ...secao("Capa", h("div", { class: "escolhas" }, h("button", { "aria-pressed": String(!c.capa), onclick: () => g({ capa: null }) }, "Sem capa"), Object.entries(CORES).map(([k, [cor]]) => h("button", { class: "amostra", cor, title: "Capa " + (Object.keys(CORES).indexOf(k) + 1), "aria-label": "Capa " + (Object.keys(CORES).indexOf(k) + 1), "aria-pressed": String(c.capa === k), onclick: () => g({ capa: k }) })))),
    ...secao("Comentários", linhaForm("n", "Escrever comentário", "Enviar", v => guardar(() => db.gravar("nota", novoId(), { cartao: c.id, texto: v, autor: eu, ordem: -Date.now() })), 4000),
      ...db.listar("nota", n => n.cartao === c.id).map(n => h("div", { class: "nota" }, h("small", {}, nomeDe(n.autor) + ", " + quando(-n.ordem) + (n.editado ? " (editado)" : "")), rico(n.texto), h("button", { class: "liso", "aria-pressed": String(n["x_" + eu] === true), onclick: () => guardar(() => db.gravar("nota", n.id, { ["x_" + eu]: n["x_" + eu] !== true })) }, "Curtir" + (marcados(n, "x_").length ? " (" + marcados(n, "x_").length + ")" : "")), n.autor === eu ? h("div", {}, h("button", { class: "liso", onclick: () => { const v = prompt("Mudar o comentário", n.texto); if (v && v.trim() && v !== n.texto) guardar(() => db.gravar("nota", n.id, { texto: v.trim().slice(0, 4000), editado: true })); } }, "Mudar"), h("button", { class: "liso", onclick: () => { guardar(() => db.gravar("nota", n.id, { apagado: true })); recado("Comentário apagado.", () => guardar(() => db.gravar("nota", n.id, { apagado: false }))); } }, "Apagar")) : null))),
    h("details", { open: ficha.hist, ontoggle: e => { if (ficha) ficha.hist = e.target.open; } }, h("summary", {}, "Histórico"), db.listar("acao", a => a.cartao === c.id).slice(0, 100).map(a => linhaAcao(a))),
    h("div", { class: "acoes" }, h("button", { onclick: () => { let n; guardar(() => { n = F.copiarCartao(db, c.id, { titulo: c.titulo + " (cópia)", criado: Date.now(), feito: false }, (c.ordem || 0) + .5); }); abrir(n); } }, "Copiar cartão"), h("button", { "aria-pressed": String(!!c.modelo), onclick: () => g({ modelo: !c.modelo }) }, c.modelo ? "É um modelo" : "Usar como modelo"),
      h("button", { onclick: async () => { try { await navigator.clipboard.writeText(location.origin + location.pathname + "#q=" + c.quadro + "&c=" + c.id); recado("Link do cartão copiado."); } catch { recado("O navegador não deixou copiar o link."); } } }, "Copiar link"), h("button", { onclick: () => { arquivar("cartao", c.id, "Cartão arquivado."); } }, "Arquivar cartão"))].flat();
}
// miniatura pequena, guardada junto com o cartão; o arquivo original vai para o Drive
async function miniatura(arq, tentativas, max) {
  const b = await createImageBitmap(arq);
  for (const [w, q] of tentativas) {
    const k = Math.min(1, w / b.width, w / b.height), t = h("canvas", { width: Math.max(1, Math.round(b.width * k)), height: Math.max(1, Math.round(b.height * k)) }), x = t.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, t.width, t.height); x.drawImage(b, 0, 0, t.width, t.height);
    let u = t.toDataURL("image/webp", q); if (!u.startsWith("data:image/webp")) u = t.toDataURL("image/jpeg", q);
    if (u.length <= max) return u;
  }
  return null;
}
async function anexarArquivo(id, a, daFoto) {
  if (!a) return;
  if (a.size > 50e6) return recado("O arquivo passa de 50 MB. Coloque no Drive e cole o link.");
  if (a.type.startsWith("image/") && (daFoto || !db.ler("cartao", id).foto)) {
    let u = null; try { u = await miniatura(a, [[320, .6], [280, .5], [240, .4], [180, .35], [120, .3]], 12000); } catch { }
    if (u) guardar(() => db.gravar("cartao", id, { foto: u })); else if (daFoto) recado("Não consegui abrir esta imagem. Use JPG ou PNG.");
  } else if (daFoto) return recado("Este arquivo não é uma imagem.");
  if (DEMO) return recado("Na demonstração, o arquivo não vai para o Drive. No programa ligado ao Drive, vai.");
  recado("Mandando " + a.name + " para o Drive...");
  try { const url = await nuvem.anexar(a); guardar(() => db.gravar("anexo", novoId(), { cartao: id, url, nome: a.name.slice(0, 200), ordem: Date.now() })); recado("Arquivo anexado."); }
  catch (e) { recado(e instanceof SemLogin ? "Seu acesso ao Google venceu. Entre de novo e anexe outra vez." : "Não consegui mandar o arquivo. Confira a internet e tente de novo."); }
}
const decodeURIComponentOk = t => { try { return decodeURIComponent(t); } catch { return t; } };
const quando = t => new Date(t).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
// pergunta antes de excluir; "Não excluir" volta para onde a pessoa estava
function pedeExcluir(titulo, texto, ids, feito, doQuadro) { soltar(); ficha = { tipo: "excluir", titulo, texto, ids, feito, doQuadro, volta: ficha }; telaFicha(); $("#ficha .naoex").focus(); }
function fichaExcluir(_, x) {
  const { titulo, texto, ids, feito, volta, doQuadro } = ficha;
  return [h("div", { class: "cab" }, h("h2", { style: "flex:1" }, titulo), x), h("p", {}, texto), h("p", { class: "vazio" }, doQuadro ? "Some para todo mundo. Só dá para voltar no Desfazer, que fica 20 segundos na tela. Para guardar o quadro, use Arquivar." : "Some para todo mundo. Se for engano, dá para trazer de volta na aba Histórico."),
    h("div", { class: "acoes" }, h("button", { class: "naoex", onclick: () => { ficha = volta || null; telaFicha(); } }, "Não excluir"), h("button", { class: "perigo", onclick: () => { ficha = null; sel.clear(); selecionando = false; comVolta(() => doQuadro ? F.excluirQuadro(db, doQuadro) : ids.forEach(id => F.excluir(db, id)), feito, doQuadro ? 20000 : undefined); } }, "Excluir"))];
}
const excluirCartao = c => c.pedido ? excluirPedido(c) : pedeExcluir("Excluir cartão?", nomeCartao(c) + (c.pai ? ". Só esta etapa sai; o resto do pedido continua." : ""), [c.id], "Cartão excluído.");
const excluirPedido = p => { const n = db.listar("cartao", k => k.pai === p.id).length; pedeExcluir("Excluir pedido?", p.titulo + (n ? ", com as " + n + " etapas dele." : "."), [p.id], "Pedido excluído."); };
function excluirQuadro(q) {
  const ls = db.listar("lista", l => l.quadro === q.id), cs = db.listar("cartao", c => c.quadro === q.id && !c.espelho), meus = new Set(cs.map(c => c.id)), fora = db.listar("cartao", c => c.espelho && c.quadro !== q.id && meus.has(c.espelho)).length, n = (k, um, mais) => k + " " + (k === 1 ? um : mais);
  pedeExcluir("Excluir quadro?", (q.nome || "Sem nome") + ", com " + n(ls.length, "lista", "listas") + " e " + n(cs.length, "cartão", "cartões") + ", contando os arquivados." + (fora ? " Cartões dele que aparecem em outros quadros também somem de lá." : ""), [], "Quadro excluído.", q.id);
}
function arquivar(tipo, id, t) { soltar(); ficha = null; guardar(() => db.gravar(tipo, id, { arquivado: true })); recado(t, () => guardar(() => db.gravar(tipo, id, { arquivado: false }))); }
function fichaLista(l, x) {
  const ls = listas(), i = ls.findIndex(k => k.id === l.id), m = d => guardar(() => db.posicionar("lista", l.id, ls, i + d)), cs = cartoes(l.id);
  const escolhe = (rotulo, ops, faz) => h("label", { class: "campo" }, rotulo, h("select", { onchange: e => { const v = e.target.value; soltar(); if (v) faz(v); } }, h("option", { value: "" }, "Escolher"), ops.map(([v, t]) => h("option", { value: v }, t))));
  return [h("div", { class: "cab" }, h("textarea", { rows: 1, "aria-label": "Nome da lista", maxlength: 80, value: l.nome, onchange: campo("lista", l, "nome") }), x),
    h("div", { class: "acoes" }, h("button", { disabled: i <= 0, onclick: () => m(-1) }, "Mover para a esquerda"), h("button", { disabled: i >= ls.length - 1, onclick: () => m(1) }, "Mover para a direita"), h("button", { onclick: () => { guardar(() => F.copiarLista(db, l.id, { nome: l.nome + " (cópia)" })); fechar(); } }, "Copiar lista"), h("button", { "aria-pressed": String(!!l.fechada), onclick: () => guardar(() => db.gravar("lista", l.id, { fechada: !l.fechada })) }, l.fechada ? "Abrir lista" : "Recolher lista")),
    h("div", { class: "pilhaf" }, h("label", { class: "campo" }, "Limite de cartões (0 = sem limite)", h("input", { type: "number", min: 0, max: 999, value: l.limite || 0, onchange: e => guardar(() => db.gravar("lista", l.id, { limite: Math.max(0, Math.round(Number(e.target.value) || 0)) })) })),
      h("label", { class: "campo" }, "Cor da lista", escolha("Cor da lista", l.cor || "", [["", "Sem cor"], ["verde", "Verde"], ["azul", "Azul"], ["vermelho", "Vermelho"], ["laranja", "Laranja"], ["roxo", "Roxo"], ["cinza", "Cinza"]], v => guardar(() => db.gravar("lista", l.id, { cor: v || null })))),
      escolhe("Ordenar cartões por", [["prazo", "Prazo mais perto"], ["nome", "Nome"], ["novo", "Mais novos"], ["antigo", "Mais antigos"], ["votos", "Mais votados"]], v => guardar(() => F.ordenar(db, l.id, v))),
      escolhe("Levar todos os cartões para", ls.filter(k => k.id !== l.id).map(k => [k.id, k.nome]), v => { guardar(() => F.moverTodos(db, l.id, v)); recado(cs.length + " cartões movidos."); }),
      escolhe("Levar a lista para outro quadro", db.listar("quadro", q => !q.arquivado && q.id !== quadro).map(q => [q.id, q.nome]), v => { guardar(() => { db.gravar("lista", l.id, { quadro: v, ordem: Date.now() }); db.listar("cartao", c => c.lista === l.id).forEach(c => db.gravar("cartao", c.id, { quadro: v })); }); fechar(); })),
    h("div", { class: "acoes" }, h("button", { disabled: !cs.length, onclick: () => { guardar(() => cs.forEach(c => db.gravar("cartao", c.id, { arquivado: true }))); recado(cs.length + " cartões arquivados.", () => guardar(() => cs.forEach(c => db.gravar("cartao", c.id, { arquivado: false })))); } }, "Arquivar todos os cartões"), h("button", { onclick: () => arquivar("lista", l.id, "Lista arquivada com os cartões dela.") }, "Arquivar lista"))];
}
function baixar(nome, texto, tipo) { const a = h("a", { href: URL.createObjectURL(new Blob([texto], { type: tipo })), download: nome.replace(/[\\/:*?"<>|]/g, "-") }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
function planilha(q) {
  const cps = db.listar("campo", k => k.quadro === q.id), et = etiquetas(q.id);
  return F.csv([["Lista", "Cartão", "Responsáveis", "Etiquetas", "Começo", "Prazo", "Hora", "Concluído", "Detalhes", ...cps.map(k => k.nome)], ...listas().flatMap(l => cartoes(l.id).filter(c => !F.separador(c)).map(vista).map(c => [l.nome, c.titulo, marcados(c, "r_").map(nomeDe).join(", "), et.filter(t => c["e_" + t.id]).map(t => t.nome).join(", "), c.inicio, c.prazo, c.hora, c.feito ? "Sim" : "Não", c.texto, ...cps.map(k => c["c_" + k.id] === true ? "Sim" : c["c_" + k.id])]))]);
}
function fichaQuadro(q, x) {
  const volta = (tipo, o, n) => h("div", { class: "item" }, h("span", {}, n), h("button", { onclick: () => guardar(() => o.pedido && F.cancelado(o) ? F.cancelarPedido(db, o.id, false) : db.gravar(tipo, o.id, { arquivado: false })) }, "Restaurar"), tipo === "cartao" ? h("button", { class: "perigo", "aria-label": "Excluir " + n, onclick: () => excluirCartao(o) }, "Excluir") : null);
  const la = db.listar("lista", l => l.quadro === q.id && l.arquivado), ca = db.listar("cartao", c => c.quadro === q.id && c.arquivado && !(c.pai && F.cancelado(c))), g = o => guardar(() => db.gravar("quadro", q.id, o));
  const tira = (tipo, o, t) => h("button", { class: "liso", onclick: () => { guardar(() => db.gravar(tipo, o.id, { apagado: true })); recado(t, () => guardar(() => db.gravar(tipo, o.id, { apagado: false }))); } }, "Tirar");
  return [h("div", { class: "cab" }, h("textarea", { rows: 1, "aria-label": "Nome do quadro", maxlength: 80, value: q.nome, onchange: campo("quadro", q, "nome") }), h("button", { class: "perigo", onclick: () => excluirQuadro(q) }, "Excluir"), x),
    h("textarea", { "aria-label": "Sobre o quadro", placeholder: "Para que serve este quadro?", maxlength: 4000, value: q.texto || "", onchange: campo("quadro", q, "texto") }),
    h("div", { class: "acoes" }, h("button", { "aria-pressed": String(q["f_" + eu] === true), onclick: () => g({ ["f_" + eu]: q["f_" + eu] !== true }) }, q["f_" + eu] ? "Nos favoritos" : "Favoritar"), h("button", { "aria-pressed": String(!!q.modelo), onclick: () => g({ modelo: !q.modelo }) }, q.modelo ? "É um modelo" : "Usar como modelo"), h("button", { onclick: () => { let n; soltar(); guardar(() => { n = F.copiarQuadro(db, q.id, q.nome + " (cópia)"); }); irPara(n); } }, "Copiar quadro"), h("button", { onclick: () => { let n; soltar(); guardar(() => { n = F.copiarQuadro(db, q.id, q.nome + " (novo)", false); }); irPara(n); } }, "Copiar só as listas"), h("button", { onclick: () => baixar(q.nome + ".csv", planilha(q), "text/csv;charset=utf-8") }, "Baixar planilha"), h("button", { onclick: () => { fechar(); setTimeout(() => window.print(), 100); } }, "Imprimir")),
    h("div", { class: "pilhaf" }, h("label", { class: "campo" }, "Destacar cartão parado na mesma lista há quantos dias (0 = não destacar)", h("input", { type: "number", min: 0, max: 365, value: q.parado ?? 5, onchange: e => g({ parado: Math.min(365, Math.max(0, Math.round(Number(e.target.value) || 0))) }) }))),
    ...secao("Fundo do quadro", h("div", { class: "escolhas" }, h("button", { "aria-pressed": String(!q.fundo), onclick: () => g({ fundo: null }) }, "Padrão"), Object.entries(FUNDOS).map(([k, [cor, n]]) => h("button", { class: "amostra", cor, title: n, "aria-label": "Fundo " + n, "aria-pressed": String(q.fundo === k), onclick: () => g({ fundo: k }) }))), h("label", { class: "campo", style: "margin-top:8px" }, "Ou usar uma foto", h("input", { type: "file", accept: "image/*", onchange: async e => { const a = e.target.files[0]; soltar(); if (!a) return; let u = null; try { u = await miniatura(a, [[800, .5], [640, .4], [480, .35], [360, .3], [240, .3]], 19500); } catch { } u ? guardar(() => db.gravar("quadro", q.id, { fundo: u })) : recado("Não consegui usar esta imagem. Use JPG ou PNG."); } }))),
    h("label", { class: "cheque" }, h("input", { type: "checkbox", checked: !parado(), onchange: e => { por("pcp_mov", e.target.checked); animar(e.target.checked); } }), "Animações neste aparelho"),
    h("button", { class: "liso", onclick: () => { ficha = { tipo: "ajuda" }; telaFicha(); } }, "Ver os atalhos do teclado"),
    ...secao("Etiquetas", ...etiquetas(q.id).map(t => h("div", { class: "junto" }, h("span", { class: "tag", cor: t.cor, style: "width:28px" }), h("input", { "aria-label": "Nome da etiqueta " + t.nome, value: t.nome, maxlength: 30, onchange: e => { const v = e.target.value.trim(); if (v) guardar(() => t.fixa ? db.gravar("quadro", q.id, { ["tag_" + t.id]: v }) : db.gravar("etiqueta", t.id, { nome: v })); } }), t.fixa ? null : tira("etiqueta", t, "Etiqueta tirada."))),
      linhaForm("ne", "Etiqueta nova", "Criar", v => guardar(() => { const n = db.listar("etiqueta", e => e.quadro === q.id).length; db.gravar("etiqueta", novoId(), { quadro: q.id, nome: v, cor: ["#34507a", "#8a3324", "#2f6b4f", "#6b4a86", "#806000", "#3b3f45"][n % 6], ordem: n }); }), 30)),
    ...secao("Campos dos cartões", ...db.listar("campo", k => k.quadro === q.id).map(k => h("div", { class: "item" }, h("span", {}, k.nome + " (" + ({ texto: "texto", numero: "número", data: "data", sim: "sim ou não", lista: "opções" }[k.tipo]) + ")"), tira("campo", k, "Campo tirado."))),
      h("form", { class: "pilhaf", onsubmit: e => { e.preventDefault(); const f = e.target, n = f.nc.value.trim(), tipo = f.tp.value, op = f.op.value.split(",").map(s => s.trim()).filter(Boolean).join("\n"); if (!n) return; if (tipo === "lista" && !op) return recado("Escreva as opções separadas por vírgula."); soltar(); guardar(() => db.gravar("campo", novoId(), { quadro: q.id, nome: n, tipo, opcoes: op || null, ordem: Date.now() })); } }, h("input", { name: "nc", placeholder: "Nome do campo (ex.: Nº da OP)", "aria-label": "Nome do campo", maxlength: 40 }), h("select", { name: "tp", "aria-label": "Tipo do campo" }, [["texto", "Texto"], ["numero", "Número"], ["data", "Data"], ["sim", "Sim ou não"], ["lista", "Lista de opções"]].map(([v, t]) => h("option", { value: v }, t))), h("input", { name: "op", placeholder: "Opções, separadas por vírgula", "aria-label": "Opções do campo", maxlength: 500 }), h("button", {}, "Criar campo"))),
    ...secao("Arquivados", ...(la.length + ca.length ? [...la.map(l => volta("lista", l, "Lista: " + l.nome)), ...ca.map(c => volta("cartao", c, c.titulo))] : [h("p", { class: "vazio" }, "Nada arquivado.")])),
    h("div", { class: "acoes" }, h("button", { onclick: () => { arquivar("quadro", q.id, "Quadro arquivado."); irPara(""); } }, "Arquivar quadro"))];
}

/* ---------- visões do quadro ---------- */
const VISOES = { clientes: "Clientes", status: "Status", quadro: "Quadro", equipamentos: "Equipamentos", tabela: "Tabela", calendario: "Calendário", tempo: "Linha do tempo", painel: "Painel", locais: "Locais", regras: "Automações", historico: "Histórico" };
const DE_PEDIDO = ["clientes", "status"], temPedidos = q => PEDIDOS && db.listar("cartao", c => c.quadro === q && c.pedido && (!c.arquivado || F.cancelado(c))).length > 0;
const endereco = v => "q=" + quadro + (v && (v !== "quadro" || temPedidos(quadro)) ? "&v=" + v : "");
const abas = () => h("nav", { class: "visoes", "aria-label": "Visões do quadro" }, visoesDoQuadro().map(([k, t]) => h("button", { "aria-current": visao === k ? "page" : null, onclick: () => { location.hash = endereco(k); } }, t)));
const TODOS = ["tabela", "calendario", "tempo"], emTodos = () => tudoNaTabela && TODOS.includes(visao);
const doQuadro = () => {
  const ls = new Map((emTodos() ? db.listar("lista", l => !l.arquivado && db.ler("quadro", l.quadro) && !db.ler("quadro", l.quadro).arquivado) : listas()).map((l, i) => [l.id, { ...l, i }])), ja = new Set();
  return db.listar("cartao", c => !c.arquivado && ls.has(c.lista) && !F.separador(c) && vivo(c)).sort((a, b) => ls.get(a.lista).i - ls.get(b.lista).i).map(vista).filter(c => passa(c) && !ja.has(c.id) && ja.add(c.id));
};
const caixaTudo = () => h("label", { class: "cheque" }, h("input", { type: "checkbox", checked: tudoNaTabela, onchange: e => { tudoNaTabela = e.target.checked; soltar(); desenhar(); } }), "Mostrar os cartões de todos os quadros");
const data = p => p ? p.split("-").reverse().join("/") : "";
const ligacao = c => h("button", { class: "abrec", onclick: () => abrir(c.id) }, nomeCartao(c));
const escolha = (rotulo, valor, ops, faz) => h("select", { "aria-label": rotulo, onchange: e => { const v = e.target.value; soltar(); faz(v); } }, ops.map(([v, t]) => h("option", { value: v, selected: v === valor }, t)));
// filtros com nome: ficam na pessoa, então valem no PC e no celular dela
function filtrosSalvos(tem) {
  let l = []; try { l = JSON.parse((db.ler("pessoa", eu) || {}).fs || "[]"); } catch { } if (!Array.isArray(l)) l = [];
  const poe = n => guardar(() => db.gravar("pessoa", eu, { fs: JSON.stringify(n) }));
  return [...l.filter(f => f.q === quadro).map(f => h("span", { class: "salvo" }, h("button", { onclick: () => { dePessoa = f.p || ""; filtro = { etiqueta: f.e || "", prazo: f.z || "" }; busca = f.b || ""; topo(); desenhar(); } }, f.n), h("button", { class: "liso", "aria-label": "Tirar o filtro " + f.n, onclick: () => poe(l.filter(x => x !== f)) }, "×"))),
    tem ? h("button", { onclick: () => { const n = prompt("Nome para este filtro"); if (n && n.trim()) poe([...l, { q: quadro, n: n.trim().slice(0, 30), p: dePessoa, e: filtro.etiqueta, z: filtro.prazo, b: busca.trim() }].slice(-40)); } }, "Guardar este filtro") : null];
}
function filtros() {
  const n = [dePessoa, filtro.etiqueta, filtro.prazo].filter(Boolean).length;
  return [h("button", { "aria-expanded": String(filtrosAbertos), onclick: () => { filtrosAbertos = !filtrosAbertos; desenhar(); } }, icone("funil"), "Filtrar" + (n ? " (" + n + ")" : "")),
    filtrosAbertos ? h("div", { class: "filtros" }, ...filtrosSalvos(n || busca.trim()), escolha("Pessoa", dePessoa, [["", "Todas as pessoas"], ...db.listar("pessoa").map(p => [p.id, p.nome])], v => { dePessoa = v; desenhar(); }), escolha("Etiqueta", filtro.etiqueta, [["", "Todas as etiquetas"], ...etiquetas(quadro).map(t => [t.id, t.nome])], v => { filtro.etiqueta = v; desenhar(); }),
      escolha("Prazo", filtro.prazo, [["", "Qualquer prazo"], ["atrasado", "Atrasados"], ["hoje", "Para hoje"], ["semana", "Próximos 7 dias"], ["sem", "Sem prazo"], ["aberto", "Não concluídos"], ["feito", "Concluídos"]], v => { filtro.prazo = v; desenhar(); }), n ? h("button", { class: "liso", onclick: () => { dePessoa = ""; filtro = { etiqueta: "", prazo: "" }; desenhar(); } }, "Limpar") : null) : null];
}
function visaoTabela() {
  const cols = [["feito", "Feito"], ["titulo", "Cartão"], ["lista", "Lista"], ["gente", "Responsáveis"], ["prazo", "Prazo"], ["etiqueta", "Etiquetas"]], nomes = c => ({ titulo: c.titulo, lista: (tudoNaTabela ? (db.ler("quadro", c.quadro) || {}).nome + ": " : "") + nomeLista(c.lista), gente: marcados(c, "r_").map(nomeDe).join(", "), prazo: (c.prazo || "9999") + (c.hora || ""), etiqueta: etiquetas(c.quadro).filter(t => c["e_" + t.id]).map(t => t.nome).join(", "), feito: c.feito ? "1" : "0" });
  let l = doQuadro().map(c => [c, nomes(c)]); if (ordemTab.c) l.sort((a, b) => a[1][ordemTab.c].localeCompare(b[1][ordemTab.c], "pt-BR", { numeric: true }) * ordemTab.s);
  return [caixaTudo(),
    l.length ? h("div", { class: "rolax" }, h("table", {}, h("thead", {}, h("tr", {}, cols.map(([k, t]) => h("th", { "aria-sort": ordemTab.c === k ? ordemTab.s > 0 ? "ascending" : "descending" : null }, h("button", { class: "liso", onclick: () => { ordemTab = { c: k, s: ordemTab.c === k ? -ordemTab.s : 1 }; desenhar(); } }, t))))),
      h("tbody", {}, l.map(([c, n]) => h("tr", { class: c.feito ? "feito" : "" }, h("td", {}, h("input", { type: "checkbox", checked: !!c.feito, "aria-label": "Concluir " + c.titulo, onchange: e => guardar(() => marcarFeito(c.id, e.target.checked)) })), h("td", {}, ligacao(c)), h("td", {}, n.lista), h("td", {}, n.gente), h("td", { class: atrasado(c) ? "atrasado" : "" }, prazoTxt(c)), h("td", {}, n.etiqueta)))))) : h("p", { class: "vazio" }, "Nenhum cartão para mostrar.")];
}
function visaoCalendario() {
  const ref = F.deIso(calRef), mes = calModo === "mes", ini = mes ? new Date(ref.getFullYear(), ref.getMonth(), 1) : ref, p0 = F.somaDias(F.iso(ini), -ini.getDay()), fimMes = new Date(ref.getFullYear(), ref.getMonth() + 1, 0), n = mes ? Math.ceil((ini.getDay() + fimMes.getDate()) / 7) * 7 : 7;
  const por = {}; for (const c of doQuadro()) if (c.prazo) (por[c.prazo] ||= []).push(c);
  const anda = s => { calRef = mes ? F.iso(new Date(ref.getFullYear(), ref.getMonth() + s, 1)) : F.somaDias(calRef, 7 * s); desenhar(); }, solta = d => e => { e.preventDefault(); const c = db.ler("cartao", e.dataTransfer.getData("text/plain")); if (!c || c.prazo === d) return; const dif = c.inicio && c.prazo ? Math.round((F.deIso(d) - F.deIso(c.prazo)) / 864e5) : 0; guardar(() => db.gravar("cartao", c.id, { prazo: d, ...(dif ? { inicio: F.somaDias(c.inicio, dif) } : {}) })); };
  return [h("div", { class: "barrinha" }, h("button", { "aria-label": mes ? "Mês anterior" : "Semana anterior", onclick: () => anda(-1) }, "‹"), h("h2", {}, mes ? ref.toLocaleDateString("pt-BR", { month: "long", year: "numeric" }) : data(p0) + " a " + data(F.somaDias(p0, 6))), h("button", { "aria-label": mes ? "Próximo mês" : "Próxima semana", onclick: () => anda(1) }, "›"), h("button", { onclick: () => { calRef = hoje(); desenhar(); } }, "Hoje"), escolha("Período", calModo, [["mes", "Mês"], ["semana", "Semana"]], v => { calModo = v; desenhar(); })),
    h("div", { class: "cal" }, ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map(t => h("div", { class: "cald" }, t)), Array.from({ length: n }, (_, i) => { const d = F.somaDias(p0, i), cs = por[d] || []; return h("div", { class: "calc" + (d === hoje() ? " hoje" : "") + (mes && F.deIso(d).getMonth() !== ref.getMonth() ? " fora" : "") + (cs.length ? "" : " nada"), ondragover: e => e.preventDefault(), ondrop: solta(d) }, h("small", {}, h("span", {}, F.deIso(d).getDate()), h("span", { class: "soc" }, F.deIso(d).toLocaleDateString("pt-BR", { weekday: "long" }))), cs.map(c => h("button", { class: "chip" + (c.feito ? " feito" : atrasado(c) ? " atrasado" : ""), draggable: "true", ondragstart: e => e.dataTransfer.setData("text/plain", c.id), onclick: () => abrir(c.id) }, (c.hora ? c.hora + " " : "") + nomeCartao(c)))); })), caixaTudo(),
    h("p", { class: "vazio" }, "Arraste um cartão para outro dia para mudar o prazo. No celular, abra o cartão.")];
}
function visaoTempo() {
  const N = 35, fim = F.somaDias(tempoRef, N - 1), cs = doQuadro().filter(c => c.prazo), dif = (a, b) => Math.round((F.deIso(a) - F.deIso(b)) / 864e5), dias = Array.from({ length: N }, (_, i) => F.somaDias(tempoRef, i));
  const grupos = tempoPor === "pessoa" ? [...db.listar("pessoa").map(p => [p.nome, cs.filter(c => c["r_" + p.id])]), ["Sem responsável", cs.filter(c => !marcados(c, "r_").length)]] : emTodos() ? db.listar("quadro", q => !q.arquivado).map(q => [q.nome, cs.filter(c => (db.ler("lista", c.lista) || {}).quadro === q.id)]) : listas().map(l => [l.nome, cs.filter(c => c.lista === l.id)]);
  const vis = grupos.map(([n, l]) => [n, l.filter(c => (c.inicio || c.prazo) <= fim && c.prazo >= tempoRef)]).filter(([, l]) => l.length), sem = doQuadro().length - cs.length;
  return [h("div", { class: "barrinha" }, h("button", { "aria-label": "Voltar duas semanas", onclick: () => { tempoRef = F.somaDias(tempoRef, -14); desenhar(); } }, "‹"), h("h2", {}, data(tempoRef) + " a " + data(fim)), h("button", { "aria-label": "Avançar duas semanas", onclick: () => { tempoRef = F.somaDias(tempoRef, 14); desenhar(); } }, "›"), h("button", { onclick: () => { tempoRef = F.somaDias(hoje(), -7); desenhar(); } }, "Hoje"), escolha("Agrupar", tempoPor, [["lista", "Por lista"], ["pessoa", "Por pessoa"]], v => { tempoPor = v; desenhar(); })),
    vis.length ? h("div", { class: "rolax" }, h("div", { class: "lt" }, h("div", { class: "ltg" }, dias.map(d => h("span", { class: d === hoje() ? "hoje" : "" }, F.deIso(d).getDate()))), vis.map(([n, l]) => [h("h3", {}, n), l.map(c => { const a = Math.max(0, dif(c.inicio && c.inicio <= c.prazo ? c.inicio : c.prazo, tempoRef)), b = Math.min(N - 1, dif(c.prazo, tempoRef)); return h("div", { class: "ltg" }, h("button", { class: "chip" + (c.feito ? " feito" : atrasado(c) ? " atrasado" : ""), style: "grid-column:" + (a + 1) + "/" + (b + 2), title: nomeCartao(c) + ", até " + prazoTxt(c), onpointerdown: e => esticar(e, c), onclick: e => { if (!e.currentTarget.dataset.puxou) abrir(c.id); } }, (c.inicio || c.prazo) >= tempoRef ? h("i", { class: "alca", "data-alca": "ini" }) : null, h("span", {}, nomeCartao(c)), c.prazo <= fim ? h("i", { class: "alca fim", "data-alca": "fim" }) : null)); })]).flat(2))) : h("p", { class: "vazio" }, "Nenhum cartão com prazo neste período."),
    caixaTudo(), h("p", { class: "vazio" }, "Puxe a ponta da barra para mudar o começo ou o prazo. Com o mouse, arraste a barra para mudar os dois."),
    sem ? h("p", { class: "vazio" }, sem + (sem > 1 ? " cartões estão" : " cartão está") + " sem prazo e não aparece" + (sem > 1 ? "m" : "") + " aqui.") : null];
}
// puxar a barra na linha do tempo: ponta esquerda = começo, ponta direita = prazo, meio = os dois (só com mouse, para não brigar com a rolagem)
function esticar(e, c) {
  const alca = e.target.dataset.alca, chip = e.currentTarget; if (e.button || e.pointerType !== "mouse" && !alca) return;
  const larg = chip.parentNode.getBoundingClientRect().width / 35, x0 = e.clientX, ini = c.inicio && c.inicio <= c.prazo ? c.inicio : c.prazo, dura = Math.round((F.deIso(c.prazo) - F.deIso(ini)) / 864e5); let d = 0;
  const move = v => { if (v.pointerId !== e.pointerId) return; d = Math.round((v.clientX - x0) / larg); if (alca === "ini") d = Math.min(d, dura); if (alca === "fim") d = Math.max(d, -dura); if (d) chip.dataset.puxou = "1"; const px = d * larg + "px"; if (alca === "ini") chip.style.marginLeft = px; else if (alca === "fim") chip.style.marginRight = -d * larg + "px"; else chip.style.transform = "translateX(" + px + ")"; };
  const acaba = v => { if (v.pointerId !== e.pointerId) return; for (const [t, f] of [["pointermove", move], ["pointerup", acaba], ["pointercancel", acaba]]) removeEventListener(t, f); chip.removeAttribute("data-puxou"); if (d) chip.dataset.puxou = "1"; if (v.type === "pointercancel" || !d) { chip.style.marginLeft = chip.style.marginRight = chip.style.transform = ""; return; }
    const cs = alca === "ini" ? { inicio: F.somaDias(ini, d) } : alca === "fim" ? { prazo: F.somaDias(c.prazo, d), ...(c.inicio ? {} : d > 0 ? { inicio: c.prazo } : {}) } : { prazo: F.somaDias(c.prazo, d), ...(c.inicio ? { inicio: F.somaDias(c.inicio, d) } : {}) };
    comVolta(() => db.gravar("cartao", c.id, cs), "Agora vai de " + data(cs.inicio || c.inicio || cs.prazo || c.prazo) + " a " + data(cs.prazo || c.prazo) + "."); };
  addEventListener("pointermove", move); addEventListener("pointerup", acaba); addEventListener("pointercancel", acaba);
}
function visaoPainel() {
  const i = F.indicadores(db, quadro, hoje(), hm()), ab = i.total - i.feitos, pl = (n, a, b) => n + " " + (n === 1 ? a : b);
  const barras = (t, l) => { const m = Math.max(1, ...l.map(x => x[1])); return h("section", {}, h("h2", {}, t), l.map(([n, v]) => h("div", { class: "barrah" }, h("span", {}, n), h("i", {}, h("b", { style: "width:" + v / m * 100 + "%" })), h("span", {}, v)))); };
  const cs = db.listar("cartao", c => c.quadro === quadro && !c.arquivado && !c.feito && !c.espelho && !F.separador(c));
  return [h("p", { class: "frase" }, pl(ab, "cartão aberto", "cartões abertos") + ", " + pl(i.atrasados, "atrasado", "atrasados") + " e " + pl(i.semana, "vence", "vencem") + " nos próximos 7 dias. " + pl(i.feitos, "já foi concluído", "já foram concluídos") + "."),
    h("div", { class: "painel" }, barras("Cartões em cada lista", i.listas), barras("Cartões abertos por pessoa", i.pessoas), barras("Cartões abertos por etiqueta", etiquetas(quadro).map(t => [t.nome, cs.filter(c => c["e_" + t.id]).length])), barras("Prazos dos cartões abertos", [["Atrasados", i.atrasados], ["Próximos 7 dias", i.semana], ["Mais para frente", ab - i.atrasados - i.semana - i.semPrazo], ["Sem prazo", i.semPrazo]]))];
}
function visaoLocais() {
  const g = new Map(); for (const c of doQuadro()) if (c.local) g.set(c.local, [...(g.get(c.local) || []), c]);
  return g.size ? [...g].sort((a, b) => a[0].localeCompare(b[0], "pt-BR")).map(([l, cs]) => h("section", { class: "grupo" }, h("h2", {}, l), h("a", { href: mapa(l), target: "_blank", rel: "noopener noreferrer" }, "Abrir no Google Maps"), cs.map(c => h("div", {}, ligacao(c))))) : [h("p", { class: "vazio" }, "Nenhum cartão tem local. Abra um cartão e preencha o campo Local com a cidade ou o endereço.")];
}
const mapa = l => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(l);

/* ---------- automações ---------- */
const QUANDO = { entra: "um cartão entrar na lista", criado: "um cartão for criado na lista", concluido: "um cartão for concluído", checklist: "a checklist do cartão ficar completa", etiqueta: "o cartão receber a etiqueta", antes: "faltarem tantos dias para o prazo", vencido: "o prazo do cartão vencer", agenda: "chegar o dia marcado", botao: "alguém apertar o botão no cartão", botaoq: "alguém apertar o botão no quadro" };
const FAZ = { mover: "mover para a lista", concluir: "marcar como concluído", etiqueta: "pôr a etiqueta", tiraretiqueta: "tirar a etiqueta", pessoa: "pôr como responsável", tirarpessoa: "tirar o responsável", prazo: "marcar o prazo para daqui a quantos dias", checklist: "criar uma checklist com os itens", comentar: "escrever o comentário", arquivar: "arquivar o cartão" };
const FAZ_AGENDA = { criar: "criar um cartão com o título", arqfeitos: "arquivar os cartões concluídos" };
const DIAS = [["dia", "Todo dia"], ["uteis", "De segunda a sexta"], ...["Todo domingo", "Toda segunda", "Toda terça", "Toda quarta", "Toda quinta", "Toda sexta", "Todo sábado"].map((t, i) => ["s" + i, t]), ...Array.from({ length: 31 }, (_, i) => ["m" + (i + 1), "Todo dia " + (i + 1) + " do mês"])];
function visaoRegras() {
  const L = listas().map(l => [l.id, l.nome]), E = etiquetas(quadro).map(t => [t.id, t.nome]), P = db.listar("pessoa").map(p => [p.id, p.nome]), R = regraNova, ag = R.quando === "agenda", alvos = { entra: L, criado: L, etiqueta: E, agenda: DIAS }[R.quando], opFaz = ag ? FAZ_AGENDA : FAZ;
  const valores = f => ({ mover: L, etiqueta: E, tiraretiqueta: E, pessoa: P, tirarpessoa: P }[f]), nome = (l, id) => (l.find(x => x[0] === id) || [])[1] || "", certo = (l, v) => l.some(x => x[0] === v) ? v : (l[0] || [])[0];
  if (ag && !FAZ_AGENDA[R.acoes[0].faz]) R.acoes = [{ faz: "criar" }]; if (!ag) R.acoes = R.acoes.map(a => FAZ[a.faz] ? a : { faz: "concluir" });
  const salva = e => { e.preventDefault(); soltar();
    const alvo = alvos ? certo(alvos, R.alvo) : R.quando === "antes" ? String(R.dias ?? 2) : null, rotulo = R.quando.startsWith("botao") ? (R.rotulo || "").trim() : null, precisa = f => valores(f) || ["prazo", "checklist", "comentar", "criar"].includes(f);
    const ac = R.acoes.map(a => [a.faz, valores(a.faz) ? certo(valores(a.faz), a.valor) : a.faz === "prazo" ? String(a.valor ?? 3) : precisa(a.faz) ? (a.valor || "").trim() : null]), comLista = R.quando === "botaoq" || ag, lista = comLista ? ag && ac[0][0] === "criar" ? certo(L, R.lista) : L.some(l => l[0] === R.lista) ? R.lista : null : null;
    if (alvos && !alvo || rotulo === "" || ac.some(([f, v]) => precisa(f) && !v) || ag && ac[0][0] === "criar" && !lista) return recado("Preencha todos os campos da automação.");
    const diz = ([f, v]) => opFaz[f].replace(" para daqui a quantos dias", "") + (valores(f) ? " " + nome(valores(f), v) : f === "prazo" ? " para daqui a " + v + " dias" : v ? ' "' + v.split("\n").join(", ") + '"' : "");
    const n = (rotulo ? "Botão " + rotulo : ag ? nome(DIAS, alvo) : R.quando === "antes" ? "Quando faltarem " + alvo + " dias para o prazo" : "Quando " + QUANDO[R.quando] + (alvos ? " " + nome(alvos, alvo) : "")) + ", " + ac.map(diz).join(" e ") + (comLista ? lista ? " na lista " + nome(L, lista) : " no quadro todo" : "");
    guardar(() => db.gravar("regra", novoId(), { quadro, quando: R.quando, alvo, rotulo, lista, faz: ac[0][0], valor: ac[0][1], mais: ac.length > 1 ? JSON.stringify(ac.slice(1)) : null, ativa: true, nome: n.slice(0, 300), ordem: Date.now(), ...(ag ? { ult: F.somaDias(hoje(), -1) } : {}) })); regraNova = { quando: R.quando, acoes: [{ faz: R.acoes[0].faz }] }; desenhar(); recado("Automação criada."); };
  const cx = (t, el) => h("label", {}, t, el), acao = (a, i) => { const vs = valores(a.faz), poe = e => { a.valor = e.target.value; };
    return [cx(i ? "E também" : "Fazer", escolha("Fazer", a.faz, Object.entries(opFaz), v => { R.acoes[i] = { faz: v }; desenhar(); })), vs ? cx("Qual", escolha("Qual", certo(vs, a.valor), vs, v => { a.valor = v; })) : a.faz === "prazo" ? cx("Dias", h("input", { type: "number", min: 0, max: 999, value: a.valor ?? 3, oninput: poe })) : a.faz === "checklist" ? cx("Itens, um por linha", h("textarea", { maxlength: 3000, value: a.valor || "", oninput: poe })) : ["comentar", "criar"].includes(a.faz) ? cx(a.faz === "criar" ? "Título do cartão" : "Comentário", h("input", { maxlength: 500, value: a.valor || "", oninput: poe })) : null, i ? h("button", { type: "button", class: "liso", onclick: () => { R.acoes.splice(i, 1); desenhar(); } }, "Tirar ação") : null]; };
  const rs = db.listar("regra", r => r.quadro === quadro);
  return [h("form", { class: "regra", onsubmit: salva }, cx("Quando", escolha("Quando", R.quando, Object.entries(QUANDO), v => { R.quando = v; R.alvo = null; desenhar(); })), alvos ? cx(ag ? "Qual dia" : R.quando === "etiqueta" ? "Qual etiqueta" : "Qual lista", escolha("Qual", certo(alvos, R.alvo), alvos, v => { R.alvo = v; })) : R.quando === "antes" ? cx("Quantos dias antes", h("input", { type: "number", min: 0, max: 365, value: R.dias ?? 2, oninput: e => { R.dias = Math.max(0, Math.round(Number(e.target.value) || 0)); } })) : R.quando.startsWith("botao") ? cx("Nome do botão", h("input", { maxlength: 40, placeholder: "Ex.: Mandar para o corte", value: R.rotulo || "", oninput: e => { R.rotulo = e.target.value; } })) : null,
      ...R.acoes.flatMap(acao), R.quando === "botaoq" || ag ? cx("Em qual lista", escolha("Em qual lista", R.lista || "", ag && R.acoes[0].faz === "criar" ? L : [["", "Quadro todo"], ...L], v => { R.lista = v; })) : null,
      ag || R.acoes.length > 4 ? null : h("button", { type: "button", onclick: () => { R.acoes.push({ faz: "etiqueta" }); desenhar(); } }, "Mais uma ação"), h("button", { class: "cheio" }, "Criar automação")),
    h("p", { class: "vazio" }, "As automações de prazo e de dia marcado rodam quando alguém está com o app aberto. Se ninguém abrir no dia, rodam na próxima vez que abrirem."),
    ...(rs.length ? rs.map(r => h("div", { class: "item linhar" }, h("input", { type: "checkbox", checked: r.ativa !== false, "aria-label": "Ligada", onchange: e => guardar(() => db.gravar("regra", r.id, { ativa: e.target.checked })) }), h("span", {}, r.nome || "Automação"), h("button", { class: "liso", onclick: () => { guardar(() => db.gravar("regra", r.id, { apagado: true })); recado("Automação tirada.", () => guardar(() => db.gravar("regra", r.id, { apagado: false }))); } }, "Tirar"))) : [h("p", { class: "vazio" }, "Nenhuma automação neste quadro.")])];
}
function rodarVencidos() {
  const h0 = hoje(), vale = r => { const q = db.ler("quadro", r.quadro); return r.ativa !== false && q && !q.arquivado && !q.apagado; };
  if (db.listar("regra", r => r.quando === "agenda" && vale(r) && (F.ultima(r.alvo, h0) || "") > (r.ult || "")).length) guardar(() => { autom = true; try { F.agenda(db, h0); } finally { autom = false; } });
  const alvo = db.listar("regra", r => (r.quando === "vencido" || r.quando === "antes") && vale(r)).flatMap(r => db.listar("cartao", c => c.quadro === r.quadro && !c.arquivado && !c.feito && c.prazo && c["z_" + r.id] !== c.prazo && (r.quando === "vencido" ? atrasado(c) : c.prazo >= h0 && c.prazo <= F.somaDias(h0, Number(r.alvo) || 0))).map(c => [r, c]));
  if (alvo.length) guardar(() => { autom = true; try { for (const [r, c] of alvo) { db.gravar("cartao", c.id, { ["z_" + r.id]: c.prazo }); F.aplicar(db, r, c.id); } } finally { autom = false; } });
}
const comigo = c => c["r_" + eu] === true || c["s_" + eu] === true;
// cada lembrete aparece uma vez por aparelho
function lembretes() {
  const ja = ler("pcp_lembrados_" + ap, []), chave = c => [c.id, c.prazo, c.hora || "", c.avisa].join("|"), l = db.listar("cartao", c => comigo(c) && !F.semQuadro(db, c) && F.lembrar(c) && !ja.includes(chave(c)));
  if (!l.length) return;
  por("pcp_lembrados_" + ap, [...ja, ...l.map(chave)].slice(-300));
  const t = l.length > 1 ? l.length + " lembretes de prazo. Veja em Avisos." : "Lembrete: " + nomeCartao(l[0]) + ", prazo " + prazoTxt(l[0]) + "."; recado(t);
  if ("Notification" in window && Notification.permission === "granted") (async () => { const r = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); r ? r.showNotification("PCP AC AVES", { body: t, icon: "icone-180.png" }) : new Notification("PCP AC AVES", { body: t, icon: "icone-180.png" }); })().catch(() => { });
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
  const vence = db.listar("cartao", c => !c.arquivado && !c.feito && c.prazo && comigo(c) && !F.semQuadro(db, c) && (c.prazo <= F.somaDias(hoje(), 1) || F.lembrar(c))), visto = (db.ler("pessoa", eu) || {}).visto || 0;
  return { l, vence, novos: l.filter(a => -a.ordem > visto).length + vence.filter(c => F.lembrar(c) && F.instante(c.prazo, c.hora || "08:00") - c.avisa * 6e4 > visto).length };
}
function fichaAvisos(_, x) {
  const { l, vence } = avisos();
  return [h("div", { class: "cab" }, h("h2", { style: "flex:1" }, "Avisos"), x), "Notification" in window && Notification.permission === "default" ? h("div", { class: "nota" }, h("button", { onclick: async () => { const r = await Notification.requestPermission(); recado(r === "granted" ? "Lembretes ligados neste aparelho." : "Os lembretes vão aparecer só dentro do app."); telaFicha(); } }, "Mostrar lembretes na tela deste aparelho"), h("small", {}, "Funciona com o app aberto, mesmo atrás de outra janela.")) : null, ...secao("Prazos seus", ...(vence.length ? vence.map(c => h("div", { class: "nota" }, h("small", { class: atrasado(c) ? "atrasado" : "" }, (atrasado(c) ? "Atrasado desde " : "Vence em ") + prazoTxt(c)), ligacao(c))) : [h("p", { class: "vazio" }, "Nada seu vence até amanhã.")])), ...secao("Mudanças nos seus cartões", ...(l.length ? l.map(a => linhaAcao(a, true)) : [h("p", { class: "vazio" }, "Aparece aqui quando alguém mexer num cartão seu, num que você segue, ou escrever " + "@" + nomeDe(eu).split(" ")[0] + " num comentário.")]))];
}
function verAvisos() { ficha = { tipo: "avisos" }; guardar(() => db.gravar("pessoa", eu, { visto: Date.now() })); }

/* ---------- visual ---------- */
const juntosEm = id => db.listar("cartao", k => k.junto === id && !k.arquivado && F.dentroDe(db, k.id)).sort((a, b) => (a.np || 0) - (b.np || 0));

/* ---------- pedidos e equipamentos ---------- */
// fluxo desenhado em 31/12/2026: a montagem final espera a montagem inicial, o torno e o almoxarifado
const FABRICA = [{ n: "Corte", j: [] }, { n: "Dobra", j: [0] }, { n: "Montagem inicial", j: [1] }, { n: "Torno", j: [] }, { n: "Almoxarifado", j: [] }, { n: "Montagem final", j: [2, 3, 4] }, { n: "Pintura", j: [5] }, { n: "Expedição", j: [6] }];
// nomes do site da ACaves; tamanhos de desidratador e aquecedor das pastas de projeto (01/01/2027)
const CATALOGO = [["Desidratadores", ["AC150", "AC200", "AC350", "AC450", "AC750", "AC1000", "AC1500"].map(m => "Desidratador " + m)], ["Aquecedores", ["AC1500", "AC2500", "AC3000"].map(m => "Aquecedor " + m)],
  ["Trituradores", ["Triturador de cama trator", "Triturador de cama AC50TM", "Triturador de cama motorizado AC75 16CV", "Triturador de cama motorizado AC75TM", "Triturador de cama AC150T", "Triturador de cama hidráulico"]],
  ["Espalhadores e enleirador", ["Espalhador de cal manual", "Espalhador de cal trator", "Enleirador de cama"]], ["Escarificadores", ["Escarificador manual", "Escarificador 2CV", "Escarificador 6,5CV", "Escarificador 4 tempos", "Escarificador AC80", "Escarificador a trator"]],
  ["Queimadores", ["Queimador de penas manual", "Queimador de penas tratorizado 4 botijões", "Queimador de penas tratorizado 8 botijões", "Queimador 1 botijão"]]];
let pedidoNovo = {}, clienteSel = "";
// clientes do quadro, com os pedidos de cada um; quem entrega antes vem primeiro
function clientesDoQuadro() {
  const m = new Map(), b = limpo(busca.trim());
  for (const p of db.listar("cartao", c => c.quadro === quadro && c.pedido && (!c.arquivado || F.cancelado(c)))) {
    const nome = p.cliente || p.titulo, k = limpo(nome); if (b && !limpo(nome + " " + p.titulo).includes(b)) continue;
    if (!m.has(k)) m.set(k, { k, nome, ps: [], fora: [] }); if (p.arquivado) { m.get(k).fora.push(p); continue; } const et = F.etapasDoPedido(db, p.id); m.get(k).ps.push({ p, total: et.length, prontas: et.filter(e => e.feito).length });
  }
  const quando = c => c.ps.filter(x => !x.p.feito && x.p.prazo).map(x => x.p.prazo).sort()[0] || "9999";
  return [...m.values()].map(c => ({ ...c, feito: c.ps.length > 0 && c.ps.every(x => x.p.feito) })).sort((a, b) => quando(a).localeCompare(quando(b)) || a.nome.localeCompare(b.nome));
}
const maquina = p => p.cliente && p.titulo.startsWith(p.cliente + ", ") ? p.titulo.slice(p.cliente.length + 2) : p.titulo;
const entregaTxt = p => p.feito ? "Concluído" + (p.feitoEm ? " em " + dia(F.iso(new Date(p.feitoEm))) : "") : p.prazo ? (atrasado(p) ? "Atrasado, era " : "Entrega ") + dia(p.prazo) : "Sem data de entrega";
const semCliente = () => [h("p", { class: "vazio" }, busca.trim() ? "Nenhum cliente com esse nome." : "Nenhum pedido ainda. Clique em Novo pedido para criar o primeiro.")];
function visaoClientes() {
  const cs = clientesDoQuadro(), abertos = cs.filter(c => !c.feito && c.ps.length), prontos = cs.filter(c => c.feito), fora = cs.filter(c => !c.ps.length), estreito = innerWidth < 760; if (!cs.length) return semCliente();
  const escolhido = cs.find(c => c.k === clienteSel), at = escolhido || (estreito ? null : abertos[0] || prontos[0] || fora[0]);
  const linha = c => h("button", { class: "cli", "aria-current": at === c ? "true" : null, onclick: () => { clienteSel = c.k; desenhar(); } }, h("strong", {}, c.nome), c.ps.map(({ p, total, prontas }) => h("small", { class: atrasado(p) ? "atrasado" : "" }, p.feito ? "Concluído" : prontas + " de " + total + " etapas, " + (p.prazo ? (atrasado(p) ? "atrasado" : "entrega " + dia(p.prazo)) : "sem data"))), c.ps.length ? null : h("small", {}, "Cancelado"));
  const lista = h("div", { class: "clis" }, abertos.map(linha), prontos.length ? h("details", { open: at && at.feito ? true : null }, h("summary", {}, "Concluídos (" + prontos.length + ")"), prontos.map(linha)) : null, fora.length ? h("details", { open: at && !at.ps.length ? true : null }, h("summary", {}, "Cancelados (" + fora.length + ")"), fora.map(linha)) : null);
  const mapa = at && h("div", { class: "mapa" }, estreito ? h("button", { class: "volta", onclick: () => { clienteSel = ""; desenhar(); } }, "Todos os clientes") : null, h("div", { class: "cabm" }, h("h2", {}, at.nome), h("button", { class: "perigo", onclick: () => { const tds = [...at.ps.map(k => k.p), ...at.fora], n = tds.length; pedeExcluir("Excluir cliente?", at.nome + (n > 1 ? ", com os " + n + " pedidos dele" : ", com o pedido dele") + " neste quadro (" + tds.map(maquina).join(", ") + ") e todas as etapas.", tds.map(p => p.id), "Cliente " + at.nome + " excluído."); } }, "Excluir cliente")),
    at.ps.map(({ p, total, prontas }) => h("section", {}, h("div", { class: "cabm" }, h("span", {}, h("strong", {}, maquina(p)), h("small", { class: atrasado(p) ? "atrasado" : "" }, entregaTxt(p) + (p.feito ? "" : ", " + prontas + " de " + total + " etapas prontas"))), h("div", { class: "acoesm" }, h("button", { onclick: () => abrir(p.id) }, "Abrir pedido"), p.feito ? null : h("button", { "aria-label": "Cancelar " + maquina(p) + " de " + at.nome, onclick: () => comVolta(() => F.cancelarPedido(db, p.id, true), maquina(p) + " de " + at.nome + " cancelado.") }, "Cancelar"), h("button", { class: "perigo", "aria-label": "Excluir " + maquina(p) + " de " + at.nome, onclick: () => excluirPedido(p) }, "Excluir"))), desenhoFluxo(p.id, estreito))),
    at.fora.length ? h("section", {}, h("h3", {}, "Cancelados"), at.fora.map(p => h("div", { class: "cabm" }, h("span", {}, h("strong", {}, maquina(p)), h("small", {}, "Cancelado em " + dia(F.iso(new Date(p.cancelado))))), h("div", { class: "acoesm" }, h("button", { onclick: () => comVolta(() => F.cancelarPedido(db, p.id, false), maquina(p) + " de " + at.nome + " voltou para a produção.") }, "Reativar"), h("button", { class: "perigo", "aria-label": "Excluir " + maquina(p) + " de " + at.nome, onclick: () => excluirPedido(p) }, "Excluir"))))) : null);
  return [h("div", { class: "clientes" }, estreito && at ? null : lista, mapa)];
}
function desenhoFluxo(pai, deitado) {   // no celular o desenho desce, em vez de ir para o lado
  const es = F.fluxo(db, pai); if (!es.length) return h("p", { class: "vazio" }, "Este pedido está sem etapas.");
  const cols = Math.max(...es.map(e => e.col)) + 1, fils = Math.max(...es.map(e => e.fil)) + 1, area = deitado ? innerWidth - 30 : $("#tela").clientWidth - 330;
  const px = deitado ? Math.max(104, Math.min(170, area / fils)) : Math.max(134, Math.min(210, area / cols)), W = px - (deitado ? 10 : 20), H = deitado ? 86 : 82, py = H + (deitado ? 28 : 26);
  const xy = e => deitado ? [e.fil * px, e.col * py] : [e.col * px, e.fil * py], larg = (deitado ? fils : cols) * px - (px - W), alt = (deitado ? cols : fils) * py, por = new Map(es.map(e => [e.c.id, e])), NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
  svg.setAttribute("width", larg); svg.setAttribute("height", alt); svg.setAttribute("aria-hidden", "true");
  for (const e of es) for (const d of e.de) {
    const a = por.get(d), [ax, ay] = xy(a), [bx, by] = xy(e), l = document.createElementNS(NS, "path"), p = deitado ? [ax + W / 2, ay + H, bx + W / 2, by] : [ax + W, ay + H / 2, bx, by + H / 2], m = deitado ? Math.max(p[3] - 14, p[1] + 6) : Math.max(p[2] - 15, p[0] + 6);
    // a linha segue reta e só muda de fileira junto da etapa em que entra, para não passar por cima de outra
    l.setAttribute("d", deitado ? `M${p[0]} ${p[1]}V${m}H${p[2]}V${p[3]}` : `M${p[0]} ${p[1]}H${m}V${p[3]}H${p[2]}`); if (a.estado === "pronta") l.setAttribute("class", "ok"); svg.append(l);
  }
  const T = { pronta: "Pronto", livre: "Liberado", espera: "Esperando" };
  return h("div", { class: "rolax" }, h("div", { class: "fluxo", style: `width:${larg}px;height:${alt}px` }, svg, es.map(e => { const [x, y] = xy(e), quem = marcados(e.c, "r_").map(nomeDe).join(", "); return h("div", { class: "bal " + e.estado, style: `left:${x}px;top:${y}px;width:${W}px;height:${H}px` },
    h("button", { class: "nomeb", title: quem ? "Responsável: " + quem : null, onclick: () => abrir(e.c.id) }, e.c.etapa), h("label", {}, h("input", { type: "checkbox", checked: !!e.c.feito, disabled: e.estado === "espera", title: e.estado === "espera" ? "Falta antes: " + nomesFalta(e.c, F.faltaAntes(db, e.c.id)) : null, "aria-label": "Concluir " + e.c.etapa, onchange: ev => guardar(() => marcarFeito(e.c.id, ev.target.checked)) }), T[e.estado])); })));
}
// o cadastro é um só para o programa todo: vale em qualquer quadro
function equips() {
  const m = new Map(); for (const e of db.listar("equip").sort((a, b) => (a.ordem || 0) - (b.ordem || 0))) if (!m.has(limpo(e.nome.trim()))) m.set(limpo(e.nome.trim()), e);
  return [...m.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }));
}
const equipIgual = n => equips().find(k => limpo(k.nome.trim()) === limpo(n.trim()));
const novoEquip = nome => { const id = novoId(); db.gravar("equip", id, { quadro, nome: nome.trim(), etapas: JSON.stringify(FABRICA), ordem: Date.now() }); return id; };
function visaoEquipamentos() {
  const aberto = montando && !busca.trim() && db.ler("equip", montando.id); if (aberto && !aberto.apagado) return telaEtapas(aberto);
  const todos = equips(), b = limpo(busca.trim()), es = todos.filter(e => limpo(e.nome).includes(b)), faltam = CATALOGO.flatMap(([, ns]) => ns).filter(n => !equipIgual(n));
  return [h("div", { class: "cadastro" }, h("form", { class: "junto", onsubmit: ev => { ev.preventDefault(); const v = ev.target.nome.value.trim(); if (!v) return recado("Escreva o nome do equipamento."); if (equipIgual(v)) return recado("Esse equipamento já está cadastrado."); soltar(); ev.target.nome.value = ""; let id; comVolta(() => { id = novoEquip(v); }, v + " cadastrado."); abreEt(id); } },
      h("input", { name: "nome", maxlength: 80, autocomplete: "off", placeholder: "Nome do equipamento novo", "aria-label": "Nome do equipamento novo" }), h("button", { class: "cheio" }, "Cadastrar")),
    h("p", { class: "vazio" }, "Os equipamentos daqui aparecem na lista do Novo pedido, em todos os quadros."),
    es.map(e => { const et = F.etapasDe(e); return h("div", { class: "eqp" }, h("span", {}, h("strong", {}, e.nome), h("small", {}, et.length ? et.map(k => k.n).join(", ") : "Sem etapas")), h("div", { class: "acoesm" }, h("button", { "aria-label": "Editar etapas de " + e.nome, onclick: () => abreEt(e.id) }, "Editar etapas"), h("button", { "aria-label": "Fazer pedido de " + e.nome, onclick: () => { pedidoNovo.equip = e.id; ficha = { tipo: "pedido" }; telaFicha(); } }, "Fazer pedido"))); }),
    es.length ? null : h("p", { class: "vazio" }, todos.length ? "Nenhum equipamento com esse nome." : "Nenhum equipamento cadastrado ainda."),
    faltam.length ? h("details", { open: todos.length ? null : true }, h("summary", {}, "Sugestões: nomes do site e das pastas da ACaves (" + faltam.length + ")"), h("button", { onclick: () => comVolta(() => faltam.forEach(novoEquip), faltam.length + " equipamentos cadastrados.") }, "Cadastrar todos"),
      faltam.map(n => h("div", { class: "eqp" }, h("span", {}, n), h("button", { "aria-label": "Cadastrar " + n, onclick: () => comVolta(() => novoEquip(n), n + " cadastrado.") }, "Cadastrar")))) : null)];
}
function visaoStatus() {
  const cs = clientesDoQuadro(), ls = cs.flatMap(c => c.ps.map(x => ({ c, ...x }))); if (!ls.length) return semCliente();
  const linha = ({ c, p, total, prontas }) => h("button", { class: "st", onclick: () => { clienteSel = c.k; location.hash = endereco("clientes"); } }, h("strong", {}, c.nome), h("span", {}, maquina(p)), h("b", {}, p.feito ? "Concluído" : F.ondeEsta(db, p.id).join(", ") || "Sem etapa liberada"), h("span", {}, prontas + " de " + total), h("span", { class: atrasado(p) ? "atrasado" : "" }, p.feito ? (p.feitoEm ? dia(F.iso(new Date(p.feitoEm))) : "") : p.prazo ? (atrasado(p) ? "Atrasado " : "") + dia(p.prazo) : "Sem data"));
  const ab = ls.filter(l => !l.p.feito), fe = ls.filter(l => l.p.feito);
  return [h("div", { class: "status" }, h("div", { class: "st titulo", "aria-hidden": "true" }, ["Cliente", "Equipamento", "Está em", "Etapas", "Entrega"].map(x => h("span", {}, x))), ab.length ? ab.map(linha) : h("p", { class: "vazio" }, "Nenhum equipamento em produção."), fe.length ? h("details", {}, h("summary", {}, "Concluídos (" + fe.length + ")"), fe.map(linha)) : null)];
}
function fichaPedido(_, x) {
  const es = equips(), P = pedidoNovo, e = es.find(k => k.id === P.equip), et = e ? F.etapasDe(e) : [], clientes = [...new Set(db.listar("cartao", c => c.pedido && c.cliente).map(c => c.cliente))].sort();
  const vaiCadastro = () => { soltar(); ficha = null; telaFicha(); location.hash = endereco("equipamentos"); };
  if (!es.length) return [h("div", { class: "cab" }, h("h2", { style: "flex:1" }, "Novo pedido"), x), h("p", {}, "Primeiro cadastre os equipamentos que vocês fabricam."), h("button", { class: "cheio", onclick: vaiCadastro }, "Abrir o cadastro")];
  const lista = h("select", { "aria-label": "Equipamento", onchange: ev => { const v = ev.target.value; soltar(); P.equip = v; telaFicha(); } }, [["", "Escolha o equipamento"], ...es.map(k => [k.id, k.nome])].map(([v, n]) => h("option", { value: v, selected: v === (e ? e.id : "") }, n)));
  return [h("div", { class: "cab" }, h("h2", { style: "flex:1" }, "Novo pedido"), x), h("form", { class: "pilhaf", onsubmit: ev => { ev.preventDefault(); const cli = ev.target.cli.value.trim(), prazo = ev.target.prazo.value || null, qtd = Math.floor(Number(ev.target.qtd.value)); if (!(qtd >= 1 && qtd <= 20)) return recado("A quantidade vai de 1 a 20."); if (!cli) return recado("Escreva o nome do cliente."); if (!e) return recado("Escolha o equipamento na lista."); if (!et.length) return recado("Este equipamento está sem etapas."); soltar(); ficha = null; let r; const eq = e.id;
      const ja = db.listar("cartao", c => c.quadro === quadro && c.pedido && c.maq === eq && limpo(c.cliente || "") === limpo(cli)).length;
      comVolta(() => { pedidoNovo = { equip: eq }; for (let i = 1; i <= qtd; i++) { r = F.criarPedido(db, quadro, eq, cli, prazo, qtd > 1 || ja ? ja + i : 0); db.gravar("cartao", r.pai, { cliente: cli }); [r.pai, ...r.etapas].forEach(id => auto("criado", id, db.ler("cartao", id).lista)); } }, qtd > 1 ? qtd + " equipamentos criados, com " + et.length + " etapas cada." : "Pedido criado com " + et.length + " etapas."); clienteSel = limpo(cli); if ([...DE_PEDIDO, "quadro", "equipamentos"].includes(visao)) location.hash = endereco("clientes"); desenhar(); } },
    h("label", { class: "campo" }, "Cliente", h("input", { name: "cli", maxlength: 120, list: "clientes", autocomplete: "off", value: P.cli || "", oninput: ev => { P.cli = ev.target.value; } }), h("datalist", { id: "clientes" }, clientes.map(c => h("option", { value: c })))),
    h("label", { class: "campo" }, "Equipamento", lista), h("label", { class: "campo" }, "Quantidade", h("input", { type: "number", name: "qtd", min: 1, max: 20, step: 1, inputmode: "numeric", value: P.qtd || "1", oninput: ev => { P.qtd = ev.target.value; } })), h("label", { class: "campo" }, "Entrega (se já souber)", h("input", { type: "date", name: "prazo", value: P.prazo || "", oninput: ev => { P.prazo = ev.target.value; } })),
    e ? h("p", { class: "vazio" }, "Etapas: " + et.map(k => k.n).join(", ") + ".") : null,
    h("button", { class: "cheio" }, "Criar pedido")),
    h("button", { onclick: vaiCadastro }, "Cadastrar ou mudar equipamentos")];
}
/* ---------- montar as etapas do equipamento com balões ligados ---------- */
// caminho da linha entre dois balões; se houver outro balão na frente, passa pelo corredor embaixo da fileira
function caminho(a, b, tu, tv, folga, tapado, deitado) {
  const m = Math.max(b.u - 14, a.u + (a.tu || tu) + 6), u0 = a.u + (a.tu || tu), v0 = a.v + tv / 2, v1 = b.v + tv / 2, c = a.v + tv + folga / 2;
  const ps = tapado ? [[u0, v0], [u0 + 7, v0], [u0 + 7, c], [m, c], [m, v1], [b.u, v1]] : [[u0, v0], [m, v0], [m, v1], [b.u, v1]];
  return "M" + ps.map(([u, v]) => deitado ? v + " " + u : u + " " + v).join("L");
}
let montando = null;   // { id, foco, ligando, entre }; foco -1 = início
const abreEt = id => { soltar(); ficha = null; montando = { id, foco: Math.max(-1, F.etapasDe(db.ler("equip", id)).length - 1), ligando: null, entre: false }; telaFicha(); desenhar(); };   // abre mostrando o começo
function telaEtapas(e) {
  const M = montando, et = F.etapasDe(e), deitado = innerWidth < 760; if (M.foco >= et.length) M.foco = et.length - 1; if (M.ligando !== null && M.ligando >= et.length) M.ligando = null;
  const mostra = () => { const b = $(".no.foco"); if (b) b.scrollIntoView({ block: "nearest", inline: "nearest" }); };
  const poe = (r, texto) => { M.foco = r.foco; M.ligando = null; M.entre = false; const f = () => db.gravar("equip", e.id, { etapas: JSON.stringify(r.et) }); if (texto) comVolta(f, texto); else { $("#recado").replaceChildren(); guardar(f); } mostra(); };   // o Desfazer antigo apagaria o que veio depois
  const marca = i => { soltar(); M.foco = i; M.ligando = null; M.entre = false; desenhar(); mostra(); };
  const liga = (a, b) => {
    if (a === b) return marca(a);
    if (F.vemAntes(et, a, b)) { M.ligando = null; M.foco = b; desenhar(); return recado(et[a].n + " já vem antes de " + et[b].n + "."); }
    const r = F.ligarEtapas(et, a, b); if (!r) { M.ligando = null; desenhar(); return recado("Não dá: " + et[b].n + " já vem antes de " + et[a].n + "."); }
    poe(r, et[a].n + " agora vem antes de " + et[b].n + ".");
  };
  const nova = n => { n = n.trim().slice(0, 60); if (n) poe(F.etapaNova(et, M.foco, n, M.entre)); };

  /* desenho */
  const ps = F.lugares(et.map(k => k.j)), cols = Math.max(0, ...ps.map(p => p.col)) + 1, fils = Math.max(0, ...ps.map(p => p.fil)) + 1, area = Math.max(280, $("#tela").clientWidth - (deitado ? 36 : 110));
  const ini = deitado ? 44 : 84, fu = deitado ? 34 : 36, fv = deitado ? 12 : 22, larg = deitado ? Math.max(104, Math.min(180, (area - fv * (fils - 1)) / fils)) : Math.max(112, Math.min(180, (area - ini) / cols - fu)), alt = 58, tu = deitado ? alt : larg, tv = deitado ? larg : alt;
  const cantos = ps.map(p => ({ u: ini + fu + p.col * (tu + fu), v: p.fil * (tv + fv) })), total = fils * (tv + fv) - fv, comeco = { u: 0, v: (total - tv) / 2, tu: ini };
  const caixa = (c, u, v) => deitado ? `left:${c.v}px;top:${c.u}px;width:${v}px;height:${u}px` : `left:${c.u}px;top:${c.v}px;width:${u}px;height:${v}px`;
  const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), du = ini + cols * (tu + fu) + 12, W = deitado ? total : du, H = deitado ? du : total;
  svg.setAttribute("width", W); svg.setAttribute("height", H); svg.setAttribute("aria-hidden", "true");
  const traco = (d, c) => { const l = document.createElementNS(NS, "path"); l.setAttribute("d", d); if (c) l.setAttribute("class", c); svg.append(l); return l; };
  const seta = b => { const v = b.v + tv / 2; return "M" + [[b.u - 8, v - 5], [b.u - 1, v], [b.u - 8, v + 5]].map(([u, w]) => deitado ? w + " " + u : u + " " + w).join("L"); };
  et.forEach((k, i) => { for (const a of k.j.length ? k.j : [-1]) { const tapado = a >= 0 && ps.some(p => p.fil === ps[a].fil && p.col > ps[a].col && p.col < ps[i].col); traco(caminho(a < 0 ? comeco : cantos[a], cantos[i], tu, tv, fv, tapado, deitado) + seta(cantos[i]), a === M.foco || i === M.foco ? "forte" : ""); } });
  const quadroEt = h("div", { class: "etapas" + (M.ligando !== null ? " ligando" : ""), style: `width:${W}px;height:${H}px` }, svg);
  const puxa = (ev, i) => {   // arrastar a bolinha até outro balão liga os dois
    if (ev.button) return; const b = ev.currentTarget, x0 = ev.clientX, y0 = ev.clientY, cx = quadroEt.getBoundingClientRect(), o = b.getBoundingClientRect(); let fio = null, em = null; b.setPointerCapture(ev.pointerId);
    const anda = m => { if (!fio && Math.hypot(m.clientX - x0, m.clientY - y0) < 7) return; if (!fio) { fio = traco("", "fio"); b.dataset.puxou = "1"; } fio.setAttribute("d", `M${o.left + o.width / 2 - cx.left} ${o.top + o.height / 2 - cx.top}L${m.clientX - cx.left} ${m.clientY - cx.top}`);
      const q = document.elementFromPoint(m.clientX, m.clientY), n = q && q.closest(".no[data-i]"); if (em && em !== n) em.classList.remove("alvo"); em = n && Number(n.dataset.i) !== i ? n : null; if (em) em.classList.add("alvo"); };
    const fim = m => { b.removeEventListener("pointermove", anda); b.removeEventListener("pointerup", fim); b.removeEventListener("pointercancel", fim); if (!fio) return; fio.remove(); if (em) { em.classList.remove("alvo"); if (m.type === "pointerup") liga(i, Number(em.dataset.i)); } setTimeout(() => delete b.dataset.puxou, 50); };
    b.addEventListener("pointermove", anda); b.addEventListener("pointerup", fim); b.addEventListener("pointercancel", fim);
  };
  quadroEt.append(h("button", { class: "no comeco" + (M.foco === -1 && M.ligando === null ? " foco" : ""), disabled: M.ligando !== null, style: caixa(comeco, ini, tv), onclick: () => marca(-1) }, "Início"),
    ...et.flatMap((k, i) => [h("button", { class: "no" + (i === M.foco && M.ligando === null ? " foco" : "") + (i === M.ligando ? " origem" : ""), "data-i": i, "aria-pressed": String(i === M.foco), style: caixa(cantos[i], tu, tv), onclick: () => M.ligando !== null ? liga(M.ligando, i) : marca(i) }, k.n),
      M.ligando === null ? h("button", { class: "ponta", title: "Arraste até outra etapa para ligar", "aria-label": "Ligar " + k.n + " em outra etapa", style: deitado ? `left:${cantos[i].v + tv / 2}px;top:${cantos[i].u + tu}px` : `left:${cantos[i].u + tu}px;top:${cantos[i].v + tv / 2}px`, onpointerdown: ev => puxa(ev, i), onclick: ev => { if (ev.currentTarget.dataset.puxou) return; M.foco = i; M.ligando = i; desenhar(); } }) : null]).filter(Boolean));

  /* painel de baixo */
  const f = et[M.foco], depois = et.filter(k => M.foco < 0 ? !k.j.length : k.j.includes(M.foco)).map(k => k.n), junta = l => l.length > 1 ? l.slice(0, -1).join(", ") + " e " + l.at(-1) : l[0], nomeF = f ? f.n : "Início";
  const usados = new Set(et.map(k => limpo(k.n.trim()))), nomes = [...new Map([...FABRICA, ...equips().flatMap(F.etapasDe)].map(k => [limpo(k.n.trim()), k.n.trim()])).entries()].filter(([k]) => !usados.has(k)).map(([, n]) => n);
  const painel = M.ligando !== null ? h("div", { class: "painelet" }, h("div", { class: "cabm" }, h("strong", {}, "Clique na etapa que vem depois de " + et[M.ligando].n), h("button", { onclick: () => marca(M.ligando) }, "Cancelar"))) :
    h("div", { class: "painelet" },
      f ? h("div", { class: "etsel" }, h("input", { "aria-label": "Nome da etapa", maxlength: 60, value: f.n, onchange: ev => { const v = ev.target.value.trim(); if (v) poe({ foco: M.foco, et: et.map((a, b) => b === M.foco ? { ...a, n: v } : a) }); else ev.target.value = f.n; } }),
        h("button", { onclick: () => { M.ligando = M.foco; desenhar(); } }, "Ligar em outra etapa"), h("button", { class: "perigo", onclick: () => poe(F.tirarEtapa(et, M.foco), "Etapa " + f.n + " tirada.") }, "Tirar etapa"),
        f.j.length ? h("div", { class: "vem" }, h("span", {}, "Vem depois de"), f.j.map(a => h("button", { title: "Desligar", "aria-label": "Desligar de " + et[a].n, onclick: () => poe(F.soltarEtapas(et, a, M.foco), "Ligação entre " + et[a].n + " e " + f.n + " tirada.") }, et[a].n + " ×"))) : null) : null,
      h("strong", { class: "tit" }, f ? "O que vem depois de " + nomeF + "?" : et.length ? "Qual outra etapa começa logo no início?" : "Qual é a primeira etapa?"),
      depois.length ? h("div", { class: "escolhas modo" }, h("button", { "aria-pressed": String(!M.entre), onclick: () => { M.entre = false; desenhar(); } }, "Ao mesmo tempo que " + junta(depois)), h("button", { "aria-pressed": String(M.entre), onclick: () => { M.entre = true; desenhar(); } }, "Entre " + nomeF + " e " + junta(depois))) : null,
      h("div", { class: "novas" }, nomes.map(n => h("button", { onclick: () => nova(n) }, "+ " + n)), h("form", { class: "junto", onsubmit: ev => { ev.preventDefault(); const v = ev.target.outra.value; if (!v.trim()) return; soltar(); nova(v); } }, h("input", { name: "outra", maxlength: 60, autocomplete: "off", placeholder: "Outra etapa", "aria-label": "Outra etapa" }), h("button", {}, "Adicionar"))));
  const copia = v => { const r = v === "zero" ? [] : v === "modelo" ? FABRICA : F.etapasDe(db.ler("equip", v)); poe({ et: r, foco: r.length - 1 }, v === "zero" ? "Etapas apagadas." : "Etapas copiadas."); };
  return [h("div", { class: "montar" },
    h("div", { class: "cabm" }, h("button", { onclick: () => { soltar(); montando = null; desenhar(); } }, "Voltar"), h("input", { class: "nomeq", "aria-label": "Nome do equipamento", maxlength: 80, value: e.nome, onchange: ev => { const v = ev.target.value.trim(), ja = v && equipIgual(v); if (!v || (ja && ja.id !== e.id)) { ev.target.value = e.nome; return recado(v ? "Já existe um equipamento com esse nome." : "O equipamento precisa de um nome."); } guardar(() => db.gravar("equip", e.id, { nome: v })); } }),
      h("div", { class: "acoesm" }, escolha("Usar etapas prontas", "", [["", "Usar etapas prontas"], ["zero", "Começar do zero"], ["modelo", "Modelo do desidratador"], ...equips().filter(k => k.id !== e.id && F.etapasDe(k).length).map(k => [k.id, "Iguais a " + k.nome])], v => v && copia(v)),
        h("button", { class: "perigo", onclick: () => { montando = null; const n = limpo(e.nome.trim()); comVolta(() => db.listar("equip", k => limpo(k.nome.trim()) === n).forEach(k => db.gravar("equip", k.id, { apagado: true })), "Equipamento tirado. Os pedidos já criados continuam."); } }, "Tirar equipamento"))),
    h("p", { class: "vazio" }, "Clique num balão e diga o que vem depois dele. Para juntar caminhos, arraste a bolinha até outro balão. Salva sozinho, para os próximos pedidos."),
    h("div", { class: "rolax" }, quadroEt), painel)];
}
const clienteDe = c => limpo(((c.pai && db.ler("cartao", c.pai)) || c).cliente || "");
// parte da ficha do cartão que mostra o pedido e os cartões juntos
function secaoPedido(c) {
  const pai = c.pedido ? c : c.pai && db.ler("cartao", c.pai), ets = pai ? F.etapasDoPedido(db, pai.id) : [], dentro = juntosEm(c.id), em = F.dentroDe(db, c.id) && db.ler("cartao", c.junto);
  const linha = k => { const f = k.feito ? [] : F.faltaAntes(db, k.id); return h("div", { class: "item" }, h("input", { type: "checkbox", checked: !!k.feito, disabled: f.length > 0, "aria-label": "Concluir " + k.etapa, onchange: ev => guardar(() => marcarFeito(k.id, ev.target.checked)) }), h("span", {}, k.id === c.id ? h("strong", {}, k.etapa) : h("button", { class: "abrec", onclick: () => abrir(k.id) }, k.etapa)), h("small", {}, k.feito ? "Pronto" : f.length ? "Esperando " + nomesFalta(k, f) : "Liberado")); };
  const pode = db.listar("cartao", k => k.quadro === c.quadro && !k.arquivado && k.id !== c.id && !k.espelho && !F.separador(k) && vivo(k));
  const cli = clienteDe(c), dele = cli && !em ? pode.filter(k => !k.pedido && clienteDe(k) === cli) : [], traz = ids => comVolta(() => ids.forEach(id => F.juntar(db, id, c.id)), ids.length > 1 ? ids.length + " cartões juntos aqui." : "Cartão junto aqui.");
  return [...(ets.length ? secao("Etapas do pedido (" + ets.filter(k => k.feito).length + " de " + ets.length + ")", c.pai ? h("button", { class: "abrec", onclick: () => abrir(pai.id) }, "Pedido: " + pai.titulo) : null, ...ets.map(linha)) : []),
    ...secao("Juntar cartões", em ? h("div", { class: "item" }, h("span", {}, "Está junto em ", h("button", { class: "abrec", onclick: () => abrir(em.id) }, nomeCartao(em))), h("button", { onclick: () => guardar(() => db.gravar("cartao", c.id, { junto: null })) }, "Separar")) : null,
      ...dentro.map(k => h("div", { class: "item" }, h("span", {}, h("button", { class: "abrec", onclick: () => abrir(k.id) }, nomeCartao(k))), h("button", { class: "liso", onclick: () => guardar(() => db.gravar("cartao", k.id, { junto: null })) }, "Separar"))),
      dele.length ? h("div", {}, h("small", { class: "dica" }, "Trazer para dentro deste cartão (mesmo cliente):"), h("div", { class: "escolhas", style: "margin:6px 0 10px" }, dele.map(k => h("button", { onclick: () => traz([k.id]) }, k.pai === c.pai || k.pai === c.id ? k.etapa : nomeCartao(k))), dele.length > 1 ? h("button", { class: "cheio", onclick: () => traz(dele.map(k => k.id)) }, "Juntar todos aqui") : null)) : null,
      em ? null : escolha("Juntar este cartão em", "", [["", "Juntar este cartão em..."], ...pode.map(k => [k.id, nomeCartao(k)])], v => v && comVolta(() => { if (!F.juntar(db, c.id, v)) recado("Este cartão já contém o outro."); }, "Cartões juntos.")))];
}

// escolha do próprio programa: não depende de o Windows estar com as animações desligadas
function animar(v) { document.documentElement.dataset.mov = v ? "sim" : "nao"; }
animar(ler("pcp_mov", true));

const FUNDOS = { verde: ["#00502e", "verde"], azul: ["#123a6b", "azul"], vinho: ["#6b1420", "vinho"], grafite: ["#2b3238", "grafite"], areia: ["#e6dcc6", "areia", 1], gelo: ["#dfe9ee", "gelo", 1] };
function vestirFundo(q) {
  const f = q && q.fundo, b = document.body.style, c = FUNDOS[f], foto = !c && FOTO.test(f || ""), claro = c && c[2]; document.body.classList.toggle("comfundo", !!(c || foto));
  b.background = c ? c[0] : foto ? "linear-gradient(#000a,#000a),url(" + f + ") center/cover" : ""; for (const [k, a, z] of [["--fs", "#1b2429", "#ffffff"], ["--ff", "#46535b", "#e6ecef"]]) c || foto ? b.setProperty(k, claro ? a : z) : b.removeProperty(k);
}
const fichaAjuda = (_, x) => [h("div", { class: "cab" }, h("h2", { style: "flex:1" }, "Atalhos do teclado"), x), h("table", {}, h("tbody", {}, [["/", "Buscar cartão"], ["N", "Cartão novo na primeira lista"], ["M", "Mostrar só os seus"], ["Setas", "Andar entre os cartões"], ["Enter", "Abrir o cartão"], ["F", "Concluir ou reabrir o cartão"], ["R", "Entrar ou sair como responsável"], ["C", "Arquivar o cartão"], ["X", "Selecionar o cartão"], ["Ctrl + clique", "Selecionar vários"], ["Ctrl + V", "Colar foto no cartão aberto"], ["?", "Ver esta lista"], ["Esc", "Fechar"]].map(([k, t]) => h("tr", {}, h("td", {}, h("strong", {}, k)), h("td", {}, t))))), h("p", { class: "vazio" }, "F, R, C e X valem para o cartão embaixo do mouse ou marcado pelas setas."),
  h("h3", {}, "Truques no título"), h("p", {}, "Três traços (---) viram um separador. \"--- Semana 2\" vira um separador com nome."), h("p", {}, "Colar o link de um site ou de outro quadro mostra o nome dele.")];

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
    pousou = id; guardar(() => mudarLista(id, lista, i < 0 ? irmaos.length : i));
  };
  const sobe = ev => { if (ev.pointerId !== e.pointerId) return; const clique = !ativo && !fim; acaba(true); if (!clique) return;
    if (selecionando || ev.ctrlKey || ev.metaKey || ev.shiftKey) return marcarSel(id);
    const o = F.alvo(db, id);
    abrir(o); };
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
  // segundo quadro: doze pedidos em andamento, para experimentar as etapas que se juntam
  const n = FABRICA.map(e => e.n), poe = (k, o) => { r[k] = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([c, v]) => [c, [v, 1]])); };
  poe("quadro/fluxo", { nome: "Teste: pedidos por cliente", ordem: 1 }); poe("equip/desid", { quadro: "fluxo", nome: "Desidratador AC750", etapas: JSON.stringify(FABRICA), ordem: 0 });
  ["Pedidos", ...n, "Concluídos"].forEach((x, i) => poe("lista/fx" + i, { quadro: "fluxo", nome: x, ordem: i * 1000 }));
  [["cli1", "Fulano", 20, [0, 1, 4]], ["cli2", "Beltrano", 35, []], ["cli3", "Cliente 3", 4, [0, 1, 2, 3, 4, 5]], ["cli4", "Cliente 4", -2, [0, 1, 2, 4]], ["cli5", "Cliente 5", 9, [0, 1, 2, 3, 4]], ["cli6", "Cliente 6", 14, [0, 1, 3]], ["cli7", "Cliente 7", 16, [0, 3, 4]], ["cli8", "Cliente 8", 24, [0]], ["cli9", "Cliente 9", 2, [0, 1, 2, 3, 4, 5, 6]], ["cli10", "Cliente 10", 40, []], ["cli11", "Cliente 11", null, [4]], ["cli12", "Cliente 12", -5, [0, 1, 2, 3, 4, 5, 6, 7]]].forEach(([k, nome, prazo, prontas], p) => {
    const fim = prontas.length === n.length, id = i => k + "e" + i;
    poe("cartao/" + k, { titulo: nome + ", Desidratador AC750", cliente: nome, pedido: true, lista: fim ? "fx9" : "fx0", veio: fim ? "fx0" : undefined, quadro: "fluxo", ordem: p * 1000, prazo: prazo === null ? null : em(prazo), feito: fim });
    FABRICA.forEach((e, i) => { const seg = FABRICA.findIndex(z => z.j.includes(i)); poe("cartao/" + id(i), { titulo: e.n + ": " + nome + ", Desidratador AC750", etapa: e.n, np: i, pai: k, lista: "fx" + (i + 1), quadro: "fluxo", ordem: p * 1000, feito: prontas.includes(i), ...(prontas.includes(i) ? { junto: seg < 0 ? k : id(seg) } : {}), ...Object.fromEntries(e.j.map(j => ["d_" + id(j), true])) }); });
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
  // com a cópia da equipe guardada, abre os quadros na hora e atualiza em seguida
  const copia = DEMO ? [] : await nuvem.guardados(); copia.forEach(a => db.juntar(a));
  if (copia.length) { lerEndereco(); sincronizar(); } else { await sincronizar(); lerEndereco(); }
  addEventListener("hashchange", lerEndereco); addEventListener("online", sincronizar);
  addEventListener("storage", e => {
    if (DEMO) return sincronizar();
    // outra janela deste mesmo aparelho mudou algo: junta na hora, para uma não apagar o da outra
    if (e.key === "trilho_meu_" + ap && e.newValue) try { if (db.juntar(JSON.parse(e.newValue))) desenhar(); } catch { }
  });
  addEventListener("keydown", e => { if (e.key !== "Escape" || arrasto) return; if (ficha) fechar(); else if (selecionando) { selecionando = false; sel.clear(); desenhar(); } });
  addEventListener("paste", e => { const a = ficha && ficha.tipo === "cartao" && [...(e.clipboardData || {}).files || []].find(f => f.type.startsWith("image/")); if (a) { e.preventDefault(); anexarArquivo(ficha.id, a, true); } });
  document.addEventListener("visibilitychange", () => (document.visibilityState === "visible" || sujo) && sincronizar());
  addEventListener("keydown", e => {   // a lista completa está em fichaAjuda
    if (e.ctrlKey || e.metaKey || e.altKey || arrasto || !quadro || ficha || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    if (e.key === "/") { e.preventDefault(); $("#topo input").focus(); }
    if (e.key === "n" && visao === "quadro" && listas()[0]) { e.preventDefault(); novaEm = listas()[0].id; desenhar(); }
    if (e.key === "m") { dePessoa = dePessoa === eu ? "" : eu; desenhar(); }
    if (e.key === "?") { ficha = { tipo: "ajuda" }; telaFicha(); }
    if (visao !== "quadro") return;
    const at = document.activeElement.closest(".cartao") || document.querySelector(".cartao:hover"), id = at && at.dataset.id;
    if (/^Arrow/.test(e.key)) {
      const ps = [...document.querySelectorAll(".pilha")].map(p => [...p.querySelectorAll(".cartao")]).filter(l => l.length); if (!ps.length) return; e.preventDefault();
      let i = ps.findIndex(l => l.includes(at)), j = i < 0 ? 0 : ps[i].indexOf(at); if (i < 0) i = 0; else if (e.key === "ArrowDown") j++; else if (e.key === "ArrowUp") j--; else i = Math.min(ps.length - 1, Math.max(0, i + (e.key === "ArrowRight" ? 1 : -1)));
      ps[i][Math.min(ps[i].length - 1, Math.max(0, j))].focus(); return;
    }
    if (!id) return; const o = F.alvo(db, id), c = db.ler("cartao", o); if (F.separador(c) && e.key !== "c" && e.key !== "x") return;
    if (e.key === "f") guardar(() => marcarFeito(o, !c.feito));
    if (e.key === "r") guardar(() => db.gravar("cartao", o, { ["r_" + eu]: c["r_" + eu] !== true }));
    if (e.key === "c") comVolta(() => db.gravar("cartao", id, { arquivado: true }), "Cartão arquivado.");
    if (e.key === "x") marcarSel(id);
  });
  addEventListener("pointerdown", () => { apertado = true; }, true);
  for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => { apertado = false; setTimeout(() => { if (pendente && !apertado) { pendente = false; desenhar(); } }, 60); }, true);
  // tocar num botão encerra a escrita no campo (no iPhone o cursor continuaria lá e a tela não atualizaria)
  document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("button:not([data-formata])"), at = document.activeElement; if (b && /INPUT|TEXTAREA/.test(at.tagName) && at.type !== "checkbox" && !(at.form && at.form.contains(b))) at.blur(); }, true);
  let larguraT; addEventListener("resize", () => { clearTimeout(larguraT); larguraT = setTimeout(() => visao === "clientes" && quadro && desenhar(), 150); });
  document.addEventListener("focusout", () => setTimeout(() => faltou && desenhar(), 0));
}
ligar();
if ("serviceWorker" in navigator && !["localhost", "127.0.0.1"].includes(location.hostname)) navigator.serviceWorker.register("sw.js");
})();
