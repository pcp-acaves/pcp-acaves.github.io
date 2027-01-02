// Onde os arquivos ficam: demonstração (neste navegador) ou pasta do Google Drive.
(() => {
"use strict";
class SemLogin extends Error { }
const NOME = ap => "TRILHO-" + ap + ".json";
const JS = { "Content-Type": "application/json; charset=UTF-8" };
const ler = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } };
const por = (k, v) => localStorage.setItem(k, JSON.stringify(v));

class Demo {
  constructor(ap) { this.ap = ap; this.vistos = {}; }
  async baixar() {
    const l = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k.startsWith("trilhoDemo_arq_")) continue;
      const t = localStorage.getItem(k);
      if (this.vistos[k] !== t) { this.vistos[k] = t; l.push(JSON.parse(t)); }
    }
    return l;
  }
  async subir(arq) { por("trilhoDemo_arq_" + this.ap, arq); }
}

const API = "https://www.googleapis.com/drive/v3/files", UP = "https://www.googleapis.com/upload/drive/v3/files";
const TODOS = "supportsAllDrives=true";
const limite = ms => AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined;   // uma conexão pendurada não pode travar a sincronia
// Cópia, neste aparelho, dos arquivos da equipe: o app abre na hora e só baixa o que mudou
const cofre = (modo, f) => new Promise((ok, erro) => {
  const p = indexedDB.open("pcp-equipe", 1);
  p.onupgradeneeded = () => p.result.createObjectStore("arquivos", { keyPath: "id" });
  p.onerror = () => erro(p.error);
  p.onsuccess = () => {
    const t = p.result.transaction("arquivos", modo), r = f(t.objectStore("arquivos"));
    t.oncomplete = () => { p.result.close(); ok(r && r.result); };
    t.onabort = () => { p.result.close(); erro(t.error); };
  };
});
class Drive {
  constructor(cfg, ap) { this.cfg = cfg; this.ap = ap; this.vistos = {}; this.meu = null; }
  static token() { const t = ler("trilho_token", null); return t && t.exp > Date.now() + 60000 ? t.v : null; }
  static entrar(cfg) {
    const st = crypto.randomUUID(); por("trilho_estado", st);
    const p = new URLSearchParams({ client_id: cfg.CLIENT_ID, redirect_uri: location.origin + location.pathname.replace(/index\.html$/, ""), response_type: "token", scope: "https://www.googleapis.com/auth/drive", state: st });
    const e = ler("trilho_email", ""); if (e) p.set("login_hint", e);
    location.href = "https://accounts.google.com/o/oauth2/v2/auth?" + p;
  }
  static lerRetorno() {
    const h = new URLSearchParams(location.hash.slice(1));
    if (!h.has("access_token") && !h.has("error")) return;
    history.replaceState(null, "", location.pathname + location.search);
    const certo = h.get("state") && h.get("state") === ler("trilho_estado", "");
    localStorage.removeItem("trilho_estado");
    if (certo && h.has("access_token")) por("trilho_token", { v: h.get("access_token"), exp: Date.now() + Number(h.get("expires_in") || 3600) * 1000 });
  }
  async api(url, o = {}) {
    const t = Drive.token(); if (!t) throw new SemLogin();
    const r = await fetch(url, { ...o, headers: { ...(o.headers || {}), Authorization: "Bearer " + t } });
    if (r.status === 401) { localStorage.removeItem("trilho_token"); throw new SemLogin(); }
    if (!r.ok) throw Object.assign(new Error("O Drive respondeu " + r.status), { status: r.status });
    return r;
  }
  async quemSou() { return (await (await this.api("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName,permissionId)")).json()).user; }
  async arquivos() {
    const q = encodeURIComponent("'" + this.cfg.PASTA + "' in parents and name contains 'TRILHO-' and trashed = false"), l = [];
    let pag = "";
    do {
      const j = await (await this.api(API + "?q=" + q + "&pageSize=100&" + TODOS + "&includeItemsFromAllDrives=true&fields=nextPageToken,files(id,name,version)" + (pag ? "&pageToken=" + encodeURIComponent(pag) : ""), { signal: limite(20000) })).json();
      l.push(...(j.files || [])); pag = j.nextPageToken || "";
    } while (pag);
    return l;
  }
  // O que já estava guardado neste aparelho, sem internet. Sem cópia ou com defeito, devolve vazio.
  async guardados() {
    const l = [];
    try {
      for (const g of await Promise.race([cofre("readonly", s => s.getAll()), new Promise(r => setTimeout(r, 1500, []))])) {
        if (g.pasta !== this.cfg.PASTA) continue;
        try { l.push(JSON.parse(g.texto)); this.vistos[g.id] = g.versao; } catch { }
      }
    } catch { }
    return l;
  }
  // Só baixa o arquivo que mudou, vários ao mesmo tempo. Um arquivo estragado não impede os outros.
  async baixar() {
    const l = [], novos = [], todos = await this.arquivos(), fila = [];
    for (const f of todos) { if (f.name === NOME(this.ap)) this.meu = f.id; if (this.vistos[f.id] !== f.version) fila.push(f); }
    let falha = null;
    const um = async () => {
      for (let f; f = fila.shift();) try {
        const t = await (await this.api(API + "/" + f.id + "?alt=media&" + TODOS, { signal: limite(60000) })).text();
        this.vistos[f.id] = f.version;
        try { if (t.trim()) { l.push(JSON.parse(t)); novos.push({ id: f.id, pasta: this.cfg.PASTA, versao: f.version, texto: t }); } } catch { console.warn("Arquivo ilegível no Drive:", f.name); }
      } catch (e) { falha = e; }   // fica sem marcar como visto: tenta de novo na próxima volta
    };
    await Promise.all(Array.from({ length: 6 }, um));
    if (falha && !l.length) throw falha;
    if (novos.length && globalThis.indexedDB) {
      const ids = new Set(todos.map(f => f.id));
      cofre("readwrite", s => { novos.forEach(n => s.put(n)); s.getAllKeys().onsuccess = e => e.target.result.forEach(k => ids.has(k) || s.delete(k)); }).catch(() => { });
    }
    return l;
  }
  // Anexo vai para a mesma pasta da equipe; o nome começa com ANEXO para não se misturar com os dados
  async anexar(arq) {
    const j = await (await this.api(API + "?fields=id,webViewLink&" + TODOS, { method: "POST", headers: JS, body: JSON.stringify({ name: "ANEXO - " + arq.name, parents: [this.cfg.PASTA] }) })).json();
    await this.api(UP + "/" + j.id + "?uploadType=media&" + TODOS, { method: "PATCH", headers: { "Content-Type": arq.type || "application/octet-stream" }, body: arq });
    return j.webViewLink;
  }
  async subir(arq) {
    if (!this.meu) this.meu = (await (await this.api(API + "?fields=id&" + TODOS, { method: "POST", headers: JS, body: JSON.stringify({ name: NOME(this.ap), mimeType: "application/json", parents: [this.cfg.PASTA] }) })).json()).id;
    try {
      const r = await (await this.api(UP + "/" + this.meu + "?uploadType=media&fields=version&" + TODOS, { method: "PATCH", headers: JS, body: JSON.stringify(arq), signal: limite(60000) })).json();
      if (r.version) this.vistos[this.meu] = r.version;   // não baixa de volta o que acabou de mandar
    } catch (e) { if (e.status === 404) this.meu = null; throw e; }   // apagaram o arquivo na pasta: cria outro na próxima volta
  }
}
globalThis.Nuvem = { Demo, Drive, SemLogin, ler, por };
})();
