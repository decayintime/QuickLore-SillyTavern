/**
 * Quick Lore — SillyTavern Extension (v1.2.0)
 *
 * - Completely removes the Shadow DOM host on close (`hostEl.remove()`) so it can NEVER freeze the screen
 * - Fixes Character extra lorebook detection (matches SillyTavern's extensionless `charLore` name)
 * - Fixes Active Persona detection (reads live `powerUserSettings`, chat-locked persona, selected DOM avatar, and `name1` match)
 * - Quick-jump chips in the Entries tab for your active Char / Persona / Chat / Global lorebooks
 */

import {
  world_names,
  selected_world_info,
  world_info,
  loadWorldInfo,
  saveWorldInfo,
  createWorldInfoEntry,
  METADATA_KEY,
} from '../../../world-info.js';
import { power_user } from '../../../power-user.js';
import { user_avatar } from '../../../personas.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] || c));

const stripExt = (s) => String(s || '').replace(/\.[^/.]+$/, '');

const CLOSE_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round">' +
  '<path d="M18 6 6 18M6 6l12 12"/>' +
  '</svg>';

const REFRESH_SVG =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M21 12a9 9 0 1 1-2.64-6.36"/>' +
  '<path d="M21 3v6h-6"/>' +
  '</svg>';

const SHADOW_CSS = `
:host {
  font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
  color: #f3f4f6;
}
*, *::before, *::after {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}
.ql-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(5, 6, 11, 0.72);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 14px;
}
.ql-sheet {
  width: 100%;
  max-width: 420px;
  max-height: 85dvh;
  display: flex;
  flex-direction: column;
  border-radius: 18px;
  background: #12131b;
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 20px 56px rgba(0, 0, 0, 0.75);
  overflow: hidden;
}
@media (max-width: 600px) {
  .ql-backdrop {
    align-items: flex-end;
    padding: 0;
  }
  .ql-sheet {
    max-width: 100%;
    max-height: 86dvh;
    border-radius: 18px 18px 0 0;
    border-left: 0;
    border-right: 0;
    border-bottom: 0;
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }
}

/* Header */
.ql-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 13px 15px 10px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  flex: none;
}
.ql-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.ql-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: linear-gradient(135deg, #38bdf8, #818cf8);
  flex: none;
}
.ql-brand h2 {
  font-size: 15px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: #fff;
}
.ql-top-btns {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}
.ql-icon-btn {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: #1c1e2a;
  color: #e5e7eb;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.ql-icon-btn:hover { background: #262938; }

/* Segmented Tabs */
.ql-tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  margin: 10px 14px 0;
  padding: 3px;
  border-radius: 10px;
  background: #1a1c27;
  border: 1px solid rgba(255, 255, 255, 0.08);
  flex: none;
}
.ql-tab {
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: rgba(255, 255, 255, 0.56);
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  padding: 6px 4px;
  cursor: pointer;
}
.ql-tab.on {
  background: #282c3f;
  color: #fff;
}

/* Body */
.ql-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  -webkit-overflow-scrolling: touch;
}

/* Cards */
.ql-card {
  background: #181a24;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 12px;
  padding: 11px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ql-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.ql-who {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  flex: 1;
}
.ql-av {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  object-fit: cover;
  object-position: center 15%;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: #232635;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  flex: none;
}
.ql-kicker {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: #7dd3fc;
}
.ql-kicker.pink { color: #f9a8d4; }
.ql-kicker.violet { color: #c4b5fd; }
.ql-kicker.green { color: #86efac; }
.ql-title {
  font-size: 13px;
  font-weight: 600;
  color: #fff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ql-muted {
  font-size: 11.5px;
  color: rgba(255, 255, 255, 0.5);
  line-height: 1.35;
}

/* Chips */
.ql-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.ql-book-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 7px 4px 10px;
  border-radius: 999px;
  background: #172a3a;
  border: 1px solid rgba(56, 189, 248, 0.36);
  color: #e0f2fe;
  font-size: 11.5px;
  font-weight: 600;
  max-width: 100%;
}
.ql-book-pill.global {
  background: #152b22;
  border-color: rgba(74, 222, 128, 0.36);
  color: #dcfce7;
}
.ql-pill-open {
  background: transparent;
  border: 0;
  color: inherit;
  font: inherit;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ql-pill-x {
  width: 17px;
  height: 17px;
  border-radius: 50%;
  border: 0;
  background: rgba(255, 255, 255, 0.14);
  color: inherit;
  font-size: 11px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex: none;
}

/* Quick-Jump Pills in Entries */
.ql-jump {
  padding: 4px 9px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: #1d2030;
  color: rgba(255, 255, 255, 0.78);
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ql-jump.on {
  background: #18324a;
  border-color: #38bdf8;
  color: #e0f2fe;
}

/* Controls */
.ql-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ql-select, .ql-input, .ql-textarea {
  width: 100%;
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: #0e0f15;
  color: #f3f4f6;
  font-family: inherit;
  font-size: 12.5px;
  outline: none;
}
.ql-select:focus, .ql-input:focus, .ql-textarea:focus {
  border-color: rgba(56, 189, 248, 0.55);
}
.ql-select option {
  background: #12131b;
  color: #f3f4f6;
}
.ql-textarea {
  resize: vertical;
  min-height: 76px;
  line-height: 1.45;
}
.ql-btn {
  padding: 6px 11px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: #232635;
  color: #fff;
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  flex: none;
}
.ql-btn.primary {
  background: linear-gradient(135deg, #38bdf8, #818cf8);
  border-color: transparent;
  color: #0b0d14;
  font-weight: 700;
}
.ql-btn.danger {
  background: #351920;
  border-color: rgba(239, 68, 68, 0.45);
  color: #fca5a5;
}
.ql-btn:disabled { opacity: 0.45; cursor: default; }

/* Entries */
.ql-entry {
  background: #181a24;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 11px;
  padding: 9px 11px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.ql-entry.off { opacity: 0.5; }
.ql-entry.firing {
  border-color: rgba(74, 222, 128, 0.45);
  background: #15221e;
}
.ql-entry-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.ql-entry-title-btn {
  flex: 1;
  min-width: 0;
  text-align: left;
  background: transparent;
  border: 0;
  color: #fff;
  font-family: inherit;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ql-entry-name {
  font-size: 12.5px;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.ql-entry-keys {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.48);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ql-tag {
  font-size: 9.5px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
}
.ql-tag.fire { background: rgba(34, 197, 94, 0.2); color: #86efac; }
.ql-tag.const { background: rgba(234, 179, 8, 0.2); color: #fde047; }

.ql-sw {
  width: 34px;
  height: 20px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: #0e0f15;
  position: relative;
  cursor: pointer;
  flex: none;
}
.ql-sw::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.5);
  transition: transform 0.15s ease, background 0.15s ease;
}
.ql-sw.on {
  background: #0284c7;
  border-color: #38bdf8;
}
.ql-sw.on::after {
  transform: translateX(14px);
  background: #fff;
}
.ql-mini-icon {
  padding: 4px 6px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: #202332;
  color: rgba(255, 255, 255, 0.68);
  font-size: 11px;
  cursor: pointer;
  flex: none;
}
.ql-mini-icon.on {
  background: #362e16;
  border-color: rgba(250, 204, 21, 0.5);
  color: #fde047;
}

/* All Books */
.ql-book-row {
  background: #181a24;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 11px;
  padding: 10px 11px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.ql-scope-btn {
  padding: 4px 9px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: #202332;
  color: rgba(255, 255, 255, 0.65);
  font-family: inherit;
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
}
.ql-scope-btn.on-char { background: #163047; border-color: rgba(56, 189, 248, 0.55); color: #bae6fd; }
.ql-scope-btn.on-persona { background: #381a2c; border-color: rgba(244, 114, 182, 0.55); color: #fbcfe8; }
.ql-scope-btn.on-chat { background: #292047; border-color: rgba(167, 139, 250, 0.55); color: #ddd6fe; }
.ql-scope-btn.on-global { background: #143326; border-color: rgba(74, 222, 128, 0.55); color: #bbf7d0; }

.ql-err {
  padding: 8px 10px;
  border-radius: 9px;
  background: #351920;
  border: 1px solid rgba(239, 68, 68, 0.45);
  color: #fca5a5;
  font-size: 11.5px;
}
.ql-ok {
  padding: 7px 10px;
  border-radius: 9px;
  background: #143326;
  border: 1px solid rgba(74, 222, 128, 0.4);
  color: #86efac;
  font-size: 11.5px;
}
`;

