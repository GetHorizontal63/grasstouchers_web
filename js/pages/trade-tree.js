/* Past Seasons > Trades > Trade Tree (?move=<transaction_moves.move_id>, either side of the trade).
   NBA-style trade tree: start from one trade and follow every player each side received. A player ends the branch when
   the manager releases him or keeps him to the end of the season (the league is redraft, so nothing carries over).
   When the manager trades him away, the branch continues with what came back in that trade, and so on.
   A tree belongs to one manager: only what that manager received is followed (the players he sent away start the
   other side's tree). Value = points the tree's players scored in that manager's starting lineup, in weeks their team
   played a game (regular season and postseason), while they were on that roster. */
(async function () {
    const { esc, url, param } = SITE;
    const content = document.getElementById('content');
    const b = await GT.load();
    const moveId = Number(param('move'));
    const back = url('pages/past-seasons/transactions.html');
    const root0 = moveId ? (await GT.query(`SELECT season FROM transaction_moves WHERE move_id = ${moveId} AND kind IN ('TRADE', 'PICKUP')`))[0] : null;
    if (!root0) { location.replace(back); return; }
    const season = root0.season;
    // carry the tree's season in the URL so the menus and crumbs show that season, not Current Season
    if (Number(param('season')) !== season) { const u = new URL(location.href); u.searchParams.set('season', season); history.replaceState(null, '', u); SITE.setSeason(b.season); }

    // ---------------------------------------------------------------- the season's moves, players and starting lineups
    const [moveRows, playerRows, starterRows, playedRows, draftRows] = await Promise.all([
        GT.query(`SELECT m.move_id AS id, m.transaction_id AS tx, m.kind, m.season, m.effective_week AS week, m.occurred_at AS at, m.owner_id AS oid,
                         m.counterparty_owner_id AS cid, m.note, m.grade, m.provisional AS prov, t.type AS txType
                  FROM transaction_moves m LEFT JOIN transactions t ON t.transaction_id = m.transaction_id WHERE m.season = ${season}`),
        GT.query(`SELECT mp.move_id AS id, mp.player_id AS pid, p.name, p.position AS pos, mp.direction AS dir, mp.ros_points AS ros
                  FROM transaction_move_players mp JOIN transaction_moves m ON m.move_id = mp.move_id JOIN players p ON p.player_id = mp.player_id
                  WHERE m.season = ${season}`),
        GT.query(`SELECT r.owner_id AS oid, r.week, rp.player_id AS pid, rp.actual_points AS pts, rp.slot_position AS slot, rp.pro_team AS team
                  FROM fantasy_roster_players rp JOIN fantasy_rosters r ON r.roster_id = rp.roster_id WHERE r.season = ${season}`),
        GT.query(`SELECT DISTINCT t.owner_id AS oid, m.week, m.season_period AS period FROM matchup_team_stats t JOIN matchups m ON m.game_id = t.game_id
                  WHERE m.season = ${season} AND t.team_score IS NOT NULL`),
        GT.query(`SELECT owner_id AS oid, player_id AS pid, round, round_pick AS rp, overall_pick AS ov FROM draft_picks WHERE season = ${season}`)
    ]);
    const name = id => (b.byId[id] || {}).name || '—';
    const TT = TTREE.index(moveRows, playerRows);
    const { moves, sorted, after, partnerOf } = TT;
    const P = {};
    const rosOf = {};   // move|player -> points the player scored after that move (any team): what a release gave up
    playerRows.forEach(r => { P[r.pid] = { pid: r.pid, name: r.name, pos: r.pos }; rosOf[`${r.id}|${r.pid}`] = r.ros; });
    const played = new Set(playedRows.map(r => `${r.oid}|${r.week}`));
    const postWeek = {}; playedRows.forEach(r => { if (r.period && r.period !== 'Regular') postWeek[r.week] = true; });
    const rosterWeeks = {};   // oid|pid -> [{week, pts, start}]
    starterRows.forEach(r => (rosterWeeks[`${r.oid}|${r.pid}`] = rosterWeeks[`${r.oid}|${r.pid}`] || []).push({ week: r.week, pts: r.pts || 0, start: GT.isStarter({ slot: r.slot }), team: r.team }));
    const lastRosterWeek = Math.max(0, ...starterRows.map(r => r.week));
    const current = season === b.season;

    // ---------------------------------------------------------------- the tree
    const rootA = moves[moveId];
    const PICKUP = rootA.kind === 'PICKUP';
    const rootB = partnerOf(rootA);
    const seen = new Set([rootA.id, rootB && rootB.id].filter(Boolean));
    // a player that manager oid got in move m: how long they stayed, what they scored as a starter, and how they left
    function tenure(pid, oid, m) {
        const leave = TT.leaving(pid, oid, m);
        const from = m.week || 1, to = leave ? (leave.week || 1) - 1 : Infinity;
        const weeks = (rosterWeeks[`${oid}|${pid}`] || []).filter(w => w.week >= from && w.week <= to);
        const counted = weeks.filter(w => w.start && played.has(`${oid}|${w.week}`));
        const benched = weeks.filter(w => !w.start && played.has(`${oid}|${w.week}`));
        return { pid, oid, from, to: leave ? to : Math.max(from, ...weeks.map(w => w.week)), weeks: weeks.length,
                 started: counted.reduce((t, w) => t + w.pts, 0), starts: counted.length, byWeek: counted, leave,
                 bench: benched.reduce((t, w) => t + w.pts, 0), team: (weeks.filter(w => w.team && w.team !== 'TEAM0').pop() || {}).team || '' };   // TEAM0 = no NFL team
    }
    function playerNode(pid, oid, m) {
        const node = tenure(pid, oid, m), leave = node.leave;
        if (leave && leave.kind === 'TRADE') { const pm = partnerOf(leave); if (pm) node.after = tenure(pid, leave.cid, pm); }   // what the other side got
        if (leave && leave.kind !== 'TRADE') node.after = { ros: rosOf[`${leave.id}|${pid}`] };                             // what they scored once released
        if (!leave) node.end = { type: 'kept' };
        else if (leave.kind === 'TRADE') {
            if (seen.has(leave.id)) node.end = { type: 'trade', dup: true, move: leave };
            else { seen.add(leave.id); node.end = { type: 'trade', node: tradeNode(leave) }; }
        } else node.end = { type: 'drop', move: leave };
        return node;
    }
    function tradeNode(m) {
        return { m, partner: partnerOf(m), kids: m.ins.map(pid => playerNode(pid, m.oid, m)) };
    }
    const sideA = tradeNode(rootA), sideB = rootB ? tradeNode(rootB) : null;
    const walk = (t, fn, depth = 0) => t.kids.forEach(k => { fn(k, depth); if (k.end.node) walk(k.end.node, fn, depth + 1); });
    function stats(t) {
        const s = { value: 0, players: 0, trades: 0, depth: 0, alive: 0, starts: 0, byWeek: {} };
        walk(t, (k, d) => {
            s.value += k.started; s.players++; s.starts += k.starts; s.depth = Math.max(s.depth, d);
            if (k.end.node) s.trades++;
            if (k.end.type === 'kept') s.alive++;
            k.byWeek.forEach(w => { s.byWeek[w.week] = (s.byWeek[w.week] || 0) + w.pts; });
        });
        return s;
    }
    const A = { t: sideA, oid: rootA.oid, name: name(rootA.oid), s: stats(sideA) };
    const B = sideB ? { t: sideB, oid: rootB.oid, name: name(rootB.oid), s: stats(sideB) } : null;
    const [ca, cb] = await Promise.all([GT.logoColor(A.name), B ? GT.logoColor(B.name) : { p: null }]);
    A.c = ca.p || SITE.color('accent'); if (B) B.c = cb.p && cb.p !== A.c ? cb.p : SITE.color('alt');

    // where a player in the root trade came from (the sending manager's last way of getting him)
    function cameFrom(pid, oid) {
        const got = sorted.filter(x => x.oid === oid && x.ins.includes(pid) && after(rootA, x)).pop();
        if (got && got.kind === 'TRADE') return { txt: `Trade with ${name(got.cid)} · Wk ${got.week}`, href: TT.hasTree(got.id) ? url(`pages/past-seasons/trade-tree.html?move=${got.id}`) : '' };
        if (got) return { txt: `${got.txType === 'WAIVER' ? 'Waiver claim' : 'Free agent'} · Wk ${got.week}`, href: TT.hasTree(got.id) ? url(`pages/past-seasons/trade-tree.html?move=${got.id}`) : '' };
        const d = draftRows.find(r => r.oid === oid && r.pid === pid);
        return d ? { txt: `Drafted · Rd ${d.round}, pick ${d.rp} (${d.ov} overall)` } : { txt: 'On the roster from the start' };
    }

    // ---------------------------------------------------------------- header
    const f1 = v => GT.pts(v);
    const wk = w => postWeek[w] ? `Wk ${w} (post)` : `Wk ${w}`;
    const span = k => k.to < k.from ? `Wk ${k.from}` : k.from === k.to ? wk(k.from) : `Wk ${k.from}–${k.to}`;
    const trees = [A, B].filter(Boolean);
    const lead = B ? A.s.value - B.s.value : 0;
    const leader = lead >= 0 ? A : B;
    const allTrades = trees.reduce((t, T) => t + T.s.trades, 0);
    const how = PICKUP ? (rootA.txType === 'WAIVER' ? 'Waiver claim' : 'Free-agent add') : 'Trade';
    const pnames = list => list.map(pid => (P[pid] || {}).name || `#${pid}`).join(', ');
    SITE.subHeader({
        crumbs: [['Past Seasons', url('pages/past-seasons/index.html')], [`${season} Transactions`, `${back}?season=${season}`], ['Trade Tree']],
        tabs: SITE.sectionTabs('competitions', 'transactions').filter(t => !t.href.endsWith('index.html')).map(t => ({ ...t, href: `${t.href}?season=${season}` }))
    });
    SITE.hero({ title: 'Trade Tree', size: 'short', dots: false, image: 'background-12.png',
                meta: [PICKUP ? `${season} · ${wk(rootA.week)} · ${esc(A.name)} picked up ${esc(pnames(rootA.ins))} (${how.toLowerCase()})`
                              : `${season} · ${wk(rootA.week)} · ${esc(A.name)} and ${esc(B ? B.name : '-')}`,
                       allTrades ? `${allTrades} later trade${allTrades === 1 ? '' : 's'} grew out of this ${PICKUP ? 'pickup' : 'deal'}` : 'No trade tree'] });
    // no later trade grew out of it: not a tree
    if (!allTrades) {
        content.innerHTML = `<div class="wrap page-pad tt-page"><div class="panel tt-none-panel"><div class="eyebrow">No trade tree</div>
            <h2 class="section-title">Nothing from this ${PICKUP ? 'pickup' : 'trade'} was traded again</h2>
            <p class="section-copy">A trade tree needs at least one later trade that grew out of the move. Every player ${PICKUP ? 'picked up here' : 'in this deal'} was kept or released.</p>
            <a class="btn btn-black" href="${back}?season=${season}">Back to the ${season} transactions</a></div></div>`;
        return;
    }

    const half = T => `<div class="mu-half tt-half" style="--tc:${T.c}">
        <img class="mu-half-wm" src="${GT.logo(T.name)}" alt="">
        <div class="mu-half-logo"><img src="${GT.logo(T.name)}" alt=""></div>
        <div class="mu-half-txt"><span class="mu-half-when">${T === leader && B && Math.abs(lead) >= 0.05 ? 'Bigger tree' : 'Tree owner'}</span>
            <b class="mu-half-name">${esc(T.name)}</b><span class="mu-half-team">${esc(GT.teamName(b, T.name, season))}</span></div>
        <div class="mu-half-num"><span>Tree value</span><b>${f1(T.s.value)}</b><em>${T.s.players} player${T.s.players === 1 ? '' : 's'} · ${T.s.trades} later trade${T.s.trades === 1 ? '' : 's'}</em></div>
    </div>`;
    const tile = (label, value, tipTxt) => `<div class="stat-tile" title="${esc(tipTxt)}"><span class="mu-tile-l">${label}</span><span class="mu-tile-v">${value}</span></div>`;
    const deepest = Math.max(...trees.map(T => T.s.depth + 1));
    const alive = trees.reduce((t, T) => t + T.s.alive, 0);

    // ---------------------------------------------------------------- tree diagram (one side at a time, pan / zoom / fold)
    const pl = pid => { const p = P[pid] || { name: `#${pid}` }; return pid > 0 ? `<a href="${url(`pages/players/stats.html?id=${pid}`)}">${esc(p.name)}</a>` : esc(p.name); };
    const pname = pid => (P[pid] || {}).name || `#${pid}`;
    const W = 320, COL = 400, H = { root: 150, player: 200 };
    const tradeH = t => 156 + 17 * Math.max(0, Math.max(t.m.outs.length, t.m.ins.length) - 2);
    const folded = new Set();
    let sideKey = param('side') === 'b' && B ? 'b' : 'a';
    const view = { x: 0, y: 0, k: 1 };

    // the visible tree for side T as positioned nodes and edges (every row is as tall as the tallest card)
    function layout(T, other) {
        const nodes = [], edges = [], tradeAt = {};
        let cursor = 0, maxDepth = 0;
        function tradeKids(t, depth) {
            return t.kids.map(k => {
                const n = { type: 'player', k, depth, kids: [], h: H.player };
                if (k.end.node) {
                    const tn = { type: 'trade', t: k.end.node, depth: depth + 1, kids: [], h: tradeH(k.end.node) };
                    tradeAt[tn.t.m.id] = tn;
                    if (!folded.has(tn.t.m.id)) tn.kids = tradeKids(tn.t, depth + 2);
                    n.kids = [tn];
                }
                return n;
            });
        }
        const root = { type: 'root', t: T.t, depth: 0, h: H.root };
        root.kids = tradeKids(T.t, 1);
        let slot = 0;
        (function size(n) { slot = Math.max(slot, n.h); n.kids.forEach(size); })(root);
        slot += 28;
        (function place(n) {
            maxDepth = Math.max(maxDepth, n.depth);
            n.x = n.depth * COL;
            if (n.kids.length) { n.kids.forEach(place); n.y = (n.kids[0].y + n.kids[n.kids.length - 1].y) / 2; }
            else { n.y = cursor + slot / 2; cursor += slot; }
            nodes.push(n);
            n.kids.forEach(c => edges.push({ a: n, b: c }));
        })(root);
        // a second tree player sent in a deal already drawn: a dashed edge to that deal
        nodes.filter(n => n.type === 'player' && n.k.end.dup && tradeAt[n.k.end.move.id]).forEach(n => edges.push({ a: n, b: tradeAt[n.k.end.move.id], dup: true }));
        return { nodes, edges, w: maxDepth * COL + W, h: Math.max(cursor, slot) };
    }
    const nflLogo = t => url(`assets/nfl-logos/${String(t).toLowerCase()}.png`);
    const logoName = id => `<img src="${GT.logo(name(id))}" alt="">${esc(name(id))}`;
    const startsTxt = n => `${n} start${n === 1 ? '' : 's'}`;
    const stayTxt = x => `${span(x)} · ${x.weeks} wk · ${startsTxt(x.starts)}`;
    // how a player's time with someone ended, in a few words
    const endTxt = x => !x.leave ? (current && x.to >= lastRosterWeek ? 'still on the roster' : 'kept to season end')
        : x.leave.kind === 'TRADE' ? `traded ${wk(x.leave.week)} to ${esc(name(x.leave.cid))}` : `released ${wk(x.leave.week)}`;
    function outcome(k) {
        const e = k.end;
        if (e.type === 'kept') return `<div class="td-out kept"><span class="td-chip kept">${current && k.to >= lastRosterWeek ? 'Rostered now' : 'Kept to season end'}</span></div>`;
        if (e.type === 'drop') {
            const ros = k.after && k.after.ros;
            return `<div class="td-out drop"><span class="td-chip drop">Released ${wk(e.move.week)}</span>${e.move.ins.length ? `<span class="td-for">for ${esc(pnames(e.move.ins))}</span>` : ''}
                <p>${ros != null ? `Scored <b>${f1(ros)}</b> after the release (any team)` : 'No points after the release'}</p></div>`;
        }
        const m = e.dup ? e.move : e.node.m, a = k.after;
        return `<div class="td-out trade"><span class="td-chip trade">Traded ${wk(m.week)}</span><span class="td-for">to ${logoName(m.cid)}</span>
            <p>${a ? `${esc(name(m.cid))} got <b>${f1(a.started)}</b> started · ${startsTxt(a.starts)} · ${endTxt(a)}` : `${esc(name(m.cid))}'s side was not recorded`}</p></div>`;
    }
    function nodeHtml(n, T, other) {
        const st = `left:${n.x}px;top:${n.y - n.h / 2}px;height:${n.h}px`;
        if (n.type === 'root' && PICKUP) {
            const dropped = T.t.m.outs.length ? ` · dropped ${esc(pnames(T.t.m.outs))}` : '';
            return `<div class="td-node td-root" style="${st}"><div class="td-logos"><img src="${GT.logo(T.name)}" alt=""><span class="td-plus">+</span><b class="td-how">${how}</b></div>
                <b>Picked up</b><small>${wk(T.t.m.week)} · ${esc(T.name)} added ${esc(pnames(T.t.m.ins))}${dropped}</small>
                <small>Tree value <b>${f1(T.s.value)}</b> started · ${T.s.trades} later trade${T.s.trades === 1 ? '' : 's'}</small></div>`;
        }
        if (n.type === 'root') {
            return `<div class="td-node td-root" style="${st}"><div class="td-logos"><img src="${GT.logo(T.name)}" alt=""><span>&#8644;</span><img src="${GT.logo(other ? other.name : '')}" alt=""></div>
                <b>Original trade</b><small>${wk(T.t.m.week)} · ${esc(T.name)} got ${pnames(T.t.m.ins)} from ${esc(other ? other.name : '-')}</small>
                <small>Tree value <b>${f1(T.s.value)}</b>${other ? ` · ${esc(other.name)}'s tree ${f1(other.s.value)}` : ''}</small></div>`;
        }
        if (n.type === 'trade') {
            const t = n.t, me = name(t.m.oid), them = name(t.m.cid), pm = partnerOf(t.m);
            const tree = new Set(t.m.outs.filter(pid => edgesFrom(T).has(`${t.m.id}|${pid}`)));
            const got = t.kids.reduce((s, k) => s + k.started, 0);   // what came back, while on this roster
            const gave = pm ? pm.ins.reduce((s, pid) => s + tenure(pid, t.m.cid, pm).started, 0) : null;
            const li = (pid, cls) => `<li class="${cls || ''}"><span>${esc((P[pid] || {}).pos || '')}</span>${esc(pname(pid))}</li>`;
            const isFolded = folded.has(t.m.id);
            const edge = gave == null ? '' : Math.abs(got - gave) < 0.05 ? 'Even' : got > gave ? `${esc(me)} +${f1(got - gave)}` : `${esc(them)} +${f1(gave - got)}`;
            return `<div class="td-node td-trade" style="${st}">
                <div class="td-thead"><img class="td-plogo" src="${GT.logo(them)}" alt=""><div class="td-ttxt"><b>Traded to ${esc(them)}</b><small>${wk(t.m.week)} · ${esc(season)}</small></div>
                    <div class="td-tacts"><button class="td-fold" data-fold="${t.m.id}" title="${isFolded ? 'Unfold' : 'Fold'} this branch">${isFolded ? '+' : '&minus;'}</button>
                    ${TT.hasTree(t.m.id) ? `<a href="${url(`pages/past-seasons/trade-tree.html?move=${t.m.id}`)}" title="Open this deal's own tree">&#8599;</a>` : ''}</div></div>
                <div class="td-tcols"><div><small>${esc(me)} sent</small><ul>${t.m.outs.map(pid => li(pid, tree.has(pid) ? 'tree' : '')).join('')}</ul></div>
                    <div><small>${esc(me)} got</small><ul>${t.m.ins.map(pid => li(pid)).join('')}</ul></div></div>
                <div class="td-tfoot"><span>${esc(me)} <b>${f1(got)}</b></span><span>${esc(them)} <b>${gave == null ? '-' : f1(gave)}</b></span><em>${edge}</em></div></div>`;
        }
        const k = n.k, p = P[k.pid] || {};
        // NFL team: faint team-colour card, faded team logo behind, ESPN headshot (D/ST shows the team logo, HC nothing)
        const team = k.team, tc = GT.teamColor(team), logo = team ? nflLogo(team) : '';
        const face = p.pos === 'D/ST' ? (logo ? `<img class="td-face logo" src="${logo}" alt="">` : '')
                   : k.pid > 0 && p.pos !== 'HC' ? `<img class="td-face" src="https://a.espncdn.com/i/headshots/nfl/players/full/${k.pid}.png" alt="" onerror="this.classList.add('none')">` : '';
        return `<div class="td-node td-player${tc ? ' has-team' : ''}" style="${st}${tc ? `;--nc:${tc}` : ''}">
            ${logo ? `<img class="td-wm" src="${logo}" alt="">` : ''}
            <div class="td-ph">${face}<div class="td-pname"><div><span class="td-pos">${esc(p.pos || '')}</span>${team ? `<span class="td-nfl">${esc(team)}</span>` : ''}</div>
                <b>${pl(k.pid)}</b><small>With ${esc(name(k.oid))} · ${stayTxt(k)}</small></div></div>
            <div class="td-ps"><div><b>${f1(k.started)}</b><small>Started</small></div><div><b>${f1(k.bench)}</b><small>Bench</small></div>
                <div><b>${k.starts ? f1(k.started / k.starts) : '-'}</b><small>Per start</small></div></div>
            ${outcome(k)}</div>`;
    }
    // tree players sent in each deal (move id|player id)
    const sentCache = new Map();
    function edgesFrom(T) {
        if (!sentCache.has(T)) { const s = new Set(); walk(T.t, k => { const e = k.end; if (e.node) s.add(`${e.node.m.id}|${k.pid}`); else if (e.dup) s.add(`${e.move.id}|${k.pid}`); }); sentCache.set(T, s); }
        return sentCache.get(T);
    }
    const curve = (x1, y1, x2, y2) => { const m = (x2 - x1) / 2; return `M${x1},${y1} C${x1 + m},${y1} ${x2 - m},${y2} ${x2},${y2}`; };
    function drawDiagram(refit) {
        const T = sideKey === 'b' && B ? B : A, other = T === A ? B : A;
        const L = layout(T, other);
        const stage = document.getElementById('td-stage');
        stage.style.setProperty('--tc', T.c);
        stage.style.width = `${L.w}px`; stage.style.height = `${L.h}px`;
        stage.innerHTML = `<svg class="td-edges" width="${L.w}" height="${L.h}">${L.edges.map(({ a, b, dup }) =>
            dup ? `<path class="dup" d="${curve(a.x + W, a.y, b.x + W / 2, b.y + b.h / 2)}"/>` : `<path d="${curve(a.x + W, a.y, b.x, b.y)}"/>`).join('')}</svg>
            ${L.nodes.map(n => nodeHtml(n, T, other)).join('')}`;
        stage.querySelectorAll('.td-fold').forEach(btn => btn.addEventListener('click', e => {
            e.stopPropagation(); const id = Number(btn.dataset.fold); folded.has(id) ? folded.delete(id) : folded.add(id); drawDiagram(false);
        }));
        document.querySelectorAll('#td-toggle button').forEach(x => x.classList.toggle('on', x.dataset.side === sideKey));
        document.getElementById('td-from').innerHTML = (other ? T.t.m.ins : []).map(pid => { const c = cameFrom(pid, other.oid);
            return `<span><b>${esc(pname(pid))}</b> came from ${c.href ? `<a href="${c.href}">${esc(c.txt)}</a>` : esc(c.txt)}</span>`; }).join('');
        L.box = { w: L.w, h: L.h };
        diagram.L = L;
        if (refit) start(); else apply();
    }
    const diagram = {};
    function apply() { const s = document.getElementById('td-stage'); if (s) s.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`; }
    function fit() {
        const vp = document.getElementById('td-view'), { w, h } = diagram.L.box, pad = 28;
        const k = Math.max(0.45, Math.min(1, (vp.clientWidth - pad * 2) / w, (vp.clientHeight - pad * 2) / h));
        view.k = k;
        view.x = w * k < vp.clientWidth ? (vp.clientWidth - w * k) / 2 : pad;
        view.y = h * k < vp.clientHeight ? (vp.clientHeight - h * k) / 2 : pad;
        apply();
    }
    // first view: readable size, the original trade at the left edge, centred on it (Fit shows the whole tree)
    function start() {
        const vp = document.getElementById('td-view'), { w, h } = diagram.L.box, pad = 28;
        const kFit = Math.min(1, (vp.clientWidth - pad * 2) / w, (vp.clientHeight - pad * 2) / h);
        if (kFit >= 0.8) return fit();
        const root = diagram.L.nodes.find(n => n.type === 'root');
        view.k = vp.clientWidth < 700 ? 0.7 : 0.85;
        view.x = pad; view.y = vp.clientHeight / 2 - root.y * view.k;
        apply();
    }
    function zoomAt(f, cx, cy) {
        const k = Math.min(2, Math.max(0.25, view.k * f)); f = k / view.k;
        view.x = cx - (cx - view.x) * f; view.y = cy - (cy - view.y) * f; view.k = k; apply();
    }
    function bindViewport() {
        const vp = document.getElementById('td-view');
        const pts = new Map(); let last = null, pinch = null;
        const hideHint = () => vp.classList.add('used');
        vp.addEventListener('wheel', hideHint, { once: true });
        vp.addEventListener('pointerdown', e => {
            hideHint();
            if (e.target.closest('a,button')) return;
            vp.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); vp.classList.add('grabbing');
            if (pts.size === 2) { const [p, q] = [...pts.values()]; pinch = { d: Math.hypot(p.x - q.x, p.y - q.y) }; }
            last = { x: e.clientX, y: e.clientY };
        });
        vp.addEventListener('pointermove', e => {
            if (!pts.has(e.pointerId)) return;
            pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (pts.size === 2 && pinch) {
                const [p, q] = [...pts.values()], d = Math.hypot(p.x - q.x, p.y - q.y), r = vp.getBoundingClientRect();
                zoomAt(d / pinch.d, (p.x + q.x) / 2 - r.left, (p.y + q.y) / 2 - r.top); pinch.d = d; return;
            }
            view.x += e.clientX - last.x; view.y += e.clientY - last.y; last = { x: e.clientX, y: e.clientY }; apply();
        });
        const end = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) vp.classList.remove('grabbing'); else last = [...pts.values()][0]; };
        vp.addEventListener('pointerup', end); vp.addEventListener('pointercancel', end);
        vp.addEventListener('wheel', e => { e.preventDefault(); const r = vp.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
        vp.addEventListener('dblclick', e => { if (e.target.closest('a,button')) return; const r = vp.getBoundingClientRect(); zoomAt(1.4, e.clientX - r.left, e.clientY - r.top); });
        vp.addEventListener('keydown', e => {
            const step = 60, map = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
            if (map[e.key]) { view.x += map[e.key][0]; view.y += map[e.key][1]; apply(); e.preventDefault(); }
            else if (e.key === '+' || e.key === '=') zoomAt(1.2, vp.clientWidth / 2, vp.clientHeight / 2);
            else if (e.key === '-') zoomAt(1 / 1.2, vp.clientWidth / 2, vp.clientHeight / 2);
            else if (e.key === '0') fit();
        });
        document.querySelectorAll('[data-zoom]').forEach(btn => btn.addEventListener('click', () => {
            const z = btn.dataset.zoom;
            if (z === 'fit') fit(); else zoomAt(z === 'in' ? 1.25 : 0.8, vp.clientWidth / 2, vp.clientHeight / 2);
        }));
        document.querySelectorAll('#td-toggle button').forEach(btn => btn.addEventListener('click', () => {
            sideKey = btn.dataset.side;
            const u = new URL(location.href); u.searchParams.set('side', sideKey); history.replaceState(null, '', u);
            drawDiagram(true);
        }));
        document.getElementById('td-fold-all').addEventListener('click', () => {
            const T = sideKey === 'b' && B ? B : A, ids = [];
            walk(T.t, k => { if (k.end.node) ids.push(k.end.node.m.id); });
            const all = ids.length && ids.every(id => folded.has(id));
            ids.forEach(id => all ? folded.delete(id) : folded.add(id)); drawDiagram(true);
        });
    }
    const toggleBtn = (key, T) => `<button data-side="${key}"><img src="${GT.logo(T.name)}" alt=""><span>${esc(T.name)}'s tree</span><em>${f1(T.s.value)}</em></button>`;
    const diagramHtml = `<section class="td-panel">
        <div class="td-bar"><div class="td-toggle" id="td-toggle">${toggleBtn('a', A)}${B ? toggleBtn('b', B) : ''}</div>
            <div class="td-zoom"><button data-zoom="out" title="Zoom out (-)">&minus;</button><button data-zoom="in" title="Zoom in (+)">+</button>
                <button data-zoom="fit" title="Fit the whole tree (0)">Fit</button><button id="td-fold-all" title="Fold or unfold every trade">Fold all</button></div></div>
        <div class="td-view" id="td-view" tabindex="0"><div class="td-stage" id="td-stage"></div>
            <div class="td-hint">Drag to move · scroll or pinch to zoom · &minus; on a trade folds its branch · &#8599; opens that deal's own tree</div></div>
        <div class="td-from" id="td-from"></div></section>`;

    content.innerHTML = `<div class="wrap page-pad tt-page">
        <div class="mu-halves tt-halves${B ? '' : ' single'}">${half(A)}${B ? `<div class="mu-vs"><span>VS</span></div>${half(B)}` : ''}</div>
        ${B ? `<div class="mu-split"><i style="flex:${Math.max(A.s.value, 0.1)};background:${A.c}"></i><i style="flex:${Math.max(B.s.value, 0.1)};background:${B.c}"></i></div>
        <div class="mu-result"><span class="mu-result-tag">Tree verdict</span><b>${Math.abs(lead) < 0.05 ? 'Dead even' : `${esc(leader.name)} by ${f1(Math.abs(lead))}`}</b>
            <em>${current ? 'Season in progress: branches still growing' : 'Final: the season is over, every branch has ended'}</em></div>` : ''}
        ${diagramHtml}
        <div class="mu-tiles">
            ${PICKUP ? tile('Trades it led to', allTrades, 'Every later trade that grew out of this pickup')
                     : tile('Trades in the tree', 1 + allTrades, 'The original deal plus every later trade that grew out of it')}
            ${tile('Players', trees.reduce((t, T) => t + T.s.players, 0), 'Every player who passed through either tree')}
            ${tile('Deepest branch', `${deepest} trade${deepest === 1 ? '' : 's'}`, 'The longest chain of trades from the original deal')}
            ${tile(current ? 'Still rostered' : 'Kept to the end', alive, 'Players at the end of a branch who are still (or were last) on the tree owner\'s roster')}
        </div>
        ${trees.some(T => T.s.starts) ? `<section class="db-tile tt-chart-tile"><header><h3>Tree Value Over Time</h3><p>Cumulative started points from each side's tree, week by week</p></header><div class="db-chart" id="tt-chart"></div></section>` : ''}
        <div class="mv-key"><span>Started = points in the tree owner's starting lineup, in weeks their team played</span><span>A branch ends when the player is released or the season ends</span><span>Time runs left to right</span></div>
        <p class="an-note"><a href="${back}?season=${season}">Back to the ${season} trades</a></p></div>`;

    // ---------------------------------------------------------------- value over time
    let chart;
    function drawChart() {
        const el = document.getElementById('tt-chart');
        if (!el) return;
        if (chart) chart.dispose();
        const weeks = [...new Set(trees.flatMap(T => Object.keys(T.s.byWeek).map(Number)))];
        const lo = Math.min(rootA.week || 1, ...weeks), hi = Math.max(lo, ...weeks);
        const xs = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
        const C = { muted: SITE.color('muted'), line: SITE.color('line-strong'), grid: SITE.color('track'), ink: SITE.color('ink') };
        const ax = extra => ({ axisLabel: { color: C.muted, fontSize: 10 }, axisLine: { lineStyle: { color: C.line } }, splitLine: { lineStyle: { color: C.grid } }, ...extra });
        chart = echarts.init(el, null, { renderer: 'canvas' });
        chart.setOption({
            textStyle: { fontFamily: 'Inter, sans-serif' }, animationDuration: 400,
            grid: { left: 46, right: 18, top: 30, bottom: 26 },
            tooltip: { trigger: 'axis', backgroundColor: 'rgba(17,17,17,.92)', borderWidth: 0, textStyle: { color: '#fff', fontSize: 11 } },
            legend: { top: 0, left: 'center', textStyle: { color: C.muted, fontSize: 10 }, itemWidth: 10, itemHeight: 10 },
            xAxis: ax({ type: 'category', data: xs.map(w => postWeek[w] ? `W${w}*` : `W${w}`) }), yAxis: ax({ type: 'value' }),
            series: trees.map(T => { let run = 0; return { name: T.name, type: 'line', step: 'end', symbolSize: 5, itemStyle: { color: T.c }, lineStyle: { color: T.c, width: 2.5 },
                areaStyle: { color: T.c, opacity: 0.08 }, data: xs.map(w => +(run += T.s.byWeek[w] || 0).toFixed(1)) }; })
        });
    }
    drawChart();
    bindViewport();
    drawDiagram(true);
    window.addEventListener('resize', () => start());
    window.addEventListener('themechange', drawChart);
    window.addEventListener('resize', () => chart && chart.resize());
})();
