/* Trade trees, shared by the Transactions page (which deals get a "View trade tree" button) and the Trade Tree page.
   A tree starts at a trade (both sides) or a pickup (waiver claim / free-agent add) and follows every player the manager
   received: a player released or kept to the end of the season ends his branch, a player traded away continues the
   branch through what came back. A move only HAS a tree when at least one later trade grew out of it.
   Trades undone before any game was played (both halves carry a 'reversed' note) never happened. */
window.TTREE = (function () {
    const reversed = m => String(m.note || '').startsWith('reversed');

    // moveRows: {id, tx, kind, season, week, at, oid, cid, note, ...}; playerRows: {id (move), pid, dir}
    function index(moveRows, playerRows) {
        const moves = {};
        moveRows.forEach(m => { moves[m.id] = { ...m, ins: [], outs: [] }; });
        playerRows.forEach(r => { const m = moves[r.id]; if (m) (r.dir === 'IN' ? m.ins : m.outs).push(r.pid); });
        // chronological: season, effective week, then the timestamp when both have one, then id
        const cmp = (x, y) => (x.season - y.season) || ((x.week || 0) - (y.week || 0))
            || (x.at && y.at && x.at !== y.at ? (x.at < y.at ? -1 : 1) : 0) || (x.id - y.id);
        const after = (x, y) => cmp(x, y) > 0;
        const sorted = Object.values(moves).filter(m => !reversed(m)).sort(cmp);
        const byOwner = {};   // season|oid -> that manager's moves, in order
        sorted.forEach(m => (byOwner[`${m.season}|${m.oid}`] = byOwner[`${m.season}|${m.oid}`] || []).push(m));
        // the other side of a trade: same transaction and week, owners swapped
        const partnerOf = m => m.kind !== 'TRADE' ? null
            : (byOwner[`${m.season}|${m.cid}`] || []).find(x => x.kind === 'TRADE' && x.tx === m.tx && x.cid === m.oid && x.week === m.week) || null;
        // how manager oid let go of a player received in move m: the next move of theirs sending him out (null = kept)
        const leaving = (pid, oid, m) => (byOwner[`${m.season}|${oid}`] || []).find(x => x.outs.includes(pid) && after(x, m)) || null;
        // the move ids of every later trade that grew out of move id (both sides for a trade)
        const cache = {};
        function laterTrades(id) {
            if (cache[id]) return cache[id];
            const root = moves[id];
            if (!root || reversed(root) || !['TRADE', 'PICKUP'].includes(root.kind)) return (cache[id] = []);
            const roots = [root, partnerOf(root)].filter(Boolean);
            const seen = new Set(roots.map(m => m.id)), out = [];
            (function grow(list) {
                list.forEach(m => m.ins.forEach(pid => {
                    const x = leaving(pid, m.oid, m);
                    if (x && x.kind === 'TRADE' && !seen.has(x.id)) { seen.add(x.id); out.push(x.id); grow([x]); }
                }));
            })(roots);
            cache[id] = out;
            const p = partnerOf(root); if (p) cache[p.id] = out;
            return out;
        }
        return { moves, sorted, after, partnerOf, leaving, laterTrades, hasTree: id => laterTrades(id).length > 0 };
    }
    // tree links use a key that survives database rebuilds (move ids are renumbered on every migration):
    // the transaction id, the tree owner and the effective week (one transaction id can hold two roster-swap trades)
    const href = m => SITE.url(`pages/past-seasons/trade-tree.html?tx=${encodeURIComponent(m.tx)}&o=${m.oid}&w=${m.week}`);
    return { index, reversed, href };
})();
