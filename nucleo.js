// Dados do Trilho. Cada aparelho grava só as próprias mudanças; juntar = valer a mudança mais nova de cada campo.
(() => {
"use strict";
const CHAVE = /^(pessoa|quadro|lista|cartao|item|nota|checklist|anexo|campo|etiqueta|regra|equip|acao)\/[\w-]{1,80}$/, CAMPO = /^[a-z][\w-]{0,90}$/;
const valorOk = v => v === null || typeof v === "string" && v.length <= 20000 || typeof v === "boolean" || Number.isFinite(v);
const PASSO = 1000;

class Base {
  constructor(aparelho) { this.ap = aparelho; this.tudo = new Map(); this.meus = new Map(); this.rel = 0; this.tipos = {}; }
  // Relógio que nunca anda para trás, mesmo com a hora do PC errada
  agora() { return this.rel = Math.max(Date.now(), this.rel + 1); }
  _por(mapa, chave, campo, v, t, d) {
    let r = mapa.get(chave);
    if (!r) { mapa.set(chave, r = new Map()); if (mapa === this.tudo) (this.tipos[chave.split("/")[0]] ||= []).push(chave); }
    const a = r.get(campo);
    if (a && (a.t > t || a.t === t && a.d >= d)) return false;
    r.set(campo, { v, t, d });
    return true;
  }
  gravar(tipo, id, campos) {
    const chave = tipo + "/" + id, t = this.agora();
    if (!CHAVE.test(chave)) throw new Error("Chave inválida");
    for (const [c, v] of Object.entries(campos)) {
      if (!CAMPO.test(c) || !valorOk(v)) throw new Error("Campo inválido: " + c);
      this._por(this.tudo, chave, c, v, t, this.ap);
      this._por(this.meus, chave, c, v, t, this.ap);
    }
    return id;
  }
  // Devolve true se algo mudou. Conteúdo fora do formato é ignorado.
  juntar(arq) {
    if (!arq || arq.formato !== "trilho-1" || typeof arq.aparelho !== "string" || !arq.registros) return false;
    let mudou = false;
    for (const [chave, campos] of Object.entries(arq.registros)) {
      if (!CHAVE.test(chave) || !campos || typeof campos !== "object") continue;
      for (const [c, par] of Object.entries(campos)) {
        if (!CAMPO.test(c) || !Array.isArray(par)) continue;
        const [v, t] = par;
        if (!valorOk(v) || !Number.isSafeInteger(t) || t < 0 || t > 8e15) continue;
        if (this._por(this.tudo, chave, c, v, t, arq.aparelho)) mudou = true;
        if (arq.aparelho === this.ap) this._por(this.meus, chave, c, v, t, this.ap);
        if (t > this.rel) this.rel = t;
      }
    }
    return mudou;
  }
  exportar() {
    // o arquivo não pode crescer para sempre: guarda as últimas 3000 mudanças do histórico deste aparelho
    const h = [...this.meus].filter(([k]) => k.startsWith("acao/"));
    if (h.length > 3000) h.sort((a, b) => a[1].get("ordem").v - b[1].get("ordem").v).slice(3000).forEach(([k]) => this.meus.delete(k));
    const registros = {};
    for (const [k, r] of this.meus) { registros[k] = {}; for (const [c, x] of r) registros[k][c] = [x.v, x.t]; }
    return { formato: "trilho-1", aparelho: this.ap, registros };
  }
  ler(tipo, id) {
    const r = this.tudo.get(tipo + "/" + id);
    if (!r) return null;
    const o = { id };
    for (const [c, x] of r) o[c] = x.v;
    return o;
  }
  listar(tipo, filtro = () => true) {
    const l = [];
    for (const k of this.tipos[tipo] || []) { const o = this.ler(tipo, k.slice(tipo.length + 1)); if (!o.apagado && filtro(o)) l.push(o); }
    return l.sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || (a.id < b.id ? -1 : 1));
  }
  // Põe o registro entre os irmãos, na posição i. Só renumera quando acaba o espaço entre dois.
  posicionar(tipo, id, irmaos, i, extra = {}) {
    const l = irmaos.filter(x => x.id !== id), a = l[i - 1], b = l[i];
    const A = a && (a.ordem || 0), B = b && (b.ordem || 0);
    const n = a && b ? (A + B) / 2 : a ? A + PASSO : b ? B - PASSO : 0;
    if (a && n <= A || b && n >= B) {
      l.splice(i, 0, { id });
      l.forEach((x, k) => this.gravar(tipo, x.id, x.id === id ? { ...extra, ordem: k * PASSO } : { ordem: k * PASSO }));
    } else this.gravar(tipo, id, { ...extra, ordem: n });
  }
}
globalThis.Nucleo = { Base, novoId: () => crypto.randomUUID() };
})();
