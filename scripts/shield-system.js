'use strict';
// Each module script runs in its own scope: Foundry loads "scripts" as classic scripts that share one
// global scope, so top-level names like MODULE_ID would collide between files.
(() => {

// ============================================================
// MASS EFFECT SHIELD SYSTEM — Foundry VTT v13 Module
// System: Pathfinder 2e (Starfinder 2e proxy)
// ============================================================
//
// DAMAGE ROUTING ORDER:  Barrier → Shield → Armor → HP
//
// AMMO POWERS: action items that apply Effects with DamageDice
//   rule elements. Routing detects ammo type from the attacker's
//   active effects (actor flag check) and from chat damage types
//   (electricity fallback for natural electric weapons).
//
// ARMOR FRAMES: standalone equipment items with armorMax /
//   armorCurrent flags. Ablative — when depleted the item is
//   destroyed. No regeneration.
//
// SETUP (run from browser console as GM):
//   MassEffectShields.sync(true)   ← create/recreate all world items
//
// ============================================================

const MODULE_ID = 'mass-effect-sf2e-conversion';

// The system's own flags on a chat message: flags.pf2e under PF2e, flags.sf2e under SF2e.
const sysFlags = (doc) => doc?.flags?.[game.system.id] ?? doc?.flags?.pf2e;

console.log(
  '%cMASS EFFECT%c Compendium  |  Initializing module...',
  [
    'color:#4ab8ff',
    'font-size:3em',
    'font-weight:900',
    'font-family:serif',
    'letter-spacing:0.08em',
    'text-shadow:0 0 8px #4ab8ff, 0 0 20px #1a6eff, 2px 2px 0 #003a8c, -2px -2px 0 #00e5ff',
    'padding:0.2em 0.4em',
  ].join(';'),
  'color:#8ecfff;font-size:0.9em;font-weight:400;font-family:monospace;'
);


// ── AMMO DEFINITIONS ──────────────────────────────────────────────────────────

const AMMO_DEFS = [
  {
    id: 'incendiary',
    name: 'Incendiary Rounds',
    color: '#ff6f00',
    img: 'https://static.wikia.nocookie.net/masseffect/images/c/cf/ME3_Incendiary_Ammo.png',
    damageType: 'fire',
    diceNum: 0, dieSz: '',
    // Overrides the weapon's damage type to fire rather than adding bonus dice
    rules: [{ key: 'DamageDice', selector: 'strike-damage', override: { damageType: 'fire' } }],
    description: '<p>Thermite-tipped rounds that ignite on impact. Your weapon attacks deal <strong>fire damage</strong> instead of their normal damage type.</p>'
      + '<p>Incendiary rounds burn through armor faster: each point of incoming damage depletes 1.5× points of armor.</p>'
      + '<p>On a <strong>critical hit</strong>, the target ignites and suffers <strong>persistent fire damage</strong> (DC 15 flat check to extinguish).</p>'
      + '<p>Remove this effect to return to standard ammunition.</p>',
  },
  {
    id: 'phasic',
    name: 'Phasic Rounds',
    color: '#00e5ff',
    img: 'https://static.wikia.nocookie.net/masseffect/images/b/b5/Phasic_Rounds_MP.png',
    damageType: 'force',
    diceNum: 1, dieSz: 'd4',
    description: '<p>Rounds coated in a mass effect field that disrupts ablative plating. Your weapon attacks deal an additional <strong>1d4 force damage</strong>.</p>'
      + '<p>Phasic rounds bypass Combat Armor Frames entirely — damage goes directly to shields and HP. However, the phasing effect reduces total damage dealt to <strong>60%</strong>.</p>'
      + '<p>Remove this effect to return to standard ammunition.</p>',
  },
  {
    id: 'disruptor',
    name: 'Disruptor Rounds',
    color: '#fff176',
    img: 'https://static.wikia.nocookie.net/masseffect/images/b/b2/ME3_Disruptor_Ammo.png',
    damageType: 'electricity',
    diceNum: 0, dieSz: '',
    // Overrides the weapon's damage type to electricity rather than adding bonus dice.
    // This ensures the damage-roll chat message carries item:damage:type:electricity,
    // which triggers the double-damage shield routing.
    rules: [{ key: 'DamageDice', selector: 'strike-damage', override: { damageType: 'electricity' } }],
    description: '<p>Rounds that generate a disruptive electrical pulse on impact. Your weapon attacks deal <strong>electricity damage</strong> instead of their normal damage type.</p>'
      + '<p>Disruptor rounds deal double damage to kinetic shields: all electricity damage against shielded targets is automatically doubled.</p>'
      + '<p>Remove this effect to return to standard ammunition.</p>',
  },
  {
    id: 'cryo',
    name: 'Cryo Rounds',
    color: '#80deea',
    img: 'https://static.wikia.nocookie.net/masseffect/images/9/94/ME3_Cryo_Ammo.png',
    damageType: 'cold',
    diceNum: 1, dieSz: 'd4',
    description: '<p>Cryogenically-charged rounds that flash-freeze on impact. Your weapon attacks deal an additional <strong>1d4 cold damage</strong>.</p>'
      + '<p>When Cryo Rounds deal direct HP damage, the target becomes <strong>Chilled</strong> (off-guard until the end of their next turn).</p>'
      + '<p>Remove this effect to return to standard ammunition.</p>',
  },
  {
    id: 'warp',
    name: 'Warp Rounds',
    color: '#ce93d8',
    img: 'https://static.wikia.nocookie.net/masseffect/images/6/63/ME3_Warp_Ammo.png',
    damageType: 'void',
    diceNum: 1, dieSz: 'd4',
    description: '<p>Rounds infused with destabilizing dark energy. Your weapon attacks deal an additional <strong>1d4 void damage</strong>.</p>'
      + '<p>Warp rounds are devastating against biotic barriers: damage to a Biotic Barrier is multiplied by 1.5×. Depleting a barrier with Warp rounds triggers a dark energy detonation.</p>'
      + '<p>Remove this effect to return to standard ammunition.</p>',
  },
  {
    id: 'armor-piercing',
    name: 'Armor-Piercing Rounds',
    color: '#90a4ae',
    img: 'https://static.wikia.nocookie.net/masseffect/images/b/bc/ME3_Armor_Piercing_Ammo.png',
    damageType: null,
    diceNum: 0, dieSz: '',
    description: '<p>Hard alloy sabot rounds designed to penetrate ablative armor plating. These rounds add no bonus damage type.</p>'
      + '<p>When striking a target with an active Combat Armor Frame, 50% of the incoming HP damage bypasses the armor entirely and is dealt directly to shields and HP.</p>'
      + '<p>Remove this effect to return to standard ammunition.</p>',
  },
  {
    id: 'shredder',
    name: 'Shredder Rounds',
    color: '#d32f2f',
    img: 'https://static.wikia.nocookie.net/masseffect/images/9/95/Shredderammo.png',
    damageType: 'slashing',
    diceNum: 1, dieSz: 'd6',
    description: '<p>Serrated flechette rounds designed to shred unprotected tissue. Your weapon attacks deal an additional <strong>1d6 slashing damage</strong>.</p>'
      + '<p>Most effective against targets with no active shields, barriers, or armor.</p>'
      + '<p>Remove this effect to return to standard ammunition.</p>',
  },
];

// ── SETTINGS ──────────────────────────────────────────────────────────────────

Hooks.once('init', () => {
  game.settings.register(MODULE_ID, 'takeCoverSlug', {
    name: 'Take Cover Effect Slug',
    hint: 'The slug of the "Take Cover" effect used to detect when a depleted shield can begin recharging.',
    scope: 'world',
    config: true,
    type: String,
    default: 'effect-cover',
  });

  // ── Damage multipliers ──
  game.settings.register(MODULE_ID, 'warpMult', {
    name: 'Warp Rounds — Barrier Damage Multiplier',
    hint: 'Damage multiplier applied to biotic barriers when hit by Warp Rounds.',
    scope: 'world', config: true, type: Number, default: 1.5,
    range: { min: 1.0, max: 3.0, step: 0.1 },
  });
  game.settings.register(MODULE_ID, 'warpPowerBarrierMult', {
    name: 'Warp (power) — Barrier Damage Multiplier',
    hint: 'How much the Warp power\'s damage counts against a Biotic Barrier. The games\' Warp does double damage to barriers.',
    scope: 'world', config: true, type: Number, default: 2.0,
    range: { min: 1.0, max: 3.0, step: 0.1 },
  });
  game.settings.register(MODULE_ID, 'warpPowerArmorMult', {
    name: 'Warp (power) — Armor Damage Multiplier',
    hint: 'How much the Warp power\'s damage counts against an Armor Frame. Mass Effect 3\'s Warp does 1.5× damage to armor.',
    scope: 'world', config: true, type: Number, default: 1.5,
    range: { min: 1.0, max: 3.0, step: 0.1 },
  });
  game.settings.register(MODULE_ID, 'incineratePowerArmorMult', {
    name: 'Incinerate (power) — Armor Damage Multiplier',
    hint: 'How much the Incinerate power\'s damage counts against an Armor Frame. Mass Effect 3\'s Incinerate does 1.5× damage to armor.',
    scope: 'world', config: true, type: Number, default: 1.5,
    range: { min: 1.0, max: 3.0, step: 0.1 },
  });
  game.settings.register(MODULE_ID, 'disruptorMult', {
    name: 'Disruptor Rounds — Shield Damage Multiplier',
    hint: 'Damage multiplier applied to kinetic shields when hit by Disruptor Rounds.',
    scope: 'world', config: true, type: Number, default: 2.0,
    range: { min: 1.0, max: 4.0, step: 0.1 },
  });
  game.settings.register(MODULE_ID, 'shieldCollapsePct', {
    name: 'Shield Collapse Threshold (%)',
    hint: 'A single hit exceeding this percentage of max shield HP triggers a shield overload collapse.',
    scope: 'world', config: true, type: Number, default: 50,
    range: { min: 10, max: 100, step: 5 },
  });
  game.settings.register(MODULE_ID, 'incendiaryArmorMult', {
    name: 'Incendiary Rounds — Armor Damage Multiplier',
    hint: 'How much faster Incendiary Rounds burn through Combat Armor Frames.',
    scope: 'world', config: true, type: Number, default: 1.5,
    range: { min: 1.0, max: 3.0, step: 0.1 },
  });
  game.settings.register(MODULE_ID, 'apBleedThrough', {
    name: 'Armor-Piercing Rounds — HP Bleed-Through (%)',
    hint: 'Percentage of HP damage that bypasses the armor layer when AP Rounds are used.',
    scope: 'world', config: true, type: Number, default: 50,
    range: { min: 0, max: 100, step: 5 },
  });
  game.settings.register(MODULE_ID, 'phasicDamagePct', {
    name: 'Phasic Rounds — Total Damage Modifier (%)',
    hint: 'Phasic Rounds bypass armor entirely but deal reduced total damage. Set to 100 to disable the reduction.',
    scope: 'world', config: true, type: Number, default: 60,
    range: { min: 10, max: 100, step: 5 },
  });

  // ── Ammo special effects ──
  game.settings.register(MODULE_ID, 'cryoChilled', {
    name: 'Cryo Rounds — Apply Chilled Condition',
    hint: 'When enabled, Cryo Rounds apply the Chilled condition when they deal direct HP damage.',
    scope: 'world', config: true, type: Boolean, default: true,
  });
  game.settings.register(MODULE_ID, 'incendiaryPersistentFire', {
    name: 'Incendiary Rounds — Persistent Fire on Critical Hit',
    hint: 'When enabled, critical hits with Incendiary Rounds apply persistent fire damage to the target.',
    scope: 'world', config: true, type: Boolean, default: true,
  });
  game.settings.register(MODULE_ID, 'incendiaryPersistentDice', {
    name: 'Incendiary Rounds — Persistent Fire Dice Formula',
    hint: 'Dice formula for the persistent fire damage applied on a critical hit (e.g. 1d6, 2d6).',
    scope: 'world', config: true, type: String, default: '1d6',
  });

  // ── Shield behaviour ──
  game.settings.register(MODULE_ID, 'shieldOfflineMessage', {
    name: 'Shield Offline Chat Message',
    hint: 'Post a chat message at turn start when shields are depleted and the actor has not taken cover.',
    scope: 'world', config: true, type: Boolean, default: true,
  });
  game.settings.register(MODULE_ID, 'autoApplyBarrier', {
    name: 'Auto-Apply Biotic Barrier',
    hint: 'Using Activate Biotic Barrier raises the barrier at once, at full HP, instead of waiting for its Apply Effect button. A barrier already up is replaced with a fresh one.',
    scope: 'world', config: true, type: Boolean, default: true,
  });
  // Which balance pass this world's characters and NPCs have been brought up to (see migrateBalance).
  game.settings.register(MODULE_ID, 'balanceVersion', { scope: 'world', config: false, type: Number, default: 0 });
  // Which icon cleanup this world's actors and items have had (see migrateIcons).
  game.settings.register(MODULE_ID, 'iconFixVersion', { scope: 'world', config: false, type: Number, default: 0 });
  game.settings.register(MODULE_ID, 'shieldRechargeDelay', {
    name: 'Shield Recharge Delay (rounds)',
    hint: 'Rounds a kinetic barrier must go without taking damage before it resumes recharging. Recharge Accelerator mods reduce this.',
    scope: 'world', config: true, type: Number, default: 1,
    range: { min: 0, max: 5, step: 1 },
  });

  // ── Token bars ──
  game.settings.register(MODULE_ID, 'showArmorBars', {
    name: 'Token Bars — Show Armor Points',
    hint: 'Display a yellow Armor Points bar on tokens with an active Combat Armor Frame.',
    scope: 'world', config: true, type: Boolean, default: true,
  });
  game.settings.register(MODULE_ID, 'showBarrierBars', {
    name: 'Token Bars — Show Biotic Barrier',
    hint: 'Display a purple Biotic Barrier bar on tokens with an active biotic barrier.',
    scope: 'world', config: true, type: Boolean, default: true,
  });

});

// ── READY ─────────────────────────────────────────────────────────────────────

Hooks.once('ready', async () => {
  const version = game.modules.get(MODULE_ID)?.version ?? '?';
  console.log(`ME Shields | Mass Effect Shield System v${version} loaded.`);
  if (game.user.isGM) {
    await syncEffects(version);
    await migrateActorItems();
    await migrateBalance();
    await migrateIcons();
  }

  // ── SF2e: Replace UPB currency with Omni-Gel ─────────────────────────────
  if (game.system.id === 'sf2e') {
    const OMNI_GEL_ICON = `modules/${MODULE_ID}/assets/img/items/omni-gel.webp`;

    // CSS: swap the system's UPB icon, and nothing else. Match its exact file: a looser
    // src*="upb" also caught every image whose path held those letters (Foundry's random
    // 16-character file IDs, "popupbanner"…) and showed Omni-Gel art in their place.
    // The wallet draws its coins as backgrounds on .denomination.<unit> .currency-image.
    const style = document.createElement('style');
    style.id = 'me-upb-omni-gel';
    style.textContent = `
      img[src*="/currency/upb.webp"] {
        content: url('${OMNI_GEL_ICON}') !important;
      }
      .denomination.upb .currency-image {
        background-image: url('${OMNI_GEL_ICON}') !important;
      }
    `;
    document.head.appendChild(style);

    // Label: the system's own name for the denomination, which it localizes into the wallet's
    // hover text and the add/remove currency dialog. Display only: actors and items store the
    // key "upb", and prices are parsed from PF2E.CurrencyAbbreviations, which is left alone.
    for (const table of [game.i18n.translations, game.i18n._fallback]) {
      if (table?.PF2E?.Currency?.upb) table.PF2E.Currency.upb = 'Omni-Gel';
    }

    // Text walker: replace "UPB" / "UPBs" text nodes with "Omni-Gel"
    function patchUPBText(root) {
      const el = root instanceof HTMLElement ? root : root[0];
      if (!el) return;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      for (const node of nodes) {
        if (/\bUPBs?\b/.test(node.textContent))
          node.textContent = node.textContent.replace(/\bUPBs\b/g, 'Omni-Gel').replace(/\bUPB\b/g, 'Omni-Gel');
      }
      el.querySelectorAll('[title*="UPB"],[placeholder*="UPB"],[aria-label*="UPB"],[data-tooltip*="UPB"]').forEach(node => {
        if (node.title)      node.title      = node.title.replace(/\bUPBs?\b/g, 'Omni-Gel');
        if (node.placeholder) node.placeholder = node.placeholder.replace(/\bUPBs?\b/g, 'Omni-Gel');
        if (node.ariaLabel)  node.ariaLabel  = node.ariaLabel.replace(/\bUPBs?\b/g, 'Omni-Gel');
        if (node.dataset.tooltip) node.dataset.tooltip = node.dataset.tooltip.replace(/\bUPBs?\b/g, 'Omni-Gel');
      });
    }

    for (const hookName of ['renderActorSheet', 'renderItemSheet', 'renderSFRPGActorSheetV2', 'renderApplication']) {
      Hooks.on(hookName, (_app, html) => patchUPBText(html));
    }
  }
});

// ── EFFECT LIFECYCLE ──────────────────────────────────────────────────────────

Hooks.on('createItem', async (item, _options, _userId) => {
  if (!game.user.isGM) return;
  const actor = item.parent;
  if (!actor) return;

  if (isShieldEffect(item)) {
    const baseMax = item.getFlag(MODULE_ID, 'shieldMax') ?? 0;
    const hpMod   = getShieldHpMod(actor);
    const hpBonus = hpMod ? (hpMod.getFlag(MODULE_ID, 'shieldHpBonus') ?? 0) : 0;
    const effectiveMax = baseMax + hpBonus;
    // not damage: tell the routing hook to leave this change alone
    if (effectiveMax > 0) await actor.update({ 'system.attributes.hp.temp': effectiveMax }, { [MODULE_ID]: { shieldRemoval: true } });
    return;
  }

  if (isShieldHpMod(item)) {
    for (const e of [...(actor.itemTypes?.equipment ?? []), ...(actor.itemTypes?.effect ?? [])]
        .filter(e => isShieldHpMod(e) && e.id !== item.id)) {
      await e.delete();
    }
    const shield = getShieldEffect(actor);
    if (shield) {
      const baseMax  = shield.getFlag(MODULE_ID, 'shieldMax') ?? 0;
      const hpBonus  = item.getFlag(MODULE_ID, 'shieldHpBonus') ?? 0;
      const effectiveMax = baseMax + hpBonus;
      if (effectiveMax > 0) await actor.update({ 'system.attributes.hp.temp': effectiveMax }, { [MODULE_ID]: { shieldRemoval: true } });
    }
    return;
  }

  if (isRegenMod(item)) {
    for (const e of [...(actor.itemTypes?.equipment ?? []), ...(actor.itemTypes?.effect ?? [])]
        .filter(e => isRegenMod(e) && e.id !== item.id)) {
      await e.delete();
    }
    return;
  }

  if (isBioticBarrier(item)) {
    // A biotic keeps one barrier for good. A second one (the card's Apply Effect button, a
    // drag from the compendium) refreshes the barrier already there, and the copy goes.
    const level = actor.level ?? 1;
    const kept = actor.itemTypes.effect.find(e => isBioticBarrier(e) && e.id !== item.id);
    if (kept) {
      await item.delete();
      const max = barrierMaxFor(level, actor);
      await kept.update({
        [`flags.${MODULE_ID}.barrierMax`]:     max,
        [`flags.${MODULE_ID}.barrierCurrent`]: max,
        'system.badge': { type: 'counter', value: max, min: 0, max },
      });
      return;
    }
    const existingMax = item.getFlag(MODULE_ID, 'barrierMax');
    const max = existingMax ?? barrierMaxFor(level, actor);
    // a barrier raised empty (Charge on a biotic who had none) keeps its 0 HP
    const current = item.getFlag(MODULE_ID, 'barrierCurrent') ?? max;
    await item.update({
      [`flags.${MODULE_ID}.barrierMax`]:     max,
      [`flags.${MODULE_ID}.barrierCurrent`]: current,
      'system.badge': { type: 'counter', value: current, min: 0, max },
    });
    return;
  }

  if (isArmorFrame(item)) {
    const max = item.getFlag(MODULE_ID, 'armorMax') ?? 0;
    if (max > 0 && item.getFlag(MODULE_ID, 'armorCurrent') == null) {
      await item.update({
        [`flags.${MODULE_ID}.armorCurrent`]: max,
        'system.badge': { type: 'counter', value: max, max, label: 'Armor Points' },
      });
    }
    return;
  }

  if (isAmmoEffect(item)) {
    // Only one ammo effect at a time: two with War Machine, the oldest going first
    const keep = actor.items.some(i => i.slug === 'me-soldier-war-machine') ? 1 : 0;
    const others = (actor.itemTypes?.effect ?? []).filter(e => isAmmoEffect(e) && e.id !== item.id);
    for (const e of others.slice(0, Math.max(0, others.length - keep))) {
      await e.delete();
    }
  }
});

Hooks.on('deleteItem', async (item, _options, _userId) => {
  if (!game.user.isGM) return;
  const actor = item.parent;
  if (!actor) return;

  if (isShieldEffect(item)) {
    await actor.update(
      { 'system.attributes.hp.temp': 0 },
      { [MODULE_ID]: { shieldRemoval: true } }
    );
    return;
  }

  if (isShieldHpMod(item)) {
    const shield = getShieldEffect(actor);
    if (shield) {
      const baseMax     = shield.getFlag(MODULE_ID, 'shieldMax') ?? 0;
      const currentTemp = actor.system.attributes.hp.temp ?? 0;
      if (currentTemp > baseMax) {
        await actor.update(
          { 'system.attributes.hp.temp': baseMax },
          { [MODULE_ID]: { shieldRemoval: true } }
        );
      }
    }
  }
});

// Installing or removing a Shield Capacitor changes the shield maximum without
// creating or deleting an item (the armor's attachment list changes instead), and
// so does equipping or unequipping that armor. Trim shields to the new maximum.
Hooks.on('updateItem', async (item, changes) => {
  if (!game.user.isGM) return;
  const actor = item.parent;
  if (!actor || !item.isOfType?.('physical')) return;
  if (changes.system?.subitems === undefined && changes.system?.equipped === undefined) return;
  const shield = getShieldEffect(actor);
  if (!shield) return;
  const hpMod = getShieldHpMod(actor);
  const max = (shield.getFlag(MODULE_ID, 'shieldMax') ?? 0) + (hpMod ? (hpMod.getFlag(MODULE_ID, 'shieldHpBonus') ?? 0) : 0);
  const temp = actor.system.attributes.hp.temp ?? 0;
  if (temp > max) {
    await actor.update({ 'system.attributes.hp.temp': max }, { [MODULE_ID]: { shieldRemoval: true } });
  }
});

// ── DAMAGE ROUTING ────────────────────────────────────────────────────────────
// Priority: Barrier → Shield → Armor → HP

Hooks.on('preUpdateActor', (actor, changes, options, _userId) => {
  if (!game.user.isGM) return;
  if (options?.[MODULE_ID]?.shieldRemoval) return;

  const barrier    = getBioticBarrier(actor);
  const shield     = getShieldEffect(actor);
  const armorFrame = getArmorFrame(actor);
  if (!barrier && !shield && !armorFrame) {
    // No defensive layers: every point reaches HP, so only the ammo's riders are left to apply.
    const lost = actor.system.attributes.hp.value - (foundry.utils.getProperty(changes, 'system.attributes.hp.value') ?? actor.system.attributes.hp.value);
    if (lost > 0 && !globalThis.MassEffectPowers?.damageSource?.()) applyAmmoRiders(actor, getAttackerAmmoTypes(), lost);
    return;
  }

  const currentHP   = actor.system.attributes.hp.value;
  const currentTemp = actor.system.attributes.hp.temp ?? 0;
  const newHP   = foundry.utils.getProperty(changes, 'system.attributes.hp.value') ?? currentHP;
  const newTemp = foundry.utils.getProperty(changes, 'system.attributes.hp.temp') ?? currentTemp;

  const derivedDamage = Math.max(0, (currentHP - newHP) + (currentTemp - newTemp));
  if (derivedDamage <= 0) return;

  const reportedDamage = options?.damageTaken ?? null;
  let   totalDamage    = reportedDamage ?? derivedDamage;

  // Ammo detection: check attacker's active effects for all routing-relevant types.
  // Electricity also falls back to chat message scan so natural-electric weapons work.
  // A power's damage carries no weapon's ammo, and may count for more against a layer (Warp).
  const powerSource = globalThis.MassEffectPowers?.damageSource?.() ?? null;
  const powerLayers = powerSource?.layers ?? {};
  const attackerAmmo = powerSource ? new Set() : getAttackerAmmoTypes();
  const attackerAmmoType = [...attackerAmmo].join('+') || null;
  const detectedTypes    = detectDamageTypes();
  // Double-check via attacker ammo type flag in case the rule element's override
  // doesn't propagate item:damage:type:electricity into the roll options.
  const isElectricity    = detectedTypes.has('electricity') || attackerAmmo.has('disruptor');
  const isWarp           = attackerAmmo.has('warp');
  const isIncendiary     = attackerAmmo.has('incendiary');
  const isPhasic         = attackerAmmo.has('phasic');
  const isAP             = attackerAmmo.has('armor-piercing');
  const isCryo           = attackerAmmo.has('cryo');
  const isCrit           = detectCriticalHit();

  // Phasic rounds bypass armor entirely but deal reduced total damage
  if (isPhasic) {
    const pct = game.settings.get(MODULE_ID, 'phasicDamagePct') / 100;
    totalDamage = Math.floor(totalDamage * pct);
  }

  const barrierHPBefore = barrier ? (barrier.getFlag(MODULE_ID, 'barrierCurrent') ?? 0) : null;
  const barrierMax      = barrier ? (barrier.getFlag(MODULE_ID, 'barrierMax')     ?? 0) : null;
  const shieldBaseMax   = shield?.getFlag(MODULE_ID, 'shieldMax') ?? 0;
  const shieldHpMod     = shield ? getShieldHpMod(actor) : null;
  const shieldHpBonus   = shieldHpMod ? (shieldHpMod.getFlag(MODULE_ID, 'shieldHpBonus') ?? 0) : 0;
  const shieldMax       = shieldBaseMax + shieldHpBonus;
  const armorMax        = armorFrame ? (armorFrame.getFlag(MODULE_ID, 'armorMax') ?? 0) : 0;
  const armorCurrent    = armorFrame ? (armorFrame.getFlag(MODULE_ID, 'armorCurrent') ?? armorMax) : 0;

  console.group(`ME Shields | [${actor.name}] Damage Routing`);
  console.log(`  PRE-STATE  barrier:${barrierHPBefore ?? '-'}  shields:${currentTemp}/${shieldMax}  armor:${armorCurrent}/${armorMax}  HP:${currentHP}`);
  console.log(`  DAMAGE     total:${totalDamage}  ammo:${attackerAmmoType ?? 'standard'}`);

  // ── Step 1: Barrier absorption (Warp Rounds 1.5×, the Warp power 2×) ──────
  let overflow       = totalDamage;
  let barrierDepleted = false;
  let warpDetonated   = false;

  if (barrier && barrierHPBefore > 0) {
    const warpMult = Math.max(isWarp ? game.settings.get(MODULE_ID, 'warpMult') : 1.0, powerLayers.barrier ?? 1.0);
    const effectiveBarrierDamage = Math.min(Math.floor(overflow * warpMult), barrierHPBefore);
    const originalAbsorbed = Math.min(overflow, Math.ceil(effectiveBarrierDamage / warpMult));
    overflow -= originalAbsorbed;
    const newBarrierHP = barrierHPBefore - effectiveBarrierDamage;
    console.log(`  BARRIER    absorbs ${originalAbsorbed} (×${warpMult})  (${barrierHPBefore}→${Math.max(0, newBarrierHP)})`);
    if (newBarrierHP > 0) {
      barrier.update({
        [`flags.${MODULE_ID}.barrierCurrent`]: newBarrierHP,
        'system.badge': { type: 'counter', value: newBarrierHP, min: 0, max: barrierMax },
      });
    } else {
      barrierDepleted = true;
      warpDetonated   = isWarp;
      // a biotic's barrier is never removed: an empty one stays at 0 HP, ready to be refilled
      barrier.update({
        [`flags.${MODULE_ID}.barrierCurrent`]: 0,
        'system.badge': { type: 'counter', value: 0, min: 0, max: barrierMax },
      });
    }
  }

  // ── Step 2: Shield rules (electricity = 2×, massive hit = collapse) ────────
  const rawShieldDamage = Math.min(overflow, currentTemp);
  const disruptorMult   = game.settings.get(MODULE_ID, 'disruptorMult');
  const effectiveShieldDamage = isElectricity
    ? Math.min(rawShieldDamage * disruptorMult, currentTemp)
    : rawShieldDamage;

  const massiveThreshold = shieldMax * (game.settings.get(MODULE_ID, 'shieldCollapsePct') / 100);
  const isCollapse = shield && currentTemp > 0 && effectiveShieldDamage > massiveThreshold;

  const shieldAbsorbs = isCollapse ? Math.ceil(massiveThreshold) : rawShieldDamage;
  const finalShieldHP = isCollapse ? 0 : Math.max(0, currentTemp - rawShieldDamage);
  let   hpDamage      = Math.max(0, Math.floor(overflow - shieldAbsorbs));

  console.log(`  SHIELDS    ${currentTemp}/${shieldMax}  collapse:${isCollapse}  after:${finalShieldHP}`);

  // ── Step 3: Armor routing ──────────────────────────────────────────────────
  let finalHpDamage    = hpDamage;
  let armorDepleted    = false;
  let newArmorHP       = armorCurrent;
  let armorDamageTaken = 0;

  if (armorFrame && hpDamage > 0) {
    if (isPhasic) {
      // Phasic bypasses armor entirely
      console.log(`  ARMOR      BYPASSED (phasic)  HP:${hpDamage}`);
    } else {
      // Incendiary burns faster; AP lets a portion bleed through
      const armorDmgMult = Math.max(isIncendiary ? game.settings.get(MODULE_ID, 'incendiaryArmorMult') : 1.0, powerLayers.armor ?? 1.0);
      armorDamageTaken   = Math.min(Math.floor(hpDamage * armorDmgMult), armorCurrent);
      newArmorHP         = armorCurrent - armorDamageTaken;
      // rounded up, as the barrier step does: with a 1.5x multiplier an odd hit would otherwise leak 1 point to HP
      const hpNeutralized  = Math.min(hpDamage, Math.ceil(armorDamageTaken / armorDmgMult));
      const apBleedPct     = game.settings.get(MODULE_ID, 'apBleedThrough') / 100;
      const apBleedThrough = isAP ? Math.floor(hpDamage * apBleedPct) : 0;
      finalHpDamage = Math.max(apBleedThrough, hpDamage - hpNeutralized);

      if (newArmorHP <= 0) {
        armorDepleted = true;
        armorFrame.delete();
        console.log(`  ARMOR      DEPLETED  HP overflow:${finalHpDamage}`);
      } else {
        armorFrame.update({
          [`flags.${MODULE_ID}.armorCurrent`]: newArmorHP,
          'system.badge': { type: 'counter', value: newArmorHP, max: armorMax, label: 'Armor Points' },
        });
        console.log(`  ARMOR      ${armorCurrent}→${newArmorHP}  HP leaked:${finalHpDamage}`);
      }
    }
  }

  console.log(`  HP         overflow:${finalHpDamage}  HP after:${Math.max(0, currentHP - finalHpDamage)}`);

  // ── Step 4: Rewrite changes ────────────────────────────────────────────────
  foundry.utils.setProperty(changes, 'system.attributes.hp.temp',  finalShieldHP);
  foundry.utils.setProperty(changes, 'system.attributes.hp.value', Math.max(0, currentHP - finalHpDamage));
  // Stamp the round shields last took damage (drives recharge delay). Combat-only.
  if (shield && totalDamage > 0 && game.combat) {
    foundry.utils.setProperty(changes, `flags.${MODULE_ID}.shieldDamageRound`,  game.combat.round);
    foundry.utils.setProperty(changes, `flags.${MODULE_ID}.shieldDamageCombat`, game.combat.id);
  }
  console.groupEnd();

  // ── Step 5: Post messages ──────────────────────────────────────────────────
  if (warpDetonated) {
    postChat(actor, warpBarrierHtml(barrierHPBefore, barrierMax));
  } else if (barrierDepleted) {
    postChat(actor, barrierDepletedHtml());
  }

  if (isElectricity && shield && rawShieldDamage > 0) {
    postChat(actor, lightningShieldHtml(effectiveShieldDamage, currentTemp, finalShieldHP, shieldMax));
  }
  if (isCollapse) {
    postChat(actor, shieldCollapseHtml(shieldMax, massiveThreshold));
  }

  if (isPhasic && armorFrame && hpDamage > 0) {
    postChat(actor, phasicBypassHtml(armorCurrent, armorMax));
  } else if (armorDepleted) {
    postChat(actor, armorDepletedHtml(armorMax));
  } else if (armorFrame && armorDamageTaken > 0) {
    postChat(actor, armorStatusHtml(newArmorHP, armorMax, isIncendiary, isAP));
  }

  applyAmmoRiders(actor, attackerAmmo, finalHpDamage, isCrit);
});

/** What the attacker's ammo does on top of its damage, once some of that damage has reached HP. */
function applyAmmoRiders(actor, ammo, hpDamage, isCrit = detectCriticalHit()) {
  if (!(hpDamage > 0)) return;
  if (ammo.has('cryo') && game.settings.get(MODULE_ID, 'cryoChilled')) {
    createChilledEffect(actor);
  }
  if (ammo.has('incendiary') && isCrit && game.settings.get(MODULE_ID, 'incendiaryPersistentFire')) {
    const dice = game.settings.get(MODULE_ID, 'incendiaryPersistentDice');
    createPersistentFireEffect(actor);
    postChat(actor, persistentFireHtml(dice));
  }
}

// ── TURN-START REGEN ──────────────────────────────────────────────────────────

Hooks.on('pf2e.startTurn', async (first, second) => {
  const combatant = first?.actor  ? first
                  : second?.actor ? second
                  : null;

  if (!game.user.isGM) return;

  const actor = combatant?.actor;
  if (!actor) return;

  const shield  = getShieldEffect(actor);
  const barrier = getBioticBarrier(actor);
  if (!shield && !barrier) return;

  const parts = [];

  if (shield) {
    const baseMax   = shield.getFlag(MODULE_ID, 'shieldMax')   ?? 0;
    const baseRegen = shield.getFlag(MODULE_ID, 'shieldRegen') ?? 0;
    const hpMod     = getShieldHpMod(actor);
    const hpBonus   = hpMod ? (hpMod.getFlag(MODULE_ID, 'shieldHpBonus') ?? 0) : 0;
    const max       = baseMax + hpBonus;
    const regenMod  = getRegenMod(actor);
    const mult      = regenMod ? (regenMod.getFlag(MODULE_ID, 'regenMult') ?? 1) : 1;
    const regen     = Math.round(baseRegen * mult);
    const current   = actor.system.attributes.hp.temp ?? 0;

    // Recharge delay: shields must go `effectiveDelay` rounds without damage.
    const delayMod      = getRechargeDelayMod(actor);
    const reduction     = delayMod ? (delayMod.getFlag(MODULE_ID, 'rechargeDelayReduction') ?? 0) : 0;
    const noCover       = delayMod ? (delayMod.getFlag(MODULE_ID, 'noCoverRecharge') === true) : false;
    const baseDelay     = game.settings.get(MODULE_ID, 'shieldRechargeDelay') ?? 1;
    const effectiveDelay = Math.max(0, baseDelay - reduction);
    const dmgRound      = shield && actor.getFlag(MODULE_ID, 'shieldDamageRound');
    const dmgCombat     = actor.getFlag(MODULE_ID, 'shieldDamageCombat');
    const round         = game.combat?.round ?? 0;
    const sameCombat    = dmgCombat && game.combat && dmgCombat === game.combat.id;
    const lastDmg       = sameCombat ? dmgRound : null;
    const delayActive   = lastDmg != null && (round - lastDmg) <= effectiveDelay;

    if (current > 0) {
      if (current >= max) {
        parts.push(fullHtml(max));
      } else if (delayActive) {
        parts.push(delayedHtml(current, max));
      } else {
        const newTemp  = Math.min(current + regen, max);
        const restored = newTemp - current;
        await actor.update({ 'system.attributes.hp.temp': newTemp });
        parts.push(rechargeHtml(newTemp, max, restored));
      }
    } else {
      const canRecharge = noCover || hasTakeCover(actor);
      if (delayActive) {
        if (game.settings.get(MODULE_ID, 'shieldOfflineMessage')) parts.push(delayedHtml(0, max));
      } else if (canRecharge) {
        const newTemp = Math.min(regen, max);
        await actor.update({ 'system.attributes.hp.temp': newTemp });
        parts.push(restoringHtml(newTemp, max));
      } else if (game.settings.get(MODULE_ID, 'shieldOfflineMessage')) {
        parts.push(offlineHtml(max));
      }
    }
  }

  if (barrier) {
    const barrierMax     = barrier.getFlag(MODULE_ID, 'barrierMax')     ?? 0;
    const barrierCurrent = barrier.getFlag(MODULE_ID, 'barrierCurrent') ?? 0;
    if (barrierCurrent <= 0) {
      parts.push(barrierDepletedHtml());
    } else {
      parts.push(barrierStatusHtml(barrierCurrent, barrierMax));
    }
  }

  if (parts.length > 0) postChat(actor, parts.join(''));
});

// ── CUSTOM TOKEN BARS ─────────────────────────────────────────────────────────

const ME_BAR_TAG = '_mebar';

function _meBarH() {
  return Math.max((canvas?.dimensions?.size ?? 100) / 12, 8);
}

function refreshMETokenBars(token) {
  if (!token?.bars) return;

  const stale = token.bars.children.filter(c => c[ME_BAR_TAG]);
  for (const c of stale) {
    if (c.parent) c.parent.removeChild(c);
    c.destroy();
  }

  const actor = token.actor;
  if (!actor) return;

  const barrier    = getBioticBarrier(actor);
  const armorFrame = getArmorFrame(actor);
  if (!barrier && !armorFrame) return;

  const h = _meBarH();
  const w = token.w;
  let n = 2;

  if (armorFrame && game.settings.get(MODULE_ID, 'showArmorBars')) {
    const cur = armorFrame.getFlag(MODULE_ID, 'armorCurrent') ?? 0;
    const max = armorFrame.getFlag(MODULE_ID, 'armorMax')     ?? 0;
    _renderMEBar(token, w, h, n++, cur, max, 0xf9a825);
  }
  if (barrier && game.settings.get(MODULE_ID, 'showBarrierBars')) {
    const cur = barrier.getFlag(MODULE_ID, 'barrierCurrent') ?? 0;
    const max = barrier.getFlag(MODULE_ID, 'barrierMax')     ?? 0;
    _renderMEBar(token, w, h, n, cur, max, 0xce93d8);
  }
}

function _renderMEBar(token, w, h, n, value, max, fillColor) {
  const pct = max > 0 ? Math.max(0, Math.min(value / max, 1)) : 0;
  const g   = new PIXI.Graphics();
  g[ME_BAR_TAG] = true;
  g.position.set(0, token.h - h - n * (h + 2));

  g.beginFill(0x000000, 0.5);
  g.drawRoundedRect(0, 0, w, h, 2);
  g.endFill();

  const fillW = pct * (w - 2);
  if (fillW >= 1) {
    g.beginFill(fillColor, 1.0);
    g.drawRoundedRect(1, 1, fillW, h - 2, 1);
    g.endFill();
  }

  token.bars.addChild(g);
}

Hooks.on('drawToken',    (token)          => refreshMETokenBars(token));
Hooks.on('refreshToken', (token, options) => {
  if (options !== undefined && !options.bars) return;
  refreshMETokenBars(token);
});
// canvas.tokens.placeables.filter(t => t.actor === actor) is used instead of
// actor.getActiveTokens() so that unlinked (synthetic) actor instances match by
// reference — getActiveTokens() matches by actorId, which can return tokens for
// other unlinked copies of the same base actor.
function _tokensForActor(actor) {
  return (canvas.tokens?.placeables ?? []).filter(t => t.actor === actor);
}

Hooks.on('updateItem', (item) => {
  if (!item.parent || (!isBioticBarrier(item) && !isArmorFrame(item))) return;
  for (const t of _tokensForActor(item.parent)) refreshMETokenBars(t);
});

// Toggling investiture on a shield-HP mod (e.g. Shield Capacitor) changes the
// effective shield max — clamp current shield HP if it now exceeds the cap.
Hooks.on('updateItem', async (item, changes) => {
  if (!game.user.isGM) return;
  if (foundry.utils.getProperty(changes, 'system.equipped.invested') === undefined) return;
  if (item.flags?.[MODULE_ID]?.shieldHpBonus == null) return;
  const actor = item.parent;
  const shield = actor ? getShieldEffect(actor) : null;
  if (!shield) return;
  const baseMax = shield.getFlag(MODULE_ID, 'shieldMax') ?? 0;
  const hpMod   = getShieldHpMod(actor);
  const bonus   = hpMod ? (hpMod.getFlag(MODULE_ID, 'shieldHpBonus') ?? 0) : 0;
  const max     = baseMax + bonus;
  const cur     = actor.system.attributes.hp.temp ?? 0;
  // not damage: tell the routing hook to leave this change alone
  if (cur > max) await actor.update({ 'system.attributes.hp.temp': max }, { [MODULE_ID]: { shieldRemoval: true } });
});
Hooks.on('createItem', (item) => {
  if (!item.parent || (!isBioticBarrier(item) && !isArmorFrame(item))) return;
  for (const t of _tokensForActor(item.parent)) refreshMETokenBars(t);
});
Hooks.on('deleteItem', (item) => {
  if (!item.parent || (!isBioticBarrier(item) && !isArmorFrame(item))) return;
  for (const t of _tokensForActor(item.parent)) refreshMETokenBars(t);
});

// ── ACTIVATE BIOTIC BARRIER, APPLIED AT ONCE ─────────────────────────────────
// Using the action posts the system's self-effect card with an Apply Effect button.
// The client that posted it (which owns the actor) does what that button does: puts
// the Biotic Barrier effect on the actor, with the action as its origin, and swaps
// the button for the system's "applied" line. The createItem hook above then sets
// the barrier's HP and replaces any barrier that was already up.
const BARRIER_ACTIONS = ['me-activate-biotic-barrier', 'me-activate-biotic-barrier-npc'];

Hooks.on('createChatMessage', async (message) => {
  if (message.author?.id !== game.user.id) return;
  if (!game.settings.get(MODULE_ID, 'autoApplyBarrier')) return;
  const ctx = message.flags?.[game.system.id]?.context ?? message.flags?.pf2e?.context;
  if (ctx?.type !== 'self-effect') return;
  const actor = message.actor;
  const item = message.item ?? actor?.items.get(ctx.item);
  if (!actor || !item || !BARRIER_ACTIONS.includes(item.slug) || !item.system.selfEffect?.uuid) return;
  if (!message.content.includes('data-action="applyEffect"')) return;
  try {
    await applyBarrierFromMessage(message, actor, item);
  } catch (err) {
    console.warn('ME Shields | could not raise the Biotic Barrier; use the card\'s Apply Effect button', err);
  }
});

async function applyBarrierFromMessage(message, actor, item) {
  const effect = await fromUuid(item.system.selfEffect.uuid);
  if (!effect) return;
  const kept = getBioticBarrier(actor);
  if (kept) {
    // the barrier the biotic already has is refreshed to full, never replaced
    const max = barrierMaxFor(actor.level ?? 1, actor);
    await kept.update({
      [`flags.${MODULE_ID}.barrierMax`]:     max,
      [`flags.${MODULE_ID}.barrierCurrent`]: max,
      'system.badge': { type: 'counter', value: max, min: 0, max },
    });
  } else {
    await createBarrier(actor, effect, message, item);
  }
  await markEffectApplied(message, effect);
}

/** Put the Biotic Barrier effect on a biotic who has none, with the action as its origin. */
async function createBarrier(actor, effect, message, item) {
  const source = foundry.utils.mergeObject(effect.toObject(), {
    _id: null,
    system: {
      context: {
        origin: {
          actor: actor.uuid,
          token: message.token?.uuid ?? null,
          item: item.uuid,
          spellcasting: null,
          rollOptions: item.getOriginData?.().rollOptions ?? [],
        },
        target: { actor: actor.uuid, token: actor.getActiveTokens(true, true).at(0)?.uuid ?? null },
        roll: null,
      },
    },
  });
  await actor.createEmbeddedDocuments('Item', [source]);
}

/** The card now says the effect was applied, as the system's button would leave it. */
async function markEffectApplied(message, effect) {
  const html = document.createElement('div');
  html.innerHTML = message.content;
  const button = html.querySelector('.message-buttons button[data-action="applyEffect"]');
  if (button) {
    const applied = document.createElement('span');
    applied.classList.add('effect-applied');
    const link = effect.toAnchor({ attrs: { draggable: 'true' } });
    applied.innerHTML = game.i18n.format('PF2E.Item.Ability.SelfAppliedEffect.Applied', { effect: link.outerHTML });
    button.replaceWith(applied);
    await message.update({ content: html.innerHTML });
  }
}

// ── HELPERS ───────────────────────────────────────────────────────────────────

function isShieldEffect(item) {
  return item.flags?.[MODULE_ID]?.shieldMax != null
    && (item.type === 'equipment' || item.type === 'effect');
}

function getShieldEffect(actor) {
  return actor?.itemTypes?.equipment?.find(isShieldEffect)
    ?? actor?.itemTypes?.effect?.find(isShieldEffect)
    ?? null;
}

/**
 * A fresh Biotic Barrier's HP: 5 × half the level, rounded up (5 at 1st, 50 at 19th–20th),
 * plus a worn bio-amp's barrier bonus.
 */
function barrierMaxFor(level, actor = null) {
  const amp = Math.max(0, Number(actor?.flags?.[MODULE_ID]?.barrierBonus) || 0);
  return 5 * Math.max(1, Math.ceil((level ?? 1) / 2)) + amp;
}

function isBioticBarrier(item) {
  return item.type === 'effect'
    && (item.flags?.[MODULE_ID]?.barrier === true
        || item.flags?.[MODULE_ID]?.barrierMax != null);
}

function getBioticBarrier(actor) {
  return actor?.itemTypes?.effect?.find(isBioticBarrier) ?? null;
}

function isArmorFrame(item) {
  return item.flags?.[MODULE_ID]?.armorMax != null
    && (item.type === 'effect' || item.type === 'equipment');
}

function getArmorFrame(actor) {
  return actor?.itemTypes?.effect?.find(isArmorFrame)
    ?? actor?.itemTypes?.equipment?.find(isArmorFrame)
    ?? null;
}

function isAmmoEffect(item) {
  return item.type === 'effect'
    && item.flags?.[MODULE_ID]?.ammoType != null;
}

// A mod with the `invested` trait only applies while actually invested.
// Items without the trait (legacy shield/regen mods) keep working on presence.
// A mod counts when it is installed in equipped armor (the system reports an
// installed item as equipped exactly when its host is), or, for mods from
// before installation existed, when it is a loose item that is invested.
function modInvestedOK(item) {
  if (item.system?.usage?.value?.startsWith('installed')) return !!item.isEquipped;
  const needsInvest = item.system?.traits?.value?.includes('invested');
  return !needsInvest || item.system?.equipped?.invested === true;
}

// Top-level equipment and effects, plus everything installed in inventory items
function modCandidates(actor) {
  if (!actor?.itemTypes) return [];
  const installed = (actor.inventory?.contents ?? []).flatMap((i) => i.subitems?.contents ?? []);
  return [...actor.itemTypes.equipment, ...actor.itemTypes.effect, ...installed];
}

function isRegenMod(item) {
  return item.flags?.[MODULE_ID]?.regenMult != null
    && (item.type === 'equipment' || item.type === 'effect')
    && modInvestedOK(item);
}

function getRegenMod(actor) {
  return modCandidates(actor).find(isRegenMod) ?? null;
}

function isRechargeDelayMod(item) {
  return item.flags?.[MODULE_ID]?.rechargeDelayReduction != null
    && (item.type === 'equipment' || item.type === 'effect')
    && modInvestedOK(item);
}

function getRechargeDelayMod(actor) {
  return modCandidates(actor).find(isRechargeDelayMod) ?? null;
}

function isShieldHpMod(item) {
  return item.flags?.[MODULE_ID]?.shieldHpBonus != null
    && (item.type === 'equipment' || item.type === 'effect')
    && modInvestedOK(item);
}

function getShieldHpMod(actor) {
  return modCandidates(actor).find(isShieldHpMod) ?? null;
}

// Returns true when the most recent damage-roll message was a critical hit.
function detectCriticalHit() {
  const recent = [...game.messages.contents].slice(-10).reverse();
  for (const msg of recent) {
    const pf2e = sysFlags(msg);
    if (!pf2e) continue;
    if (pf2e.context?.type !== 'damage-roll') continue;
    return pf2e.context?.degreeOfSuccess === 3;
  }
  return false;
}

// Returns a Set of damage types from the most recent damage-roll chat message.
function detectDamageTypes() {
  const recent = [...game.messages.contents].slice(-10).reverse();
  for (const msg of recent) {
    const pf2e = sysFlags(msg);
    if (!pf2e) continue;
    if (pf2e.context?.type !== 'damage-roll') continue;
    const options = pf2e.context?.options ?? [];
    const types = new Set();
    for (const opt of options) {
      const m = opt.match(/^item:damage:type:(.+)$/);
      if (m) types.add(m[1]);
    }
    return types;
  }
  return new Set();
}

// Finds the attacker's active ammo effects (one, or two with War Machine) by scanning the most
// recent damage-roll message for the speaker token, then checking that actor's effects.
// Ammo is in the gun: damage from a melee Strike carries none of it.
function getAttackerAmmoTypes() {
  const recent = [...game.messages.contents].slice(-10).reverse();
  for (const msg of recent) {
    const pf2e = sysFlags(msg);
    if (!pf2e) continue;
    if (pf2e.context?.type !== 'damage-roll') continue;
    if (!(pf2e.context?.options ?? []).includes('item:ranged')) break;
    const tokenId = msg.speaker?.token;
    const sceneId = msg.speaker?.scene;
    if (!tokenId) break;
    const scene = game.scenes.get(sceneId) ?? game.scenes.current;
    const token = scene?.tokens?.get(tokenId);
    const attackerActor = token?.actor;
    if (!attackerActor) break;
    return new Set((attackerActor.itemTypes?.effect ?? []).filter(isAmmoEffect).map(e => e.getFlag(MODULE_ID, 'ammoType')));
  }
  return new Set();
}

function hasTakeCover(actor) {
  const slug = game.settings.get(MODULE_ID, 'takeCoverSlug');
  return actor?.itemTypes?.effect?.some(e => e.system?.slug === slug) ?? false;
}

function getWhisperRecipients(actor) {
  const ids = new Set(game.users.filter(u => u.isGM).map(u => u.id));
  for (const [userId, level] of Object.entries(actor.ownership ?? {})) {
    if (userId === 'default') continue;
    if (level >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER) ids.add(userId);
  }
  return [...ids];
}

function postChat(actor, content) {
  ChatMessage.create({
    speaker: { alias: `⚡ ${actor.name}` },
    content,
    whisper: getWhisperRecipients(actor),
  });
}

// The system's own persistent-damage condition, so it rolls at end of turn and
// offers the DC 15 flat check. (There is no PersistentDamage rule element.)
async function createPersistentFireEffect(actor) {
  const dice = game.settings.get(MODULE_ID, 'incendiaryPersistentDice');
  const condition = game.pf2e.ConditionManager.getCondition('persistent-damage').toObject();
  condition.system.persistent = { formula: dice, damageType: 'fire', dc: 15 };
  await actor.createEmbeddedDocuments('Item', [condition]);
}

async function createChilledEffect(actor) {
  if (actor.itemTypes?.effect?.some(e => e.slug === 'me-chilled')) return;
  const offGuard = game.pf2e.ConditionManager.getCondition('off-guard');
  const uuid = offGuard?.sourceId ?? offGuard?._stats?.compendiumSource ?? null;
  await actor.createEmbeddedDocuments('Item', [{
    name: 'Chilled',
    type: 'effect',
    img: 'icons/magic/water/snowflake-ice-blue.webp',
    flags: {},
    system: {
      slug: 'me-chilled',
      description: {
        value: '<p>Off-guard until the start of the shooter\'s next turn, which covers your own next turn. Applied by Cryo Rounds.</p>',
      },
      duration: { value: 1, unit: 'rounds', expiry: 'turn-start' },
      rules: uuid ? [{ key: 'GrantItem', uuid, inMemoryOnly: true }] : [],
    },
  }]);
}

// ── CHAT HTML ─────────────────────────────────────────────────────────────────

const C = {
  active:   '#4fc3f7',
  broken:   '#ef5350',
  restore:  '#66bb6a',
  barrier:  '#ce93d8',
  overload: '#ff6f00',
  lightning:'#fff176',
  armor:    '#90a4ae',
  phasic:   '#00e5ff',
  warp:     '#ce93d8',
  incendiary: '#ff6f00',
  cryo:     '#80deea',
};

function shieldBar(current, max, color) {
  const pct = max > 0 ? Math.round((current / max) * 100) : 0;
  return `<div style="display:flex;align-items:center;gap:6px;margin-top:4px;">
    <div style="flex:1;background:rgba(0,0,0,0.3);border-radius:3px;height:7px;overflow:hidden;">
      <div style="width:${pct}%;background:${color};height:100%;border-radius:3px;"></div>
    </div>
    <span style="font-size:0.85em;white-space:nowrap;"><strong>${current}/${max}</strong></span>
  </div>`;
}

function card(color, body) {
  return `<div style="border-left:3px solid ${color};padding:5px 10px;`
    + `background:${color}18;border-radius:2px;font-size:0.95em;margin-top:4px;">${body}</div>`;
}

function fullHtml(max) {
  return card(C.active, `<strong>⚡ Shields at Full Capacity</strong>` + shieldBar(max, max, C.active));
}

function rechargeHtml(current, max, restored) {
  return card(C.active, `<strong>⚡ Shields Recharging</strong> +${restored}` + shieldBar(current, max, C.active));
}

function restoringHtml(current, max) {
  return card(C.restore,
    `<strong>🛡️ Shields Coming Online</strong><br>`
    + `Cover taken — kinetic barrier beginning to recharge.`
    + shieldBar(current, max, C.restore));
}

function offlineHtml(max) {
  return card(C.broken,
    `<strong>🛡️ Shields Offline</strong><br>`
    + `Kinetic barrier is depleted. <em>Take Cover to begin recharging.</em>`
    + shieldBar(0, max, C.broken));
}

function delayedHtml(current, max) {
  return card(C.lightning,
    `<strong>⏳ Recharge Delayed</strong><br>`
    + `Barrier took fire recently — recharge suspended this round.`
    + shieldBar(current, max, C.lightning));
}

function lightningShieldHtml(shieldDamage, _prevTemp, finalShieldHP, shieldMax) {
  return card(C.lightning,
    `<strong>⚡ Lightning Strike — Shields take double damage!</strong><br>`
    + `Shield damage: <strong>${shieldDamage}</strong> (${shieldDamage / 2} × 2)`
    + shieldBar(finalShieldHP, shieldMax, C.lightning));
}

function shieldCollapseHtml(shieldMax, threshold) {
  return card(C.overload,
    `<strong>🔴 Shield Overload — Shields Collapsed!</strong><br>`
    + `Massive hit exceeded overload threshold (${Math.ceil(threshold)} damage). `
    + `<em>Take Cover to restart.</em>`
    + shieldBar(0, shieldMax, C.overload));
}

function barrierStatusHtml(current, max) {
  return card(C.barrier, `<strong>🟣 Biotic Barrier</strong>` + shieldBar(current, max, C.barrier));
}

function barrierDepletedHtml() {
  return card(C.barrier,
    `<strong>🟣 Biotic Barrier Collapsed</strong><br>`
    + `Barrier depleted — spend actions to reactivate.`);
}

function warpBarrierHtml(prevHP, max) {
  return card(C.warp,
    `<strong>🟣 Warp Detonation — Barrier Collapsed!</strong><br>`
    + `Warp rounds destroyed the biotic barrier (${prevHP} HP) in a dark energy detonation.`
    + shieldBar(0, max, C.warp));
}

function armorStatusHtml(current, max, isIncendiary, isAP) {
  const incMult = game.settings.get(MODULE_ID, 'incendiaryArmorMult');
  const apPct   = game.settings.get(MODULE_ID, 'apBleedThrough');
  const note = isIncendiary ? ` <em>(Incendiary — ${incMult}× armor damage)</em>`
             : isAP         ? ` <em>(AP — ${apPct}% bleed-through)</em>`
             : '';
  return card(C.armor,
    `<strong>🔩 Armor Absorbing Damage</strong>${note}`
    + shieldBar(current, max, C.armor));
}

function armorDepletedHtml(max) {
  return card(C.broken,
    `<strong>🔩 Armor Destroyed!</strong><br>`
    + `Combat Armor Frame has been completely ablated.`
    + shieldBar(0, max, C.broken));
}

function persistentFireHtml(dice) {
  return card(C.incendiary,
    `<strong>🔥 Persistent Fire — Critical Hit!</strong><br>`
    + `Incendiary rounds ignite the target. Taking <strong>${dice} persistent fire</strong> damage each turn.`
    + ` <em>DC 15 Flat check to extinguish.</em>`);
}

function phasicBypassHtml(armorCurrent, armorMax) {
  const damagePct = game.settings.get(MODULE_ID, 'phasicDamagePct');
  return card(C.phasic,
    `<strong>🔵 Phasic Bypass — Armor Ignored</strong><br>`
    + `Phasic rounds bypass the armor frame (${armorCurrent}/${armorMax} AP). Damage reduced to ${damagePct}%.`
    + shieldBar(armorCurrent, armorMax, C.phasic));
}

// ── WORLD ACTOR ITEM MIGRATION ────────────────────────────────────────────────
// Ensures all ME shield/barrier/armor/mod items embedded in world actors have
// the correct flags. Handles items imported from old compendium versions that
// may have missing or renamed flags. Runs automatically at ready (GM only).

// Maps equipment item name → required flags with their correct values.
// Matched by name only — no flag pre-condition, so items with no ME flags are found.
const EQUIPMENT_FLAG_DEFAULTS = {
  'Kinetic Shield':            { shieldMax: 15, shieldRegen: 5 },
  'Shield HP Mod - Tier 1':    { shieldHpBonus: 5 },
  'Shield HP Mod - Tier 2':    { shieldHpBonus: 10 },
  'Shield HP Mod - Tier 3':    { shieldHpBonus: 20 },
  'Shield HP Mod - Tier 4':    { shieldHpBonus: 35 },
  'Shield Regen Mod - Tier 1': { regenMult: 1.5 },
  'Shield Regen Mod - Tier 2': { regenMult: 2.0 },
  'Shield Regen Mod - Tier 3': { regenMult: 2.5 },
  'Shield Regen Mod - Tier 4': { regenMult: 3.0 },
};

// Maps armor frame effect item name → correct armorMax value.
const ARMOR_FRAME_DEFAULTS = {
  'Light Combat Frame':    20,
  'Standard Combat Frame': 50,
  'Heavy Combat Frame':    100,
  'Titan Combat Frame':    200,
};

// ── 2026-11 REBALANCE ─────────────────────────────────────────────────────────
// The kinetic shield went to half size and half recharge, a handful of class features
// changed, and the module's NPCs were lifted by the enemy rule (see docs/power-level-review.md,
// "The tiered design", and scripts/apply-enemy-rule.mjs). Items and actors already in a world
// are copies, so they keep the old numbers until refreshed. This runs once per world (GM only):
//   - Player characters: shield items take the compendium's current values (temp HP is capped
//     at the new maximum), and the changed class features take their text and rules from the
//     compendium.
//   - NPCs that came from this module's compendium (version 6) are made to match their entry
//     there: its stat block, and its items matched by ID (see matchCompendium). An item still
//     under a name the module shipped it with is replaced by the compendium's, or deleted if the
//     module has since dropped it; one the GM renamed or added is kept. Current HP keeps any
//     damage the NPC had taken. Its name, folder and ownership stay, and so do its portrait and
//     token art unless they are still the module's own.
//   - Other NPCs carrying the module's shield items get the shield change only: the items take
//     the current values and the points the shield lost go into Hit Points (enemyRuleFor). Such an
//     NPC is then marked (flags.<module>.enemyRule) and never changed again.
//   - NPC tokens already on scenes that keep their own HP, shield or items are adjusted to match.
// An item is refreshed from the compendium only while it still has a name the module gave it:
// one the GM renamed is a deliberate change and is left as it is.
// Version 2 (2026-11-20): Improved Adept Mastery gained its knockdown. A world already
// at version 1 runs this once more, for the features changed since then only.
// Version 3 (2026-11-20): Unity became a focus spell, and its three feats became passive
// (the engine adds the spell itself; see ensureUnitySpell in me-powers.js).
// Version 4 (2026-11-26): Warp counts double against Biotic Barriers and 1.5x against armor,
// and a critical failure detonates the barrier; its text says so. Incinerate counts 1.5x
// against armor, as its text already said.
// Version 5 (2026-11-30, never released): world NPCs got the enemy rule on top of their old stat
// blocks, and a shield item is matched by its name, whatever values it holds.
// Version 6 (2026-11-30): world NPCs from the compendium are made to match it instead (a world
// that ran version 5 has its NPCs matched now, which corrects them).
const BALANCE_VERSION = 6;
// slug → the balance version that last changed it. (A power's text on a character is rewritten
// for its level, so "differs from the compendium" cannot tell which features are out of date.)
const REBALANCED_SLUGS = new Map([
  ...['me-soldier-mastery', 'me-soldier-mastery-improved', 'me-soldier-mastery-superior',
    'me-adept-mastery', 'me-adept-mastery-superior',
    'me-infiltrator-mastery-improved', 'me-infiltrator-apex-infiltrator', 'me-infiltrator-assassination-protocol',
    'me-engineer-apex-engineer', 'me-tech-tactical-cloak', 'me-biotic-nova'].map((slug) => [slug, 1]),
  ['me-adept-mastery-improved', 2],
  ['unity', 3], ['unity-improved', 3], ['unity-superior', 3],
  ['me-biotic-warp', 4], ['me-tech-incinerate', 4], ['me-npc-biotic-warp', 4], ['me-npc-tech-incinerate', 4],
]);
// These changed in more than text and rules: action cost, level, traits and prerequisites too.
const REBUILT_SLUGS = new Set(['unity', 'unity-improved', 'unity-superior']);
// The shared DC formula of the level-scaling NPC powers, before and after the enemy rule's +2.
const NPC_DC_OLD = 'resolve(13+@actor.system.details.level.value+floor(@actor.system.details.level.value/3))';
const NPC_DC_NEW = 'resolve(13+@actor.system.details.level.value+floor(@actor.system.details.level.value/3)+2*floor((@actor.system.details.level.value+97)/100))';
const SHIELD_KEYS = ['shieldMax', 'shieldRegen', 'shieldHpBonus', 'regenMult'];

const isShieldPart = (item) => SHIELD_KEYS.some((k) => item.flags?.[MODULE_ID]?.[k] != null) && (item.type === 'equipment' || item.type === 'effect');
/**
 * The kinetic shield maximum damage routing uses: one shield plus one capacity mod (a Shield HP
 * Mod or a Shield Capacitor installed in armor). Spare shields and mods an actor carries add nothing.
 */
const shieldMaxOf = (actor) => (getShieldEffect(actor)?.getFlag(MODULE_ID, 'shieldMax') ?? 0)
  + (getShieldHpMod(actor)?.getFlag(MODULE_ID, 'shieldHpBonus') ?? 0);

/** name → the compendium's current Kinetic Shield, Shield HP Mod or Shield Regen Mod. */
async function shieldSources() {
  const pack = game.packs.get(`${MODULE_ID}.sf2e-me-shields`);
  const byName = new Map();
  for (const doc of (await pack?.getDocuments()) ?? []) if (isShieldPart(doc)) byName.set(doc.name, doc);
  return byName;
}

/**
 * Give an actor's shield items (worn, carried or installed in armor) the compendium's current
 * values and text. An item matches by name; one with a name of its own is left alone.
 * Returns a line for each item it changed.
 */
async function refreshShieldItems(actor, sources) {
  const installed = (actor.inventory?.contents ?? []).flatMap((i) => i.subitems?.contents ?? []);
  const lines = [];
  for (const item of [...actor.items.contents, ...installed]) {
    const src = isShieldPart(item) ? sources.get(item.name) : null;
    if (!src) continue;
    const now = src.flags[MODULE_ID], was = item.flags[MODULE_ID];
    const keys = SHIELD_KEYS.filter((k) => now[k] != null && was[k] !== now[k]);
    if (!keys.length) continue;
    await item.update({
      ...Object.fromEntries(keys.map((k) => [`flags.${MODULE_ID}.${k}`, now[k]])),
      'system.description.value': src.system.description.value,
    });
    lines.push(`${item.name}: ${keys.map((k) => `${k} ${was[k] ?? '—'} → ${now[k]}`).join(', ')}`);
  }
  return lines;
}

// Ported from scripts/apply-enemy-rule.mjs: keep the two in step.
const enemyHpFactor = (level) => (level >= 16 ? 1.25 : level >= 8 ? 1.1 : 1);
const averageDamage = (formula) => {
  let t = 0;
  for (const m of String(formula).matchAll(/(\d+)d(\d+)/g)) t += m[1] * (+m[2] + 1) / 2;
  const flat = String(formula).replace(/\d+d\d+/g, '').replace(/\s/g, '');
  if (flat) t += Number(flat) || 0;
  return t;
};
const addFlatDamage = (formula, n) => {
  const m = String(formula).replace(/\s/g, '').match(/^(\d+d\d+)([+-]\d+)?$/);
  if (!m) return null;
  const flat = Number(m[2] || 0) + n;
  return m[1] + (flat > 0 ? `+${flat}` : flat < 0 ? String(flat) : '');
};

/**
 * The enemy rule for one world NPC. Returns the lines for the report (empty if nothing changed)
 * and the Hit Point maximum before and after, for the NPC's tokens already on scenes.
 */
async function enemyRuleFor(actor, { shields, refreshed, index }) {
  const level = actor.system.details?.level?.value ?? actor.level ?? 0;
  const source = actor._stats?.compendiumSource ?? actor.flags?.core?.sourceId ?? '';
  const fromModule = source.startsWith(`Compendium.${MODULE_ID}.`);
  if (!fromModule && !actor.items.some(isShieldPart)) return { lines: [] };
  const lines = [];

  // layers before: shields, combat frames, a biotic barrier (as the enemy rule counts them)
  let frame = 0, barrier = 0;
  for (const i of actor.items) {
    const f = i.flags?.[MODULE_ID] ?? {};
    if (f.armorMax != null) frame += f.armorMax;
    if (f.barrierMax != null) barrier += f.barrierMax;
    else if (f.barrier === true && i.type !== 'action') barrier += 5 * Math.max(1, Math.ceil(level / 2));
  }
  // the shield as damage routing counts it, so only points that protected the NPC are made up
  const shieldOld = shieldMaxOf(actor);
  lines.push(...await refreshShieldItems(actor, shields));
  const shieldNew = shieldMaxOf(actor);

  // Hit Points: the shield's lost points, and from 8th level the toughness increase
  const hp = actor.system.attributes.hp;
  const hpOld = hp.max;
  const hpNew = Math.round((hpOld + shieldOld + frame + barrier) * (fromModule ? enemyHpFactor(level) : 1) - shieldNew - frame - barrier);
  if (hpNew !== hpOld || shieldNew !== shieldOld) {
    const value = hp.value >= hpOld ? hpNew : Math.max(0, Math.min(hpNew, hp.value + hpNew - hpOld));
    const max = shieldMaxOf(actor);
    // not damage: tell the routing hook to leave these changes alone. The maximum goes first and
    // on its own: in one update with it, the system caps current HP at the old maximum.
    const quiet = { [MODULE_ID]: { shieldRemoval: true } };
    await actor.update({ 'system.attributes.hp.max': hpNew }, quiet);
    const update = { 'system.attributes.hp.value': value };
    if ((actor.system.attributes.hp.temp ?? 0) > max) update['system.attributes.hp.temp'] = max;
    await actor.update(update, quiet);
    lines.push(`Hit Points ${hpOld} → ${hpNew}${shieldOld !== shieldNew ? ` (shield ${shieldOld} → ${shieldNew})` : ''}`);
  }

  lines.push(...await liftItems(actor, { fromModule, level, refreshed }));
  if (index) lines.push(...await refreshAddedItems(actor, index));

  await actor.setFlag(MODULE_ID, 'enemyRule', 1);
  return { lines, hpOld, hpNew, fromModule, level };
}

/**
 * The enemy rule's item changes: the changed NPC powers from the compendium (while they keep its
 * name), and for the module's own stat blocks from 3rd level, +2 to hit and 25% more damage on
 * Strikes and +2 to the fixed DCs in its abilities. Returns the lines for the report.
 */
async function liftItems(actor, { fromModule, level, refreshed }) {
  const lines = [];
  // the changed NPC powers, from the compendium (only while they keep its name)
  for (const item of actor.items) {
    const ref = refreshed.get(item.system?.slug ?? item.slug);
    if (!ref || item.name !== ref.name) continue;
    const src = await fromUuid(ref.uuid);
    if (!src) continue;
    await item.update({ 'system.rules': src.toObject().system.rules ?? [], 'system.description.value': src.system.description.value });
    lines.push(`${item.name}: updated to the current rules`);
  }

  // Strikes and DCs, from 3rd level, for the module's own stat blocks
  if (fromModule && level >= 3) {
    for (const item of actor.itemTypes.melee ?? []) {
      const entries = Object.entries(item.system.damageRolls ?? {}).filter(([, r]) => r.category !== 'persistent');
      const extra = Math.round(entries.reduce((s, [, r]) => s + averageDamage(r.damage), 0) * 0.25);
      const update = {};
      if (item.system.bonus?.value != null) update['system.bonus.value'] = item.system.bonus.value + 2;
      const [key, first] = entries[0] ?? [];
      const now = first && extra > 0 ? addFlatDamage(first.damage, extra) : null;
      if (now) update[`system.damageRolls.${key}.damage`] = now;
      if (!Object.keys(update).length) continue;
      await item.update(update);
      lines.push(`${item.name}: +${update['system.bonus.value'] ?? item.system.bonus?.value} to hit${now ? `, ${first.damage} → ${now}` : ''}${first && extra > 0 && !now ? ` (could not read "${first.damage}": add ${extra} damage by hand)` : ''}`);
    }
  }
  for (const item of actor.items) {
    const text = item.system?.description?.value;
    if (!text) continue;
    let next = text.split(NPC_DC_OLD).join(NPC_DC_NEW);
    if (fromModule && level >= 3) {
      const bumped = new Set();
      next = next.replace(/@Check\[(fortitude|reflex|will)\|dc:(\d+)/g, (m, save, dc) => { bumped.add(dc); return `@Check[${save}|dc:${+dc + 2}`; });
      for (const dc of bumped) next = next.replace(new RegExp(`\\bDC ${dc}\\b`, 'g'), `DC ${+dc + 2}`);
    }
    if (next === text) continue;
    await item.update({ 'system.description.value': next });
    lines.push(`${item.name}: save DC +2`);
  }

  return lines;
}

// ── MATCHING WORLD NPCS TO THE COMPENDIUM ─────────────────────────────────────

/** Actor id → its entry in this module's actor compendiums (NPCs, creatures, vehicles, ships). */
async function compendiumActors() {
  const byId = new Map();
  for (const pack of game.packs.filter((p) => p.metadata.packageName === MODULE_ID && p.documentName === 'Actor')) {
    for (const e of await pack.getIndex()) byId.set(e._id, { pack, id: e._id });
  }
  return byId;
}

/** The compendium entry a world actor was imported from, if it came from this module. */
async function compendiumEntryOf(actor, entries) {
  const source = actor._stats?.compendiumSource ?? actor.flags?.core?.sourceId ?? '';
  if (!source.startsWith(`Compendium.${MODULE_ID}.`)) return null;
  const ref = entries.get(source.split('.').at(-1));
  return ref ? ref.pack.getDocument(ref.id) : null;
}

/** Art the module supplied (or a stand-in), as opposed to art the GM chose: only this is replaced. */
const isStockArt = (path) => !path || path.startsWith(`modules/${MODULE_ID}/`) || path.startsWith('systems/')
  || path === 'icons/svg/mystery-man.svg';

/**
 * A flat update that makes `current` (under `prefix`) equal `target`: every value set, and every
 * key `target` lacks deleted. Used instead of a `recursive: false` update, which replaces the
 * object but also drops the document's _stats.compendiumSource (its link to the compendium).
 */
function replacementUpdate(current, target, prefix) {
  const out = {};
  const isObject = (v) => foundry.utils.getType(v) === 'Object';
  const walk = (cur, tgt, path) => {
    for (const [k, v] of Object.entries(tgt ?? {})) {
      if (isObject(v) && isObject(cur?.[k])) walk(cur[k], v, `${path}.${k}`);
      else out[`${path}.${k}`] = foundry.utils.deepClone(v);
    }
    for (const k of Object.keys(cur ?? {})) if (!(k in (tgt ?? {}))) out[`${path}.-=${k}`] = null;
  };
  walk(current, target, prefix);
  return out;
}

/** Item id → its entry in this module's item compendiums, and name|type → the entries of that name. */
async function moduleItemIndex() {
  const byId = new Map(), byName = new Map();
  for (const pack of game.packs.filter((p) => p.metadata.packageName === MODULE_ID && p.documentName === 'Item')) {
    for (const e of await pack.getIndex()) {
      const ref = { pack, id: e._id, name: e.name, type: e.type };
      byId.set(e._id, ref);
      const key = `${e.name}|${e.type}`;
      byName.set(key, [...(byName.get(key) ?? []), ref]);
    }
  }
  return { byId, byName, docs: new Map() };
}

// What belongs to the copy on the actor rather than to the item: it survives a refresh.
const ITEM_STATE = ['equipped', 'quantity', 'containerId', 'subitems', 'selectedAmmoId', 'location', 'uses'];
// Items that are a state of the actor rather than something it has: never refreshed.
const TRANSIENT_TYPES = new Set(['effect', 'condition', 'lore', 'spellcastingEntry']);

/**
 * Items added to an actor (by the GM, or carried by a token) that are this module's own, brought
 * to the module's current version where they differ from it. An item is the module's when its
 * source is one of the module's item compendiums, or, without a source, when exactly one module
 * item has its name and type. A renamed item is the GM's and is kept. The copy keeps its own state
 * (equipped, quantity, container, installed mods, ammo, uses). Items in `skipIds` are left to the
 * caller. Returns the report lines.
 */
async function refreshAddedItems(actor, index, { skipIds = new Set() } = {}) {
  const updates = [], names = [];
  for (const item of actor.items) {
    if (skipIds.has(item.id) || TRANSIENT_TYPES.has(item.type)) continue;
    const source = item._stats?.compendiumSource ?? item.flags?.core?.sourceId ?? '';
    let ref = source.startsWith(`Compendium.${MODULE_ID}.`) ? index.byId.get(source.split('.').at(-1)) : null;
    if (!ref && !source) { const same = index.byName.get(`${item.name}|${item.type}`); if (same?.length === 1) ref = same[0]; }
    if (!ref || ref.name !== item.name || ref.type !== item.type) continue;
    if (!index.docs.has(ref.id)) index.docs.set(ref.id, (await ref.pack.getDocument(ref.id))?.toObject() ?? null);
    const current = index.docs.get(ref.id);
    if (!current) continue;
    const mine = item.toObject();
    const system = foundry.utils.deepClone(current.system);
    for (const key of ITEM_STATE) if (key in (mine.system ?? {})) system[key] = foundry.utils.deepClone(mine.system[key]);
    const flags = foundry.utils.mergeObject(mine.flags ?? {}, current.flags ?? {}, { inplace: false });
    if (mine.img === current.img && JSON.stringify(mine.system) === JSON.stringify(system)
      && JSON.stringify(mine.flags?.[MODULE_ID] ?? {}) === JSON.stringify(current.flags?.[MODULE_ID] ?? {})) continue;
    updates.push({ _id: item.id, img: current.img, ...replacementUpdate(mine.system, system, 'system'), flags });
    names.push(item.name);
  }
  if (!updates.length) return [];
  await actor.updateEmbeddedDocuments('Item', updates);
  return [`Brought to the module's current version: ${names.join(', ')}`];
}

/**
 * Make an actor's items match a compendium entry's. Items are matched by ID. One whose ID and
 * name the module has shipped (the entry's items, and flags.<module>.itemHistory on the entry,
 * written by scripts/generate-npc-item-history.mjs) is the module's: it is replaced by the entry's
 * version, or deleted if the entry no longer has it. Any other item was added or renamed by the GM
 * and is kept.
 * An item the entry has and the actor lacks is added only if the module first had it after the actor
 * was created in the world (itemHistory's first-commit date against the actor's creation time): an
 * older one was on the actor once, so the GM deleted it, and it stays deleted. With no creation
 * time to go by, only items new in this release are added. With `onlyIds` (a
 * token's own item list), only those items are added: the ones its NPC has just gained.
 * Returns the report lines and the IDs of the items it added.
 */
async function matchItems(actor, entry, { onlyIds = null } = {}) {
  const comp = entry.toObject();
  const history = comp.flags?.[MODULE_ID]?.itemHistory ?? {};
  const shipped = new Map(Object.entries(history).map(([id, h]) => [id, new Set(Array.isArray(h) ? h : h.names ?? [])]));
  for (const i of comp.items) {
    if (!shipped.has(i._id)) shipped.set(i._id, new Set());
    shipped.get(i._id).add(i.name);
  }
  const created = actor._stats?.createdTime ?? null;
  // whether the module first had the entry's item after this actor was created (so it never had it)
  const newSince = (id) => {
    const since = Array.isArray(history[id]) ? undefined : history[id]?.since;
    if (!since) return true;                           // not committed when this release was made: new in it
    return created != null && Date.parse(since) > created;
  };
  const byId = new Map(comp.items.map((i) => [i._id, i]));
  const same = (item, c) => item.type === c.type && item.name === c.name && item.img === c.img
    && JSON.stringify(item.toObject().system) === JSON.stringify(c.system)
    && JSON.stringify(item.flags?.[MODULE_ID] ?? {}) === JSON.stringify(c.flags?.[MODULE_ID] ?? {});
  const updates = [], replaced = [], removed = [], kept = [];
  for (const item of actor.items) {
    const c = byId.get(item.id);
    if (!shipped.get(item.id)?.has(item.name)) { if (shipped.has(item.id)) kept.push(item.name); continue; }
    if (!c) { removed.push(item); continue; }
    if (same(item, c)) continue;
    if (item.type !== c.type) { removed.push(item); continue; }   // recreated below, under the same ID
    const mine = item.toObject();
    updates.push({ _id: item.id, name: c.name, img: c.img, ...replacementUpdate(mine.system, c.system, 'system'), flags: foundry.utils.mergeObject(mine.flags ?? {}, c.flags ?? {}, { inplace: false }) });
    replaced.push(c.name);
  }
  const lines = [];
  if (removed.length) {
    await actor.deleteEmbeddedDocuments('Item', removed.map((i) => i.id));
    const dropped = removed.filter((i) => !byId.has(i.id)).map((i) => i.name);
    if (dropped.length) lines.push(`Removed (no longer in the compendium): ${dropped.join(', ')}`);
  }
  if (updates.length) {
    await actor.updateEmbeddedDocuments('Item', updates);
    lines.push(`Updated to the compendium: ${replaced.join(', ')}`);
  }
  const retyped = new Set(removed.filter((i) => byId.has(i.id)).map((i) => i.id));   // recreated under a new type
  const missing = comp.items.filter((c) => !actor.items.has(c._id) && !actor.items.some((i) => i.name === c.name && i.type === c.type));
  const create = missing.filter((c) => retyped.has(c._id) || (onlyIds ? onlyIds.has(c._id) : newSince(c._id)));
  const deleted = missing.filter((c) => !create.includes(c));
  if (create.length) {
    await actor.createEmbeddedDocuments('Item', create, { keepId: true });
    const added = create.filter((c) => !retyped.has(c._id)).map((c) => c.name);
    if (added.length) lines.push(`Added from the compendium: ${added.join(', ')}`);
  }
  if (deleted.length && !onlyIds) lines.push(`Left deleted: ${deleted.map((c) => c.name).join(', ')}`);
  if (kept.length) lines.push(`Kept as you named them: ${kept.join(', ')}`);
  return { lines, added: new Set(create.filter((c) => !retyped.has(c._id)).map((c) => c._id)), shippedIds: new Set(shipped.keys()) };
}

/**
 * Make a world NPC match its compendium entry: its items (matchItems), its stat block, the
 * module's flags, and its art where it is still the module's. Returns the report lines and the
 * Hit Point maximum before and after, for its tokens on scenes.
 */
async function matchCompendium(actor, entry, index) {
  const comp = entry.toObject();
  const hp = actor.system.attributes.hp;
  const hpOld = hp.max, valueOld = hp.value, tempOld = hp.temp ?? 0, shieldOld = shieldMaxOf(actor);
  const watch = [['level', 'system.details.level.value'], ['AC', 'system.attributes.ac.value'], ['HP', 'system.attributes.hp.max'],
    ['Perception', 'system.perception.mod'], ['Fortitude', 'system.saves.fortitude.value'], ['Reflex', 'system.saves.reflex.value'], ['Will', 'system.saves.will.value']];
  const before = Object.fromEntries(watch.map(([k, p]) => [k, foundry.utils.getProperty(actor.toObject(), p)]));

  const { lines, added, shippedIds } = await matchItems(actor, entry);
  lines.push(...await refreshAddedItems(actor, index, { skipIds: shippedIds }));

  // the stat block. Current HP keeps any damage taken; in the update that changes the maximum,
  // the system caps current HP at the old maximum, so it is set again afterwards.
  const quiet = { [MODULE_ID]: { shieldRemoval: true } };
  const system = foundry.utils.deepClone(comp.system);
  const hpNew = system.attributes.hp.max;
  const value = valueOld >= hpOld ? hpNew : Math.max(0, Math.min(hpNew, valueOld + hpNew - hpOld));
  system.attributes.hp.value = Math.min(value, hpOld);
  system.attributes.hp.temp = tempOld;
  // the whole stat block, so nothing from the old one lingers
  await actor.update(replacementUpdate(actor.toObject().system, system, 'system'), quiet);
  const update = { flags: { [MODULE_ID]: comp.flags?.[MODULE_ID] ?? {} } };
  if (isStockArt(actor.img) && comp.img && actor.img !== comp.img) update.img = comp.img;
  const tokenArt = actor.prototypeToken?.texture?.src;
  if (isStockArt(tokenArt) && comp.prototypeToken?.texture?.src && tokenArt !== comp.prototypeToken.texture.src) update['prototypeToken.texture.src'] = comp.prototypeToken.texture.src;
  await actor.update(update, quiet);
  const shieldNew = shieldMaxOf(actor);
  const finish = { 'system.attributes.hp.value': value };
  finish['system.attributes.hp.temp'] = tempOld >= shieldOld ? shieldNew : Math.min(tempOld, shieldNew);
  await actor.update(finish, quiet);

  const after = Object.fromEntries(watch.map(([k, p]) => [k, foundry.utils.getProperty(actor.toObject(), p)]));
  const changed = watch.filter(([k]) => before[k] !== after[k] && after[k] != null).map(([k]) => `${k} ${before[k] ?? '—'} → ${after[k]}`);
  if (shieldOld !== shieldNew) changed.push(`shield ${shieldOld} → ${shieldNew}`);
  if (changed.length) lines.unshift(`Stat block matched to the compendium: ${changed.join(', ')}`);
  if (update.img || update['prototypeToken.texture.src']) lines.push('Art updated to the compendium\'s');
  return { lines, hpOld, hpNew, entry, added };
}

/**
 * An unlinked token keeps its own current Hit Points and shield once anything on the scene changed
 * them, so after its NPC is updated it can hold numbers from the old stat block. Its current HP
 * moves as the NPC's did (a token at its old maximum goes to the new one, a damaged one keeps
 * what it was missing), its shield is capped at the new maximum, and a token holding its own
 * copies of the items gets the same item changes as the NPC. Returns a line for the report, or null.
 */
async function updatePlacedToken(token, { hpOld, hpNew, fromModule, level, entry, added }, shields, refreshed, index) {
  const actor = token.actor;
  if (!actor) return null;
  const lines = [];
  // a token holding its own copies of the items: they need the NPC's item changes too
  const ownItems = !!token.delta?._source?.items?.length;
  // its own additions stay, its own deletions stay deleted, and it gains only what its NPC just gained
  if (entry) {
    if (ownItems) {
      const result = await matchItems(actor, entry, { onlyIds: added ?? new Set() });
      lines.push(...result.lines, ...await refreshAddedItems(actor, index, { skipIds: result.shippedIds }));
    }
  }
  else {
    lines.push(...await refreshShieldItems(actor, shields));
    if (ownItems) lines.push(...await liftItems(actor, { fromModule, level, refreshed }), ...await refreshAddedItems(actor, index));
  }
  const hp = actor.system.attributes.hp;
  const update = {};
  if (hpOld != null && hpNew !== hpOld) {
    const value = hp.value >= hpOld ? hpNew : Math.max(0, Math.min(hpNew, hp.value + hpNew - hpOld));
    if (value !== hp.value) update['system.attributes.hp.value'] = value;
  }
  const max = shieldMaxOf(actor);
  if ((hp.temp ?? 0) > max) update['system.attributes.hp.temp'] = max;
  if (Object.keys(update).length) await actor.update(update, { [MODULE_ID]: { shieldRemoval: true } });
  if (!lines.length && !Object.keys(update).length) return null;
  const now = actor.system.attributes.hp;
  return `${token.name} on ${token.parent.name}: HP ${now.value}/${now.max}, shield ${now.temp ?? 0}/${max}`;
}

async function migrateBalance() {
  if (!game.user.isGM) return;
  const from = game.settings.get(MODULE_ID, 'balanceVersion') ?? 0;
  if (from >= BALANCE_VERSION) return;
  const characters = new Map(), npcs = new Map(), placed = [];
  const note = (log, actor, lines) => { if (lines.length) log.set(actor.name, [...(log.get(actor.name) ?? []), ...lines]); };
  try {
    // slug → the changed compendium item (its uuid, name and the version that changed it)
    const bySlug = new Map();
    for (const pack of game.packs.filter((p) => p.metadata.packageName === MODULE_ID && p.documentName === 'Item')) {
      const index = await pack.getIndex({ fields: ['system.slug'] });
      for (const e of index) {
        const version = e.system?.slug && REBALANCED_SLUGS.get(e.system.slug);
        if (version) bySlug.set(e.system.slug, { uuid: e.uuid, name: e.name, version });
      }
    }
    const shields = await shieldSources();
    const entries = await compendiumActors();
    const index = await moduleItemIndex();
    const updated = new Map();   // NPC id → its Hit Point maximum before and after (and its compendium entry)
    for (const actor of game.actors.contents) {
      if (actor.type === 'character') {
        if (from < 6) {
          const lines = await refreshShieldItems(actor, shields);
          note(characters, actor, lines);
          const max = shieldMaxOf(actor);
          // not damage: tell the routing hook to leave this change alone
          if (lines.length && max > 0 && (actor.system.attributes.hp.temp ?? 0) > max) await actor.update({ 'system.attributes.hp.temp': max }, { [MODULE_ID]: { shieldRemoval: true } });
        }
        for (const item of actor.items) {
          const ref = bySlug.get(item.system?.slug ?? item.slug);
          if (!ref || ref.version <= from) continue;
          const src = await fromUuid(ref.uuid);
          if (!src) continue;
          const data = src.toObject();
          const update = { 'system.rules': data.system.rules ?? [], 'system.description.value': data.system.description.value };
          if (REBUILT_SLUGS.has(item.system?.slug ?? item.slug)) {
            Object.assign(update, {
              'system.actionType': data.system.actionType, 'system.actions': data.system.actions, 'system.level.value': data.system.level.value,
              'system.traits.value': data.system.traits.value, 'system.prerequisites': data.system.prerequisites,
            });
          }
          await item.update(update);
          note(characters, actor, [`${item.name}: updated to the current rules`]);
        }
      } else if (actor.type === 'npc' && from < 6) {
        const entry = await compendiumEntryOf(actor, entries);
        const result = entry ? await matchCompendium(actor, entry, index)
          : actor.flags?.[MODULE_ID]?.enemyRule ? { lines: await refreshAddedItems(actor, index) }
          : await enemyRuleFor(actor, { shields, refreshed: bySlug, index });
        note(npcs, actor, result.lines);
        if (result.lines.length) updated.set(actor.id, result);
      }
    }
    // the updated NPCs' unlinked tokens already on scenes
    for (const scene of game.scenes.contents) {
      for (const token of scene.tokens.contents) {
        const result = !token.actorLink && updated.get(token.actorId);
        if (!result) continue;
        const line = await updatePlacedToken(token, result, shields, bySlug, index);
        if (line) placed.push(line);
      }
    }
    await game.settings.set(MODULE_ID, 'balanceVersion', BALANCE_VERSION);
  } catch (err) {
    console.error('ME Shields | Rebalance update failed; it will run again next time the world loads.', err);
    return;
  }
  const total = characters.size + npcs.size;
  if (!total) { console.log('ME Shields | Rebalance update: no characters or NPCs needed changes.'); return; }
  console.log(`ME Shields | Rebalance update: ${characters.size} character(s), ${npcs.size} NPC(s) and ${placed.length} placed token(s) brought up to date.`, { characters, npcs, placed });
  const list = (log) => [...log.entries()].map(([name, fixes]) => `<li><strong>${name}</strong><ul>${fixes.map((x) => `<li>${x}</li>`).join('')}</ul></li>`).join('');
  const what = from < 1 ? 'Kinetic shields are now half the size, some class features changed, and NPCs are tougher.'
    : from < 6 ? 'NPCs in this world are now brought up to date too, and some features changed.' : 'Some class features changed.';
  const content = `<p>${what}</p>`
    + (characters.size ? `<p>Updated <strong>${characters.size}</strong> character(s):</p><ul>${list(characters)}</ul>` : '')
    + (npcs.size ? `<p>Updated <strong>${npcs.size}</strong> NPC(s). NPCs from this module's compendium now match their compendium entry (their names stay, and any damage they had taken); other NPCs' shields take the new values, with the points they lost going into Hit Points.</p><ul>${list(npcs)}</ul>` : '')
    + (placed.length ? `<p>Adjusted <strong>${placed.length}</strong> NPC token(s) already on scenes, so their current Hit Points and shields fit the new numbers:</p><ul>${placed.map((x) => `<li>${x}</li>`).join('')}</ul>` : '')
    + '<p>Items whose names were changed were left as they are.</p>';
  try {
    const DialogV2 = foundry.applications?.api?.DialogV2;
    // the report can be long (every NPC and token it changed): it scrolls inside the dialog
    const scrolling = `<div style="max-height:60vh;overflow-y:auto;padding-right:6px">${content}</div>`;
    if (DialogV2?.prompt) DialogV2.prompt({ window: { title: 'Mass Effect: rebalance update', resizable: true }, position: { width: 520 }, content: scrolling, rejectClose: false, ok: { label: 'OK' } }).catch(() => {});
    else new Dialog({ title: 'Mass Effect: rebalance update', content: scrolling, buttons: { ok: { label: 'OK' } }, default: 'ok' }, { resizable: true, width: 520 }).render(true);
  } catch (err) {
    ui.notifications.info(`Mass Effect: rebalance update applied to ${total} actor(s). The console lists them.`);
  }
}

/**
 * Reset every world actor's Kinetic Shield, Shield HP Mod and Shield Regen Mod to the
 * compendium's current values and text, and refill each shield. An item with a name of its own
 * is left alone. With { tokens: true }, unlinked tokens on every scene are reset too. Hit Points
 * are not changed: the once-per-world update above already moved NPCs' lost shield points there.
 * GM only. Run from a macro or the console: MassEffectShields.resetShields()
 */
async function resetShields({ tokens = false } = {}) {
  if (!game.user.isGM) return ui.notifications.warn('Mass Effect: only a Gamemaster can reset shields.');
  const shields = await shieldSources();
  const report = [];
  const reset = async (actor, label) => {
    if (!actor.items.some(isShieldPart)) return;
    const lines = await refreshShieldItems(actor, shields);
    const max = shieldMaxOf(actor);
    if (max > 0) await actor.update({ 'system.attributes.hp.temp': max }, { [MODULE_ID]: { shieldRemoval: true } });
    if (actor.getFlag(MODULE_ID, 'shieldDamageRound') != null) await actor.unsetFlag(MODULE_ID, 'shieldDamageRound');
    report.push(`${label}: ${max > 0 ? `shield ${max}/${max}` : 'no shield worn'}${lines.length ? `; ${lines.join('; ')}` : ''}`);
  };
  for (const actor of game.actors.contents) await reset(actor, actor.name);
  if (tokens) {
    for (const scene of game.scenes.contents) {
      for (const token of scene.tokens.contents) if (!token.actorLink && token.actor) await reset(token.actor, `${token.name} (${scene.name})`);
    }
  }
  console.log(`ME Shields | Reset shields: ${report.length} actor(s)\n${report.join('\n')}`);
  ui.notifications.info(`Mass Effect: reset the shields of ${report.length} actor(s). The console lists them.`);
  return report;
}

// ── FIRST-RUN ICON CLEANUP ───────────────────────────────────────────────────
// Up to 3.0.0 many of the module's feats, powers and effects pointed at icons that are not in
// Foundry's core library, so they showed as broken images. The compendium is fixed, but an
// item already on an actor is a copy and keeps the old path. This runs once per world (GM
// only) and repoints every such copy: on world actors, on unlinked tokens in every scene and
// in the Items directory. Only the icon changes: an item is never removed and re-added, so
// feat slots, choices, quantities and what is equipped stay as they are. An icon someone
// chose by hand is not in this list and is left alone.
const ICON_FIX_VERSION = 1;
const ICON_FIXES = {
  'icons/equipment/chest/breastplate-banded-gray.webp': 'icons/equipment/chest/breastplate-banded-steel-grey.webp',
  'icons/equipment/weapon/bomb-fuse-red.webp': 'icons/weapons/thrown/bomb-detonator.webp',
  'icons/equipment/wrist/bracer-runed-steel-orange.webp': 'icons/equipment/wrist/bracer-orange-fancy.webp',
  'icons/magic/air/wind-tornado-small-blue.webp': 'icons/magic/air/wind-tornado-funnel-blue.webp',
  'icons/magic/control/debuff-chains-yellow.webp': 'icons/magic/control/debuff-chains-green.webp',
  'icons/magic/control/debuff-gravity-pull-blue-purple.webp': 'icons/magic/air/wind-vortex-swirl-blue-purple.webp',
  'icons/magic/control/silhouette-hold-blue.webp': 'icons/magic/control/silhouette-hold-change-blue.webp',
  'icons/magic/control/silhouette-hold-mind.webp': 'icons/magic/control/hypnosis-mesmerism-eye.webp',
  'icons/magic/defensive/shield-barrier-deflect.webp': 'icons/magic/defensive/shield-barrier-deflect-teal.webp',
  'icons/magic/earth/spike-stone-attack-orange.webp': 'icons/magic/earth/strike-body-stone-crumble.webp',
  'icons/magic/fire/explosion-fireball-medium-purple.webp': 'icons/magic/fire/explosion-fireball-medium-purple-pink.webp',
  'icons/magic/fire/flame-burning-orange.webp': 'icons/magic/fire/flame-burning-embers-orange.webp',
  'icons/magic/life/ankh-gold-green.webp': 'icons/magic/life/ankh-shadow-green.webp',
  'icons/magic/life/heart-cross-strong-flame-red.webp': 'icons/magic/life/heart-glowing-red.webp',
  'icons/magic/light/orb-shining-teal.webp': 'icons/magic/unholy/orb-swirling-teal.webp',
  'icons/magic/lightning/ball-medium-yellow.webp': 'icons/magic/lightning/orb-ball-blue.webp',
  'icons/magic/lightning/bolt-strike-yellow.webp': 'icons/magic/lightning/bolt-strike-sparks-yellow.webp',
  'icons/magic/lightning/orb-lightning-bolt-blue.webp': 'icons/magic/lightning/orb-ball-spiral-blue.webp',
  'icons/magic/movement/abstract-ribbons-blue-purple.webp': 'icons/magic/movement/trail-streak-impact-blue.webp',
  'icons/magic/movement/abstract-ribbons-purple.webp': 'icons/magic/air/wind-swirl-pink-purple.webp',
  'icons/magic/movement/arrow-down-blue.webp': 'icons/magic/control/energy-stream-link-blue.webp',
  'icons/magic/movement/arrow-up-from-portal.webp': 'icons/magic/sonic/projectile-shock-wave-blue.webp',
  'icons/magic/movement/pinwheel-blue-purple.webp': 'icons/magic/movement/pinwheel-turning-blue.webp',
  'icons/magic/perception/eye-ringed-violet.webp': 'icons/magic/perception/shadow-stealth-eyes-purple.webp',
  'icons/magic/symbols/ring-circle-runes-teal.webp': 'icons/magic/symbols/ring-circle-smoke-blue.webp',
  'icons/magic/unholy/beam-impact-purple-small.webp': 'icons/magic/unholy/beam-ringed-impact-purple.webp',
  'icons/magic/unholy/beam-impact-teal-purple.webp': 'icons/magic/light/beam-impact-deflect-teal.webp',
  'icons/magic/water/ice-snowflake-cold-blue.webp': 'icons/magic/water/snowflake-ice-blue.webp',
  'icons/magic/water/ice-spike-crystal-white-blue.webp': 'icons/magic/water/ice-crystal-white.webp',
  'icons/skills/melee/sword-shield-stylized-blue.webp': 'icons/skills/melee/sword-shield-stylized-white.webp',
  'icons/skills/ranged/arrow-flying-gray.webp': 'icons/skills/ranged/tracers-triple-orange.webp',
  'icons/skills/ranged/target-bullseye-arrow-red-white.webp': 'icons/skills/ranged/target-bullseye-arrow-white.webp',
  'icons/svg/bolt.svg': 'icons/svg/lightning.svg',
  'icons/svg/star.svg': 'icons/svg/angel.svg',
  'icons/weapons/ammunition/bullets-cartridge-brass.webp': 'icons/weapons/ammunition/ammunition-brass-automatic.webp',
  'icons/weapons/artillery/cannon-barrel-black.webp': 'icons/weapons/artillery/cannon-tech-white.webp',
  'icons/weapons/thrown/bomb-fire.webp': 'icons/weapons/thrown/grenade-frag-green.webp',
};
// Weapon Mastery shared one icon across its four weapon groups; each now has its own.
const WEAPON_MASTERY_ICON = 'icons/weapons/guns/gun-pistol-flintlock-black.webp';
const WEAPON_MASTERY_ICONS = [
  [/Sniper Rifles/, 'icons/weapons/guns/rifle-sniper-long.webp'],
  [/Assault Rifles/, 'icons/weapons/guns/rifle-assault-heavy.webp'],
  [/Shotguns/, 'icons/weapons/guns/shotgun-pump.webp'],
  [/Pistols/, 'icons/weapons/guns/pistol-sci-fi.webp'],
];

/** The icon an item should have instead of the one it has, or null if its icon is fine. */
function fixedIcon(item) {
  const img = item?.img;
  if (!img) return null;
  if (img === WEAPON_MASTERY_ICON) return WEAPON_MASTERY_ICONS.find(([group]) => group.test(item.name ?? ''))?.[1] ?? 'icons/weapons/guns/pistol-sci-fi.webp';
  return ICON_FIXES[img] ?? null;
}

async function migrateIcons() {
  if (!game.user.isGM) return;
  if ((game.settings.get(MODULE_ID, 'iconFixVersion') ?? 0) >= ICON_FIX_VERSION) return;
  let items = 0;
  const owners = new Set();
  const fixActor = async (actor, label) => {
    const updates = actor.items.map((item) => ({ _id: item.id, img: fixedIcon(item) })).filter((u) => u.img);
    if (!updates.length) return;
    await actor.updateEmbeddedDocuments('Item', updates);
    items += updates.length;
    owners.add(label);
  };
  try {
    for (const actor of game.actors.contents) await fixActor(actor, actor.name);
    // an unlinked token carries its own copy of the actor's items
    for (const scene of game.scenes.contents) {
      for (const token of scene.tokens.contents) {
        if (token.actorLink || !token.actor) continue;
        await fixActor(token.actor, `${token.name} (${scene.name})`);
      }
    }
    const loose = game.items.contents.map((item) => ({ _id: item.id, img: fixedIcon(item) })).filter((u) => u.img);
    if (loose.length) { await Item.updateDocuments(loose); items += loose.length; owners.add('the Items directory'); }
    await game.settings.set(MODULE_ID, 'iconFixVersion', ICON_FIX_VERSION);
  } catch (err) {
    console.error('ME Shields | Icon cleanup failed; it will run again next time the world loads.', err);
    return;
  }
  if (!items) { console.log('ME Shields | Icon cleanup: nothing in this world used a missing icon.'); return; }
  console.log(`ME Shields | Icon cleanup: ${items} item(s) repointed on ${[...owners].join(', ')}.`);
  ui.notifications?.info(`Mass Effect: replaced ${items} broken item icon(s) on ${owners.size} actor(s). The console lists them.`);
}

async function migrateActorItems() {
  if (!game.user.isGM) return;

  // actorLog: { actorName → string[] of what was fixed }
  const actorLog = new Map();
  const note = (actor, msg) => {
    if (!actorLog.has(actor.name)) actorLog.set(actor.name, []);
    actorLog.get(actor.name).push(msg);
  };

  for (const actor of game.actors.contents) {
    let shieldFixed = false;

    // ── Equipment items (shields, mods) ──
    for (const item of (actor.itemTypes?.equipment ?? [])) {
      const defaults = EQUIPMENT_FLAG_DEFAULTS[item.name];
      if (!defaults) continue;

      const existing = item.flags?.[MODULE_ID] ?? {};
      const updates = {};
      for (const [key, val] of Object.entries(defaults)) {
        if (existing[key] == null) updates[`flags.${MODULE_ID}.${key}`] = val;
      }

      if (Object.keys(updates).length > 0) {
        await item.update(updates);
        note(actor, `${item.name}: set ${Object.keys(updates).map(k => k.split('.').pop()).join(', ')}`);
        if (item.name === 'Kinetic Shield' || item.name.startsWith('Shield HP Mod')) shieldFixed = true;
      }
    }

    // ── Sync hp.temp if shield base or HP mod was repaired ──
    if (shieldFixed) {
      const shield  = getShieldEffect(actor);
      const hpMod   = getShieldHpMod(actor);
      const baseMax = shield?.getFlag(MODULE_ID, 'shieldMax') ?? 0;
      const bonus   = hpMod?.getFlag(MODULE_ID, 'shieldHpBonus') ?? 0;
      const correct = baseMax + bonus;
      if (correct > 0 && actor.system.attributes.hp.temp !== correct) {
        await actor.update({ 'system.attributes.hp.temp': correct }, { [MODULE_ID]: { shieldRemoval: true } });
        note(actor, `Shield HP reset to ${correct}`);
      }
    }

    // ── Effect items (armor frames, biotic barriers) ──
    for (const item of (actor.itemTypes?.effect ?? [])) {
      const flags = item.flags?.[MODULE_ID] ?? {};

      // Armor frames: ensure armorMax, armorCurrent, and badge are set
      const expectedArmorMax = ARMOR_FRAME_DEFAULTS[item.name];
      if (expectedArmorMax != null) {
        const updates = {};
        if (flags.armorMax == null)     updates[`flags.${MODULE_ID}.armorMax`]     = expectedArmorMax;
        if (flags.armorCurrent == null) updates[`flags.${MODULE_ID}.armorCurrent`] = expectedArmorMax;
        const needsBadge = item.system?.badge?.type !== 'counter' || item.system?.badge?.max == null;
        if (Object.keys(updates).length > 0 || needsBadge) {
          const max = flags.armorMax ?? expectedArmorMax;
          const cur = flags.armorCurrent ?? expectedArmorMax;
          await item.update({
            ...updates,
            'system.badge': { type: 'counter', value: cur, max, label: 'Armor Points' },
          });
          note(actor, `${item.name}: repaired armor frame (${cur}/${max} AP)`);
        }
        continue;
      }

      // Biotic barriers: ensure barrierMax and barrierCurrent are set
      if (flags.barrier === true || flags.barrierMax != null) {
        const updates = {};
        if (flags.barrierMax == null) {
          const level = actor.system?.details?.level?.value ?? 1;
          const max = barrierMaxFor(level, actor);
          updates[`flags.${MODULE_ID}.barrierMax`]     = max;
          updates[`flags.${MODULE_ID}.barrierCurrent`] = max;
          updates['system.badge'] = { type: 'counter', value: max, min: 0, max };
          note(actor, `${item.name}: initialized barrier (${max} HP)`);
        } else if (flags.barrierCurrent == null) {
          const max = flags.barrierMax;
          updates[`flags.${MODULE_ID}.barrierCurrent`] = max;
          updates['system.badge'] = { type: 'counter', value: max, min: 0, max };
          note(actor, `${item.name}: restored barrierCurrent to ${max}`);
        }
        if (Object.keys(updates).length > 0) await item.update(updates);
      }
    }
  }

  // ── Report ──
  const totalActors = actorLog.size;
  if (totalActors === 0) {
    console.log('ME Shields | Migration complete — nothing to fix.');
    ui.notifications.info('ME Shields | All actors are up to date.');
    return;
  }

  console.log(`ME Shields | Migration complete — updated ${totalActors} actor(s).`);
  for (const [name, fixes] of actorLog) {
    console.log(`  ${name}: ${fixes.join(' | ')}`);
  }

  const rows = [...actorLog.entries()]
    .map(([name, fixes]) => `<li><strong>${name}</strong><ul>${fixes.map(f => `<li>${f}</li>`).join('')}</ul></li>`)
    .join('');

  const DialogClass = foundry.applications?.api?.DialogV2 ?? Dialog;

  if (foundry.applications?.api?.DialogV2) {
    DialogClass.alert({
      window: { title: 'ME Shields — Migration Complete' },
      content: `<p>Updated <strong>${totalActors}</strong> actor(s):</p><ul>${rows}</ul>`,
    });
  } else {
    new Dialog({
      title: 'ME Shields — Migration Complete',
      content: `<p>Updated <strong>${totalActors}</strong> actor(s):</p><ul>${rows}</ul>`,
      buttons: { ok: { label: 'OK' } },
      default: 'ok',
    }).render(true);
  }
}

// ── LEGACY CLEANUP ────────────────────────────────────────────────────────────
// All module items (shields, barriers, armor frames, ammo) now live in the
// me-shields and me-ammo-powers compendiums. If old world items from a previous
// sync() run are present they can be removed with MassEffectShields.sync().

async function syncEffects(version, { force = false } = {}) {
  if (!game.user.isGM) return ui.notifications.warn('ME Shields | Only the GM can run sync.');
  console.log(`ME Shields | Removing legacy world items (module v${version})…`);

  const stale = game.items.filter(i => {
    const f = i.flags?.[MODULE_ID];
    return f && (
      f.shieldMax     != null ||
      f.barrier       === true ||
      f.barrierMax    != null ||
      f.regenMult     != null ||
      f.shieldHpBonus != null ||
      f.armorMax      != null ||
      f.ammoType      != null ||
      f.ammoFeat      != null
    );
  });
  for (const item of stale) await item.delete();

  for (const folderName of ['Mass Effect Shields', 'Mass Effect Barriers', 'Mass Effect Mods', 'Mass Effect Armor', 'Mass Effect Ammo Powers']) {
    const folder = game.folders.find(f => f.name === folderName && f.type === 'Item');
    if (folder && folder.contents.length === 0) await folder.delete();
  }

  const removed = stale.length;
  ui.notifications.info(`ME Shields | Removed ${removed} legacy world item(s). Items now live in the ME Shields & Armor and ME Ammo Powers compendiums.`);
  console.log(`ME Shields | Sync complete — ${removed} legacy items removed.`);
}

// ── DEBUG UTILITY ─────────────────────────────────────────────────────────────

function debugShields(actor) {
  actor ??= canvas.tokens.controlled[0]?.actor ?? game.combat?.combatant?.actor;
  if (!actor) { console.warn('ME Shields | debug(): no actor selected'); return; }

  console.group(`ME Shields | Debug — ${actor.name}`);
  console.log('tempHP:', actor.system.attributes.hp.temp);

  const shield = getShieldEffect(actor);
  if (shield) {
    console.log('Shield:', shield.name, `| max=${shield.getFlag(MODULE_ID,'shieldMax')} regen=${shield.getFlag(MODULE_ID,'shieldRegen')}`);
  } else {
    console.warn('No shield effect found.');
  }

  const barrier = getBioticBarrier(actor);
  if (barrier) {
    console.log('Barrier:', barrier.name, `| max=${barrier.getFlag(MODULE_ID,'barrierMax')} current=${barrier.getFlag(MODULE_ID,'barrierCurrent')}`);
  }

  const armorFrame = getArmorFrame(actor);
  if (armorFrame) {
    console.log('Armor Frame:', armorFrame.name, `| max=${armorFrame.getFlag(MODULE_ID,'armorMax')} current=${armorFrame.getFlag(MODULE_ID,'armorCurrent')}`);
  }

  const hpMod = getShieldHpMod(actor);
  if (hpMod) console.log('HP Mod:', hpMod.name, `| bonus=${hpMod.getFlag(MODULE_ID,'shieldHpBonus')}`);

  const regenMod = getRegenMod(actor);
  if (regenMod) console.log('Regen Mod:', regenMod.name, `| mult=${regenMod.getFlag(MODULE_ID,'regenMult')}`);

  const ammoEffect = actor.itemTypes?.effect?.find(isAmmoEffect);
  if (ammoEffect) console.log('Ammo:', ammoEffect.name, `| type=${ammoEffect.getFlag(MODULE_ID,'ammoType')}`);

  console.log('Take Cover:', hasTakeCover(actor));
  console.groupEnd();
}

// Removes any stuck "Load X Rounds" feat items from all world actors.
// Call once after sync() to clean up old classfeature/bonus feats.
async function cleanAmmoFeats() {
  if (!game.user.isGM) return ui.notifications.warn('ME Shields | Only the GM can run cleanAmmoFeats.');
  let removed = 0;
  for (const actor of game.actors.contents) {
    const stuck = actor.items.filter(i => i.type === 'feat' && i.flags?.[MODULE_ID]?.ammoType != null);
    for (const item of stuck) {
      await item.delete();
      removed++;
    }
  }
  ui.notifications.info(`ME Shields | Removed ${removed} stuck ammo feat(s) from world actors.`);
  console.log(`ME Shields | cleanAmmoFeats removed ${removed} item(s).`);
}

// ── PUBLIC API ────────────────────────────────────────────────────────────────

globalThis.MassEffectShields = {
  sync:             () => syncEffects(game.modules.get(MODULE_ID)?.version ?? '?'),
  migrate:          migrateActorItems,
  debug:            debugShields,
  refreshTokenBars: refreshMETokenBars,
  cleanAmmoFeats,
  /** Reset every world actor's shield items to the compendium and refill them: resetShields({ tokens: true }) for unlinked tokens too. */
  resetShields,
  /** The actor's kinetic shield maximum (0 without a shield), as damage routing counts it. */
  shieldMax: (actor) => {
    const shield = getShieldEffect(actor);
    if (!shield) return 0;
    return (shield.getFlag(MODULE_ID, 'shieldMax') ?? 0) + (getShieldHpMod(actor)?.getFlag(MODULE_ID, 'shieldHpBonus') ?? 0);
  },
};
})(); // end IIFE
