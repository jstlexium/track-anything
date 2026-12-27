// Vérifie la traduction anglaise (web/i18n.js) : node tools/i18n-test.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');
global.PREFS = { lang: 'en' };
eval(fs.readFileSync(path.join(__dirname, '..', 'web', 'i18n.js'), 'utf8') + ';global.tr = tr;');

const cases = {
  'Boutique': 'Shop',
  'fin dans ': 'ends in ',
  ' · début en défense': ' · started on defense',
  'Défense · ': 'Defense · ',
  'Niveau 2 · effets visuels': 'Level 2 · VFX',
  '3 j 04 h 05 min': '3 d 04 h 05 min',
  '12 % · meilleur : Or 1': '12 % · best: Gold 1',
  'Arme principale : Vandal (12 kills).': 'Main weapon: Vandal (12 kills).',
  'Skirmish · Sat 5 Dec, 13:37 · 5 min · début en défense': 'Skirmish · Sat 5 Dec, 13:37 · 5 min · started on defense',
  'Non classé · ACS 219 · ADR 0': 'Unrated · ACS 219 · ADR 0',
  'Mis à jour il y a 3 h · 40 parties lues': 'Updated 3 h ago · 40 matches read',
  '12 V · 8 D': '12 W · 8 L',
  'TON GROUPE DE 4': 'YOUR 4-STACK',
  'Plein écran': 'Fullscreen',
  'Diamant III': 'Diamond III',
  'Nom de skin inconnu': 'Nom de skin inconnu', // pas dans la table : laissé tel quel
};
for (const [fr, en] of Object.entries(cases)) assert.strictEqual(tr(fr), en, fr);
global.PREFS.lang = 'fr';
assert.strictEqual(tr('Boutique'), 'Boutique');
console.log(`i18n : ${Object.keys(cases).length + 1} cas OK`);
