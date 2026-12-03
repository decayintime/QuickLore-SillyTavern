import { characters, this_chid, chat_metadata, saveMetadata, saveSettingsDebounced, getCurrentChatId, eventSource, event_types } from '../../../../script.js';
import { world_names, selected_world_info, METADATA_KEY, charUpdatePrimaryWorld, world_info, loadWorldInfo, saveWorldInfo, reloadEditor, setWIOriginalDataValue } from '../../../world-info.js';
import { user_avatar } from '../../../personas.js';
import { power_user } from '../../../power-user.js';
import { selected_group } from '../../../group-chats.js';
import { Popup, POPUP_TYPE } from '../../../popup.js';
import { getCharaFilename } from '../../../utils.js';

/** Builds a labelled lorebook dropdown. */
function dropdown(label, current, onChange, after) {
    const field = $('<label class="ql-field"></label>').append($('<b></b>').text(label));
    const select = $('<select class="text_pole"></select>').append(new Option('— None —', ''));
    for (const name of world_names) {
        select.append(new Option(name, name));
    }
    select.val(world_names.includes(current) ? current : '');

    let previous = select.val();
    select.on('change', async () => {
        const ok = await onChange(String(select.val()), previous);
        if (ok === false) select.val(previous);
        else {
            previous = select.val();
            after();
        }
    });
    return field.append(select);
}

async function setCharacterBook(name, previous) {
    if (previous && !name) {
        const sure = await Popup.show.confirm('Remove character lorebook?', 'If this lorebook is embedded in the character card, the embedded copy is removed too.');
        if (!sure) return false;
    }
    await charUpdatePrimaryWorld(name);
}

async function setPersonaBook(name) {
    power_user.persona_description_lorebook = name;
    const descriptor = power_user.persona_descriptions?.[user_avatar];
    if (descriptor) descriptor.lorebook = name;
    $('#persona_lore_button').toggleClass('world_set', !!name);
    saveSettingsDebounced();
    await eventSource.emit(event_types.PERSONA_UPDATED, user_avatar);
}

async function setChatBook(name) {
    if (name) chat_metadata[METADATA_KEY] = name;
    else delete chat_metadata[METADATA_KEY];
    $('.chat_lorebook_button').toggleClass('world_set', !!name);
    await saveMetadata();
}

/** Global books go through SillyTavern's own selector so its UI stays in sync. */
function setGlobalBook(name, active) {
    const names = new Set(selected_world_info);
    if (active) names.add(name);
    else names.delete(name);
    const indexes = [...names].map(n => world_names.indexOf(n)).filter(i => i >= 0).map(String);
    $('#world_info').val(indexes).trigger('change');
}

/** Every lorebook attached to the character, persona, chat or globally. */
function activeBooks() {
    const names = [];
    const character = characters[this_chid];
    if (character && !selected_group) {
        const file = getCharaFilename(this_chid);
        names.push(character.data?.extensions?.world);
        names.push(...(world_info.charLore?.find(e => e.name === file)?.extraBooks ?? []));
    }
    names.push(power_user.persona_description_lorebook, chat_metadata[METADATA_KEY], ...selected_world_info);
    return [...new Set(names)].filter(name => world_names.includes(name));
}

/** One collapsible lorebook with an on/off checkbox per entry. Loads when first opened. */
function bookEntries(name) {
    const list = $('<div class="ql-list"></div>');
    const details = $('<details></details>').append($('<summary></summary>').append($('<b></b>').text(name)), list);
    let loaded = false;

    details.on('toggle', async () => {
        if (loaded || !details.prop('open')) return;
        loaded = true;
        const data = await loadWorldInfo(name);
        if (!data?.entries) {
            loaded = false;
            list.text('Could not load this lorebook.');
            return;
        }

        const entries = Object.values(data.entries).sort((a, b) => (a.displayIndex ?? a.uid) - (b.displayIndex ?? b.uid));
        for (const entry of entries) {
            const title = entry.comment || entry.key?.join(', ') || `Entry ${entry.uid}`;
            const box = $('<input type="checkbox">').prop('checked', !entry.disable);
            box.on('change', async () => {
                entry.disable = !box.prop('checked');
                setWIOriginalDataValue(data, entry.uid, 'enabled', !entry.disable);
                await saveWorldInfo(name, data, true);
                reloadEditor(name);
            });
            box.addClass('ql-switch').attr('aria-label', `Toggle ${title}`);

            const keys = entry.constant ? 'Always on' : (entry.key?.join(', ') || 'No keywords');
            const peek = $('<details class="ql-peek"></details>').append(
                $('<summary></summary>').text(title),
                $('<div class="ql-keys"></div>').text(keys),
                $('<div class="ql-content"></div>').text(entry.content || '(empty)'),
            );
            list.append($('<div class="ql-row"></div>').append(peek, box));
        }
        if (!entries.length) list.text('No entries.');
    });

    return details;
}

/** The entries section: one block per active lorebook. */
function entriesSection() {
    const section = $('<div class="ql-entries"></div>');
    const draw = () => {
        const books = activeBooks();
        section.empty().append('<h4>Entries</h4>');
        if (!books.length) section.append('<div>No active lorebooks.</div>');
        section.append(books.map(name => bookEntries(name)[0]));
    };
    draw();
    return { section, draw };
}

async function openQuickLore() {
    const root = $('<div class="quick-lore"><h3>Quick Lore</h3></div>');
    const character = characters[this_chid];
    let entries = null;
    const redraw = () => entries?.draw();

    if (character && !selected_group) {
        root.append(dropdown(`Character: ${character.name}`, character.data?.extensions?.world, setCharacterBook, redraw));
    }

    const persona = power_user.personas?.[user_avatar];
    if (persona) {
        root.append(dropdown(`Persona: ${persona}`, power_user.persona_description_lorebook, setPersonaBook, redraw));
    }

    if (getCurrentChatId()) {
        root.append(dropdown('This chat only', chat_metadata[METADATA_KEY], setChatBook, redraw));
    }

    const list = $('<div class="ql-global"></div>');
    for (const name of world_names) {
        const box = $('<input type="checkbox">').prop('checked', selected_world_info.includes(name));
        box.on('change', () => {
            setGlobalBook(name, box.prop('checked'));
            redraw();
        });
        list.append($('<label></label>').append(box, $('<span></span>').text(name)));
    }
    root.append($('<details></details>').append('<summary><b>Global lorebooks</b></summary>', list));

    entries = entriesSection();
    root.append(entries.section);

    await new Popup(root, POPUP_TYPE.TEXT, '', { okButton: 'Close', allowVerticalScrolling: true }).show();
}

jQuery(() => {
    const button = $('<div id="quick_lore_button" class="fa-solid fa-feather-pointed interactable" title="Quick Lore" tabindex="0" role="button"></div>');
    button.on('click', openQuickLore);
    $('#options_button').after(button);
});
