/**
 * Armoury stat-calc fuzz test.
 * Drives _calcWeaponDPS, _calcApparelStats and _calcShieldStats (the numbers
 * behind every Armoury list/compare row) against corrupt/partial gear and
 * asserts finite numeric outputs and no throws - including null list entries,
 * which can reach these via a corrupt weapons/apparel array.
 */
const { loadScripts } = require('./_harness');

module.exports = function run() {
  let failures = 0, total = 0;
  const fail = (m) => { failures++; console.log('  FAIL', m); };

  const ctx = loadScripts(['data.js', 'app-combat.js'], {
    App: { state: { materials: [] } },
    document: { getElementById: () => null },
    window: {},
  });
  const App = ctx.App;

  const finiteFields = (label, obj, fields) => {
    if (!obj || typeof obj !== 'object') return fail(`[${label}] not an object`);
    fields.forEach(f => {
      const v = obj[f];
      if (v === null) return; // explicitly-null range fields are allowed (e.g. melee.short)
      if (!Number.isFinite(v)) fail(`[${label}] ${f}=${v}`);
    });
  };

  // -- _calcWeaponDPS --
  const checkWeapon = (label, w) => {
    total++;
    let r;
    try { r = App._calcWeaponDPS(w); }
    catch (e) { return fail(`[wpn:${label}] threw ${e.message}`); }
    finiteFields('wpn:' + label, r, ['paper', 'touch', 'short', 'medium', 'long', 'ap']);
  };
  checkWeapon('null', null);
  checkWeapon('empty', {});
  checkWeapon('ranged', { type: 'ranged', damage: 18, warmup: 1, cooldown: 1.5, burstCount: 3, burstTicks: 8, accuracyTouch: 0.8, accuracyShort: 0.9, accuracyMedium: 0.7, accuracyLong: 0.5, quality: 'masterwork' });
  checkWeapon('melee', { type: 'melee', damage: 12, cooldown: 2, ap: 0.2, quality: 'legendary' });
  checkWeapon('string-damage', { type: 'ranged', damage: 'lots', cooldown: 'soon', burstCount: 'x' });
  checkWeapon('nan-damage', { type: 'melee', damage: NaN, cooldown: NaN });
  checkWeapon('zero-cooldown', { type: 'ranged', damage: 10, cooldown: 0, warmup: 0, burstCount: 1 });
  checkWeapon('zero-burst', { type: 'ranged', damage: 10, cooldown: 1, burstCount: 0 });
  checkWeapon('negative', { type: 'melee', damage: -5, cooldown: -2 });
  checkWeapon('bad-quality', { type: 'ranged', damage: 10, cooldown: 1, quality: 'godlike' });
  checkWeapon('stuff-melee', { type: 'melee', damage: 10, cooldown: 2, stuffBased: true, stuffCategories: ['Metallic'], meleeDamageType: 'blunt' });

  // -- _calcApparelStats --
  const checkApparel = (label, item, ap) => {
    total++;
    let r;
    try { r = App._calcApparelStats(item, ap); }
    catch (e) { return fail(`[app:${label}] threw ${e.message}`); }
    finiteFields('app:' + label, r, ['armorSharp', 'armorBlunt', 'armorHeat', 'effSharp', 'effBlunt', 'effHeat', 'deflectSharp', 'deflectBlunt', 'deflectHeat', 'insulationCold', 'insulationHeat', 'mass']);
  };
  checkApparel('null', null);
  checkApparel('empty', {});
  checkApparel('armour', { armorSharp: 1.2, armorBlunt: 0.6, armorHeat: 0.3, insulationCold: 20, insulationHeat: 5, mass: 8, quality: 'excellent' });
  checkApparel('string-values', { armorSharp: 'high', armorBlunt: 'x', insulationCold: 'cosy', mass: 'heavy' });
  checkApparel('nan-values', { armorSharp: NaN, armorBlunt: NaN, mass: NaN });
  checkApparel('with-ap', { armorSharp: 1.0, armorBlunt: 0.5 }, 0.4);
  checkApparel('bad-quality', { armorSharp: 0.8, quality: 'mythic' });
  checkApparel('stuff', { stuffBased: true, stuffMultArmor: 1.2, stuffCategories: ['Fabric'], mass: 3 });

  // -- _calcShieldStats --
  total++;
  try {
    const a = App._calcShieldStats(null);
    const b = App._calcShieldStats({ utilityCategory: 'pack' });
    const c = App._calcShieldStats({ utilityCategory: 'shield', shieldMax: 110, shieldRecharge: 7, shieldLossPerDmg: 0.033 });
    if (a !== null) fail('[shield:null] not null');
    if (b !== null) fail('[shield:non-shield] not null');
    if (!c || !Number.isFinite(c.effectiveHP) || !Number.isFinite(c.rechargePerSec)) fail(`[shield:valid] bad ${JSON.stringify(c)}`);
  } catch (e) { fail('[shield] threw ' + e.message); }

  // ── Exactness vs the game (verified against decompiled C#) ──────────────────
  const approx = (label, got, exp, tol = 1e-6) => { total++; if (!(Math.abs(got - exp) <= tol)) fail(`[${label}] got ${got} expected ${exp}`); };

  // Ranged AP is scaled by RangedWeapon_DamageMultiplier (quality): 0.9/1/1/1/1/1.25/1.5
  // (ProjectileProperties.GetArmorPenetration: num *= weaponDamageMultiplier).
  const apQ = (q) => App._calcWeaponDPS({ type: 'ranged', damage: 10, ap: 0.2, cooldown: 1, warmup: 0, burstCount: 1, quality: q }).ap;
  approx('ap-normal', apQ('normal'), 0.20);
  approx('ap-awful', apQ('awful'), 0.20 * 0.9);
  approx('ap-masterwork', apQ('masterwork'), 0.20 * 1.25);
  approx('ap-legendary', apQ('legendary'), 0.20 * 1.5);

  // Armour mitigation piecewise across the FULL range (num = armour - AP can exceed 1).
  // weapon: dmg 10, ap 0.1, normal -> num = (sharp - 10) / 100; paper = 10 * armorMult.
  const paperVsArmor = (sharp) => App._calcWeaponDPS({ type: 'ranged', damage: 10, ap: 0.1, cooldown: 1, warmup: 0, burstCount: 1, quality: 'normal' }, sharp).paper;
  approx('armor-0',    paperVsArmor(10),  10);    // num 0   -> mult 1
  approx('armor-half', paperVsArmor(60),  6.25);  // num 0.5 -> 1 - 0.75*0.5
  approx('armor-1',    paperVsArmor(110), 2.5);   // num 1.0 -> 0.25
  approx('armor-1.5',  paperVsArmor(160), 1.25);  // num 1.5 -> (2-1.5)/4 = 0.125  (FIX: old clamp gave 2.5)
  approx('armor-1.9',  paperVsArmor(200), 0.25);  // num 1.9 -> (2-1.9)/4 = 0.025

  return { name: 'armoury calc fuzz', failures, total };
};
