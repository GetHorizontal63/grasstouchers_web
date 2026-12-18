/* Managers: Matchup Calculator. Any manager's roster from any season-week against any other, or two hand-built rosters.
   Model (tested on every real game 2019-2026, see the How It Works panel):
     player mean   = ESPN's projection for that week (the best single predictor in the test: blending in points per game made
                     it worse); no projection -> PPG to date -> last season's PPG -> the position's average starter.
                     "Season average" (custom rosters) = the season's PPG.
     player spread = SD of his last 16 games (this season before the week + last season), shrunk toward his position's
                     starter SD with the weight of 8 games, then widened by 1.1 (the calibration test's best fit).
     team score    ~ Normal(sum of starter means, sum of starter variances); win chance = P(A - B > 0).
   Player importance, for a starter i on team T with the other team O:
     needs  = his share of closing the gap: his expected score in a game that ends level = mean_i - (mean_T - mean_O) * var_i / (var_T + var_O).
              If every starter on both teams hits his number, the game is a tie; the volatile players carry most of the gap.
     hit    = his chance of scoring at least that
     swing  = T's win chance if he has a good week (80th percentile) minus a bad week (20th percentile) */
(async function () {
    const { esc, url, param } = SITE;
    const content = document.getElementById('content');
    const b = await GT.load();
    const TABS = [['All Managers', 'pages/managers/index.html'], ['Rankings', 'pages/managers/rankings.html'],
                  ['Matchup Calculator', 'pages/managers/matchup-calculator.html'], ['Where We Marched', 'pages/managers/where-we-marched.html'],
                  ['League Overview', 'pages/past-seasons/overview.html']];
    SITE.subHeader({ crumbs: [['Managers', url('pages/managers/index.html')], ['Matchup Calculator']],
                     tabs: TABS.map(([label, href]) => ({ label, href: url(href), active: label === 'Matchup Calculator' })) });
    SITE.hero({ title: 'Matchup Calculator', size: 'short', dots: false, image: 'background-7.png',
                meta: ['Any roster from any week, head to head', 'Win chance · score ranges · what every starter needs to do'] });

    // ---------------------------------------------------------------- model
    const SPREAD = 1.1, SHRINK = 8, HIST = 16, Q80 = 0.8416;
    const erf = x => { const s = Math.sign(x), a = Math.abs(x), k = 1 / (1 + 0.3275911 * a); return s * (1 - (((((1.061405429 * k - 1.453152027) * k) + 1.421413741) * k - 0.284496736) * k + 0.254829592) * k * Math.exp(-a * a)); };
    const Phi = z => 0.5 * (1 + erf(z / Math.SQRT2));
    const pdf = (x, m, s) => Math.exp(-0.5 * ((x - m) / s) ** 2) / (s * Math.sqrt(2 * Math.PI));
    const avg = l => l.length ? l.reduce((t, v) => t + v, 0) / l.length : null;
    const svar = l => { const m = avg(l); return l.reduce((t, v) => t + (v - m) ** 2, 0) / (l.length - 1); };
    const f1 = v => v == null || isNaN(v) ? '-' : (Math.round(v * 10) / 10).toFixed(1);
    const pct = v => `${f1(v * 100)}%`;

    const POS_COLOR = { QB: '#d1495b', RB: '#2e86ab', WR: '#3b7a57', TE: '#edae49', K: '#8e7dbe', P: '#7a8b99', 'D/ST': '#4a4e69', HC: '#c06c84' };
    const SLOT_COLOR = { ...POS_COLOR, FLEX: '#3d7f8c', BE: '#8a9097', IR: '#7b1e2b' };
    const posChip = pos => pos ? `<span class="pchip" style="background:${POS_COLOR[pos] || '#888'}">${esc(pos === 'D/ST' ? 'D' : pos)}</span>` : '';
    const slotChip = s => `<span class="tc-slotchip" style="background:${SLOT_COLOR[s] || '#8a9097'}">${esc(s)}</span>`;
    const SLOT_ORDER = ['QB', 'RB', 'WR', 'TE', 'FLEX', 'D/ST', 'K', 'P', 'HC', 'BE', 'IR'];
    const slotIdx = s => { const i = SLOT_ORDER.indexOf(s); return i < 0 ? 8.5 : i; };

    const [posRows, rosterIdx, rulesRows, gameRows] = await Promise.all([
        GT.query(`SELECT p.position AS pos, AVG(f.actual_points) AS mu, AVG(f.actual_points * f.actual_points) AS m2
                  FROM fantasy_roster_players f JOIN players p ON p.player_id = f.player_id
                  WHERE f.slot_position NOT IN ('BE', 'IR') AND f.actual_points IS NOT NULL GROUP BY p.position`),
        GT.query('SELECT season, week, owner_id AS oid FROM fantasy_rosters'),
        GT.query('SELECT * FROM roster_rules'),
        GT.query(`SELECT m.season, m.week, m.season_period AS period, t.owner_id AS oid, t.opponent_owner_id AS opp, t.team_score AS pf, t.opponent_score AS pa
                  FROM matchups m JOIN matchup_team_stats t ON t.game_id = m.game_id`)
    ]);
    const POS = Object.fromEntries(posRows.filter(r => r.pos).map(r => [r.pos, { mu: r.mu, sd: Math.sqrt(Math.max(1, r.m2 - r.mu * r.mu)) }]));
    const RULES = Object.fromEntries(rulesRows.map(r => [r.season, r]));
    const slotsFor = season => { const RR = RULES[season] || RULES[b.season];
        return [['QB', RR.qb, ['QB']], ['RB', RR.rb, ['RB']], ['WR', RR.wr, ['WR']], ['TE', RR.te, ['TE']], ['FLEX', RR.flex, ['RB', 'WR', 'TE']],
                ['D/ST', RR.dst, ['D/ST']], ['K', RR.k, ['K']], ['P', RR.p, ['P']], ['HC', RR.hc, ['HC']]].filter(s => s[1] > 0); };
    // which manager has a roster in which season / week
    const HAS = {};
    rosterIdx.forEach(r => { ((HAS[r.oid] = HAS[r.oid] || {})[r.season] = HAS[r.oid][r.season] || []).push(r.week); });
    Object.values(HAS).forEach(s => Object.values(s).forEach(w => w.sort((x, y) => x - y)));
    const MGRS = Object.keys(HAS).map(Number).map(id => b.byId[id]).filter(Boolean).sort((x, y) => x.name.localeCompare(y.name));
    const SEASONS = [...new Set(rosterIdx.map(r => r.season))].sort((x, y) => y - x);
    const WEEKS = {};
    rosterIdx.forEach(r => { (WEEKS[r.season] = WEEKS[r.season] || new Set()).add(r.week); });
    const weeksOf = s => [...(WEEKS[s] || [])].sort((x, y) => x - y);
    const realGame = (s, w, oid) => gameRows.find(g => g.season === s && g.week === w && g.oid === oid);

    // every player's weeks in a season (plus the season before, for history), cached per season
    const SDATA = {};
    const seasonData = s => SDATA[s] || (SDATA[s] = GT.query(`
        SELECT w.season, w.week, w.player_id AS id, w.points AS pts, w.projected AS proj, w.opp, p.name, COALESCE(v.pos, p.position) AS pos, p.pro_team AS team
        FROM player_week_points w JOIN players p ON p.player_id = w.player_id
        LEFT JOIN player_values v ON v.player_id = w.player_id AND v.season = w.season
        WHERE w.season IN (?, ?)`, [s - 1, s]).then(rows => {
            const P = {};
            rows.forEach(r => {
                const p = P[r.id] || (P[r.id] = { id: r.id, name: r.name, pos: r.pos, team: r.team, cur: {}, prev: {} });
                (r.season === s ? p.cur : p.prev)[r.week] = { pts: r.pts, proj: r.proj, opp: r.opp };
                if (r.season === s && r.pos) p.pos = r.pos;
            });
            return P;
        }));
    const ROSTERS = {};
    const rosterOf = (s, w, oid) => ROSTERS[`${s}-${w}-${oid}`] || (ROSTERS[`${s}-${w}-${oid}`] = GT.query(`
        SELECT f.player_id AS id, f.slot_position AS slot, f.projected_points AS proj, f.actual_points AS pts, f.injury_status AS inj, f.pro_team AS team,
               p.name, p.position AS pos
        FROM fantasy_rosters r JOIN fantasy_roster_players f ON f.roster_id = r.roster_id LEFT JOIN players p ON p.player_id = f.player_id
        WHERE r.season = ? AND r.week = ? AND r.owner_id = ?`, [s, w, oid]));

    // one player's distribution for a season / week (week 0 = season average)
    function value(P, id, week, info = {}) {
        const p = P[id] || { cur: {}, prev: {} };
        const pos = info.pos || p.pos;
        const pm = POS[pos] || { mu: 8, sd: 7 };
        const played = (o, cut) => Object.entries(o).filter(([w, x]) => (cut == null || Number(w) < cut) && x.pts != null && !(x.pts === 0 && !(x.proj > 0)))
            .sort((x, y) => x[0] - y[0]).map(([, x]) => x.pts);
        const prev = played(p.prev), cur = played(p.cur, week > 0 ? week : null);
        let mu, src;
        const proj = week > 0 ? (info.proj != null ? info.proj : (p.cur[week] || {}).proj) : null;
        if (week > 0 && proj != null) { mu = proj; src = 'ESPN projection'; }
        else if (cur.length) { mu = avg(cur); src = week > 0 ? 'PPG to date (no projection)' : 'Season PPG'; }
        else if (week === 0 && Object.values(p.cur).some(x => x.proj != null)) { mu = avg(Object.values(p.cur).filter(x => x.proj != null).map(x => x.proj)); src = 'Average projection'; }
        else if (prev.length) { mu = avg(prev); src = 'Last season PPG'; }
        else { mu = pm.mu; src = `Average starting ${pos || 'player'}`; }
        const h = [...prev, ...cur].slice(-HIST), n = h.length;
        const v = n > 1 ? ((n - 1) * svar(h) + SHRINK * pm.sd ** 2) / (n - 1 + SHRINK) : pm.sd ** 2;
        const wk = week > 0 ? p.cur[week] || {} : {};
        const actual = week > 0 ? (info.pts != null ? info.pts : wk.pts != null ? wk.pts : null) : null;
        return { id, name: info.name || p.name || `Player ${id}`, pos, team: info.team || null,   // players.pro_team is today's team: wrong for past seasons
             opp: wk.opp || null, mu, sd: Math.sqrt(v) * SPREAD, src, actual, games: n };
    }

    // ---------------------------------------------------------------- state (in the URL, so a matchup can be shared)
    // side: { mode: 'real' | 'custom', oid, season, week, players: [{ id, slot }] (custom) }
    const parseSide = s => {
        if (!s) return null;
        const [mode, oid, season, week, list] = s.split('.');
        const side = { mode: mode === 'c' ? 'custom' : 'real', oid: Number(oid) || 0, season: Number(season), week: Number(week) || 0, players: [] };
        if (side.mode === 'custom') side.players = (list || '').split(',').filter(Boolean).map(x => { const [id, slot] = x.split(':'); return { id: Number(id), slot: decodeURIComponent(slot || 'BE') }; });
        if (!SEASONS.includes(side.season)) return null;
        if (side.mode === 'real' && !((HAS[side.oid] || {})[side.season] || []).includes(side.week)) return null;
        return side;
    };
    const sideStr = s => s.mode === 'real' ? `r.${s.oid}.${s.season}.${s.week}`
        : `c.${s.oid}.${s.season}.${s.week}.${s.players.map(p => `${p.id}:${encodeURIComponent(p.slot)}`).join(',')}`;
    const st = { a: parseSide(param('a')), b: parseSide(param('b')), opt: param('opt') === '1' };
    const sync = () => {
        const u = new URL(location.href);
        u.searchParams.set('a', sideStr(st.a)); u.searchParams.set('b', sideStr(st.b));
        if (st.opt) u.searchParams.set('opt', '1'); else u.searchParams.delete('opt');
        history.replaceState(null, '', u);
    };

    // default: the newest week's closest game on projection
    if (!st.a || !st.b) {
        const played = gameRows.filter(g => g.pf != null && (WEEKS[g.season] || new Set()).has(g.week));
        const last = played.reduce((m, g) => g.season * 100 + g.week > m.season * 100 + m.week ? g : m, played[0]);
        const s = last ? last.season : SEASONS[0], w = last ? last.week : Math.max(...weeksOf(s));
        const P = await seasonData(s);
        const real = gameRows.filter(g => g.season === s && g.week === w && g.oid < g.opp);
        let best = null;
        for (const g of real) {
            const [ra, rb] = await Promise.all([rosterOf(s, w, g.oid), rosterOf(s, w, g.opp)]);
            const tot = r => r.filter(x => !['BE', 'IR'].includes(x.slot)).reduce((t, x) => t + value(P, x.id, w, x).mu, 0);
            const gap = Math.abs(tot(ra) - tot(rb));
            if (!best || gap < best.gap) best = { gap, a: g.oid, b: g.opp };
        }
        const fallback = MGRS.filter(m => (HAS[m.id][s] || []).includes(w));
        st.a = st.a || { mode: 'real', oid: best ? best.a : fallback[0].id, season: s, week: w, players: [] };
        st.b = st.b || { mode: 'real', oid: best ? best.b : fallback[1].id, season: s, week: w, players: [] };
    }

    // ---------------------------------------------------------------- page frame
    const picker = k => `<section class="panel mu-pick" data-side="${k}">
        <div class="mu-pick-head"><span class="mu-pick-tag">Team ${k.toUpperCase()}</span>
            <div class="seg seg-eq mu-mode"><button data-mode="real">Real roster</button><button data-mode="custom">Custom</button></div></div>
        <div class="mu-pick-row">
            <label class="sx-f"><span class="mu-who-label">Manager</span><select class="select mu-oid"></select></label>
            <label class="sx-f"><span>Season</span><select class="select mu-season"></select></label>
            <label class="sx-f"><span>Week</span><select class="select mu-week"></select></label>
        </div>
        <div class="mu-pick-foot">${k === 'a'
            ? '<button class="btn btn-outline mu-swap" type="button">Swap sides</button>'
            : '<button class="btn btn-outline mu-realopp" type="button">Team A\'s real opponent</button>'}
            <span class="mu-pick-note"></span></div>
    </section>`;
    content.innerHTML = `<div class="wrap page-pad">
        <div class="mu-setup">${picker('a')}<div class="mu-vs-mark">VS</div>${picker('b')}</div>
        <div class="db-slicers mu-opts">
            <label class="sx-f"><span>Lineups</span><div class="seg seg-eq" id="mu-opt"><button data-opt="0">As set</button><button data-opt="1">Best projected</button></div></label>
            <span class="mu-opts-note">Real rosters start the lineup the manager set that week. Best projected starts the highest-projected legal lineup from each roster.</span>
        </div>
        <div id="mu-out"><div class="loading">Loading...</div></div></div>`;

    // ---------------------------------------------------------------- controls
    function fillPicker(k) {
        const side = st[k], el = content.querySelector(`.mu-pick[data-side="${k}"]`);
        el.querySelectorAll('.mu-mode button').forEach(x => x.classList.toggle('on', x.dataset.mode === side.mode));
        const custom = side.mode === 'custom';
        el.querySelector('.mu-who-label').textContent = custom ? 'Team logo' : 'Manager';
        const oids = custom ? MGRS : MGRS.filter(m => HAS[m.id]);
        el.querySelector('.mu-oid').innerHTML = (custom ? `<option value="0"${!side.oid ? ' selected' : ''}>Custom team</option>` : '') +
            oids.map(m => `<option value="${m.id}"${m.id === side.oid ? ' selected' : ''}>${esc(m.name)}</option>`).join('');
        const seasons = custom ? SEASONS : SEASONS.filter(s => (HAS[side.oid] || {})[s]);
        el.querySelector('.mu-season').innerHTML = seasons.map(s => `<option value="${s}"${s === side.season ? ' selected' : ''}>${s}</option>`).join('');
        const weeks = custom ? weeksOf(side.season) : (HAS[side.oid] || {})[side.season] || [];
        el.querySelector('.mu-week').innerHTML = (custom ? `<option value="0"${side.week === 0 ? ' selected' : ''}>Season avg</option>` : '') +
            weeks.map(w => `<option value="${w}"${w === side.week ? ' selected' : ''}>Week ${w}</option>`).join('');
        const note = el.querySelector('.mu-pick-note');
        if (k === 'b') {
            const g = st.a.mode === 'real' ? realGame(st.a.season, st.a.week, st.a.oid) : null;
            const btn = el.querySelector('.mu-realopp');
            btn.disabled = !g;
            note.textContent = g ? '' : 'Team A needs a real roster';
        } else note.textContent = custom ? 'Build the roster in the Rosters panel below' : '';
        if (k === 'b' && custom) note.textContent = 'Build the roster in the Rosters panel below';
    }
    // keep a side valid after a control changes (a manager without that season / week moves to their nearest one)
    function fixSide(side) {
        if (side.mode === 'real') {
            const has = HAS[side.oid] || {};
            if (!has[side.season]) side.season = Number(Object.keys(has).sort((x, y) => Math.abs(x - side.season) - Math.abs(y - side.season))[0]);
            const wk = has[side.season] || [];
            if (!wk.includes(side.week)) side.week = wk.reduce((m, w) => Math.abs(w - side.week) < Math.abs(m - side.week) ? w : m, wk[wk.length - 1]);
        } else if (side.week && !weeksOf(side.season).includes(side.week)) side.week = 0;
    }

    // ---------------------------------------------------------------- resolve a side into players + lineup
    async function resolve(side) {
        const P = await seasonData(side.season);
        let rows;
        if (side.mode === 'real') {
            const r = await rosterOf(side.season, side.week, side.oid);
            rows = r.map(x => ({ ...value(P, x.id, side.week, { ...x, pos: (P[x.id] || {}).pos || x.pos }), slot: x.slot, inj: x.inj && !['ACTIVE', 'NORMAL'].includes(x.inj) ? x.inj : null }));
        } else rows = side.players.filter(x => P[x.id]).map(x => ({ ...value(P, x.id, side.week), slot: x.slot, inj: null }));
        const SL = slotsFor(side.season);
        let starters;
        if (st.opt) {                                   // best projected legal lineup from everyone not on IR
            const pool = rows.filter(r => r.slot !== 'IR').sort((x, y) => y.mu - x.mu), used = new Set();
            SL.forEach(([slot, n, ok]) => { for (let i = 0; i < n; i++) { const p = pool.find(x => !used.has(x) && ok.includes(x.pos)); if (p) { used.add(p); p.lslot = slot; } } });
            rows.forEach(r => { if (!used.has(r)) r.lslot = r.slot === 'IR' ? 'IR' : 'BE'; });
            starters = [...used];
        } else {
            rows.forEach(r => { r.lslot = r.slot; });
            starters = rows.filter(r => !['BE', 'IR'].includes(r.slot));
        }
        rows.sort((x, y) => slotIdx(x.lslot) - slotIdx(y.lslot) || y.mu - x.mu);
        starters.sort((x, y) => slotIdx(x.lslot) - slotIdx(y.lslot) || y.mu - x.mu);
        const mgr = b.byId[side.oid];
        const name = mgr ? mgr.name : 'Custom Team';
        const team = mgr ? GT.teamName(b, mgr.name, side.season) : 'Hand-built roster';
        const mu = starters.reduce((t, p) => t + p.mu, 0), v = starters.reduce((t, p) => t + p.sd ** 2, 0);
        const played = side.week > 0 && starters.length && starters.every(p => p.actual != null);
        const when = side.week ? `${side.season} · Week ${side.week}` : `${side.season} · Season average`;
        return { side, name, team, logo: mgr ? GT.logo(mgr.name) : url('assets/logos/logo_2.png'), rows, starters, mu, v, sd: Math.sqrt(v),
                 actual: played ? starters.reduce((t, p) => t + p.actual, 0) : null, when, SL, P };
    }

    // two team colours that read apart: each logo's colour, else the site accent / alt
    const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const dist = (x, y) => Math.hypot(...hexRgb(x).map((v, i) => v - hexRgb(y)[i]));
    async function colours(A, B) {
        const [ca, cb] = await Promise.all([A.side.oid ? GT.logoColor(A.name) : { p: null }, B.side.oid ? GT.logoColor(B.name) : { p: null }]);
        let a = ca.p || SITE.color('accent'), bb = cb.p || SITE.color('alt');
        if (a === bb || dist(a, bb) < 110) bb = dist(a, SITE.color('alt')) < 110 ? SITE.color('accent') : SITE.color('alt');
        if (dist(a, bb) < 110) bb = '#7a7a7a';
        return [a, bb];
    }

    // ---------------------------------------------------------------- render
    let token = 0;
    async function render() {
        const my = ++token;
        sync(); fillPicker('a'); fillPicker('b');
        content.querySelectorAll('#mu-opt button').forEach(x => x.classList.toggle('on', (x.dataset.opt === '1') === st.opt));
        const [A, B] = await Promise.all([resolve(st.a), resolve(st.b)]);
        if (my !== token) return;
        const [ca, cb] = await colours(A, B);
        if (my !== token) return;
        A.c = ca; B.c = cb;
        const out = document.getElementById('mu-out');
        if (!A.starters.length || !B.starters.length) {
            out.innerHTML = `${rostersPanel(A, B)}<section class="panel mu-empty"><h3 class="panel-title">Add starters to both teams</h3>
                <p class="muted">A custom roster needs at least one starter before the odds can be worked out. Search for players in the Rosters panel.</p></section>`;
            return;
        }
        const S = Math.sqrt(A.v + B.v), dm = A.mu - B.mu, pA = Phi(dm / S);
        A.p = pA; B.p = 1 - pA;
        importance(A, B, dm, S); importance(B, A, -dm, S);
        LAST_FAV = dm >= 0 ? A : B;
        const pClose = Phi((10 - dm) / S) - Phi((-10 - dm) / S);
        const g = st.a.mode === 'real' && st.b.mode === 'real' && st.a.season === st.b.season && st.a.week === st.b.week
            ? gameRows.find(x => x.season === st.a.season && x.week === st.a.week && x.oid === st.a.oid && x.opp === st.b.oid) : null;
        out.innerHTML = verdict(A, B, dm, pClose, g) + chartPanel(A, B) + importancePanel(A, B) + rostersPanel(A, B) + methodPanel();
        wireChart(A, B); wireCurves();
    }

    function importance(T, O, dm, S) {
        T.starters.forEach(p => {
            const rest = Math.sqrt(Math.max(1e-6, S * S - p.sd * p.sd));
            p.winAt = x => Phi((dm - p.mu + x) / rest);
            p.need = p.mu - dm * p.sd * p.sd / (S * S);
            p.hit = 1 - Phi((p.need - p.mu) / p.sd);
            p.swing = p.winAt(p.mu + Q80 * p.sd) - p.winAt(p.mu - Q80 * p.sd);
        });
    }

    // ---------------------------------------------------------------- verdict
    function verdict(A, B, dm, pClose, g) {
        const fav = dm >= 0 ? A : B, dog = fav === A ? B : A;
        const half = (T, other) => `<div class="mu-half" style="--tc:${T.c}">
            <img class="mu-half-wm" src="${T.logo}" alt="">
            <div class="mu-half-logo"><img src="${T.logo}" alt=""></div>
            <div class="mu-half-txt"><span class="mu-half-when">${esc(T.when)}${T.side.mode === 'custom' ? ' · Custom' : ''}</span>
                <b class="mu-half-name">${esc(T.name)}</b><span class="mu-half-team">${esc(T.team)}</span></div>
            <div class="mu-half-num"><span>Win chance</span><b>${pct(T.p)}</b><em>Projected ${f1(T.mu)}${T.actual != null ? ` · Scored ${f1(T.actual)}` : ''}</em></div>
        </div>`;
        let result = '';
        if (A.actual != null && B.actual != null) {
            const winner = A.actual > B.actual ? A : B.actual > A.actual ? B : null;
            const upset = winner && winner === dog && Math.abs(dm) >= 0.05;
            result = `<div class="mu-result ${upset ? 'upset' : ''}"><span class="mu-result-tag">${g ? 'Real game' : st.opt ? 'What these lineups scored' : 'What these lineups scored'}</span>
                <b>${esc(A.name)} ${f1(A.actual)} - ${f1(B.actual)} ${esc(B.name)}</b>
                <em>${!winner ? 'A tie' : upset ? `Upset: ${esc(winner.name)} won with a ${pct(winner.p)} chance` : `${esc(winner.name)} won as the ${pct(winner.p)} favourite`}</em></div>`;
        } else if (g && g.pf != null) result = `<div class="mu-result"><span class="mu-result-tag">Real game</span><b>${esc(A.name)} ${f1(g.pf)} - ${f1(g.pa)} ${esc(B.name)}</b><em>Final score</em></div>`;
        const tiles = [
            ['Spread', Math.abs(dm) < 0.05 ? 'Pick\'em' : `${esc(fav.name)} -${f1(Math.abs(dm))}`, 'How many points the favourite is projected to win by'],
            ['Upset chance', pct(dog.p), `The chance ${dog.name} wins anyway`],
            ['Decided by under 10', pct(pClose), 'The chance the final margin is less than 10 points either way'],
            ['Projected total', f1(A.mu + B.mu), 'Both teams\' projected scores added together']
        ];
        return `<section class="mu-verdict">
            <div class="mu-halves">${half(A, B)}<div class="mu-vs"><span>VS</span></div>${half(B, A)}</div>
            <div class="mu-split"><i style="width:${A.p * 100}%;background:${A.c}"></i><i style="width:${B.p * 100}%;background:${B.c}"></i></div>
            ${result}
            <div class="stat-tiles mu-tiles">${tiles.map(([l, v, tip]) => `<div class="stat-tile" data-tip="${esc(tip)}"><span class="mu-tile-l">${l}</span><b class="mu-tile-v">${v}</b></div>`).join('')}</div>
        </section>`;
    }

    // ---------------------------------------------------------------- score distribution chart
    let CH = null;
    function chartPanel(A, B) {
        const W = 1000, H = 280, L = 46, R = 16, T = 18, Bm = 34;
        const lo = Math.max(0, Math.min(A.mu - 3.2 * A.sd, B.mu - 3.2 * B.sd)), hi = Math.max(A.mu + 3.2 * A.sd, B.mu + 3.2 * B.sd);
        const peak = Math.max(pdf(A.mu, A.mu, A.sd), pdf(B.mu, B.mu, B.sd));
        const X = x => L + (x - lo) / (hi - lo) * (W - L - R), Y = y => H - Bm - y / peak * (H - T - Bm) * 0.92;
        const curve = Tm => { const pts = []; for (let i = 0; i <= 160; i++) { const x = lo + (hi - lo) * i / 160; pts.push(`${X(x).toFixed(1)},${Y(pdf(x, Tm.mu, Tm.sd)).toFixed(1)}`); } return pts; };
        const area = Tm => `M${X(lo)},${Y(0)} L${curve(Tm).join(' L')} L${X(hi)},${Y(0)} Z`;
        const line = Tm => `M${curve(Tm).join(' L')}`;
        const step = (hi - lo) > 160 ? 25 : 20, ticks = [];
        for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(t);
        // the middle 80% of each team's likely scores as a band under the axis
        const band = (Tm, i) => { const a = Tm.mu - 1.2816 * Tm.sd, z = Tm.mu + 1.2816 * Tm.sd; return `<rect x="${X(Math.max(lo, a))}" y="${H - Bm + 6 + i * 8}" width="${X(Math.min(hi, z)) - X(Math.max(lo, a))}" height="5" rx="2.5" fill="${Tm.c}"/>`; };
        const meanMark = Tm => `<line x1="${X(Tm.mu)}" x2="${X(Tm.mu)}" y1="${Y(0)}" y2="${Y(pdf(Tm.mu, Tm.mu, Tm.sd))}" stroke="${Tm.c}" stroke-width="2" stroke-dasharray="4 3"/>`;
        const actMark = Tm => Tm.actual == null ? '' : `<circle cx="${X(Math.min(hi, Math.max(lo, Tm.actual)))}" cy="${Y(pdf(Math.min(hi, Math.max(lo, Tm.actual)), Tm.mu, Tm.sd))}" r="6" fill="${Tm.c}" stroke="var(--surface)" stroke-width="2"/>`;
        CH = { X, lo, hi, L, R, W, H, T, Bm };
        const range = Tm => `${f1(Math.max(0, Tm.mu - 1.2816 * Tm.sd))}-${f1(Tm.mu + 1.2816 * Tm.sd)}`;
        return `<section class="panel mu-chart-panel">
            <div class="panel-head"><div><div class="eyebrow">Each team's likely scores</div><h3 class="panel-title">Score Distributions</h3></div>
                <div class="mu-legend">${[A, B].map(Tm => `<span><i style="background:${Tm.c}"></i>${esc(Tm.name)} · ${f1(Tm.mu)} projected · 80% range ${range(Tm)}${Tm.actual != null ? ` · scored ${f1(Tm.actual)}` : ''}</span>`).join('')}</div></div>
            <div class="mu-chart" id="mu-chart">
                <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Score distributions">
                    ${ticks.map(t => `<line x1="${X(t)}" x2="${X(t)}" y1="${T}" y2="${H - Bm}" class="mu-grid"/>`).join('')}
                    <path d="${area(A)}" fill="${A.c}" fill-opacity=".16"/><path d="${area(B)}" fill="${B.c}" fill-opacity=".16"/>
                    <path d="${line(A)}" fill="none" stroke="${A.c}" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
                    <path d="${line(B)}" fill="none" stroke="${B.c}" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
                    ${meanMark(A)}${meanMark(B)}
                    <line x1="${L}" x2="${W - R}" y1="${H - Bm}" y2="${H - Bm}" class="mu-axis"/>
                    ${band(A, 0)}${band(B, 1)}
                    ${actMark(A)}${actMark(B)}
                    <line class="mu-cross" id="mu-cross" x1="0" x2="0" y1="${T}" y2="${H - Bm}"/>
                </svg>
                <div class="mu-ticks">${ticks.map(t => `<span style="left:${X(t) / W * 100}%">${t}</span>`).join('')}</div>
                <div class="mu-tip" id="mu-tip"></div>
            </div>
            <p class="mu-foot">Curves: how likely each final score is. Dashed line: projection. Bars under the axis: the middle 80% of likely scores.${A.actual != null || B.actual != null ? ' Dot: the actual score.' : ''} Hover for the chance of reaching any score.</p>
        </section>`;
    }
    function wireChart(A, B) {
        const box = document.getElementById('mu-chart'); if (!box) return;
        const tip = document.getElementById('mu-tip'), cross = document.getElementById('mu-cross');
        box.addEventListener('mousemove', e => {
            const r = box.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width * CH.W;
            if (fx < CH.L || fx > CH.W - CH.R) { tip.classList.remove('on'); cross.style.opacity = 0; return; }
            const x = CH.lo + (fx - CH.L) / (CH.W - CH.L - CH.R) * (CH.hi - CH.lo);
            cross.setAttribute('x1', fx); cross.setAttribute('x2', fx); cross.style.opacity = 1;
            tip.innerHTML = `<b>${f1(x)} points or more</b>${[A, B].map(Tm => `<span><i style="background:${Tm.c}"></i>${esc(Tm.name)}<em>${pct(1 - Phi((x - Tm.mu) / Tm.sd))}</em></span>`).join('')}`;
            tip.classList.add('on');
            const left = e.clientX - r.left;
            tip.style.left = `${left + 14 + tip.offsetWidth > r.width ? left - tip.offsetWidth - 14 : left + 14}px`;
        });
        box.addEventListener('mouseleave', () => { tip.classList.remove('on'); cross.style.opacity = 0; });
    }

    // ---------------------------------------------------------------- player importance
    let CV = null, LAST_FAV = null;
    function importancePanel(A, B) {
        const all = [...A.starters, ...B.starters];
        const lo = Math.min(0, ...all.map(p => p.mu - 2.5 * p.sd)), hi = Math.max(...all.map(p => p.mu + 2.8 * p.sd));
        const CW = 160, CHh = 46;
        const X = x => (Math.min(hi, Math.max(lo, x)) - lo) / (hi - lo) * CW;
        CV = { lo, hi, CW, X };
        const n = Math.max(A.starters.length, B.starters.length);
        const curve = (p, c) => {
            const peak = pdf(p.mu, p.mu, p.sd), Y = y => CHh - 2 - y / peak * (CHh - 8);
            const pts = x => `${X(x).toFixed(1)},${Y(pdf(x, p.mu, p.sd)).toFixed(1)}`;
            const xs = []; for (let i = 0; i <= 80; i++) xs.push(lo + (hi - lo) * i / 80);
            const full = `M${X(lo)},${Y(0)} L${xs.map(pts).join(' L')} L${X(hi)},${Y(0)} Z`;
            const from = Math.max(lo, Math.min(hi, p.need));
            const right = xs.filter(x => x > from);
            const shade = from >= hi ? '' : `M${X(from)},${Y(0)} L${pts(from)} L${right.map(pts).join(' L')} L${X(hi)},${Y(0)} Z`;
            const needX = X(p.need), off = p.need < lo ? 'lo' : p.need > hi ? 'hi' : '';
            return `<svg class="mu-curve" width="${CW}" height="${CHh}" viewBox="0 0 ${CW} ${CHh}" data-pid="${p.side}-${p.id}">
                <path d="${full}" class="mu-curve-bg"/>
                ${shade ? `<path d="${shade}" fill="${c}" fill-opacity=".38"/>` : ''}
                <path d="M${xs.map(pts).join(' L')}" fill="none" stroke="${c}" stroke-width="1.6"/>
                <line x1="${X(p.mu)}" x2="${X(p.mu)}" y1="${Y(peak)}" y2="${CHh - 2}" class="mu-c-proj"/>
                <line x1="${needX}" x2="${needX}" y1="3" y2="${CHh - 2}" class="mu-c-need${off ? ' off' : ''}"/>
                ${p.actual != null ? `<circle cx="${X(p.actual)}" cy="${CHh - 5}" r="4.5" fill="${p.actual >= p.need ? 'var(--win)' : 'var(--loss)'}" stroke="var(--surface)" stroke-width="1.5"/>` : ''}
                <line class="mu-c-hover" x1="0" x2="0" y1="0" y2="${CHh}"/>
            </svg>`;
        };
        const maxSwing = Math.max(0.01, ...all.map(p => p.swing));
        const card = T => {
            T.starters.forEach(p => { p.side = T === A ? 'a' : 'b'; });
            const rows = T.starters.map(p => {                      // lineup slot order, as set
                const needTxt = f1(p.need);
                return `<div class="mu-imp-row">
                    <span class="mu-imp-slot">${slotChip(p.lslot)}</span>
                    <span class="mu-imp-name"><b>${esc(p.name)}</b><small>${posChip(p.pos)} ${esc(p.opp ? `vs ${p.opp}` : p.team || '')}</small></span>
                    ${curve(p, T.c)}
                    <span class="mu-imp-n" data-tip="${esc(`${p.name} is projected for ${f1(p.mu)} (${p.src}). His share of ${T === LAST_FAV ? 'protecting the lead' : 'closing the gap'} is ${needTxt}: if every starter on both teams hits his number, the game ends level. On his own, ${needTxt} gives ${T.name} a ${pct(p.winAt(p.need))} win chance.`)}"><b>${needTxt}</b><small>proj ${f1(p.mu)}</small></span>
                    <span class="mu-imp-n" data-tip="${esc(`The chance ${p.name} scores ${needTxt} or more.`)}"><b>${pct(p.hit)}</b><small>${p.actual != null ? `scored ${f1(p.actual)}` : '&nbsp;'}</small></span>
                    <span class="mu-imp-sw" data-tip="${esc(`${T.name}'s win chance if ${p.name} has a good week (${f1(p.mu + Q80 * p.sd)}, 80th percentile): ${pct(p.winAt(p.mu + Q80 * p.sd))}. A bad week (${f1(Math.max(0, p.mu - Q80 * p.sd))}, 20th percentile): ${pct(p.winAt(p.mu - Q80 * p.sd))}.`)}">
                        <b>${f1(p.swing * 100)}</b><i><em style="width:${p.swing / maxSwing * 100}%;background:${T.c}"></em></i></span>
                </div>`;
            });
            while (rows.length < n) rows.push('<div class="mu-imp-row mu-imp-blank"></div>');
            return `<div class="mu-imp-card" style="--tc:${T.c}">
                <div class="mu-imp-head"><img src="${T.logo}" alt=""><div><b>${esc(T.name)}</b><small>${pct(T.p)} to win · projected ${f1(T.mu)}</small></div></div>
                <div class="mu-imp-cols"><span>Slot</span><span>Player</span><span>Distribution</span>
                    <span data-tip="His share of the gap: if every starter on both teams hits his number, the game ends level. Volatile players carry more of it.">Needs</span>
                    <span data-tip="The chance he scores at least what he needs">Odds</span>
                    <span data-tip="Win chance points between his good week (80th percentile) and bad week (20th percentile): how much the game rides on him">Swing</span></div>
                ${rows.join('')}</div>`;
        };
        return `<section class="panel mu-imp-panel">
            <div class="panel-head"><div><div class="eyebrow">Every starter: what he needs and how much the game rides on him</div><h3 class="panel-title">Player Importance</h3></div>
                <div class="mu-legend mu-legend-sm"><span><i class="mu-lg-shade"></i>Scores that put his team ahead</span><span><i class="mu-lg-need"></i>Needs</span><span><i class="mu-lg-proj"></i>Projection</span>${all.some(p => p.actual != null) ? '<span><i class="mu-lg-dot"></i>Actual (green = met it)</span>' : ''}</div></div>
            <div class="mu-imp-grid">${card(A)}${card(B)}</div>
            <p class="mu-foot">Needs: each starter's share of the ${f1(Math.abs(A.mu - B.mu))}-point spread. If every starter on both teams hits his number, the game ends level, so the underdog's players need more than their projections and the favourite's can fall a little short. The spread is shared by how unpredictable each player is: a boom-or-bust receiver carries more of it than a kicker. Shaded: the scores at or above his number. Hover a curve to see the win chance if he alone scores any amount.</p>
        </section>`;
    }
    function wireCurves() {
        const tip = document.getElementById('mu-ctip') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'mu-ctip', className: 'mu-tip mu-ctip' }));
        const find = key => { const [s, id] = key.split('-'); return (s === 'a' ? LAST.A : LAST.B).starters.find(p => String(p.id) === id); };
        content.querySelectorAll('.mu-curve').forEach(svg => {
            const p = find(svg.dataset.pid), hov = svg.querySelector('.mu-c-hover');
            svg.addEventListener('mousemove', e => {
                const r = svg.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width * CV.CW;
                const x = CV.lo + fx / CV.CW * (CV.hi - CV.lo);
                hov.setAttribute('x1', fx); hov.setAttribute('x2', fx); hov.style.opacity = 1;
                tip.innerHTML = `<b>If ${esc(p.name)} scores ${f1(x)}</b><span>Win chance<em>${pct(p.winAt(x))}</em></span><span>Chance he gets there<em>${pct(1 - Phi((x - p.mu) / p.sd))}</em></span>`;
                tip.classList.add('on');
                const left = e.clientX + 16 + 230 > window.innerWidth ? e.clientX - 246 : e.clientX + 16;
                tip.style.left = `${left}px`; tip.style.top = `${e.clientY - 30}px`;
            });
            svg.addEventListener('mouseleave', () => { tip.classList.remove('on'); hov.style.opacity = 0; });
        });
    }

    // ---------------------------------------------------------------- rosters (editable when custom)
    let LAST = {};
    function rostersPanel(A, B) {
        LAST = { A, B };
        const lists = [A, B].map(T => {
            const custom = T.side.mode === 'custom';
            const k = T === A ? 'a' : 'b';
            const SL = T.SL, cap = Object.fromEntries(SL.map(([s, n]) => [s, n]));
            const opts = p => {
                const ok = [...SL.filter(([, , pos]) => pos.includes(p.pos)).map(([s]) => s), 'BE', 'IR'];
                return ok.map(s => `<option value="${s}"${s === p.slot ? ' selected' : ''}>${s}</option>`).join('');
            };
            const row = p => `<tr class="${['BE', 'IR'].includes(p.lslot) ? 'mu-bench' : ''}">
                <td>${slotChip(p.lslot)}</td>
                <td class="mu-pl"><span>${posChip(p.pos)}<b>${esc(p.name)}</b>${p.inj ? ` <em class="tc-tag" title="${esc(p.inj)}">${esc(p.inj[0])}</em>` : ''}</span></td>
                <td>${esc(p.opp || p.team || '')}</td>
                <td class="num">${f1(p.mu)}</td>
                <td class="num muted">${f1(Math.max(0, p.mu - 1.2816 * p.sd))}-${f1(p.mu + 1.2816 * p.sd)}</td>
                <td class="num">${p.actual != null ? f1(p.actual) : '-'}</td>
                ${custom ? `<td><div class="mu-edit"><select class="mu-slot" data-side="${k}" data-id="${p.id}">${opts(p)}</select><button class="mu-del" data-side="${k}" data-id="${p.id}" aria-label="Remove ${esc(p.name)}">&times;</button></div></td>` : ''}
            </tr>`;
            // over-full slots in a custom roster
            const over = custom ? Object.entries(cap).filter(([s, n]) => T.rows.filter(r => r.slot === s).length > n).map(([s]) => s) : [];
            return { T, k, custom, rows: T.rows.map(row), over };
        });
        const n = Math.max(...lists.map(l => l.rows.length), 1);
        const anyCustom = lists.some(l => l.custom);
        const table = l => {
            const rows = l.rows.slice();
            while (rows.length < n) rows.push(`<tr class="mu-pad"><td colspan="${anyCustom ? 7 : 6}"></td></tr>`);
            return `<div class="mu-roster">
                <div class="mu-rhead"><img src="${l.T.logo}" alt=""><div><h3 class="panel-title">${esc(l.T.name)}</h3><small>${esc(l.T.when)}${l.custom ? ' · Custom roster' : ''}</small></div></div>
                <div class="mu-add">${l.custom ? `<input class="mu-search" data-side="${l.k}" list="mu-dl-${l.k}" placeholder="Add a player: type a name" autocomplete="off">
                    <datalist id="mu-dl-${l.k}"></datalist><button class="btn btn-outline mu-clear" data-side="${l.k}" type="button">Clear</button>`
                    : `<button class="btn btn-outline mu-tocustom" data-side="${l.k}" type="button">Edit this roster</button><span class="muted">Copies it into a custom roster you can change</span>`}</div>
                <div class="mu-over">${l.over.length ? `Too many in ${l.over.join(', ')}: the extra starters still count` : ''}</div>
                <table class="data-table mu-table"><colgroup><col style="width:50px"><col><col style="width:62px"><col style="width:52px"><col style="width:86px"><col style="width:52px">${anyCustom ? '<col style="width:104px">' : ''}</colgroup>
                    <thead><tr><th>Slot</th><th>Player</th><th>Opp</th><th class="num">Proj</th><th class="num" data-tip="The middle 80% of his likely scores">Range</th><th class="num">Pts</th>${anyCustom ? '<th></th>' : ''}</tr></thead>
                    <tbody>${rows.join('')}</tbody></table></div>`;
        };
        return `<section class="panel mu-rosters" id="mu-rosters"><div class="panel-head"><div><div class="eyebrow">Starters, bench and IR</div><h3 class="panel-title">Rosters</h3></div></div>
            <div class="mu-roster-grid">${lists.map(table).join('')}</div></section>`;
    }
    // player search lists, filled after render (a season's pool)
    async function fillSearch() {
        for (const k of ['a', 'b']) {
            const dl = document.getElementById(`mu-dl-${k}`); if (!dl) continue;
            const P = await seasonData(st[k].season);
            const have = new Set(st[k].players.map(p => p.id));
            const pool = Object.values(P).filter(p => POS_COLOR[p.pos] && !have.has(p.id) && Object.values(p.cur).some(x => x.pts || x.proj))
                .sort((x, y) => x.name.localeCompare(y.name));
            dl.innerHTML = pool.map(p => `<option value="${esc(`${p.name} · ${p.pos} · ${p.team || 'FA'}`)}"></option>`).join('');
            dl._map = new Map(pool.map(p => [`${p.name} · ${p.pos} · ${p.team || 'FA'}`, p]));
        }
    }
    function autoSlot(side, pos) {
        const SL = slotsFor(side.season);
        for (const [s, n, ok] of SL) if (s !== 'FLEX' && ok.includes(pos) && side.players.filter(p => p.slot === s).length < n) return s;
        const flex = SL.find(s => s[0] === 'FLEX');
        if (flex && flex[2].includes(pos) && side.players.filter(p => p.slot === 'FLEX').length < flex[1]) return 'FLEX';
        return 'BE';
    }
    async function toCustom(k) {
        const side = st[k];
        if (side.mode === 'custom') return;
        const r = side.mode === 'real' ? await rosterOf(side.season, side.week, side.oid) : [];
        st[k] = { mode: 'custom', oid: side.oid, season: side.season, week: side.week, players: r.map(x => ({ id: x.id, slot: x.slot })) };
    }

    // ---------------------------------------------------------------- events
    const go = async () => { await render(); fillSearch(); };
    content.addEventListener('click', async e => {
        const t = e.target;
        const pick = t.closest('.mu-pick');
        const modeBtn = t.closest('.mu-mode button');
        if (modeBtn && pick) {
            const k = pick.dataset.side;
            if (modeBtn.dataset.mode === 'custom') await toCustom(k);
            else if (st[k].mode !== 'real') { st[k] = { mode: 'real', oid: st[k].oid || MGRS[0].id, season: st[k].season, week: st[k].week || 1, players: [] }; fixSide(st[k]); }
            return go();
        }
        if (t.closest('.mu-swap')) { [st.a, st.b] = [st.b, st.a]; return go(); }
        if (t.closest('.mu-realopp')) {
            const g = realGame(st.a.season, st.a.week, st.a.oid);
            if (g) { st.b = { mode: 'real', oid: g.opp, season: st.a.season, week: st.a.week, players: [] }; fixSide(st.b); return go(); }
        }
        const opt = t.closest('#mu-opt button');
        if (opt) { st.opt = opt.dataset.opt === '1'; return go(); }
        const toc = t.closest('.mu-tocustom');
        if (toc) { await toCustom(toc.dataset.side); return go(); }
        const clr = t.closest('.mu-clear');
        if (clr) { st[clr.dataset.side].players = []; return go(); }
        const del = t.closest('.mu-del');
        if (del) { const s = st[del.dataset.side]; s.players = s.players.filter(p => p.id !== Number(del.dataset.id)); return go(); }
    });
    content.addEventListener('change', e => {
        const t = e.target, pick = t.closest('.mu-pick');
        if (pick) {
            const side = st[pick.dataset.side];
            if (t.classList.contains('mu-oid')) side.oid = Number(t.value);
            if (t.classList.contains('mu-season')) side.season = Number(t.value);
            if (t.classList.contains('mu-week')) side.week = Number(t.value);
            fixSide(side);
            return go();
        }
        if (t.classList.contains('mu-slot')) {
            const s = st[t.dataset.side], p = s.players.find(x => x.id === Number(t.dataset.id));
            if (p) { p.slot = t.value; go(); }
            return;
        }
        if (t.classList.contains('mu-search')) {
            const dl = document.getElementById(`mu-dl-${t.dataset.side}`), p = dl && dl._map && dl._map.get(t.value);
            if (!p) return;
            const side = st[t.dataset.side];
            t.value = '';
            if (side.players.some(x => x.id === p.id)) return;
            side.players.push({ id: p.id, slot: autoSlot(side, p.pos) });
            go();
        }
    });

    // ---------------------------------------------------------------- how it works
    function methodPanel() {
        return `<section class="panel mu-method"><div class="eyebrow">The model</div><h3 class="panel-title">How It Works</h3>
            <div class="mu-method-grid">
                <div><b>Each player</b><p>His expected score is ESPN's projection for that week. With no projection, it falls back to his points per game so far, then last season's, then an average starter at his position. "Season average" rosters use the season's points per game. His spread comes from his last 16 games, steadied by his position's typical spread, so a player with three games doesn't get a wild range.</p></div>
                <div><b>Each team</b><p>A team's score is the sum of its starters, with their spreads combined. The win chance is the chance one team's score beats the other's. Rosters from different seasons are each scored under their own season's rules and lineup slots.</p></div>
                <div><b>Tested on real games</b><p>Checked against all 1,019 decided head-to-head games from 2019 to 2026 (as of December 2026): favourites given 60-70% won 68.5% of the time, and those given 70-80% won 72.5%. Projections alone beat any blend with points per game. It scores 0.228 on the Brier scale, where always saying 50% scores 0.250. Fantasy football is noisy: even a 70% favourite loses about one week in four.</p></div>
            </div></section>`;
    }

    go();
})();
