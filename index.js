import { characters, this_chid, chat_metadata, saveMetadata, saveSettingsDebounced, getCurrentChatId, eventSource, event_types } from '../../../../script.js';
import { world_names, selected_world_info, METADATA_KEY, charUpdatePrimaryWorld } from '../../../world-info.js';
import { user_avatar } from '../../../personas.js';
import { power_user } from '../../../power-user.js';
import { selected_group } from '../../../group-chats.js';
import { Popup, POPUP_TYPE } from '../../../popup.js';

/** Builds a labelled lorebook dropdown. */
function dropdown(label, current, onChange) {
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
        else previous = select.val();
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

async function openQuickLore() {
    const root = $('<div class="quick-lore"><h3>Quick Lore</h3></div>');
    const character = characters[this_chid];

    if (character && !selected_group) {
        root.append(dropdown(`Character: ${character.name}`, character.data?.extensions?.world, setCharacterBook));
    }

    const persona = power_user.personas?.[user_avatar];
    if (persona) {
        root.append(dropdown(`Persona: ${persona}`, power_user.persona_description_lorebook, setPersonaBook));
    }

    if (getCurrentChatId()) {
        root.append(dropdown('This chat only', chat_metadata[METADATA_KEY], setChatBook));
    }

    const list = $('<div class="ql-global"></div>');
    for (const name of world_names) {
        const box = $('<input type="checkbox">').prop('checked', selected_world_info.includes(name));
        box.on('change', () => setGlobalBook(name, box.prop('checked')));
        list.append($('<label></label>').append(box, $('<span></span>').text(name)));
    }
    root.append($('<details></details>').append('<summary><b>Global lorebooks</b></summary>', list));

    await new Popup(root, POPUP_TYPE.TEXT, '', { okButton: 'Close', allowVerticalScrolling: true }).show();
}

jQuery(() => {
    const item = $('<a id="option_quick_lore"><i class="fa-lg fa-solid fa-book-atlas"></i><span>Quick Lore</span></a>');
    item.on('click', () => {
        $('#options').hide();
        openQuickLore();
    });
    $('#options .options-content').append(item);
});
