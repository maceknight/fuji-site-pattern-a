/* ============================================================
   WEBカタログ（catalog-book.php）
   ------------------------------------------------------------
   外部ライブラリは使わない。
   - PC（横長の画面）：見開きで表示し、本のようにめくる
   - スマートフォン（縦長の画面）：1 ページずつ、左右にスワイプ
   - 拡大：クリック・ホイール（PC）、ピンチ・ダブルタップ（スマートフォン）。
     拡大したら、そのページだけ拡大用の高解像度の画像に差し替える
   - URL の #p=186 でカタログの P.186 を開く（#page=188 は表紙を 1 とした通し番号。旧サイトの電子ブックと同じ）
   ページの並びと画像の場所は、catalog-book.php が #cbData に書き出す。
   ============================================================ */
(function () {
    'use strict';

    var root = document.getElementById('cb');
    var dataEl = document.getElementById('cbData');
    if (!root || !dataEl) return;

    var cfg;
    try { cfg = JSON.parse(dataEl.textContent); } catch (e) { return; }

    var $ = function (id) { return document.getElementById(id); };
    var el = function (tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; };

    // ---- ページの並び（pages[n]、n は表紙を 1 とした通し番号） ----
    var N = cfg.pages.length;
    var pages = [null];
    var byNo = {};
    var minNo = Infinity, maxNo = -Infinity;
    cfg.pages.forEach(function (v, i) {
        if (typeof v === 'number') {
            pages.push({ kind: 'page', no: v });
            byNo[v] = i + 1;
            minNo = Math.min(minNo, v);
            maxNo = Math.max(maxNo, v);
        } else {
            pages.push({ kind: v === 'c' ? 'cover' : v === 'b' ? 'back' : 'blank', no: null });
        }
    });
    var readable = [];                      // 白紙を除いた並び（1 ページずつのとき）
    for (var i = 1; i <= N; i++) if (pages[i].kind !== 'blank') readable.push(i);
    var lastSpread = Math.floor(N / 2);     // 見開き k は [2k, 2k+1]。k=0 は表紙だけ

    var aspect = cfg.size.page[1] / cfg.size.page[0];
    var pad4 = function (n) { return ('000' + n).slice(-4); };
    function srcOf(n, kind) {
        return cfg.base + cfg.dirs[kind] + '/' + pad4(n) + '.' + cfg.ext + (cfg.v ? '?v=' + cfg.v : '');
    }
    function nameOf(n) {
        var p = pages[n];
        if (!p) return '';
        if (p.kind === 'cover') return '表紙';
        if (p.kind === 'back') return '裏表紙';
        return p.no !== null ? 'P.' + p.no : '';
    }

    var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var dpr = function () { return window.devicePixelRatio || 1; };

    // ---- 要素 ----
    var stage = $('cbStage'), view = $('cbView');
    var labelEl = $('cbLabel');
    var navPrev = $('cbPrev'), navNext = $('cbNext'), barPrev = $('cbBarPrev'), barNext = $('cbBarNext');
    var zoomInBtn = $('cbZoomIn'), zoomOutBtn = $('cbZoomOut');
    var thumbsBtn = $('cbThumbsBtn'), thumbs = $('cbThumbs'), thumbsGrid = $('cbThumbsGrid'), thumbsClose = $('cbThumbsClose');
    var hint = $('cbHint');

    // ---- 状態 ----
    var mode = '';              // 'spread' | 'single'
    var cur = 1;                // いま開いているページ（見開きのときは左のページ。白紙なら右）
    var W = 0, H = 0;           // 台の大きさ
    var pw = 0, ph = 0;         // 1 ページの大きさ（拡大していないとき）
    var bw = 0, bh = 0;         // 中身（見開き＝2 ページ分）の大きさ
    var maxZoom = 4;
    var z = { s: 1, x: 0, y: 0 };
    var book = null, slotL = null, slotR = null;
    var flipping = null;        // めくり途中の後始末
    var sliding = false;
    var GAP = 24;               // 1 ページずつのとき、隣のページとの間

    // ---------------------------------------------------------
    // 大きさ
    // ---------------------------------------------------------
    function measureHeader() {
        var nav = document.querySelector('.site-nav');
        if (nav) document.body.style.setProperty('--cb-top', nav.getBoundingClientRect().height + 'px');
    }

    function layout() {
        W = stage.clientWidth;
        H = stage.clientHeight;
        var wide = W >= 700 && W / H >= 1.0;
        mode = wide ? 'spread' : 'single';
        var padX = wide ? (W > 900 ? 78 : 62) : 10;
        var padY = wide ? 26 : 10;
        var cols = wide ? 2 : 1;
        pw = Math.max(60, Math.floor(Math.min((W - padX * 2) / cols, (H - padY * 2) / aspect)));
        ph = Math.round(pw * aspect);
        bw = pw * cols;
        bh = ph;
        maxZoom = Math.max(4, cfg.size.zoom[0] / (pw * dpr()) * 1.5);
        root.classList.toggle('is-spread', wide);
        root.classList.toggle('is-single', !wide);
    }

    /** 拡大していないときに高解像度の画像を使うか（画面の解像度が高いとき） */
    function baseKind() {
        return pw * dpr() > cfg.size.page[0] * 1.1 ? 'zoom' : 'page';
    }

    // ---------------------------------------------------------
    // ページの要素
    // ---------------------------------------------------------
    function makePage(n, side) {
        var p = pages[n];
        var d = el('div', 'cb-page' + (side ? ' is-' + side : ''));
        d.setAttribute('data-n', n);
        if (p.kind === 'cover' || p.kind === 'back') d.classList.add('is-cover');
        if (p.kind === 'blank') {
            d.classList.add('is-blank');
            return d;
        }
        var kind = baseKind();
        var img = new Image();
        img.alt = nameOf(n);
        img.decoding = 'async';
        img.draggable = false;
        img.setAttribute('data-kind', kind);
        img.onload = function () { img.classList.add('is-loaded'); };
        img.src = srcOf(n, kind);
        if (img.complete && img.naturalWidth) img.classList.add('is-loaded');
        d.appendChild(img);
        return d;
    }

    function fillSlot(slot, n, side) {
        slot.innerHTML = '';
        if (n >= 1 && n <= N) slot.appendChild(makePage(n, side));
    }

    function spreadOf(n) { return Math.floor(n / 2); }
    function spreadPages(k) {
        var L = 2 * k, R = 2 * k + 1;
        return [L >= 1 && L <= N ? L : 0, R <= N ? R : 0];
    }
    /** 見開きの代表のページ（URL とページ番号の表示に使う） */
    function anchorOf(k) {
        var lr = spreadPages(k);
        if (lr[0] && pages[lr[0]].kind !== 'blank') return lr[0];
        if (lr[1] && pages[lr[1]].kind !== 'blank') return lr[1];
        return lr[0] || lr[1];
    }
    function spreadLabel(k) {
        var lr = spreadPages(k);
        var a = lr[0] ? pages[lr[0]] : null, b = lr[1] ? pages[lr[1]] : null;
        if (a && b && a.no !== null && b.no !== null) return 'P.' + a.no + '–' + b.no;
        if (a && a.kind !== 'blank') return nameOf(lr[0]);
        if (b && b.kind !== 'blank') return nameOf(lr[1]);
        return '';
    }

    // ---------------------------------------------------------
    // 描く
    // ---------------------------------------------------------
    function render() {
        cancelFlip();
        sliding = false;
        view.innerHTML = '';
        book = slotL = slotR = null;
        view.style.width = bw + 'px';
        view.style.height = bh + 'px';
        if (mode === 'spread') {
            var lr = spreadPages(spreadOf(cur));
            book = el('div', 'cb-book');
            book.style.width = bw + 'px';
            book.style.height = bh + 'px';
            slotL = el('div', 'cb-slot cb-slot--left');
            slotR = el('div', 'cb-slot cb-slot--right');
            book.appendChild(slotL);
            book.appendChild(slotR);
            fillSlot(slotL, lr[0], 'left');
            fillSlot(slotR, lr[1], 'right');
            setShift(spreadOf(cur), false);
            view.appendChild(book);
        } else {
            var idx = readable.indexOf(cur);
            for (var d = -1; d <= 1; d++) {
                var n = readable[idx + d];
                if (!n) continue;
                var box = el('div', 'cb-single' + (d === 0 ? ' is-current' : ''));
                box.style.left = (d * (W + GAP)) + 'px';
                box.style.width = pw + 'px';
                box.style.height = ph + 'px';
                box.appendChild(makePage(n, ''));
                view.appendChild(box);
            }
        }
        z = fitZ();
        apply(false);
        updateUI();
    }

    /** 表紙・裏表紙だけのときは本を真ん中に寄せる */
    function setShift(k, animate) {
        if (!book) return;
        var lr = spreadPages(k);
        if (!animate) book.style.transition = 'none';
        book.classList.toggle('is-front', !lr[0] && !!lr[1]);
        book.classList.toggle('is-back', !!lr[0] && !lr[1]);
        if (!animate) {
            void book.offsetWidth;
            book.style.transition = '';
        }
    }

    // ---------------------------------------------------------
    // 移動
    // ---------------------------------------------------------
    function atStart() { return mode === 'spread' ? spreadOf(cur) <= 0 : readable.indexOf(cur) <= 0; }
    function atEnd() { return mode === 'spread' ? spreadOf(cur) >= lastSpread : readable.indexOf(cur) >= readable.length - 1; }

    function next() { mode === 'spread' ? flip(1) : slide(1); }
    function prev() { mode === 'spread' ? flip(-1) : slide(-1); }

    /** どのページにも、めくらずに直接移る */
    function goTo(n) {
        n = normalize(n);
        if (!n) return;
        cur = n;
        render();
        afterMove();
    }

    /** 白紙・範囲外を、開けるページに直す */
    function normalize(n) {
        n = Math.max(1, Math.min(N, n | 0));
        if (mode === 'spread') return anchorOf(spreadOf(n));
        if (pages[n].kind !== 'blank') return n;
        for (var d = 1; d < N; d++) {
            if (n + d <= N && pages[n + d].kind !== 'blank') return n + d;
            if (n - d >= 1 && pages[n - d].kind !== 'blank') return n - d;
        }
        return 1;
    }

    function afterMove() {
        updateUI();
        writeHash();
        preloadAround();
    }

    // ---- 見開き：めくる ----
    function flip(dir) {
        finishFlip();
        var k = spreadOf(cur), nk = k + dir;
        if (nk < 0 || nk > lastSpread || !book) return;
        if (z.s > 1.01) { z = fitZ(); apply(false); }
        var lr = spreadPages(k), nlr = spreadPages(nk);
        cur = anchorOf(nk);
        afterMove();

        if (reduceMotion || typeof Element.prototype.animate !== 'function') {
            fillSlot(slotL, nlr[0], 'left');
            fillSlot(slotR, nlr[1], 'right');
            setShift(nk, false);
            return;
        }

        var fwd = dir > 0;
        var leaf = el('div', 'cb-leaf cb-leaf--' + (fwd ? 'next' : 'prev'));
        var front = el('div', 'cb-face cb-face--front');
        var back = el('div', 'cb-face cb-face--back');
        // 進むとき：いまの右ページの裏が次の左ページ。戻るときは逆
        front.appendChild(makePage(fwd ? lr[1] : lr[0], fwd ? 'right' : 'left'));
        back.appendChild(makePage(fwd ? nlr[0] : nlr[1], fwd ? 'left' : 'right'));
        var shadeF = el('div', 'cb-shade'), shadeB = el('div', 'cb-shade');
        front.appendChild(shadeF);
        back.appendChild(shadeB);
        leaf.appendChild(front);
        leaf.appendChild(back);
        // めくった下に見えるページを先に置く
        if (fwd) fillSlot(slotR, nlr[1], 'right'); else fillSlot(slotL, nlr[0], 'left');
        book.appendChild(leaf);
        setShift(nk, true);

        var dur = 720, ease = 'cubic-bezier(.45,.05,.3,1)';
        var anim = leaf.animate(
            [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(' + (fwd ? -180 : 180) + 'deg)' }],
            { duration: dur, easing: ease, fill: 'forwards' });
        shadeF.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur / 2, easing: 'ease-in', fill: 'forwards' });
        shadeB.animate([{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], { duration: dur, easing: 'ease-out', fill: 'forwards' });

        var slotLRef = slotL, slotRRef = slotR;
        flipping = function () {
            flipping = null;
            if (fwd) fillSlot(slotLRef, nlr[0], 'left'); else fillSlot(slotRRef, nlr[1], 'right');
            if (leaf.parentNode) leaf.parentNode.removeChild(leaf);
            scheduleHires();
        };
        var done = flipping;
        anim.onfinish = function () { if (flipping === done) flipping(); };
        // タブが裏に回ると、アニメーションが止まって onfinish が来ないことがある。時間で片づける
        setTimeout(function () { if (flipping === done) flipping(); }, dur + 400);
    }
    function finishFlip() { if (flipping) flipping(); }
    function cancelFlip() { flipping = null; }

    // ---- 1 ページずつ：横に送る ----
    function slide(dir) {
        if (sliding) return;
        var i = readable.indexOf(cur), j = i + dir;
        if (j < 0 || j >= readable.length) return;
        var f = fitZ();
        cur = readable[j];
        afterMove();
        if (reduceMotion) { render(); return; }
        sliding = true;
        z = { s: 1, x: f.x - dir * (W + GAP), y: f.y };
        apply(true);
        var done = function () {
            if (!sliding) return;
            sliding = false;
            render();
            scheduleHires();
        };
        view.addEventListener('transitionend', function te(e) {
            if (e.target !== view) return;
            view.removeEventListener('transitionend', te);
            done();
        });
        setTimeout(done, 450);
    }

    // ---------------------------------------------------------
    // 拡大
    // ---------------------------------------------------------
    /** 中身のうち、実際にページがある範囲（表紙だけのときは真ん中の半分） */
    function contentBox() {
        if (mode === 'spread' && book) {
            if (book.classList.contains('is-front') || book.classList.contains('is-back')) {
                return [bw * 0.25, bw * 0.75];
            }
        }
        return [0, bw];
    }
    function fitZ() {
        return clampZ({ s: 1, x: 0, y: 0 });
    }
    function clampZ(t) {
        var cb = contentBox();
        var cw = (cb[1] - cb[0]) * t.s, ch = bh * t.s;
        if (cw <= W) t.x = W / 2 - (cb[0] + cb[1]) / 2 * t.s;
        else t.x = Math.min(-cb[0] * t.s, Math.max(W - cb[1] * t.s, t.x));
        if (ch <= H) t.y = (H - ch) / 2;
        else t.y = Math.min(0, Math.max(H - ch, t.y));
        return t;
    }
    function apply(ease) {
        view.classList.toggle('is-easing', !!ease);
        view.style.transform = 'translate(' + z.x + 'px,' + z.y + 'px) scale(' + z.s + ')';
        var zoomed = z.s > 1.01;
        stage.classList.toggle('is-zoomed', zoomed);
        stage.classList.toggle('can-zoom', !zoomed);
        if (zoomOutBtn) zoomOutBtn.disabled = !zoomed;
        if (zoomInBtn) zoomInBtn.disabled = z.s >= maxZoom - 0.01;
        scheduleHires();
    }
    function zoomAt(s, px, py, ease) {
        finishFlip();
        if (sliding) return;
        s = Math.max(1, Math.min(maxZoom, s));
        var k = s / z.s;
        z = clampZ({ s: s, x: px - (px - z.x) * k, y: py - (py - z.y) * k });
        apply(ease);
    }
    function zoomBy(f) { zoomAt(z.s * f, W / 2, H / 2, true); }
    /** クリック・ダブルタップで寄るときの倍率（拡大用の画像がほぼ等倍になるところ） */
    function tapZoom() {
        return Math.min(maxZoom, Math.max(2.2, cfg.size.zoom[0] / (pw * dpr())));
    }

    // 拡大したら、見えているページを高解像度の画像に差し替える
    var hiresTimer = 0;
    function scheduleHires() {
        clearTimeout(hiresTimer);
        hiresTimer = setTimeout(upgradeVisible, 140);
    }
    function upgradeVisible() {
        if (pw * z.s * dpr() <= cfg.size.page[0] * 1.1) return;
        var imgs = view.querySelectorAll('.cb-slot .cb-page img, .cb-single.is-current .cb-page img');
        Array.prototype.forEach.call(imgs, function (img) {
            if (img.getAttribute('data-kind') === 'zoom') return;
            var n = +img.parentNode.getAttribute('data-n');
            img.setAttribute('data-kind', 'zoom');
            var hi = new Image();
            hi.decoding = 'async';
            var swap = function () { img.src = hi.src; };
            hi.onload = function () {
                if (hi.decode) hi.decode().then(swap, swap); else swap();
            };
            hi.onerror = function () { img.setAttribute('data-kind', 'page'); };
            hi.src = srcOf(n, 'zoom');
        });
    }

    // ---------------------------------------------------------
    // 先読み
    // ---------------------------------------------------------
    var cache = [];
    function preload(n) {
        if (!n || pages[n].kind === 'blank') return;
        var url = srcOf(n, baseKind());
        for (var i = 0; i < cache.length; i++) if (cache[i].u === url) return;
        var im = new Image();
        im.decoding = 'async';
        im.src = url;
        cache.push({ u: url, im: im });
        if (cache.length > 24) cache.shift();
    }
    function preloadAround() {
        if (mode === 'spread') {
            var k = spreadOf(cur);
            [1, -1, 2].forEach(function (d) {
                if (k + d < 0 || k + d > lastSpread) return;
                spreadPages(k + d).forEach(preload);
            });
        } else {
            var i = readable.indexOf(cur);
            [1, -1, 2, 3].forEach(function (d) { preload(readable[i + d]); });
        }
    }

    // ---------------------------------------------------------
    // 表示（ページ番号・ボタン）と URL
    // ---------------------------------------------------------
    function updateUI() {
        var text = mode === 'spread' ? spreadLabel(spreadOf(cur)) : nameOf(cur);
        labelEl.textContent = text || ' ';
        var s = atStart(), e = atEnd();
        navPrev.disabled = barPrev.disabled = s;
        navNext.disabled = barNext.disabled = e;
        ['cbGotoInput', 'cbGotoPanelInput'].forEach(function (id) {
            var inp = $(id);
            if (inp && document.activeElement !== inp) {
                inp.value = '';
                inp.placeholder = pages[cur].no !== null ? String(pages[cur].no) : '';
            }
        });
    }

    function hashFor(n) {
        return pages[n].no !== null ? '#p=' + pages[n].no : '#page=' + n;
    }
    function writeHash() {
        var h = hashFor(cur);
        if (location.hash === h) return;
        try { history.replaceState(null, '', h); } catch (e) { /* file:// など */ }
    }
    function readHash() {
        var h = location.hash, m;
        if ((m = /[#&]p=(\d+)/.exec(h))) return pageForNo(+m[1]);
        if ((m = /[#&]page=(\d+)/.exec(h))) return Math.max(1, Math.min(N, +m[1]));
        return 0;
    }
    /** カタログのページ番号から通し番号へ（無い番号はいちばん近いページ） */
    function pageForNo(no) {
        if (byNo[no]) return byNo[no];
        if (!isFinite(minNo)) return 1;
        if (no < minNo) return byNo[minNo];
        if (no > maxNo) return byNo[maxNo];
        for (var d = 1; d < maxNo - minNo; d++) {
            if (byNo[no + d]) return byNo[no + d];
            if (byNo[no - d]) return byNo[no - d];
        }
        return 1;
    }

    // ---------------------------------------------------------
    // ページ一覧
    // ---------------------------------------------------------
    var thumbsBuilt = false;
    function buildThumbs() {
        var frag = document.createDocumentFragment();
        for (var k = 0; k <= lastSpread; k++) {
            var lr = spreadPages(k);
            var b = el('button', 'cb-th');
            b.type = 'button';
            b.setAttribute('data-k', k);
            var box = el('span', 'cb-th-pages');
            lr.forEach(function (n) {
                if (!n) return;
                if (pages[n].kind === 'blank') { box.appendChild(el('span', 'cb-th-blank')); return; }
                var img = el('img', 'cb-th-img');
                img.loading = 'lazy';
                img.decoding = 'async';
                img.width = cfg.size.thumb[0];
                img.height = cfg.size.thumb[1];
                img.alt = '';
                img.src = srcOf(n, 'thumb');
                box.appendChild(img);
            });
            var lab = el('span', 'cb-th-label');
            lab.textContent = spreadLabel(k);
            b.setAttribute('aria-label', spreadLabel(k) + ' を開く');
            b.appendChild(box);
            b.appendChild(lab);
            frag.appendChild(b);
        }
        thumbsGrid.appendChild(frag);
        thumbsGrid.addEventListener('click', function (e) {
            var b = e.target.closest('.cb-th');
            if (!b) return;
            closeThumbs();
            goTo(anchorOf(+b.getAttribute('data-k')));
        });
        thumbsBuilt = true;
    }
    function openThumbs() {
        if (!thumbsBuilt) buildThumbs();
        thumbs.hidden = false;
        thumbsBtn.setAttribute('aria-expanded', 'true');
        var k = spreadOf(cur);
        var curEl = null;
        Array.prototype.forEach.call(thumbsGrid.children, function (b) {
            var on = +b.getAttribute('data-k') === k;
            b.classList.toggle('is-current', on);
            if (on) curEl = b;
        });
        if (curEl) {
            thumbsGrid.scrollTop = curEl.offsetTop - thumbsGrid.clientHeight / 2 + curEl.offsetHeight / 2;
            curEl.focus({ preventScroll: true });
        }
    }
    function closeThumbs() {
        if (thumbs.hidden) return;
        thumbs.hidden = true;
        thumbsBtn.setAttribute('aria-expanded', 'false');
    }

    // ---------------------------------------------------------
    // 操作
    // ---------------------------------------------------------
    navPrev.addEventListener('click', prev);
    navNext.addEventListener('click', next);
    barPrev.addEventListener('click', function () { closeThumbs(); prev(); });
    barNext.addEventListener('click', function () { closeThumbs(); next(); });
    if (zoomInBtn) zoomInBtn.addEventListener('click', function () { zoomBy(1.5); });
    if (zoomOutBtn) zoomOutBtn.addEventListener('click', function () { zoomBy(1 / 1.5); });
    thumbsBtn.addEventListener('click', function () { thumbs.hidden ? openThumbs() : closeThumbs(); });
    thumbsClose.addEventListener('click', function () { closeThumbs(); thumbsBtn.focus(); });

    ['cbGoto', 'cbGotoPanel'].forEach(function (id) {
        var form = $(id);
        if (!form) return;
        form.addEventListener('submit', function (e) {
            e.preventDefault();
            var inp = form.querySelector('input');
            var v = (inp.value || '').replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
            var no = parseInt(v.replace(/\D/g, ''), 10);
            inp.value = '';
            inp.blur();
            if (!isFinite(no)) return;
            closeThumbs();
            goTo(pageForNo(no));
        });
    });

    document.addEventListener('keydown', function (e) {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        var t = e.target;
        if (t && t.closest && t.closest('input, textarea, select')) return;
        if (!thumbs.hidden) {
            if (e.key === 'Escape') { closeThumbs(); thumbsBtn.focus(); }
            return;
        }
        switch (e.key) {
            case 'ArrowRight': case 'PageDown': next(); break;
            case 'ArrowLeft': case 'PageUp': prev(); break;
            case 'Home': goTo(1); break;
            case 'End': goTo(N); break;
            case '+': case '=': case ';': zoomBy(1.5); break;
            case '-': zoomBy(1 / 1.5); break;
            case '0': z = fitZ(); apply(true); break;
            case 'Escape':
                if (z.s > 1.01) { z = fitZ(); apply(true); break; }
                return;
            default: return;
        }
        e.preventDefault();
    });

    window.addEventListener('hashchange', function () {
        var n = readHash();
        if (n && normalize(n) !== cur) goTo(n);
    });

    // ---- ホイール：拡大・縮小（拡大中の横スクロールは移動） ----
    stage.addEventListener('wheel', function (e) {
        e.preventDefault();
        var unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? H : 1;
        var dx = e.deltaX * unit, dy = e.deltaY * unit;
        var r = stage.getBoundingClientRect();
        if (!e.ctrlKey && z.s > 1.01 && Math.abs(dx) > Math.abs(dy)) {
            z = clampZ({ s: z.s, x: z.x - dx, y: z.y });
            apply(false);
            return;
        }
        var f = Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0022));
        zoomAt(z.s * f, e.clientX - r.left, e.clientY - r.top, false);
    }, { passive: false });

    // ---- ポインター：クリック・ドラッグ・スワイプ・ピンチ ----
    var ptrs = {};
    var ptrCount = 0;
    var g = null;
    var lastTap = null;
    function local(e) {
        var r = stage.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    function pinchStart() {
        var ids = Object.keys(ptrs), a = ptrs[ids[0]], b = ptrs[ids[1]];
        g = {
            type: 'pinch',
            d0: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)),
            m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
            z0: { s: z.s, x: z.x, y: z.y }
        };
    }
    stage.addEventListener('pointerdown', function (e) {
        if (e.target.closest('.cb-nav')) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (sliding) return;
        finishFlip();
        try { stage.setPointerCapture(e.pointerId); } catch (err) { /* 古いブラウザ */ }
        if (!ptrs[e.pointerId]) ptrCount++;
        ptrs[e.pointerId] = local(e);
        if (ptrCount === 1) {
            var p = ptrs[e.pointerId];
            g = { type: 'one', sx: p.x, sy: p.y, t: Date.now(), z0: { s: z.s, x: z.x, y: z.y },
                  moved: false, ptype: e.pointerType, onPage: !!e.target.closest('.cb-page') };
        } else if (ptrCount === 2) {
            pinchStart();
        }
    });
    stage.addEventListener('pointermove', function (e) {
        if (!ptrs[e.pointerId] || !g) return;
        ptrs[e.pointerId] = local(e);
        if (g.type === 'pinch' && ptrCount >= 2) {
            var ids = Object.keys(ptrs), a = ptrs[ids[0]], b = ptrs[ids[1]];
            var d = Math.hypot(a.x - b.x, a.y - b.y);
            var m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            var s = Math.max(0.85, Math.min(maxZoom * 1.15, g.z0.s * d / g.d0));
            var k = s / g.z0.s;
            z = { s: s, x: m.x - (g.m0.x - g.z0.x) * k, y: m.y - (g.m0.y - g.z0.y) * k };
            apply(false);
            return;
        }
        if (g.type !== 'one') return;
        var p = ptrs[e.pointerId];
        var dx = p.x - g.sx, dy = p.y - g.sy;
        if (!g.moved && Math.hypot(dx, dy) > 6) {
            g.moved = true;
            stage.classList.add('is-dragging');
        }
        if (!g.moved) return;
        if (g.z0.s > 1.01) {
            z = clampZ({ s: z.s, x: g.z0.x + dx, y: g.z0.y + dy });
            apply(false);
        } else if (mode === 'single') {
            var i = readable.indexOf(cur);
            var edge = (dx > 0 && i === 0) || (dx < 0 && i === readable.length - 1);
            var f = fitZ();
            z = { s: 1, x: f.x + (edge ? dx * 0.3 : dx), y: f.y };
            apply(false);
        }
    });
    function pointerEnd(e) {
        if (!ptrs[e.pointerId]) return;
        delete ptrs[e.pointerId];
        ptrCount--;
        if (!g) return;
        if (g.type === 'pinch') {
            if (ptrCount === 1) {
                // 1 本の指が残ったら、そのまま移動に切り替える（タップ扱いにしない）
                var id = Object.keys(ptrs)[0], p = ptrs[id];
                g = { type: 'one', sx: p.x, sy: p.y, t: Date.now(), z0: { s: z.s, x: z.x, y: z.y },
                      moved: true, ptype: 'touch', onPage: true };
            } else if (ptrCount <= 0) {
                g = null;
            }
            if (z.s < 1.02) z = fitZ();
            else z = clampZ({ s: Math.min(z.s, maxZoom), x: z.x, y: z.y });
            apply(true);
            return;
        }
        if (ptrCount > 0) return;
        stage.classList.remove('is-dragging');
        var last = local(e);
        var dx = last.x - g.sx, dy = last.y - g.sy, dt = Math.max(1, Date.now() - g.t);
        var gg = g;
        g = null;
        if (!gg.moved) {
            if (e.type === 'pointerup') tap(last, gg);
            return;
        }
        if (gg.z0.s > 1.01) return;
        var vx = dx / dt;
        if (mode === 'single') {
            var i = readable.indexOf(cur);
            if ((dx < -W * 0.16 || vx < -0.45) && i < readable.length - 1) slide(1);
            else if ((dx > W * 0.16 || vx > 0.45) && i > 0) slide(-1);
            else { z = fitZ(); apply(true); }
        } else if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
            dx < 0 ? next() : prev();
        }
    }
    stage.addEventListener('pointerup', pointerEnd);
    stage.addEventListener('pointercancel', pointerEnd);
    stage.addEventListener('lostpointercapture', pointerEnd);

    function tap(p, gg) {
        if (gg.ptype === 'mouse') {
            toggleZoom(p, gg.onPage);
            return;
        }
        var now = Date.now();
        if (lastTap && now - lastTap.t < 330 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 40) {
            lastTap = null;
            toggleZoom(p, gg.onPage);
        } else {
            lastTap = { t: now, x: p.x, y: p.y };
        }
    }
    function toggleZoom(p, onPage) {
        if (z.s > 1.01) { z = fitZ(); apply(true); return; }
        if (!onPage) return;
        zoomAt(tapZoom(), p.x, p.y, true);
    }

    // iOS Safari のページ全体の拡大を止める（台の上のピンチはこちらで扱う）
    stage.addEventListener('gesturestart', function (e) { e.preventDefault(); });

    // ---------------------------------------------------------
    // 画面の大きさが変わったとき
    // ---------------------------------------------------------
    var resizeTimer = 0;
    window.addEventListener('resize', function () {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
            measureHeader();
            var before = mode;
            layout();
            if (before !== mode) cur = normalize(cur);
            render();
            preloadAround();
        }, 120);
    });

    // ---------------------------------------------------------
    // 使い方の案内（はじめの数秒だけ）
    // ---------------------------------------------------------
    function showHint() {
        var seen = false;
        try { seen = sessionStorage.getItem('cbHintSeen') === '1'; } catch (e) { /* 使えないときは毎回出す */ }
        if (seen || !hint) return;
        hint.textContent = mode === 'spread'
            ? 'クリック・ホイールで拡大　／　← → キーでもページを送れます'
            : '左右にスワイプでページ送り　／　ピンチ・ダブルタップで拡大';
        hint.classList.add('is-shown');
        setTimeout(function () { hint.classList.remove('is-shown'); }, 4200);
        try { sessionStorage.setItem('cbHintSeen', '1'); } catch (e) { /* 同上 */ }
    }

    // ---------------------------------------------------------
    // はじめ
    // ---------------------------------------------------------
    measureHeader();
    layout();
    cur = normalize(readHash() || 1);
    render();
    if (location.hash) writeHash();   // #page=2（白紙）などを、実際に開いたページに直す
    preloadAround();
    showHint();
})();