// ---------- State ----------
let isOpen = false;
let activePane = 'active';
let selectedBook = '';
let entriesCache = new Map();
let loadingBook = '';
let expandedKey = '';
let confirmDelKey = '';
let showNewEntry = false;
let entrySearch = '';
let bookSearch = '';
let busy = false;
let errMsg = '';
let okMsg = '';

let hostEl = null;
let shadowRoot = null;
let backdropEl = null;
let bodyEl = null;

// ---------- SillyTavern Helpers ----------
function getCtx() {
  return SillyTavern.getContext();
}

function getPU() {
  return getCtx().powerUserSettings || power_user;
}

function getActiveChar() {
  const ctx = getCtx();
  if (ctx.characterId === undefined || ctx.characterId === null) return null;
  const ch = ctx.characters?.[ctx.characterId];
  return ch ? { idx: ctx.characterId, char: ch } : null;
}

function getCharPrimaryBook(ch) {
  const direct = String(
    ch?.data?.extensions?.world ||
      ch?.extensions?.world ||
      ch?.world ||
      '',
  ).trim();
  if (direct) return direct;

  // Fallback to DOM select if character editor has it populated
  const domVal = String(document.getElementById('character_world')?.value || '').trim();
  return domVal;
}

function findCharLoreRecord(ch) {
  if (!ch || !Array.isArray(world_info?.charLore)) return null;
  const avatarRaw = String(ch.avatar || '').trim();
  const avatarBase = stripExt(avatarRaw);
  const nameRaw = String(ch.name || '').trim();
  return (
    world_info.charLore.find(
      (x) =>
        x &&
        (x.name === avatarBase ||
          x.name === avatarRaw ||
          (nameRaw && x.name === nameRaw)),
    ) || null
  );
}

function getCharExtraBooks(ch) {
  const rec = findCharLoreRecord(ch);
  return Array.isArray(rec?.extraBooks) ? [...new Set(rec.extraBooks.filter(Boolean).map(String))] : [];
}

function getCharAllBooks(ch) {
  const out = [];
  const primary = getCharPrimaryBook(ch);
  if (primary) out.push(primary);
  for (const b of getCharExtraBooks(ch)) {
    if (!out.includes(b)) out.push(b);
  }
  return out;
}

async function setCharPrimaryBook(bookName) {
  const info = getActiveChar();
  if (!info) throw new Error('Open a character chat first.');
  const ctx = getCtx();
  const next = String(bookName || '').trim();
  if (typeof ctx.writeExtensionField === 'function') {
    await ctx.writeExtensionField(info.idx, 'world', next);
  } else {
    info.char.data = info.char.data || {};
    info.char.data.extensions = info.char.data.extensions || {};
    info.char.data.extensions.world = next;
  }
  const domSel = document.getElementById('character_world');
  if (domSel && 'value' in domSel) domSel.value = next;
}

function toggleCharExtraBook(bookName) {
  const info = getActiveChar();
  if (!info) throw new Error('Open a character chat first.');
  const ctx = getCtx();
  if (!Array.isArray(world_info.charLore)) world_info.charLore = [];
  const keyName = stripExt(info.char.avatar) || info.char.avatar;
  let rec = findCharLoreRecord(info.char);
  if (!rec) {
    rec = { name: keyName, extraBooks: [] };
    world_info.charLore.push(rec);
  }
  if (!Array.isArray(rec.extraBooks)) rec.extraBooks = [];

  if (rec.extraBooks.includes(bookName)) {
    rec.extraBooks = rec.extraBooks.filter((b) => b !== bookName);
  } else {
    rec.extraBooks.push(bookName);
  }
  if (!rec.extraBooks.length) {
    world_info.charLore = world_info.charLore.filter((x) => x !== rec);
  }
  ctx.saveSettingsDebounced?.();
}

