/*
 * 製品一覧の検索（products.php の #productSearch）。PHP のサイトと公開プレビューで同じものを使う。
 *
 * 索引（全商品の文字・寸法・商品カードの HTML）を読み、ブラウザの中で絞り込む。
 *   索引の場所は form の data-index（PHP は api/search-index.php、公開プレビューは search-index.json）。
 *   中身は config/queries.php の productSearchIndex()。絞り込みの条件は searchProducts() と同じ：
 *     キーワード … 商品名・品番・種別・説明・ブランド名・ライン名・型番・品番に含まれる（大文字小文字は区別しない）
 *     分類       … くくり（grp。Parasol／Base／Chair / Sofa＆Lounge / Bench…）と、その中の大分類（cat）
 *     寸法       … 寸法の1行（型番・品番ごと）が、指定した範囲をすべて満たす。値の無い項目は当たらない
 *
 * 検索の使いやすさの直し（先方の⑥ 2026-12-20）：
 *   ・寸法と重量は「W 指定なし ▾」のようなボタンを1列に並べ、押した項目だけを開く（一度に開くのは1つ）。
 *     開いた中は「いまの分類の型がどこに何件あるか」の棒グラフと、両端のつまみ。数字の欄も残す（細かい値を打ちたいとき）
 *   ・小分類のボタンには、いまの条件で当たる件数を出す
 *   ・参考サイトに多い形を足す（2026-12-20）：項目の名前に日本語（W 幅・SH 座面高 など）、
 *     開いた中に「目安」のボタン（いまの分類の型を4つに分けた範囲。押すとその範囲になる）、
 *     結果の上に、いまの条件を「×」で1つずつ外せるボタンで並べる
 *   ・あいまい検索（2026-12-20）：寸法の範囲を前後 5% 広げたときにだけ当たる商品を、
 *     結果の下に「近いサイズ」として分けて出す（件数は範囲に合う商品だけを数える）
 *   ・選んだり動かしたりしたそばから、件数と結果が変わる（検索ボタンを押さなくてよい。ページも読み直さない）
 *   ・結果のカードの下に、条件に合った型番と寸法を出す。並び順を「寸法の小さい順・大きい順」にもできる
 *   ・「分類・サイズ・重量で絞り込む」は、ふだんは閉じておく（先方の返事 2026-12-14）
 * JS が動かないときは、今までどおり検索ボタンで products.php が絞り込む（PHP のサイトだけ）。
 * 条件は URL（?q=…&grp=…&cat=…&min_w=…&sort=…）にも残す。
 */
