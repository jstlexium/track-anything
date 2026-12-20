'use strict';
// Réglages de l'app : comptes connectés (Riot, Epic, Steam), langue (français / anglais) et thème (sombre / clair). Valeurs dans PREFS (core.js).

/** Bouton de compte : lance `fn`, puis ferme la fiche et redessine la page. */
const accountAct = (fn) => async (e) => {
  e.currentTarget.disabled = true;
  try { await fn(); } catch (err) { if (err.message !== 'cancel' && err.message !== 'login') alert(errorText(err)); }
  closeSheet();
  refresh();
};

/** Comptes d'une plateforme : compte ouvert marqué, « Utiliser » / « Retirer » sur chacun, « Ajouter un compte ».
 *  `list` : [{id, name, expired}] ; `actions` : {use(id), add(), remove(id)}. Après chaque action : fiche fermée, page redessinée. */
function accountSwitcher(list, active, actions, addLabel = 'Ajouter un compte') {
  return h('div.list', { style: { marginBottom: '8px' } },
    list.map((x) => h('div.card.pad.row',
      h('div.grow', h('b.ellipsis', x.name || 'Compte'),
        h('div.small.muted', x.expired ? 'Session expirée' : x.id === active ? 'Compte ouvert' : '')),
      x.id === active && !x.expired ? null
        : h('button.btn.small', { onclick: accountAct(() => actions.use(x.id)) }, x.expired ? 'Se reconnecter' : 'Utiliser'),
      h('button.btn.small.ghost', { onclick: accountAct(() => actions.remove(x.id)) }, 'Retirer'))),
    h('button.btn' + (list.length ? '.ghost' : ''), { onclick: accountAct(actions.add) }, addLabel));
}

const DISCORD_INVITE = 'https://discord.gg/u7thkYxHq4';
const openUrl = (url) => call('open', { url }).catch(() => window.open(url, '_blank'));
const joinDiscord = () => openUrl(DISCORD_INVITE);
const X_URL = 'https://x.com/trackanyything';

// Page commune au PC et au téléphone : mêmes groupes et mêmes lignes, seule la mise en page change (style.css, pc.css).
// Pas de titre de groupe à l'écran (demande de Tino) : il reste pour les lecteurs d'écran.
const setGroup = (title, ...rows) => h('section.set-card', { 'aria-label': tr(title) }, ...rows);
const setRow = (icon, title, sub, ...right) => h('div.set-row', icon ? h('span.ico', icon) : null,
  h('div.t', h('b', title), sub ? h('small', sub) : null), ...right);
const setSwitch = (label, on, change) => h('input.switch', { type: 'checkbox', role: 'switch', checked: on, 'aria-label': tr(label), onchange: (e) => change(e.target.checked) });