async function toggleCharAnyBook(bookName) {
  const info = getActiveChar();
  if (!info) throw new Error('Open a character chat first.');
  const primary = getCharPrimaryBook(info.char);
  const extras = getCharExtraBooks(info.char);

  if (primary === bookName) {
    if (extras.length > 0) {
      const [promoted, ...rest] = extras;
      await setCharPrimaryBook(promoted);
      const rec = findCharLoreRecord(info.char);
      if (rec) {
        rec.extraBooks = rest;
        if (!rest.length) world_info.charLore = world_info.charLore.filter((x) => x !== rec);
      }
      getCtx().saveSettingsDebounced?.();
    } else {
      await setCharPrimaryBook('');
    }
  } else if (extras.includes(bookName)) {
    toggleCharExtraBook(bookName);
  } else if (!primary) {
    await setCharPrimaryBook(bookName);
  } else {
    toggleCharExtraBook(bookName);
  }
}

function getActivePersonaInfo() {
  const ctx = getCtx();
  const pu = getPU();
  const personasMap = pu?.personas || {};
  const descsMap = pu?.persona_descriptions || {};

  // Check all places SillyTavern can store the currently active persona avatar ID
  const domSelected =
    document.querySelector('#user_avatar_block .avatar-container.selected')?.getAttribute('data-avatar-id') ||
    document.querySelector('#user_avatar_block .avatar-container[is-selected="true"]')?.getAttribute('data-avatar-id') ||
    '';

  const candidates = [
    ctx.chatMetadata?.persona,
    domSelected,
    user_avatar,
    pu?.default_persona,
  ]
    .map((x) => String(x || '').trim())
    .filter(Boolean);

  // Also match by active user name (ctx.name1) in case a custom switcher changed personas
  const currentUserName = String(ctx.name1 || '').trim();
  if (currentUserName && currentUserName !== '{{user}}') {
    for (const [avKey, pName] of Object.entries(personasMap)) {
      if (String(pName || '').trim().toLowerCase() === currentUserName.toLowerCase()) {
        candidates.unshift(avKey);
        break;
      }
    }
  }

  const avatarId = candidates.find((id) => id in personasMap || id in descsMap) || candidates[0] || '';
  if (!avatarId) return null;

  const rawPersona = personasMap[avatarId];
  const name =
    (rawPersona && rawPersona !== '{{user}}' ? String(rawPersona).trim() : '') ||
    (currentUserName && currentUserName !== '{{user}}' ? currentUserName : '') ||
    stripExt(avatarId) ||
    'Persona';

  const descObj = descsMap[avatarId] || descsMap[stripExt(avatarId)];
  const book = String(descObj?.lorebook || '').trim();

  return {
    avatarId,
    name,
    avatarUrl: `/User Avatars/${encodeURIComponent(avatarId)}`,
    book,
  };
}

function setPersonaBook(bookName) {
  const p = getActivePersonaInfo();
  if (!p) throw new Error('No active persona found.');
  const ctx = getCtx();
  const pu = getPU();
  pu.persona_descriptions = pu.persona_descriptions || {};
  const existing = pu.persona_descriptions[p.avatarId] || {
    description: '',
    position: 0,
    depth: 2,
    role: 0,
    lorebook: '',
  };
  existing.lorebook = String(bookName || '').trim();
  pu.persona_descriptions[p.avatarId] = existing;
  ctx.saveSettingsDebounced?.();
}

function getChatBook() {
  const ctx = getCtx();
  const key = METADATA_KEY || 'world_info';
  return String(ctx.chatMetadata?.[key] || '').trim();
}

async function setChatBook(bookName) {
  const ctx = getCtx();
  if (!ctx.chatId && !ctx.chat?.length) throw new Error('Open a chat first.');
  const key = METADATA_KEY || 'world_info';
  const next = String(bookName || '').trim();
  if (next) ctx.chatMetadata[key] = next;
  else delete ctx.chatMetadata[key];
  await ctx.saveMetadata?.();
}

function getGlobalBooks() {
  return Array.isArray(selected_world_info) ? [...new Set(selected_world_info.filter(Boolean).map(String))] : [];
}

