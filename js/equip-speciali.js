/* Regole del Dado del Mendace: decisioni dell'autore, chat 29/11/2026.
   Un +1 al TOTALE di ogni tiro, mai al dado naturale o alle caratteristiche.
   L'identità/assegnazione del premio sono convalidate dal server. */
(function (root) {
  'use strict';
  const KEY = 'dado_del_mendace';
  const SOURCE = 'Dado del Mendace +1';
  function isMendace(piece) {
    return !!piece && piece.kind === 'arma' && piece.specialEquipmentKey === KEY;
  }
  function equippedWeapon(piece) {
    // Le carte vuote di partenza non sono oggetti equipaggiati.
    return !!piece && piece.kind === 'arma' && piece.equipaggiato !== false &&
      (piece.statsConfirmed === true || piece.hasBeenConfirmed === true || !!piece.esemplareId);
  }
  function bonus(sheet) {
    const weapons = (sheet && Array.isArray(sheet.weaponSlots)) ? sheet.weaponSlots : [];
    const candidates = weapons.filter(p => isMendace(p) && p.esemplareId && p.statsConfirmed === true && p.equipaggiato !== false && Number(p.durCur) > 0);
    if (candidates.length !== 1) return 0;
    // Il vincolo è specifico del dado; scudi e armature non sono altre armi.
    if (weapons.some(p => p !== candidates[0] && equippedWeapon(p))) return 0;
    return 1;
  }
  function apply(sheet, total, detail) {
    const text = String(detail || '');
    const amount = total == null || !Number.isFinite(Number(total)) || text.includes(SOURCE) || /Immune/i.test(text) || (Number(total) === 0 && !text) ? 0 : bonus(sheet);
    return { total: total == null ? total : Number(total) + amount, detail: text + (amount ? ' · ' + SOURCE : ''), specialBonus: amount };
  }
  function applyFields(sheet, result, pairs) {
    const out = Object.assign({}, result);
    pairs.forEach(([totalKey, detailKey]) => {
      if (out[totalKey] == null) return;
      const value = apply(sheet, out[totalKey], out[detailKey]);
      out[totalKey] = value.total; out[detailKey] = value.detail;
    });
    return out;
  }
  function normalize(sheet) {
    const weapons = sheet && sheet.weaponSlots;
    if (!Array.isArray(weapons)) return false;
    const other = weapons.some(p => equippedWeapon(p) && !isMendace(p));
    let changed = false;
    if (other) weapons.forEach(p => { if (isMendace(p) && p.equipaggiato !== false) { p.equipaggiato = false; changed = true; } });
    return changed;
  }
  function canEquip(sheet, piece) {
    return !isMendace(piece) || !(sheet.weaponSlots || []).some(p => p !== piece && equippedWeapon(p) && !isMendace(p));
  }
  const api = Object.freeze({ KEY, SOURCE, isMendace, bonus, apply, applyFields, normalize, canEquip });
  root.RMEquipSpeciali = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

function equipSpecialRoll(sheet, total, detail) { return RMEquipSpeciali.apply(sheet, total, detail); }
