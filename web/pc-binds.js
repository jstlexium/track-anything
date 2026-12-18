'use strict';
// PC (app Rust) : page « Touches et sensi » : garde les touches et la sensi de chaque jeu, et les remet sur un autre compte.
// Valorant et Fortnite : réglages en ligne du compte connecté dans l'app. Les autres : fichiers du jeu (rust/src/binds.rs).
// Sauvegardes dans keybinds.json : [{id, game, account, date, auto, data}] ; data = ce que read() a rendu, remis tel quel.
if (window.PC) (() => {
  const FILE = 'keybinds.json';
  const PREFS_API = 'https://player-preferences-euc1.pp.sgp.pvp.net/playerPref/v3/'; // même serveur pour toutes les régions
  const fnUrl = (id) => `https://fngw-mcp-gc-livefn.ol.epicgames.com/fortnite/api/cloudstorage/user/${id}/ClientSettings.Sav`;

  async function fnHttp(opts) {
    const s = await epicGetSession();
    const { headers, ...rest } = opts;
    return call('http', { url: fnUrl(s.accountId), headers: { Authorization: 'Bearer ' + s.token, ...headers }, binary: true, ...rest });
  }
  async function fnRead() {
    const r = await fnHttp({ method: 'GET' });
    if (r.status === 404) return null; // compte qui n'a jamais lancé Fortnite
    if (r.status !== 200) throw new Error(`Epic a répondu ${r.status}.`);
    return btoa(Array.from(r.bytes, (b) => String.fromCharCode(b)).join(''));
  }

  // account() : {id, name} du compte ouvert (null = jeu absent du PC) ; read() : réglages actuels (null = aucun) ; write(data, compte).
  const online = (account, read, write, login) => ({ account, read, write, login, running: async (id) => (await call('gc.find', { id, keys: [] })).running });
  const local = (id) => ({
    account: async () => { const r = await call('gc.bindsRead', { id }); return r && { id: r.account, name: r.account }; },
    read: async () => { const f = (await call('gc.bindsRead', { id })).files; return Object.values(f).some(Boolean) ? f : null; },
    write: (files, acc) => call('gc.bindsWrite', { id, account: acc.id, files }),
    running: async () => (await call('gc.bindsRead', { id })).running,
  });
  const LIST = [
    ['valorant', 'Valorant', online(
      async () => { Riot.s = null; const s = await Riot.session(); return { id: s.puuid, name: s.player }; }, // relu : suit le compte du Riot Client
      async () => {
        const r = await Riot.req(PREFS_API + 'getPreference/Ares.PlayerSettings');
        return r.status === 404 ? null : parseOk(r).data || null;
      },
      async (data) => {
        const r = await Riot.req(PREFS_API + 'savePreference', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'Ares.PlayerSettings', data }) });
        if (r.status < 200 || r.status >= 300) throw new Error(`Riot a répondu ${r.status}.`);
      }, 'login')],
    ['fortnite', 'Fortnite', online(
      async () => { const s = await epicGetSession(); return { id: s.accountId, name: s.name }; },
      fnRead,
      async (data) => {
        const r = await fnHttp({ method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, bytes: Array.from(atob(data), (c) => c.charCodeAt(0)) });
        if (r.status < 200 || r.status >= 300) throw new Error(`Epic a répondu ${r.status}.`);
        if (await fnRead() !== data) throw new Error('Epic n\'a pas gardé les réglages : réessaie.');
      }, 'epic-login')],
    ['cs2', 'Counter-Strike 2', local('cs2')],
    ['apex', 'Apex Legends', local('apex')],
    ['ase', 'ARK: Survival Evolved', local('ase')],
    ['asa', 'ARK: Survival Ascended', local('asa')],
    ['kovaak', 'KovaaK\'s', local('kovaak')],
  ];

  let saves = null;
  async function load() {
    // Fichier illisible : erreur affichée, jamais remplacé par une liste vide.
    if (!saves) { const f = await readFile(FILE); saves = f ? JSON.parse(f.text) : []; }
  }
  const store = () => writeJson(FILE, saves);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const who = (name) => name || tr('ce PC');

  /** Garde les réglages actuels, sauf s'ils sont déjà dans la liste. Rend false si déjà gardés. */
  async function keep(game, acc, data, auto) {
    if (saves.some((s) => s.game === game && s.account === acc.name && same(s.data, data))) return false;
    saves.unshift({ id: crypto.randomUUID(), game, account: acc.name, date: Date.now(), auto, data });
    await store();
    return true;
  }

  async function card(id, name, api, box) {
    let acc = null, error = null, login = false;
    try { acc = await api.account(); } catch (e) { error = errorText(e); login = e.message === api.login; }
    let cur; // réglages actuels du compte ouvert, pour marquer chaque sauvegarde (undefined = illisibles)
    if (acc) try { cur = await api.read(); } catch { /* pas de marque */ }
    const mine = saves.filter((s) => s.game === id);
    if (!acc && !error && !mine.length) return box.remove(); // jeu absent de ce PC
    const status = h('p.small', { role: 'status', style: { color: 'var(--accent)', minHeight: '18px' } });
    const btns = [];
    const btn = (cls, label, fn) => {
      const b = h('button.btn.small' + cls, { onclick: async () => {
        btns.forEach((x) => { x.disabled = true; });
        let msg;
        try { msg = await fn(); } catch (e) { msg = errorText(e); }
        await card(id, name, api, box);
        const out = box.querySelector('[role=status]');
        if (out && msg) out.textContent = tr(msg);
      } }, label);
      btns.push(b);
      return b;
    };
    /** Le compte peut avoir changé depuis l'affichage : on n'écrit et ne lit que sur celui montré. */
    const check = async () => {
      const now = await api.account();
      if (!now || now.id !== acc.id) throw new Error('Le compte ouvert a changé : vérifie puis réessaie.');
    };
    const save = async () => {
      await check();
      const data = await api.read();
      if (!data) return 'Ce compte n\'a pas encore de réglages : lance le jeu une fois.';
      return await keep(id, acc, data, false) ? 'Touches et sensi sauvegardées.' : 'Déjà sauvegardées : rien n\'a changé.';
    };
    const put = async (s) => {
      if (await api.running(id)) throw new Error('Ferme le jeu d\'abord : il réécrit ses réglages en quittant.');
      await check();
      // Réécrit même si identique : le jeu peut avoir des réglages locaux pas encore envoyés.
      const cur = await api.read();
      if (cur && !same(cur, s.data)) await keep(id, acc, cur, true);
      await api.write(s.data, acc);
      return 'C\'est fait : lance le jeu.';
    };
    box.replaceChildren(...[
      h('div.row', h('div.grow', h('div.cap', name), h('div.small.muted', error && !login ? error
        : login ? 'Connecte ton compte pour sauvegarder tes touches.'
          : acc ? (acc.name ? `${tr('Compte ouvert :')} ${acc.name}` : 'Réglages communs à tous les comptes de ce PC') : 'Jeu introuvable sur ce PC.')),
        api.login ? h('button.btn.ghost.small', { onclick: () => go('settings') }, login ? 'Se connecter' : 'Changer de compte') : null,
        acc ? btn('', 'Sauvegarder', save) : null),
      mine.length ? h('table.gc-table', mine.map((s) => h('tr',
        h('td', h('b', who(s.account)),
          h('div.small.muted', s.auto ? 'Copie auto avant remplacement' : 'Sauvegarde', ' · ', fmtDate(s.date))),
        h('td', cur === undefined ? null : same(cur, s.data)
          ? h('span', { style: { color: 'var(--accent)' } }, '✓ ', 'En place')
          : h('span.muted', 'Différent des réglages actuels')),
        h('td', h('div.row', { style: { justifyContent: 'flex-end' } },
          acc ? btn(same(cur, s.data) ? '.ghost' : '', 'Appliquer', () => put(s)) : null,
          btn('.ghost', 'Supprimer', async () => {
            if (!confirm(tr('Supprimer cette sauvegarde ?'))) return null;
            saves = saves.filter((x) => x !== s);
            await store();
            return null;
          })))))) : null,
      status].filter(Boolean));
  }

  async function render() {
    await load();
    return [
      h('p.muted', '« Sauvegarder » garde les réglages du compte ouvert. « Appliquer » met une sauvegarde sur le compte ouvert, quel qu\'il soit. Ferme le jeu avant. Les réglages remplacés sont gardés dans la liste.'),
      h('div.gc', LIST.map(([id, name, api]) => {
        const box = h('div.pc-card', h('div.cap', name), spinner());
        card(id, name, api, box);
        return box;
      })),
    ];
  }

  GAMES.push({ id: 'binds', always: true, name: 'Touches et sensi', label: 'Touches', glyph: '⌨️', fluent: 0xE765,
    tabs: [{ id: 'main', label: 'Touches', render }] });
})();