function toggleGlobalBook(bookName) {
  const ctx = getCtx();
  if (!Array.isArray(selected_world_info)) return;
  const idx = selected_world_info.indexOf(bookName);
  if (idx >= 0) selected_world_info.splice(idx, 1);
  else selected_world_info.push(bookName);

  const sel = document.getElementById('world_info');
  if (sel && sel.options) {
    for (const opt of sel.options) {
      opt.selected = selected_world_info.includes(opt.text) || selected_world_info.includes(opt.value);
    }
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  ctx.saveSettingsDebounced?.();
}

function getAllBookNames() {
  const set = new Set();
  if (Array.isArray(world_names)) {
    for (const n of world_names) if (n) set.add(String(n));
  }
  for (const selId of ['world_info', 'character_world']) {
    const domSel = document.getElementById(selId);
    if (domSel && domSel.options) {
      for (const opt of domSel.options) {
        const txt = String(opt.text || '').trim();
        if (txt && txt !== '--- None ---' && !txt.startsWith('—')) set.add(txt);
      }
    }
  }
  const ch = getActiveChar()?.char;
  if (ch) for (const b of getCharAllBooks(ch)) set.add(b);
  const pe = getActivePersonaInfo();
  if (pe?.book) set.add(pe.book);
  const chatB = getChatBook();
  if (chatB) set.add(chatB);
  for (const g of getGlobalBooks()) set.add(g);
  return [...set].sort((a, b) => a.localeCompare(b));
}

function normalizeEntriesObject(rawData) {
  if (!rawData || typeof rawData !== 'object') return { entries: {} };
  if (Array.isArray(rawData.entries)) {
    const obj = {};
    rawData.entries.forEach((e, i) => {
      if (e && typeof e === 'object') obj[String(e.uid ?? i)] = e;
    });
    rawData.entries = obj;
  } else if (!rawData.entries || typeof rawData.entries !== 'object') {
    rawData.entries = {};
  }
  return rawData;
}

function getFiringKeysForBook(rawBookData) {
  const firing = new Set();
  if (!rawBookData?.entries || typeof rawBookData.entries !== 'object') return firing;
  const ctx = getCtx();
  const recentText = (Array.isArray(ctx.chat) ? ctx.chat.slice(-10) : [])
    .map((m) => String(m?.mes || ''))
    .join('\n')
    .toLowerCase();

  for (const [entryKey, e] of Object.entries(rawBookData.entries)) {
    if (!e || typeof e !== 'object' || e.disable) continue;
    if (e.constant) {
      firing.add(String(entryKey));
      continue;
    }
    const keys = Array.isArray(e.key) ? e.key : typeof e.key === 'string' ? e.key.split(',') : [];
    const hit = keys.some((k) => {
      const clean = String(k || '').trim().toLowerCase();
      return clean && recentText.includes(clean);
    });
    if (hit) firing.add(String(entryKey));
  }
  return firing;
}

function getAttachedQuickList() {
  const out = [];
  const seen = new Set();
  const add = (book, icon) => {
    if (!book || seen.has(book)) return;
    seen.add(book);
    out.push({ book, icon });
  };
  const ch = getActiveChar()?.char;
  if (ch) for (const b of getCharAllBooks(ch)) add(b, '👤');
  const pe = getActivePersonaInfo();
  if (pe?.book) add(pe.book, '🎭');
  const chatB = getChatBook();
  if (chatB) add(chatB, '💬');
  for (const g of getGlobalBooks()) add(g, '🌐');
  return out;
}

function pickDefaultBook() {
  const all = getAllBookNames();
  if (selectedBook && all.includes(selectedBook)) return selectedBook;
  const quick = getAttachedQuickList();
  selectedBook = quick[0]?.book || all[0] || '';
  return selectedBook;
}

async function ensureBookLoaded(bookName, force = false) {
  if (!bookName) return null;
  if (!force && entriesCache.has(bookName)) return entriesCache.get(bookName);

  loadingBook = bookName;
  errMsg = '';
  if (isOpen && activePane === 'entries') renderBody(true);

  let data = null;
  try {
    if (typeof loadWorldInfo === 'function') {
      data = await loadWorldInfo(bookName);
    }
  } catch (err) {
    console.warn('[Quick Lore] loadWorldInfo fallback:', err);
  }

  if (!data || typeof data !== 'object') {
    try {
      const ctx = getCtx();
      const res = await fetch('/api/worldinfo/get', {
        method: 'POST',
        headers: ctx.getRequestHeaders(),
        body: JSON.stringify({ name: bookName }),
      });
      if (res.ok) data = await res.json();
      else throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      errMsg = `Could not load "${bookName}": ${err?.message || err}`;
    }
  }

  loadingBook = '';
  if (data && typeof data === 'object') {
    const normalized = normalizeEntriesObject(data);
    entriesCache.set(bookName, normalized);
    errMsg = '';
    return normalized;
  }
  return null;
}

function flashOk(msg) {
  okMsg = msg;
  renderBody(true);
  setTimeout(() => {
    if (okMsg === msg) {
      okMsg = '';
      renderBody(true);
    }
  }, 2000);
}

// ---------- Rendering ----------
function syncTabs() {
  if (!shadowRoot) return;
  shadowRoot.querySelectorAll('[data-ql-pane]').forEach((b) => {
    b.classList.toggle('on', b.dataset.qlPane === activePane);
  });
}

function renderActivePane() {
  const books = getAllBookNames();
  const charInfo = getActiveChar();
  const ch = charInfo?.char || null;
  const charBooks = ch ? getCharAllBooks(ch) : [];
  const charPrimary = ch ? getCharPrimaryBook(ch) : '';
  const charUnattached = books.filter((b) => !charBooks.includes(b));

  const pe = getActivePersonaInfo();
  const chatBook = getChatBook();
  const hasChat = Boolean(getCtx().chatId || getCtx().chat?.length);
  const globalBooks = getGlobalBooks();
  const globalUnattached = books.filter((b) => !globalBooks.includes(b));

  const charAv = ch?.avatar
    ? `<img class="ql-av" src="/characters/${encodeURIComponent(ch.avatar)}" alt="" />`
    : `<div class="ql-av">👤</div>`;

  const personaAv = pe?.avatarUrl
    ? `<img class="ql-av" src="${pe.avatarUrl}" alt="" onerror="this.style.display='none'" />`
    : `<div class="ql-av">🎭</div>`;

  return `
    <div class="ql-card">
      <div class="ql-card-head">
        <div class="ql-who">
          ${charAv}
          <div style="min-width:0;">
            <div class="ql-kicker">Character Lore</div>
            <div class="ql-title">${ch ? esc(ch.name) : 'Open a character chat'}</div>
          </div>
        </div>
      </div>
      ${ch ? `
        <div class="ql-chips">
          ${charBooks.length
            ? charBooks.map((b) => `
                <span class="ql-book-pill">
                  <button type="button" class="ql-pill-open" data-ql-open="${esc(b)}">📖 ${esc(b)}${b === charPrimary ? ' ★' : ''}</button>
                  <button type="button" class="ql-pill-x" data-ql-char="${esc(b)}" title="Detach">×</button>
                </span>
              `).join('')
            : `<span class="ql-muted">No lorebooks attached.</span>`}
        </div>
        ${charUnattached.length ? `
          <select class="ql-select" id="ql_st_add_char">
            <option value="">+ Attach lorebook…</option>
            ${charUnattached.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join('')}
          </select>` : ''}
      ` : ''}
    </div>

    <div class="ql-card">
      <div class="ql-card-head">
        <div class="ql-who">
          ${personaAv}
          <div style="min-width:0;">
            <div class="ql-kicker pink">Persona Lore</div>
            <div class="ql-title">${pe ? esc(pe.name) : 'No active persona'}</div>
          </div>
        </div>
        ${pe?.book ? `<button type="button" class="ql-btn" data-ql-open="${esc(pe.book)}">Entries</button>` : ''}
      </div>
      ${pe ? `
        <select class="ql-select" id="ql_st_persona_book">
          <option value="" ${!pe.book ? 'selected' : ''}>— None attached —</option>
          ${books.map((b) => `<option value="${esc(b)}" ${pe.book === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}
        </select>
      ` : `<span class="ql-muted">Select a Persona to attach a persona lorebook.</span>`}
    </div>

    ${hasChat ? `
      <div class="ql-card">
        <div class="ql-card-head">
          <div class="ql-kicker violet">This Chat Only</div>
          ${chatBook ? `<button type="button" class="ql-btn" data-ql-open="${esc(chatBook)}">Entries</button>` : ''}
        </div>
        <select class="ql-select" id="ql_st_chat_book">
          <option value="" ${!chatBook ? 'selected' : ''}>— None attached —</option>
          ${books.map((b) => `<option value="${esc(b)}" ${chatBook === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}
        </select>
      </div>` : ''}

    <div class="ql-card">
      <div class="ql-card-head">
        <div class="ql-kicker green">Global Lorebooks</div>
      </div>
      <div class="ql-chips">
        ${globalBooks.length
          ? globalBooks.map((b) => `
              <span class="ql-book-pill global">
                <button type="button" class="ql-pill-open" data-ql-open="${esc(b)}">🌐 ${esc(b)}</button>
                <button type="button" class="ql-pill-x" data-ql-global="${esc(b)}" title="Disable">×</button>
              </span>
            `).join('')
          : `<span class="ql-muted">No global lorebooks active.</span>`}
      </div>
      ${globalUnattached.length ? `
        <select class="ql-select" id="ql_st_add_global">
          <option value="">+ Activate global lorebook…</option>
          ${globalUnattached.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join('')}
        </select>` : ''}
    </div>
  `;
}

function renderEntriesPane() {
  const books = getAllBookNames();
  if (!books.length) return `<div class="ql-card"><span class="ql-muted">No Lorebooks found in SillyTavern.</span></div>`;

  const book = pickDefaultBook();
  const raw = entriesCache.get(book);
  const quickList = getAttachedQuickList();
  const attachedSet = new Set(quickList.map((x) => x.book));
  const firingSet = raw ? getFiringKeysForBook(raw) : new Set();

  const entriesList = raw?.entries
    ? Object.entries(raw.entries)
        .filter(([, e]) => e && typeof e === 'object')
        .map(([entryKey, e]) => ({ entryKey: String(entryKey), entry: e }))
        .sort(
          (a, b) =>
            (Number(a.entry.order) || 100) - (Number(b.entry.order) || 100) ||
            String(a.entry.comment || '').localeCompare(String(b.entry.comment || '')),
        )
    : null;

  const q = entrySearch.trim().toLowerCase();
  const filtered = (entriesList || []).filter(({ entry: e }) => {
    if (!q) return true;
    const keys = Array.isArray(e.key) ? e.key.join(' ') : String(e.key || '');
    return (
      String(e.comment || '').toLowerCase().includes(q) ||
      keys.toLowerCase().includes(q) ||
      String(e.content || '').toLowerCase().includes(q)
    );
  });

  const quickBar = quickList.length > 1
    ? `<div class="ql-chips">${quickList.map((x) => `
        <button type="button" class="ql-jump${x.book === book ? ' on' : ''}" data-ql-open="${esc(x.book)}">${x.icon} ${esc(x.book)}</button>
      `).join('')}</div>`
    : '';

  const newForm = showNewEntry
    ? `
      <div class="ql-card" style="border-color:rgba(56,189,248,0.4);">
        <div class="ql-kicker">New Entry in ${esc(book)}</div>
        <input type="text" class="ql-input" id="ql_new_comment" placeholder="Title / label" />
        <input type="text" class="ql-input" id="ql_new_keys" placeholder="Keywords (comma-separated)" />
        <textarea class="ql-textarea" id="ql_new_content" placeholder="Lore text…"></textarea>
        <div class="ql-row" style="justify-content:space-between;">
          <label style="display:flex;align-items:center;gap:6px;font-size:11.5px;color:rgba(255,255,255,0.8);cursor:pointer;">
            <input type="checkbox" id="ql_new_const" /> 📌 Constant
          </label>
          <div class="ql-row">
            <button type="button" class="ql-btn" data-ql-act="toggleNew">Cancel</button>
            <button type="button" class="ql-btn primary" data-ql-act="createEntry" ${busy ? 'disabled' : ''}>Save</button>
          </div>
        </div>
      </div>
    `
    : '';

  let listHtml = '';
  if (loadingBook === book || (!raw && !errMsg)) {
    listHtml = `<div class="ql-card"><span class="ql-muted">Loading entries for "${esc(book)}"…</span></div>`;
  } else if (!raw) {
    listHtml = `<div class="ql-card"><div class="ql-row" style="justify-content:space-between;"><span class="ql-muted">Could not load entries.</span><button type="button" class="ql-btn" data-ql-act="refresh">Retry</button></div></div>`;
  } else if (filtered.length) {
    listHtml = filtered
      .map(({ entryKey, entry: e }) => {
        const keys = Array.isArray(e.key)
          ? e.key.filter(Boolean)
          : typeof e.key === 'string'
            ? e.key.split(',').map((s) => s.trim()).filter(Boolean)
            : [];
        const title = String(e.comment || '').trim() || keys[0] || `Entry #${entryKey}`;
        const isFiring = firingSet.has(entryKey);
        const isOpenEdit = expandedKey === entryKey;
        const isConfirmDel = confirmDelKey === entryKey;
        return `
          <div class="ql-entry${e.disable ? ' off' : ''}${isFiring ? ' firing' : ''}">
            <div class="ql-entry-head">
              <button type="button" class="ql-entry-title-btn" data-ql-expand="${esc(entryKey)}">
                <span class="ql-entry-name">
                  <span>${esc(title)}</span>
                  ${isFiring ? `<span class="ql-tag fire">⚡ Firing</span>` : ''}
                  ${e.constant ? `<span class="ql-tag const">📌</span>` : ''}
                </span>
                <span class="ql-entry-keys">${keys.length ? esc(keys.join(', ')) : (e.constant ? 'Always injected' : 'No keywords')}</span>
              </button>
              <button type="button" class="ql-mini-icon${e.constant ? ' on' : ''}" data-ql-const="${esc(entryKey)}" title="Toggle Constant">📌</button>
              <button type="button" class="ql-sw${!e.disable ? ' on' : ''}" data-ql-en="${esc(entryKey)}" title="Enable / Disable" aria-label="Enable entry"></button>
            </div>
            ${isOpenEdit ? `
              <div style="display:flex;flex-direction:column;gap:7px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.08);">
                <input type="text" class="ql-input" id="ql_ed_comment" value="${esc(e.comment || '')}" placeholder="Entry title" />
                <input type="text" class="ql-input" id="ql_ed_keys" value="${esc(keys.join(', '))}" placeholder="Keywords (comma-separated)" />
                <textarea class="ql-textarea" id="ql_ed_content">${esc(e.content || '')}</textarea>
                <div class="ql-row" style="justify-content:space-between;">
                  <button type="button" class="ql-btn danger" data-ql-del="${esc(entryKey)}">${isConfirmDel ? 'Confirm?' : 'Delete'}</button>
                  <div class="ql-row">
                    <button type="button" class="ql-btn" data-ql-expand="${esc(entryKey)}">Close</button>
                    <button type="button" class="ql-btn primary" data-ql-save="${esc(entryKey)}" ${busy ? 'disabled' : ''}>Save</button>
                  </div>
                </div>
              </div>` : ''}
          </div>
        `;
      })
      .join('');
  } else {
    listHtml = `<div class="ql-card"><span class="ql-muted">${q ? 'No matching entries.' : `"${esc(book)}" has 0 entries. Tap + New to add one!`}</span></div>`;
  }

  return `
    ${quickBar}
    <div class="ql-row">
      <select class="ql-select" id="ql_st_book_picker" style="flex:1;">
        ${books.map((b) => `<option value="${esc(b)}" ${b === book ? 'selected' : ''}>${attachedSet.has(b) ? '★ ' : ''}${esc(b)}</option>`).join('')}
      </select>
      <button type="button" class="ql-btn primary" data-ql-act="toggleNew">${showNewEntry ? '×' : '+ New'}</button>
    </div>
    <input type="text" class="ql-input" id="ql_entry_search" value="${esc(entrySearch)}" placeholder="Filter ${entriesList ? entriesList.length : ''} entries…" />
    ${newForm}
    ${listHtml}
  `;
}

function renderBooksPane() {
  const books = getAllBookNames();
  const q = bookSearch.trim().toLowerCase();
  const filtered = books.filter((b) => !q || b.toLowerCase().includes(q));
  const ch = getActiveChar()?.char || null;
  const charBooks = ch ? getCharAllBooks(ch) : [];
  const pe = getActivePersonaInfo();
  const chatBook = getChatBook();
  const hasChat = Boolean(getCtx().chatId || getCtx().chat?.length);
  const globalBooks = getGlobalBooks();

  return `
    <input type="text" class="ql-input" id="ql_book_search" value="${esc(bookSearch)}" placeholder="Search ${books.length} lorebooks…" />
    ${filtered.length
      ? filtered.map((b) => {
          const onChar = charBooks.includes(b);
          const onPersona = Boolean(pe && pe.book === b);
          const onChat = chatBook === b;
          const onGlobal = globalBooks.includes(b);
          return `
            <div class="ql-book-row">
              <div class="ql-card-head">
                <div class="ql-title">${esc(b)}</div>
                <button type="button" class="ql-btn" data-ql-open="${esc(b)}">Entries</button>
              </div>
              <div class="ql-chips">
                ${ch ? `<button type="button" class="ql-scope-btn${onChar ? ' on-char' : ''}" data-ql-char="${esc(b)}">${onChar ? '✓ ' : '+ '}Char</button>` : ''}
                ${pe ? `<button type="button" class="ql-scope-btn${onPersona ? ' on-persona' : ''}" data-ql-persona="${esc(b)}">${onPersona ? '✓ ' : '+ '}Persona</button>` : ''}
                ${hasChat ? `<button type="button" class="ql-scope-btn${onChat ? ' on-chat' : ''}" data-ql-chat="${esc(b)}">${onChat ? '✓ ' : '+ '}Chat</button>` : ''}
                <button type="button" class="ql-scope-btn${onGlobal ? ' on-global' : ''}" data-ql-global="${esc(b)}">${onGlobal ? '✓ ' : '+ '}Global</button>
              </div>
            </div>
          `;
        }).join('')
      : `<div class="ql-card"><span class="ql-muted">No matching lorebooks.</span></div>`}
  `;
}

function renderBody(preserveScroll = true) {
  if (!bodyEl) return;
  syncTabs();
  const prevScroll = preserveScroll ? bodyEl.scrollTop : 0;
  const banners = [
    errMsg ? `<div class="ql-err">${esc(errMsg)}</div>` : '',
    okMsg ? `<div class="ql-ok">${esc(okMsg)}</div>` : '',
  ].join('');

  const html =
    activePane === 'entries'
      ? renderEntriesPane()
      : activePane === 'books'
        ? renderBooksPane()
        : renderActivePane();

  bodyEl.innerHTML = banners + html;
  bodyEl.scrollTop = prevScroll;
}

function openSheet() {
  // Close SillyTavern's chat bar popups cleanly
  const opt = document.getElementById('options');
  if (opt) opt.style.display = 'none';
  const ext = document.getElementById('extensionsMenu');
  if (ext) ext.style.display = 'none';

  mountOverlay();
  isOpen = true;
  errMsg = '';
  confirmDelKey = '';
  renderBody(false);

  if (activePane === 'entries') {
    const bid = pickDefaultBook();
    if (bid && !entriesCache.has(bid)) {
      void ensureBookLoaded(bid, false).then(() => { if (isOpen) renderBody(true); });
    }
  }
}

function closeSheet() {
  isOpen = false;
  // Completely detach the Shadow DOM host from the document so it can NEVER block taps or freeze the screen
  if (hostEl) {
    hostEl.remove();
    hostEl = null;
    shadowRoot = null;
    backdropEl = null;
    bodyEl = null;
  }
  document.getElementById('ql_st_host')?.remove();
}

// ---------- Shadow DOM Mounting ----------
function mountOverlay() {
  document.getElementById('ql_st_host')?.remove();

  hostEl = document.createElement('div');
  hostEl.id = 'ql_st_host';
  hostEl.style.cssText = 'position:fixed;inset:0;z-index:2147483647;';
  document.body.appendChild(hostEl);

  shadowRoot = hostEl.attachShadow({ mode: 'open' });
  shadowRoot.innerHTML = `
    <style>${SHADOW_CSS}</style>
    <div class="ql-backdrop" id="ql_backdrop">
      <div class="ql-sheet">
        <div class="ql-top">
          <div class="ql-brand">
            <i class="ql-dot"></i>
            <h2>Quick Lore</h2>
          </div>
          <div class="ql-top-btns">
            <button type="button" class="ql-icon-btn" data-ql-act="refresh" title="Refresh">${REFRESH_SVG}</button>
            <button type="button" class="ql-icon-btn" data-ql-act="close" title="Close">${CLOSE_SVG}</button>
          </div>
        </div>

        <div class="ql-tabs">
          <button type="button" class="ql-tab on" data-ql-pane="active">Attached</button>
          <button type="button" class="ql-tab" data-ql-pane="entries">Entries</button>
          <button type="button" class="ql-tab" data-ql-pane="books">All Books</button>
        </div>

        <div class="ql-body" id="ql_body"></div>
      </div>
    </div>
  `;

  backdropEl = shadowRoot.getElementById('ql_backdrop');
  bodyEl = shadowRoot.getElementById('ql_body');

  backdropEl.addEventListener('click', async (e) => {
    if (e.target === backdropEl) {
      closeSheet();
      return;
    }
    const t = e.target;
    if (!(t instanceof Element)) return;

    const paneBtn = t.closest('[data-ql-pane]');
    if (paneBtn) {
      activePane = paneBtn.dataset.qlPane;
      errMsg = '';
      confirmDelKey = '';
      renderBody(false);
      if (activePane === 'entries') {
        const b = pickDefaultBook();
        if (b && !entriesCache.has(b)) {
          await ensureBookLoaded(b, false);
          renderBody(true);
        }
      }
      return;
    }

    const openBtn = t.closest('[data-ql-open]');
    if (openBtn) {
      selectedBook = openBtn.dataset.qlOpen;
      activePane = 'entries';
      expandedKey = '';
      showNewEntry = false;
      errMsg = '';
      renderBody(false);
      if (!entriesCache.has(selectedBook)) {
        await ensureBookLoaded(selectedBook, false);
        renderBody(true);
      }
      return;
    }

    const charBtn = t.closest('[data-ql-char]');
    if (charBtn) {
      try { await toggleCharAnyBook(charBtn.dataset.qlChar); renderBody(true); }
      catch (err) { errMsg = err?.message || String(err); renderBody(true); }
      return;
    }

    const personaBtn = t.closest('[data-ql-persona]');
    if (personaBtn) {
      try {
        const pe = getActivePersonaInfo();
        const b = personaBtn.dataset.qlPersona;
        setPersonaBook(pe?.book === b ? '' : b);
        renderBody(true);
      } catch (err) { errMsg = err?.message || String(err); renderBody(true); }
      return;
    }

    const chatBtn = t.closest('[data-ql-chat]');
    if (chatBtn) {
      try {
        const b = chatBtn.dataset.qlChat;
        await setChatBook(getChatBook() === b ? '' : b);
        renderBody(true);
      } catch (err) { errMsg = err?.message || String(err); renderBody(true); }
      return;
    }

    const globalBtn = t.closest('[data-ql-global]');
    if (globalBtn) {
      try { toggleGlobalBook(globalBtn.dataset.qlGlobal); renderBody(true); }
      catch (err) { errMsg = err?.message || String(err); renderBody(true); }
      return;
    }

    const expandBtn = t.closest('[data-ql-expand]');
    if (expandBtn) {
      const k = expandBtn.dataset.qlExpand;
      expandedKey = expandedKey === k ? '' : k;
      confirmDelKey = '';
      renderBody(true);
      return;
    }

    const enBtn = t.closest('[data-ql-en]');
    if (enBtn) {
      const k = enBtn.dataset.qlEn;
      const raw = entriesCache.get(selectedBook);
      const entry = raw?.entries?.[k];
      if (!entry) return;
      entry.disable = !entry.disable;
      renderBody(true);
      try { await saveWorldInfo(selectedBook, raw, true); }
      catch (err) { errMsg = err?.message || String(err); renderBody(true); }
      return;
    }

    const constBtn = t.closest('[data-ql-const]');
    if (constBtn) {
      const k = constBtn.dataset.qlConst;
      const raw = entriesCache.get(selectedBook);
      const entry = raw?.entries?.[k];
      if (!entry) return;
      entry.constant = !entry.constant;
      renderBody(true);
      try { await saveWorldInfo(selectedBook, raw, true); }
      catch (err) { errMsg = err?.message || String(err); renderBody(true); }
      return;
    }

    const saveBtn = t.closest('[data-ql-save]');
    if (saveBtn && !busy) {
      const k = saveBtn.dataset.qlSave;
      const raw = entriesCache.get(selectedBook);
      const entry = raw?.entries?.[k];
      if (!entry) return;
      entry.comment = (bodyEl.querySelector('#ql_ed_comment')?.value || '').trim();
      entry.key = (bodyEl.querySelector('#ql_ed_keys')?.value || '').split(',').map((s) => s.trim()).filter(Boolean);
      entry.content = bodyEl.querySelector('#ql_ed_content')?.value || '';
      busy = true;
      renderBody(true);
      try {
        await saveWorldInfo(selectedBook, raw, true);
        expandedKey = '';
        flashOk('Saved.');
      } catch (err) { errMsg = err?.message || String(err); }
      finally { busy = false; renderBody(true); }
      return;
    }

    const delBtn = t.closest('[data-ql-del]');
    if (delBtn) {
      const k = delBtn.dataset.qlDel;
      if (confirmDelKey !== k) { confirmDelKey = k; renderBody(true); return; }
      const raw = entriesCache.get(selectedBook);
      if (raw?.entries?.[k]) {
        delete raw.entries[k];
        confirmDelKey = '';
        expandedKey = '';
        try { await saveWorldInfo(selectedBook, raw, true); flashOk('Deleted.'); }
        catch (err) { errMsg = err?.message || String(err); renderBody(true); }
      }
      return;
    }

    const actBtn = t.closest('[data-ql-act]');
    if (!actBtn) return;
    const act = actBtn.dataset.qlAct;

    if (act === 'close') {
      closeSheet();
    } else if (act === 'refresh') {
      entriesCache.clear();
      if (activePane === 'entries') {
        const b = pickDefaultBook();
        if (b) await ensureBookLoaded(b, true);
      }
      renderBody(true);
    } else if (act === 'toggleNew') {
      showNewEntry = !showNewEntry;
      renderBody(true);
    } else if (act === 'createEntry' && !busy) {
      const book = pickDefaultBook();
      const raw = await ensureBookLoaded(book, false);
      if (!raw) return;
      const comment = (bodyEl.querySelector('#ql_new_comment')?.value || '').trim() || 'New Entry';
      const keys = (bodyEl.querySelector('#ql_new_keys')?.value || '').split(',').map((s) => s.trim()).filter(Boolean);
      const content = (bodyEl.querySelector('#ql_new_content')?.value || '').trim();
      const constant = Boolean(bodyEl.querySelector('#ql_new_const')?.checked);
      if (!content) { errMsg = 'Write some lore text first.'; renderBody(true); return; }

      busy = true;
      errMsg = '';
      renderBody(true);
      try {
        let entry = typeof createWorldInfoEntry === 'function' ? createWorldInfoEntry(book, raw) : null;
        if (!entry) {
          raw.entries = raw.entries || {};
          const nextUid = Object.keys(raw.entries).reduce((m, k) => Math.max(m, Number(k) || 0), -1) + 1;
          entry = { uid: nextUid, key: [], keysecondary: [], comment: '', content: '', constant: false, selective: true, order: 100, position: 0, disable: false };
          raw.entries[nextUid] = entry;
        }
        entry.comment = comment;
        entry.key = keys;
        entry.content = content;
        entry.constant = constant;
        entry.disable = false;
        await saveWorldInfo(book, raw, true);
        showNewEntry = false;
        flashOk('Entry added.');
      } catch (err) { errMsg = err?.message || String(err); }
      finally { busy = false; renderBody(true); }
    }
  });

  backdropEl.addEventListener('change', async (e) => {
    const t = e.target;
    if (!(t instanceof HTMLSelectElement)) return;

    if (t.id === 'ql_st_add_char' && t.value) {
      try { await toggleCharAnyBook(t.value); renderBody(true); }
      catch (err) { errMsg = err?.message || String(err); renderBody(true); }
    } else if (t.id === 'ql_st_persona_book') {
      try { setPersonaBook(t.value); renderBody(true); }
      catch (err) { errMsg = err?.message || String(err); renderBody(true); }
    } else if (t.id === 'ql_st_chat_book') {
      try { await setChatBook(t.value); renderBody(true); }
      catch (err) { errMsg = err?.message || String(err); renderBody(true); }
    } else if (t.id === 'ql_st_add_global' && t.value) {
      try { toggleGlobalBook(t.value); renderBody(true); }
      catch (err) { errMsg = err?.message || String(err); renderBody(true); }
    } else if (t.id === 'ql_st_book_picker' && t.value) {
      selectedBook = t.value;
      expandedKey = '';
      showNewEntry = false;
      errMsg = '';
      renderBody(false);
      if (!entriesCache.has(selectedBook)) {
        await ensureBookLoaded(selectedBook, false);
        renderBody(true);
      }
    }
  });

  backdropEl.addEventListener('input', (e) => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement)) return;
    if (t.id === 'ql_entry_search') {
      entrySearch = t.value;
      renderBody(true);
      const next = bodyEl.querySelector('#ql_entry_search');
      if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); }
    } else if (t.id === 'ql_book_search') {
      bookSearch = t.value;
      renderBody(true);
      const next = bodyEl.querySelector('#ql_book_search');
      if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); }
    }
  });
}

