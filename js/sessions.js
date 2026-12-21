/* Per-tab local sessions. Everything stays in this browser's localStorage.
 * Usage: PTSessions.init({ tool, getState, setState, preview })
 * URL: ?session=<id>. Refresh keeps the session; a bare URL starts a new one. */
(function () {
    'use strict';
    var MAX_SESSIONS = 50, MAX_AGE_MS = 30 * 24 * 3600 * 1000;

    function pad(n) { return (n < 10 ? '0' : '') + n; }
    function newId() {
        var d = new Date();
        return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' +
            pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
    }
    function labelFor(id, created) {
        var d = new Date(created || Date.now());
        return d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
    }
    function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

    function init(opts) {
        var tool = opts.tool, idxKey = 'pt:' + tool + ':index', pre = 'pt:' + tool + ':s:';
        var store;
        try { store = window.localStorage; store.setItem('pt:test', '1'); store.removeItem('pt:test'); } catch (e) { store = null; }

        function readIndex() { try { return JSON.parse(store.getItem(idxKey)) || {}; } catch (e) { return {}; } }
        function writeIndex(ix) { try { store.setItem(idxKey, JSON.stringify(ix)); } catch (e) {} }
        function load(id) { try { return JSON.parse(store.getItem(pre + id)); } catch (e) { return null; } }

        var params = new URLSearchParams(location.search);
        var id = (params.get('session') || '').replace(/[^\w.-]/g, '').slice(0, 40);
        if (!id) {
            id = newId();
            var ix0 = readIndex();
            while (ix0[id]) id += 'x';
            params.set('session', id);
            history.replaceState(null, '', location.pathname + '?' + params.toString() + location.hash);
        }

        if (!store) { return; }

        // prune old sessions (never the current one)
        (function prune() {
            var ix = readIndex(), now = Date.now(), ids = Object.keys(ix);
            ids.sort(function (a, b) { return (ix[b].updated || 0) - (ix[a].updated || 0); });
            ids.forEach(function (k, i) {
                if (k !== id && (i >= MAX_SESSIONS || now - (ix[k].updated || 0) > MAX_AGE_MS)) {
                    delete ix[k]; try { store.removeItem(pre + k); } catch (e) {}
                }
            });
            writeIndex(ix);
        })();

        var saved = load(id);
        var created = (saved && saved.created) || Date.now();
        if (saved && saved.state) { try { opts.setState(saved.state); } catch (e) {} }

        var lastJson = saved ? JSON.stringify(saved.state) : null, timer = null;
        function save(force) {
            var state; try { state = opts.getState(); } catch (e) { return; }
            var json = JSON.stringify(state);
            if (!force && json === lastJson) return;
            var empty = !opts.preview(state);
            // don't create a stored session for a pristine, empty page
            if (!saved && lastJson === null && empty && !force) return;
            lastJson = json;
            try {
                store.setItem(pre + id, JSON.stringify({ created: created, updated: Date.now(), state: state }));
                var ix = readIndex();
                ix[id] = { created: created, updated: Date.now(), preview: opts.preview(state).slice(0, 60) };
                writeIndex(ix);
                saved = true;
            } catch (e) {}
            renderList();
        }
        function schedule() { clearTimeout(timer); timer = setTimeout(function () { save(false); }, 300); }
        ['input', 'change', 'click', 'keyup', 'paste', 'cut'].forEach(function (ev) { document.addEventListener(ev, schedule, true); });
        window.addEventListener('pagehide', function () { save(false); });
        document.addEventListener('visibilitychange', function () { if (document.hidden) save(false); });
        setInterval(function () { save(false); }, 2000);

        // Footer panel
        var footer = document.querySelector('footer .footer-content') || document.querySelector('footer');
        var panel = document.createElement('div');
        panel.id = 'ptSessions';
        panel.style.cssText = 'margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.1);text-align:left;font-size:0.85rem;';
        panel.innerHTML = '<style>#ptSessions .pts-h{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px}' +
            '#ptSessions .pts-list{display:flex;flex-wrap:wrap;gap:8px}' +
            '#ptSessions .pts-i{display:flex;align-items:center;gap:6px;padding:5px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.15);background:rgba(255,255,255,0.04);color:inherit;text-decoration:none;max-width:260px}' +
            '#ptSessions .pts-i.cur{border-color:#3b82f6;background:rgba(59,130,246,0.15)}' +
            '#ptSessions .pts-i small{opacity:.65;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:130px}' +
            '#ptSessions button,#ptSessions a.pts-new{cursor:pointer;background:none;border:1px solid rgba(255,255,255,0.25);color:inherit;border-radius:6px;padding:3px 9px;font:inherit;text-decoration:none}' +
            '#ptSessions .pts-x{border:none!important;padding:0 3px!important;opacity:.6}</style>' +
            '<div class="pts-h"><strong>Local sessions</strong><a class="pts-new" id="ptsNew" target="_blank" rel="noopener">+ New session</a>' +
            '<span style="opacity:.6">Saved only in this browser</span></div><div class="pts-list" id="ptsList"></div>';
        if (footer) footer.appendChild(panel);
        var newA = panel.querySelector('#ptsNew');
        newA.href = location.pathname;
        newA.addEventListener('click', function () { setTimeout(renderList, 600); });

        function renderList() {
            var list = panel.querySelector('#ptsList'); if (!list) return;
            var ix = readIndex(); if (saved && !ix[id]) ix[id] = { created: created, updated: Date.now(), preview: '' };
            var ids = Object.keys(ix).sort(function (a, b) { return (ix[b].created || 0) - (ix[a].created || 0); });
            list.innerHTML = ids.map(function (k) {
                var cur = k === id;
                return '<span class="pts-i' + (cur ? ' cur' : '') + '"><a href="' + location.pathname + '?session=' + encodeURIComponent(k) + '" style="color:inherit;text-decoration:none" title="Open this session">' +
                    esc(labelFor(k, ix[k].created)) + (cur ? ' (this tab)' : '') + '</a><small>' + esc(ix[k].preview || '') + '</small>' +
                    (cur ? '' : '<button class="pts-x" data-del="' + esc(k) + '" title="Delete session" aria-label="Delete session">✕</button>') + '</span>';
            }).join('') || '<span style="opacity:.6">No saved sessions yet</span>';
        }
        panel.addEventListener('click', function (e) {
            var k = e.target && e.target.getAttribute && e.target.getAttribute('data-del');
            if (!k) return;
            var ix = readIndex(); delete ix[k]; writeIndex(ix); try { store.removeItem(pre + k); } catch (er) {}
            renderList();
        });
        window.addEventListener('storage', function (e) {
            if (e.key === idxKey) renderList();
            if (e.key === pre + id && e.newValue) {
                try { var s = JSON.parse(e.newValue); lastJson = JSON.stringify(s.state); opts.setState(s.state); } catch (er) {}
            }
        });
        renderList();
    }
    window.PTSessions = { init: init };
})();