(function () {
    'use strict';

    var form = document.getElementById('productSearch');
    if (!form) return;
    var select = document.getElementById('searchCat');     // JS なしの代わりの欄。JS では大分類の値の入れ物として使う
    var grpInput = document.getElementById('searchGrp');
    var box = document.getElementById('searchRanges');
    var qInput = form.querySelector('input[name="q"]');
    var more = form.querySelector('.search-more');
    if (!select || !grpInput || !box || !qInput) return;

    // 見本：絞り込みを左に置く並び（URL に ?layout=side があるときだけ。先方と相談するための見本 2026-12-20）。
    // PC（幅 900px 以上）では開いたときから左に絞り込み、右に製品（条件が無ければ全部）を並べる
    var sideMode = new URLSearchParams(location.search).get('layout') === 'side';
    var headerEl = document.querySelector('.products-header');
    function markSide() {
        if (headerEl) headerEl.classList.toggle('is-side', sideMode && !!(more && more.open));
    }

    // ボタンの名前は、件数を足す前に控えておく（結果の見出しに使う）
    form.querySelectorAll('[data-level] button').forEach(function (b) { b.dataset.name = b.textContent.trim(); });

    var fieldMap = {};
    var groups = {};
    try { fieldMap = JSON.parse(form.dataset.fields || '{}'); } catch (e) { fieldMap = {}; }
    try { groups = JSON.parse(form.dataset.groups || '{}'); } catch (e) { groups = {}; }
    var indexUrl = form.dataset.index || 'api/search-index.php';

    var index = null;
    var loading = null;
    function load() {
        if (!loading) {
            loading = fetch(indexUrl, { credentials: 'same-origin' }).then(function (r) {
                if (!r.ok) throw new Error('index ' + r.status);
                return r.json();
            }).then(function (data) {
                index = data;
                return data;
            });
            loading.catch(function () { loading = null; });
        }
        return loading;
    }

    var sortKey = '';      // '' か 'w_asc' など
    var lastQ = qInput.value.trim();

    /* ---------- 条件 ---------- */

    function groupOf(slug) {
        var found = '';
        Object.keys(groups).forEach(function (key) { if (groups[key].indexOf(slug) !== -1) found = key; });
        return found;
    }
    function fieldsFor(grp, cat) {
        if (cat) return fieldMap[cat] || fieldMap[''] || {};
        if (grp) return fieldMap['grp:' + grp] || fieldMap[''] || {};
        return fieldMap[''] || {};
    }
    function groupName(key) {
        var b = form.querySelector('[data-level="grp"] button[data-grp="' + key + '"]');
        return b ? b.dataset.name : key;
    }
    function catName(slug) {
        var opt = select.querySelector('option[value="' + slug + '"]');
        return opt ? opt.textContent.trim() : slug;
    }
    function numOrNull(v) {
        v = (v || '').toString().trim();
        return v !== '' && !isNaN(v) ? parseFloat(v) : null;
    }

    function readForm() {
        var grp = grpInput.value;
        if (!groups[grp]) grp = '';
        var cat = select.value;
        var fields = fieldsFor(grp, cat);
        var ranges = {};
        Object.keys(fields).forEach(function (key) {
            var lo = form.querySelector('[name="min_' + key + '"]');
            var hi = form.querySelector('[name="max_' + key + '"]');
            var min = lo ? numOrNull(lo.value) : null;
            var max = hi ? numOrNull(hi.value) : null;
            if (min !== null || max !== null) ranges[key] = [min, max];
        });
        return { q: qInput.value.trim(), grp: grp, cat: cat, ranges: ranges, fields: fields };
    }

    function inScope(p, c) {
        if (c.cat) return p.cat === c.cat;
        if (c.grp) return (groups[c.grp] || []).indexOf(p.cat) !== -1;
        return true;
    }
    function textHit(p, kw) {
        if (!kw) return true;
        if (p.text.some(function (t) { return t.toLowerCase().indexOf(kw) !== -1; })) return true;
        return p.sizes.some(function (row) { return row.part && row.part.toLowerCase().indexOf(kw) !== -1; });
    }
    function rowOk(row, ranges, skip) {
        return Object.keys(ranges).every(function (key) {
            if (key === skip) return true;
            var v = row[key];
            if (v === null || v === undefined) return false;
            var r = ranges[key];
            return (r[0] === null || v >= r[0]) && (r[1] === null || v <= r[1]);
        });
    }

    // 分類とキーワードで残る商品（寸法の範囲はまだかけない。棒グラフとつまみの端に使う）
    function scopeOf(c) {
        var kw = c.q.toLowerCase();
        return index.products.filter(function (p) { return inScope(p, c) && textHit(p, kw); });
    }

    function search(c, scope, ranges) {
        ranges = ranges || c.ranges;
        var kw = c.q.toLowerCase();
        var hasRange = Object.keys(ranges).length > 0;
        var hits = [];
        scope.forEach(function (p) {
            var rows = hasRange ? p.sizes.filter(function (row) { return rowOk(row, ranges); }) : [];
            if (hasRange && !rows.length) return;
            var parts = [];
            if (kw) {
                p.sizes.forEach(function (row) {
                    if (row.part && row.part.toLowerCase().indexOf(kw) !== -1 && parts.indexOf(row.part) === -1) parts.push(row.part);
                });
            }
            hits.push({ p: p, rows: rows, parts: parts });
        });
        return hits;
    }

    // あいまい検索：範囲の両端を 5%（mm は 10 単位、kg は 1 単位に丸める）広げたときにだけ当たる商品。
    // 範囲に合う商品とは分け、ずれの小さい順に並べる
    function slackOf(key, v) {
        var unit = key === 'kg' ? 1 : 10;
        return Math.max(unit, Math.round(Math.abs(v) * 0.05 / unit) * unit);
    }
    function widen(ranges) {
        var out = {};
        Object.keys(ranges).forEach(function (key) {
            var r = ranges[key];
            out[key] = [r[0] === null ? null : Math.max(0, r[0] - slackOf(key, r[0])),
                        r[1] === null ? null : r[1] + slackOf(key, r[1])];
        });
        return out;
    }
    function gapOf(rows, ranges) {
        return Math.min.apply(null, rows.map(function (row) {
            var g = 0;
            Object.keys(ranges).forEach(function (key) {
                var v = row[key], r = ranges[key];
                if (r[0] !== null && v < r[0]) g = Math.max(g, (r[0] - v) / Math.max(1, r[0]));
                if (r[1] !== null && v > r[1]) g = Math.max(g, (v - r[1]) / Math.max(1, r[1]));
            });
            return g;
        }));
    }
    function nearSearch(c, scope, hits) {
        if (!Object.keys(c.ranges).length) return { hits: [], ranges: null };
        var wide = widen(c.ranges);
        var taken = hits.map(function (h) { return h.p; });
        var near = search(c, scope.filter(function (p) { return taken.indexOf(p) === -1; }), wide);
        near.forEach(function (h) { h.near = true; h.gap = gapOf(h.rows, c.ranges); });
        near.sort(function (a, b) { return a.gap - b.gap; });
        return { hits: near, ranges: wide };
    }

    /* ---------- 寸法の欄（棒グラフ＋つまみ＋数字の欄） ---------- */

    var STEPS = 200;           // つまみの刻み（端から端まで）
    var BINS = 24;             // 棒グラフの本数
    var rangeRows = {};        // key => { el, chip, lo, hi, minIn, maxIn, bars, fill, span, ext, scale }
    var openKey = '';          // いま開いている寸法の項目（''なら閉じている）
    var dragging = null;       // いま動かしているつまみ（動かしている間は欄を作り直さない）
    window.addEventListener('pointerup', function () { dragging = null; });
    var focusSort = false;     // 並び順を変えたあと、作り直した並び順の欄に操作の位置を戻す

    function unitOf(key) { return key === 'kg' ? 'kg' : 'mm'; }
    function fmt(v) {
        if (v === null || v === undefined || isNaN(v)) return '';
        return (Math.round(v * 10) / 10).toLocaleString('ja-JP');
    }
    // 重さは軽いものに偏っているので、平方根の目盛りにして軽いほうを広く見せる。寸法はそのまま
    function makeScale(key, ext) {
        var f = key === 'kg' ? Math.sqrt : function (v) { return v; };
        var g = key === 'kg' ? function (v) { return v * v; } : function (v) { return v; };
        var a = f(ext[0]), b = f(ext[1]);
        var span = ext[1] - ext[0];
        var snap = key === 'kg' ? (span >= 100 ? 1 : span >= 20 ? 0.5 : 0.1) : (span >= 2000 ? 10 : span >= 300 ? 5 : 1);
        return {
            pos: function (v) { return b === a ? 0 : Math.max(0, Math.min(1, (f(v) - a) / (b - a))); },
            val: function (t) { return g(a + (b - a) * t); },
            down: function (v) { return Math.max(ext[0], Math.floor(v / snap + 1e-9) * snap); },
            up: function (v) { return Math.min(ext[1], Math.ceil(v / snap - 1e-9) * snap); },
            snap: snap
        };
    }

    // ボタンや条件に出す名前。記号（W・D・H・SH）に日本語を添える
    var NAMES = { w: 'W 幅', d: 'D 奥行', h: 'H 高さ', eave: '軒高', sh: 'SH 座面高', kg: '重さ' };
    function chipName(key, label) {
        if (key === 'h' && /全高/.test(label || '')) return 'H 全高';
        return NAMES[key] || (label || key).replace(/\((mm|kg)\)$/, '');
    }

    function buildRanges() {
        var c = readForm();
        var kept = {};
        box.querySelectorAll('input[type="number"]').forEach(function (i) { kept[i.name] = i.value; });
        box.innerHTML = '';
        rangeRows = {};
        if (!c.fields[openKey]) openKey = '';

        // 項目のボタンの列（分類・さらに絞るの下に、同じ形で並べる）
        var step = document.createElement('div');
        step.className = 'search-step sf-step';
        step.innerHTML = '<span class="search-step-label">サイズ・重量</span>' +
            '<div class="search-chips sf-chips" role="group" aria-label="サイズ・重量で絞る"></div>';
        var chips = step.querySelector('.sf-chips');
        box.appendChild(step);

        Object.keys(c.fields).forEach(function (key) {
            var label = c.fields[key];
            var chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'sf-chip';
            chip.id = 'sf-chip-' + key;
            chip.setAttribute('aria-controls', 'sf-' + key);
            chip.innerHTML = '<span class="sf-chip-label"></span> <span class="sf-chip-val">指定なし</span>';
            chip.querySelector('.sf-chip-label').textContent = chipName(key, label);
            chips.appendChild(chip);

            var el = document.createElement('div');
            el.className = 'search-filter sf';
            el.id = 'sf-' + key;
            el.dataset.key = key;
            el.setAttribute('role', 'group');
            el.setAttribute('aria-labelledby', chip.id);
            el.innerHTML =
                '<div class="sf-head"><span class="sf-label"></span><button type="button" class="sf-clear">指定を外す</button></div>' +
                '<p class="sf-hint">棒は、その' + (key === 'kg' ? '重さ' : '大きさ') + 'の型（サイズ違いも1つ）の数です。目安のボタンを押すか、両端の ○ を動かして範囲を決めます。<span class="sf-span"></span></p>' +
                '<div class="sf-presets" role="group"><span class="sf-presets-label">目安</span></div>' +
                '<div class="sf-graph" aria-hidden="true"></div>' +
                '<div class="sf-slider"><span class="sf-track"></span><span class="sf-fill"></span>' +
                '<input type="range" class="sf-lo" min="0" max="' + STEPS + '" step="1" value="0">' +
                '<input type="range" class="sf-hi" min="0" max="' + STEPS + '" step="1" value="' + STEPS + '"></div>' +
                '<div class="search-range">' +
                '<input type="number" name="min_' + key + '" min="0" step="any" inputmode="decimal" placeholder="下限">' +
                '<span>〜</span>' +
                '<input type="number" name="max_' + key + '" min="0" step="any" inputmode="decimal" placeholder="上限">' +
                '<span class="sf-unit">' + unitOf(key) + '</span></div>';
            el.querySelector('.sf-label').textContent = chipName(key, label) + '（' + unitOf(key) + '）の範囲';
            el.querySelector('.sf-presets').setAttribute('aria-label', chipName(key, label) + 'の目安');
            var row = {
                key: key, label: label, el: el, chip: chip,
                lo: el.querySelector('.sf-lo'), hi: el.querySelector('.sf-hi'),
                minIn: el.querySelector('[name="min_' + key + '"]'), maxIn: el.querySelector('[name="max_' + key + '"]'),
                graph: el.querySelector('.sf-graph'), fill: el.querySelector('.sf-fill'), span: el.querySelector('.sf-span'),
                presets: el.querySelector('.sf-presets'), presetSig: '',
                bars: [], ext: null, scale: null
            };
            row.lo.setAttribute('aria-label', label + ' の下限');
            row.hi.setAttribute('aria-label', label + ' の上限');
            row.minIn.setAttribute('aria-label', label + ' の下限（数字）');
            row.maxIn.setAttribute('aria-label', label + ' の上限（数字）');
            row.minIn.value = kept[row.minIn.name] || '';
            row.maxIn.value = kept[row.maxIn.name] || '';
            for (var i = 0; i < BINS; i++) {
                var bar = document.createElement('i');
                row.graph.appendChild(bar);
                row.bars.push(bar);
            }
            bindRow(row);
            rangeRows[key] = row;
            box.appendChild(el);
        });
        showOpen();
    }

    // 開いている項目だけを出す
    function showOpen() {
        Object.keys(rangeRows).forEach(function (key) {
            var row = rangeRows[key];
            var on = key === openKey;
            row.el.hidden = !on;
            row.chip.setAttribute('aria-expanded', on ? 'true' : 'false');
        });
    }

    function bindRow(row) {
        row.chip.addEventListener('click', function () {
            openKey = openKey === row.key ? '' : row.key;
            showOpen();
            if (openKey) load();
        });
        row.el.querySelector('.sf-clear').addEventListener('click', function () {
            row.minIn.value = '';
            row.maxIn.value = '';
            placeThumbs(row);
            paintRow(row);
            schedule();
        });
        var fromSlider = function (which) {
            if (!row.ext) return;
            var lo = +row.lo.value, hi = +row.hi.value;
            if (which === 'lo' && lo > hi) { row.lo.value = hi; lo = hi; }
            if (which === 'hi' && hi < lo) { row.hi.value = lo; hi = lo; }
            // 端まで寄せたら、その側の指定は外す（「指定なし」）
            row.minIn.value = lo <= 0 ? '' : row.scale.down(row.scale.val(lo / STEPS));
            row.maxIn.value = hi >= STEPS ? '' : row.scale.up(row.scale.val(hi / STEPS));
            paintRow(row);
            schedule();
        };
        [['lo', row.lo], ['hi', row.hi]].forEach(function (pair) {
            pair[1].addEventListener('input', function () { fromSlider(pair[0]); });
            pair[1].addEventListener('pointerdown', function () { dragging = row; });
            pair[1].addEventListener('change', function () { dragging = null; schedule(); });
        });
        [row.minIn, row.maxIn].forEach(function (input) {
            input.addEventListener('input', function () {
                placeThumbs(row);
                paintRow(row);
                schedule(350);
            });
        });
        // 棒グラフを押すと、近いほうのつまみをそこへ寄せる
        row.graph.addEventListener('pointerdown', function (e) {
            if (!row.ext) return;
            var r = row.graph.getBoundingClientRect();
            var t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
            var pos = Math.round(t * STEPS);
            var useLo = Math.abs(pos - row.lo.value) < Math.abs(pos - row.hi.value) || (pos < row.lo.value);
            if (useLo) row.lo.value = pos; else row.hi.value = pos;
            fromSlider(useLo ? 'lo' : 'hi');
        });
    }

    function placeThumbs(row) {
        if (!row.ext) return;
        var min = numOrNull(row.minIn.value), max = numOrNull(row.maxIn.value);
        row.lo.value = min === null ? 0 : Math.round(row.scale.pos(min) * STEPS);
        row.hi.value = max === null ? STEPS : Math.round(row.scale.pos(max) * STEPS);
    }

    function paintRow(row) {
        var min = numOrNull(row.minIn.value), max = numOrNull(row.maxIn.value);
        var a = +row.lo.value / STEPS, b = +row.hi.value / STEPS;
        // つまみの中心が動く幅（両端につまみの半分ずつの余白。css の --sf-pad）に合わせる
        row.fill.style.left = 'calc(var(--sf-pad) + (100% - 2 * var(--sf-pad)) * ' + a + ')';
        row.fill.style.width = 'calc((100% - 2 * var(--sf-pad)) * ' + Math.max(0, b - a) + ')';
        // 下限と上限のつまみが重なったとき、端にあるほうを上にして動かせるようにする
        row.lo.style.zIndex = a > 0.9 ? 3 : 2;
        row.lo.setAttribute('aria-valuetext', min === null ? '指定なし' : fmt(min) + ' ' + unitOf(row.key));
        row.hi.setAttribute('aria-valuetext', max === null ? '指定なし' : fmt(max) + ' ' + unitOf(row.key));
        var on = min !== null || max !== null;
        row.el.classList.toggle('is-set', on);
        row.chip.classList.toggle('is-set', on);
        var u = unitOf(row.key);
        row.chip.querySelector('.sf-chip-val').textContent = !on ? '指定なし'
            : max === null ? fmt(min) + u + '〜'
            : min === null ? '〜' + fmt(max) + u
            : min === max ? fmt(min) + u
            : fmt(min) + '〜' + fmt(max) + u;
        row.bars.forEach(function (bar, i) {
            var lo = i / BINS, hi = (i + 1) / BINS;
            bar.classList.toggle('on', hi > a + 1e-9 && lo < b - 1e-9);
        });
        markPresets(row);
    }

    // 目安：いまの分類の型の値を4つに分けたところ（25%・50%・75%）を、きりのよい数に丸めて区切りにする
    function niceStep(key, span) {
        if (key === 'kg') return span >= 100 ? 10 : span >= 20 ? 5 : 1;
        return span >= 3000 ? 100 : span >= 600 ? 50 : 10;
    }
    function presetBounds(key, vals, ext) {
        if (vals.length < 8) return [];
        var sorted = vals.slice().sort(function (a, b) { return a - b; });
        var step = niceStep(key, ext[1] - ext[0]);
        var out = [];
        [0.25, 0.5, 0.75].forEach(function (q) {
            var v = Math.round(sorted[Math.floor(q * (sorted.length - 1))] / step) * step;
            if (v > ext[0] && v < ext[1] && out.indexOf(v) === -1) out.push(v);
        });
        return out.sort(function (a, b) { return a - b; });
    }
    function paintPresets(row, bounds, rowVals) {
        var sig = bounds.join(',');
        if (sig !== row.presetSig) {
            row.presetSig = sig;
            row.presets.querySelectorAll('button').forEach(function (b) { b.remove(); });
            row.presets.hidden = !bounds.length;
            var edges = [null].concat(bounds, [null]);
            for (var i = 0; i < edges.length - 1; i++) {
                (function (lo, hi) {
                    var b = document.createElement('button');
                    b.type = 'button';
                    b.dataset.lo = lo === null ? '' : lo;
                    b.dataset.hi = hi === null ? '' : hi;
                    b.innerHTML = '<span class="sf-preset-range"></span><span class="chip-n"></span>';
                    b.querySelector('.sf-preset-range').textContent =
                        lo === null ? '〜' + fmt(hi) : hi === null ? fmt(lo) + '〜' : fmt(lo) + '〜' + fmt(hi);
                    b.addEventListener('click', function () {
                        var on = b.getAttribute('aria-pressed') === 'true';
                        row.minIn.value = on ? '' : b.dataset.lo;
                        row.maxIn.value = on ? '' : b.dataset.hi;
                        placeThumbs(row);
                        paintRow(row);
                        schedule();
                    });
                    row.presets.appendChild(b);
                })(edges[i], edges[i + 1]);
            }
        }
        row.presets.querySelectorAll('button').forEach(function (b) {
            var lo = b.dataset.lo === '' ? null : +b.dataset.lo;
            var hi = b.dataset.hi === '' ? null : +b.dataset.hi;
            var n = rowVals.filter(function (v) { return (lo === null || v >= lo) && (hi === null || v <= hi); }).length;
            b.querySelector('.chip-n').textContent = n;
            b.classList.toggle('is-zero', n === 0);
        });
        markPresets(row);
    }
    function markPresets(row) {
        if (!row.presets) return;
        row.presets.querySelectorAll('button').forEach(function (b) {
            b.setAttribute('aria-pressed', row.minIn.value === b.dataset.lo && row.maxIn.value === b.dataset.hi ? 'true' : 'false');
        });
    }

    // 分類やキーワードが変わったら、つまみの端（いまの分類の一番小さい値・大きい値）を合わせ直す。
    // 棒グラフは、ほかの項目の範囲までかけた型の数（その項目の範囲だけはかけない）
    function updateRanges(c, scope) {
        Object.keys(rangeRows).forEach(function (key) {
            var row = rangeRows[key];
            var vals = [];
            scope.forEach(function (p) { p.sizes.forEach(function (s) { if (s[key] !== null && s[key] !== undefined) vals.push(s[key]); }); });
            if (!vals.length) {
                index.products.forEach(function (p) { p.sizes.forEach(function (s) { if (s[key] !== null && s[key] !== undefined) vals.push(s[key]); }); });
            }
            var ext = vals.length ? [Math.min.apply(null, vals), Math.max.apply(null, vals)] : [0, 1];
            if (ext[0] === ext[1]) ext = [ext[0], ext[0] + 1];
            var changed = !row.ext || row.ext[0] !== ext[0] || row.ext[1] !== ext[1];
            row.ext = ext;
            row.scale = makeScale(key, ext);
            var has = scope.some(function (p) { return p.sizes.some(function (s) { return s[key] !== null && s[key] !== undefined; }); });
            row.span.textContent = has ? '（いまの分類は ' + fmt(ext[0]) + '〜' + fmt(ext[1]) + unitOf(key) + '）' : '（いまの分類には、この値のある商品がありません）';
            row.el.classList.toggle('is-empty', !has);
            row.chip.classList.toggle('is-empty', !has);
            if (changed && dragging !== row) placeThumbs(row);

            var counts = [];
            var rowVals = [];
            for (var i = 0; i < BINS; i++) counts.push(0);
            scope.forEach(function (p) {
                p.sizes.forEach(function (s) {
                    var v = s[key];
                    if (v === null || v === undefined || !rowOk(s, c.ranges, key)) return;
                    var bin = Math.min(BINS - 1, Math.floor(row.scale.pos(v) * BINS));
                    counts[bin]++;
                    rowVals.push(v);
                });
            });
            paintPresets(row, has ? presetBounds(key, vals, ext) : [], rowVals);
            var top = Math.max.apply(null, counts) || 1;
            row.bars.forEach(function (bar, i) {
                bar.style.height = counts[i] ? Math.max(8, Math.round(counts[i] / top * 100)) + '%' : '0';
                var from = row.scale.val(i / BINS), to = row.scale.val((i + 1) / BINS);
                bar.title = fmt(row.scale.down(from)) + '〜' + fmt(row.scale.up(to)) + unitOf(key) + '：' + counts[i] + '型';
            });
            paintRow(row);
        });
    }

    /* ---------- 結果 ---------- */

    // 結果の上に、いまの条件を並べる。「×」で1つずつ外せる（参考サイトに多い形）
    function condChips(c) {
        var wrap = document.createElement('div');
        wrap.className = 'results-conds';
        var add = function (text, onRemove) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'results-cond';
            b.textContent = text;
            b.setAttribute('aria-label', text + ' の条件を外す');
            var x = document.createElement('span');
            x.setAttribute('aria-hidden', 'true');
            x.textContent = '×';
            b.appendChild(x);
            b.addEventListener('click', onRemove);
            wrap.appendChild(b);
        };
        if (c.q) add('「' + c.q + '」', function () { qInput.value = ''; lastQ = ''; run(false); });
        if (c.cat) add(catName(c.cat), function () { setScope(c.grp, ''); run(false); });
        else if (c.grp) add(groupName(c.grp), function () { setScope('', ''); run(false); });
        Object.keys(c.ranges).forEach(function (key) {
            add(rangeText(key, c.ranges[key], c), function () {
                var row = rangeRows[key];
                if (row) {
                    row.minIn.value = '';
                    row.maxIn.value = '';
                    placeThumbs(row);
                    paintRow(row);
                }
                run(false);
            });
        });
        if (wrap.children.length > 1) {
            var all = document.createElement('button');
            all.type = 'button';
            all.className = 'results-clear';
            all.textContent = 'すべて外す';
            all.addEventListener('click', clearAll);
            wrap.appendChild(all);
        }
        return wrap;
    }

    // 並び順の寸法の値（小さい順なら条件に合う型のうち一番小さい値、大きい順なら一番大きい値）
    function sortValue(h, key, asc) {
        var rows = h.rows.length ? h.rows : h.p.sizes;
        var vals = rows.map(function (r) { return r[key]; }).filter(function (v) { return v !== null && v !== undefined; });
        if (!vals.length) return null;
        return asc ? Math.min.apply(null, vals) : Math.max.apply(null, vals);
    }

    // カードの下に出す「条件に合った型」：型が2つ以上ある商品は型番と数、寸法の条件や並び順があればその寸法の値
    function hitNote(h, c, sk) {
        var keys = Object.keys(c.ranges);
        if (sk && keys.indexOf(sk) === -1) keys.push(sk);
        var lines = [];
        if (h.parts.length) lines.push('該当品番：' + h.parts.join('、'));
        if (h.rows.length && h.p.sizes.length > 1) {
            var names = h.rows.map(function (r) { return r.part; }).filter(function (n, i, a) { return n && a.indexOf(n) === i; });
            var head = (h.near ? '近い型 ' : '該当 ') + h.rows.length + '/' + h.p.sizes.length + '型';
            lines.push(names.length ? head + '：' + names.slice(0, 3).join('、') + (names.length > 3 ? ' ほか' : '') : head);
        }
        if (keys.length) {
            var rows = h.rows.length ? h.rows : h.p.sizes;
            var vals = keys.map(function (key) {
                var vs = rows.map(function (r) { return r[key]; }).filter(function (v) { return v !== null && v !== undefined; });
                if (!vs.length) return '';
                var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
                var name = (c.fields[key] || key).replace(/[（(].*$/, '').replace(/\s+/g, '');
                if (key === 'eave') name = '軒高';
                return name + ' ' + (lo === hi ? fmt(lo) : fmt(lo) + '〜' + fmt(hi));
            }).filter(Boolean);
            if (vals.length) lines.push(vals.join('／'));
        }
        return lines;
    }

    function cardCell(h, c, sk) {
        var cell = document.createElement('div');
        cell.className = 'search-hit';
        cell.innerHTML = h.p.card;
        hitNote(h, c, sk).forEach(function (line, i) {
            var note = document.createElement('p');
            note.className = i === 0 && /^(該当|近い型)/.test(line) ? 'search-hit-parts' : 'search-hit-size';
            note.textContent = line;
            cell.appendChild(note);
        });
        return cell;
    }

    function rangeText(key, r, c) {
        var u = unitOf(key);
        var v = r[1] === null ? fmt(r[0]) + u + '〜' : r[0] === null ? '〜' + fmt(r[1]) + u
            : r[0] === r[1] ? fmt(r[0]) + u : fmt(r[0]) + '〜' + fmt(r[1]) + u;
        return chipName(key, c.fields[key]) + ' ' + v;
    }

    function render(c, hits, near) {
        var old = document.getElementById('search-results');
        var narrowed = c.q || c.cat || c.grp || Object.keys(c.ranges).length;
        var active = narrowed || (sideMode && more && more.open);
        if (!active) {
            if (old) old.remove();
            return;
        }
        var box2 = document.createElement('div');
        box2.id = 'search-results';
        box2.className = 'visible';

        var head = document.createElement('div');
        head.className = 'results-head';
        var label = document.createElement('p');
        label.className = 'results-label';
        label.appendChild(document.createTextNode(narrowed ? '検索結果 ' : 'すべての製品 '));
        var num = document.createElement('b');
        num.className = 'results-count';
        num.textContent = hits.length;
        label.appendChild(num);
        label.appendChild(document.createTextNode('件'));
        if (near.hits.length) {
            var jump = document.createElement('button');
            jump.type = 'button';
            jump.className = 'results-near-jump';
            jump.textContent = '＋ 近いサイズ ' + near.hits.length + '件';
            jump.addEventListener('click', function () {
                var t = document.getElementById('search-near');
                if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
            label.appendChild(jump);
        }
        head.appendChild(label);

        // 並び順（先方案の「数直線に並べる」を、結果の並びで受ける）
        var sk = sortKey.replace(/_(asc|desc)$/, '');
        var asc = /_asc$/.test(sortKey);
        if (!c.fields[sk]) { sortKey = ''; sk = ''; }
        if (hits.length > 1) {
            var sortWrap = document.createElement('label');
            sortWrap.className = 'results-sort';
            sortWrap.textContent = '並び順';
            var sel = document.createElement('select');
            var opts = [['', '分類ごと']];
            Object.keys(c.fields).forEach(function (key) {
                var name = c.fields[key].replace(/\((mm|kg)\)$/, '');
                opts.push([key + '_asc', name + 'の小さい順'], [key + '_desc', name + 'の大きい順']);
            });
            opts.forEach(function (o) {
                var op = document.createElement('option');
                op.value = o[0];
                op.textContent = o[1];
                if (o[0] === sortKey) op.selected = true;
                sel.appendChild(op);
            });
            sel.addEventListener('change', function () { sortKey = sel.value; focusSort = true; run(false); });
            sortWrap.appendChild(sel);
            head.appendChild(sortWrap);
        }
        box2.appendChild(head);
        box2.appendChild(condChips(c));

        if (!hits.length) {
            var empty = document.createElement('p');
            empty.className = 'empty-note';
            empty.textContent = near.hits.length
                ? '範囲にぴったり合う製品はありませんでした。下に、近いサイズの製品を出しています。'
                : '該当する製品が見つかりませんでした。寸法の範囲を広げるか、品番の一部やブランド名でもお探しいただけます。';
            box2.appendChild(empty);
        } else if (sk) {
            var sorted = hits.map(function (h) { return { h: h, v: sortValue(h, sk, asc) }; });
            sorted.sort(function (x, y) {
                if (x.v === null) return y.v === null ? 0 : 1;
                if (y.v === null) return -1;
                return asc ? x.v - y.v : y.v - x.v;
            });
            var grid = document.createElement('div');
            grid.className = 'cat-grid';
            sorted.forEach(function (o) { grid.appendChild(cardCell(o.h, c, sk)); });
            box2.appendChild(grid);
        } else {
            // 分類をまたいだ結果は分類ごとに分け、「さらに絞る」を置く（products.php と同じ。残りの課題⑥ 2026-12-14）
            var parts = [];
            if (!c.grp && !c.cat) {
                Object.keys(groups).forEach(function (key) {
                    var list = hits.filter(function (h) { return groups[key].indexOf(h.p.cat) !== -1; });
                    if (list.length) parts.push({ grp: key, cat: '', name: groupName(key), hits: list });
                });
                var known = [];
                parts.forEach(function (g) { known = known.concat(g.hits); });
                var rest = hits.filter(function (h) { return known.indexOf(h) === -1; });
                if (rest.length) parts.push({ grp: '', cat: '', name: 'その他', hits: rest });
            } else if (!c.cat) {
                (groups[c.grp] || []).forEach(function (slug) {
                    var list = hits.filter(function (h) { return h.p.cat === slug; });
                    if (list.length) parts.push({ grp: c.grp, cat: slug, name: catName(slug), hits: list });
                });
            }
            var grouped = parts.length > 1;
            if (!grouped) parts = [{ grp: '', cat: '', name: '', hits: hits }];
            if (grouped && !(more && more.open)) {
                var cats = document.createElement('p');
                cats.className = 'search-cats';
                cats.innerHTML = '<span class="search-cats-label">さらに絞る：</span>';
                parts.forEach(function (g) {
                    if (!g.grp) return;
                    var b = document.createElement('button');
                    b.type = 'button';
                    b.textContent = g.name;
                    var n = document.createElement('span');
                    n.textContent = '（' + g.hits.length + '）';
                    b.appendChild(n);
                    b.addEventListener('click', function () {
                        setScope(g.grp, g.cat);
                        if (more) more.open = true;
                        run(true);
                    });
                    cats.appendChild(b);
                });
                box2.appendChild(cats);
            }
            parts.forEach(function (g) {
                if (grouped) {
                    var title = document.createElement('p');
                    title.className = 'search-group-title';
                    title.textContent = g.name;
                    var cnt = document.createElement('span');
                    cnt.textContent = g.hits.length + '件';
                    title.appendChild(cnt);
                    box2.appendChild(title);
                }
                var grid = document.createElement('div');
                grid.className = 'cat-grid';
                g.hits.forEach(function (h) { grid.appendChild(cardCell(h, c, '')); });
                box2.appendChild(grid);
            });
        }

        if (near.hits.length) {
            var nb = document.createElement('section');
            nb.id = 'search-near';
            nb.className = 'search-near';
            var nt = document.createElement('p');
            nt.className = 'search-group-title search-near-title';
            nt.textContent = '近いサイズ';
            var nc = document.createElement('span');
            nc.textContent = near.hits.length + '件';
            nt.appendChild(nc);
            nb.appendChild(nt);
            var nn = document.createElement('p');
            nn.className = 'search-near-note';
            nn.textContent = '指定の範囲から少しだけ外れる製品です（前後 5% まで広げた範囲：' +
                Object.keys(near.ranges).map(function (key) { return rangeText(key, near.ranges[key], c); }).join('、') +
                '）。範囲に近いものから並べています。';
            nb.appendChild(nn);
            var ng = document.createElement('div');
            ng.className = 'cat-grid';
            var FIRST = 12;
            near.hits.slice(0, FIRST).forEach(function (h) { ng.appendChild(cardCell(h, c, '')); });
            nb.appendChild(ng);
            if (near.hits.length > FIRST) {
                var moreBtn = document.createElement('button');
                moreBtn.type = 'button';
                moreBtn.className = 'search-near-more';
                moreBtn.textContent = '残りの ' + (near.hits.length - FIRST) + '件を見る';
                moreBtn.addEventListener('click', function () {
                    near.hits.slice(FIRST).forEach(function (h) { ng.appendChild(cardCell(h, c, '')); });
                    if (window.fujiFitNames) window.fujiFitNames(ng);
                    moreBtn.remove();
                });
                nb.appendChild(moreBtn);
            }
            box2.appendChild(nb);
        }

        if (sideMode && headerEl && (!old || old.parentNode !== headerEl)) {
            if (old) old.remove();
            headerEl.appendChild(box2);
        } else if (old) old.replaceWith(box2);
        else {
            var header = document.querySelector('.products-header');
            header.parentNode.insertBefore(box2, header.nextSibling);
        }
        if (window.fujiFitNames) window.fujiFitNames(box2);
        if (focusSort) {
            focusSort = false;
            var s2 = box2.querySelector('.results-sort select');
            if (s2) s2.focus();
        }
    }

    /* ---------- 件数の知らせ（読み上げ用。見える件数は結果の見出しと小分類のボタン） ---------- */

    var status = document.createElement('p');
    status.className = 'visually-hidden';
    status.setAttribute('aria-live', 'polite');
    form.appendChild(status);

    function showCount(c, hits, near) {
        var active = c.q || c.cat || c.grp || Object.keys(c.ranges).length;
        status.textContent = active ? '該当 ' + hits.length + ' 件' + (near.hits.length ? '、近いサイズ ' + near.hits.length + ' 件' : '') : '';
    }

    // 分類・小分類のボタンに、押したときに出る件数（いまのキーワードと寸法の条件のまま）を出す
    function setChipCount(b, n) {
        var span = b.querySelector('.chip-n');
        if (!span) {
            span = document.createElement('span');
            span.className = 'chip-n';
            b.appendChild(span);
        }
        span.textContent = n;
        b.classList.toggle('is-zero', n === 0);
    }
    function countFor(c, grp) {
        // 分類を変えると、その分類に無い寸法の項目（SH など）は外れるので、残る項目の範囲だけで数える
        var fields = fieldsFor(grp, '');
        var ranges = {};
        Object.keys(c.ranges).forEach(function (key) { if (fields[key]) ranges[key] = c.ranges[key]; });
        var c2 = { q: c.q, grp: grp, cat: '', ranges: ranges, fields: fields };
        return search(c2, scopeOf(c2));
    }
    function updateSubCounts(c) {
        form.querySelectorAll('[data-level="grp"] button').forEach(function (b) {
            setChipCount(b, countFor(c, b.dataset.grp).length);
        });
        var step = form.querySelector('.search-step-sub[data-sub="' + c.grp + '"]');
        if (!step) return;
        var hits = countFor(c, c.grp);
        step.querySelectorAll('button').forEach(function (b) {
            setChipCount(b, b.dataset.cat ? hits.filter(function (h) { return h.p.cat === b.dataset.cat; }).length : hits.length);
        });
    }

    /* ---------- 分類のボタン ---------- */

    function setScope(grp, cat) {
        grpInput.value = grp || (cat ? groupOf(cat) : '');
        select.value = cat || '';
        syncChips();
        buildRanges();
    }
    function syncChips() {
        var grp = grpInput.value, cat = select.value;
        form.querySelectorAll('[data-level="grp"] button').forEach(function (b) {
            b.setAttribute('aria-pressed', b.dataset.grp === grp ? 'true' : 'false');
        });
        form.querySelectorAll('.search-step-sub').forEach(function (step) {
            step.hidden = step.dataset.sub !== grp;
            step.querySelectorAll('button').forEach(function (b) {
                b.setAttribute('aria-pressed', b.dataset.cat === cat ? 'true' : 'false');
            });
        });
    }

    /* ---------- 実行 ---------- */

    function toQuery(c) {
        var qs = new URLSearchParams();
        var design = new URLSearchParams(location.search).get('design');   // 公開プレビューの改善案の表示（?design=b）は残す
        if (design) qs.set('design', design);
        if (sideMode) qs.set('layout', 'side');
        if (c.q) qs.set('q', c.q);
        if (c.grp) qs.set('grp', c.grp);
        if (c.cat) qs.set('cat', c.cat);
        Object.keys(c.ranges).forEach(function (key) {
            if (c.ranges[key][0] !== null) qs.set('min_' + key, c.ranges[key][0]);
            if (c.ranges[key][1] !== null) qs.set('max_' + key, c.ranges[key][1]);
        });
        if (sortKey) qs.set('sort', sortKey);
        var s = qs.toString();
        return location.pathname + (s ? '?' + s : '') + location.hash.replace(/^#search-results$/, '');
    }

    var timer = null;
    function schedule(wait) {
        clearTimeout(timer);
        timer = setTimeout(function () { run(false); }, wait || 60);
    }

    function run(scroll) {
        clearTimeout(timer);
        return load().then(function () {
            var c = readForm();
            var scope = scopeOf(c);
            var hits = search(c, scope);
            var near = nearSearch(c, scope, hits);
            updateRanges(c, scope);
            showCount(c, hits, near);
            updateSubCounts(c);
            render(c, hits, near);
            history.replaceState(null, '', toQuery(c));
            var target = document.getElementById('search-results');
            if (scroll && target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }).catch(function () {
            // 索引が読めないとき（PHP のサイトなら）は、今までどおりページを読み直して検索する
            if (scroll && !/\.html$/.test(location.pathname)) {
                form.removeEventListener('submit', onSubmit);
                form.submit();
            }
        });
    }

    function clearAll() {
        qInput.value = '';
        lastQ = '';
        sortKey = '';
        box.querySelectorAll('input[type="number"]').forEach(function (i) { i.value = ''; });
        setScope('', '');
        run(false);
    }

    function onSubmit(e) {
        e.preventDefault();
        lastQ = qInput.value.trim();
        run(true);
    }

    form.addEventListener('submit', onSubmit);
    form.classList.add('has-chips', 'is-live');
    var mainStep = form.querySelector('.search-step:not(.search-step-sub)');
    if (mainStep) mainStep.hidden = false;

    form.querySelectorAll('[data-level="grp"] button').forEach(function (b) {
        b.addEventListener('click', function () { setScope(b.dataset.grp, ''); run(false); });
    });
    form.querySelectorAll('[data-level="cat"] button').forEach(function (b) {
        b.addEventListener('click', function () { setScope(grpInput.value, b.dataset.cat); run(false); });
    });
    select.addEventListener('change', function () { setScope('', select.value); run(false); });
    qInput.addEventListener('input', function () {
        var q = qInput.value.trim();
        if (q === lastQ) return;
        lastQ = q;
        schedule(400);
    });
    // 索引は、検索の欄に触れたときに読み始める（製品一覧を見るだけの人には読ませない）
    form.addEventListener('focusin', function () { load(); });
    if (more) more.addEventListener('toggle', function () { markSide(); if (more.open || index || sideMode) run(false); });

    // URL に条件があれば（?q=…&cat=… など）、欄に戻してから検索する
    var params = new URLSearchParams(location.search);
    params.delete('design');
    params.delete('layout');
    var startGrp = params.get('grp') || '';
    var startCat = params.get('cat') || '';
    if (startCat && !select.querySelector('option[value="' + startCat + '"]')) startCat = '';
    grpInput.value = groups[startGrp] ? startGrp : (startCat ? groupOf(startCat) : '');
    select.value = startCat;
    if (startCat) grpInput.value = groupOf(startCat);
    syncChips();
    buildRanges();
    var anyRange = false;
    params.forEach(function (v, k) {
        var input = /^(min|max)_/.test(k) ? box.querySelector('[name="' + k + '"]') : null;
        if (input) { input.value = v; anyRange = true; }
    });
    sortKey = params.get('sort') || '';
    if (params.get('q') !== null) { qInput.value = params.get('q'); lastQ = qInput.value.trim(); }
    if (more && (anyRange || grpInput.value || select.value)) more.open = true;
    // 見本（?layout=side）では、PC で開いたらすぐ左に絞り込みを出す（押さなくても見えるように）
    if (more && sideMode && window.matchMedia('(min-width: 900px)').matches) more.open = true;
    markSide();
    if (params.toString()) run(false);
})();
