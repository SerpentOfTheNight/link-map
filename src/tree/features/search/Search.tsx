import { escape } from 'lodash';
import Mousetrap from 'mousetrap';
import type { ChangeEvent, KeyboardEvent } from 'react';
import { useState } from 'react';
import browser from 'webextension-polyfill';

import { getDisplayName, ShortcutMap } from '../shortcuts/config';
import store from '../store';
import { clearHighLightFields } from '../tab-master-tree/plugins/filter';

import './search.less';

const escapeRegex = (str: string) => {
    return `${str}`.replace(/([$()*+.?[\\\]^{|}-])/g, '\\$1');
};

/** The search box takes a regex as before; text that isn't a valid regex is matched literally. */
const buildMatcher = (match: string): RegExp => {
    try {
        return new RegExp(match, 'i');
    } catch {
        return new RegExp(escapeRegex(match), 'i');
    }
};

export const clearFilter = (tree?: Fancytree.Fancytree) => {
    const t = tree ?? store.tree!;
    t.visit((node) => {
        clearHighLightFields(node);
    });
    t.clearFilter();
};

const onSearch = (val: string) => {
    const match: string = val.trim() ?? '';
    if (match.trim() === '') {
        clearFilter();
    } else {
        // built once per search instead of once per node
        const re = buildMatcher(match);
        store.tree!.filterNodes((node) => {
            clearHighLightFields(node);
            if (!node.title && !node.data.alias) {
                return false;
            }
            const title = node.title;
            const alias = node.data.alias;
            const titleMatches = title?.match(re);
            const aliasMatches = alias?.match(re);
            if (!titleMatches && !aliasMatches) {
                return false;
            }
            if (titleMatches) {
                node.data.titleWithHighlight = escape(title).replace(re, (s) => {
                    return `<mark>${s}</mark>`;
                });
            }
            if (aliasMatches) {
                node.data.aliasWithHighlight = escape(alias).replace(re, (s: string) => {
                    return `<mark>${s}</mark>`;
                });
            }
            return true;
        });
    }
};

// Filtering re-renders the whole tree, so wait until typing pauses instead of every keystroke.
const SEARCH_DELAY_MS = 200;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
const scheduleSearch = (val: string) => {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
        searchTimer = undefined;
        onSearch(val);
    }, SEARCH_DELAY_MS);
};
const cancelSearch = () => {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = undefined;
};

let inputRef: HTMLInputElement | null = null;
Mousetrap.bind(ShortcutMap.search.key, (e) => {
    e.preventDefault();
    inputRef!.focus();
});
export const Search = () => {
    const [value, setValue] = useState('');
    const [focus, setFocus] = useState(false);

    const onKeyUp = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e && e.keyCode === $.ui.keyCode.ESCAPE) {
            cancelSearch();
            clearFilter();
            setValue('');
            inputRef!.blur();
        }
    };

    const onChange = (e: ChangeEvent<HTMLInputElement>) => {
        setValue(e.target.value);
        if (e.target.value.trim() === '') {
            // clearing is cheap and should feel instant
            cancelSearch();
            onSearch(e.target.value);
        } else {
            scheduleSearch(e.target.value);
        }
    };

    const focusClass = focus ? 'focus' : '';

    return (
        <div className={`search-input ${focusClass}`}>
            <i className={'iconfont icon-search'} />
            <input
                ref={(el) => (inputRef = el)}
                className={'search'}
                name={'search'}
                autoComplete={'off'}
                onKeyUp={onKeyUp}
                value={value}
                onChange={onChange}
                placeholder={`${browser.i18n.getMessage('search')}`}
                onFocus={() => setFocus(true)}
                onBlur={() => setFocus(false)}
            />
            {focus ? null : (
                <span className={'search-shortcut-info'}>
                    {getDisplayName(ShortcutMap.search.key)}
                </span>
            )}
        </div>
    );
};