function mountChatBarButtons() {
  const optionsMenu = document.querySelector('#options .options-content');
  if (optionsMenu && !document.getElementById('ql_st_opt_btn')) {
    const item = document.createElement('a');
    item.id = 'ql_st_opt_btn';
    item.innerHTML = `<i class="fa-lg fa-solid fa-book-open"></i><span>Quick Lore</span>`;
    item.addEventListener('click', () => openSheet());
    optionsMenu.appendChild(item);
  }

  const extMenu = document.getElementById('extensionsMenu');
  if (extMenu && !document.getElementById('ql_st_ext_btn')) {
    const item = document.createElement('div');
    item.id = 'ql_st_ext_btn';
    item.className = 'list-group-item flex-container flexGap5 interactable';
    item.tabIndex = 0;
    item.innerHTML = `<i class="fa-solid fa-book-open extensionsMenuExtensionButton"></i><span>Quick Lore</span>`;
    item.addEventListener('click', () => openSheet());
    extMenu.appendChild(item);
  }
}

function init() {
  mountChatBarButtons();

  document.addEventListener('click', (e) => {
    const t = e.target;
    if (t instanceof Element && (t.closest('#options_button') || t.closest('#extensionsMenuButton'))) {
      mountChatBarButtons();
    }
  }, true);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) closeSheet();
  });

  const ctx = getCtx();
  ctx.eventSource?.on?.(ctx.event_types?.CHAT_CHANGED, () => {
    selectedBook = '';
    expandedKey = '';
    if (isOpen) renderBody(false);
  });
  ctx.eventSource?.on?.(ctx.event_types?.WORLDINFO_UPDATED, () => {
    entriesCache.clear();
    if (isOpen && activePane === 'entries' && selectedBook) {
      void ensureBookLoaded(selectedBook, true).then(() => { if (isOpen) renderBody(true); });
    } else if (isOpen) {
      renderBody(true);
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => setTimeout(init, 100));
} else {
  setTimeout(init, 100);
      }