async function renderSettings() {
  // Session d'abord : elle enregistre le compte ouvert d'une ancienne version (un seul compte, pas encore dans la liste).
  const riot = await Riot.session().catch(() => null);
  const riotA = await Riot.accounts();
  const epicA = await epicAccounts().catch(() => ({ active: null, list: [] }));
  const steamA = await steamAccounts();
  const accounts = {
    valorant: { title: 'Comptes Riot', addLabel: 'Ajouter un compte Riot', active: riotA.active,
      list: riotA.list.map((x) => ({ id: x.puuid, name: x.player, expired: x.puuid === riotA.active && !riot })),
      use: (id) => Riot.use(id), add: () => Riot.add(), remove: (id) => Riot.remove(id) },
    fortnite: { title: 'Comptes Epic Games', addLabel: 'Ajouter un compte Epic', active: epicA.active,
      list: epicA.list.map((x) => ({ id: x.accountId, name: x.name })),
      use: epicUse, add: epicConnect, remove: epicDisconnect },
    cs2: { title: 'Comptes Steam', addLabel: 'Ajouter un compte Steam', active: steamA.active, list: steamA.list,
      use: steamUse, add: steamConnect, remove: steamDisconnect },
  };
  // Un jeu = son compte + l'interrupteur qui l'affiche dans le menu.
  const gameRow = (g) => {
    const a = accounts[g.id], cur = a.list.find((x) => x.id === a.active);
    return setRow(img('icons/' + g.id + '.png'), g.label, !cur ? 'Pas connecté' : cur.expired ? 'Session expirée' : cur.name || 'Compte',
      a.list.length
        ? h('button.btn.small.ghost', { onclick: () => openSheet(h('h3', a.title), accountSwitcher(a.list, a.active, a, a.addLabel),
          h('p.small.muted', 'Les connexions se font sur les pages officielles : l\'app ne voit jamais tes mots de passe.')) }, 'Comptes')
        : h('button.btn.small', { onclick: accountAct(a.add) }, 'Se connecter'),
      setSwitch(`${g.label} : ${tr('afficher dans le menu')}`, PREFS.games.includes(g.id), (on) => {
        setPref('games', on ? [...PREFS.games, g.id] : PREFS.games.filter((x) => x !== g.id));
        renderTabs();
      }));
  };
  const version = NATIVE ? await call('version').catch(() => null) : null;
  return [
    window.PC ? null : h('p.small.muted', 'Allume les jeux que tu veux dans la barre du bas. Appui long sur un onglet pour changer l\'ordre.'),
    setGroup('Jeux',
      GAMES.filter((g) => g.id !== 'settings' && !g.pc && !g.always).map(gameRow),
      window.PC ? await overlayRow() : null),
    window.PC || window.android ? setGroup('Discord', alertsRow(),
      window.PC ? setRow(null, 'Rich Presence', 'Montre ton jeu, ton rang et ton score sur ton profil Discord',
        setSwitch('Rich Presence', PREFS.presence, (on) => {
          setPref('presence', on);
          call('presence.on', { on }).catch((e) => alert(errorText(e)));
        })) : null) : null,
    // iPhone : le widget relit tes données avec ce code (rust/ios-widget) ; un appui sur un widget pas relié ouvre ici.
    IOS_APP ? Object.assign(setGroup('Widget iPhone',
      setRow(null, 'Relier le widget à ton compte', '1. Copie ton code avec le bouton.', h('button.btn.small', {
        onclick: async (e) => {
          const ok = await navigator.clipboard.writeText(widgetCode()).then(() => true, () => false);
          e.currentTarget.textContent = ok ? tr('Copié ✓') : widgetCode();
        },
      }, tr('Copier') + ' ' + widgetCode().replace(/(.{5})/, '$1-'))),
      h('ol.widget-steps',
        h('li', 'Sur l\'écran d\'accueil, appui long sur le widget Track Anything, puis « Modifier le widget ».'),
        h('li', 'Colle le code dans « Code », puis touche à côté : ton rang s\'affiche.')),
      h('p.small.muted.widget-steps', 'Pas encore de widget ? Appui long sur l\'écran d\'accueil → ＋ → Track Anything. iOS 17 ou plus.')),
    { id: 'widget-ios' }) : null,
    setGroup('Apparence',
      // Thèmes d'une saison (Noël…) en premier, à part : « Édition limitée », puis les thèmes de toujours.
      ...[[true, 'Édition limitée'], [false, 'Thème']].map(([limited, title]) => h('div.set-row.col' + (limited ? '.limited' : ''),
        h('b', title, limited ? h('span.tag', 'Saison') : null),
        h('div.themes', { role: 'radiogroup', 'aria-label': tr(title) }, PALETTES.filter((p) => !!p.limited === limited).map((p) => h('label',
          h('input', { type: 'radio', name: 'theme', checked: PREFS.theme === p.id, onchange: () => { setPref('theme', p.id); applyTheme(p.id); } }),
          h('span.mini' + (p.xmas ? '.xmas' : ''), { style: { '--b': p.bg, '--a': p.accent, '--l': p.light ? '#000' : '#fff' } }), h('small', p.name)))))),
      // Changer de langue recharge la page : catalogues et noms d'objets sont relus dans la nouvelle langue.
      setRow(null, 'Langue', null, h('div.seg', [['fr', 'Français'], ['en', 'English']].map(([id, label]) =>
        h('button' + (PREFS.lang === id ? '.on' : ''), { onclick: () => { setPref('lang', id); location.reload(); } }, label))))),
    NATIVE ? setGroup('Application',
      setRow(null, `Version ${version || '?'}`, null, updateButton()),
      setRow(null, 'Statistiques anonymes', 'Compte les utilisateurs actifs. Ni compte ni pseudo envoyé.', setSwitch('Statistiques anonymes', PREFS.stats, (on) => setPref('stats', on)))) : null,
    h('button.set-x', { onclick: () => openUrl(X_URL) }, img('icons/x.svg'), '@trackanyything'),
  ];
}

