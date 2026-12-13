/* Past Seasons: Season Wrapped. A story-style recap of one team's season, in two cuts: the Regular Season (regular-season
   games, and rosters / moves through the last regular week) and the Full Season (every game and week, playoffs included;
   unlocked once the season has final placements). Every stat is worked out for every team-season in the same cut, so each
   one can be set against the manager's earlier seasons and against league history since 2019. A season's recap only knows
   what had happened by then: every comparison uses that season and the ones before it, never later seasons.
   URL: ?season=2026&mode=regular|full&m=<owner id> */
(async function () {
    const { esc, url, param } = SITE;
    const content = document.getElementById('content');
    const b = await GT.load();

    const fbsP = window.FbsEngine ? FbsEngine.load().catch(() => null) : Promise.resolve(null);   // BCS standings (FBS Rankings page)
    const [gameRows, rosterRows, playerRows, pickRows, gradeRows, moveRows, movePlayerRows, ruleRows, placeRows, accRows, qualRows, streamRows, nflRows] = await Promise.all([
        GT.query(`SELECT m.season, m.week, m.season_period AS period, m.game_id AS gid, t.owner_id AS oid, t.opponent_owner_id AS cid,
                         t.team_score AS pf, t.opponent_score AS pa, t.score_rank_on_week AS rk, t.bench_score AS bench
                  FROM matchup_team_stats t JOIN matchups m ON m.game_id = t.game_id WHERE t.team_score IS NOT NULL ORDER BY m.season, m.week`),
        GT.query(`SELECT fr.season, fr.week, fr.owner_id AS oid, frp.player_id AS pid, frp.slot_position AS slot,
                         frp.actual_points AS pts, frp.projected_points AS proj, frp.pro_team AS team
                  FROM fantasy_rosters fr JOIN fantasy_roster_players frp ON frp.roster_id = fr.roster_id WHERE fr.owner_id IS NOT NULL`),
        GT.query(`SELECT player_id AS pid, name, position AS pos FROM players
                  WHERE player_id IN (SELECT DISTINCT player_id FROM fantasy_roster_players UNION SELECT player_id FROM draft_picks)`),
        GT.query(`SELECT season, overall_pick AS pick, round, owner_id AS oid, player_id AS pid, pos, proj_pos_rank AS projRk, actual_pos_rank AS actRk
                  FROM draft_picks`),
        GT.query(`SELECT season, owner_id AS oid, pre_grade AS pre, post_grade AS post, pre_rank AS preRank, post_rank AS postRank,
                         best_pick AS best, worst_pick AS worst, provisional AS prov FROM draft_grades`),
        GT.query(`SELECT move_id AS id, transaction_id AS tx, kind, season, effective_week AS week, owner_id AS oid, counterparty_owner_id AS cid,
                         net_started AS net, grade, provisional AS prov FROM transaction_moves`),
        GT.query(`SELECT mp.move_id AS id, mp.player_id AS pid, mp.direction AS dir FROM transaction_move_players mp`),
        GT.query('SELECT season, regular_season_end_week AS endWeek FROM playoff_rules'),
        GT.query('SELECT season, place, owner_id AS oid FROM final_placements'),
        GT.query('SELECT season, award, owner_id AS oid FROM accolades ORDER BY accolade_id'),
        GT.query(`SELECT pq.season, pq.owner_id AS oid, pq.seed, pb.bracket_type AS type, pb.bracket_name AS bracket
                  FROM playoff_qualifiers pq LEFT JOIN playoff_brackets pb ON pb.bracket_id = pq.bracket_id`),
        // the Stream Team (best free-agent lineup: 'proj' by projection, 'best' in hindsight) and the NFL GMs (each NFL roster's
        // lineup in this league's format, picked by projection), week by week
        GT.query('SELECT season, week, kind, score FROM stream_team').catch(() => []),
        GT.query(`SELECT season, week, team, score FROM nfl_gm WHERE kind = 'proj' AND score IS NOT NULL`).catch(() => [])
    ]);
    const STREAM = {};
    streamRows.forEach(r => { STREAM[`${r.season}|${r.week}|${r.kind}`] = r.score; });
    const NFLW = {};
    nflRows.forEach(r => { (NFLW[`${r.season}|${r.week}`] = NFLW[`${r.season}|${r.week}`] || []).push(r); });

    // ---------------------------------------------------------------- basics
    const nameOf = oid => (b.byId[oid] || {}).name || '?';
    const player = {};
    playerRows.forEach(p => { player[p.pid] = p; });
    const pName = pid => (player[pid] || {}).name || 'Unknown player';
    // a player's position: the lineup slot he was started in most (players.position is blank for most players), else the players table
    const POS = ['QB', 'RB', 'WR', 'TE', 'K', 'P', 'D/ST', 'HC'];
    const posOf = (() => {
        const n = {};
        rosterRows.forEach(r => { if (POS.includes(r.slot)) { const m = n[r.pid] || (n[r.pid] = {}); m[r.slot] = (m[r.slot] || 0) + 1; } });
        const out = {};
        Object.entries(n).forEach(([pid, m]) => { out[pid] = Object.entries(m).sort((x, y) => y[1] - x[1])[0][0]; });
        return pid => out[pid] || (player[pid] || {}).pos || null;
    })();
    const END = Object.fromEntries(ruleRows.map(r => [r.season, r.endWeek]));
    const firstOf = {};                                                      // each manager's first season in the league
    gameRows.forEach(g => { firstOf[g.oid] = Math.min(firstOf[g.oid] || 9999, g.season); });
    const allSeasons = [...new Set(gameRows.map(g => g.season))].sort((x, y) => y - x);
    const lastRegWeek = {};
    gameRows.forEach(g => { if (g.period === 'Regular') lastRegWeek[g.season] = Math.max(lastRegWeek[g.season] || 0, g.week); });
    const hasFinal = new Set(placeRows.map(p => p.season));
    const placeOf = {};
    placeRows.forEach(p => { placeOf[`${p.season}|${p.oid}`] = p.place; });
    // a cut is "done" for a season once it is complete: the full season needs final placements; the regular season its last week
    const done = (s, mode) => mode === 'full' ? hasFinal.has(s) : lastRegWeek[s] >= (END[s] || 99) || hasFinal.has(s);

    // ---------------------------------------------------------------- the page's choices
    const season = allSeasons.includes(Number(param('season'))) ? Number(param('season')) : b.season;
    let mode = param('mode') === 'full' && done(season, 'full') ? 'full' : 'regular';
    const seasonOwners = [...new Set(gameRows.filter(g => g.season === season).map(g => g.oid))];
    let oid = Number(param('m')) || Number(localStorage.getItem('gt-last-manager'));
    const FULL_OK = done(season, 'full');

    SITE.subHeader({
        crumbs: [['Past Seasons', url('pages/past-seasons/index.html')], [`${season} Wrapped`]],
        tabs: SITE.sectionTabs('competitions', 'wrapped').filter(t => !t.href.endsWith('index.html')).map(t => ({ ...t, href: `${t.href}?season=${season}` }))
    });
    SITE.hero({ title: `${season} Wrapped`, size: 'short', dots: false, image: 'background-21.jpg',
                tools: `<label class="hero-season"><span>Season</span><select class="select" id="hero-season">${allSeasons.map(s => `<option value="${s}"${s === season ? ' selected' : ''}>${s} season</option>`).join('')}</select></label>`,
                meta: ['Every team\'s season as a story: the scoring, the draft, the moves, the lineups and the career so far',
                       FULL_OK ? 'Regular Season and Full Season cuts' : `Full Season unlocks when the ${season} playoffs finish`] });
    document.getElementById('hero-season').addEventListener('change', e => { const u = new URL(location.href); u.searchParams.set('season', e.target.value); location.href = u; });

    // ---------------------------------------------------------------- formatting
    const f1 = v => v == null || isNaN(v) ? '-' : GT.pts(v);
    // numbers: anything calculated with decimals shows to the tenth; whole counts (wins, pickups, ranks) stay whole
    const round1 = v => Math.round(v * 10) / 10;
    const f0 = v => v == null || isNaN(v) ? '-' : Number.isInteger(round1(v)) && Number.isInteger(v)
        ? v.toLocaleString('en-US') : round1(v).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const sgn1 = v => v == null || isNaN(v) ? '-' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${GT.pts(Math.abs(v))}`;
    const pc = v => v == null || isNaN(v) ? '-' : `${round1(v * 100).toFixed(1)}%`;
    const ord = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
    const rec = (w, l, t) => `${w}-${l}${t ? '-' + t : ''}`;
    const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    const sd = a => { const m = mean(a); return a.length > 1 ? Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)) : 0; };
    // share of the field this value beats, ties half: 0-100
    const pctile = (v, field, higher = true) => {
        const f = field.filter(x => x != null && !isNaN(x));
        if (v == null || isNaN(v) || f.length < 2) return null;
        let lo = 0, eq = 0;
        f.forEach(x => { if (x === v) eq += 1; else if (higher ? x < v : x > v) lo += 1; });
        return round1((lo + (eq - 1) / 2) / (f.length - 1) * 100);
    };
    const POS_COLOR = { QB: '#d1495b', RB: '#2e86ab', WR: '#3b7a57', TE: '#edae49', K: '#8e7dbe', P: '#7a8b99', 'D/ST': '#4a4e69', HC: '#c06c84' };
    const posChip = pos => pos ? `<span class="pchip" style="background:${POS_COLOR[pos] || '#888'}">${esc(pos === 'D/ST' ? 'D' : pos)}</span>` : '<span class="pchip" style="background:#888">?</span>';
    // each player's NFL team (latest roster week), for D/ST and head coaches, who have no headshot
    const teamOf = {};
    rosterRows.forEach(r => { if (r.team && r.team !== 'TEAM0') teamOf[r.pid] = r.team; });
    const fallback = `this.src='${url('assets/nfl-logos/nfl.png')}';this.onerror=null;this.classList.add('logo')`;
    const shot = (pid, cls = '') => pid > 0
        ? `<img class="wr-shot ${cls}" src="https://a.espncdn.com/i/headshots/nfl/players/full/${pid}.png" alt="" loading="lazy" onerror="${fallback}">`
        : `<img class="wr-shot logo ${cls}" src="${url(`assets/nfl-logos/${String(teamOf[pid] || 'nfl').toLowerCase()}.png`)}" alt="" onerror="${fallback}">`;
    const who = pid => `<span class="wr-who">${shot(pid)}${posChip(posOf(pid))}</span>`;          // list rows: photo + position
    const mgrMini = name => `<img class="wr-mini" src="${GT.logo(name)}" alt="">`;
    const nflLogo = t => `<img class="wr-nfl" src="${url(`assets/nfl-logos/${String(t).toLowerCase()}.png`)}" alt="" onerror="this.src='${url('assets/nfl-logos/nfl.png')}';this.onerror=null">`;

    // ---------------------------------------------------------------- every team-season in a cut
    const cache = {};
    function build(md) {
        if (cache[md]) return cache[md];
        const gameIn = g => md === 'full' || g.period === 'Regular';
        const weekIn = (s, w) => md === 'full' || w <= (END[s] || 99);
        const games = gameRows.filter(gameIn);

        // weekly scores of the whole league, for all-play and the league average line
        const weekScores = {};
        games.forEach(g => { (weekScores[`${g.season}|${g.week}`] = weekScores[`${g.season}|${g.week}`] || []).push(g.pf); });
        const lgPpg = {};
        allSeasons.forEach(s => { lgPpg[s] = mean(games.filter(g => g.season === s).map(g => g.pf)); });

        // where a player came from, for a manager's season: drafted by him, traded for, else free agency
        const drafted = new Set(pickRows.map(p => `${p.season}|${p.oid}|${p.pid}`));
        const moveById = Object.fromEntries(moveRows.map(m => [m.id, m]));
        const tradedIn = new Set();
        movePlayerRows.forEach(mp => { const m = moveById[mp.id]; if (m && m.kind === 'TRADE' && mp.dir === 'IN') tradedIn.add(`${m.season}|${m.oid}|${mp.pid}`); });
        const source = (s, o, pid) => drafted.has(`${s}|${o}|${pid}`) ? 'draft' : tradedIn.has(`${s}|${o}|${pid}`) ? 'trade' : 'fa';

        // rosters by team-week
        const weeks = {};
        rosterRows.forEach(r => {
            if (!weekIn(r.season, r.week)) return;
            const k = `${r.season}|${r.oid}`;
            const t = weeks[k] || (weeks[k] = {});
            (t[r.week] = t[r.week] || []).push(r);
        });

        const out = {};
        const byTeam = {};
        games.forEach(g => { (byTeam[`${g.season}|${g.oid}`] = byTeam[`${g.season}|${g.oid}`] || []).push(g); });
        Object.entries(byTeam).forEach(([k, list]) => {
            const [s, o] = k.split('|').map(Number);
            const w = list.filter(g => g.pf > g.pa).length, l = list.filter(g => g.pf < g.pa).length, t = list.length - w - l;
            const pf = list.reduce((x, g) => x + g.pf, 0), pa = list.reduce((x, g) => x + g.pa, 0);
            let allW = 0, allL = 0, allT = 0;
            list.forEach(g => (weekScores[`${s}|${g.week}`] || []).forEach(x => { if (x < g.pf) allW += 1; else if (x > g.pf) allL += 1; else allT += 1; }));
            allT -= list.length;                                              // his own score in each week's list
            const allPct = (allW + allT / 2) / Math.max(1, allW + allL + allT);
            let stW = 0, stL = 0, stT = 0, stMar = 0, stN = 0, bwW = 0, bwL = 0, bwN = 0, nflW = 0, nflL = 0, nflT = 0;
            list.forEach(g => {
                const sp = STREAM[`${s}|${g.week}|proj`], sb = STREAM[`${s}|${g.week}|best`];
                if (sp != null) { stN += 1; stMar += g.pf - sp; if (g.pf > sp) stW += 1; else if (g.pf < sp) stL += 1; else stT += 1; }
                if (sb != null) { bwN += 1; if (g.pf > sb) bwW += 1; else bwL += 1; }
                (NFLW[`${s}|${g.week}`] || []).forEach(r => { if (g.pf > r.score) nflW += 1; else if (g.pf < r.score) nflL += 1; else nflT += 1; });
            });
            const close = list.filter(g => Math.abs(g.pf - g.pa) < 10);
            let streak = 0, run = 0;
            list.forEach(g => { run = g.pf > g.pa ? run + 1 : 0; streak = Math.max(streak, run); });
            const scores = list.map(g => g.pf);
            const hi = list.reduce((m, g) => !m || g.pf > m.pf ? g : m, null), lo = list.reduce((m, g) => !m || g.pf < m.pf ? g : m, null);
            const wins = list.filter(g => g.pf > g.pa), losses = list.filter(g => g.pf < g.pa);
            const blowout = wins.reduce((m, g) => !m || g.pf - g.pa > m.pf - m.pa ? g : m, null);
            const heartbreak = losses.reduce((m, g) => !m || g.pa - g.pf < m.pa - m.pf ? g : m, null);

            // rosters: players, positions, sources, lineup efficiency
            const tw = weeks[k] || {};
            const plays = {}, posPts = {}, nflPts = {}, src = { draft: 0, fa: 0, trade: 0 }, rostered = new Set();
            let act = 0, proj = 0, effAct = 0, best = 0, worstBench = null;
            Object.entries(tw).forEach(([wk, roster]) => {
                const shaped = roster.map(r => ({ playerId: r.pid, position: posOf(r.pid), slotPosition: r.slot, actualPoints: r.pts, projectedPoints: r.proj }));
                const m = RosterMetrics.weekOf(shaped);
                if (m.actual > 0) {
                    if (m.projected > 0) { act += m.actual; proj += m.projected; }
                    effAct += m.actual; best += m.optimal;
                    if (!worstBench || m.optimal - m.actual > worstBench.left) worstBench = { week: Number(wk), left: m.optimal - m.actual };
                }
                roster.forEach(r => {
                    rostered.add(r.pid);
                    const p = plays[r.pid] || (plays[r.pid] = { pid: r.pid, pts: 0, starts: 0, weeks: 0, team: r.team });
                    p.weeks += 1;
                    if (r.slot === 'BE' || r.slot === 'IR') return;
                    const v = r.pts || 0;
                    p.pts += v; p.starts += 1;
                    const pos = r.slot === 'FLEX' ? posOf(r.pid) || 'FLEX' : r.slot;
                    posPts[pos] = (posPts[pos] || 0) + v;
                    if (r.team && r.team !== 'TEAM0') nflPts[r.team] = (nflPts[r.team] || 0) + v;
                    src[source(s, o, r.pid)] += v;
                });
            });
            const started = Object.values(plays).filter(p => p.starts).sort((x, y) => y.pts - x.pts);
            const startedPts = started.reduce((x, p) => x + p.pts, 0);
            const faBest = started.filter(p => source(s, o, p.pid) === 'fa')[0] || null;

            // moves in the cut (the regular season: those that took effect by the last regular week)
            const mv = moveRows.filter(m => m.season === s && m.oid === o && (m.week == null || weekIn(s, m.week)));
            const trades = mv.filter(m => m.kind === 'TRADE');
            const bestTrade = trades.reduce((m, x) => !m || (x.net || 0) > (m.net || 0) ? x : m, null);

            out[k] = {
                key: k, season: s, oid: o, name: nameOf(o), list, g: list.length, w, l, t, pf, pa,
                ppg: pf / list.length, pag: pa / list.length, winPct: (w + t / 2) / list.length,
                idx: lgPpg[s] ? 100 * (pf / list.length) / lgPpg[s] : null, paIdx: lgPpg[s] ? 100 * (pa / list.length) / lgPpg[s] : null,
                allW, allL, allT, allPct, luck: w + t / 2 - allPct * list.length,
                closeW: close.filter(g => g.pf > g.pa).length, closeL: close.filter(g => g.pf < g.pa).length,
                streak, hi, lo, blowout, heartbreak, tops: list.filter(g => g.rk === 1).length,
                cv: mean(scores) ? sd(scores) / mean(scores) : null,
                started, startedPts, rostered: rostered.size, posPts, nflPts, src, faBest,
                draftShare: startedPts ? src.draft / startedPts : null, faShare: startedPts ? src.fa / startedPts : null, tradeShare: startedPts ? src.trade / startedPts : null,
                fp: proj ? 100 * act / proj : null, eff: best ? 100 * effAct / best : null, benchLeft: best - effAct, worstBench,
                pickups: mv.filter(m => m.kind === 'PICKUP').length, drops: mv.filter(m => m.kind === 'DROP').length,
                trades: new Set(trades.map(m => m.tx)).size, bestTrade,
                stW, stL, stT, stN, stMar: stN ? stMar / stN : null, stPct: stN ? (stW + stT / 2) / stN : null, bwW, bwL, bwN,
                nflW, nflL, nflT, nflPct: nflW + nflL + nflT ? (nflW + nflT / 2) / (nflW + nflL + nflT) : null
            };
        });
        // pickups relative to that season's league average (the add rate changed a lot from year to year)
        allSeasons.forEach(s => {
            const ts = Object.values(out).filter(x => x.season === s);
            const avg = mean(ts.map(x => x.pickups)) || 1;
            ts.forEach(x => { x.pickRate = x.pickups / avg; });
        });
        return (cache[md] = { teams: out, lgPpg, weekScores, source });
    }

    // ---------------------------------------------------------------- career (through a season, in a cut)
    function careerPoints(md, through) {
        const gameIn = g => md === 'full' || g.period === 'Regular';
        const cum = {};
        gameRows.forEach(g => { if (g.season <= through && gameIn(g)) cum[g.oid] = (cum[g.oid] || 0) + g.pf; });
        return Object.entries(cum).map(([o, pts]) => ({ oid: Number(o), pts })).sort((x, y) => y.pts - x.pts);
    }
    function careerPlayers(md, o, through) {
        const weekIn = (s, w) => md === 'full' || w <= (END[s] || 99);
        const m = {};
        rosterRows.forEach(r => {
            if (r.oid !== o || r.season > through || !weekIn(r.season, r.week)) return;
            const p = m[r.pid] || (m[r.pid] = { pid: r.pid, pts: 0, starts: 0, weeks: 0, seasons: new Set() });
            p.weeks += 1; p.seasons.add(r.season);
            if (r.slot !== 'BE' && r.slot !== 'IR') { p.pts += r.pts || 0; p.starts += 1; }
        });
        return Object.values(m);
    }

    // ---------------------------------------------------------------- persona: the trait he ranks highest on in his season
    const PERSONAS = [
        { k: 'idx', name: 'The Juggernaut', line: 'Points, points, points. Nobody wanted to see this lineup on the schedule.', label: 'Scoring' },
        { k: 'eff', name: 'The Lineup Savant', line: 'Every Sunday morning decision landed. The right guys started.', label: 'Lineup efficiency' },
        { k: 'pickRate', name: 'The Tinkerer', line: 'Always on the wire. The roster was a living document.', label: 'Waiver activity' },
        { k: 'trades', name: 'The Dealmaker', line: 'If there was a deal to be made, it went through this inbox.', label: 'Trades' },
        { k: 'draftShare', name: 'The Draft Whisperer', line: 'Built it in August. The draft class carried the season.', label: 'Points from the draft' },
        { k: 'luck', name: 'The Lucky Charm', line: 'Won more than the points said. Sometimes the schedule just loves you.', label: 'Luck' },
        { k: 'unluck', name: 'The Snakebitten', line: 'Good enough to win more. The schedule had other plans.', label: 'Bad luck' },
        { k: 'steady', name: 'Mr. Consistent', line: 'No wild swings: the same solid number, week after week.', label: 'Consistency' },
        { k: 'cv', name: 'Boom or Bust', line: 'Huge weeks, quiet weeks, nothing in between.', label: 'Volatility' },
        { k: 'calm', name: 'Set It and Forget It', line: 'Drafted a team and trusted it. The wire barely heard from them.', label: 'Patience' }
    ];
    const traitValue = (x, k) => k === 'unluck' ? -x.luck : k === 'steady' ? (x.cv == null ? null : -x.cv) : k === 'calm' ? -(x.pickRate + x.trades) : x[k];
    function persona(ts, field) {
        const scored = PERSONAS.map(p => ({ ...p, p: pctile(traitValue(ts, p.k), field.map(x => traitValue(x, p.k))) })).filter(p => p.p != null);
        // trades only count with at least two of them; a winning season can't be "snakebitten" and a losing one can't be the juggernaut's opposite
        scored.forEach(p => { if (p.k === 'trades' && ts.trades < 2) p.p = Math.min(p.p, 50); });
        scored.sort((x, y) => y.p - x.p);
        return scored;
    }

    // ---------------------------------------------------------------- season twin: the closest other team-season
    const TWIN_KEYS = [['winPct', 'Win %', v => pc(v)], ['idx', 'Scoring index', v => f0(v)], ['paIdx', 'Points against index', v => f0(v)],
                       ['eff', 'Lineup efficiency', v => `${f1(v)}%`], ['pickRate', 'Waiver activity', v => `${f1(v)}x`],
                       ['draftShare', 'Points from the draft', v => pc(v)], ['cv', 'Volatility', v => f1(v * 100)]];
    function twin(ts, pool) {
        const stats = TWIN_KEYS.map(([k]) => { const v = pool.map(x => x[k]).filter(x => x != null); return { k, m: mean(v), s: sd(v) || 1 }; });
        const z = x => stats.map(({ k, m, s }) => x[k] == null ? 0 : (x[k] - m) / s);
        const me = z(ts);
        const dist = x => Math.sqrt(z(x).reduce((t, v, i) => t + (v - me[i]) ** 2, 0));
        // candidates: other managers' EARLIER seasons. The league's first two seasons have little or no history before them,
        // so only there may the twin come from the same season.
        const firstTwo = allSeasons.slice().sort((x, y) => x - y).slice(0, 2);
        const ok = x => x.oid !== ts.oid && (x.season < ts.season || (x.season === ts.season && firstTwo.includes(ts.season)));
        const others = pool.filter(ok).map(x => ({ x, d: dist(x) })).sort((a, c) => a.d - c.d);
        if (!others.length) return null;
        return { ...others[0], n: others.length, sameOk: firstTwo.includes(ts.season) };
    }

    // ================================================================ page
    const field = md => Object.values(build(md).teams);
    const poolFor = md => field(md).filter(x => x.season <= season && (done(x.season, md) || x.season === season));   // nothing after this season
    const seasonTeams = field(mode).filter(x => x.season === season);
    if (!seasonOwners.includes(oid)) oid = null;
    const standings = await GT.standings(season, mode === 'regular' ? (END[season] || null) : null);
    const order = standings.standings.map(r => b.byName[String(r.owner).toLowerCase()]).filter(Boolean).map(o => o.id);
    if (!oid) oid = order[0] || seasonOwners[0];

    content.innerHTML = `<div class="wrap page-pad">
        <div class="panel-head" style="margin-top:34px"><div><div class="eyebrow">${season} · Season Wrapped</div><h2 class="section-title">Your Season, Wrapped</h2>
            <p class="section-copy">Pick a team. Tap the right side of the story (or press →) to move on, the left side to go back; it plays by itself until you pause it.</p></div>
            <div class="wr-controls"><span class="seg seg-eq" id="wr-mode"><button data-v="regular">Regular Season</button>
                <button data-v="full"${FULL_OK ? '' : ` disabled data-tip="${esc(`Unlocks when the ${season} playoffs finish.`)}"`}>Full Season</button></span></div></div>
        <div class="wr-layout">
            <div class="wr-player"><div class="wr-stage" id="wr-stage" tabindex="0" aria-label="Season Wrapped story"></div>
                <div class="wr-buttons"><button class="btn btn-black" id="wr-prev" type="button">‹ Back</button><button class="btn btn-black" id="wr-pause" type="button">Pause</button>
                    <button class="btn btn-black" id="wr-restart" type="button">Restart</button><button class="btn btn-accent" id="wr-next" type="button">Next ›</button></div>
                <button class="btn btn-black wr-dl" id="wr-mp4" type="button" data-tip="A video of this story (1080 × 1944, about a minute) to share.">Download MP4</button></div>
            <div class="wr-side"><div class="eyebrow">${season} teams · by ${mode === 'full' && FULL_OK ? 'final place' : 'standings'}</div><div class="wr-tiles" id="wr-tiles"></div></div>
        </div></div>`;

    const modeBtns = [...document.querySelectorAll('#wr-mode button')];
    const setUrl = () => { const u = new URL(location.href); u.searchParams.set('season', season); u.searchParams.set('mode', mode); u.searchParams.set('m', oid); history.replaceState(null, '', u); };
    modeBtns.forEach(btn => btn.addEventListener('click', () => { if (btn.disabled || btn.dataset.v === mode) return; mode = btn.dataset.v; drawTiles(); play(); }));

    function tileOrder() {
        if (mode === 'full' && FULL_OK) return seasonOwners.slice().sort((x, y) => (placeOf[`${season}|${x}`] || 99) - (placeOf[`${season}|${y}`] || 99));
        return order.concat(seasonOwners.filter(o => !order.includes(o)));
    }
    function drawTiles() {
        modeBtns.forEach(x => x.classList.toggle('on', x.dataset.v === mode));
        document.querySelector('.wr-side .eyebrow').textContent = `${season} teams · by ${mode === 'full' ? 'final place' : 'standings'}`;
        const teams = build(mode).teams;
        const list = tileOrder();
        const tiles = list.map((o, i) => {
            const x = teams[`${season}|${o}`];
            const nm = nameOf(o);
            return `<button type="button" class="wr-tile${o === oid ? ' on' : ''}" data-o="${o}"><span class="wr-tile-n">${i + 1}</span><img src="${GT.logo(nm)}" alt="">
                <b>${esc(nm)}</b><small>${esc(GT.teamName(b, nm, season))}</small><em>${x ? rec(x.w, x.l, x.t) : '-'}</em></button>`;
        });
        while (tiles.length % 4) tiles.push('<span class="wr-tile empty"></span>');    // always full rows of four
        const holder = document.getElementById('wr-tiles');
        holder.innerHTML = tiles.join('');
        holder.querySelectorAll('.wr-tile[data-o]').forEach(t => t.addEventListener('click', () => {
            oid = Number(t.dataset.o); localStorage.setItem('gt-last-manager', oid);
            holder.querySelectorAll('.wr-tile').forEach(x => x.classList.toggle('on', x === t));
            play();
        }));
    }

    // ================================================================ the slides
    function slides() {
        const B = build(mode), pool = poolFor(mode), ts = B.teams[`${season}|${oid}`];
        if (!ts) return [{ html: `<div class="wr-kicker">No games</div><h3 class="wr-h">Nothing to wrap yet</h3>` }];
        const nm = ts.name, team = GT.teamName(b, nm, season);
        const mine = pool.filter(x => x.oid === oid);                                  // his seasons in this cut
        const others = mine.filter(x => x.season < season);                           // his seasons before this one
        const N = pool.length;
        const inSeason = seasonTeams.length ? field(mode).filter(x => x.season === season) : [];
        const rankIn = (k, higher = true) => 1 + inSeason.filter(x => higher ? x[k] > ts[k] : x[k] < ts[k]).length;
        const rankMine = (k, higher = true) => 1 + mine.filter(x => higher ? x[k] > ts[k] : x[k] < ts[k]).length;
        const top = (k, higher = true) => { const p = pctile(ts[k], pool.map(x => x[k]), higher); return p == null ? '-' : `top ${Math.max(0.1, round1(100 - p)).toFixed(1)}%`; };
        const cutLabel = mode === 'full' ? 'Full season' : 'Regular season';
        const weeksLabel = `weeks ${Math.min(...ts.list.map(g => g.week))}-${Math.max(...ts.list.map(g => g.week))}`;
        const seasonsLabel = `${mine.length} ${mine.length === 1 ? 'season' : 'seasons'}`;
        const S = [];
        const add = (html, c) => S.push({ html, c: c == null ? S.length % 6 : c });
        const big = (v, dec = 0, suffix = '') => `<span data-count="${v}" data-dec="${dec}" data-suffix="${esc(suffix)}">${Number(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })}${esc(suffix)}</span>`;
        // one comparison row: label | bar | value (bars scaled to the largest value shown)
        const bars = (rows, fmt) => {
            rows = rows.filter(r => r.v != null && !isNaN(r.v));                   // no data, no row: never a '-' placeholder
            const hi = Math.max(...rows.map(r => r.v || 0)) || 1;
            return `<div class="wr-bars">${rows.map(r => `<div class="wr-bar${r.me ? ' me' : ''}"><span class="wr-bar-l">${r.l}</span>
                <span class="wr-bar-t"><i style="width:${Math.max(2, (r.v || 0) / hi * 100).toFixed(1)}%"></i></span><b>${r.v == null ? '-' : fmt(r.v)}</b></div>`).join('')}</div>`;
        };
        const wkLabel = g => g.period === 'Regular' ? `Week ${g.week}` : `${esc((GT.PERIOD && GT.PERIOD[g.period]) || g.period)} · Week ${g.week}`;
        const gameLine = g => g ? `${wkLabel(g)} vs ${esc(nameOf(g.cid))}<br>${GT.pts(g.pf)}-${GT.pts(g.pa)}` : '';

        // 1. intro
        add(`<div class="wr-kicker">Grass Touchers Wrapped</div>
            <div class="wr-intro"><div class="wr-year">${season}</div><img class="wr-logo" src="${GT.logo(nm)}" alt="">
            <h3 class="wr-team">${esc(team)}</h3><div class="wr-sub">${esc(nm)} · ${cutLabel} · ${weeksLabel}</div></div>
            <div class="wr-foot">Tap to start →</div>`, 0);

        // 1b. Welcome (managers whose first season is 2020 or later): the rookie year against every manager's first season
        if (firstOf[oid] === season && season > allSeasons[allSeasons.length - 1]) {
            const firsts = field(mode).filter(x => x.season === firstOf[x.oid] && x.season <= season && (done(x.season, mode) || x.season === season));
            const newcomers = firsts.filter(x => x.season > allSeasons[allSeasons.length - 1]);
            const founded = allSeasons[allSeasons.length - 1];
            const rankAmong = (list, k, higher = true) => 1 + list.filter(x => x[k] != null && (higher ? x[k] > ts[k] : x[k] < ts[k])).length;
            const byWin = newcomers.slice().sort((x, y) => y.winPct - x.winPct || y.idx - x.idx);
            let shown = byWin.slice(0, 8);
            if (!shown.includes(ts)) shown = byWin.slice(0, 7).concat([ts]);
            add(`<div class="wr-kicker">Welcome to the Grass Touchers</div>
                <img class="wr-logo wr-logo-s" src="${GT.logo(nm)}" alt="">
                <h3 class="wr-h">Welcome, ${esc(nm)}</h3>
                <p class="wr-line">${newcomers.length === 1 ? 'The first manager' : `One of <b>${newcomers.length}</b> managers`} to join since the league's founding ${founded} season, as of ${season}. Here's how your first year stacks up.</p>
                <div class="wr-sub-h">The newcomers' first seasons, by record</div>
                <ol class="wr-list">${shown.map(x => `<li class="${x === ts ? 'me' : ''}"><span class="wr-n">${byWin.indexOf(x) + 1}</span><span class="wr-who">${mgrMini(x.name)}</span>
                    <span class="wr-nm">${esc(x.name)} '${String(x.season).slice(2)}</span><span class="wr-v">${rec(x.w, x.l, x.t)}${placeOf[`${x.season}|${x.oid}`] && mode === 'full' ? ` · ${ord(placeOf[`${x.season}|${x.oid}`])}` : ''}</span></li>`).join('')}</ol>`);

            // the snapshot: you against every first season on file (the 2019 founders included)
            const place = x => placeOf[`${x.season}|${x.oid}`];
            firsts.forEach(x => { x.firstPlace = place(x) || null; });
            const ROWS = [['Win %', 'winPct', pc, true], ['Scoring index', 'idx', f0, true], ['Lineup efficiency', 'eff', v => `${f1(v)}%`, true],
                          ['Points from the draft', 'draftShare', pc, true], ['Pickups', 'pickups', f0, true]]
                .concat(mode === 'full' ? [['Final place', 'firstPlace', v => ord(v), false]] : []);
            add(`<div class="wr-kicker">Welcome · your rookie snapshot</div>
                <div class="wr-big">${ord(rankAmong(firsts, 'idx'))}</div><div class="wr-unit">best scoring of ${firsts.length} first seasons since ${founded}</div>
                <table class="wr-cmp wr-cmp4"><thead><tr><th></th><th>You</th><th>First-season avg</th><th>Rank</th></tr></thead><tbody>
                ${ROWS.map(([l, k, fmt, hi]) => { const vals = firsts.map(x => x[k]).filter(v => v != null);
                    return `<tr><td>${l}</td><td>${ts[k] == null ? 'TBD' : fmt(ts[k])}</td><td>${vals.length ? fmt(mean(vals)) : '-'}</td>
                        <td>${ts[k] == null ? '-' : `${ord(rankAmong(firsts.filter(x => x[k] != null), k, hi))} of ${vals.length}`}</td></tr>`; }).join('')}</tbody></table>
                <p class="wr-note">Every manager's first season, the 2019 founders included. Scoring index: 100 = that season's league average.</p>`);
        }

        // 2. the record
        const div = standings.divisionStandings.filter(r => r.divisionName === b.division[`${season}-${oid}`]);
        const divRank = div.findIndex(r => r.owner === nm) + 1, ovr = standings.standings.findIndex(r => r.owner === nm) + 1;
        const place = placeOf[`${season}|${oid}`];
        const accs = accRows.filter(a => a.season === season && a.oid === oid).map(a => a.award)
            .filter(a => mode === 'full' || !/Place/.test(a)).map(a => a === 'In-Season Champion' ? 'Regular Season Champion' : a);
        add(`<div class="wr-kicker">The record</div>
            <div class="wr-big">${ts.w}<span class="wr-dash">-</span>${ts.l}${ts.t ? `<span class="wr-dash">-</span>${ts.t}` : ''}</div>
            <p class="wr-line">${mode === 'full' && place ? `Finished <b>${ord(place)}</b> of ${seasonOwners.length}.` : `<b>${ord(divRank || ovr)}</b> in ${esc(b.division[`${season}-${oid}`] || 'the league')}, <b>${ord(ovr)}</b> of ${seasonOwners.length} overall.`}
                ${ts.streak >= 3 ? ` Longest win streak: <b>${ts.streak}</b>.` : ''}</p>
            ${bars([{ l: `${season}`, v: ts.winPct, me: true }, { l: 'Previous seasons', v: others.length ? mean(others.map(x => x.winPct)) : null },
                    { l: 'League history', v: mean(pool.map(x => x.winPct)) }], pc)}
            <p class="wr-note">${others.length ? `${ord(rankMine('winPct'))}-best win % of ${esc(nm)}'s ${seasonsLabel}. ` : ''}Win % ${top('winPct')} of all ${N} team-seasons since ${allSeasons[allSeasons.length - 1]}.</p>
            <div class="wr-chips">${accs.map(a => `<span class="wr-chip">★ ${esc(a)}</span>`).join('')}</div>`);

        // 3. points
        const bestEver = pool.reduce((m, x) => !m || x.idx > m.idx ? x : m, null);
        add(`<div class="wr-kicker">You scored</div>
            <div class="wr-big">${big(ts.pf, 1)}</div><div class="wr-unit">points</div>
            <p class="wr-line"><b>${f1(ts.ppg)}</b> a week, <b>${ord(rankIn('ppg'))}</b> in the league. Scoring index <b>${f0(ts.idx)}</b> (100 = that season's league average).</p>
            ${bars([{ l: `${season}`, v: ts.idx, me: true }, { l: 'Previous seasons', v: others.length ? mean(others.map(x => x.idx)) : null },
                    { l: `Best ever: ${esc(bestEver.name)} '${String(bestEver.season).slice(2)}`, v: bestEver.idx }], f0)}
            <p class="wr-note">${others.length ? `${ord(rankMine('idx'))}-best scoring season of ${esc(nm)}'s ${seasonsLabel}. ` : ''}Scoring ${top('idx')} of all ${N} team-seasons.</p>`);

        // 4. week by week
        const W = 340, H = 150, n = ts.list.length, bw = W / n;
        const maxY = Math.max(...ts.list.map(g => Math.max(g.pf, g.pa))) * 1.08;
        const lgAvg = B.lgPpg[season];
        const svg = `<svg class="wr-chart" viewBox="0 0 ${W} ${H + 16}" preserveAspectRatio="none" role="img" aria-label="Score each week">
            ${ts.list.map((g, i) => { const h = g.pf / maxY * H; return `<rect x="${(i * bw + bw * 0.16).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${(bw * 0.68).toFixed(1)}" height="${h.toFixed(1)}" class="${g.pf > g.pa ? 'w' : 'l'}"><title>${wkLabel(g)}: ${GT.pts(g.pf)}-${GT.pts(g.pa)} vs ${esc(nameOf(g.cid))}</title></rect>
                <text x="${(i * bw + bw / 2).toFixed(1)}" y="${H + 12}">${g.week}</text>`; }).join('')}
            <line x1="0" x2="${W}" y1="${(H - lgAvg / maxY * H).toFixed(1)}" y2="${(H - lgAvg / maxY * H).toFixed(1)}" class="avg"/></svg>`;
        add(`<div class="wr-kicker">Week by week</div><h3 class="wr-h">${ts.tops ? `${ts.tops} weekly high score${ts.tops > 1 ? 's' : ''}` : `${f1(ts.ppg)} a week`}</h3>
            ${svg}<div class="wr-legend"><span><i class="w"></i>Win</span><span><i class="l"></i>Loss</span><span><i class="avg"></i>League average ${f1(lgAvg)}</span></div>
            <div class="wr-pair"><div><small>Best week</small><b>${f1(ts.hi.pf)}</b><span>${gameLine(ts.hi)}</span></div>
                <div><small>Quietest week</small><b>${f1(ts.lo.pf)}</b><span>${gameLine(ts.lo)}</span></div></div>`);

        // 4b. Records set: any single-game or single-season mark from this season that ranked in the top 3 all-time, as of this
        // season (only this season and earlier ones count). Titles follow the Recordbook.
        {
            const gameIn = g => mode === 'full' || g.period === 'Regular';
            const weekIn = (s, w) => mode === 'full' || w <= (END[s] || 99);
            const G = gameRows.filter(g => gameIn(g) && g.season <= season);
            const mineG = G.filter(g => g.season === season && g.oid === oid);
            // competition rank; a value shared by three or more is no record (e.g. a 3-point head coach), so it is left out
            const place = (v, vals, hi) => { const n = vals.filter(x => x === v).length; return { r: n >= 3 ? 99 : 1 + vals.filter(x => hi ? x > v : x < v).length, tie: n > 1 }; };
            const out = [];
            // single game: the best (or worst) of his games this season against every game through this season
            const game = (title, val, hi, fmt, list = G, mine = mineG, detail = g => `${wkLabel(g)} vs ${esc(nameOf(g.cid))}`) => {
                const vals = list.map(val).filter(v => v != null);
                const best = mine.filter(g => val(g) != null).reduce((m, g) => !m || (hi ? val(g) > val(m) : val(g) < val(m)) ? g : m, null);
                if (!best) return;
                const p = place(val(best), vals, hi);
                if (p.r <= 3) out.push({ kind: 'game', title, good: hi !== false && !/Lowest|Bench/.test(title), v: fmt(val(best)), detail: detail(best), ...p });
            };
            game('Highest score', g => g.pf, true, f1);
            game('Lowest score', g => g.pf, false, f1);
            game('Largest blowout', g => g.pf > g.pa ? g.pf - g.pa : null, true, v => `+${f1(v)}`);
            game('Highest bench total', g => g.bench, true, f1);
            // highest score by a starter at each position
            const starts = rosterRows.filter(r => r.season <= season && weekIn(r.season, r.week) && r.slot !== 'BE' && r.slot !== 'IR' && r.pts != null)
                .map(r => ({ ...r, pos: r.slot === 'FLEX' ? posOf(r.pid) : r.slot }));
            POS.forEach(pos => {
                const list = starts.filter(r => r.pos === pos);
                if (!list.some(r => r.season === season && r.oid === oid)) return;
                game(`Highest ${pos} score`, r => r.pts, true, f1, list, list.filter(r => r.season === season && r.oid === oid), r => `${esc(pName(r.pid))}, week ${r.week}`);
            });
            // single season: this team-season against every team-season through this season
            const seasons = poolFor(mode);
            const sea = (title, val, hi, fmt, good) => {
                const p = place(val(ts), seasons.map(val).filter(v => v != null), hi);
                if (val(ts) != null && p.r <= 3) out.push({ kind: 'season', title, good, v: fmt(val(ts)), detail: '', ...p });
            };
            sea('Most points', x => x.pf, true, f1, true);
            sea('Fewest points', x => x.pf, false, f1, false);
            sea('Best point differential', x => x.pf - x.pa, true, sgn1, true);
            sea('Worst point differential', x => x.pf - x.pa, false, sgn1, false);
            sea('Most wins', x => x.w, true, f0, true);
            sea('Most losses', x => x.l, true, f0, false);
            sea('Most pickups', x => x.pickups, true, f0, true);
            sea('Most trades', x => x.trades, true, f0, true);
            sea('Most drops', x => x.drops, true, f0, true);
            sea('Most players started', x => x.started.length, true, f0, true);
            sea('Fewest players started', x => x.started.length, false, f0, true);
            // each record is a plaque: medal (gold / silver / bronze; red ring for the ones you'd rather not hold), the record, the mark
            const plaque = o => `<div class="wr-plaque r${o.r}${o.good ? '' : ' bad'}"><span class="wr-medal">${o.tie ? '<small>T</small>' : ''}${o.r}<sup>${ord(o.r).slice(-2)}</sup></span>
                <div class="wr-plaque-t"><b>${esc(o.title)}</b>${o.detail ? `<small>${o.detail}</small>` : ''}</div><span class="wr-plaque-v">${o.v}</span></div>`;
            const scope = `All-time through ${season}${mode === 'full' ? '' : ', regular season'}`;
            [['game', 'Single-game marks'], ['season', 'Single-season marks']].forEach(([kind, label]) => {
                const list = out.filter(o => o.kind === kind).sort((x, y) => x.r - y.r || (y.good - x.good));
                for (let i = 0; i < list.length; i += 4) {
                    const page = list.slice(i, i + 4);
                    add(`<div class="wr-kicker">The record book${list.length > 4 ? ` · ${i / 4 + 1} of ${Math.ceil(list.length / 4)}` : ''}</div>
                        <h3 class="wr-h">${label}</h3><div class="wr-unit">${scope}</div>
                        <div class="wr-plaques">${page.map(plaque).join('')}</div>`);
                }
            });
        }

        // 5. luck
        const allRec = rec(ts.allW, ts.allL, ts.allT);
        add(`<div class="wr-kicker">Luck of the draw</div>
            <div class="wr-big wr-big-s">${big(ts.luck, 1)}</div><div class="wr-unit">${ts.luck >= 0 ? 'wins above' : 'wins below'} your all-play pace</div>
            <p class="wr-line">Against every team every week you went <b>${allRec}</b> (${pc(ts.allPct)}). That's worth <b>${f1(ts.allPct * ts.g)}</b> wins; you got <b>${f1(ts.w + ts.t / 2)}</b>.</p>
            <div class="wr-pair"><div><small>Games within 10</small><b>${rec(ts.closeW, ts.closeL)}</b><span>${ts.heartbreak ? `Heartbreak: lost by ${GT.pts(ts.heartbreak.pa - ts.heartbreak.pf)} to ${esc(nameOf(ts.heartbreak.cid))}` : 'No losses at all'}</span></div>
                <div><small>Points against</small><b>${f1(ts.pag)}</b><span>${ord(rankIn('pag'))}-most faced in the league</span></div></div>
            <p class="wr-note">${ts.luck >= 0 ? 'Luckier' : 'Unluckier'} than ${(ts.luck >= 0 ? pctile(ts.luck, pool.map(x => x.luck)) : pctile(ts.luck, pool.map(x => x.luck), false)).toFixed(1)}% of all ${N} team-seasons.</p>`);

        // 5b. history says: how teams like this one finished. Always judged on the regular season (record, point differential,
        // regular-season awards) against every finished season before this one, so the Regular Season cut can read it as a forecast.
        {
            const R = build('regular').teams;
            const reg = R[`${season}|${oid}`] || ts;
            const recRank = x => 1 + Object.values(R).filter(y => y.season === x.season && (y.w + y.t / 2 > x.w + x.t / 2 || (y.w + y.t / 2 === x.w + x.t / 2 && y.pf > x.pf))).length;
            const typeOf = x => (qualRows.find(q => q.season === x.season && q.oid === x.oid) || {}).type;
            const hist = Object.values(R).filter(x => x.season < season && hasFinal.has(x.season) && placeOf[`${x.season}|${x.oid}`])
                .map(x => ({ ...x, place: placeOf[`${x.season}|${x.oid}`], rr: recRank(x), type: typeOf(x), pdg: (x.pf - x.pa) / x.g }));
            const champs = hist.filter(x => x.place === 1);
            const summary = list => list.length ? `they finished <b>${f1(mean(list.map(x => x.place)))}</b> on average, and <b>${list.filter(x => x.place === 1).length}</b> of those ${list.length} won the league` : 'no history yet';
            // division titles: how many divisions each past season had, so the text can say when that differs from this season
            const divN = {};
            accRows.filter(a => a.award === 'Division Champion').forEach(a => { divN[a.season] = (divN[a.season] || 0) + 1; });
            const word = n => ['no', 'one', 'two', 'three', 'four', 'five', 'six'][n] || String(n);
            const oddDiv = (() => {
                const cur = divN[season] || 2, by = {};
                [...new Set(hist.map(x => x.season))].sort().forEach(s => { if (divN[s] && divN[s] !== cur) (by[divN[s]] = by[divN[s]] || []).push(s); });
                const parts = Object.entries(by).map(([n, ss]) => `${ss.join(' and ')} (${word(Number(n))} division${Number(n) === 1 ? '' : 's'})`);
                return parts.length ? `Division champions include ${parts.join(' and ')}, when the league had a different number of divisions than the ${word(cur)} it has in ${season}.` : '';
            })();
            // the regular season's standing (wins, then points)
            const myRR = recRank(reg), sameRR = hist.filter(x => x.rr === myRR);
            // point differential: the 15 past team-seasons closest per game
            const pd = reg.pf - reg.pa, pdg = pd / reg.g;
            const near = hist.slice().sort((x, y) => Math.abs(x.pdg - pdg) - Math.abs(y.pdg - pdg)).slice(0, 15);
            const inPO = near.filter(x => x.type === 'championship'), inGulag = near.filter(x => x.type === 'elimination');
            // regular-season awards
            const REG_AWARDS = ['In-Season Champion', 'Division Champion', 'Points Champion', 'All-Play Champion'];
            const awardsOf = (s, o) => accRows.filter(a => a.season === s && a.oid === o && REG_AWARDS.includes(a.award)).map(a => a.award);
            const mineAw = [...new Set(awardsOf(season, oid))];
            hist.forEach(x => { x.aw = new Set(awardsOf(x.season, x.oid)).size; });
            const short = a => ({ 'In-Season Champion': 'Regular Season Champ', 'Division Champion': 'Division Champ', 'Points Champion': 'Points Champ', 'All-Play Champion': 'All-Play Champ' })[a];
            const myPlace = mode === 'full' ? placeOf[`${season}|${oid}`] : null;
            const span0 = allSeasons[allSeasons.length - 1], span1 = hist.length ? Math.max(...hist.map(x => x.season)) : span0;
            const span = span0 === span1 ? `${span0} season only` : `Seasons ${span0}-${span1}`;
            const titles = list => list.filter(x => x.place === 1).length;
            const avgPl = list => list.length ? f1(mean(list.map(x => x.place))) : '-';
            const how = myPlace ? `How it went for you: ${ord(myPlace)}. ` : '';
            // past teams as list rows: manager logo, season, how they finished
            const rows = (list, max) => {
                const all = list.slice().sort((x, y) => x.season - y.season), r = all.slice(0, max);
                const out = r.map(x => `<li><span class="wr-n">${x.place === 1 ? '★' : ''}</span><span class="wr-who">${mgrMini(x.name)}</span><span class="wr-nm">${esc(x.name)} '${String(x.season).slice(2)}</span><span class="wr-v">${ord(x.place)}</span></li>`);
                return `<ol class="wr-list">${out.join('')}</ol>${all.length > max ? `<p class="wr-note">+${all.length - max} more</p>` : ''}`;
            };

            if (!hist.length) {
                add(`<div class="wr-kicker">History says</div><h3 class="wr-h">Year one</h3>
                    <p class="wr-line">There's no history yet: ${season} is where the record book starts. Every season after this one gets measured against it.</p>`);
            } else {
            // History 1: the record
            add(`<div class="wr-kicker">History says · the record</div>
                <div class="wr-unit">Past teams with the ${ord(myRR)}-best regular-season record</div>
                <div class="wr-big">${titles(sameRR)}<span class="wr-dash">/</span>${sameRR.length}</div><div class="wr-unit">won the league</div>
                <p class="wr-line">They finished <b>${avgPl(sameRR)}</b> on average.</p>
                <div class="wr-sub-h">Where they finished</div>${rows(sameRR, 7)}
                <p class="wr-note">${how}${span}; record rank is wins, then points.</p>`);

            // History 2: point differential
            add(`<div class="wr-kicker">History says · point differential</div>
                <div class="wr-unit">Your regular season: <b>${sgn1(pd)}</b> (${sgn1(pdg)} a game)</div>
                <div class="wr-big">${avgPl(near)}</div><div class="wr-unit">average finish of the 15 closest past teams</div>
                <p class="wr-line"><b>${titles(near)}</b> of those 15 won the league.</p>
                <div class="wr-pair"><div><small>Made the playoffs</small><b>${inPO.length ? avgPl(inPO) : '-'}</b><span>average finish · ${inPO.length} team${inPO.length === 1 ? '' : 's'}</span></div>
                    <div><small>In the Gulag</small><b>${inGulag.length ? avgPl(inGulag) : '-'}</b><span>average finish · ${inGulag.length} team${inGulag.length === 1 ? '' : 's'}</span></div></div>
                <p class="wr-note">${how}Closest by point differential per game. ${span}.</p>`);

            // History 3: the awards
            let awardHtml;
            if (mineAw.length === REG_AWARDS.length) {
                const sweep = hist.filter(x => x.aw === REG_AWARDS.length);
                awardHtml = `<div class="wr-unit">You swept all four regular-season awards</div>
                    <div class="wr-big">${titles(sweep)}<span class="wr-dash">/</span>${sweep.length}</div><div class="wr-unit">past sweeps won the league</div>
                    <p class="wr-line">${sweep.length ? `They finished <b>${avgPl(sweep)}</b> on average.${titles(sweep) ? '' : ' Nobody has turned a sweep into a title yet.'}` : 'Nobody had ever done it before.'}</p>
                    ${sweep.length ? `<div class="wr-sub-h">The other sweeps</div>${rows(sweep, Math.min(5, sweep.length))}` : ''}`;
            } else if (mineAw.length) {
                const aw = mineAw.map(a => ({ a, w: hist.filter(x => awardsOf(x.season, x.oid).includes(a)) }));
                awardHtml = `<div class="wr-unit">You won ${mineAw.length === 1 ? 'an award' : `${word(mineAw.length)} awards`}</div>
                    <h3 class="wr-h">${mineAw.length === 1 ? esc(short(mineAw[0])) : `${mineAw.length} awards`}</h3>
                    <div class="wr-sub-h">Past winners who went on to win the league</div>
                    <ol class="wr-list">${aw.map(({ a, w }) => `<li><span class="wr-n">★</span><span class="wr-nm">${esc(short(a))}s</span><span class="wr-v"><b>${titles(w)}</b> of ${w.length}</span></li>`).join('')}</ol>
                    ${mineAw.length > 1 ? `<p class="wr-line">Teams with ${mineAw.length} or more of these awards finished <b>${avgPl(hist.filter(x => x.aw >= mineAw.length))}</b> on average.</p>` : ''}`;
            } else {
                const none = champs.filter(x => !x.aw).length;
                awardHtml = `<div class="wr-unit">No regular-season awards this time</div>
                    <div class="wr-big">${none}<span class="wr-dash">/</span>${champs.length}</div><div class="wr-unit">past champions had none either</div>
                    <p class="wr-line">The awards: Regular Season, Division, Points and All-Play Champion.</p>`;
            }
            const divNote = (mineAw.includes('Division Champion') || mineAw.length === REG_AWARDS.length) && oddDiv ? oddDiv + ' ' : '';
            add(`<div class="wr-kicker">History says · the awards</div>${awardHtml}
                <p class="wr-note">${how}${divNote}${span}.</p>`);
            }
        }

        // 6. on repeat: the players
        const mvp = ts.started[0];
        const top5 = ts.started.slice(0, 5);
        add(`<div class="wr-kicker">Your MVP</div>
            ${mvp ? `${shot(mvp.pid, 'xl')}<div class="wr-mvp">${posChip(posOf(mvp.pid))}<h3 class="wr-h">${esc(pName(mvp.pid))}</h3></div>
            <p class="wr-line"><b>${f1(mvp.pts)}</b> points in <b>${mvp.starts}</b> starts: <b>${pc(mvp.pts / ts.startedPts)}</b> of everything your lineup scored.</p>` : '<h3 class="wr-h">-</h3>'}
            <div class="wr-sub-h">Your top five</div>
            <ol class="wr-list">${top5.map((p, i) => `<li><span class="wr-n">${i + 1}</span>${who(p.pid)}<span class="wr-nm">${esc(pName(p.pid))}</span><span class="wr-v">${f1(p.pts)}</span></li>`).join('')}</ol>
            <p class="wr-note">${ts.started.length} players started for you; ${ts.rostered} passed through the roster.</p>`);

        // 7. the sound: points by position against the league
        const lgPos = {};
        inSeason.forEach(x => Object.entries(x.posPts).forEach(([p, v]) => { lgPos[p] = (lgPos[p] || 0) + v; }));
        const lgTot = Object.values(lgPos).reduce((x, y) => x + y, 0) || 1;
        const share = p => ts.startedPts ? (ts.posPts[p] || 0) / ts.startedPts : 0;
        const lead = POS.filter(p => lgPos[p]).map(p => ({ p, d: share(p) - lgPos[p] / lgTot })).sort((x, y) => y.d - x.d)[0];
        const nflTop = Object.entries(ts.nflPts).sort((x, y) => y[1] - x[1])[0];
        add(`<div class="wr-kicker">Your sound</div><h3 class="wr-h">${lead ? `${esc(lead.p)}-heavy` : '-'}</h3>
            <p class="wr-line">${lead ? `${esc(lead.p)}s scored <b>${pc(share(lead.p))}</b> of your points, against <b>${pc(lgPos[lead.p] / lgTot)}</b> for the league.` : ''}</p>
            <div class="wr-pos">${POS.filter(p => lgPos[p]).map(p => { const me = share(p), lg = lgPos[p] ? lgPos[p] / lgTot : null;
                return `<div class="wr-pos-r"><span>${posChip(p)}</span><span class="wr-bar-t">${lg == null ? '' : `<i style="width:${Math.min(100, me * 250).toFixed(1)}%"></i><u style="left:${Math.min(100, lg * 250).toFixed(1)}%"></u>`}</span><b>${lg == null ? '-' : pc(me)}</b></div>`; }).join('')}</div>
            <div class="wr-legend"><span><i class="w"></i>You</span><span><i class="mark"></i>League</span></div>
            ${nflTop ? `<div class="wr-nflrow">${nflLogo(nflTop[0])}<div><small>Top NFL team</small><b>${esc(nflTop[0])}</b><span>${f1(nflTop[1])} started points${GT.fanTeam(nm) === nflTop[0] ? ' · and it\'s your team' : ''}</span></div></div>` : ''}`);

        // 8. the draft
        const gr = gradeRows.find(g => g.season === season && g.oid === oid);
        const picks = pickRows.filter(p => p.season === season && p.oid === oid).sort((x, y) => x.pick - y.pick);
        const pk = n => picks.find(p => p.pick === n);
        const pkLine = p => p ? `${who(p.pid)}<span class="wr-nm">${esc(pName(p.pid))}</span><span class="wr-v">${esc(p.pos || '')}${p.projRk || '?'} → ${esc(p.pos || '')}${p.actRk || '?'}</span>` : '<span class="wr-nm">-</span>';
        const lgDraft = mean(inSeason.map(x => x.draftShare));
        const r1 = picks[0];
        const r1Career = pickRows.filter(p => p.oid === oid && p.season < season && p.round === 1);
        const r1Same = r1 ? r1Career.filter(p => p.pos === r1.pos).length : 0;
        add(`<div class="wr-kicker">Draft day</div>
            ${gr ? `<div class="wr-grades"><div><small>Draft day</small><b>${esc(gr.pre || '-')}</b><span>${gr.preRank ? ord(gr.preRank) : ''}</span></div><i>→</i>
                <div class="on"><small>${gr.prov ? 'So far' : 'In hindsight'}</small><b>${esc(gr.post || '-')}</b><span>${gr.postRank ? ord(gr.postRank) : ''}</span></div></div>` : '<h3 class="wr-h">No grade</h3>'}
            <p class="wr-line">${r1 ? `Opened with <b>${esc(pName(r1.pid))}</b> at pick ${r1.pick}${r1Career.length ? `; ${r1Same ? `a ${esc(r1.pos)} in round 1 for the ${ord(r1Same + 1)} time` : `the first ${esc(r1.pos)} ${esc(nm)} has ever taken in round 1`}` : ''}.` : ''}
                The draft class scored <b>${pc(ts.draftShare)}</b> of your points (league: ${pc(lgDraft)}${others.length ? `, your usual: ${pc(mean(others.map(x => x.draftShare)))}` : ''}).</p>
            <div class="wr-sub-h">Steal / bust <small>(position rank drafted → finished)</small></div>
            <ol class="wr-list"><li><span class="wr-n">▲</span>${pkLine(gr && pk(gr.best))}</li><li><span class="wr-n">▼</span>${pkLine(gr && pk(gr.worst))}</li></ol>`);

        // 9. moves
        const lgAvgOf = k => mean(inSeason.map(x => x[k]));
        const myAvgOf = k => others.length ? mean(others.map(x => x[k])) : null;
        const tradeIn = ts.bestTrade ? movePlayerRows.filter(mp => mp.id === ts.bestTrade.id && mp.dir === 'IN').map(mp => mp.pid) : [];
        const tradePlayers = tradeIn.map(pName);
        const stat = (l, k) => `<div><small>${l}</small><b>${big(ts[k])}</b><span>league avg ${f1(lgAvgOf(k))}${myAvgOf(k) == null ? '' : `<br>your avg ${f1(myAvgOf(k))}`}</span></div>`;
        add(`<div class="wr-kicker">Working the phones</div>
            <h3 class="wr-h">${ts.pickups + ts.trades} moves</h3>
            <div class="wr-trio">${stat('Pickups', 'pickups')}${stat('Drops', 'drops')}${stat('Trades', 'trades')}</div>
            <p class="wr-note">Averages per team: this season's league${others.length ? `, and ${esc(nm)}'s previous seasons` : ''}.</p>
            <div class="wr-sub-h">Best pickup</div>
            <ol class="wr-list">${ts.faBest ? `<li><span class="wr-n">+</span>${who(ts.faBest.pid)}<span class="wr-nm">${esc(pName(ts.faBest.pid))}</span><span class="wr-v">${f1(ts.faBest.pts)} in ${ts.faBest.starts} starts</span></li>` : '<li class="empty"><span class="wr-n">+</span><span class="wr-nm">None started</span></li>'}</ol>
            <div class="wr-sub-h">Best trade</div>
            <ol class="wr-list">${ts.bestTrade ? `<li><span class="wr-n">⇄</span><span class="wr-who">${tradeIn.slice(0, 2).map(pid => shot(pid)).join('')}</span><span class="wr-nm">Got ${esc(tradePlayers.join(', ') || '?')} from ${esc(nameOf(ts.bestTrade.cid))}</span><span class="wr-v">${sgn1(ts.bestTrade.net)}${ts.bestTrade.grade ? ` · ${esc(ts.bestTrade.grade)}` : ''}</span></li>` : '<li class="empty"><span class="wr-n">⇄</span><span class="wr-nm">No trades</span></li>'}</ol>
            ${ts.bestTrade ? '<p class="wr-note">Trade value: net started points after the deal (Transactions page).</p>' : ''}`);

        // 10. where the points came from
        const split = list => { const d = mean(list.map(x => x.draftShare)), f = mean(list.map(x => x.faShare)), t = mean(list.map(x => x.tradeShare)); return [d, f, t]; };
        const stack = (l, [d, f, t], me) => `<div class="wr-stack${me ? ' me' : ''}"><span class="wr-bar-l">${l}</span><span class="wr-stack-t">
            <i class="d" style="width:${(d * 100).toFixed(1)}%"></i><i class="f" style="width:${(f * 100).toFixed(1)}%"></i><i class="t" style="width:${(t * 100).toFixed(1)}%"></i></span></div>`;
        const biggest = [['the draft', ts.draftShare], ['free agency', ts.faShare], ['trades', ts.tradeShare]].sort((x, y) => y[1] - x[1])[0];
        add(`<div class="wr-kicker">Where the points came from</div>
            <div class="wr-big wr-big-s">${big(round1(biggest[1] * 100), 1, '%')}</div><div class="wr-unit">from ${biggest[0]}</div>
            ${stack(`${season}`, [ts.draftShare, ts.faShare, ts.tradeShare], true)}${stack('League this season', split(inSeason))}
            ${others.length ? stack('Previous seasons', split(others)) : stack('League history', split(pool))}
            <div class="wr-legend"><span><i class="d"></i>Draft ${pc(ts.draftShare)}</span><span><i class="f"></i>Free agency ${pc(ts.faShare)}</span><span><i class="t"></i>Trades ${pc(ts.tradeShare)}</span></div>
            <p class="wr-note">Started points only. A player counts as drafted if you drafted him that season, traded if you traded for him, otherwise free agency.</p>`);

        // 11. lineup IQ
        add(`<div class="wr-kicker">Lineup IQ</div>
            <div class="wr-big">${big(ts.eff, 1, '%')}</div><div class="wr-unit">lineup efficiency</div>
            <p class="wr-line">Your starters scored ${f1(ts.eff)}% of the best lineup you could have set from your own bench. <b>${f1(ts.benchLeft)}</b> points stayed on the bench.</p>
            <div class="wr-pair"><div><small>FP+ vs projection</small><b>${f0(ts.fp)}</b><span>${ord(rankIn('fp'))} in the league · ${top('fp')} all-time</span></div>
                <div><small>Worst bench week</small><b>${ts.worstBench ? f1(ts.worstBench.left) : '-'}</b><span>${ts.worstBench ? `left on the bench in week ${ts.worstBench.week}` : ''}</span></div></div>
            <p class="wr-note">Efficiency ${ord(rankIn('eff'))} in the league, ${top('eff')} of all ${N} team-seasons${others.length ? `, ${ord(rankMine('eff'))} of ${esc(nm)}'s ${seasonsLabel}` : ''}.</p>`);

        // 11b. BCS standings (the FBS Rankings engine: the 2002-03 BCS formula, week by week). The Regular Season cut reads the
        // standings after the last regular week; the Full Season the final standings and the BCS title game.
        if (E) {
            const bcsAt = (s, md) => {
                const D = E.seasonData(s);
                const X = md === 'full' ? D.last : Math.min(END[s] || D.last, D.last);
                return X ? { D, X, V: D.byWeek[X] } : null;
            };
            const cur = bcsAt(season, mode);
            const me = cur && cur.V.T.find(t => t.id === oid);
            if (me) {
                const track = cur.D.weeks.filter(w => w <= cur.X).map(w => ({ w, r: (cur.D.byWeek[w].T.find(t => t.id === oid) || {}).rank })).filter(x => x.r);
                const peak = track.reduce((m, x) => !m || x.r < m.r ? x : m, null);
                const atOne = track.filter(x => x.r === 1).length;
                const n = cur.V.T.length;
                // history: past teams holding the same BCS rank at the same point, and the BCS No. 1s
                const past = [...E.done].filter(s => s < season && hasFinal.has(s)).map(s => bcsAt(s, mode)).filter(Boolean);
                const same = past.map(h => h.V.T.find(t => t.rank === me.rank)).filter(Boolean).map((t, i) => placeOf[`${past[i].D.s}|${t.id}`]).filter(Boolean);
                const ones = past.map(h => { const t = h.V.T.find(x => x.rank === 1); return t ? placeOf[`${h.D.s}|${t.id}`] : null; }).filter(Boolean);
                const W2 = 340, H2 = 84, xs = i => track.length > 1 ? 10 + i * (W2 - 20) / (track.length - 1) : W2 / 2, lo = Math.max(4, ...track.map(x => x.r)), ys = r => 8 + (r - 1) * (H2 - 16) / Math.max(1, lo - 1);
                const line = `<svg class="wr-chart wr-rank" viewBox="0 0 ${W2} ${H2 + 14}" preserveAspectRatio="none" role="img" aria-label="BCS rank by week">
                    <line x1="0" x2="${W2}" y1="${ys(1)}" y2="${ys(1)}" class="avg"/>
                    <polyline points="${track.map((x, i) => `${xs(i).toFixed(1)},${ys(x.r).toFixed(1)}`).join(' ')}"/>
                    ${track.map((x, i) => `<circle cx="${xs(i).toFixed(1)}" cy="${ys(x.r).toFixed(1)}" r="3"><title>Week ${x.w}: No. ${x.r}</title></circle>`).join('')}
                    ${track.map((x, i) => `<text x="${xs(i).toFixed(1)}" y="${H2 + 12}">${x.w}</text>`).join('')}</svg>`;
                const tg = mode === 'full' && cur.D.complete ? E.titleGame(cur.D) : null;
                const inTitle = tg && (tg.A.id === oid || tg.C.id === oid);
                const tgLine = inTitle ? (() => { const mine = tg.A.id === oid ? tg.a : tg.c, them = tg.A.id === oid ? tg.c : tg.a, opp = tg.A.id === oid ? tg.C : tg.A;
                    return `Played in the BCS title game against <b>${esc(opp.mgr)}</b>: ${tg.winner ? (tg.winner.id === oid ? '<b>won</b>' : 'lost') : 'tied'} ${f1(mine)}-${f1(them)}.`; })()
                    : tg && tg.winner ? `BCS champion: ${esc(tg.winner.mgr)}.` : '';
                add(`<div class="wr-kicker">The BCS standings</div>
                    <div class="wr-big">No. ${me.rank}</div><div class="wr-unit">${mode === 'full' ? 'in the final BCS standings' : `after week ${cur.X}, the end of the regular season`}</div>
                    <p class="wr-line">Peaked at <b>No. ${peak.r}</b> (week ${peak.w})${atOne ? `, <b>${atOne}</b> week${atOne > 1 ? 's' : ''} at No. 1` : ''}. Power index (FPI) rank: <b>${ord(me.fpiRank)}</b>. ${tgLine}</p>
                    ${line}<div class="wr-legend"><span><i class="w"></i>BCS rank by week</span><span><i class="avg"></i>No. 1</span></div>
                    ${ones.length ? `<div class="wr-pair">
                        <div><small>Past No. ${me.rank}s</small><b>${same.length ? f1(mean(same)) : 'None'}</b><span>${same.length ? `average finish · ${same.filter(x => x === 1).length} of ${same.length} won it all` : `no earlier team finished No. ${me.rank}`}</span></div>
                        <div><small>Past BCS No. 1s</small><b>${ones.filter(x => x === 1).length} of ${ones.length}</b><span>won the league</span></div></div>` : ''}
                    <p class="wr-note">${ones.length ? '' : 'No earlier seasons to compare yet. '}Same formula as the FBS Rankings page.</p>`);
            }
        }

        // 11c. vs the Stream Team: the best lineup of free agents each week (picked by projection; and the hindsight best wire)
        add(`<div class="wr-kicker">Vs the Stream Team</div>
            ${ts.stN ? `<div class="wr-big">${ts.stW}<span class="wr-dash">-</span>${ts.stL}${ts.stT ? `<span class="wr-dash">-</span>${ts.stT}` : ''}</div>
            <div class="wr-unit">against the waiver wire's best lineup</div>
            <p class="wr-line">Each week the Stream Team fields the best lineup by projection from players nobody rostered. You beat it by <b>${sgn1(ts.stMar)}</b> a week.</p>
            <div class="wr-pair"><div><small>Vs the hindsight wire</small><b>${rec(ts.bwW, ts.bwL)}</b><span>the free agents' best possible lineup each week</span></div>
                <div><small>League rank</small><b>${ord(1 + inSeason.filter(x => x.stMar > ts.stMar).length)}</b><span>by margin over the Stream Team</span></div></div>
            <p class="wr-note">Win % vs the Stream Team ${top('stPct')} of all ${N} team-seasons${others.some(x => x.stN) ? `; your previous seasons: ${pc(mean(others.filter(x => x.stN).map(x => x.stPct)))}` : ''}.</p>`
            : '<h3 class="wr-h">No Stream Team data</h3>'}`);

        // 11d. vs the NFL: every NFL roster played as a fantasy team (by projection), every week
        {
            const weeksIn = new Set(ts.list.map(g => g.week));
            const gm = {};
            nflRows.filter(r => r.season === season && weeksIn.has(r.week)).forEach(r => { (gm[r.team] = gm[r.team] || []).push(r); });
            const gms = Object.entries(gm).map(([team, l]) => ({ team, ppg: mean(l.map(r => r.score)), l }));
            const rank = 1 + gms.filter(g => g.ppg > ts.ppg).length;
            const topGm = gms.slice().sort((x, y) => y.ppg - x.ppg)[0];
            let tw = 0, tl = 0;
            if (topGm) topGm.l.forEach(r => { const g = ts.list.find(x => x.week === r.week); if (g) { if (g.pf > r.score) tw += 1; else if (g.pf < r.score) tl += 1; } });
            add(`<div class="wr-kicker">Vs the NFL</div>
                ${gms.length ? `<div class="wr-big wr-big-s">${big(round1(ts.nflPct * 100), 1, '%')}</div><div class="wr-unit">of NFL rosters beaten, week by week</div>
                <p class="wr-line">Played against every NFL team's own lineup each week, you went <b>${rec(ts.nflW, ts.nflL, ts.nflT)}</b>.
                    As an NFL GM you'd rank <b>${ord(rank)}</b> of ${gms.length + 1} by points a week.</p>
                <div class="wr-nflrow">${nflLogo(topGm.team)}<div><small>The NFL's best roster</small><b>${esc(topGm.team)} · ${f1(topGm.ppg)} a week</b><span>you went ${rec(tw, tl)} against it</span></div></div>
                <p class="wr-note">NFL lineups are picked by ESPN projections in this league's format (Vs the NFL page). Your win % here: ${top('nflPct')} of all ${N} team-seasons${others.length ? `; your previous seasons ${pc(mean(others.map(x => x.nflPct)))}` : ''}.</p>`
                : '<h3 class="wr-h">No NFL data</h3>'}`);
        }

        // 12. career points
        const cp = careerPoints(mode, season), prev = careerPoints(mode, season - 1);
        const myRank = cp.findIndex(r => r.oid === oid) + 1, me = cp[myRank - 1];
        const prevMe = prev.find(r => r.oid === oid);
        const prevRank = prevMe ? prev.findIndex(r => r.oid === oid) + 1 : null;
        const passed = prevMe ? cp.filter(r => { const p = prev.find(x => x.oid === r.oid); return r.oid !== oid && p && p.pts > prevMe.pts && r.pts < me.pts; }) : [];
        const shown = myRank <= 6 ? cp.slice(0, 6) : cp.slice(0, 5).concat([me]);
        add(`<div class="wr-kicker">Career points · ${mode === 'full' ? 'all games' : 'regular season'}</div>
            <div class="wr-big wr-big-s">${big(me.pts, 1)}</div><div class="wr-unit">points through ${season}: <b>${ord(myRank)}</b> of ${cp.length} managers all-time</div>
            <p class="wr-line">${prevRank ? (passed.length ? `Up from ${ord(prevRank)}: passed <b>${passed.map(r => esc(nameOf(r.oid))).join(', ')}</b> this season.` : myRank === prevRank ? `Held ${ord(myRank)} on the all-time list.` : `Was ${ord(prevRank)} a year ago.`) : 'The first season on the all-time list.'}
                This season added <b>${f0(ts.pf)}</b>.</p>
            ${bars(shown.map(r => ({ l: `${cp.indexOf(r) + 1}. ${mgrMini(nameOf(r.oid))}${esc(nameOf(r.oid))}`, v: r.pts, me: r.oid === oid })), f0)}`);

        // 13. career players
        const cpl = careerPlayers(mode, oid, season);
        const mostPts = cpl.slice().sort((x, y) => y.pts - x.pts).slice(0, 5);
        const loyal = cpl.slice().sort((x, y) => y.seasons.size - x.seasons.size || y.weeks - x.weeks)[0];
        add(`<div class="wr-kicker">All-time favorites</div>
            ${loyal ? shot(loyal.pid, 'xl') : ''}<h3 class="wr-h">${loyal ? esc(pName(loyal.pid)) : '-'}</h3>
            <p class="wr-line">${loyal ? `Your ride-or-die: on the roster in <b>${loyal.seasons.size}</b> season${loyal.seasons.size > 1 ? 's' : ''} (${[...loyal.seasons].sort().map(s => `'${String(s).slice(2)}`).join(', ')}), <b>${loyal.weeks}</b> weeks in all.` : ''}</p>
            <div class="wr-sub-h">Most points for ${esc(nm)}, career through ${season}</div>
            <ol class="wr-list">${mostPts.map((p, i) => `<li><span class="wr-n">${i + 1}</span>${who(p.pid)}<span class="wr-nm">${esc(pName(p.pid))}</span><span class="wr-v">${f0(p.pts)} · ${p.starts} st</span></li>`).join('')}</ol>
            <p class="wr-note">${cpl.length} different players have been on ${esc(nm)}'s roster; ${cpl.filter(p => p.starts).length} have started.</p>`);

        // 14. the playoffs (full season only)
        if (mode === 'full') {
            const q = qualRows.find(x => x.season === season && x.oid === oid);
            const post = ts.list.filter(g => g.period !== 'Regular');
            const pw = post.filter(g => g.pf > g.pa).length, pl = post.filter(g => g.pf < g.pa).length;
            const rows = post;
            add(`<div class="wr-kicker">The postseason</div>
                <div class="wr-big">${place ? ord(place) : '-'}</div><div class="wr-unit">final place · ${esc(q && q.bracket ? `${q.bracket} bracket` : 'postseason')}${q && q.seed ? `, seed ${q.seed}` : ''}</div>
                <p class="wr-line">Went <b>${rec(pw, pl)}</b> after the regular season.</p>
                <ol class="wr-list">${rows.map(g => `<li><span class="wr-n ${g.pf > g.pa ? 'win' : 'loss'}">${g.pf > g.pa ? 'W' : 'L'}</span><span class="wr-nm">${wkLabel(g)} vs ${esc(nameOf(g.cid))}</span><span class="wr-v">${GT.pts(g.pf)}-${GT.pts(g.pa)}</span></li>`).join('')}</ol>
                <div class="wr-chips">${accs.map(a => `<span class="wr-chip">★ ${esc(a)}</span>`).join('')}</div>`);
        }

        // 15. persona
        const per = persona(ts, inSeason);
        const type = per[0];
        add(`<div class="wr-kicker">Your manager type</div>
            <h3 class="wr-h wr-persona">${esc(type.name)}</h3><p class="wr-line">${esc(type.line)}</p>
            <div class="wr-sub-h">Your top traits · share of the league you beat</div>
            ${bars(per.slice(0, 3).map((p, i) => ({ l: esc(p.label), v: p.p, me: i === 0 })), v => `${v.toFixed(1)}%`)}
            <p class="wr-note">Your type is the trait you rank highest on among this season's teams.</p>`);

        // 16. season twin
        const tw = twin(ts, pool);
        if (tw) {
            const x = tw.x, xPlace = placeOf[`${x.season}|${x.oid}`], myPl = placeOf[`${season}|${oid}`];
            const xAw = accRows.filter(a => a.season === x.season && a.oid === x.oid && !/Place/.test(a.award)).map(a => a.award === 'In-Season Champion' ? 'Regular Season Champion' : a.award);
            add(`<div class="wr-kicker">Your season's twin</div>
                <div class="wr-twin"><img src="${GT.logo(x.name)}" alt=""><div><h3 class="wr-h">${esc(x.name)} · ${x.season}</h3>
                <div class="wr-sub">${esc(GT.teamName(b, x.name, x.season))} · ${rec(x.w, x.l, x.t)}</div></div></div>
                <div class="wr-twin-fin"><small>Where they finished</small><b>${xPlace === 1 ? 'Champion' : xPlace ? ord(xPlace) : 'In progress'}</b>
                    ${xAw.length ? `<div class="wr-chips">${xAw.map(a => `<span class="wr-chip">★ ${esc(a)}</span>`).join('')}</div>` : ''}</div>
                <p class="wr-line">The closest match to your season among <b>${tw.n}</b> ${tw.sameOk ? `seasons by other managers through ${season}` : 'earlier seasons by other managers'}.</p>
                <table class="wr-cmp"><thead><tr><th></th><th>${season}</th><th>${esc(x.name)} '${String(x.season).slice(2)}</th></tr></thead><tbody>
                ${TWIN_KEYS.map(([k, l, fmt]) => `<tr><td>${l}</td><td>${ts[k] == null ? '-' : fmt(ts[k])}</td><td>${x[k] == null ? '-' : fmt(x[k])}</td></tr>`).join('')}
                <tr><td>Final place</td><td>${myPl ? ord(myPl) : 'TBD'}</td><td>${xPlace ? ord(xPlace) : '-'}</td></tr></tbody></table>`);
        }

        // 17. summary
        add(`<div class="wr-kicker">${season} ${mode === 'full' ? 'Full Season' : 'Regular Season'} Wrapped</div>
            <div class="wr-sum-head"><img src="${GT.logo(nm)}" alt=""><div><h3 class="wr-team">${esc(team)}</h3><div class="wr-sub">${esc(nm)}</div></div></div>
            <div class="wr-sum">
                <div><small>Record</small><b>${rec(ts.w, ts.l, ts.t)}</b></div><div><small>${mode === 'full' && place ? 'Finish' : 'Standing'}</small><b>${mode === 'full' && place ? ord(place) : ord(ovr)}</b></div>
                <div><small>Points</small><b>${f0(ts.pf)}</b></div><div><small>Best week</small><b>${f1(ts.hi.pf)}</b></div>
                <div class="wide wr-sum-mvp">${mvp ? shot(mvp.pid) : ''}<div><small>MVP</small><b>${mvp ? esc(pName(mvp.pid)) : '-'}</b></div></div>
                <div><small>Draft</small><b>${gr ? `${esc(gr.pre || '-')} → ${esc(gr.post || '-')}` : '-'}</b></div><div><small>Efficiency</small><b>${f1(ts.eff)}%</b></div>
                <div><small>Moves</small><b>${ts.pickups + ts.trades}</b></div><div><small>All-time pts</small><b>${ord(myRank)}</b></div>
                <div class="wide"><small>Manager type</small><b>${esc(type.name)}</b></div>
            </div>
            <div class="wr-foot">grasstouchers.football</div>`);
        return S;
    }

    // ================================================================ the story player
    const stage = document.getElementById('wr-stage');
    let deck = [], at = 0, paused = false, capturing = false;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    function play() {
        setUrl();
        deck = slides();
        stage.innerHTML = `<div class="wr-progress">${deck.map(() => '<span><i></i></span>').join('')}</div>
            ${deck.map((s, i) => `<section class="wr-slide c${s.c}" data-i="${i}"><div class="wr-deco"><i></i><i></i></div><div class="wr-body">${s.html}</div></section>`).join('')}
            <button class="wr-tap prev" type="button" aria-label="Previous"></button><button class="wr-tap next" type="button" aria-label="Next"></button>`;
        stage.querySelector('.wr-tap.prev').addEventListener('click', () => go(at - 1));
        stage.querySelector('.wr-tap.next').addEventListener('click', () => go(at + 1));
        stage.querySelectorAll('.wr-progress i').forEach(i => i.addEventListener('animationend', () => { if (!paused) go(at + 1); }));
        go(0);
    }
    function go(i) {
        if (i < 0) i = 0;
        if (i >= deck.length) { setPaused(true); return; }                       // the summary stays up at the end
        at = i;
        stage.querySelectorAll('.wr-slide').forEach((s, k) => s.classList.toggle('on', k === at));
        stage.querySelectorAll('.wr-progress span').forEach((s, k) => {
            s.className = k < at ? 'done' : k === at ? 'now' : '';
            const bar = s.firstElementChild; bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = '';
        });
        if (at === deck.length - 1) setPaused(true); else stage.classList.toggle('paused', paused);
        const on = stage.querySelector(`.wr-slide[data-i="${at}"]`);
        countUp(on);
        fitText(on);
    }
    // Text is never cut off. Where wrapping leaves a single word alone on the last line, the text block is narrowed:
    // a two-line block to 60% of its one-line width (a 60/40 split), longer blocks a step at a time until the last line has
    // two words or more.
    function fitText(slide) {
        if (!slide) return;
        // table cells ignore max-width: their text goes in an inline block that can be narrowed
        slide.querySelectorAll('.wr-body td, .wr-body th').forEach(td => {
            if (!td.children.length && td.textContent.trim().includes(' ')) td.innerHTML = `<span class="wr-fit">${td.innerHTML}</span>`;
        });
        // a table with a wrapped header goes uniform: equal columns, and (after the orphan pass below) equal rows
        const tables = [...slide.querySelectorAll('.wr-body table')];
        tables.forEach(t => {
            t.classList.remove('wr-even');
            t.querySelectorAll('td, th').forEach(c => { c.style.height = ''; });
            const wrapped = [...t.querySelectorAll('th')].some(th => {
                if (!th.textContent.trim()) return false;
                const cs = getComputedStyle(th), lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
                const r = document.createRange(); r.selectNodeContents(th);
                return r.getBoundingClientRect().height > lh * 1.5;
            });
            if (wrapped) t.classList.add('wr-even');
        });
        [...slide.querySelectorAll('.wr-body *')].forEach(el => {
            if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return;
            const cs = getComputedStyle(el);
            if (cs.display === 'inline' || cs.display === 'contents') return;
            el.style.maxWidth = '';
            const orphan = () => {
                const words = [], walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
                for (let n = walk.nextNode(); n; n = walk.nextNode()) { const re = /\S+/g; let m; while ((m = re.exec(n.textContent))) words.push([n, m.index, m.index + m[0].length]); }
                if (words.length < 3) return false;
                const top = w => { const r = document.createRange(); r.setStart(w[0], w[1]); r.setEnd(w[0], w[2]); const b = r.getBoundingClientRect(); return b.top + b.height / 2; };
                const last = top(words[words.length - 1]), prev = top(words[words.length - 2]);
                return Math.abs(last - prev) > 2;                       // the last word sits on a line of its own
            };
            if (!orphan()) return;
            const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
            const lines = Math.round(el.getBoundingClientRect().height / lh);
            if (lines <= 2) {
                el.style.whiteSpace = 'nowrap'; const one = el.scrollWidth; el.style.whiteSpace = '';
                el.style.maxWidth = `${Math.ceil(one * 0.6) + 2}px`;     // two lines: the 60/40 split is the answer
                return;
            }
            let w = el.getBoundingClientRect().width;
            for (let k = 0; k < 12 && orphan(); k++) { w *= 0.94; el.style.maxWidth = `${Math.floor(w)}px`; }
            if (orphan()) el.style.maxWidth = '';
        });
        tables.filter(t => t.classList.contains('wr-even')).forEach(t => {
            const rows = [...t.querySelectorAll('tbody tr')];
            const h = Math.max(...rows.map(r => r.getBoundingClientRect().height));
            rows.forEach(r => [...r.cells].forEach(c => { c.style.height = `${h}px`; }));
        });
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fitText(stage.querySelector('.wr-slide.on')));
    function setPaused(v) {
        paused = v;
        stage.classList.toggle('paused', v);
        document.getElementById('wr-pause').textContent = v ? 'Play' : 'Pause';
    }
    function countUp(slide) {
        slide.querySelectorAll('[data-count]').forEach(el => {
            const end = Number(el.dataset.count), dec = Number(el.dataset.dec) || 0, suf = el.dataset.suffix || '';
            const fmt = v => v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + suf;
            if (reduce || capturing) { el.textContent = fmt(end); return; }
            const t0 = performance.now(), D = 900;
            const step = now => { const k = Math.min(1, (now - t0) / D), e = 1 - (1 - k) ** 3; el.textContent = fmt(end * e); if (k < 1) requestAnimationFrame(step); };
            requestAnimationFrame(step);
        });
    }
    document.getElementById('wr-prev').addEventListener('click', () => go(at - 1));
    document.getElementById('wr-next').addEventListener('click', () => go(at + 1));
    document.getElementById('wr-restart').addEventListener('click', () => { setPaused(false); go(0); });
    document.getElementById('wr-pause').addEventListener('click', () => { if (paused && at === deck.length - 1) { setPaused(false); go(0); } else setPaused(!paused); });
    stage.addEventListener('keydown', e => {
        if (e.key === 'ArrowRight') { go(at + 1); e.preventDefault(); }
        else if (e.key === 'ArrowLeft') { go(at - 1); e.preventDefault(); }
        else if (e.key === ' ') { setPaused(!paused); e.preventDefault(); }
    });


    // ================================================================ download as MP4
    // Each slide is drawn at 1080 px wide (html-to-image), then held ~3.4 s with a slow push-in, a cross-fade and
    // the progress bar, and encoded to H.264 in the browser (WebCodecs + mp4-muxer). Nothing leaves the browser.
    const loadScript = src => new Promise((res, rej) => {
        if ([...document.scripts].some(s => s.src === src)) return res();
        const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error(`Couldn't load ${src}`));
        document.head.appendChild(s);
    });
    let fontsCss = null;
    async function siteFonts() {
        if (fontsCss != null) return fontsCss;
        try {
            const link = [...document.querySelectorAll('link[rel="stylesheet"]')].find(l => /fonts\.googleapis\.com/.test(l.href));
            const css = await (await fetch(link.href)).text();
            const blocks = css.split('/*').map(b => b.trim()).filter(b => /^latin \*\//.test(b)).map(b => b.replace(/^latin \*\//, '').trim());
            const toData = async u => { const blob = await (await fetch(u)).blob(); return new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); }); };
            fontsCss = (await Promise.all(blocks.map(async b => { const m = b.match(/url\((https:[^)]+)\)/); return m ? b.replace(m[1], await toData(m[1])) : b; }))).join('\n');
        } catch (e) { fontsCss = ''; }
        return fontsCss;
    }
    async function makeVideo() {
        const btn = document.getElementById('wr-mp4'), label = btn.textContent;
        if (!('VideoEncoder' in window)) { alert('This browser can\'t make videos. Try Chrome, Edge or Safari.'); return; }
        btn.disabled = true; setPaused(true); capturing = true; stage.classList.add('wr-capturing');
        try {
            btn.textContent = 'Preparing…';
            await Promise.all([loadScript('https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js'),
                               loadScript('https://cdn.jsdelivr.net/npm/mp4-muxer@5.1.3/build/mp4-muxer.min.js')]);
            const W = 1080, H = 1944, FPS = 30, PR = W / 400;
            const HOLD = 3.4, LAST = 5, FADE = 0.4, ZOOM = 0.03;
            // The file has to stay under 20 MB (share limits): the bitrate is set from the story's length for a ~17 MB file,
            // and if the encoder still overshoots, the video is encoded again at a proportionally lower rate.
            const LIMIT = 19.5e6, TARGET = 17e6;
            const secs = (deck.length - 1) * HOLD + LAST;
            let codec = null;
            for (const c of ['avc1.640033', 'avc1.4d0033', 'avc1.42003e']) {
                const ok = await VideoEncoder.isConfigSupported({ codec: c, width: W, height: H, bitrate: 2e6, framerate: FPS }).catch(() => ({}));
                if (ok.supported) { codec = c; break; }
            }
            if (!codec) throw new Error('This browser can\'t encode MP4 (H.264) video. Try Chrome, Edge or Safari.');

            const ink = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#111';
            const fontEmbedCSS = await siteFonts();
            const opts = { pixelRatio: PR, width: 400, height: 720, fontEmbedCSS, style: { borderRadius: '0', boxShadow: 'none' },
                           filter: n => !(n.classList && (n.classList.contains('wr-progress') || n.classList.contains('wr-tap'))) };
            const still = async i => {
                go(i);                                                       // the live stage, animations off (wr-capturing)
                const slide = stage.querySelector(`.wr-slide[data-i="${i}"]`);
                const imgs = [...slide.querySelectorAll('img')];
                imgs.forEach(im => { im.loading = 'eager'; });
                await Promise.all(imgs.map(im => im.complete ? null : new Promise(r => { im.onload = im.onerror = r; })));
                await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
                fitText(slide);
                const c = await htmlToImage.toCanvas(stage, opts);
                return createImageBitmap(c);
            };
            const stills = [];
            for (let i = 0; i < deck.length; i++) { btn.textContent = `Rendering ${i + 1} / ${deck.length}…`; stills.push(await still(i)); }

            const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
            const ctx = canvas.getContext('2d');
            const bar = (i, t) => {                                          // the story progress bar, as on the page
                const pad = 32, gap = 8, y = 27, h = 8, n = deck.length, w = (W - pad * 2 - gap * (n - 1)) / n;
                for (let k = 0; k < n; k++) {
                    const x = pad + k * (w + gap);
                    ctx.globalAlpha = 0.28; ctx.fillStyle = '#7f7f7f'; ctx.fillRect(x, y, w, h);
                    const fill = k < i ? 1 : k === i ? t : 0;
                    if (fill) { ctx.globalAlpha = 1; ctx.fillStyle = ink; ctx.fillRect(x, y, w * fill, h); }
                }
                ctx.globalAlpha = 1;
            };
            const zoomDraw = (img, z, alpha) => { ctx.globalAlpha = alpha; ctx.drawImage(img, (W - W * z) / 2, (H - H * z) / 2, W * z, H * z); ctx.globalAlpha = 1; };
            const encodeAt = async (rate, pass) => {
                const muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: 'avc', width: W, height: H }, fastStart: 'in-memory' });
                let fail = null, f = 0;
                const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: e => { fail = e; } });
                const cfg = { codec, width: W, height: H, bitrate: Math.round(rate), framerate: FPS, bitrateMode: 'constant' };
                if (!(await VideoEncoder.isConfigSupported(cfg).catch(() => ({}))).supported) delete cfg.bitrateMode;
                enc.configure(cfg);
                const push = async () => {
                    if (fail) throw fail;
                    const vf = new VideoFrame(canvas, { timestamp: Math.round(f * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
                    enc.encode(vf, { keyFrame: f % (FPS * 4) === 0 }); vf.close(); f += 1;
                    while (enc.encodeQueueSize > 12) await new Promise(r => setTimeout(r, 4));
                };
                for (let i = 0; i < stills.length; i++) {
                    btn.textContent = `Encoding${pass ? ' again (smaller)' : ''} ${i + 1} / ${stills.length}…`;
                    const cur = stills[i], prev = stills[i - 1];
                    const total = Math.round((i === stills.length - 1 ? LAST : HOLD) * FPS), fade = prev ? Math.round(FADE * FPS) : 0;
                    for (let k = 0; k < total; k++) {
                        const t = k / total;
                        ctx.clearRect(0, 0, W, H);
                        if (prev && k < fade) zoomDraw(prev, 1 + ZOOM, 1);
                        zoomDraw(cur, 1 + ZOOM * t, prev && k < fade ? k / fade : 1);
                        bar(i, t);
                        await push();
                    }
                }
                await enc.flush(); enc.close(); muxer.finalize();
                return muxer.target.buffer;
            };
            let rate = Math.min(4e6, TARGET * 8 / secs), buf = null;
            for (let pass = 0; pass < 3; pass++) {
                buf = await encodeAt(rate, pass);
                if (buf.byteLength <= LIMIT) break;
                rate *= (TARGET / buf.byteLength) * 0.95;
            }
            stills.forEach(b => b.close && b.close());
            if (buf.byteLength > 20e6) throw new Error('The video came out over 20 MB.');
            btn.textContent = 'Finishing…';
            const blob = new Blob([buf], { type: 'video/mp4' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `${season}-${nameOf(oid).toLowerCase().replace(/[^a-z0-9]+/g, '-')}-wrapped-${mode === 'full' ? 'full-season' : 'regular-season'}.mp4`;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        } catch (e) {
            console.error(e);
            alert(`Couldn't make the video: ${e.message || e}`);
        } finally {
            capturing = false; stage.classList.remove('wr-capturing'); go(0);
            btn.disabled = false; btn.textContent = label;
        }
    }
    document.getElementById('wr-mp4').addEventListener('click', makeVideo);

    const E = await fbsP;
    drawTiles();
    play();
})();
