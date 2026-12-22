'use strict';
// PC (app Rust) : page « Touches et sensi » : garde les touches et la sensi de chaque jeu, et les remet sur un autre compte.
// Valorant : réglages en ligne du compte ouvert dans le Riot Client. Fortnite : du compte connecté dans l'app. Les autres : fichiers du jeu (rust/src/binds.rs).
// Sauvegardes dans keybinds.json : [{id, game, account, date, data}] ; data = ce que read() a rendu, remis tel quel.
if (window.PC) (() => {
  const FILE = 'keybinds.json';
  const PREFS_API = 'https://player-preferences-euc1.pp.sgp.pvp.net/playerPref/v3/'; // même serveur pour toutes les régions
  // Jeton du Riot Client obligatoire : celui de la page web Riot (compte gardé par cookies) est refusé en 403.
  let riotHeaders = null;
  async function riotAccount() {
    const t = await riotClientToken();
    const auth = { Authorization: 'Bearer ' + t.access_token };
    const [ent, info, version] = await Promise.all([
      getJson('https://entitlements.auth.riotgames.com/api/token/v1', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: '{}' }),
      getJson('https://auth.riotgames.com/userinfo', { headers: auth }),
      vapi('/v1/version'),
    ]);
    riotHeaders = { ...auth, 'X-Riot-Entitlements-JWT': ent.entitlements_token, 'X-Riot-ClientPlatform': V.platform, 'X-Riot-ClientVersion': version.riotClientVersion };
    const acct = info.acct || {};
    return { id: info.sub, name: acct.game_name ? `${acct.game_name}#${acct.tag_line}` : '' };
  }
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
      riotAccount, // relu à chaque action : suit le compte du Riot Client
      async () => {
        const r = await http(PREFS_API + 'getPreference/Ares.PlayerSettings', { headers: riotHeaders });
        return r.status === 404 ? null : parseOk(r).data || null;
      },
      async (data) => {
        const r = await http(PREFS_API + 'savePreference', { method: 'PUT', headers: { ...riotHeaders, 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'Ares.PlayerSettings', data }) });
        if (r.status < 200 || r.status >= 300) throw new Error(`Riot a répondu ${r.status}.`);
      })],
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
    if (saves) return;
    const f = await readFile(FILE);
    saves = f ? JSON.parse(f.text) : [];
    // Une seule sauvegarde par compte et par jeu : la plus récente (anciens fichiers en ont plusieurs).
    const n = saves.length;
    saves = saves.sort((a, b) => b.date - a.date).filter((s, i) => saves.findIndex((x) => x.game === s.game && x.account === s.account) === i);
    if (saves.length !== n) await store();
  }
  const store = () => writeJson(FILE, saves);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const who = (name) => name || tr('ce PC');

  const owns = (acc, s) => s.account === acc.name || (acc.id && s.accountId === acc.id); // id : suit un compte renommé

  /** Garde les réglages actuels à la place de l'ancienne sauvegarde du compte. Rend false si déjà gardés. */
  async function keep(game, acc, data) {
    const mine = (s) => s.game === game && owns(acc, s);
    if (saves.some((s) => mine(s) && same(s.data, data))) return false;
    saves = saves.filter((s) => !mine(s));
    saves.unshift({ id: crypto.randomUUID(), game, account: acc.name, accountId: acc.id, date: Date.now(), data });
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
    // Le compte ouvert est toujours la première ligne, même sans sauvegarde (null).
    const own = (acc && mine.find((s) => owns(acc, s))) || null;
    const others = mine.filter((s) => s !== own);
    const rows = acc ? [own, ...others] : mine;
    // Touches à mettre sur le compte ouvert : la sauvegarde la plus récente d'un autre compte d'abord.
    const from = own ? [...others, own] : others;
    const pick = h('select', { 'aria-label': tr('Touches de') }, from.map((s) => h('option', { value: s.id }, who(s.account))));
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
      return await keep(id, acc, data) ? 'Touches et sensi sauvegardées.' : 'Déjà sauvegardées : rien n\'a changé.';
    };
    const put = async (s) => {
      if (await api.running(id)) throw new Error('Ferme le jeu d\'abord : il réécrit ses réglages en quittant.');
      await check();
      // Réécrit même si identique : le jeu peut avoir des réglages locaux pas encore envoyés.
      await api.write(s.data, acc);
      return 'C\'est fait : lance le jeu.';
    };
    box.replaceChildren(...[
      h('div.row', h('div.grow', h('div.cap', name), h('div.small.muted', error && !login ? error
        : login ? 'Connecte ton compte pour sauvegarder tes touches.'
          : acc ? (acc.name ? null : 'Réglages communs à tous les comptes de ce PC') : 'Jeu introuvable sur ce PC.')),
        api.login ? h('button.btn.ghost.small', { onclick: () => go('settings') }, login ? 'Se connecter' : 'Changer de compte') : null),
      rows.length ? h('table.gc-table', rows.map((s) => h('tr',
        h('td', h('b', who(s === own ? acc.name : s.account)),
          s === own ? h('div.small', { style: { color: 'var(--accent)' } }, 'Compte ouvert') : null,
          s ? h('div.small.muted', 'Sauvegarde', ' · ', fmtDate(s.date)) : null),
        h('td', !s ? h('span.muted', 'Pas encore sauvegardé') : cur === undefined ? null : same(cur, s.data)
          ? h('span', { style: { color: 'var(--accent)' } }, '✓ ', 'En place')
          : h('span.muted', 'Différent des réglages actuels')),
        h('td', h('div.row', { style: { justifyContent: 'flex-end' } },
          acc && s === own && from.length ? [h('span.small.muted', 'Touches de'), pick, btn('', 'Appliquer', () => put(from.find((x) => x.id === pick.value)))] : null,
          acc && s === own ? btn(from.length ? '.ghost' : '', 'Sauvegarder', save) : null,
          s ? btn('.ghost', 'Supprimer', async () => {
            if (!confirm(tr('Supprimer cette sauvegarde ?'))) return null;
            saves = saves.filter((x) => x !== s);
            await store();
            return null;
          }) : null))))) : null,
      status].filter(Boolean));
  }

  async function render() {
    await load();
    return [
      h('p.muted', '« Appliquer » : met sur le compte ouvert les touches et la sensi du compte choisi dans la liste. Ferme le jeu avant. « Sauvegarder » : garde celles du compte ouvert (une sauvegarde par compte, remplacée à chaque fois).'),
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
