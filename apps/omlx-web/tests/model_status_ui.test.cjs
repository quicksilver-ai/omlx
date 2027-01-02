// SPDX-License-Identifier: Apache-2.0
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const web = path.join(__dirname, '../omlx_web');
const ui = fs.readFileSync(path.join(web, 'templates/components/ui.html'), 'utf8');
const macro = ui.match(/\{% macro model_status\(model\) -%\}([\s\S]*?)\{%- endmacro %\}/)[1]
    .replaceAll('{{ model }}', 'model');

const TABLE = 'settings.models.table';
const attribute = (html, name) => html.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

// Draws the macro as Alpine does: the states whose x-if holds, with their bound attributes.
function render(model, {touch = false, over = false} = {}) {
    const loads = [];
    const scope = {
        model: {id: 'm', virtual: false, is_loading: false, loaded: false, load_failed: false,
                load_failure_message: null, ...model},
        window: {t: key => key.endsWith('_hint') ? 'select {reload}' : key, matchMedia: () => ({matches: touch})},
        loadModel: id => loads.push(id),
    };
    const evaluate = (code, state = {}) =>
        new Function('scope', 'state', `with (scope) with (state) return (${code});`)(scope, state);
    const state = evaluate(attribute(macro, 'x-data'));
    state.over = over;
    return [...macro.matchAll(/<template x-if="([^"]*)">([\s\S]*?)<\/template>/g)]
        .filter(([, condition]) => evaluate(condition, state))
        .map(([, , html]) => {
            const bound = name => {
                const code = attribute(html, name);
                return code && evaluate(code, state);
            };
            return {
                label: bound('x-text'),
                classes: bound(':class'),
                tip: bound(':data-tip'),
                click: () => { bound('@click'); return loads; },
            };
        });
}

const failed = {load_failed: true, load_failure_message: 'broken weights in shard 2'};

test('a model that failed to load shows a red state with the reason, and can be loaded', () => {
    const states = render(failed);
    assert.equal(states.length, 1);
    const [row] = states;
    assert.equal(row.label, `${TABLE}.status_failed`);
    assert.match(row.classes, /\bbg-red-100 text-red-700\b/);
    assert.equal(row.tip, 'broken weights in shard 2\nselect models.manager.reload');
    assert.deepEqual(row.click(), ['m']);
});

test('the failed state offers Load under the pointer, and stays visible on touch', () => {
    assert.equal(render(failed, {over: true})[0].label, `${TABLE}.status_load`);
    assert.equal(render(failed, {touch: true})[0].label, `${TABLE}.status_failed`);
});

test('a model is in one state at a time', () => {
    for (const [model, label] of [
        [{}, 'status_ready'],
        [{...failed, is_loading: true}, 'status_loading'],
        [{...failed, loaded: true}, 'status_loaded'],
        [{virtual: true, loaded: true}, 'status_loaded'],
    ]) {
        assert.deepEqual(render(model).map(state => state.label), [`${TABLE}.${label}`]);
    }
});

test('every language has the failed state, and its hint names the Reload button', () => {
    const folder = path.join(web, 'i18n');
    for (const file of fs.readdirSync(folder)) {
        const texts = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
        assert.ok(texts[`${TABLE}.status_failed`], file);
        assert.ok(texts[`${TABLE}.status_failed_hint`]?.includes('{reload}'), file);
    }
});
