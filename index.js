/**
 * Quick Lore — SillyTavern Extension
 *
 * Adds a 1-tap "Quick Lore" button right inside SillyTavern's chat bar Options (☰)
 * menu AND Extensions (✨) menu so you can attach/swap Character ({{char}}),
 * Persona ({{user}}), Chat, and Global lorebooks, toggle entries, see live
 * firing badges, and quick-edit lore mid-RP.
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

const CLOSE_SVG =
  '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round">' +
  '<path d="M18 6 6 18M6 6l12 12"/>' +
  '</svg>';

const REFRESH_SVG =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M21 12a9 9 0 1 1-2.64-6.36"/>' +
  '<path d="M21 3v6h-6"/>' +
  '</svg>';

// Supported auto-closing Markdown pairs (opening -> closing)
const AUTO_CLOSE_PAIRS = [
  ['***', '***'], // Bold + Italic
  ['**', '**'],   // Bold
  ['~~', '~~'],   // Strikethrough
  ['``', '``'],   // Double Backtick
  ['*', '*'],     // Italic / Emphasis
  ['_', '_'],     // Underline / Italic
  ['`', '`'],     // Inline Code
  ['"', '"'],     // Double Quotes
  ["'", "'"],     // Single Quotes
  ['(', ')'],     // Parentheses
  ['[', ']'],     // Brackets
  ['{', '}'],     // Curly Braces
];

const MARKDOWN_CHEAT_SHEET =
  'Auto-close pairs: **bold** · *italic* · ***bold+italic*** · ~~strike~~ · `code` · "quotes" · \'quotes\' · ( ) · [ ] · { }';

/**
 * Automatically closes paired Markdown/delimiters when typing inside Quick Lore fields.
 * - If text is selected, wraps the selection instead of duplicating closing characters.
 * - If the user types the closing character right before an already auto-inserted closer,
 *   steps over it instead of doubling it.
 */
function handleAutoCloseInput(e) {
  const target = e.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
  if (!target.closest?.('#ql_st_overlay')) return;
  if (e.inputType && e.inputType.startsWith('delete')) return;

  const val = target.value;
  const selStart = target.selectionStart ?? val.length;
  const selEnd = target.selectionEnd ?? selStart;
  if (selStart !== selEnd) return; // Selection wrapping is handled on keydown

  // Step over an existing closing pair if the user typed the closing token directly
  for (const [, closeTok] of AUTO_CLOSE_PAIRS) {
    const typedEnd = val.slice(Math.max(0, selStart - closeTok.length), selStart);
    const aheadEnd = val.slice(selStart, selStart + closeTok.length);
    if (typedEnd === closeTok && aheadEnd === closeTok) {
      target.value = val.slice(0, selStart) + val.slice(selStart + closeTok.length);
      target.setSelectionRange(selStart, selStart);
      return;
    }
  }

  // Match longest opening delimiter first (e.g. *** before ** before *)
  for (const [openTok, closeTok] of AUTO_CLOSE_PAIRS) {
    if (selStart < openTok.length) continue;
    const justTyped = val.slice(selStart - openTok.length, selStart);
    if (justTyped !== openTok) continue;

    // Avoid triggering `*` or `_` mid-word or as a bullet list prefix at line start
    if (openTok === '*' || openTok === '_') {
      const charBefore = selStart - openTok.length - 1 >= 0 ? val[selStart - openTok.length - 1] : '';
      if (/[A-Za-z0-9\u0400-\u04FF]/.test(charBefore)) continue;
      if (openTok === '*') {
        const lineStart = val.lastIndexOf('\n', selStart - openTok.length - 1) + 1;
        const prefixBeforeStar = val.slice(lineStart, selStart - openTok.length);
        if (/^\s*$/.test(prefixBeforeStar)) continue;
      }
    }

    const charAfter = val[selStart] || '';
    if (charAfter && !/[\s.,!?;:)\]}\n]/.test(charAfter)) continue;

    target.value = val.slice(0, selStart) + closeTok + val.slice(selStart);
    target.setSelectionRange(selStart, selStart);
    return;
  }
}

/**
 * Wraps highlighted text in a Markdown pair when pressing an opening delimiter key.
 */