/** PC : overlay en jeu (rust/src/overlay.rs, web/overlay.html) : un raccourci global ouvre le Tracker Live par-dessus le jeu. */
async function overlayRow() {
  let key = await call('overlay.key').catch(() => 'Alt+T');
  const btn = h('button.btn.small.ghost.key', { title: tr('Change le raccourci') }, key);
  const row = setRow(h('i.ic-f', '\uE7FC'), 'Overlay en jeu', 'Tracker Live par-dessus Valorant, en « Plein écran fenêtré »',
    h('button.btn.small.ghost', { onclick: () => call('overlay.toggle') }, 'Afficher / masquer'), btn);
  const msg = row.querySelector('small');
  btn.onclick = () => {
    btn.textContent = tr('Appuie sur les touches…');
    const onKey = async (e) => {
      e.preventDefault();
      if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return; // attend la touche principale
      removeEventListener('keydown', onKey, true);
      const name = e.code.replace(/^Key|^Digit/, '');
      const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
      // Une lettre seule serait prise partout (chat du jeu compris) : modificateur obligatoire, sauf F1-F12.
      if (e.key !== 'Escape' && !mods.length && !/^F\d+$/.test(name)) msg.textContent = tr('Ajoute Ctrl, Alt ou Maj (ou prends une touche F1 à F12).');
      else if (e.key !== 'Escape') {
        try {
          await call('overlay.setKey', { key: [...mods, name].join('+') });
          key = [...mods, name].join('+');
          msg.textContent = tr('Raccourci enregistré.');
        } catch (err) { msg.textContent = errorText(err); }
      }
      btn.textContent = key;
    };
    addEventListener('keydown', onKey, true);
  };
  return row;
}

/** Recherche de mise à jour à la main (même chemin que la vérification au lancement). */
function updateButton() {
  const btn = h('button.btn.small.ghost', {
    onclick: async () => {
      btn.disabled = true;
      btn.textContent = tr('Recherche…');
      try { await checkAndroidUpdate(true); } catch (e) { alert(errorText(e)); }
      btn.disabled = false;
      btn.textContent = tr('Rechercher une mise à jour');
    },
  }, 'Rechercher une mise à jour');
  return btn;
}

// Liaison Discord changée : les deux tâches de fond (Valorant, Fortnite) relisent l'ID et le jeton.
const discordChanged = async () => { await syncWatch(); await syncFnWatch(); refresh(); };

/** Favoris Valorant / Fortnite en boutique : la notification part toujours ; ici, en plus, un MP du bot Discord (compte lié par un code). */
function alertsRow() {
  const linked = !!discordLink().token;
  return setRow(null, 'Alertes boutique', linked ? 'Activé : un MP Discord quand un skin que tu suis arrive' : 'Un MP Discord quand un skin que tu suis arrive',
    linked ? h('button.btn.small.ghost', { onclick: () => { localStorage.removeItem('discord'); discordChanged(); } }, 'Délier')
      : h('button.btn.small', { onclick: discordSheet }, 'Activer'));
}

function discordSheet() {
  const id = h('input.search', { type: 'text', inputMode: 'numeric', placeholder: tr('Ton ID Discord'), value: discordLink().id || '' });
  const code = h('input.search', { type: 'text', inputMode: 'numeric', maxLength: 6, placeholder: tr('Code') });
  const run = (fn) => async (e) => {
    const btn = e.currentTarget; // null après un await : le garder avant
    btn.disabled = true;
    try { await fn(); } catch (err) { alert(errorText(err)); }
    btn.disabled = false;
  };
  openSheet(h('h3', 'Alertes boutique'),
    h('p.small.muted', 'Cet appareil te prévient déjà quand un skin suivi (étoile ★) arrive en boutique. Le bot peut aussi t\'écrire sur Discord :'),
    h('ol.steps',
      h('li', h('b', 'Rejoins le serveur'), h('p.small.muted', 'Le bot ne peut écrire qu\'aux membres.'),
        h('button.btn.small.ghost', { onclick: joinDiscord }, 'Rejoindre le serveur Discord')),
      h('li', h('b', 'Colle ton ID Discord'),
        h('p.small.muted', window.PC ? 'Paramètres Discord › Avancés › Mode développeur, puis clic droit sur ton profil › Copier l\'identifiant.'
          : 'Paramètres Discord › Avancés › Mode développeur, puis appui long sur ton profil › Copier l\'identifiant.'),
        h('div.row', id, h('button.btn.small.ghost', { onclick: run(async () => {
          await relay('/link', { discordId: id.value.trim() });
          localStorage.setItem('discord', JSON.stringify({ id: id.value.trim() }));
          alert(tr('Code envoyé en MP par le bot Track Anything : tape-le ci-dessous.'));
        }) }, 'Recevoir le code'))),
      h('li', h('b', 'Tape le code reçu en MP'),
        h('div.row', code, h('button.btn.small', { onclick: run(async () => {
          const x = await relay('/verify', { discordId: id.value.trim(), code: code.value.trim() });
          localStorage.setItem('discord', JSON.stringify({ id: id.value.trim(), token: x.token }));
          closeSheet();
          await discordChanged();
        }) }, 'Valider')))));
}

GAMES.push({ id: 'settings', name: 'Réglages', label: 'Réglages', glyph: '⚙', tabs: [{ id: 'main', label: 'Réglages', render: renderSettings }] });

