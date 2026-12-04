/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
   EŞİTLEME (Firebase) · İzleme Listem
   Kullanıcı: "Telefonlar arası senkronizasyon için Firebase kullanacağız".
   · Hesap ya da token yok. İlk telefonda "Eşitlemeyi başlat" 12 haneli bir EŞİTLEME KODU üretir; diğer telefona bu kod bir kez
     girilir. Liste, koddan türetilen gizli bir adreste durur: izleme/<SHA-256(kod)> (test sürümünde izleme_test/…).
     Adresi bilmeyen okuyamaz; liste de alınamaz (kurallar yalnızca tek kayda izin verir).
   · Her yapım ayrı kayıt: izleme/<id>/kayit/<yapımId> = { ...yapım, u: değişme zamanı }. Silinen yapım { silindi: true, u }.
     İki telefonda aynı anda değişiklik olsa da yapım bazında birleşir: hangisi daha yeni değiştiyse o kalır.
   · Arayüz eskisiyle aynı: IzSync.stamp(liste), IzSync.queue(bitti), IzSync.run() → Promise<kayıt sayısı>, IzSync.on().
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  var TEST = /\/test\//.test(location.pathname);
  var KOK = TEST ? 'izleme_test' : 'izleme';
  var KEY = 'izlemeListem.v1';
  var ALF = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  var SDK = 'https://www.gstatic.com/firebasejs/10.12.0/';
  var CFG = { apiKey: 'AIzaSyDzWf2yD0rlOUJCSHkHJg-JLvBssX1dNUY', authDomain: 'superlig-208e3.firebaseapp.com',
    databaseURL: 'https://superlig-208e3-default-rtdb.europe-west1.firebasedatabase.app', projectId: 'superlig-208e3',
    storageBucket: 'superlig-208e3.firebasestorage.app', messagingSenderId: '879221404148', appId: '1:879221404148:web:daae84d7187311400209a1' };

  function ls(k, v){ try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } }
  function js(k, d){ try { return JSON.parse(ls(k) || 'null') || d; } catch (e) { return d; } }
  function temiz(k){ return String(k || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1'); }
  function gecerli(k){ k = temiz(k); return k.length === 12 && k.split('').every(function(c){ return ALF.indexOf(c) !== -1; }); }
  function yaz(k){ k = temiz(k); return k.slice(0, 4) + '-' + k.slice(4, 8) + '-' + k.slice(8); }
  function uret(){ var r = crypto.getRandomValues(new Uint8Array(12)), s = ''; for (var i = 0; i < 12; i++) s += ALF[r[i] % ALF.length]; return s; }
  function sha(t){ return crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)).then(function(b){ return Array.prototype.map.call(new Uint8Array(b), function(x){ return ('0' + x.toString(16)).slice(-2); }).join(''); }); }
  // bir yapımın içeriği (u ve yerel alanlar hariç) değişti mi
  function iz(it){ var o = {}; Object.keys(it || {}).sort().forEach(function(k){ if (k !== 'u') o[k] = it[k]; }); return JSON.stringify(o); }

  /* ── Firebase (gerektiğinde yüklenir) ── */
  var dbP = null;
  function yukle(src){ return new Promise(function(ok, no){ var s = document.createElement('script'); s.src = src; s.async = false; s.onload = ok; s.onerror = function(){ no(new Error('ag')); }; document.head.appendChild(s); }); }
  function db(){
    if (dbP) return dbP;
    dbP = (window.firebase && firebase.apps ? Promise.resolve() : yukle(SDK + 'firebase-app-compat.js')).then(function(){
      return firebase.database ? null : yukle(SDK + 'firebase-database-compat.js');
    }).then(function(){
      var app; try { app = firebase.app('izleme'); } catch (e) { app = firebase.initializeApp(CFG, 'izleme'); }
      return app.database();
    });
    dbP.catch(function(){ dbP = null; });
    return dbP;
  }
  var adres = null;
  function yol(){
    var k = ls('izleme.syncKod'); if (!k) return Promise.reject(new Error('kapali'));
    if (adres && adres.k === k) return Promise.resolve(adres.y);
    return sha('izleme-v1|' + k).then(function(h){ adres = { k: k, y: KOK + '/' + h.slice(0, 32) }; return adres.y; });
  }

  /* ── yerel değişiklik damgası: değişen yapımlara u = şimdi, silinenler 'izleme.del' listesine ── */
  function stamp(items){
    var snap = js('izleme.snap', {}), del = js('izleme.del', {}), simdi = Date.now(), yeni = {};
    (items || []).forEach(function(it){
      if (!it || !it.id) return;
      var h = iz(it);
      if (snap[it.id] !== h || !it.u) it.u = Math.max(simdi, (it.u || 0) + 1);
      yeni[it.id] = h; delete del[it.id];
    });
    Object.keys(snap).forEach(function(id){ if (!yeni[id]) del[id] = simdi; });
    ls('izleme.snap', JSON.stringify(yeni)); ls('izleme.del', JSON.stringify(del));
  }

  /* ── eşitle: uzaktakini al, yapım bazında birleştir, farkı geri yaz ── */
  // listedeki her yapıma damga vurup kaydeder (ilk bağlanışta: damgasız yapım uzağa yazılamaz)
  function damgala(){ var a = js(KEY, []); if (!Array.isArray(a)) a = []; stamp(a); ls(KEY, JSON.stringify(a)); }

  var calisiyor = null;
  function run(){
    if (!on()) return Promise.resolve(0);
    if (calisiyor) return calisiyor;
    calisiyor = Promise.all([db(), yol()]).then(function(r){
      var ref = r[0].ref(r[1]);
      return ref.child('kayit').once('value').then(function(sn){
        var uzak = sn.val() || {}, yerel = js(KEY, []), del = js('izleme.del', {}), harita = {}, g = {}, degisti = false;
        if (!Array.isArray(yerel)) yerel = [];
        yerel.forEach(function(it){ if (it && it.id) harita[it.id] = it; });
        // uzaktan gelenler
        Object.keys(uzak).forEach(function(id){
          var x = uzak[id] || {}, l = harita[id], dl = del[id] || 0;
          if (x.silindi) { if (l && (l.u || 0) <= (x.u || 0)) { delete harita[id]; degisti = true; } if (dl && dl <= (x.u || 0)) delete del[id]; return; }
          if (dl && dl >= (x.u || 0)) return;                       // burada daha sonra silindi: aşağıda uzağa yazılır
          if (!l || (l.u || 0) < (x.u || 0)) { harita[id] = x; delete del[id]; degisti = true; }
        });
        // uzağa gidecekler
        Object.keys(harita).forEach(function(id){ var l = harita[id], x = uzak[id]; if (!l.u) l.u = 1; if (!x || x.silindi || (x.u || 0) < (l.u || 0)) g['kayit/' + id] = l; });
        Object.keys(del).forEach(function(id){ var x = uzak[id]; if (!x || !x.silindi) g['kayit/' + id] = { silindi: true, u: del[id] }; });
        var liste = Object.keys(harita).map(function(id){ return harita[id]; }).sort(function(a, b){ return (a.added || 0) - (b.added || 0); });
        if (degisti) {
          // listeyi kaydet ve yeni durumu "bilinen" say (yeniden damgalanmasın)
          var sp = {}; liste.forEach(function(it){ sp[it.id] = iz(it); });
          ls(KEY, JSON.stringify(liste)); ls('izleme.snap', JSON.stringify(sp));
        }
        ls('izleme.del', JSON.stringify(del));
        var yazim = Object.keys(g).length ? ref.update(g) : Promise.resolve();
        return yazim.then(function(){ ls('izleme.lastSync', String(Date.now())); return liste.length; });
      });
    });
    var son = function(){ calisiyor = null; };
    calisiyor.then(son, son);
    return calisiyor;
  }

  var bekle = null;
  function queue(bitti){
    if (!on()) return;
    clearTimeout(bekle);
    bekle = setTimeout(function(){ run().then(function(){ if (bitti) bitti(); }, function(){}); }, 1500);
  }
  function on(){ return !!ls('izleme.syncKod'); }

  window.IzSync = {
    stamp: stamp, queue: queue, run: run, on: on,
    kod: function(){ var k = ls('izleme.syncKod'); return k ? yaz(k) : ''; },
    kodGecerli: gecerli,
    // ilk telefon: yeni kod (listedeki her şey bu koda yüklenir)
    baslat: function(){ ls('izleme.syncKod', uret()); damgala(); return run(); },
    // diğer telefon: var olan koda bağlan (iki liste birleşir)
    baglan: function(k){
      if (!gecerli(k)) return Promise.reject(new Error('kod'));
      var eski = ls('izleme.syncKod'); ls('izleme.syncKod', temiz(k));
      return Promise.all([db(), yol()]).then(function(r){ return r[0].ref(r[1]).child('kayit').limitToFirst(1).once('value'); }).then(function(sn){
        if (!sn.exists()) { ls('izleme.syncKod', eski); throw new Error('yok'); }
        damgala(); return run();
      }, function(e){ ls('izleme.syncKod', eski); throw e; });
    },
    kapat: function(){ ['izleme.syncKod', 'izleme.lastSync'].forEach(function(k){ ls(k, null); }); adres = null; }
  };
})();