function handleWrapSelectionKeydown(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const target = e.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
  if (!target.closest?.('#ql_st_overlay')) return;

  const start = target.selectionStart ?? 0;
  const end = target.selectionEnd ?? start;
  if (start === end) return;

  const directMap = {
    '*': ['*', '*'],
    '_': ['_', '_'],
    '`': ['`', '`'],
    '"': ['"', '"'],
    "'": ["'", "'"],
    '(': ['(', ')'],
    '[': ['[', ']'],
    '{': ['{', '}'],
  };
  const pair = directMap[e.key];
  if (!pair) return;

  e.preventDefault();
  const val = target.value;
  const selected = val.slice(start, end);
  target.value = val.slice(0, start) + pair[0] + selected + pair[1] + val.slice(end);
  target.setSelectionRange(start + pair[0].length, end + pair[0].length);
  target.dispatchEvent(new Event('input', { bubbles: true }));
}

// ---------- State ----------
let isOpen = false;
let activePane = 'active'; // 'active' | 'entries' | 'books'
let selectedBook = '';
let entriesCache = new Map(); // bookName -> raw WorldInfo object ({ entries: { ... } })
let expandedUid = '';
let confirmDelUid = '';
let showNewEntry = false;
let entrySearch = '';
let bookSearch = '';
let busy = false;
let errMsg = '';
let okMsg = '';

let overlayEl = null;
let bodyEl = null;
let firePillEl = null;

// ---------- SillyTavern Helpers ----------
function getCtx() {
  return SillyTavern.getContext();
}

function getAllBookNames() {
  return Array.isArray(world_names) ? [...world_names].filter(Boolean).sort((a, b) => a.localeCompare(b)) : [];
}

function getActiveChar() {
  const ctx = getCtx();
  if (ctx.characterId === undefined || ctx.characterId === null) return null;
  const ch = ctx.characters?.[ctx.characterId];
  return ch ? { idx: ctx.characterId, char: ch } : null;
}

function getCharPrimaryBook(ch) {
  return String(ch?.data?.extensions?.world || '').trim();
}

function getCharExtraBooks(ch) {
  if (!ch?.avatar || !Array.isArray(world_info?.charLore)) return [];
  const rec = world_info.charLore.find((x) => x?.name === ch.avatar);
  return Array.isArray(rec?.extraBooks) ? [...new Set(rec.extraBooks.filter(Boolean))] : [];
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
  // Keep ST's native UI synced if open
  const domSel = document.getElementById('character_world');
  if (domSel && 'value' in domSel) domSel.value = next;
}

function toggleCharExtraBook(bookName) {
  const info = getActiveChar();
  if (!info) throw new Error('Open a character chat first.');
  const ctx = getCtx();
  if (!Array.isArray(world_info.charLore)) world_info.charLore = [];
  let rec = world_info.charLore.find((x) => x?.name === info.char.avatar);
  if (!rec) {
    rec = { name: info.char.avatar, extraBooks: [] };
    world_info.charLore.push(rec);
  }
  if (!Array.isArray(rec.extraBooks)) rec.extraBooks = [];

  if (rec.extraBooks.includes(bookName)) {
    rec.extraBooks = rec.extraBooks.filter((b) => b !== bookName);
  } else {
    rec.extraBooks.push(bookName);
  }
  if (!rec.extraBooks.length) {
    world_info.charLore = world_info.charLore.filter((x) => x?.name !== info.char.avatar);
  }
  ctx.saveSettingsDebounced?.();
}

