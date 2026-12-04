var C='izleme-v10',A=['./','index.html','admin.html','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png','sync.js'];
self.addEventListener('install',function(e){e.waitUntil(caches.open(C).then(function(c){return c.addAll(A)}).then(function(){return self.skipWaiting()}))});
self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(k){return Promise.all(k.filter(function(x){return x!==C}).map(function(x){return caches.delete(x)}))}).then(function(){return self.clients.claim()}))});
self.addEventListener('fetch',function(e){
  var r=e.request,u=new URL(r.url);
  if(r.method!=='GET'||u.hostname==='api.themoviedb.org')return;
  if(u.origin===location.origin){
    e.respondWith(fetch(r).then(function(n){var c=n.clone();caches.open(C).then(function(x){x.put(r,c)});return n}).catch(function(){return caches.match(r).then(function(m){return m||caches.match('index.html')})}));
  }else if(u.hostname==='image.tmdb.org'){
    e.respondWith(caches.match(r).then(function(m){return m||fetch(r).then(function(n){var c=n.clone();caches.open(C).then(function(x){x.put(r,c)});return n})}));
  }
});
