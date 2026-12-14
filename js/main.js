/* ============================================================
   FUJI co.,LTD. — 公開ページ用スクリプト
   ------------------------------------------------------------
   外部ライブラリは使わない。各機能は対象の要素が無いページでは
   何もしないようにしてある。
   ============================================================ */
(function () {
    'use strict';

    var ready = function (fn) {
        if (document.readyState !== 'loading') {
            fn();
        } else {
            document.addEventListener('DOMContentLoaded', fn);
        }
    };

    /* --------------------------------------------------------
       ヘッダー（スマートフォンのメニュー）
    -------------------------------------------------------- */
    function initNav() {
        var toggle = document.getElementById('navToggle');
        var drawer = document.getElementById('navDrawer');
        if (!toggle || !drawer) return;

        toggle.addEventListener('click', function () {
            var open = drawer.hasAttribute('hidden');
            if (open) {
                drawer.removeAttribute('hidden');
            } else {
                drawer.setAttribute('hidden', '');
            }
            toggle.classList.toggle('is-open', open);
            toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
    }

    /* --------------------------------------------------------
       ヘッダー「製品」のメニュー・TOPページのカード
       #cat-xxx は大分類の行1つ、#grp-xxx はくくり（Chair など）に入る大分類の行を全部開く。
       製品一覧にいるときに押すと、ページは読み直されず # だけ変わるので、
       行を開いてから移動し、メニュー（スマートフォンは引き出し）を閉じる
    -------------------------------------------------------- */
    function catBlocksFor(hash) {
        if (hash.indexOf('#grp-') === 0) {
            return Array.prototype.slice.call(
                document.querySelectorAll('.cat-block[data-group="' + hash.slice(5) + '"]'));
        }
        var block = hash.indexOf('#cat-') === 0 ? document.getElementById(hash.slice(1)) : null;
        return block && block.classList.contains('cat-block') ? [block] : [];
    }

    // 「製品」メニューの写真は、ヘッダーにカーソルかフォーカスが来たときに読む。
    // 隠れたパネルは loading="lazy" でも読まれてしまい、全ページで余分な通信になっていた
    function initNavMegaImages() {
        var nav = document.querySelector('.site-nav');
        if (!nav || !nav.querySelector('img[data-mega-src]')) return;
        var load = function () {
            nav.removeEventListener('pointerover', load);
            nav.removeEventListener('focusin', load);
            nav.querySelectorAll('img[data-mega-src]').forEach(function (img) {
                img.src = img.getAttribute('data-mega-src');
                img.removeAttribute('data-mega-src');
            });
        };
        nav.addEventListener('pointerover', load);
        nav.addEventListener('focusin', load);
    }

    function initNavCategoryLinks() {
        var mega   = document.querySelector('.nav-has-mega');
        var toggle = document.getElementById('navToggle');
        var drawer = document.getElementById('navDrawer');
        document.addEventListener('click', function (e) {
            var link = e.target.closest('a[href*="#cat-"], a[href*="#grp-"]');
            if (!link) return;
            var url = new URL(link.href, window.location.href);
            if (url.pathname !== window.location.pathname) return;
            var blocks = catBlocksFor(url.hash);
            if (!blocks.length) return;
            e.preventDefault();
            blocks.forEach(function (block) {
                if (block.classList.contains('expanded')) return;
                var row = block.querySelector(':scope > .cat-title-row');
                if (row) row.click();
            });
            history.replaceState(null, '', url.hash);
            blocks[0].scrollIntoView({ behavior: 'smooth', block: 'start' });
            if (mega && mega.contains(link)) {
                mega.classList.add('is-closed');
                link.blur();
                mega.addEventListener('mouseleave', function reopen() {
                    mega.classList.remove('is-closed');
                    mega.removeEventListener('mouseleave', reopen);
                });
            }
            if (drawer && toggle && !drawer.hasAttribute('hidden')) toggle.click();
        });
        // ほかのページから #grp-xxx 付きで来たとき：その id の要素は無いのでブラウザは動かない。
        // #cat-xxx も、ブラウザの移動は行が開く前・写真が並ぶ前の位置になることがあるので同じように扱う。
        // 読み込みが終わってから（行が開き、ブラウザがスクロール位置を戻したあと）先頭の行まで移動する
        if (/^#(grp|cat)-/.test(window.location.hash)) {
            var goToGroup = function () {
                var blocks = catBlocksFor(window.location.hash);
                if (blocks.length) blocks[0].scrollIntoView({ block: 'start', behavior: 'instant' });
            };
            if (document.readyState === 'complete') {
                window.setTimeout(goToGroup, 0);
            } else {
                window.addEventListener('load', function () { window.setTimeout(goToGroup, 0); });
            }
        }
    }

    /* --------------------------------------------------------
       商品一覧：カテゴリ行の開閉と横スクロール

       ・閉じている時 … 横スクロールのプレビュー行（.cat-scroll-area）
       ・開いている時 … 小分類ごとのグリッド（.cat-grid-wrap）
       見切れている行にカーソルを乗せて 2 秒経つと自動で右へ流れ、
       カーソルが外れると先頭へ戻る（仕様書 第1部2-2）。
       ドラッグでの手動スクロールにも対応し、ドラッグと判定した場合は
       開閉トグルも商品リンクへの遷移も発生させない。
    -------------------------------------------------------- */
    var AUTO_SCROLL_DELAY = 2000;   // カーソルを乗せてから自動スクロール開始まで(ms)
    var AUTO_SCROLL_SPEED = 0.7;    // 1フレームあたりの移動量(px)

    function initCategoryBlocks() {
        document.querySelectorAll('.cat-block').forEach(function (block) {
            var titleRow   = block.querySelector(':scope > .cat-title-row');
            var scrollArea = block.querySelector(':scope > .cat-scroll-area');
            var inner      = scrollArea ? scrollArea.querySelector(':scope > .cat-scroll-inner') : null;

            function toggle() {
                var expanded = block.classList.toggle('expanded');
                if (titleRow) titleRow.setAttribute('aria-expanded', expanded ? 'true' : 'false');
                if (expanded) fitNamesWithin(block);
            }

            if (titleRow) {
                titleRow.addEventListener('click', toggle);
                titleRow.addEventListener('keydown', function (e) {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggle();
                    }
                });
            }
            if (!scrollArea || !inner) return;

            var hoverTimer = null, rafId = null;
            var isHovering = false, isDragging = false, dragMoved = false;
            var dragStartX = 0, dragStartLeft = 0;

            function stopAuto() {
                if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
            }
            function startAuto() {
                stopAuto();
                (function step() {
                    var max = inner.scrollWidth - inner.clientWidth;
                    if (max <= 0) { rafId = null; return; }
                    inner.scrollLeft = Math.min(inner.scrollLeft + AUTO_SCROLL_SPEED, max);
                    rafId = inner.scrollLeft < max ? requestAnimationFrame(step) : null;
                })();
            }
            function armTimer() {
                window.clearTimeout(hoverTimer);
                hoverTimer = window.setTimeout(startAuto, AUTO_SCROLL_DELAY);
            }
            function resetScroll() {
                stopAuto();
                if (inner.scrollLeft !== 0) inner.scrollTo({ left: 0, behavior: 'smooth' });
            }

            scrollArea.addEventListener('mouseenter', function () {
                isHovering = true;
                if (!isDragging) armTimer();
            });
            scrollArea.addEventListener('mouseleave', function () {
                isHovering = false;
                window.clearTimeout(hoverTimer);
                if (!isDragging) resetScroll();
            });

            inner.addEventListener('mousedown', function (e) {
                isDragging = true; dragMoved = false;
                dragStartX = e.pageX; dragStartLeft = inner.scrollLeft;
                window.clearTimeout(hoverTimer);
                stopAuto();
                inner.classList.add('is-dragging');
            });
            inner.addEventListener('dragstart', function (e) { e.preventDefault(); });

            window.addEventListener('mousemove', function (e) {
                if (!isDragging) return;
                var dx = e.pageX - dragStartX;
                if (Math.abs(dx) > 4) dragMoved = true;
                inner.scrollLeft = dragStartLeft - dx;
            });
            window.addEventListener('mouseup', function () {
                if (!isDragging) return;
                isDragging = false;
                inner.classList.remove('is-dragging');
                if (isHovering) { armTimer(); } else { resetScroll(); }
            });

            // TOPページ・ヘッダーから #cat-xxx 付きで来たときはその行だけ、#grp-xxx ならくくりに入る行を開いておく
            if (window.location.hash && (window.location.hash.slice(1) === block.id
                    || window.location.hash === '#grp-' + block.getAttribute('data-group'))) {
                block.classList.add('expanded');
                if (titleRow) titleRow.setAttribute('aria-expanded', 'true');
            }

            // 余白のクリックで開閉。商品リンク自体は素通りさせる。
            scrollArea.addEventListener('click', function (e) {
                if (dragMoved) {
                    e.preventDefault();
                    e.stopPropagation();
                    dragMoved = false;
                    return;
                }
                if (e.target.closest('.scroll-item')) return;
                toggle();
            });
        });
    }

    /* --------------------------------------------------------
       商品名の自動長体（横方向の圧縮表示）

       商品名タグ（.product-name-sm／.scroll-label）が見切れる場合だけ、
       内側の span に scaleX をかけて縮める。100%→90%→80% の
       10%刻みで収まる最大の段階を採用する（仕様書 第1部2-3 の改善要望）。
       80%でも収まらない長い名前は、縮めずに「・」や空白の後ろで2行に折り返す。
       2行でも収まらなければ、2行目の末尾を「…」にする。
       （以前は60%まで縮めていたが、横につぶれて見栄えが悪いとの指摘 2026-10-28）
       ※ scaleX をかける要素と幅を固定して切り取る要素は必ず分ける。
         同じ要素に両方かけると、縮小前の幅で先に切られてしまう。
    -------------------------------------------------------- */
    var NAME_FIT_STEPS = [0.9, 0.8];

    // 折り返してよい位置（「・」・空白・ハイフンの後ろ）に <wbr> を入れた HTML
    function nameWithBreaks(text) {
        var div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML.replace(/([・\s　\-\/])/g, '$1<wbr>');
    }

    function fitName(el) {
        var inner = el.querySelector(':scope > .name-fit-inner');
        if (!inner) {
            inner = document.createElement('span');
            inner.className = 'name-fit-inner';
            while (el.firstChild) inner.appendChild(el.firstChild);
            el.appendChild(inner);
        }
        if (!inner.dataset.full) {
            inner.dataset.full = inner.textContent;
        }
        inner.textContent = inner.dataset.full;
        inner.style.transform = 'none';
        inner.style.marginLeft = '0px';
        el.classList.remove('is-wrapped');
        el.removeAttribute('title');

        var boxWidth = el.clientWidth;
        if (!boxWidth) return;

        var contentWidth = inner.scrollWidth;
        var scale = 1;

        if (contentWidth > boxWidth) {
            var ratio = boxWidth / contentWidth;
            if (ratio < NAME_FIT_STEPS[NAME_FIT_STEPS.length - 1]) {
                // 2行に折り返す（中央寄せは CSS の text-align で。scaleX を使わないのでずれない）
                el.classList.add('is-wrapped');
                inner.innerHTML = nameWithBreaks(inner.dataset.full);
                var maxHeight = parseFloat(getComputedStyle(el).lineHeight) * 2 + 1;
                inner.style.wordBreak = '';
                if (inner.offsetHeight > maxHeight) {
                    // 区切りの位置だけでは3行になるときは、語の途中でも折り返す
                    inner.style.wordBreak = 'normal';
                }
                if (inner.offsetHeight > maxHeight) {
                    var text = inner.dataset.full;
                    while (text.length > 1 && inner.offsetHeight > maxHeight) {
                        text = text.slice(0, -1);
                        inner.innerHTML = nameWithBreaks(text) + '…';
                    }
                    el.title = inner.dataset.full;
                }
                return;
            }
            for (var i = 0; i < NAME_FIT_STEPS.length; i++) {
                if (NAME_FIT_STEPS[i] <= ratio) { scale = NAME_FIT_STEPS[i]; break; }
            }
            inner.style.transformOrigin = 'left center';
            inner.style.transform = 'scaleX(' + scale + ')';
        }

        // 中央寄せは text-align に頼らず計算する（scaleX と併用すると左へずれるため）
        var visibleWidth = contentWidth * scale;
        inner.style.marginLeft = Math.max(0, Math.round((boxWidth - visibleWidth) / 2)) + 'px';
    }

    function fitNamesWithin(container) {
        container.querySelectorAll('.product-name-sm, .scroll-label').forEach(fitName);
    }
    // 公開プレビューの検索（tools/static/static-search.js）が、あとから足した商品カードの名前にも使う
    window.fujiFitNames = fitNamesWithin;

    function initNameFit() {
        if (!document.querySelector('.product-name-sm, .scroll-label')) return;

        if ('ResizeObserver' in window) {
            var observer = new ResizeObserver(function (entries) {
                entries.forEach(function (entry) { fitNamesWithin(entry.target); });
            });
            document.querySelectorAll('.product-card, .scroll-item').forEach(function (card) {
                observer.observe(card);
            });
        } else {
            var timer = null;
            window.addEventListener('resize', function () {
                window.clearTimeout(timer);
                timer = window.setTimeout(function () { fitNamesWithin(document); }, 150);
            });
        }

        window.addEventListener('load', function () { fitNamesWithin(document); });
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(function () { fitNamesWithin(document); });
        }
    }

    /* --------------------------------------------------------
       お知らせモーダル
       data-body が空の項目は、リンクがあればそちらへ遷移する。
    -------------------------------------------------------- */
    function initNewsModal() {
        var bg = document.getElementById('newsModalBg');
        if (!bg) return;

        var elDate  = document.getElementById('newsModalDate');
        var elTag   = document.getElementById('newsModalTag');
        var elTitle = document.getElementById('newsModalTitle');
        var elBody  = document.getElementById('newsModalBody');
        var elLink  = document.getElementById('newsModalLink');
        var elClose = document.getElementById('newsModalClose');

        function close() { bg.classList.remove('open'); }

        function open(item) {
            var body = item.dataset.body || '';
            var link = item.dataset.link || '';
            if (!body) {
                if (link) window.open(link, '_blank', 'noopener');
                return;
            }
            elDate.textContent  = item.dataset.date || '';
            elTag.textContent   = item.dataset.tag || '';
            elTitle.textContent = item.dataset.title || '';
            elBody.textContent  = body;
            if (link) {
                elLink.href = link;
                elLink.removeAttribute('hidden');
            } else {
                elLink.setAttribute('hidden', '');
            }
            bg.classList.add('open');
        }

        document.querySelectorAll('.hero-news-item, .about-news-item').forEach(function (item) {
            item.addEventListener('click', function () { open(item); });
            item.addEventListener('keydown', function (e) {
                if (e.key === 'Enter') open(item);
            });
        });

        elClose.addEventListener('click', close);
        bg.addEventListener('click', function (e) { if (e.target === bg) close(); });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') close();
        });
    }

    /* --------------------------------------------------------
       商品詳細：メイン画像の切替とサブ画像の送り
       サブ画像が6枚以上あるときだけ ◀▶ を出し、10秒放置でも送る。
    -------------------------------------------------------- */
    var THUMB_STEP = 5;
    var IDLE_MS = 10000;

    function initGallery() {
        var main = document.getElementById('pdMainImg');
        if (!main) return;

        var mainImg = main.querySelector('img');
        var thumbs = Array.prototype.slice.call(document.querySelectorAll('.pd-gallery-thumb'));

        thumbs.forEach(function (thumb, index) {
            // サブ画像の枠はサムネイル（480px）を出している。大きい画像は、触れそうになった時点で先に読んでおく
            var preload = function () {
                if (thumb.dataset.full && !thumb.dataset.preloaded) {
                    thumb.dataset.preloaded = '1';
                    new Image().src = thumb.dataset.full;
                }
            };
            thumb.addEventListener('pointerenter', preload);
            thumb.addEventListener('focus', preload);
            thumb.addEventListener('touchstart', preload, { passive: true });
            thumb.addEventListener('click', function () {
                thumbs.forEach(function (t) { t.classList.remove('active'); });
                thumb.classList.add('active');
                if (mainImg && thumb.dataset.full) {
                    mainImg.src = thumb.dataset.full;
                    mainImg.alt = thumb.dataset.alt || mainImg.alt;
                }
                // 写真の注釈の札も、押した写真のものに替える（無ければ隠す）
                var tag = document.getElementById('pdImgTag');
                if (tag) {
                    tag.textContent = thumb.dataset.note || '';
                    tag.hidden = !thumb.dataset.note;
                }
                // 2枚目以降は撮影が異なり寸法線の座標が合わないため、マーカーは隠す
                window.pdMainImgIsTop = index === 0;
                updateSizeMarkers();
            });
        });

        initScroller(document.querySelector('.pd-gallery-thumbs-wrap'), '.pd-gallery-thumbs', THUMB_STEP, 80);
    }

    /**
     * 横スクロール領域に ◀▶ と放置送りを付ける共通処理。
     * @param {Element} wrap    ボタンを含む外枠
     * @param {string}  sel     スクロールする要素のセレクタ
     * @param {number}  step    1回で送る件数
     * @param {number}  itemW   1件あたりの幅(px)
     */
    function initScroller(wrap, sel, step, itemW) {
        if (!wrap) return;
        var scroller = wrap.querySelector(sel);
        var prev = wrap.querySelector('.pd-scroll-btn--prev');
        var next = wrap.querySelector('.pd-scroll-btn--next');
        if (!scroller) return;

        // 1枚ぶんの幅は実際の大きさから取る（CSS でサムネイルの大きさを変えても送り幅がずれないように）
        function amount() {
            var first = scroller.firstElementChild;
            var gap = parseFloat(getComputedStyle(scroller).columnGap) || 0;
            return (first ? first.offsetWidth + gap : itemW) * step;
        }
        function max() { return scroller.scrollWidth - scroller.clientWidth; }

        if (prev) prev.addEventListener('click', function () {
            scroller.scrollBy({ left: -amount(), behavior: 'smooth' });
            restartIdle();
        });
        if (next) next.addEventListener('click', function () {
            scroller.scrollBy({ left: amount(), behavior: 'smooth' });
            restartIdle();
        });

        var idleTimer = null;
        function tick() {
            if (max() <= 0) return;
            var left = scroller.scrollLeft + amount();
            scroller.scrollTo({ left: left > max() ? 0 : left, behavior: 'smooth' });
        }
        function restartIdle() {
            window.clearInterval(idleTimer);
            idleTimer = window.setInterval(tick, IDLE_MS);
        }
        scroller.addEventListener('mouseenter', function () { window.clearInterval(idleTimer); });
        scroller.addEventListener('mouseleave', restartIdle);
        restartIdle();
    }

    /* --------------------------------------------------------
       商品詳細：ラインナップの「詳しく見る」と寸法線
    -------------------------------------------------------- */
    window.pdMainImgIsTop = true;
    var sizeDetailExpanded = false;

    function updateSizeMarkers() {
        var main = document.getElementById('pdMainImg');
        if (!main) return;
        main.classList.toggle('pd-show-size-markers', sizeDetailExpanded && window.pdMainImgIsTop);
    }

    function initLineupToggle() {
        var btn = document.getElementById('pdSizeToggle');
        var wrap = document.getElementById('pdSizeTableWrap');
        if (!btn || !wrap) return;

        btn.addEventListener('click', function () {
            sizeDetailExpanded = wrap.classList.toggle('pd-size-table-expanded');
            btn.textContent = sizeDetailExpanded ? '閉じる' : '詳しく見る';
            btn.setAttribute('aria-expanded', sizeDetailExpanded ? 'true' : 'false');
            updateSizeMarkers();
        });
    }

    /* --------------------------------------------------------
       商品詳細：タブ（関連商品）
    -------------------------------------------------------- */
    function initTabs() {
        var bar = document.querySelector('.pd-tab-bar');
        if (!bar) return;
        bar.querySelectorAll('.pd-tab').forEach(function (tab) {
            tab.addEventListener('click', function () {
                bar.querySelectorAll('.pd-tab').forEach(function (t) { t.classList.remove('active'); });
                document.querySelectorAll('.pd-tab-panel').forEach(function (p) { p.classList.remove('active'); });
                tab.classList.add('active');
                var panel = document.getElementById(tab.dataset.panel);
                if (panel) panel.classList.add('active');
            });
        });
    }

    /* --------------------------------------------------------
       商品詳細：バリエーションの拡大表示（ページ遷移しない）
    -------------------------------------------------------- */
    var openLightbox = function () {};

    function initLightbox() {
        var box = document.getElementById('pdLightbox');
        if (!box) return;

        var img    = document.getElementById('pdLightboxImg');
        var swatch = document.getElementById('pdLightboxSwatch');
        var label  = document.getElementById('pdLightboxLabel');

        // バリエーションのアプリ版（initPicker）からも使う
        openLightbox = function (src, color, text) {
            if (src) {
                img.src = src;
                img.alt = text || '';
                img.removeAttribute('hidden');
                swatch.setAttribute('hidden', '');
            } else {
                img.setAttribute('hidden', '');
                swatch.style.background = color || 'var(--fog)';
                swatch.removeAttribute('hidden');
            }
            label.textContent = text || '';
            box.classList.add('is-open');
            box.setAttribute('aria-hidden', 'false');
        };

        document.querySelectorAll('.pd-lightbox-trigger').forEach(function (btn) {
            btn.addEventListener('click', function () {
                openLightbox(btn.dataset.img || '', btn.dataset.color, btn.dataset.label);
            });
        });

        function close() {
            box.classList.remove('is-open');
            box.setAttribute('aria-hidden', 'true');
        }
        box.querySelectorAll('[data-close]').forEach(function (el) {
            el.addEventListener('click', close);
        });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') close();
        });
    }

    /* --------------------------------------------------------
       商品詳細：バリエーションの項目の「？ 詳細」
       components/variation-help.php のボタンの data-help-* を、小窓（#pdHelp）に流し込んで開く。
       天幕カラーなど生地ページのある項目に連動している項目（data-help-links）は、
       アプリ型で連動元（天幕種類）を選んでいれば、その生地ページへそのまま飛ぶ
    -------------------------------------------------------- */
    function initVariationHelp() {
        var box = document.getElementById('pdHelp');
        if (!box) return;
        var title  = document.getElementById('pdHelpTitle');
        var text   = document.getElementById('pdHelpText');
        var images = document.getElementById('pdHelpImages');
        var linkBox = document.getElementById('pdHelpLinks');
        var opener = null;

        function parse(json) {
            try { return JSON.parse(json || '[]') || []; } catch (e) { return []; }
        }

        // マウスホイール・ドラッグ・ピンチでスムーズに拡大縮小・移動（2026-11-20 改修）
        function makeZoomable(fig, img, controls) {
            var state = { scale: 1, x: 0, y: 0, minScale: 1, maxScale: 4 };
            var isDragging = false;
            var dragStartX = 0, dragStartY = 0;
            var startX = 0, startY = 0;
            var hasMoved = false;
            var touchPinch = null; // { dist, scale, cx, cy }

            function clampBounds() {
                var cw = fig.clientWidth || 1;
                var ch = fig.clientHeight || 1;
                var iw = (img.offsetWidth || 1) * state.scale;
                var ih = (img.offsetHeight || 1) * state.scale;
                var maxX = Math.max(0, (iw - cw) / 2);
                var maxY = Math.max(0, (ih - ch) / 2);
                state.x = Math.min(maxX, Math.max(-maxX, state.x));
                state.y = Math.min(maxY, Math.max(-maxY, state.y));
            }

            function applyTransform(animate) {
                img.style.transition = animate ? 'transform 0.18s cubic-bezier(0.2, 0, 0, 1)' : 'none';
                if (state.scale <= 1.01) {
                    state.scale = 1;
                    state.x = 0;
                    state.y = 0;
                    img.style.transform = '';
                    fig.classList.remove('is-zoomed');
                } else {
                    img.style.transform = 'translate3d(' + Math.round(state.x) + 'px, ' + Math.round(state.y) + 'px, 0) scale(' + state.scale.toFixed(3) + ')';
                    fig.classList.add('is-zoomed');
                }
            }

            function zoomAt(nextScale, clientX, clientY, animate) {
                nextScale = Math.max(state.minScale, Math.min(state.maxScale, nextScale));
                if (nextScale <= 1.02) {
                    state.scale = 1;
                    state.x = 0;
                    state.y = 0;
                    applyTransform(animate);
                    return;
                }
                var rect = fig.getBoundingClientRect();
                var cx = (typeof clientX === 'number' ? clientX : (rect.left + rect.width / 2)) - rect.left - rect.width / 2;
                var cy = (typeof clientY === 'number' ? clientY : (rect.top + rect.height / 2)) - rect.top - rect.height / 2;
                var px = (cx - state.x) / state.scale;
                var py = (cy - state.y) / state.scale;
                state.scale = nextScale;
                state.x = cx - px * nextScale;
                state.y = cy - py * nextScale;
                clampBounds();
                applyTransform(animate);
            }

            // マウスホイールで任意の拡大縮小
            fig.addEventListener('wheel', function (e) {
                e.preventDefault();
                var factor = e.deltaY < 0 ? 1.18 : 0.85;
                zoomAt(state.scale * factor, e.clientX, e.clientY, false);
            }, { passive: false });

            // ドラッグ移動 & クリックでの拡大/リセット
            fig.addEventListener('mousedown', function (e) {
                if (e.button !== 0) return;
                isDragging = true;
                hasMoved = false;
                dragStartX = e.clientX;
                dragStartY = e.clientY;
                startX = state.x;
                startY = state.y;
            });

            window.addEventListener('mousemove', function (e) {
                if (!isDragging) return;
                var dx = e.clientX - dragStartX;
                var dy = e.clientY - dragStartY;
                if (!hasMoved && Math.abs(dx) + Math.abs(dy) > 4) {
                    hasMoved = true;
                    if (state.scale > 1) fig.classList.add('is-dragging');
                }
                if (hasMoved && state.scale > 1) {
                    state.x = startX + dx;
                    state.y = startY + dy;
                    clampBounds();
                    applyTransform(false);
                }
            });

            window.addEventListener('mouseup', function () {
                if (!isDragging) return;
                isDragging = false;
                fig.classList.remove('is-dragging');
            });

            fig.addEventListener('click', function (e) {
                if (hasMoved) { hasMoved = false; return; }
                if (state.scale > 1.05) {
                    zoomAt(1, e.clientX, e.clientY, true);
                } else {
                    zoomAt(2.0, e.clientX, e.clientY, true);
                }
            });

            // スマホ：タッチ操作（ピンチズーム・ドラッグ）
            fig.addEventListener('touchstart', function (e) {
                if (e.touches.length === 2) {
                    var t1 = e.touches[0], t2 = e.touches[1];
                    touchPinch = {
                        dist: Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY),
                        scale: state.scale,
                        cx: (t1.clientX + t2.clientX) / 2,
                        cy: (t1.clientY + t2.clientY) / 2
                    };
                } else if (e.touches.length === 1) {
                    touchPinch = null;
                    isDragging = true;
                    hasMoved = false;
                    dragStartX = e.touches[0].clientX;
                    dragStartY = e.touches[0].clientY;
                    startX = state.x;
                    startY = state.y;
                }
            }, { passive: true });

            fig.addEventListener('touchmove', function (e) {
                if (e.touches.length === 2 && touchPinch) {
                    e.preventDefault();
                    var t1 = e.touches[0], t2 = e.touches[1];
                    var dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
                    var factor = dist / Math.max(1, touchPinch.dist);
                    zoomAt(touchPinch.scale * factor, touchPinch.cx, touchPinch.cy, false);
                } else if (e.touches.length === 1 && isDragging && state.scale > 1) {
                    var dx = e.touches[0].clientX - dragStartX;
                    var dy = e.touches[0].clientY - dragStartY;
                    if (Math.abs(dx) + Math.abs(dy) > 4) {
                        e.preventDefault();
                        hasMoved = true;
                        state.x = startX + dx;
                        state.y = startY + dy;
                        clampBounds();
                        applyTransform(false);
                    }
                }
            }, { passive: false });

            fig.addEventListener('touchend', function (e) {
                if (e.touches.length < 2) touchPinch = null;
                if (e.touches.length === 0) {
                    isDragging = false;
                    clampBounds();
                    applyTransform(true);
                }
            });

            // コントロールボタン連携
            if (controls) {
                controls.btnIn.addEventListener('click', function (e) {
                    e.stopPropagation();
                    zoomAt(state.scale * 1.35, null, null, true);
                });
                controls.btnOut.addEventListener('click', function (e) {
                    e.stopPropagation();
                    zoomAt(state.scale * 0.74, null, null, true);
                });
                controls.btnReset.addEventListener('click', function (e) {
                    e.stopPropagation();
                    zoomAt(1, null, null, true);
                });
            }
        }

        // アプリ型で、連動元の段で選んでいる値の生地ページ
        function selectedFabricPage(btn) {
            var picker = btn.closest('#pdPicker');
            if (!picker || !btn.dataset.helpWatch) return '';
            var step = picker.querySelector('.pva-step[data-group="' + btn.dataset.helpWatch + '"]');
            var sel = step ? step.querySelector('.pva-opt[aria-pressed="true"]') : null;
            return sel && sel.dataset.href ? sel.dataset.href : '';
        }

        function open(btn) {
            opener = btn;
            var links = parse(btn.dataset.helpLinks);
            var list = linkBox.querySelector('ul');
            list.innerHTML = '';
            links.forEach(function (link) {
                var li = document.createElement('li');
                var a = document.createElement('a');
                a.href = link.href;
                a.target = '_blank';
                a.rel = 'noopener';
                a.textContent = link.label + ' →';
                li.appendChild(a);
                list.appendChild(li);
            });
            linkBox.hidden = !links.length;
            title.textContent = btn.dataset.helpTitle || '';
            text.textContent = btn.dataset.helpText || '';
            text.hidden = !btn.dataset.helpText;
            images.innerHTML = '';
            var helpImages = parse(btn.dataset.helpImages);
            if (helpImages.length) {
                var toolbar = document.createElement('div');
                toolbar.className = 'pd-help-toolbar';
                var hint = document.createElement('p');
                hint.className = 'pd-help-zoom-hint';
                hint.textContent = 'ホイールやピンチで拡大縮小（ドラッグで移動、クリックで切替）';
                toolbar.appendChild(hint);

                var ctrlWrap = document.createElement('div');
                ctrlWrap.className = 'pd-help-zoom-controls';
                var btnIn = document.createElement('button');
                btnIn.type = 'button';
                btnIn.className = 'pd-help-zoom-btn';
                btnIn.title = '拡大';
                btnIn.textContent = '＋';
                var btnOut = document.createElement('button');
                btnOut.type = 'button';
                btnOut.className = 'pd-help-zoom-btn';
                btnOut.title = '縮小';
                btnOut.textContent = '－';
                var btnReset = document.createElement('button');
                btnReset.type = 'button';
                btnReset.className = 'pd-help-zoom-btn is-reset';
                btnReset.title = '等倍に戻す';
                btnReset.textContent = 'リセット';
                ctrlWrap.appendChild(btnOut);
                ctrlWrap.appendChild(btnIn);
                ctrlWrap.appendChild(btnReset);
                toolbar.appendChild(ctrlWrap);
                images.appendChild(toolbar);

                var controls = { btnIn: btnIn, btnOut: btnOut, btnReset: btnReset };
            }
            helpImages.forEach(function (item) {
                var fig = document.createElement('figure');
                var wrap = document.createElement('div');
                wrap.className = 'pd-help-img-wrap';
                var img = document.createElement('img');
                img.src = item.src;
                img.alt = item.caption || '';
                wrap.appendChild(img);
                fig.appendChild(wrap);
                makeZoomable(wrap, img, controls);
                if (item.caption) {
                    var cap = document.createElement('figcaption');
                    cap.textContent = item.caption;
                    fig.appendChild(cap);
                }
                images.appendChild(fig);
            });
            box.classList.add('is-open');
            box.setAttribute('aria-hidden', 'false');
            box.querySelector('.pd-lightbox-close').focus();
        }
        function close() {
            if (!box.classList.contains('is-open')) return;
            box.classList.remove('is-open');
            box.setAttribute('aria-hidden', 'true');
            if (opener) opener.focus();
        }

        document.querySelectorAll('.pd-help-btn').forEach(function (btn) {
            btn.addEventListener('click', function (e) {
                e.stopPropagation();
                // 生地ページは別タブで開く（商品ページで選んだ内容を残すため。先方の要望）
                var page = btn.dataset.helpDirect || selectedFabricPage(btn);
                if (page) {
                    window.open(page, '_blank', 'noopener');
                    return;
                }
                open(btn);
            });
        });
        box.querySelectorAll('[data-close]').forEach(function (el) {
            el.addEventListener('click', close);
        });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') close();
        });
    }

    /* --------------------------------------------------------
       商品詳細：バリエーションのアプリ版（A案(2)）
       components/variation-picker.php の動き。先方の商品データ入力アプリのプレビューと同じ規則にしている。
         ・見出しの切り替えで A案(1)（一覧）と行き来する。選んだ方は覚えておく
         ・タップで選ぶ（もう一度タップで外す）。写真があれば左のメイン画像を差し替える
         ・連動：段の data-react が grey なら合わない値を灰色に、filter なら隠す（合う値が無ければ段ごと隠す）。
           合うかどうかは、data-watch の段で選んだ値の data-tags と、自分の値の data-tags が1つでも一致するか
         ・ある段の選択を変えたら、その段を見張っている段の選択を外す（さらにその先も）
         ・段の番号（①②…）は見えている段だけで振り直す
         ・ダブルクリックで拡大。生地ページに当たる項目は生地ページへ
    -------------------------------------------------------- */
    var PICKER_KEY = 'fuji.variationMode';
    var CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫'];

    function initPicker() {
        var picker = document.getElementById('pdPicker');
        var list = document.getElementById('pdVariationWrap');
        var switcher = document.querySelector('.pva-switch');
        if (!picker) return;
        // A案(2) に統合したページ（切り替えも一覧も無い）では、アプリ型をそのまま出す
        if (!list || !switcher) picker.hidden = false;

        var main = document.getElementById('pdMainImg');
        var mainImg = main ? main.querySelector('img') : null;
        var original = mainImg ? { src: mainImg.src, alt: mainImg.alt } : null;
        var summary = document.getElementById('pdPickerSummary');
        var summaryDefault = summary ? summary.textContent : '';
        var steps = Array.prototype.slice.call(picker.querySelectorAll('.pva-step'));
        var byId = {};
        steps.forEach(function (s) { byId[s.dataset.group] = s; });
        var shownBy = null; // いま左に出している写真の持ち主（.pva-opt）
        // 選んだ値の写真で左のメイン画像を差し替えるか（#pdPicker の data-swap-image。いまは先方の要望で止めている）
        var swapMain = picker.dataset.swapImage === '1';
        // 管理画面でサブ画像を紐づけた値（data-photo）は、swapMain と関係なく押すとその写真に替わる（宿題① 2026-12-11）
        function photoOf(o) { return o.dataset.photo || (swapMain ? o.dataset.img : ''); }
        var hasPhotos = !!picker.querySelector('.pva-opt[data-photo]');
        // 「この製品について問い合わせる」リンクに選択中のバリエーションを引き継ぐ
        var cta = document.querySelector('.pd-cta');
        var ctaBaseHref = cta ? cta.getAttribute('href') : '';

        function updateInquiryLink() {
            if (!cta || !ctaBaseHref) return;
            var chosen = [];
            steps.forEach(function (s) {
                if (s.hidden) return;
                var sel = selected(s);
                if (!sel) return;
                var gName = (s.dataset.groupName || '').trim();
                var vLabel = (sel.dataset.label || '').trim();
                if (!vLabel) return;
                chosen.push(gName ? gName + '：' + vLabel : vLabel);
            });
            if (!chosen.length) {
                cta.setAttribute('href', ctaBaseHref);
                return;
            }
            var parts = ctaBaseHref.split('?');
            var params = new URLSearchParams(parts[1] || '');
            var baseItem = params.get('item') || '';
            var nextItem = baseItem ? baseItem + '（' + chosen.join('／') + '）' : chosen.join('／');
            params.set('item', nextItem);
            cta.setAttribute('href', parts[0] + '?' + params.toString());
        }

        function tagsOf(opt) {
            try { return JSON.parse(opt.dataset.tags || '[]'); } catch (e) { return []; }
        }
        function selected(step) { return step ? step.querySelector('.pva-opt[aria-pressed="true"]') : null; }
        function opts(step) { return Array.prototype.slice.call(step.querySelectorAll('.pva-opt')); }

        function setMode(mode) {
            var app = mode === '2';
            picker.hidden = !app;
            list.hidden = app;
            switcher.querySelectorAll('button').forEach(function (b) {
                b.setAttribute('aria-pressed', b.dataset.mode === mode ? 'true' : 'false');
            });
            if (!app) restoreMain();
            try { localStorage.setItem(PICKER_KEY, mode); } catch (e) {}
        }
        if (list && switcher) {
            switcher.querySelectorAll('button').forEach(function (b) {
                b.addEventListener('click', function () { setMode(b.dataset.mode); });
            });
            try { if (localStorage.getItem(PICKER_KEY) === '2') setMode('2'); } catch (e) {}
        }

        function showOnMain(opt) {
            var src = photoOf(opt);
            if (!mainImg || !src) return;
            mainImg.src = src;
            mainImg.alt = opt.dataset.label || '';
            main.classList.add('pva-variant');
            shownBy = opt;
            // 寸法線は1枚目の写真に合わせた座標なので、差し替え中は隠す
            window.pdMainImgIsTop = false;
            updateSizeMarkers();
        }
        function restoreMain() {
            shownBy = null;
            if (!mainImg || !original || !main.classList.contains('pva-variant')) return;
            mainImg.src = original.src;
            mainImg.alt = original.alt;
            main.classList.remove('pva-variant');
            // サムネイルで別の写真にしていたときも、選択の印を1枚目に戻す
            document.querySelectorAll('.pd-gallery-thumb').forEach(function (t, i) { t.classList.toggle('active', i === 0); });
            window.pdMainImgIsTop = true;
            updateSizeMarkers();
        }
        // 出していた写真の項目が外れたら、ほかに選ばれている写真つきの項目（下の段から）に戻す。無ければ元の写真
        function refreshMain() {
            if (shownBy && shownBy.getAttribute('aria-pressed') === 'true' && !shownBy.closest('.pva-step').hidden) return;
            var picks = steps.filter(function (s) { return !s.hidden; }).map(selected)
                .filter(function (o) { return o && photoOf(o); });
            if (picks.length) showOnMain(picks[picks.length - 1]); else restoreMain();
        }

        // gid の選択が変わったとき、gid を見張っている段の選択を外す（さらにその先も）
        function clearDependents(gid) {
            var frontier = [gid];
            var guard = 0;
            while (frontier.length && guard++ < 20) {
                var next = [];
                steps.forEach(function (s) {
                    if (s.dataset.react !== 'none' && frontier.indexOf(s.dataset.watch) !== -1) {
                        var o = selected(s);
                        if (o) o.setAttribute('aria-pressed', 'false');
                        next.push(s.dataset.group);
                    }
                });
                frontier = next;
            }
        }

        // 連動の反映（アプリの variationsPreview と同じ判定）と、段番号の振り直し
        function apply() {
            var n = 0;
            steps.forEach(function (s) {
                var react = s.dataset.react;
                var own = {};
                opts(s).forEach(function (o) { tagsOf(o).forEach(function (t) { own[t] = true; }); });
                var matching = [];
                var watched = byId[s.dataset.watch];
                if (react !== 'none' && watched && !watched.hidden) {
                    var w = selected(watched);
                    if (w) matching = tagsOf(w).filter(function (t) { return own[t]; });
                }
                var hasVocab = Object.keys(own).length > 0;
                var hideStep = react === 'filter' && hasVocab && matching.length === 0;
                opts(s).forEach(function (o) {
                    var fits = tagsOf(o).some(function (t) { return matching.indexOf(t) !== -1; });
                    var hide = react === 'filter' && matching.length > 0 && !fits;
                    var grey = react === 'grey' && matching.length > 0 && !fits;
                    o.hidden = hide;
                    o.disabled = grey;
                    o.title = grey ? 'この組み合わせでは選べません' : '';
                    if ((hide || grey) && o.getAttribute('aria-pressed') === 'true') o.setAttribute('aria-pressed', 'false');
                });
                if (!hideStep && opts(s).every(function (o) { return o.hidden; })) hideStep = true;
                s.hidden = hideStep;
                var num = s.querySelector('.pva-num');
                if (!hideStep && num) num.textContent = CIRCLED[n] || (n + 1) + '.';
                if (!hideStep) n++;
            });
            if (swapMain || hasPhotos) refreshMain();
            updateInquiryLink();
            if (summary) {
                var picks = steps.filter(function (s) { return !s.hidden; }).map(selected)
                    .filter(Boolean).map(function (o) { return o.dataset.label; });
                summary.textContent = picks.length ? '選択中：' + picks.join(' ／ ') : summaryDefault;
            }
        }

        picker.querySelectorAll('.pva-opt').forEach(function (opt) {
            opt.setAttribute('aria-pressed', 'false');
            opt.addEventListener('click', function () {
                if (opt.disabled) return;
                var step = opt.closest('.pva-step');
                var was = opt.getAttribute('aria-pressed') === 'true';
                opts(step).forEach(function (o) { o.setAttribute('aria-pressed', 'false'); });
                if (!was) opt.setAttribute('aria-pressed', 'true');
                clearDependents(step.dataset.group);
                if (!was && photoOf(opt)) showOnMain(opt);
                apply();
            });
            opt.addEventListener('dblclick', function () {
                if (opt.disabled) return;
                if (opt.dataset.href) { window.open(opt.dataset.href, '_blank', 'noopener'); return; }
                if (opt.dataset.img || opt.dataset.color) {
                    // 窓は 280px ほどの正方形なので、元画像（最大 1600px）ではなくサムネイルで足りる
                    openLightbox(opt.dataset.thumb || opt.dataset.img, opt.dataset.color, opt.dataset.label);
                }
            });
        });

        var reset = document.getElementById('pdPickerReset');
        if (reset) reset.addEventListener('click', function () {
            picker.querySelectorAll('.pva-opt').forEach(function (o) { o.setAttribute('aria-pressed', 'false'); });
            restoreMain();
            apply();
        });
        apply();
    }

    /* --------------------------------------------------------
       製品一覧：カテゴリを選び直したら、寸法の項目をそのカテゴリのものに入れ替える
       （項目の定義は config/queries.php の sizeSearchFields()。form の data-fields に入っている）
    -------------------------------------------------------- */
    function initProductSearch() {
        var form = document.getElementById('productSearch');
        var select = document.getElementById('searchCat');
        var box = document.getElementById('searchRanges');
        if (!form || !select || !box) return;
        var map = {};
        try { map = JSON.parse(form.dataset.fields || '{}'); } catch (e) { return; }
        var groups = {};
        try { groups = JSON.parse(form.dataset.groups || '{}'); } catch (e) { groups = {}; }
        var grpInput = document.getElementById('searchGrp');
        var hint = form.querySelector('.search-more-hint');

        // 分類のボタン（先方の残りの課題⑥ 2026-12-14）：「分類・サイズ・重量で絞り込む」を開いた中で、
        // 親分類（パラソル／ベース／チェア・ソファ・ベンチ…）→ 中に大分類が2つ以上あれば「さらに絞る」。
        // JS が動くときは、カテゴリの欄（JS なしの代わり）を隠してボタンを出す
        form.classList.add('has-chips');
        var mainStep = form.querySelector('.search-step:not(.search-step-sub)');
        if (mainStep) mainStep.hidden = false;

        var current = function () { return { grp: grpInput ? grpInput.value : '', cat: select.value }; };
        var groupOf = function (slug) {
            var found = '';
            Object.keys(groups).forEach(function (key) { if (groups[key].indexOf(slug) !== -1) found = key; });
            return found;
        };
        var fieldsFor = function (c) {
            if (c.cat) return map[c.cat] || map[''] || {};
            if (c.grp) return map['grp:' + c.grp] || map[''] || {};
            return map[''] || {};
        };

        // 寸法の項目を、いまの分類のものに入れ替える。入力済みの値は、同じ項目なら引き継ぐ
        var renderRanges = function () {
            var fields = fieldsFor(current());
            var kept = {};
            box.querySelectorAll('input').forEach(function (i) { kept[i.name] = i.value; });
            box.innerHTML = '';
            Object.keys(fields).forEach(function (key) {
                var wrap = document.createElement('div');
                wrap.className = 'search-filter';
                var label = document.createElement('span');
                label.textContent = fields[key];
                var range = document.createElement('div');
                range.className = 'search-range';
                ['min', 'max'].forEach(function (side, i) {
                    var input = document.createElement('input');
                    input.type = 'number';
                    input.name = side + '_' + key;
                    input.placeholder = side === 'min' ? '下限' : '上限';
                    input.min = '0';
                    input.step = 'any';
                    input.value = kept[input.name] || '';
                    range.appendChild(input);
                    if (i === 0) {
                        var sep = document.createElement('span');
                        sep.textContent = '〜';
                        range.appendChild(sep);
                    }
                });
                wrap.appendChild(label);
                wrap.appendChild(range);
                box.appendChild(wrap);
            });
        };

        // ボタンの押された状態と、「さらに絞る」の段・寸法の欄の出し入れ。
        // 寸法の欄は分類を選ぶまで出さない（案B。項目が分類ごとに違うため）。範囲が入っていれば（URL から開いたときなど）出す
        var sync = function () {
            var c = current();
            form.querySelectorAll('[data-level="grp"] button').forEach(function (b) {
                b.setAttribute('aria-pressed', b.dataset.grp === c.grp ? 'true' : 'false');
            });
            form.querySelectorAll('.search-step-sub').forEach(function (step) {
                step.hidden = step.dataset.sub !== c.grp;
                step.querySelectorAll('button').forEach(function (b) {
                    b.setAttribute('aria-pressed', b.dataset.cat === c.cat ? 'true' : 'false');
                });
            });
            var filled = Array.prototype.some.call(box.querySelectorAll('input'), function (i) { return i.value !== ''; });
            var show = c.grp !== '' || c.cat !== '' || filled;
            box.hidden = !show;
            if (hint) hint.hidden = show;
        };

        // キーワードが入っているか、検索結果を見ているときは、選び直したらそのまま検索する
        var submitIfSearching = function () {
            var q = form.querySelector('input[name="q"]');
            if ((q && q.value.trim() !== '') || document.getElementById('search-results')) {
                if (form.requestSubmit) form.requestSubmit(); else form.submit();   // 公開プレビューの検索（submit を受ける）でも動くように
            }
        };

        form.querySelectorAll('[data-level="grp"] button').forEach(function (b) {
            b.addEventListener('click', function () {
                if (grpInput) grpInput.value = b.dataset.grp;
                select.value = '';
                renderRanges();
                sync();
                submitIfSearching();
            });
        });
        form.querySelectorAll('[data-level="cat"] button').forEach(function (b) {
            b.addEventListener('click', function () {
                select.value = b.dataset.cat;
                renderRanges();
                sync();
                submitIfSearching();
            });
        });
        // カテゴリの欄が変わったとき（JS なしの欄、公開プレビューの検索結果の「さらに絞る」、URL から戻したとき）。
        // 大分類が決まれば、親分類はその大分類の入っているもの
        select.addEventListener('change', function () {
            if (select.value && grpInput) grpInput.value = groupOf(select.value);
            renderRanges();
            sync();
        });
        // 公開プレビューでは、URL から戻した分類（js/static-search.js）がこれより先に入るので、項目をそろえ直す
        renderRanges();
        sync();
    }

    /* --------------------------------------------------------
       関連商品の横送り（4件以上のとき）
    -------------------------------------------------------- */
    function initRelated() {
        initScroller(document.querySelector('.pd-related-wrap'), '.pd-related-scroll', 3, 176);
    }

    /* --------------------------------------------------------
       会社情報：セクションのサブナビ
    -------------------------------------------------------- */
    function initAboutSubnav() {
        var items = Array.prototype.slice.call(document.querySelectorAll('.about-subnav-item'));
        if (!items.length) return;

        var sections = items.map(function (item) {
            return document.querySelector(item.getAttribute('href'));
        });

        window.addEventListener('scroll', function () {
            var pos = window.scrollY + 140;
            var current = 0;
            sections.forEach(function (section, i) {
                if (section && section.offsetTop <= pos) current = i;
            });
            items.forEach(function (item, i) {
                item.classList.toggle('active', i === current);
            });
        }, { passive: true });
    }

    /* --------------------------------------------------------
       TOPのメインビジュアル：写真が2枚以上なら順にクロスフェード
       （写真の一覧は config/content.php の heroSlides()）。
       動きを減らす設定の人には切り替えない。タブが裏にある間は止める。
    -------------------------------------------------------- */
    function initHeroSlides() {
        var slides = document.querySelectorAll('.hero .hero-slide');
        if (slides.length < 2) return;
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        var index = 0;
        setInterval(function () {
            if (document.hidden) return;
            var next = (index + 1) % slides.length;
            // 次の写真がまだ読み込めていなければ、今の写真のまま待つ
            if (!slides[next].complete) return;
            slides[index].classList.remove('is-active');
            slides[next].classList.add('is-active');
            index = next;
        }, 7000);
    }

    ready(function () {
        initHeroSlides();
        initNav();
        initNavCategoryLinks();
        initCategoryBlocks();
        initNameFit();
        initNewsModal();
        initGallery();
        initLineupToggle();
        initTabs();
        initLightbox();
        initVariationHelp();
        initPicker();
        initProductSearch();
    // お問い合わせページで、URL パラメータ（?subject=...&item=...）を受け取ってフォームに反映する
    // （PHP だけでなく静的サイトプレビューでも反映されるようにする）
    function initContactPrefill() {
        var msgArea = document.getElementById('cf-message');
        var subjectSel = document.getElementById('cf-subject');
        if (!msgArea && !subjectSel) return;

        var params = new URLSearchParams(window.location.search);
        var subjectVal = params.get('subject');
        var itemVal = params.get('item');

        if (subjectVal && subjectSel) {
            for (var i = 0; i < subjectSel.options.length; i++) {
                if (subjectSel.options[i].value === subjectVal) {
                    subjectSel.selectedIndex = i;
                    break;
                }
            }
        }

        if (itemVal && msgArea) {
            var prefix = '【対象製品】' + itemVal + '\n';
            if (!msgArea.value) {
                msgArea.value = prefix;
            } else if (msgArea.value.indexOf(itemVal) === -1) {
                if (msgArea.value.indexOf('【対象製品】') !== -1) {
                    msgArea.value = msgArea.value.replace(/^【対象製品】[^\n]*\n?/, prefix);
                } else {
                    msgArea.value = prefix + msgArea.value;
                }
            }
        }
    }

        initRelated();
        initAboutSubnav();
        initNavMegaImages();
        initContactPrefill();
    });
})();