async function toggleCharAnyBook(bookName) {
  const info = getActiveChar();
  if (!info) throw new Error('Open a character chat first.');
  const primary = getCharPrimaryBook(info.char);
  const extras = getCharExtraBooks(info.char);

  if (primary === bookName) {
    // Detach primary (promote first extra if any)
    if (extras.length > 0) {
      const [promoted, ...rest] = extras;
      await setCharPrimaryBook(promoted);
      const rec = world_info.charLore?.find((x) => x?.name === info.char.avatar);
      if (rec) rec.extraBooks = rest;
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
  const avatarId = String(user_avatar || power_user?.default_persona || '').trim();
  if (!avatarId) return null;
  const rawPersona = power_user?.personas?.[avatarId];
  const fallbackName = String(ctx.name1 || '').trim();
  const name =
    (rawPersona && rawPersona !== '{{user}}' ? rawPersona : '') ||
    (fallbackName && fallbackName !== '{{user}}' ? fallbackName : '') ||
    avatarId.replace(/\.[^.]+$/, '') ||
    'Persona';
  const descObj = power_user?.persona_descriptions?.[avatarId];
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
  power_user.persona_descriptions = power_user.persona_descriptions || {};
  const existing = power_user.persona_descriptions[p.avatarId] || {
    description: '',
    position: 0,
    depth: 2,
    role: 0,
    lorebook: '',
  };
  existing.lorebook = String(bookName || '').trim();
  power_user.persona_descriptions[p.avatarId] = existing;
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
  return Array.isArray(selected_world_info) ? [...new Set(selected_world_info.filter(Boolean))] : [];
}

function toggleGlobalBook(bookName) {
  const ctx = getCtx();
  if (!Array.isArray(selected_world_info)) return;
  const idx = selected_world_info.indexOf(bookName);
  if (idx >= 0) selected_world_info.splice(idx, 1);
  else selected_world_info.push(bookName);

  // Sync ST's native #world_info multi-select if mounted
  const sel = document.getElementById('world_info');
  if (sel && sel.options) {
    for (const opt of sel.options) {
      opt.selected = selected_world_info.includes(opt.text) || selected_world_info.includes(opt.value);
    }
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  ctx.saveSettingsDebounced?.();
}

/**
 * Estimate which entries in a loaded book are currently firing against recent chat text.
 */
function getFiringUidsForBook(rawBookData) {
  const firing = new Set();
  if (!rawBookData?.entries) return firing;
  const ctx = getCtx();
  const recentText = (Array.isArray(ctx.chat) ? ctx.chat.slice(-10) : [])
    .map((m) => String(m?.mes || ''))
    .join('\n')
    .toLowerCase();

  for (const e of Object.values(rawBookData.entries)) {
    if (!e || e.disable) continue;
    if (e.constant) {
      firing.add(String(e.uid));
      continue;
    }
    const keys = Array.isArray(e.key) ? e.key : [];
    const hit = keys.some((k) => {
      const clean = String(k || '').trim().toLowerCase();
      return clean && recentText.includes(clean);
    });
    if (hit) firing.add(String(e.uid));
  }
  return firing;
}

function getAttachedBookSet() {
  const ch = getActiveChar()?.char;
  const pe = getActivePersonaInfo();
  const chatB = getChatBook();
  return new Set([
    ...(ch ? getCharAllBooks(ch) : []),
    ...(pe?.book ? [pe.book] : []),
    ...(chatB ? [chatB] : []),
    ...getGlobalBooks(),
  ]);
}

function pickDefaultBook() {
  const all = getAllBookNames();
  if (selectedBook && all.includes(selectedBook)) return selectedBook;
  const ch = getActiveChar()?.char;
  const pe = getActivePersonaInfo();
  const first =
    (ch && getCharAllBooks(ch)[0]) ||
    pe?.book ||
    getChatBook() ||
    getGlobalBooks()[0] ||
    all[0] ||
    '';
  selectedBook = first;
  return first;
}

async function ensureBookLoaded(bookName, force = false) {
  if (!bookName) return null;
  if (!force && entriesCache.has(bookName)) return entriesCache.get(bookName);
  try {
    const data = await loadWorldInfo(bookName);
    if (data && typeof data === 'object') {
      entriesCache.set(bookName, data);
      errMsg = '';
      return data;
    }
  } catch (err) {
    errMsg = err?.message || `Failed to load "${bookName}"`;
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
  }, 2200);
}

// ---------- Rendering ----------
function syncTopMeta() {
  if (!overlayEl) return;
  overlayEl.querySelectorAll('[data-ql-pane]').forEach((b) => {
    b.classList.toggle('on', b.dataset.qlPane === activePane);
  });

  // Update firing badge for currently selected or attached loaded books
  let firingCount = 0;
  const attached = getAttachedBookSet();
  for (const name of attached) {
    const raw = entriesCache.get(name);
    if (raw) firingCount += getFiringUidsForBook(raw).size;
  }
  if (firePillEl) {
    if (firingCount > 0) {
      firePillEl.textContent = `⚡ ${firingCount} firing`;
      firePillEl.style.display = 'inline-block';
    } else {
      firePillEl.style.display = 'none';
    }
  }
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
    <!-- Character Lorebooks -->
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
          ${chBooks.length
            ? chBooks.map((b) => `
                <span class="ql-book-pill">
                  <button type="button" class="ql-pill-open" data-ql-open="${esc(b)}" title="View entries">📖 ${esc(b)}${b === charPrimary ? ' ★' : ''}</button>
                  <button type="button" class="ql-pill-x" data-ql-char="${esc(b)}" title="Detach">×</button>
                </span>
              `).join('')
            : `<span class="ql-muted">No lorebooks attached to ${esc(ch.name)}.</span>`}
        </div>
        ${charUnattached.length ? `
          <select class="ql-select" id="ql_st_add_char">
            <option value="">+ Attach lorebook to ${esc(ch.name)}…</option>
            ${charUnattached.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join('')}
          </select>` : ''}
      ` : ''}
    </div>

    <!-- Active Persona Lorebook -->
    <div class="ql-card">
      <div class="ql-card-head">
        <div class="ql-who">
          ${personaAv}
          <div style="min-width:0;">
            <div class="ql-kicker" style="color:#f9a8d4 !important;">Persona Lore</div>
            <div class="ql-title">${pe ? esc(pe.name) : 'No active persona'}</div>
          </div>
        </div>
        ${pe?.book ? `<button type="button" class="ql-btn" data-ql-open="${esc(pe.book)}" style="padding:4px 9px !important;font-size:11px !important;">Entries →</button>` : ''}
      </div>
      ${pe ? `
        <select class="ql-select" id="ql_st_persona_book">
          <option value="" ${!pe.book ? 'selected' : ''}>— None attached —</option>
          ${books.map((b) => `<option value="${esc(b)}" ${pe.book === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}
        </select>
      ` : `<span class="ql-muted">Select a Persona in SillyTavern to attach a persona lorebook.</span>`}
    </div>

    <!-- This Chat Lorebook -->
    ${hasChat ? `
      <div class="ql-card">
        <div class="ql-card-head">
          <div class="ql-kicker" style="color:#c4b5fd !important;">This Chat Only</div>
          ${chatBook ? `<button type="button" class="ql-btn" data-ql-open="${esc(chatBook)}" style="padding:4px 9px !important;font-size:11px !important;">Entries →</button>` : ''}
        </div>
        <select class="ql-select" id="ql_st_chat_book">
          <option value="" ${!chatBook ? 'selected' : ''}>— None attached —</option>
          ${books.map((b) => `<option value="${esc(b)}" ${chatBook === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}
        </select>
      </div>` : ''}

    <!-- Global Lorebooks -->
    <div class="ql-card">
      <div class="ql-card-head">
        <div class="ql-kicker" style="color:#86efac !important;">Global Lorebooks</div>
      </div>
      <div class="ql-chips">
        ${globalBooks.length
          ? globalBooks.map((b) => `
              <span class="ql-book-pill global">
                <button type="button" class="ql-pill-open" data-ql-open="${esc(b)}">🌐 ${esc(b)}</button>
                <button type="button" class="ql-pill-x" data-ql-global="${esc(b)}" title="Disable globally">×</button>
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
  if (!books.length) return `<div class="ql-card"><span class="ql-muted">No World Info / Lorebooks found.</span></div>`;

  const book = pickDefaultBook();
  const raw = entriesCache.get(book);
  const attachedSet = getAttachedBookSet();
  const firingSet = raw ? getFiringUidsForBook(raw) : new Set();

  const entriesList = raw?.entries
    ? Object.values(raw.entries)
        .filter((e) => e && e.uid !== undefined)
        .sort((a, b) => (Number(a.order) || 100) - (Number(b.order) || 100) || String(a.comment || '').localeCompare(String(b.comment || '')))
    : null;

  const q = entrySearch.trim().toLowerCase();
  const filtered = (entriesList || []).filter((e) => {
    if (!q) return true;
    const keys = Array.isArray(e.key) ? e.key.join(' ') : '';
    return (
      String(e.comment || '').toLowerCase().includes(q) ||
      keys.toLowerCase().includes(q) ||
      String(e.content || '').toLowerCase().includes(q)
    );
  });
    const newForm = showNewEntry
    ? `
      <div class="ql-card" style="border-color:rgba(56,189,248,0.4) !important;">
        <div class="ql-kicker">New Entry in ${esc(book)}</div>
        <div class="ql-muted" style="font-size:10.5px;">${esc(MARKDOWN_CHEAT_SHEET)}</div>
        <input type="text" class="ql-input" id="ql_new_comment" placeholder="Title / label" />
        <input type="text" class="ql-input" id="ql_new_keys" placeholder="Keywords comma-separated (e.g. sword, dojo)" />
        <textarea class="ql-textarea" id="ql_new_content" placeholder="Lore text to inject when triggered…"></textarea>
        <div class="ql-row" style="justify-content:space-between;">
          <label style="display:flex;align-items:center;gap:6px;font-size:11.5px;color:rgba(255,255,255,0.8);cursor:pointer;">
            <input type="checkbox" id="ql_new_const" /> 📌 Always Active (Constant)
          </label>
          <div class="ql-row">
            <button type="button" class="ql-btn" data-ql-act="toggleNew">Cancel</button>
            <button type="button" class="ql-btn primary" data-ql-act="createEntry" ${busy ? 'disabled' : ''}>Save</button>
          </div>
        </div>
      </div>
    `
    : '';

  const listHtml = !entriesList
    ? `<div class="ql-card"><span class="ql-muted">Loading entries…</span></div>`
    : filtered.length
      ? filtered.map((e) => {
          const uid = String(e.uid);
          const keys = Array.isArray(e.key) ? e.key.filter(Boolean) : [];
          const isFiring = firingSet.has(uid);
          const isOpenEdit = expandedUid === uid;
          const isConfirmDel = confirmDelUid === uid;
          return `
            <div class="ql-entry${e.disable ? ' off' : ''}${isFiring ? ' firing' : ''}">
              <div class="ql-entry-head">
                <button type="button" class="ql-entry-title-btn" data-ql-expand="${esc(uid)}">
                  <span class="ql-entry-name">
                    <span>${esc(e.comment || `Entry #${uid}`)}</span>
                    ${isFiring ? `<span class="ql-tag fire">⚡ Firing</span>` : ''}
                    ${e.constant ? `<span class="ql-tag const">📌 Constant</span>` : ''}
                  </span>
                  <span class="ql-entry-keys">${keys.length ? esc(keys.join(', ')) : (e.constant ? 'Always injected' : 'No keywords')}</span>
                </button>
                <button type="button" class="ql-mini-icon${e.constant ? ' on' : ''}" data-ql-const="${esc(uid)}" title="Toggle Constant">📌</button>
                <button type="button" class="ql-sw${!e.disable ? ' on' : ''}" data-ql-en="${esc(uid)}" title="Enable / Disable" aria-label="Enable entry"></button>
              </div>
              ${isOpenEdit ? `
                <div style="display:flex;flex-direction:column;gap:7px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.08);">
                  <div class="ql-muted" style="font-size:10.5px;">${esc(MARKDOWN_CHEAT_SHEET)}</div>
                  <input type="text" class="ql-input" id="ql_ed_comment" value="${esc(e.comment || '')}" placeholder="Entry title" />
                  <input type="text" class="ql-input" id="ql_ed_keys" value="${esc(keys.join(', '))}" placeholder="Keywords (comma-separated)" />
                  <textarea class="ql-textarea" id="ql_ed_content">${esc(e.content || '')}</textarea>
                  <div class="ql-row" style="justify-content:space-between;">
                    <button type="button" class="ql-btn danger" data-ql-del="${esc(uid)}">${isConfirmDel ? 'Confirm Delete?' : 'Delete'}</button>
                    <div class="ql-row">
                      <button type="button" class="ql-btn" data-ql-expand="${esc(uid)}">Close</button>
                      <button type="button" class="ql-btn primary" data-ql-save="${esc(uid)}" ${busy ? 'disabled' : ''}>Save</button>
                    </div>
                  </div>
                </div>` : ''}
            </div>
          `;
        }).join('')
      : `<div class="ql-card"><span class="ql-muted">${q ? 'No entries match your search.' : 'No entries in this lorebook yet. Tap + New to add one!'}</span></div>`;

  return `
    <div class="ql-row">
      <select class="ql-select" id="ql_st_book_picker" style="flex:1;">
        ${books.map((b) => `<option value="${esc(b)}" ${b === book ? 'selected' : ''}>${attachedSet.has(b) ? '★ ' : ''}${esc(b)}</option>`).join('')}
      </select>
      <button type="button" class="ql-btn primary" data-ql-act="toggleNew">${showNewEntry ? '×' : '+ New'}</button>
    </div>
    <input type="text" class="ql-input" id="ql_entry_search" value="${esc(entrySearch)}" placeholder="Filter entries by title, keyword, or text…" />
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
    <input type="text" class="ql-input" id="ql_book_search" value="${esc(bookSearch)}" placeholder="Search all ${books.length} lorebooks…" />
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
                <button type="button" class="ql-btn" data-ql-open="${esc(b)}" style="padding:4px 9px !important;font-size:11px !important;">Entries</button>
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
      : `<div class="ql-card"><span class="ql-muted">No matching lorebooks found.</span></div>`}
  `;
}

function renderBody(preserveScroll = true) {
  if (!bodyEl) return;
  syncTopMeta();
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

async function openSheet() {
  ensureOverlay();
  isOpen = true;
  errMsg = '';
  confirmDelUid = '';
  overlayEl.classList.add('open');
  renderBody(false);

  // Preload attached books in background so the ⚡ firing badge updates live
  const attached = [...getAttachedBookSet()];
  await Promise.all(attached.slice(0, 6).map((b) => ensureBookLoaded(b, false)));
  if (activePane === 'entries') {
    const bid = pickDefaultBook();
    if (bid) await ensureBookLoaded(bid, false);
  }
  if (isOpen) renderBody(true);
}

function closeSheet() {
  isOpen = false;
  overlayEl?.classList.remove('open');
}

// ---------- DOM Mounting (Overlay + Chat Bar Menus) ----------
function ensureOverlay() {
  if (overlayEl && document.body.contains(overlayEl)) return;
  document.getElementById('ql_st_overlay')?.remove();

  overlayEl = document.createElement('div');
  overlayEl.id = 'ql_st_overlay';
  overlayEl.innerHTML = `
    <div class="ql-sheet">
      <div class="ql-top">
        <div class="ql-brand">
          <i class="ql-dot"></i>
          <h2>Quick Lore</h2>
          <span class="ql-fire-pill" id="ql_st_fire" style="display:none;">⚡ 0 firing</span>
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

      <div class="ql-body" id="ql_st_body"></div>
    </div>
  `;
  document.body.appendChild(overlayEl);

  firePillEl = overlayEl.querySelector('#ql_st_fire');
  bodyEl = overlayEl.querySelector('#ql_st_body');

  overlayEl.addEventListener('click', (e) => {
    if (e.target === overlayEl) closeSheet();
  });

  overlayEl.addEventListener('click', async (e) => {
    const t = e.target;
    if (!(t instanceof HTMLElement)) return;

    const paneBtn = t.closest('[data-ql-pane]');
    if (paneBtn) {
      activePane = paneBtn.dataset.qlPane;
      errMsg = '';
      confirmDelUid = '';
      renderBody(false);
      if (activePane === 'entries') {
        const b = pickDefaultBook();
        if (b) {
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
      expandedUid = '';
      showNewEntry = false;
      renderBody(false);
      await ensureBookLoaded(selectedBook, false);
      renderBody(true);
      return;
    }

    const charBtn = t.closest('[data-ql-char]');
    if (charBtn) {
      try {
        await toggleCharAnyBook(charBtn.dataset.qlChar);
        renderBody(true);
      } catch (err) { errMsg = err?.message || String(err); renderBody(true); }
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
      try {
        toggleGlobalBook(globalBtn.dataset.qlGlobal);
        renderBody(true);
      } catch (err) { errMsg = err?.message || String(err); renderBody(true); }
      return;
    }

    const expandBtn = t.closest('[data-ql-expand]');
    if (expandBtn) {
      const uid = expandBtn.dataset.qlExpand;
      expandedUid = expandedUid === uid ? '' : uid;
      confirmDelUid = '';
      renderBody(true);
      return;
    }

    const enBtn = t.closest('[data-ql-en]');
    if (enBtn) {
      const uid = enBtn.dataset.qlEn;
      const raw = entriesCache.get(selectedBook);
      const entry = raw?.entries?.[uid];
      if (!entry) return;
      entry.disable = !entry.disable;
      renderBody(true);
      try {
        await saveWorldInfo(selectedBook, raw, true);
      } catch (err) { errMsg = err?.message || String(err); renderBody(true); }
      return;
    }

    const constBtn = t.closest('[data-ql-const]');
    if (constBtn) {
      const uid = constBtn.dataset.qlConst;
      const raw = entriesCache.get(selectedBook);
      const entry = raw?.entries?.[uid];
      if (!entry) return;
      entry.constant = !entry.constant;
      renderBody(true);
      try {
        await saveWorldInfo(selectedBook, raw, true);
      } catch (err) { errMsg = err?.message || String(err); renderBody(true); }
      return;
    }

    const saveBtn = t.closest('[data-ql-save]');
    if (saveBtn && !busy) {
      const uid = saveBtn.dataset.qlSave;
      const raw = entriesCache.get(selectedBook);
      const entry = raw?.entries?.[uid];
      if (!entry) return;
      entry.comment = (bodyEl.querySelector('#ql_ed_comment')?.value || '').trim();
      entry.key = (bodyEl.querySelector('#ql_ed_keys')?.value || '').split(',').map((s) => s.trim()).filter(Boolean);
      entry.content = bodyEl.querySelector('#ql_ed_content')?.value || '';
      busy = true;
      renderBody(true);
      try {
        await saveWorldInfo(selectedBook, raw, true);
        expandedUid = '';
        flashOk('Entry saved.');
      } catch (err) { errMsg = err?.message || String(err); }
      finally { busy = false; renderBody(true); }
      return;
    }

    const delBtn = t.closest('[data-ql-del]');
    if (delBtn) {
      const uid = delBtn.dataset.qlDel;
      if (confirmDelUid !== uid) {
        confirmDelUid = uid;
        renderBody(true);
        return;
      }
      const raw = entriesCache.get(selectedBook);
      if (raw?.entries?.[uid]) {
        delete raw.entries[uid];
        confirmDelUid = '';
        expandedUid = '';
        try {
          await saveWorldInfo(selectedBook, raw, true);
          flashOk('Entry deleted.');
        } catch (err) { errMsg = err?.message || String(err); renderBody(true); }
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
      if (activePane === 'entries' && selectedBook) await ensureBookLoaded(selectedBook, true);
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
        let entry = null;
        if (typeof createWorldInfoEntry === 'function') {
          entry = createWorldInfoEntry(book, raw);
        }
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
        flashOk('New entry added.');
      } catch (err) { errMsg = err?.message || String(err); }
      finally { busy = false; renderBody(true); }
    }
  });

  overlayEl.addEventListener('change', async (e) => {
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
      expandedUid = '';
      showNewEntry = false;
      renderBody(false);
      await ensureBookLoaded(selectedBook, false);
      renderBody(true);
    }
  });
    overlayEl.addEventListener('input', (e) => {
    handleAutoCloseInput(e);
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
  // 1. Add to SillyTavern's Chat Options (☰) menu right next to Author's Note / Chat Lore
  const optionsMenu = document.querySelector('#options .options-content');
  if (optionsMenu && !document.getElementById('ql_st_opt_btn')) {
    const item = document.createElement('a');
    item.id = 'ql_st_opt_btn';
    item.innerHTML = `<i class="fa-lg fa-solid fa-book-open"></i><span>Quick Lore</span>`;
    item.addEventListener('click', () => {
      document.getElementById('options')?.style && (document.getElementById('options').style.display = 'none');
      void openSheet();
    });
    optionsMenu.appendChild(item);
  }

  // 2. Add to SillyTavern's Chat Extensions (✨ magic wand) menu
  const extMenu = document.getElementById('extensionsMenu');
  if (extMenu && !document.getElementById('ql_st_ext_btn')) {
    const item = document.createElement('div');
    item.id = 'ql_st_ext_btn';
    item.className = 'list-group-item flex-container flexGap5 interactable';
    item.tabIndex = 0;
    item.innerHTML = `<i class="fa-solid fa-book-open extensionsMenuExtensionButton"></i><span>Quick Lore</span>`;
    item.addEventListener('click', () => {
      void openSheet();
    });
    extMenu.appendChild(item);
  }
}
  // ---------- Boot ----------
function init() {
  mountChatBarButtons();
  ensureOverlay();

  document.addEventListener('keydown', handleWrapSelectionKeydown, true);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) closeSheet();
  });

  const ctx = getCtx();
  ctx.eventSource?.on?.(ctx.event_types?.CHAT_CHANGED, () => {
    selectedBook = '';
    expandedUid = '';
    if (isOpen) void openSheet();
  });
  ctx.eventSource?.on?.(ctx.event_types?.WORLDINFO_UPDATED, () => {
    entriesCache.clear();
    if (isOpen) void openSheet();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => setTimeout(init, 250));
} else {
  setTimeout(init, 250);
          }
