// Abre sem internet. Ao mudar o app, troque o número do CACHE.
const CACHE = "trilho-v12", ARQS = ["./", "index.html", "estilo.css", "visuais.css", "visuais2.css", "visuais3.css", "programa.css", "config.js", "nucleo.js", "funcoes.js", "nuvem.js", "app.js", "manifest.webmanifest", "icone-180.png", "icone-512.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQS))); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith("trilho-") && x !== CACHE).map(x => caches.delete(x))))); self.clients.claim(); });
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(k => k.put(e.request, c)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
// tocar no lembrete traz o app para a frente
self.addEventListener("notificationclick", e => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: "window" }).then(l => l[0] ? l[0].focus() : self.clients.openWindow("./"))); });
