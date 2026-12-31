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
    if (!r.ok) throw new Error("O Drive respondeu " + r.status);
    return r;
  }
  async quemSou() { return (await (await this.api("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName,permissionId)")).json()).user; }
  async arquivos() {
    const q = encodeURIComponent("'" + this.cfg.PASTA + "' in parents and name contains 'TRILHO-' and trashed = false"), l = [];
    let pag = "";
    do {
      const j = await (await this.api(API + "?q=" + q + "&pageSize=100&" + TODOS + "&includeItemsFromAllDrives=true&fields=nextPageToken,files(id,name,version)" + (pag ? "&pageToken=" + encodeURIComponent(pag) : ""))).json();
      l.push(...(j.files || [])); pag = j.nextPageToken || "";
    } while (pag);
    return l;
  }
  // Só baixa o arquivo que mudou. Um arquivo estragado não impede os outros.
  async baixar() {
    const l = [];
    for (const f of await this.arquivos()) {
      if (f.name === NOME(this.ap)) this.meu = f.id;
      if (this.vistos[f.id] === f.version) continue;
      const t = await (await this.api(API + "/" + f.id + "?alt=media&" + TODOS)).text();
      this.vistos[f.id] = f.version;
      try { if (t.trim()) l.push(JSON.parse(t)); } catch { console.warn("Arquivo ilegível no Drive:", f.name); }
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
    await this.api(UP + "/" + this.meu + "?uploadType=media&" + TODOS, { method: "PATCH", headers: JS, body: JSON.stringify(arq) });
  }
}
globalThis.Nuvem = { Demo, Drive, SemLogin, ler, por };
})();
