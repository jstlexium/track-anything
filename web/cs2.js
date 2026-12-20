'use strict';
// Counter-Strike 2, dessiné comme la Carrière Valorant (pc-valorant.js sur PC, valorant.js sur téléphone).
// Compte : connexion Steam officielle (OpenID, steamLogin) ; rangs, notes et 100 dernières parties : API publique de Leetify
// (Valve n'en donne pas) ; sur PC en plus, partie en cours + parties de ce PC par Game State Integration (rust/src/cs2.rs).

const LEETIFY = 'https://api-public.cs-prod.leetify.com';
// Clé de l'appli « Track Anything » (compte Leetify de Tino) ; l'API publique refuse les appels sans clé.
const LEETIFY_KEY = '883e7620-6d60-4eb2-b957-61ce9e780c62';
const LEETIFY_IMG = 'https://leetify.com/assets/images';

const CS_RANKS = ['Non classé', 'Argent I', 'Argent II', 'Argent III', 'Argent IV', 'Argent Élite', 'Argent Élite Master',
  'Gold Nova I', 'Gold Nova II', 'Gold Nova III', 'Gold Nova Master', 'Master Guardian I', 'Master Guardian II',
  'Master Guardian Elite', 'Distinguished Master Guardian', 'Legendary Eagle', 'Legendary Eagle Master', 'Supreme Master First Class', 'Global Elite'];
// Files de Leetify (data_source de /v3/profile/matches) ; « matchmaking » = Premier.
const CS_QUEUES = { matchmaking: 'Premier', matchmaking_competitive: 'Compétitif', matchmaking_wingman: 'Wingman', faceit: 'FACEIT', other: 'Autre' };
// Couleurs du rang Premier, par tranche de 5 000 (comme en jeu).
const csPremierColor = (r) => ['#b0c3d9', '#8cc6ff', '#6a7dff', '#c166ff', '#f03cff', '#eb4b4b'][Math.floor(r / 5000)] || '#ffd700';
const csMap = (m) => (m || '').replace(/^(de|cs|ar|dz)_/, '').replace(/^./, (c) => c.toUpperCase());
const csMapImg = (m, small) => `${LEETIFY_IMG}/maps-webp/${small ? 'small/' : ''}${m}${small ? '_small' : ''}.webp`;
const csRankImg = (kind, n) => `${LEETIFY_IMG}/rank-icons/${kind}${n}.png`;
const csNum = (n, d = 0) => Number(n).toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d });
const csSigned = (n, d = 0) => (n > 0 ? '+' : '') + csNum(n, d);
const csHs = (m) => (m.kills ? Math.round(100 * m.hsk / m.kills) : 0);
/** Image cachée si elle manque (carte récente absente chez Leetify). */
const csImg = (src, cls) => { const i = img(src, cls); if (i) i.onerror = () => { i.style.visibility = 'hidden'; }; return i; };

/** Insigne Premier : le score sur une plaque à la couleur de sa tranche. */
const csPremier = (r, size = 20) => h('span', {
  style: { display: 'inline-block', padding: `${size / 5}px ${size / 2}px`, borderRadius: '6px', fontWeight: 800, fontSize: size + 'px',
    color: r ? csPremierColor(r) : 'var(--dim)', background: `color-mix(in srgb, ${r ? csPremierColor(r) : '#888'} 16%, transparent)`,
    border: `1px solid ${r ? csPremierColor(r) : '#888'}`, transform: 'skewX(-12deg)', whiteSpace: 'nowrap' },
}, r ? csNum(r) : '—');

// ======================= Comptes Steam =======================
// Gardés comme les comptes Epic (secretGet / secretSet) : {active, list: [{id, name}]}.
async function steamAccounts() {
  try { return JSON.parse(await call('secretGet', { key: 'steam-accounts' })) || { active: null, list: [] }; } catch { return { active: null, list: [] }; }
}
const steamSave = (a) => call('secretSet', { key: 'steam-accounts', value: JSON.stringify(a) });

/** Connexion sur la page officielle de Steam (l'app ne voit jamais le mot de passe) : on reçoit le SteamID64. */
async function steamConnect() {
  const id = await call('steamLogin');
  const p = await csSteamProfile(id);
  const a = await steamAccounts();
  a.list = a.list.filter((x) => x.id !== id).concat({ id, name: p.name || id });
  a.active = id;
  await steamSave(a);
}
async function steamUse(id) {
  const a = await steamAccounts();
  a.active = id;
  await steamSave(a);
}
async function steamDisconnect(id) {
  const a = await steamAccounts();
  const gone = id || a.active;
  a.list = a.list.filter((x) => x.id !== gone);
  if (a.active === gone) a.active = a.list.length ? a.list[0].id : null;
  await steamSave(a);
}
async function steamAccountSheet() {
  const a = await steamAccounts();
  openSheet(h('h3', 'Comptes Steam'), accountSwitcher(a.list, a.active, { use: steamUse, add: steamConnect, remove: steamDisconnect }, 'Ajouter un compte Steam'),
    h('p.small.muted', 'La connexion se fait sur la page officielle de Steam : l\'app ne voit jamais ton mot de passe.'));
}

/** Comme withEpic : page de connexion sans compte, sinon le compte ouvert en puce (liste des comptes au clic). */
async function withSteam(ctx, render) {
  const a = await steamAccounts();
  const me = a.list.find((x) => x.id === a.active);
  if (!me) {
    return h('div.empty', h('div', { style: { fontSize: '40px' } }, '🔒'),
      h('p', 'Connecte ton compte Steam pour voir ton rang Premier, tes stats et tes parties.'),
      h('p.small', 'La connexion se fait sur la page officielle de Steam : l\'app ne voit jamais ton mot de passe.'),
      h('button.btn', {
        onclick: async () => {
          try { await steamConnect(); } catch (e) { if (e.message !== 'cancel' && e.message !== 'login') alert(errorText(e)); }
          refresh();
        },
      }, 'Se connecter à Steam'));
  }
  if (ctx.live()) ctx.extra.prepend(h('button.chip', { onclick: steamAccountSheet }, me.name || 'Compte'));
  return render(me);
}

