/* Player profile: Stats, Highlights, Achievements, Game History */
(async function () {
    const { esc, url, param } = SITE;
    const page = document.body.dataset.page;
    const content = document.getElementById('content');
    await GT.load();
    const id = param('id') || localStorage.getItem('gt-last-player');
    if (!id) { location.href = url('pages/players/index.html'); return; }
    let p, games;
    try { [p, games] = await Promise.all([PS.player(id), PS.games()]); }
    catch (_) { content.innerHTML = '<div class="wrap"><div class="panel">This player could not be loaded.</div></div>'; return; }
    localStorage.setItem('gt-last-player', id);
    document.title = `${p.name} - Grass Touchers FFL`;

    const rows = p.games.map(r => ({ r, g: games[r.g] })).filter(x => x.g);
    const real = rows.filter(x => x.g.type !== 'PRE');
    const last = rows[rows.length - 1];
    const team = last ? last.r.tm : '';
    const bio = p.bio || {};
    const cols = PS.cols(p.pos);

    SITE.subHeader({ crumbs: [['Players', url('pages/players/index.html')], [p.name]],
                     tabs: SITE.sectionTabs('players', page, id),
                     action: { id: 'compare', label: 'Find Players' } });
    document.getElementById('compare').addEventListener('click', () => { location.href = url('pages/players/index.html'); });
    const seasonsPlayed = [...new Set(real.map(x => x.g.season))].sort((a, b) => b - a);
    const cur = seasonsPlayed[0];
    const curRows = real.filter(x => x.g.season === cur);
    const sumBy = (list, k) => list.reduce((a, x) => a + (x.r[k] || 0), 0);
    const height = bio.height ? `${Math.floor(bio.height / 12)}'${bio.height % 12}"` : '';
    SITE.hero({
        title: p.name, logo: PS.nflLogo(team), size: page === 'stats' ? '' : 'compact', dots: page === 'stats',
        // ESPN's cut-out headshot (same ESPN player id); D/ST units have none, so they get nothing
        portrait: p.pos === 'D/ST' ? '' : `https://a.espncdn.com/i/headshots/nfl/players/full/${encodeURIComponent(id)}.png`,
        image: `background-${(Number(String(id).replace('-', '')) % 18) + 1}.png`,
        meta: [[p.pos, team, height, bio.weight ? bio.weight + ' lb' : ''].filter(Boolean).join(' · '),
               [bio.draft_year ? `Drafted ${bio.draft_year}${bio.draft_round ? ` Rd ${bio.draft_round}, #${bio.draft_pick}` : ''}` : (bio.rookie_season ? `Undrafted · ${bio.rookie_season}` : ''), bio.college].filter(Boolean).join(' · '),
               cur ? `${cur}: ${GT.pts(sumBy(curRows, 'fpts'))} fantasy pts in ${curRows.length} games` : '']
    });

    const gameLine = ({ r, g }) => {
        const s = PS.side(r, g);
        const res = s.us == null ? '' : `${s.us > s.them ? 'W' : s.us < s.them ? 'L' : 'T'} ${s.us}-${s.them}`;
        return { s, res };
    };
    const statLine = r => cols.map(([h, k]) => r[k] ? `${r[k]} ${h.toLowerCase()}` : '').filter(Boolean).slice(0, 4).join(' · ');
    const kv = (l, v) => `<li><span>${l}</span><b>${v}</b></li>`;
    const tile = (v, l, s = '') => `<div class="stat-tile"><div class="v">${v}</div><div class="l">${l}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;

    // ============================================================ STATS (overview)
    async function stats() {
        const league = await PS.leagueHistory(id);
        const recent = real.slice(-6).reverse();
        const ppg = real.length ? sumBy(real, 'fpts') / real.length : 0;
        const best = real.reduce((m, x) => (x.r.fpts || 0) > (m ? m.r.fpts : -1) ? x : m, null);
        const bySeason = seasonsPlayed.map(s => {
            const list = real.filter(x => x.g.season === s);
            const tot = {}; cols.forEach(([, k]) => { tot[k] = sumBy(list, k); });
            return { s, list, tot, fp: sumBy(list, 'fpts'), teams: [...new Set(list.map(x => x.r.tm))].join(', ') };
        });
        content.innerHTML = `<div class="wrap page-pad">
            <div class="card-row">
                <div class="card"><div class="card-head"><span class="card-title">Recent Games</span></div><div class="card-body">
                    <ul class="mini-list">${recent.map(x => { const { s } = gameLine(x);
                        return `<li><img src="${PS.nflLogo(s.opp)}" alt=""><span>${s.home ? 'vs' : '@'} ${esc(s.opp)}</span><span class="when">${GT.fmtDate(new Date(x.g.kickoff))}</span><span class="res">${GT.pts(x.r.fpts)}</span></li>`; }).join('')}</ul>
                    </div><a class="card-link" href="${url(`pages/players/game-history.html?id=${id}`)}">Game history</a></div>
                <div class="card"><div class="card-head"><span class="card-title">${cur || ''} Season</span></div><div class="card-body">
                    <ul class="kv">${kv('Games', curRows.length)}${kv('Fantasy points', GT.pts(sumBy(curRows, 'fpts')))}
                        ${cols.slice(0, 5).map(([h, k]) => kv(h, sumBy(curRows, k))).join('')}</ul>
                    </div><a class="card-link" href="#seasons">All seasons</a></div>
                <div class="card"><div class="card-head"><span class="card-title">In the League</span></div><div class="card-body">
                    ${league.length ? `<table class="mini-table"><thead><tr><th>Manager</th><th>Yr</th><th>Starts</th><th>Pts</th></tr></thead><tbody>
                        ${league.slice(0, 7).map(l => `<tr><td>${esc(l.owner)}</td><td>${l.season}</td><td>${l.starts}</td><td>${Math.round(l.pts)}</td></tr>`).join('')}</tbody></table>`
                        : '<div class="card-empty">Never rostered in the league.</div>'}
                    </div><a class="card-link" href="${url('pages/managers/index.html')}">Managers</a></div>
                <div class="card"><div class="card-head"><span class="card-title">Career</span></div><div class="card-body">
                    <ul class="kv">${kv('Games (reg + post)', real.length)}${kv('Fantasy points', GT.pts(sumBy(real, 'fpts')))}${kv('Per game', GT.pts(ppg))}
                        ${kv('Best game', best ? `${GT.pts(best.r.fpts)} · ${best.g.season} ${PS.typeLabel(best.g)}` : '-')}
                        ${kv('Preseason games', rows.length - real.length)}</ul>
                    </div><a class="card-link" href="${url(`pages/players/achievements.html?id=${id}`)}">Achievements</a></div>
            </div>
            <div class="panel" id="timeline" style="margin-top:44px"></div>
            <div class="panel" id="seasons"><div class="panel-head"><h3 class="panel-title">Season by Season</h3><span class="muted">Regular season + playoffs</span></div>
                <div class="table-scroll"><table class="data-table" style="min-width:760px">${SITE.cols('8%', '13%', '6%', ...cols.map(() => (52 / cols.length).toFixed(2) + '%'), '11%', '10%')}<thead><tr><th>Season</th><th>Team</th><th class="num">G</th>
                    ${cols.map(([h]) => `<th class="num">${h}</th>`).join('')}<th class="num">Fantasy Pts</th><th class="num">Per Game</th></tr></thead><tbody>
                ${bySeason.map(x => `<tr><td><b>${x.s}</b></td><td>${esc(x.teams)}</td><td class="num">${x.list.length}</td>
                    ${cols.map(([, k]) => `<td class="num">${Math.round(x.tot[k] * 10) / 10}</td>`).join('')}
                    <td class="num"><b>${GT.pts(x.fp)}</b></td><td class="num">${GT.pts(x.fp / (x.list.length || 1))}</td></tr>`).join('')}
                </tbody></table></div></div>
            <section class="an-section" id="scoring-clock"></section>
            <section class="an-section" id="analytics"></section>
            <section class="an-section" id="field"></section>
            </div>`;
    }

    // ============================================================ MANAGER TIMELINE
    // Every league week since 2019 (league week 1 = 2019 W1, counting on through every season), one segment each:
    // the color of the manager who had the player on his roster that week (bench and IR count), light grey when nobody
    // did. A manager's color is the main color in his logo, ignoring white, black and greys.
    const logoColor = (() => {
        const cache = {};
        return name => cache[name] || (cache[name] = new Promise(resolve => {
            const img = new Image();
            img.onload = () => {
                try {
                    const s = 48, c = document.createElement('canvas'); c.width = c.height = s;
                    const g = c.getContext('2d'); g.drawImage(img, 0, 0, s, s);
                    const d = g.getImageData(0, 0, s, s).data, bins = {};
                    for (let i = 0; i < d.length; i += 4) {
                        const [r, gg, b, a] = [d[i], d[i + 1], d[i + 2], d[i + 3]];
                        if (a < 200) continue;
                        const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
                        if (mx < 40 || mn > 215 || mx - mn < 30) continue;        // black, white, grey
                        const k = `${r >> 5}|${gg >> 5}|${b >> 5}`, e = bins[k] || (bins[k] = { n: 0, r: 0, g: 0, b: 0 });
                        e.n++; e.r += r; e.g += gg; e.b += b;
                    }
                    const top = Object.values(bins).sort((x, y) => y.n - x.n)[0];
                    resolve(top ? `rgb(${Math.round(top.r / top.n)},${Math.round(top.g / top.n)},${Math.round(top.b / top.n)})` : '#555');
                } catch (_) { resolve('#555'); }
            };
            img.onerror = () => resolve('#555');
            img.src = GT.logo(name);
        }));
    })();
    async function renderTimeline() {
        const el = document.getElementById('timeline'); if (!el) return;
        const [weeks, held] = await Promise.all([
            GT.query(`SELECT season, MIN(league_week) - MIN(week) AS off FROM matchups GROUP BY season`),
            GT.query(`SELECT fr.season, fr.week, o.display_name AS mgr FROM fantasy_roster_players frp JOIN fantasy_rosters fr ON fr.roster_id = frp.roster_id
                      JOIN owners o ON o.owner_id = fr.owner_id WHERE frp.player_id = $id`, { $id: Number(id) })
        ]);
        const off = Object.fromEntries(weeks.map(w => [w.season, w.off]));
        const [last] = await GT.query(`SELECT season, MAX(week) AS w FROM fantasy_rosters GROUP BY season ORDER BY season DESC LIMIT 1`);
        const lw = (s, w) => (off[s] ?? 0) + w;
        const total = lw(last.season, last.w);
        const at = {}; held.forEach(h => { at[lw(h.season, h.week)] = h.mgr; });
        const mgrs = [...new Set(held.map(h => h.mgr))];
        const colors = Object.fromEntries(await Promise.all(mgrs.map(async m => [m, await logoColor(m)])));
        // runs of the same owner, for the logos above the bar
        const runs = [];
        for (let w = 1; w <= total; w++) { const m = at[w] || null, r = runs[runs.length - 1]; if (r && r.m === m) r.to = w; else runs.push({ m, from: w, to: w }); }
        const seasonStarts = Object.entries(off).map(([s, o]) => ({ s, w: o + 1 })).filter(x => x.w <= total);
        const pct = w => ((w - 1) / total * 100).toFixed(3);
        const weeksHeld = held.length;
        el.innerHTML = `<div class="panel-head"><h3 class="panel-title">Manager Timeline</h3><span class="muted">${weeksHeld ? `Rostered ${weeksHeld} of ${total} league weeks` : 'Never rostered in the league'}</span></div>
            <div class="tl-scroll"><div class="tl-wrap" style="width:${Math.max(100, total / 50 * 100).toFixed(2)}%">
                <div class="tl-bar">${runs.map(r => `<span style="left:${pct(r.from)}%;width:${((r.to - r.from + 1) / total * 100).toFixed(3)}%;background:${r.m ? colors[r.m] : 'var(--track)'}"
                    title="${r.m ? esc(r.m) : 'Unrostered'} · league weeks ${r.from}-${r.to}"></span>`).join('')}
                    ${runs.filter(r => r.m).map(r => `<img class="tl-logo" data-from="${r.from}" data-to="${r.to}" src="${GT.logo(r.m)}" alt="" title="${esc(r.m)}">`).join('')}</div>
                <div class="tl-axis">${seasonStarts.map(x => `<span style="left:${pct(x.w)}%"><b>${x.s}</b><small>W${x.w}</small></span>`).join('')}</div>
            </div></div>`;
        // each logo sits in the middle of the visible part of its stretch, sliding to the stretch's edge as it scrolls away
        const sc = el.querySelector('.tl-scroll'), wrap = el.querySelector('.tl-wrap'), logos = [...el.querySelectorAll('.tl-logo')];
        const place = () => {
            const W = wrap.offsetWidth, wk = W / total, L = sc.scrollLeft, R = L + sc.clientWidth, size = 34, pad = 4;
            logos.forEach(img => {
                const a = (img.dataset.from - 1) * wk, b = img.dataset.to * wk;
                if (b - a < size + pad * 2) { img.style.left = `${(a + b) / 2 - size / 2}px`; img.hidden = b - a < size * 0.6; return; }
                img.hidden = false;
                const lo = Math.max(a, L), hi = Math.min(b, R);
                const mid = hi > lo ? (lo + hi) / 2 : (b <= L ? b : a);
                img.style.left = `${Math.min(b - size - pad, Math.max(a + pad, mid - size / 2))}px`;
            });
        };
        sc.scrollLeft = sc.scrollWidth;
        sc.addEventListener('scroll', place, { passive: true });
        window.addEventListener('resize', place);
        place();
    }

    // (the timeline opens scrolled to the most recent weeks)
    const renderAnalytics = () => PF.vsField(document.getElementById('analytics'), id, p);   // js/player-field.js

    const renderField = () => PF.againstField(document.getElementById('field'), id, p);

    // ============================================================ HIGHLIGHTS
    function highlights() {
        const top = real.slice().sort((x, y) => (y.r.fpts || 0) - (x.r.fpts || 0)).slice(0, 12);
        const best = top[0];
        let band = '';
        if (best) {
            const { s } = gameLine(best);
            band = `<section class="game-band" style="margin-top:44px">
                <div class="band-label"><span class="pill pill-dark">Career best</span>${best.g.season} · ${esc(PS.typeLabel(best.g))} · ${GT.fmtDate(new Date(best.g.kickoff))}</div>
                <div class="scoreboard">
                    <div class="sb-team"><div class="sb-logo"><img src="${PS.nflLogo(best.r.tm)}" alt=""></div><div class="sb-name">${esc(best.r.tm)}<small>${esc(p.name)}</small></div></div>
                    <div class="sb-scores"><div class="sb-score ${s.us > s.them ? 'won' : ''}">${s.us ?? '-'}</div><span class="sb-at">${s.home ? 'VS' : 'AT'}</span>
                        <div class="sb-score ${s.them > s.us ? 'won' : ''}">${s.them ?? '-'}</div></div>
                    <div class="sb-team right"><div class="sb-name">${esc(s.opp)}<small>${esc(best.g.venue || '')}</small></div><div class="sb-logo"><img src="${PS.nflLogo(s.opp)}" alt=""></div></div>
                </div>
                <div class="band-foot"><div><h4>${GT.pts(best.r.fpts)} fantasy points</h4><p>${esc(statLine(best.r))}</p></div>
                    <div class="band-actions"><a class="btn btn-accent" href="${url(`pages/players/game-history.html?id=${id}`)}">Game history</a></div></div></section>`;
        }
        content.innerHTML = `<div class="wrap page-pad">${band}
            <section class="split-section"><div><div class="eyebrow">Top performances</div><h2 class="section-title">Highlight<br>Games</h2>
                <p class="section-copy">${esc(p.name)}'s best fantasy games since 2019, regular season and playoffs.</p></div>
                <ul class="list-rows">${top.map(x => { const { s, res } = gameLine(x);
                    return `<li><img src="${PS.nflLogo(s.opp)}" alt=""><div class="main"><b>${GT.pts(x.r.fpts)} pts</b> <span class="sub">${s.home ? 'vs' : '@'} ${esc(s.opp)} · ${esc(statLine(x.r))}</span></div>
                        <div class="date sub">${GT.fmtDate(new Date(x.g.kickoff))}, ${x.g.season}</div><div class="time sub">${res}</div><div class="tag">${esc(PS.typeLabel(x.g))}</div></li>`; }).join('')}</ul>
            </section></div>`;
    }

    // ============================================================ ACHIEVEMENTS
    function achievements() {
        const count = test => real.filter(x => test(x.r)).length;
        const g = PS.groupOf(p.pos);
        const marks = [
            ['30+ point games', count(r => r.fpts >= 30)], ['20+ point games', count(r => r.fpts >= 20)],
            ...(g === 'QB' ? [['300-yard passing games', count(r => r.pass_yds >= 300)], ['3+ TD pass games', count(r => r.pass_td >= 3)]] : []),
            ...(['RB', 'QB'].includes(g) ? [['100-yard rushing games', count(r => r.rush_yds >= 100)]] : []),
            ...(['WR', 'TE', 'RB'].includes(g) ? [['100-yard receiving games', count(r => r.rec_yds >= 100)], ['10+ catch games', count(r => r.rec >= 10)]] : []),
            ['Multi-TD games', count(r => (r.rush_td || 0) + (r.rec_td || 0) >= 2)],
            ...(g === 'K' ? [['50+ yard field goals', real.reduce((a, x) => a + (x.r.fg_dist || []).filter(d => d >= 50).length, 0)]] : []),
            ...(g === 'DEF' || g === 'D/ST' ? [['Sacks', Math.round(real.reduce((a, x) => a + (x.r.def_sck || 0), 0) * 10) / 10], ['Interceptions', real.reduce((a, x) => a + (x.r.def_int || 0), 0)]] : [])
        ];
        const yearMarks = seasonsPlayed.map(s => {
            const list = real.filter(x => x.g.season === s);
            const tot = k => list.reduce((a, x) => a + (x.r[k] || 0), 0);
            const out = [];
            if (tot('pass_yds') >= 4000) out.push(`${tot('pass_yds')} passing yards`);
            if (tot('rush_yds') >= 1000) out.push(`${tot('rush_yds')} rushing yards`);
            if (tot('rec_yds') >= 1000) out.push(`${tot('rec_yds')} receiving yards`);
            if (tot('rec') >= 100) out.push(`${tot('rec')} receptions`);
            const tds = tot('pass_td') + tot('rush_td') + tot('rec_td');
            if (tds >= 10) out.push(`${tds} total TDs`);
            if (tot('fpts') >= 300) out.push(`${GT.pts(tot('fpts'))} fantasy points`);
            return { s, out };
        }).filter(x => x.out.length);
        content.innerHTML = `<div class="wrap page-pad">
            <div class="panel-head" style="margin-top:34px"><div><div class="eyebrow">Since 2019</div><h2 class="section-title">Achievements</h2></div></div>
            <div class="stat-tiles">${marks.map(([l, v]) => tile(v, l)).join('')}</div>
            <div id="league-teams"></div>
            <div class="panel"><h3 class="panel-title" style="margin-bottom:12px">Milestone Seasons</h3>
                ${yearMarks.length ? `<div class="table-scroll"><table class="data-table">${SITE.cols('12%', '88%')}<thead><tr><th>Season</th><th>Milestones</th></tr></thead><tbody>
                    ${yearMarks.map(x => `<tr><td><b>${x.s}</b></td><td>${esc(x.out.join(' · '))}</td></tr>`).join('')}</tbody></table></div>`
                    : '<p class="muted">No milestone seasons yet (1,000 yards, 4,000 passing, 100 catches, 10 TDs, 300 fantasy points).</p>'}</div></div>`;
        leagueTeams();
    }

    // The league teams he truly played for (75%+ of the regular season and all of the postseason): champions, playoff teams,
    // Gulag teams (the losers bracket) and Chumpionship teams (last place)
    async function leagueTeams() {
        const el = document.getElementById('league-teams'); if (!el) return;
        const [teams, places, post] = await Promise.all([
            // a team counts when he was on its roster for at least 75% of the regular season AND every postseason week
            GT.query(`WITH wk AS (SELECT m.season, m.week, MAX(CASE WHEN m.season_period = 'Regular' THEN 0 ELSE 1 END) AS post FROM matchups m
                                    WHERE EXISTS (SELECT 1 FROM fantasy_rosters r WHERE r.season = m.season AND r.week = m.week) GROUP BY m.season, m.week),   -- weeks with saved rosters
                           tot AS (SELECT season, SUM(post = 0) AS reg, SUM(post = 1) AS post FROM wk GROUP BY season),
                           mine AS (SELECT fr.season, fr.owner_id AS id, SUM(wk.post = 0) AS reg, SUM(wk.post = 1) AS post
                                    FROM fantasy_roster_players frp JOIN fantasy_rosters fr ON fr.roster_id = frp.roster_id
                                    JOIN wk ON wk.season = fr.season AND wk.week = fr.week WHERE frp.player_id = $id GROUP BY fr.season, fr.owner_id)
                      SELECT mine.season, mine.id, o.display_name AS mgr, mine.reg, mine.post, tot.reg AS treg, tot.post AS tpost
                      FROM mine JOIN tot ON tot.season = mine.season JOIN owners o ON o.owner_id = mine.id
                      WHERE mine.reg >= 0.75 * tot.reg AND tot.post > 0 AND mine.post = tot.post`, { $id: Number(id) }),
            GT.query(`SELECT season, owner_id AS id, place, (SELECT MAX(place) FROM final_placements f2 WHERE f2.season = f.season) AS last FROM final_placements f`),
            GT.query(`SELECT DISTINCT m.season, t.owner_id AS id, CASE WHEN m.season_period IN ('Post-WC', 'Post-WB', 'Championship') THEN 'P' ELSE 'G' END AS side
                      FROM matchups m JOIN matchup_team_stats t ON t.game_id = m.game_id
                      WHERE m.season_period IN ('Post-WC', 'Post-WB', 'Championship', 'Post-LB', 'Post-LP', 'Chumpionship')`)
        ]);
        const place = {}; places.forEach(r => { place[`${r.season}|${r.id}`] = r; });
        const side = {}; post.forEach(r => { (side[`${r.season}|${r.id}`] = side[`${r.season}|${r.id}`] || new Set()).add(r.side); });
        const groups = { champ: [], playoff: [], gulag: [], chump: [] };
        teams.forEach(tm => {
            const k = `${tm.season}|${tm.id}`, pl = place[k], sd = side[k] || new Set();
            if (pl && pl.place === 1) groups.champ.push(tm);
            if (sd.has('P')) groups.playoff.push(tm);
            if (sd.has('G')) groups.gulag.push(tm);
            if (pl && pl.place === pl.last) groups.chump.push(tm);
        });
        const CARDS = [['champ', 'Championship teams', 'Won the league title'], ['playoff', 'Playoff teams', 'Made the championship bracket'],
                       ['gulag', 'Gulag teams', 'Played in the losers bracket'], ['chump', 'Chumpionship teams', 'Finished last']];
        const chips = list => list.length ? list.sort((x, y) => y.season - x.season).map(tm =>
            `<a class="lt-chip" href="${GT.managerHref(tm.mgr, tm.season)}"><img src="${GT.logo(tm.mgr)}" alt="">${tm.season} ${esc(tm.mgr)}</a>`).join('') : '<span class="muted">None</span>';
        // All-Pro selections: every season's three All-Pro teams (started points), wherever he made one
        // finished seasons only (a final placement on file); the season in progress stays on the All-Pro page
        const years = (await GT.query('SELECT DISTINCT season FROM final_placements ORDER BY season DESC')).map(r => r.season);
        const NAMES = ['First Team', 'Second Team', 'Third Team'];
        const picks = [];
        for (const y of years) (await GT.allPro(y)).forEach((t, i) => t.slots.forEach(s => { if (s.p && String(s.p.pid) === String(id)) picks.push({ y, team: i, slot: s.slot, pts: s.p.pts }); }));
        const allPro = `<div class="panel"><div class="panel-head"><h3 class="panel-title">All-Pro Selections</h3><span class="muted">${picks.length ? `${picks.length} selection${picks.length === 1 ? '' : 's'}` : 'None yet'}</span></div>
            ${picks.length ? `<div class="ap-chips">${picks.map(x => `<a class="ap-chip ap-t${x.team + 1}" href="${url(`pages/past-seasons/all-pro.html?season=${x.y}`)}">
                <span class="ap-cy">${x.y}</span><b>${NAMES[x.team]} ${esc(x.slot)}</b><span class="ap-cp">${Number(x.pts).toFixed(2)}</span></a>`).join('')}</div>`
                : '<p class="muted">Never made an All-Pro team (the three best lineups of a season by started points).</p>'}</div>`;
        el.innerHTML = allPro + `<div class="panel"><div class="panel-head"><h3 class="panel-title">League Teams</h3><span class="muted">On the roster for 75%+ of the regular season and every postseason week</span></div>
            <div class="lt-grid">${CARDS.map(([k, label, sub]) => `<div class="lt-card lt-${k}"><div class="lt-top"><b>${groups[k].length}</b><span>${label}<small>${sub}</small></span></div>
                <div class="lt-list">${chips(groups[k])}</div></div>`).join('')}</div></div>`;
    }

    // ============================================================ GAME HISTORY
    // Game History: one fixed set of abbreviated columns for offensive players, 25 games per page
    const GH_OFFENSE = [['CMP', 'pass_cmp'], ['ATT', 'pass_att'], ['PYD', 'pass_yds'], ['PTD', 'pass_td'], ['INT', 'pass_int'],
                        ['ReYD', 'rec_yds'], ['Rec', 'rec'], ['ReTD', 'rec_td'], ['RuYD', 'rush_yds'], ['RuAtt', 'rush_att'], ['RuTD', 'rush_td']];
    function gameHistory() {
        const PER_PAGE = 25;
        const ghCols = ['QB', 'RB', 'WR', 'TE'].includes(PS.groupOf(p.pos)) ? GH_OFFENSE : cols;
        const seasonsAll = [...new Set(rows.map(x => x.g.season))].sort((a, b) => b - a);
        const pick = Number(param('season')) || 0;
        const list = rows.filter(x => !pick || x.g.season === pick).slice().reverse();
        const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
        let current = 1;
        // fixed pixel columns that add up to the content width (1094px), so nothing resizes or truncates
        const wide = ghCols.length > 6;
        const widths = wide ? ['92px', '64px', '86px', '80px', ...ghCols.map(() => '52px'), '60px', '140px']
                            : ['110px', '70px', '110px', '96px', ...ghCols.map(() => `${Math.floor(440 / ghCols.length)}px`), '80px', '188px'];
        const shortDate = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ` '${String(d.getFullYear()).slice(2)}`;
        content.innerHTML = `<div class="wrap page-pad"><div class="panel" style="margin-top:34px">
            <div class="panel-head"><div><div class="eyebrow">${list.length} games</div><h3 class="panel-title">Game History</h3></div>
                <select class="select" id="gh-season"><option value="">All seasons</option>${seasonsAll.map(x => `<option value="${x}"${x === pick ? ' selected' : ''}>${x}</option>`).join('')}</select></div>
            <div class="table-scroll"><table class="data-table gh-table" style="width:${widths.reduce((a, w) => a + parseInt(w), 0)}px">${SITE.cols(...widths)}
                <thead><tr><th>Date</th><th>Week</th><th>Opp</th><th>Result</th>${ghCols.map(([h]) => `<th class="num stat">${h}</th>`).join('')}
                <th class="num">FPts</th><th>Venue · Weather</th></tr></thead><tbody id="gh-rows"></tbody></table></div>
            <div class="pager" id="gh-pager"></div></div></div>`;

        function render() {
            const start = (current - 1) * PER_PAGE;
            document.getElementById('gh-rows').innerHTML = list.slice(start, start + PER_PAGE).map(x => { const { s, res } = gameLine(x);
                return `<tr><td>${shortDate(new Date(x.g.kickoff))}</td><td>${esc(PS.typeLabel(x.g))}</td>
                    <td><span class="team-cell"><img src="${PS.nflLogo(s.opp)}" alt="">${s.home ? 'vs' : '@'} ${esc(s.opp)}</span></td><td>${res}</td>
                    ${ghCols.map(([, k]) => `<td class="num stat">${x.r[k] ?? 0}</td>`).join('')}<td class="num"><b>${GT.pts(x.r.fpts)}</b></td>
                    <td class="muted">${esc(PS.conditions(x.g))}</td></tr>`; }).join('') || `<tr><td colspan="${ghCols.length + 6}" class="muted">No games.</td></tr>`;
            const nums = [...new Set([1, pages, current - 2, current - 1, current, current + 1, current + 2])].filter(n => n >= 1 && n <= pages).sort((a, b) => a - b);
            let btns = '', prev = 0;
            nums.forEach(n => { if (n - prev > 1) btns += '<span class="pager-gap">…</span>'; btns += `<button data-page="${n}" class="${n === current ? 'on' : ''}">${n}</button>`; prev = n; });
            document.getElementById('gh-pager').innerHTML = list.length ? `
                <span class="pager-info">${start + 1}-${Math.min(start + PER_PAGE, list.length)} of ${list.length}</span>
                <div class="pager-nav"><button data-page="${current - 1}" ${current === 1 ? 'disabled' : ''}>Prev</button>${btns}
                    <button data-page="${current + 1}" ${current === pages ? 'disabled' : ''}>Next</button></div>` : '';
            document.querySelectorAll('#gh-pager button[data-page]').forEach(btn => btn.addEventListener('click', () => {
                current = Number(btn.dataset.page); render();
                document.querySelector('#content .panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
            }));
        }
        render();
        document.getElementById('gh-season').addEventListener('change', e => {
            const u = new URL(location.href); if (e.target.value) u.searchParams.set('season', e.target.value); else u.searchParams.delete('season'); location.href = u;
        });
    }

    const drawn = ({ stats, highlights, achievements, 'game-history': gameHistory })[page]();
    if (page === 'stats') Promise.resolve(drawn).then(() => { renderTimeline(); SCLOCK.render(document.getElementById('scoring-clock'), id, p); renderAnalytics(); renderField(); });   // after the page (and its #analytics slot) exists
})();
