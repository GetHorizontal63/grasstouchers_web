/* The player page's Scoring Clock: when in a game a player scores his fantasy points, against the MEDIAN player of four
   groups at his position, by where players were in our league each week: the top quartile of starters, all starters,
   all rostered (IR left out) and all players (free agents included). Data: data/player_stats/timing
   (NEW/python/scoring_timing.py), every season scored with the current season's rules; regular season + playoffs.
   A group is made of player-seasons, counting only the games in that status, with at least a quarter of the most games
   anyone has in it; the top quartile is by points per started game. Buckets under 5 minutes are empty for most players,
   so their median would be 0: there the lines are the median pace over a rolling 5 minutes, scaled to the bucket.
   Seconds run 0 = kickoff, 900 = Q2 ... 3600 = overtime.
   SCLOCK.render(host, id, { name, pos }). Needs SITE, GT, PS and echarts. */
window.SCLOCK = (() => {
    const { esc, color } = SITE;
    const Q = 900, REG = 3600;
    const SCALES = [[900, 'Quarter'], [300, '5 min'], [180, '3 min'], [60, '1 min'], [30, '30 sec'], [15, '15 sec'], [5, '5 sec'], [1, '1 sec']];
    const MEASURES = [['total', 'Total'], ['game', 'Per Game'], ['share', 'Share']];
    const get = path => fetch(`${window.PLAYER_STATS_URL || SITE.url('data/player_stats')}/timing/${path}`, { credentials: 'same-origin' })
        .then(r => { if (!r.ok) throw new Error(path); return r.json(); });
    const fileCache = {};
    const fieldOf = (season, group) => { const f = `field_${season}_${group.replace('/', '')}.json`; return fileCache[f] || (fileCache[f] = get(f).then(d => d.players).catch(() => ({}))); };
    const GROUPS = [['top', 'Top quartile of starters', 'Top 25%', 'solid'], ['start', 'All starters', 'Starters', 'solid'],
                    ['roster', 'All rostered', 'Rostered', 'dashed'], ['all', 'All players', 'All', 'dotted']];
    const WINDOW = 300, SIZE = REG + 3600;
    const median = v => { if (!v.length) return null; const x = Float64Array.from(v).sort(), m = x.length >> 1; return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2; };
    // one player's games -> { n, sum, cum }: cum[t] = points scored before second t
    function curve(gamesList, from) {
        const cum = new Float64Array(SIZE + 1);
        gamesList.forEach(ev => { for (let i = from; i < ev.length; i += 2) cum[Math.min(ev[i], SIZE - 1) + 1] += ev[i + 1] / 100; });
        for (let t = 1; t <= SIZE; t++) cum[t] += cum[t - 1];
        return { n: gamesList.length, sum: cum[SIZE], cum };
    }
    // the comparison groups of one season
    function groupsOf(players) {
        const pool = min => {
            const u = Object.values(players).map(gs => gs.filter(g => g[0] >= min)).filter(gs => gs.length);
            const most = Math.max(0, ...u.map(gs => gs.length));
            return u.filter(gs => gs.length >= most / 4).map(gs => curve(gs, 1));
        };
        const start = pool(2);
        return { top: start.slice().sort((a, b) => b.sum / b.n - a.sum / a.n).slice(0, Math.ceil(start.length / 4)), start, roster: pool(1), all: pool(0) };
    }
    const period = t => t >= REG ? 'OT' : `Q${Math.floor(t / Q) + 1}`;
    const clock = left => `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    const f1 = v => v !== 0 && Math.abs(v) < 0.05 ? (v < 0 ? '>-0.1' : '<0.1') : v.toFixed(1);
    const ordinal = n => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'}`;

    async function render(host, id, p) {
        const group = PS.groupOf(p.pos);
        if (!host || !window.echarts || !['QB', 'RB', 'WR', 'TE', 'K', 'P', 'D/ST'].includes(group)) { if (host) host.remove(); return; }
        let mine, games;
        try { [mine, games] = await Promise.all([get(`${encodeURIComponent(id)}.json`), PS.games()]); } catch (_) { host.remove(); return; }
        const list = mine.games.map(([g, ev]) => ({ season: games[g] && games[g].season, ev })).filter(x => x.season);
        const seasons = [...new Set(list.map(x => x.season))].sort((a, b) => b - a);
        if (!seasons.length) { host.remove(); return; }
        const count = s => list.filter(x => x.season === s).length;
        const state = { season: count(seasons[0]) < 6 && seasons.length > 1 ? 'career' : String(seasons[0]), measure: 'total', scale: 300 };

        const seg = (key, opts) => `<div class="seg sck-${key}" data-key="${key}">${opts.map(([v, l]) => `<button type="button" data-v="${v}">${l}</button>`).join('')}</div>`;
        host.innerHTML = `<div class="panel-head sck-head"><div><div class="eyebrow" id="sck-sub"></div><h2 class="section-title">Scoring Clock</h2></div></div>
            <div class="sck-ctl"><select class="select" id="sck-season" aria-label="Season"><option value="career">Career</option>${seasons.map(s => `<option value="${s}">${s}</option>`).join('')}</select>
                ${seg('measure', MEASURES)}${seg('scale', SCALES)}</div>
            <div class="stat-tiles sck-tiles" id="sck-tiles"></div>
            <div class="panel"><div class="panel-head"><h3 class="panel-title">Points by Game Clock</h3><span class="muted" id="sck-unit"></span></div><div class="sck-chart" id="sck-bars"></div></div>
            <div class="panel"><div class="panel-head"><h3 class="panel-title">Share of Points Scored So Far</h3></div><div class="sck-cum" id="sck-cum"></div></div>`;
        const $ = k => host.querySelector(`#sck-${k}`);
        $('season').value = state.season;
        const bars = echarts.init($('bars')), cum = echarts.init($('cum'));
        window.addEventListener('resize', () => { bars.resize(); cum.resize(); });

        const seasonCache = {};
        const seasonGroups = s => seasonCache[s] || (seasonCache[s] = fieldOf(s, group).then(players => ({ players, groups: groupsOf(players) })));
        async function load() {
            const span = state.season === 'career' ? seasons : [Number(state.season)];
            const data = await Promise.all(span.map(seasonGroups));
            const groups = Object.fromEntries(GROUPS.map(([k]) => [k, data.flatMap(d => d.groups[k])]));
            const field = {};                                       // points per quarter of everyone at the position, for the rank
            data.forEach(d => Object.entries(d.players).forEach(([pid, gs]) => { const f = field[pid] = field[pid] || [0, 0, 0, 0, 0, 0]; f[0] += gs.length;
                gs.forEach(ev => { for (let i = 1; i < ev.length; i += 2) f[Math.min(Math.floor(ev[i] / Q), 4) + 1] += ev[i + 1]; }); }));
            return { me: curve(list.filter(x => span.includes(x.season)).map(x => x.ev), 0), groups, field };
        }

        function buckets(size, d) {
            let end = REG;                                          // overtime only when he scored in it
            for (let t = SIZE - 1; t >= end; t--) if (d.me.cum[t + 1] !== d.me.cum[t]) { end = t + 1; break; }
            if (end > REG) end = REG + Math.ceil((end - REG) / 300) * 300;
            const out = [];
            for (let q = 0; q < 4; q++) for (let t = q * Q; t < (q + 1) * Q; t += size) out.push([t, t + size]);
            for (let t = REG; t < end; t += size) out.push([t, Math.min(t + size, end)]);
            return out;
        }

        let run = 0;
        async function draw() {
            const token = ++run, d = await load();
            if (token !== run) return;                              // a newer choice is already drawing
            host.querySelectorAll('.seg').forEach(s => s.querySelectorAll('button').forEach(b => { const on = b.dataset.v === String(state[s.dataset.key]); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }));
            const { me, groups, field } = d, size = state.scale, B = buckets(size, d);
            const shown = GROUPS.filter(([k]) => groups[k].length), NAMES = [p.name, ...shown.map(g => g[1])];
            const COLOR = { top: color('alt'), start: color('ink'), roster: '#a855f7', all: color('muted') };
            const own = state.measure === 'share' ? (me.sum > 0 ? 100 / me.sum : 0) : state.measure === 'game' ? 1 / me.n : 1;
            const values = B.map(([a, b]) => +((me.cum[b] - me.cum[a]) * own).toFixed(4));
            // a group's median player: points per game (or share of his points) from a to b
            const mid = (list, a, b, share) => median((share ? list.filter(x => x.sum > 0) : list).map(x => (x.cum[b] - x.cum[a]) / (share ? x.sum / 100 : x.n)));
            const rolling = size < WINDOW, scaleUp = state.measure === 'total' ? me.n : 1;
            const lineOf = list => { const memo = {}; return B.map(([a, b]) => {
                if (!rolling) return +(mid(list, a, b, state.measure === 'share') * scaleUp).toFixed(4);
                // the 5 minutes around the bucket, kept inside its half (or overtime), worked out every 15 seconds
                const c = Math.floor((a + b) / 2 / 15) * 15, lo = a >= REG ? REG : a >= REG / 2 ? REG / 2 : 0, hi = a >= REG ? B[B.length - 1][1] : lo + REG / 2;
                const from = Math.max(lo, Math.min(c - WINDOW / 2, hi - WINDOW)), to = Math.min(hi, from + WINDOW);
                const rate = memo[from] ?? (memo[from] = mid(list, from, to, state.measure === 'share') / (to - from));
                return +(rate * (b - a) * scaleUp).toFixed(4); }); };
            const unit = state.measure === 'share' ? '%' : '';
            const at = t => t >= REG ? `OT +${clock(t - REG)}` : `${period(t)} ${clock(Q - t % Q)}`;
            const rangeOf = ([a, b]) => size === Q ? (a >= REG ? 'Overtime' : period(a)) : size === 1 ? at(a) : a >= REG ? `OT +${clock(a - REG)} to +${clock(b - REG)}` : `${period(a)} ${clock(Q - a % Q)} to ${clock(Q - a % Q - size)}`;
            $('sub').textContent = `${state.season === 'career' ? 'Career' : state.season} · ${me.n} games · ${GT.pts(me.sum)} timed fantasy points`;
            $('unit').textContent = `${{ total: `Points over ${me.n} games`, game: 'Points per game', share: '% of all points' }[state.measure]} · ${rolling ? 'rolling 5-min medians' : 'medians'}`;

            // quarter tiles: points per game, ranked among players at the position with a quarter of the most games
            const most = Math.max(...Object.values(field).map(f => f[0]), 0);
            const peers = Object.entries(field).filter(([pid, f]) => f[0] >= most / 4 || pid === String(id)).map(([pid, f]) => ({ pid, q: f.slice(1).map(v => v / 100 / f[0]) }));
            const self = peers.find(x => x.pid === String(id));
            $('tiles').innerHTML = ['Q1', 'Q2', 'Q3', 'Q4', 'Overtime'].map((l, i) => {
                const a = i * Q, b = i === 4 ? SIZE : a + Q, rank = self ? peers.filter(x => x.q[i] > self.q[i] + 1e-9).length + 1 : null;
                return `<div class="stat-tile"><div class="v">${f1((me.cum[b] - me.cum[a]) / me.n)}</div><div class="l">${l} pts / game</div>
                    <div class="s">${rank && (i < 4 || self.q[4]) ? `${ordinal(rank)} of ${peers.length} ${esc(group)}` : '&nbsp;'}</div>
                    <ul class="sck-med">${GROUPS.map(([k, , short]) => { const m = mid(groups[k], a, b, false); return `<li><span>${short}</span><b>${m == null ? '-' : f1(m)}</b></li>`; }).join('')}</ul></div>`; }).join('');

            const text = { color: color('muted'), fontFamily: 'Inter, sans-serif', fontSize: 11 };
            const tip = { backgroundColor: color('surface'), borderColor: color('line'), textStyle: { color: color('ink'), fontFamily: 'Inter, sans-serif', fontSize: 12 } };
            const legend = { type: 'scroll', top: 0, left: 0, itemWidth: 16, itemHeight: 8, textStyle: { ...text, color: color('ink-2') } };
            const phone = $('bars').clientWidth < 600, fine = B.length > 150;
            const starts = new Set(B.map(([a], i) => a % Q === 0 && a <= REG ? i : -1).filter(i => i > 0));   // first bar of each later quarter
            const line = (name, data, c, dash) => ({ name, type: 'line', data, step: 'middle', symbol: size === Q ? 'circle' : 'none', symbolSize: 7,
                lineStyle: { width: 2, color: c, type: dash }, itemStyle: { color: c }, emphasis: { disabled: true }, z: 3 });
            bars.setOption({
                animation: !fine, legend: { ...legend, data: NAMES },
                grid: { left: 44, right: 26, top: 40, bottom: 74 },
                tooltip: { ...tip, trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true,
                    formatter: ps => `<b>${rangeOf(B[ps[0].dataIndex])}</b>${ps.map(x => `<br>${x.marker}${esc(x.seriesName)} <b>${f1(x.value)}${unit}</b>`).join('')}` },
                xAxis: { type: 'category', data: B.map(([a]) => size === Q ? period(a) : at(a)), axisLabel: { ...text, hideOverlap: true, interval: size === Q ? 0 : 'auto' },
                    splitLine: { show: true, interval: i => starts.has(i), lineStyle: { color: color('line-strong'), type: 'dashed' } },
                    axisTick: { show: false }, axisLine: { onZero: false, lineStyle: { color: color('line-strong') } } },
                yAxis: { type: 'value', axisLabel: { ...text, formatter: v => `${+v.toFixed(2)}${unit}` }, splitLine: { lineStyle: { color: color('track') } } },
                // every scale can be zoomed and dragged; the second-by-second ones need it
                dataZoom: [{ type: 'slider', height: 20, bottom: 10, borderColor: color('line'), fillerColor: `rgba(${color('accent-rgb')},.18)`, showDetail: false, brushSelect: false,
                             handleStyle: { color: color('accent') }, dataBackground: { lineStyle: { color: color('line-strong') }, areaStyle: { color: color('track') } } },
                           { type: 'inside', zoomOnMouseWheel: 'ctrl', moveOnMouseWheel: false, moveOnMouseMove: !phone }],
                series: [{ name: NAMES[0], type: 'bar', data: values, itemStyle: { color: color('accent') }, barCategoryGap: fine ? '0%' : '18%', barMinWidth: 1, z: 2 },
                         ...shown.map(([k, name, , dash]) => line(name, lineOf(groups[k]), COLOR[k], dash))]
            }, true);

            // running share of all points, sampled every 15 seconds
            const end = B[B.length - 1][1], xs = []; for (let t = 0; t <= end; t += 15) xs.push(t);
            const running = list => { const u = list.filter(x => x.sum > 0); return xs.map(x => [x, u.length ? +(median(u.map(c => c.cum[x] / c.sum)) * 100).toFixed(2) : 0]); };
            cum.setOption({
                legend: { ...legend, data: NAMES }, grid: { left: 44, right: 12, top: 40, bottom: 28 },
                tooltip: { ...tip, trigger: 'axis', confine: true, formatter: ps => `<b>${ps[0].value[0] >= REG && ps[0].value[0] < REG + 15 ? 'End of Q4' : at(ps[0].value[0])}</b>${ps.map(x => `<br>${x.marker}${esc(x.seriesName)} <b>${f1(x.value[1])}%</b>`).join('')}` },
                xAxis: { type: 'value', min: 0, max: end, interval: Q, axisLabel: { ...text, align: 'left', showMaxLabel: end > REG && end - REG >= Q, formatter: t => t < end ? period(t) : '' }, splitLine: { lineStyle: { color: color('line-strong'), type: 'dashed' } }, axisTick: { show: false } },
                yAxis: { type: 'value', min: 0, max: 100, axisLabel: { ...text, formatter: '{value}%' }, splitLine: { lineStyle: { color: color('track') } } },
                series: [[p.name, [me], color('accent'), 'solid'], ...shown.map(([k, name, , dash]) => [name, groups[k], COLOR[k], dash])].map(([name, list, c, dash], i) => ({
                    name, type: 'line', data: running(list), symbol: 'none', lineStyle: { width: i ? 2 : 3, color: c, type: dash }, itemStyle: { color: c }, z: i ? 2 : 3 }))
            }, true);
        }
        $('season').addEventListener('change', e => { state.season = e.target.value; draw(); });
        host.querySelectorAll('.seg').forEach(s => s.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
            state[s.dataset.key] = s.dataset.key === 'scale' ? Number(b.dataset.v) : b.dataset.v; draw(); }));
        new MutationObserver(() => draw()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        await draw();
    }
    return { render };
})();