// ======================= Données =======================
/** Pseudo et avatar d'un profil Steam public (page XML du profil, sans clé). */
async function csSteamProfile(id) {
  try {
    const t = (await http(`https://steamcommunity.com/profiles/${id}/?xml=1`)).text;
    const tag = (k) => ((t.match(new RegExp(`<${k}><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></${k}>`)) || t.match(new RegExp(`<${k}>([^<]*)</${k}>`)) || [])[1] || '').trim();
    return { name: tag('steamID'), avatar: tag('avatarFull') };
  } catch { return {}; }
}

/** SteamID64 d'un lien de profil Steam, d'un pseudo de lien perso (steamcommunity.com/id/…) ou de l'ID lui-même. */
async function csSteamId(text) {
  const t = text.trim();
  const id = t.match(/(?:^|profiles\/)(7656\d{13})\b/);
  if (id) return id[1];
  const vanity = (t.match(/\/id\/([^/?#]+)/) || [])[1] || (/^[\w-]{2,32}$/.test(t) ? t : '');
  if (!vanity) throw new Error(tr('Lien de profil Steam non reconnu.'));
  const r = await http(`https://steamcommunity.com/id/${encodeURIComponent(vanity)}/?xml=1`);
  const found = (r.text.match(/<steamID64>(\d{17})<\/steamID64>/) || [])[1];
  if (!found) throw new Error(tr('Aucun profil Steam avec ce lien.'));
  return found;
}

async function leetify(path) {
  const r = await http(LEETIFY + path, { headers: { _leetify_key: LEETIFY_KEY } });
  return r.status === 404 ? null : parseOk(r);
}

/** Parties de Leetify au format de la Carrière (la plus récente d'abord) ; delta = points Premier gagnés ou perdus. */
function csMatches(id, profile, list) {
  const ranks = Object.fromEntries((profile.recent_matches || []).map((r) => [r.id, r]));
  const out = (list || []).map((x) => {
    const s = (x.stats || []).find((p) => p.steam64_id === id) || {};
    const r = ranks[x.id] || {};
    return {
      id: x.id, start: Date.parse(x.finished_at), map: x.map_name, queue: CS_QUEUES[x.data_source] ? x.data_source : 'other',
      ours: s.rounds_won || 0, enemy: s.rounds_lost || 0, result: Math.sign((s.rounds_won || 0) - (s.rounds_lost || 0)),
      kills: s.total_kills || 0, deaths: s.total_deaths || 0, assists: s.total_assists || 0, hsk: s.total_hs_kills || 0,
      adr: Math.round(s.dpr || 0), rounds: s.rounds_count || 0, mvps: s.mvps || 0, rating: (s.leetify_rating || 0) * 100,
      rank: r.rank || 0, rankType: r.rank_type,
    };
  }).filter((m) => m.start);
  let prev = null;
  for (const m of [...out].reverse()) {
    if (m.rankType !== 11 || !m.rank) continue;
    if (prev != null) m.delta = m.rank - prev;
    prev = m.rank;
  }
  return out;
}

/** Profil + parties + Steam, gardés sur l'appareil (relus au plus toutes les 2 min, sauf Actualiser ; hors ligne : dernière copie). */
async function csLoad(id, force) {
  const file = `cs2-career-${id}.json`;
  const saved = await readJson(file);
  if (saved && !force && Date.now() - saved.at < 120e3) return saved;
  try {
    const [profile, list, steam] = await Promise.all([leetify(`/v3/profile?steam64_id=${id}`), leetify(`/v3/profile/matches?steam64_id=${id}`), csSteamProfile(id)]);
    const data = { at: Date.now(), profile, steam, matches: profile ? csMatches(id, profile, list) : [] };
    writeJson(file, data);
    return data;
  } catch (e) {
    if (saved) return saved;
    throw e;
  }
}

const csStats = {
  kd: (m) => m.reduce((t, x) => t + x.kills, 0) / Math.max(1, m.reduce((t, x) => t + x.deaths, 0)),
  win: (m) => (m.length ? 100 * m.filter((x) => x.result > 0).length / m.length : 0),
  adr: (m) => m.reduce((t, x) => t + x.adr * x.rounds, 0) / Math.max(1, m.reduce((t, x) => t + x.rounds, 0)),
  hs: (m) => 100 * m.reduce((t, x) => t + x.hsk, 0) / Math.max(1, m.reduce((t, x) => t + x.kills, 0)),
  rating: (m) => m.reduce((t, x) => t + x.rating, 0) / Math.max(1, m.length),
};
const csQueueOf = () => localStorage.getItem('cs2-career-queue') || 'matchmaking';
const csInQueue = (m, q) => q === 'all' || m.queue === q;

/** Bilan du jour + courbe du Premier (comme careerTrend de Valorant). */
function csTrend(matches, head) {
  const today = new Date().setHours(0, 0, 0, 0);
  const day = matches.filter((m) => m.start >= today);
  const prem = matches.filter((m) => m.rankType === 11 && m.rank).reverse().slice(-50);
  const out = [];
  if (day.length) {
    const pts = day.reduce((t, m) => t + (m.delta || 0), 0);
    const stat = (k, v, color) => h('div.stat', h('div.k', k), h('div.v', { style: color ? { color } : null }, v));
    out.push(head('Aujourd\'hui'), h('div.grid',
      stat('Premier', csSigned(pts), pts > 0 ? '#3ecf8e' : pts < 0 ? '#ff5c6c' : null),
      stat('V / D', `${day.filter((m) => m.result > 0).length} / ${day.filter((m) => m.result < 0).length}`),
      stat('Parties', day.length),
      stat('K/D', csNum(csStats.kd(day), 2))));
  }
  if (prem.length >= 2) {
    const pts = prem.map((m) => m.rank);
    const min = Math.min(...pts), max = Math.max(...pts), W = 600, H = 120, span = max - min || 1;
    const xy = pts.map((v, i) => `${(i * W / (pts.length - 1)).toFixed(1)},${(H - 6 - (v - min) * (H - 12) / span).toFixed(1)}`).join(' ');
    const box = h('div.card.pad');
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="width:100%;height:120px;display:block">`
      + `<polyline points="${xy}" fill="none" stroke="var(--accent, #8b7cf6)" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
    box.append(h('div.small.muted', `${csSigned(pts[pts.length - 1] - pts[0])} ${tr('sur')} ${prem.length} ${tr('parties Premier')} · ${csNum(min)} – ${csNum(max)}`));
    out.push(head('Évolution du Premier'), box);
  }
  return out;
}

/** Rang Wingman, FACEIT et Compétitif de chaque carte (comme « Rang par acte »). */
function csRankCards(rk) {
  const comp = (rk.competitive || []).filter((c) => c.rank > 0).sort((a, b) => b.rank - a.rank);
  return [
    rk.wingman ? { icon: csRankImg('matchmaking_wingman', rk.wingman), k: 'Wingman', name: CS_RANKS[rk.wingman] } : null,
    rk.faceit ? { icon: csRankImg('faceit', rk.faceit), k: 'FACEIT', name: `${tr('Niveau')} ${rk.faceit}`, r: `${csNum(rk.faceit_elo)} elo` } : null,
    ...comp.map((c) => ({ icon: csRankImg('matchmaking', c.rank), k: `${tr('Compétitif')} · ${csMap(c.map_name)}`, name: CS_RANKS[c.rank] })),
  ].filter(Boolean);
}

/** Notes Leetify du joueur (sur ses dernières parties). */
function csSkills(p) {
  const rt = p.rating || {}, st = p.stats || {};
  return [
    ['Visée', rt.aim, 100], ['Placement', rt.positioning, 100], ['Utilitaires', rt.utility, 100],
    ['Précision (ennemi en vue)', st.accuracy_enemy_spotted, 100, ' %'], ['Tirs à la tête', st.accuracy_head, 100, ' %'],
    ['Contre-déplacement', st.counter_strafing_good_shots_ratio, 100, ' %'],
    ['Temps de réaction', st.reaction_time_ms, 0, ' ms'], ['Pré-visée', st.preaim, 0, '°'],
  ].filter((x) => x[1] != null);
}

// ======================= Carrière : PC =======================
function csPcCareer({ data, me, name }) {
  const { profile: p, matches, steam } = data;
  const rk = p.ranks || {};
  const peak = Math.max(0, ...matches.filter((m) => m.rankType === 11).map((m) => m.rank));
  const col = rk.premier ? csPremierColor(rk.premier) : '#8b7cf6';
  const out = [];

  // ---- Profil : avatar Steam flouté en fond, Premier actuel et pic à droite ----
  out.push(h('div.vhero', steam && steam.avatar ? h('img.bg', { src: steam.avatar, alt: '', style: { filter: 'blur(24px) brightness(.7)', transform: 'scale(1.3)' } }) : null,
    h('div.who', { style: { display: 'flex', gap: '14px', alignItems: 'center' } },
      steam && steam.avatar ? h('img', { src: steam.avatar, alt: '', style: { width: '72px', height: '72px', borderRadius: '10px', flex: 'none' } }) : null,
      h('div', { style: { minWidth: 0 } },
        h('div.nm', name),
        h('div.lv', h('span.pill', me ? 'Compte Steam' : 'Autre joueur'), h('span', `${csNum(p.total_matches || 0)} ${tr('parties sur Leetify')}`)),
        h('div.upd', `Mis à jour ${vAgo(data.at)} · ${matches.length} parties lues`))),
    h('div.rk', csPremier(rk.premier, 26),
      h('div', h('div.cap', 'PREMIER'), h('div.tn', { style: { color: col } }, rk.premier ? `${csNum(Math.floor(rk.premier / 5000) * 5000)}+` : 'Non classé'),
        rk.premier ? [h('div.rr', 'CS Rating'), h('div.bar', h('i', { style: { width: (rk.premier % 5000) / 50 + '%', background: col } }))] : null)),
    peak ? h('div.pk', h('div.cap', 'PIC'), csPremier(peak, 14), h('div.act', tr('100 dernières parties'))) : null));

  out.push(...csTrend(matches, (t) => h('div.vsec', tr(t).toUpperCase())));

  const ranks = csRankCards(rk);
  if (ranks.length) {
    out.push(h('div.vsec', 'RANG PAR MODE'), h('div.vacts', ranks.map((r) => h('div.vact', { style: { borderColor: 'var(--border)' } }, csImg(r.icon),
      h('div', h('div.k', r.k), h('div.tn', tr(r.name)), r.r ? h('div.r', r.r) : null)))));
  }

  // ---- Statistiques : file ----
  const avgText = h('div.avg');
  const tiles = h('div.vtiles');
  const split = h('div.vsplit');
  const days = h('div.vdays');
  const draw = () => {
    const q = csQueueOf();
    const list = matches.filter((m) => csInQueue(m, q));
    const n = list.length;
    avgText.textContent = n ? `${csNum(list.reduce((t, m) => t + m.kills, 0) / n, 1)} / ${csNum(list.reduce((t, m) => t + m.deaths, 0) / n, 1)} / ${csNum(list.reduce((t, m) => t + m.assists, 0) / n, 1)} ${tr('en moyenne')}` : '';
    const tile = (label, value, extra, tip) => h('div.vtile', tip ? { title: tr(tip) } : null, h('div.k', label), h('div.v', value), extra);
    const wr = csStats.win(list), rating = csStats.rating(list);
    tiles.replaceChildren(
      tile('PARTIES', String(n), h('div.r', `${list.filter((m) => m.result > 0).length} V · ${list.filter((m) => m.result < 0).length} D`)),
      tile('VICTOIRES', n ? vPct(wr) : '—', h('div.bar', h('i', { style: { width: wr + '%' } }))),
      tile('K/D', n ? vRatio(csStats.kd(list)) : '—'),
      tile('ADR', n ? Math.round(csStats.adr(list)) : '—', null, 'Dégâts moyens par manche'),
      tile('TIRS À LA TÊTE', n ? vPct(csStats.hs(list)) : '—', null, 'Part des éliminations à la tête'),
      tile('NOTE LEETIFY', n ? h('span', { style: { color: rating >= 0 ? VC.win : VC.loss } }, csSigned(rating, 2)) : '—', null, 'Note moyenne de Leetify par partie'));

    const group = Object.values(list.reduce((o, m) => ((o[m.map] = o[m.map] || []).push(m), o), {})).sort((a, b) => b.length - a.length).slice(0, 8);
    split.replaceChildren(
      h('div.vbox', h('div.k', 'CARTES'), group.length ? group.map((g) => {
        const w = csStats.win(g), c = w >= 50 ? VC.win : VC.loss;
        return h('div.vline', h('div.th.map', csImg(csMapImg(g[0].map, true))),
          h('div.grow', h('div.hd', h('b', csMap(g[0].map)), h('span', `${g.filter((m) => m.result > 0).length} V · ${g.filter((m) => m.result < 0).length} D`)),
            h('div.bar', h('i', { style: { width: w + '%', background: c } }))),
          h('div.rt', h('b', { style: { color: c } }, vPct(w)), h('span', `K/D ${vRatio(csStats.kd(g))} · ADR ${Math.round(csStats.adr(g))}`)));
      }) : h('p.muted.small', 'Aucune partie.')),
      h('div.vbox', h('div.k', 'PROFIL LEETIFY'), csSkills(p).map(([k, v, max, unit = '']) => h('div.vline',
        h('div.grow', h('div.hd', h('b', tr(k))), max ? h('div.bar', h('i', { style: { width: Math.min(100, v) + '%' } })) : null),
        h('div.rt', h('b', csNum(v, unit === '°' ? 1 : 0) + unit))))));

    // Historique groupé par jour, totaux du jour alignés sur les colonnes des lignes.
    const byDay = [];
    for (const m of list) {
      const d = new Date(m.start).setHours(0, 0, 0, 0);
      if (!byDay.length || byDay[byDay.length - 1].d !== d) byDay.push({ d, list: [] });
      byDay[byDay.length - 1].list.push(m);
    }
    days.replaceChildren(...(byDay.length ? byDay.map(({ d, list: ms }) => h('div.vday', csDayHead(d, ms), ms.map(csMatchRow)))
      : [h('p.muted.small', 'Aucune partie pour ce mode.')]));
  };
  const sel = h('select', { onchange: () => { localStorage.setItem('cs2-career-queue', sel.value); draw(); } },
    [...Object.entries(CS_QUEUES).filter(([k]) => matches.some((m) => m.queue === k)), ['all', 'Tous les modes']].map(([v, l]) => h('option', { value: v }, tr(l))));
  sel.value = csQueueOf();
  if (sel.value !== csQueueOf()) sel.value = 'all'; // file choisie absente des parties lues
  out.push(h('div.vstathd', h('div.vsec', 'STATISTIQUES'), sel, avgText), tiles, split, h('div.vsec', 'HISTORIQUE DES PARTIES'), days);
  out.push(h('p.small.muted.vfoot', 'Rangs, notes et parties : API publique de Leetify (Valve n\'en donne pas). Une partie apparaît quelques minutes après sa fin, une fois lue par Leetify ; il garde les 100 dernières. Clic sur une partie : sa fiche sur Leetify.'));
  draw();
  return h('div.vcareer', out);
}

/** En-tête d'un jour : date, nombre, V // D, totaux alignés sur les colonnes des parties. */
function csDayHead(d, ms) {
  const ago = Math.round((new Date().setHours(0, 0, 0, 0) - d) / DAY);
  const label = ago === 0 ? "Aujourd'hui" : ago === 1 ? 'Hier' : new Date(d).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' });
  const kd = csStats.kd(ms), sum = (k) => ms.reduce((t, m) => t + m[k], 0), rated = ms.filter((m) => m.rating != null);
  return h('div.vdh', h('b.dt', tr(label)), h('span.cnt', String(ms.length)),
    h('span.wl', h('em', { style: { color: VC.win } }, `${ms.filter((m) => m.result > 0).length} V`), h('i', '  //  '),
      h('em', { style: { color: VC.loss } }, `${ms.filter((m) => m.result < 0).length} D`)),
    cell('K/D', vRatio(kd), kd >= 1 ? VC.win : VC.loss), h('div.vcell.kda', h('div.k', 'K / D / A'), h('div.v', `${sum('kills')} / ${sum('deaths')} / ${sum('assists')}`)),
    cell('ADR', ms.some((m) => m.adr != null) ? Math.round(csStats.adr(ms)) : '—'), cell('HS', ms.some((m) => m.hsk != null) ? vPct(csStats.hs(ms)) : '—'),
    cell('Note', rated.length ? csSigned(csStats.rating(rated), 2) : '—'));
}

/** Une partie, comme pcMatchRow : carte en fond, score, points Premier, colonnes du jour. Clic : fiche Leetify. */
function csMatchRow(m) {
  const col = vResultCol(m.result);
  const kd = m.kills / Math.max(1, m.deaths);
  return h('button.vmatch', {
    style: { '--rc': col }, title: new Date(m.start).toLocaleString(LOCALE, { dateStyle: 'full', timeStyle: 'short' }),
    onclick: () => m.id && openUrl(`https://leetify.com/app/match-details/${m.id}`),
  },
  csImg(csMapImg(m.map), 'bg'),
  h('div.ag', csImg(csMapImg(m.map, true))),
  h('div.tx', h('div.sub', `${vAgo(m.start)} // ${tr(CS_QUEUES[m.queue] || m.queue)}`),
    h('div.mp', h('b', csMap(m.map)), m.mvps ? h('span.bd', { style: { color: '#f5d547', borderColor: '#f5d547' } }, `${m.mvps} MVP`) : null)),
  h('div.vcell.sc', h('div.k', 'Score'), h('div.v', { style: { color: col } }, m.ours != null ? `${m.ours} : ${m.enemy}` : '—')),
  h('div.rr', { style: { color: m.delta > 0 ? VC.win : m.delta < 0 ? VC.loss : VC.draw } },
    m.delta != null ? csSigned(m.delta) : '', m.rankType === 11 && m.rank ? csPremier(m.rank, 10) : null),
  cell('K/D', vRatio(kd), m.kills >= m.deaths ? VC.win : VC.loss),
  h('div.vcell.kda', h('div.k', 'K / D / A'), h('div.v', `${m.kills} / ${m.deaths} / ${m.assists}`)),
  cell('ADR', m.adr != null ? m.adr : '—'), cell('HS', m.hsk != null ? `${csHs(m)} %` : '—'),
  cell('Note', m.rating != null ? csSigned(m.rating, 2) : '—', m.rating > 0 ? VC.win : m.rating < 0 ? VC.loss : null),
  h('i.ic-f.chev', '\uE76C'));
}

// ======================= Carrière : téléphone =======================
function csMobileCareer({ data, me, name }) {
  const { profile: p, matches } = data;
  const rk = p.ranks || {};
  const peak = Math.max(0, ...matches.filter((m) => m.rankType === 11).map((m) => m.rank));
  const out = [
    h('div.card.pad',
      h('div.row', h('div.grow', h('div', { style: { fontSize: '18px', fontWeight: 750 } }, name), h('div.small.muted', me ? 'Compte Steam' : 'Autre joueur'))),
      h('div.rank', { style: { marginTop: '10px' } }, csPremier(rk.premier, 22),
        h('div.grow',
          h('div', { style: { fontSize: '18px', fontWeight: 750 } }, 'Premier'),
          rk.premier ? h('div.bar', { style: { margin: '4px 0' } }, h('div', { style: { width: (rk.premier % 5000) / 50 + '%' } })) : null,
          h('div.small.muted', rk.premier ? 'CS Rating' : 'Non classé'))),
      h('div.grid', { style: { marginTop: '12px' } },
        h('div.stat', h('div.k', 'Pic'), h('div.v', peak ? csPremier(peak, 13) : '—')),
        h('div.stat', h('div.k', 'Wingman'), h('div.v', { style: { fontSize: '14px' } }, rk.wingman ? tr(CS_RANKS[rk.wingman]) : '—')),
        h('div.stat', h('div.k', 'Victoires %'), h('div.v', p.winrate != null ? csNum(p.winrate * 100) + ' %' : '—')),
        h('div.stat', h('div.k', 'Parties'), h('div.v', csNum(p.total_matches || 0))))),
    ...csTrend(matches, (t) => h('h2', tr(t))),
  ];

  const statsBox = h('div');
  const list = h('div.list');
  const count = h('span.muted');
  const draw = () => {
    const ms = matches.filter((m) => csInQueue(m, csQueueOf()));
    const n = Math.max(1, ms.length), sum = (k) => ms.reduce((t, m) => t + m[k], 0);
    const stat = (k, v) => h('div.stat', h('div.k', k), h('div.v', v));
    statsBox.replaceChildren(ms.length ? h('div.grid',
      stat('Parties', ms.length),
      stat('Victoires %', Math.round(csStats.win(ms)) + ' %'),
      stat('V / D', `${ms.filter((m) => m.result > 0).length} / ${ms.filter((m) => m.result < 0).length}`),
      stat('K/D', csNum(csStats.kd(ms), 2)),
      stat('Headshot %', Math.round(csStats.hs(ms)) + ' %'),
      stat('Dégâts / manche', Math.round(csStats.adr(ms))),
      stat('Note Leetify', csSigned(csStats.rating(ms), 2)),
      stat('KDA', `${csNum(sum('kills') / n, 1)} / ${csNum(sum('deaths') / n, 1)} / ${csNum(sum('assists') / n, 1)}`)) : h('p.muted', 'Aucune partie de ce mode.'));
    list.replaceChildren(...(ms.length ? ms.map(csMobileRow) : [h('p.muted', 'Aucune partie de ce mode dans l\'historique chargé.')]));
    count.textContent = String(ms.length);
  };
  const sel = h('select', { style: { marginBottom: '10px' }, onchange: () => { localStorage.setItem('cs2-career-queue', sel.value); draw(); } },
    [...Object.entries(CS_QUEUES).filter(([k]) => matches.some((m) => m.queue === k)), ['all', 'Tous les modes']].map(([v, l]) => h('option', { value: v }, tr(l))));
  sel.value = csQueueOf();
  if (sel.value !== csQueueOf()) sel.value = 'all';
  out.push(h('h2', 'Statistiques'), sel, statsBox);

  const ranks = csRankCards(rk);
  if (ranks.length) {
    out.push(h('h2', 'Rang par mode'), h('div.acts', ranks.map((r) => h('div.stat.center', csImg(r.icon, 'act'),
      h('div.small', { style: { fontWeight: 650 } }, tr(r.name)), h('div.k', r.k), r.r ? h('div.k', r.r) : null))));
  }
  out.push(h('h2', 'Profil Leetify'), h('div.grid', csSkills(p).map(([k, v, , unit = '']) => h('div.stat', h('div.k', tr(k)), h('div.v', csNum(v, unit === '°' ? 1 : 0) + unit)))));
  out.push(h('h2', 'Dernières parties', count), list);
  draw();
  return out;
}

/** Une partie, comme matchRow de Valorant. */
function csMobileRow(m) {
  const cls = m.result > 0 ? '.win' : m.result < 0 ? '.loss' : '';
  return h('button.match' + cls, { style: { width: '100%', textAlign: 'left' }, onclick: () => m.id && openUrl(`https://leetify.com/app/match-details/${m.id}`) },
    csImg(csMapImg(m.map, true), 'agent'),
    h('div.grow',
      h('div.row', h('span.score', `${m.ours}-${m.enemy}`), h('span.ellipsis', csMap(m.map)),
        m.delta != null ? h('span.small.rrk' + (m.delta >= 0 ? '.win-t' : '.loss-t'), csSigned(m.delta)) : null),
      h('div.small.muted.ellipsis', `${tr(CS_QUEUES[m.queue] || m.queue)} · ${new Date(m.start).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' })}`)),
    h('div.small', { style: { textAlign: 'right' } },
      h('div', h('b', `${m.kills}/${m.deaths}/${m.assists}`)),
      h('div.muted', `ADR ${m.adr} · HS ${csHs(m)}%`)));
}

/** Carrière d'un joueur (le sien ou un autre) : Leetify, puis la mise en page PC ou téléphone. */
async function csCareerBody(id, me, force) {
  const data = await csLoad(id, force);
  if (!data.profile) {
    return h('div.empty', h('div', { style: { fontSize: '40px' } }, '🔎'),
      h('p', me ? 'Leetify n\'a pas encore tes parties.' : 'Leetify ne connaît pas ce joueur.'),
      h('p.small', 'Les rangs et les parties viennent de Leetify (Valve ne les donne pas) : connecte-toi sur leetify.com avec Steam et donne-lui ton historique de parties (code d\'authentification Steam). Tes parties arrivent ensuite toutes seules.'),
      me ? h('button.btn', { onclick: () => openUrl('https://leetify.com/app/data-sources') }, 'Ouvrir Leetify') : null);
  }
  const name = (data.steam && data.steam.name) || data.profile.name || id;
  if (me && data.profile.ranks && data.profile.ranks.premier) presenceRank('cs2', `Premier ${csNum(data.profile.ranks.premier)}`, '');
  return (window.PC ? csPcCareer : csMobileCareer)({ data, me, name });
}

// ======================= PC : Tracker Live (Game State Integration) =======================
const CS_MODES = { competitive: 'Compétitif', premier: 'Premier', scrimcomp2v2: 'Wingman', casual: 'Occasionnel', deathmatch: 'Combat à mort' };
const CS_PHASE = { warmup: 'Échauffement', live: 'Partie en cours', intermission: 'Mi-temps', gameover: 'Partie finie' };
const csLiveRanks = {}; // SteamID64 → promesse du Premier (Leetify), gardée le temps de la session
let csLiveTimer = 0;

async function renderCsLive(ctx) {
  clearTimeout(csLiveTimer);
  const live = await call('cs2.live').catch(() => null);
  // Actualisation sans écran de chargement tant que l'onglet est affiché : 3 s en partie (nouveau Tab), 5 s sinon.
  csLiveTimer = setTimeout(async () => {
    if (!ctx.live()) return;
    const nodes = await renderCsLive(ctx).catch(() => null);
    if (nodes && ctx.live()) { const y = $('main').scrollTop; $('main').replaceChildren(...[nodes].flat(Infinity).filter(Boolean)); $('main').scrollTop = y; }
  }, live ? 3000 : 5000);
  if (!live) {
    return h('div.empty', h('div', { style: { fontSize: '40px' } }, '🎮'), h('p', 'Tu n\'es pas en partie.'),
      h('p.small', 'Lance une partie dans CS2 puis appuie sur Tab : les joueurs s\'affichent ici. Si CS2 était déjà ouvert au lancement de l\'app, relance-le une fois.'));
  }
  const m = live.map, me = String((live.player || {}).steamid || ''), myTeam = (live.player || {}).team;
  // Joueurs : liste lue au dernier Tab (status) ; équipes connues seulement si CS2 les envoie (allplayers, spectateur).
  const all = live.allplayers || {};
  const list = (live.players || []).slice();
  for (const [id, x] of Object.entries(all)) if (!list.some((p) => p.id === id)) list.push({ id, name: x.name });
  const team = (id) => (all[id] || {}).team || (id === me ? myTeam : null);
  const out = [
    h('div.vlhero', csImg(csMapImg(m.name), 'bg'),
      h('div.tx', h('span.state', h('i'), tr(CS_PHASE[m.phase] || m.phase)),
        h('div.nm', csMap(m.name).toUpperCase()),
        h('span.q', `${CS_MODES[m.mode] || m.mode} · CT ${m.team_ct.score} – ${m.team_t.score} T · ${tr('Manche')} ${(m.round || 0) + 1}`))),
  ];
  if (!list.length) {
    out.push(h('div.empty', h('div', { style: { fontSize: '40px' } }, '⌨️'), h('p', 'Appuie sur Tab en jeu pour voir les joueurs.'),
      h('p.small', 'Tab montre le tableau des scores et passe la liste des joueurs à l\'app. Si rien n\'apparaît, relance CS2 une fois (il lit la touche au lancement).')));
    return h('div.vcareer', out);
  }
  // Profils Leetify et Steam, gardés pour la partie (actualisation toutes les 3 s sans redemander).
  const prof = (id) => (csLiveRanks[id] = csLiveRanks[id] || Promise.all([leetify(`/v3/profile?steam64_id=${id}`).catch(() => null), csSteamProfile(id)])
    .then(([p, s]) => ({ p, s })));
  const data = Object.fromEntries(await Promise.all(list.map(async (x) => [x.id, await prof(x.id)])));
  // Groupes : joueurs qui ont joué au moins 3 des dernières parties ensemble (recent_teammates de Leetify).
  const ids = list.map((x) => x.id), parent = {};
  const find = (x) => { while (parent[x] && parent[x] !== x) x = parent[x]; return x; };
  for (const x of ids) for (const t of ((data[x].p || {}).recent_teammates || [])) {
    if (t.recent_matches_count >= 3 && ids.includes(t.steam64_id)) parent[find(x)] = find(t.steam64_id);
  }
  const groups = {};
  for (const x of ids) (groups[find(x)] = groups[find(x)] || []).push(x);
  const prem = (x) => (((data[x].p || {}).ranks || {}).premier) || 0;
  const best = (g) => Math.max(...g.map(prem));
  const party = {}, cols = ['#a78bfa', '#22d3ee', '#f472b6', '#fb923c'];
  let n = 0;
  for (const [r, g] of Object.entries(groups).sort((a, b) => best(b[1]) - best(a[1]))) {
    const mine = g.includes(me);
    const label = g.length < 2 ? null : (mine ? 'TON ' : '') + (g.length === 2 ? 'DUO' : g.length === 3 ? 'TRIO' : `GROUPE DE ${g.length}`);
    for (const x of g) party[x] = { key: r, best: best(g), label, col: !label ? null : mine ? '#34d399' : cols[n % 4], mine };
    if (label && !mine) n++;
  }
  // Ton groupe est forcément dans ton équipe ; les autres, sans équipe connue, restent dans une seule liste.
  const side = (x) => team(x) ? (team(x) === myTeam ? 'ally' : 'enemy') : party[x].mine ? 'ally' : null;
  const order = (a, b) => party[b].best - party[a].best || party[a].key.localeCompare(party[b].key) || prem(b) - prem(a);
  const row = (x) => {
    const { p, s } = data[x], name = (list.find((y) => y.id === x) || {}).name || s.name || x;
    const r = (p && p.ranks) || {}, recent = (p && p.recent_matches) || [];
    const { label, col } = party[x];
    let sub = !p ? 'Pas sur Leetify' : p.privacy_mode && p.privacy_mode !== 'public' ? 'Profil Leetify privé' : `${csNum(p.total_matches || 0)} parties sur Leetify`;
    if (x === me) sub = `Toi · ${sub}`;
    const faceit = r.faceit ? [csImg(csRankImg('faceit', r.faceit)), h('div', h('div.k', 'FACEIT'), h('b', r.faceit_elo ? `${csNum(r.faceit_elo)} elo` : `Niveau ${r.faceit}`))]
      : r.wingman ? [csImg(csRankImg('matchmaking_wingman', r.wingman)), h('div', h('div.k', 'Wingman'), h('b', CS_RANKS[r.wingman] || '—'))] : null;
    const wr = p && p.winrate != null ? 100 * p.winrate : null;
    const st = (p && p.stats) || {}, aim = p && p.rating ? p.rating.aim : null;
    return h('div.vplayer', { style: col ? { '--pc': col } : null },
      h('div.line',
        h('div.ag', s.avatar ? csImg(s.avatar) : null),
        h('div.who',
          h('div', h('button.nm', { title: tr('Ouvrir sa carrière dans le Tracker'), onclick: () => { localStorage.setItem('cs2-tracker', x); go('cs2', 'tracker'); } }, name),
            h('div.sub', sub)),
          label ? h('span.party', { style: { color: col, borderColor: col, background: `${col}2e` } }, label) : null,
          p && p.bans && p.bans.length ? h('span.party', { title: tr('Bannissement sur son compte (VAC, jeu ou FACEIT)'), style: { color: VC.loss, borderColor: VC.loss, background: `${VC.loss}2e` } }, 'BAN') : null),
        h('div.rank', h('div', h('div.k', 'Premier'), csPremier(r.premier, 14))),
        h('div.peak', faceit),
        h('div.wr', { title: tr('Victoires sur ses parties Leetify') },
          h('b', { style: { color: wr == null ? '' : wr >= 50 ? VC.win : VC.loss } }, wr == null ? '—' : vPct(wr)), h('div.k', 'Victoires')),
        h('div.st',
          h('div', h('div.v', aim != null ? Math.round(aim) : '—'), h('div.k', 'VISÉE')),
          h('div', h('div.v', st.accuracy_head != null ? `${Math.round(st.accuracy_head)} %` : '—'), h('div.k', 'TÊTE')),
          h('div', h('div.v', st.reaction_time_ms != null ? Math.round(st.reaction_time_ms) : '—'), h('div.k', 'RÉACT. MS')),
          h('div', h('div.dots', recent.slice(0, 5).map((g) => h('i', { style: { background: vResultCol(g.outcome === 'win' ? 1 : g.outcome === 'loss' ? -1 : 0) } }))), h('div.k', '5 DERNIÈRES'))),
        h('button.btn.ghost.small.sk', { title: tr('Ouvrir son profil Leetify'), onclick: () => call('open', { url: `https://leetify.com/app/profile/${x}` }) }, 'Leetify')));
  };
  const allies = ids.filter((x) => side(x) === 'ally').sort(order), enemies = ids.filter((x) => side(x) === 'enemy').sort(order);
  const rest = ids.filter((x) => !side(x)).sort(order);
  out.push(h('div.vsec.ally', 'TON ÉQUIPE'), h('div.vplayers', allies.map(row)));
  if (enemies.length) out.push(h('div.vsec.enemy', 'ENNEMIS'), h('div.vplayers', enemies.map(row)));
  if (rest.length) out.push(h('div.vsec', enemies.length ? 'AUTRES JOUEURS' : 'AUTRES JOUEURS (ÉQUIPE INCONNUE)'), h('div.vplayers', rest.map(row)));
  out.push(h('p.small.muted.vfoot', 'Joueurs lus au dernier Tab (status de la console de CS2), stats de Leetify. CS2 ne dit pas qui est dans quelle équipe : seuls ton groupe (joueurs qui jouent souvent ensemble) et toi sont rangés dans ton équipe. Clique sur un nom pour ouvrir sa carrière dans le Tracker.'));
  return h('div.vcareer', out);
}

// ======================= PC : parties de ce PC (Game State Integration) =======================
async function csLocal(ctx) {
  const list = await call('cs2.matches');
  const out = [];
  // Relit toutes les 20 s : une partie finie apparaît toute seule.
  setTimeout(async () => {
    if (!ctx.live()) return;
    const n = await call('cs2.matches').then((x) => x.length).catch(() => list.length);
    if (n !== list.length) refresh();
  }, 20000);
  // Parties de ce PC au format des lignes de la Carrière (pas d'ADR, de HS ni de note : le jeu ne les envoie pas).
  const ms = list.map((m) => {
    const team = m.mode !== 'deathmatch' && m.team, ours = m.team === 'CT' ? m.ct : m.t, enemy = m.team === 'CT' ? m.t : m.ct;
    return { start: m.date, map: m.map, queue: m.mode, ours: team ? ours : null, enemy, result: team ? Math.sign(ours - enemy) : 0,
      kills: m.kills, deaths: m.deaths, assists: m.assists, mvps: m.mvps, adr: null, hsk: null, rating: null };
  });
  out.push(h('div.vsec', tr('PARTIES SUR CE PC')));
  if (!ms.length) out.push(h('p.small.muted', 'Aucune partie pour l\'instant : joue une partie, elle apparaîtra ici à la fin. Si CS2 était déjà ouvert au lancement de l\'app, relance-le une fois.'));
  else out.push(h('div.vdays', h('div.vday', ms.slice(0, 30).map(csMatchRow))));
  return h('div.vcareer', { style: { marginTop: '14px' } }, out);
}

// ======================= Onglets =======================
async function renderCsCareer(ctx) {
  return withSteam(ctx, async (acc) => {
    const out = [await csCareerBody(acc.id, true, ctx.force)];
    if (window.PC) out.push(await csLocal(ctx).catch((e) => errorBox(e)));
    return out;
  });
}

// Tracker : un autre joueur, cherché par son lien de profil Steam (gardé dans cs2-tracker), comme le Tracker Valorant.
async function renderCsTracker(ctx) {
  const target = localStorage.getItem('cs2-tracker');
  const msg = h('p.small.muted', tr('Colle le lien de son profil Steam (ou son SteamID64).'));
  const input = h('input.search', { type: 'search', placeholder: tr('Lien du profil Steam d\'un autre joueur') });
  const search = async () => {
    if (!input.value.trim()) { localStorage.removeItem('cs2-tracker'); refresh(); return; }
    msg.textContent = tr('Recherche…');
    try { localStorage.setItem('cs2-tracker', await csSteamId(input.value)); refresh(); } catch (e) { msg.textContent = errorText(e); }
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
  const bar = [h('div.row', { style: { gap: '8px', marginBottom: '6px' } }, input, h('button.btn', { onclick: search }, tr('Chercher'))), msg];
  if (!target) return bar;
  // Erreur sous la barre : sinon la page plante et on ne peut plus chercher un autre joueur.
  return [bar, await csCareerBody(target, false, ctx.force).catch((e) => errorBox(e))].flat();
}

GAMES.push({
  id: 'cs2', name: 'Counter-Strike 2', label: 'CS2', zoom: 0.75,
  tabs: [
    { id: 'career', label: 'Carrière', icon: '', render: renderCsCareer },
    { id: 'tracker', label: 'Tracker', icon: '', render: renderCsTracker },
    window.PC && { id: 'live', label: 'Tracker Live', icon: '\uE7FC', render: renderCsLive }, // GSI : PC seulement
    { id: 'cfg', label: 'Réglages', icon: '', render: () => renderGameCfg('cs2') },
    !window.PC && { id: 'sens', label: 'Sensi', render: () => renderSens('cs2') },
  ].filter(Boolean),
});