// ---- Mise à jour Android : la dernière release « android-v<version> » de GitHub, téléchargée et installée dans l'app ----
// Android demande toujours confirmation ; la 1re fois, il faut autoriser l'app à installer des applications.
const newer = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
// Releases de la plateforme : android-v2.2 (APK) ou ios-v2.2 (IPA).
// Releases GitHub : android-v…, ios-v…, et v… pour le PC.
const TAG = window.android ? 'android-v' : window.PC ? 'v' : 'ios-v';
const GH_HEADERS = { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'TrackAnything-Android' } };
// Premier lancement d'une nouvelle version : nouveautés (notes de sa release GitHub, une ligne = un point), une seule fois.
async function showChangelog(current) {
  if (localStorage.getItem('last-version') === current) return;
  const rel = parseOk(await http(`https://api.github.com/repos/jstlexium/track-anything/releases/tags/${TAG}${current}`, GH_HEADERS));
  const notes = (rel.body || '').split('\n').map((l) => l.trim().replace(/^[-*•]\s*/, '')).filter(Boolean);
  localStorage.setItem('last-version', current);
  if (!notes.length) return;
  openSheet(h('div.news-hd', h('div.news-ring', h('img', { src: 'icons/logo.png', alt: '' })),
      h('span.news-pill', 'Nouveautés'), h('div.news-ver', `Version ${current}`)),
    h('ol.changelog', notes.map((n, i) => h('li', h('span.news-n', String(i + 1)), h('span', n)))),
    h('div.news-foot', h('button.btn', { onclick: closeSheet }, "C'est parti")));
  return true;
}
// manual : bouton des Réglages ; dit aussi « à jour », et les erreurs remontent à l'appelant.
// quiet : revérification périodique, allume seulement le bouton « Mise à jour » de la barre du haut.
async function checkAndroidUpdate(manual = false, quiet = false) {
  const current = await call('version').catch(() => null);
  if (!current || !/^\d/.test(current)) { // build local « dev » : rien à comparer
    if (manual) alert(tr('Version de développement : pas de mise à jour.'));
    return;
  }
  if (!manual && await showChangelog(current).catch(() => false)) return; // hors ligne : réessayé au prochain lancement
  const releases = parseOk(await http('https://api.github.com/repos/jstlexium/track-anything/releases?per_page=20', GH_HEADERS));
  const last = releases.find((r) => (r.tag_name || '').startsWith(TAG));
  const apk = last && (last.assets || []).find((a) => a.name.endsWith(window.android ? '.apk' : window.PC ? '-Setup.exe' : '.ipa'));
  const latest = last && last.tag_name.slice(TAG.length);
  if (!apk || !newer(latest, current)) {
    if (manual) alert(tr('Tu as déjà la dernière version.'));
    return;
  }
  const btn = h('button.btn', {
    onclick: async () => {
      // iPhone : l'IPA s'ouvre dans Safari, à installer avec ton app d'installation d'IPA.
      if (!window.android && !window.PC) return call('open', { url: apk.browser_download_url });
      btn.disabled = true;
      btn.textContent = tr('Téléchargement…');
      try {
        // PC : l'app télécharge le setup, se ferme, l'installe en silencieux puis se relance.
        await call(window.PC ? 'installSetup' : 'installApk', { url: apk.browser_download_url });
        btn.textContent = tr('Confirme l\'installation');
      } catch (e) {
        btn.disabled = false;
        btn.textContent = tr('Mettre à jour');
        if (e.message === 'permission') alert(tr('Autorise « Track Anything » à installer des applications, puis appuie à nouveau sur Mettre à jour.'));
        else alert(errorText(e));
      }
    },
  }, 'Mettre à jour');
  const show = () => openSheet(h('h3', 'Mise à jour disponible'), h('p.muted', `Version ${latest} (installée : ${current})`), btn);
  // Bouton toujours visible en haut (menu principal) tant que la mise à jour n'est pas faite : peu de gens vont dans les Réglages.
  const upd = $('upd');
  upd.hidden = false;
  upd.lastChild.textContent = tr('Mise à jour');
  upd.title = `${tr('Mise à jour disponible')} : ${latest}`;
  upd.onclick = show;
  if (!quiet) show();
}
if (NATIVE) {
  setTimeout(() => checkAndroidUpdate().catch(() => {}).then(() => xmasOffer()), 2000); // thème Noël proposé après
  // PC : l'app reste des jours dans la zone de notification ; revérifiée toutes les 6 h (sans rouvrir la fiche).
  setInterval(() => checkAndroidUpdate(false, true).catch(() => {}), 6 * 3600e3);
}
