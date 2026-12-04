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
  function dolu(it){ return (it.poster ? 4 : 0) + (it.tmdbId ? 2 : 0) + (it.overview ? 1 : 0); }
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

  /* ── AYARLAR (2026-12-04): Liste ve Yönetici artık iki ayrı uygulama; telefonda kayıt alanları ayrı. TMDB anahtarı, görünüm (kapak,
     renk, ad, uygulama kapağı), tema ve yedek hatırlatma süresi aynı eşitleme koduyla izleme/<id>/ayar/<alan> = { v, u } olarak taşınır.
     Alan bazında birleşir: hangi uygulamada daha yeni değiştiyse o kalır. Yerel değişiklik, son eşitlemedeki değerle karşılaştırılarak bulunur. ── */
  var AYAR = { cfg: 'izleme.cfg', theme: 'izleme.theme', tmdb: 'izleme.tmdb', bkDays: 'izleme.bkDays' };
  function ayarTara(){
    var snap = js('izleme.ayarSnap', {}), au = js('izleme.ayarU', {}), simdi = Date.now();
    Object.keys(AYAR).forEach(function(a){
      var v = ls(AYAR[a]) || '';
      if (!(a in snap)) { if (v && !au[a]) au[a] = 1; }            // eski kurulumdan kalan değer: uzaktaki daha yeniyse o kazanır
      else if (snap[a] !== v) au[a] = simdi;
      snap[a] = v;
    });
    ls('izleme.ayarSnap', JSON.stringify(snap)); ls('izleme.ayarU', JSON.stringify(au));
    return au;
  }
  function ayarBirlestir(uzak, g){
    var au = ayarTara(), snap = js('izleme.ayarSnap', {}), geldi = false;
    Object.keys(AYAR).forEach(function(a){
      var x = uzak[a], lu = au[a] || 0;
      if (x && typeof x.v === 'string' && (x.u || 0) > lu) {
        if ((ls(AYAR[a]) || '') !== x.v) { if (x.v) ls(AYAR[a], x.v); else ls(AYAR[a], null); geldi = true; }
        snap[a] = x.v; au[a] = x.u;
      } else if (lu && (!x || (x.u || 0) < lu)) g['ayar/' + a] = { v: ls(AYAR[a]) || '', u: lu };
    });
    ls('izleme.ayarSnap', JSON.stringify(snap)); ls('izleme.ayarU', JSON.stringify(au));
    return geldi;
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
      return Promise.all([ref.child('kayit').once('value'), ref.child('ayar').once('value')]).then(function(sns){
        var sn = sns[0], uzak = sn.val() || {}, yerel = js(KEY, []), del = js('izleme.del', {}), harita = {}, g = {}, degisti = false;
        if (!Array.isArray(yerel)) yerel = [];
        var basH = {};   // eşitleme başlarken yerel kayıtların içeriği (eşitleme sürerken değişenleri ezmemek için)
        yerel.forEach(function(it){ if (it && it.id) { harita[it.id] = it; basH[it.id] = iz(it); } });
        // uzaktan gelenler
        Object.keys(uzak).forEach(function(id){
          var x = uzak[id] || {}, l = harita[id], dl = del[id] || 0;
          if (x.silindi) { if (l && (l.u || 0) <= (x.u || 0)) { delete harita[id]; degisti = true; } if (dl && dl <= (x.u || 0)) delete del[id]; return; }
          if (dl && dl >= (x.u || 0)) return;                       // burada daha sonra silindi: aşağıda uzağa yazılır
          if (!l || (l.u || 0) < (x.u || 0)) { harita[id] = x; delete del[id]; degisti = true; }
          /* (2026-12-05) Zaman damgası aynı ama içerik farklıysa (Yönetici'de doldurulan afişler sunucuya hiç gitmedi, iki taraf da "eşitim" sandı)
             yereldeki yeniden damgalanır ve gönderilir; diğer taraf daha yeni damgalı olanı alır, böylece iki taraf yine aynı olur. */
          else if (l && (l.u || 0) === (x.u || 0) && iz(l) !== iz(x)) {
            // iki taraf da aynı kuralla aynı kazananı seçer: bilgisi dolu olan (afiş > TMDB > açıklama), eşitse içerik sırası
            var pl = dolu(l), px = dolu(x);
            if (pl > px || (pl === px && iz(l) > iz(x))) l.u = Date.now(); else harita[id] = x;
            degisti = true;
          }
        });
        // uzağa gidecekler
        Object.keys(harita).forEach(function(id){ var l = harita[id], x = uzak[id]; if (!l.u) l.u = 1; if (!x || x.silindi || (x.u || 0) < (l.u || 0)) g['kayit/' + id] = l; });
        Object.keys(del).forEach(function(id){ var x = uzak[id]; if (!x || !x.silindi) g['kayit/' + id] = { silindi: true, u: del[id] }; });
        var liste = Object.keys(harita).map(function(id){ return harita[id]; }).sort(function(a, b){ return (a.added || 0) - (b.added || 0); });
        if (degisti) {
          // eşitleme sürerken (ör. toplu doldurma) yerelde değişen kayıt ezilmez: güncel hâli korunur, bir sonraki turda gönderilir
          var simdiYerel = js(KEY, []); if (!Array.isArray(simdiYerel)) simdiYerel = [];
          var degisen = {}; simdiYerel.forEach(function(it){ if (it && it.id && basH[it.id] !== undefined && iz(it) !== basH[it.id]) degisen[it.id] = it; });
          liste = liste.map(function(it){ return degisen[it.id] || it; });
          // listeyi kaydet ve yeni durumu "bilinen" say (yeniden damgalanmasın); korunan kayıtlar bilinmeyen kalır, damgalanıp gönderilir
          var sp = {}; liste.forEach(function(it){ if (!degisen[it.id]) sp[it.id] = iz(it); });
          ls(KEY, JSON.stringify(liste)); ls('izleme.snap', JSON.stringify(sp));
        }
        ls('izleme.del', JSON.stringify(del));
        var ayarGeldi = ayarBirlestir(sns[1].val() || {}, g);
        if (ayarGeldi) setTimeout(function(){ try { window.dispatchEvent(new Event('izleme-ayar')); } catch (e) { } }, 0);
        /* (2026-12-05) Toplu yazım tek parça (atomik): içlerinden biri reddedilirse HİÇBİRİ yazılmıyor, hata da sessizce yutuluyordu
           (Yönetici'de doldurulan afişler İzleme Listem'e hiç gitmedi). Artık toplu yazım reddedilirse her kayıt tek tek yazılır;
           yazılamayanlar ve hata 'izleme.syncHata'ya not edilir, ekranda gösterilir. */
        var anahtar = Object.keys(g);
        var yazim = !anahtar.length ? Promise.resolve([]) : ref.update(g).then(function(){ return []; }, function(e1){
          return Promise.all(anahtar.map(function(k){ var o = {}; o[k] = g[k]; return ref.update(o).then(function(){ return null; }, function(e){ return k.replace('kayit/', '') + ': ' + (e && (e.code || e.message)); }); }))
            .then(function(r){ r = r.filter(Boolean); if (!r.length) return []; r.ilk = String(e1 && (e1.code || e1.message)); return r; });
        });
        return yazim.then(function(hatalar){
          ls('izleme.syncHata', hatalar.length ? JSON.stringify({ t: Date.now(), n: hatalar.length, ornek: hatalar.slice(0, 3), ilk: hatalar.ilk || '' }) : null);
          ls('izleme.lastSync', String(Date.now())); return liste.length;
        });
      });
    });
    // takılı kalan eşitleme (ağ koptu, yanıt gelmedi) sonrakileri sonsuza dek bekletmesin: 25 sn sonra yenisine izin verilir
    var bu = calisiyor, son = function(){ if (calisiyor === bu) calisiyor = null; };
    bu.then(son, function(e){ ls('izleme.syncHata', JSON.stringify({ t: Date.now(), n: 0, ilk: String(e && (e.code || e.message)) })); son(); });
    setTimeout(son, 25000);
    return bu;
  }

  var bekle = null;
  function queue(bitti){
    if (!on()) return;
    clearTimeout(bekle);
    bekle = setTimeout(function(){ run().then(function(){ if (bitti) bitti(); }, function(){}); }, 600);
  }

  /* ── ANLIK (2026-12-04, kullanıcı: "değişiklikler Firebase üzerinden anlık olmalı"): uygulama açıkken uzaktaki liste ve ayarlar dinlenir;
     diğer uygulamada / telefonda yapılan değişiklik gelir gelmez birleştirilir ve geri çağrı (ekranı yenile) çalışır.
     Kendi yazdığımız fark da bir kez daha tetikler; o turda fark kalmadığı için döngü olmaz. ── */
  var dinleyici = null, dinCb = [];
  function dinle(cb){
    if (cb && dinCb.indexOf(cb) === -1) dinCb.push(cb);
    if (!on() || dinleyici) return;
    dinleyici = { bekliyor: true };
    Promise.all([db(), yol()]).then(function(r){
      var ref = r[0].ref(r[1]), t = null;
      var f = function(){ clearTimeout(t); t = setTimeout(function(){ run().then(function(n){ dinCb.forEach(function(c){ try { c(n); } catch (e) { } }); }, function(){}); }, 300); };
      ref.child('kayit').on('value', f, function(){}); ref.child('ayar').on('value', f, function(){});
      dinleyici = { ref: ref, f: f };
    }, function(){ dinleyici = null; });
  }
  function birak(){
    if (dinleyici && dinleyici.ref) { dinleyici.ref.child('kayit').off('value', dinleyici.f); dinleyici.ref.child('ayar').off('value', dinleyici.f); }
    dinleyici = null;
  }
  function on(){ return !!ls('izleme.syncKod'); }

  window.IzSync = {
    stamp: stamp, queue: queue, run: run, on: on, dinle: dinle,
    kod: function(){ var k = ls('izleme.syncKod'); return k ? yaz(k) : ''; },
    kodGecerli: gecerli,
    // ilk telefon: yeni kod (listedeki her şey ve ayarlar bu koda yüklenir)
    baslat: function(){ birak(); ls('izleme.syncKod', uret()); damgala(); return run().then(function(n){ dinle(); return n; }); },
    // diğer uygulamadan gelen bağlantı (Yönetici → "İzleme Listem'e bağla"): kod zaten doğru, uzak boş olsa da bağlanır
    baglanDogrudan: function(k){ return window.IzSync.baglan(k, true); },
    // diğer telefon: var olan koda bağlan (iki liste birleşir)
    baglan: function(k, zorla){
      if (!gecerli(k)) return Promise.reject(new Error('kod'));
      var eski = ls('izleme.syncKod'); ls('izleme.syncKod', temiz(k));
      return Promise.all([db(), yol()]).then(function(r){ var ref = r[0].ref(r[1]); return Promise.all([ref.child('kayit').limitToFirst(1).once('value'), ref.child('ayar').limitToFirst(1).once('value')]); }).then(function(sn){
        if (!sn[0].exists() && !sn[1].exists() && !zorla) { ls('izleme.syncKod', eski); throw new Error('yok'); }
        birak(); damgala(); return run().then(function(n){ dinle(); return n; });
      }, function(e){ ls('izleme.syncKod', eski); throw e; });
    },
    kapat: function(){ birak(); ['izleme.syncKod', 'izleme.lastSync'].forEach(function(k){ ls(k, null); }); adres = null; }
  };
})();
