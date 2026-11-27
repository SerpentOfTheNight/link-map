import type { Manifest } from 'webextension-polyfill';

import pkg from '../package.json';

// command key enums
export const commandKeyMap = {
    openLinkMap: 'openLinkMap',
};

const manifest: Manifest.WebExtensionManifest = {
    name: pkg.displayName,
    version: pkg.version,
    description: '__MSG_extDesc__',
    manifest_version: 3,
    minimum_chrome_version: pkg.browserslist.split(' ')[2],
    permissions: [
        'tabs',
        'storage',
        'activeTab',
        'windows',
        'downloads',
        'system.display',
        'favicon',
    ],
    content_security_policy: {
        // http://localhost is only needed by the dev server (react-devtools); keep it out of release builds.
        // This file is evaluated in Node when manifest.json is generated, so read NODE_ENV from there.
        extension_pages:
            (globalThis as any).process?.env?.NODE_ENV === 'production'
                ? "script-src 'self'; object-src 'self';"
                : "script-src 'self' http://localhost; object-src 'self';",
    },
    web_accessible_resources: [
        {
            matches: ['<all_urls>'],
            resources: ['icons/*', 'images/*', 'fonts/*'],
        },
    ],
    background: {
        service_worker: 'js/background.js',
    },
    default_locale: 'en',
    // content_scripts: [
    //     {
    //         matches: ['https://github.com/*'],
    //         css: ['css/all.css'],
    //         js: ['js/all.js', ...(__DEV__ ? [] : ['js/all.js'])],
    //     },
    // ],
    commands: {
        [commandKeyMap.openLinkMap]: {
            suggested_key: {
                default: 'Shift+Ctrl+L',
                mac: 'Shift+Command+L',
            },
            description: '__MSG_commandTriggerLinkMap__',
        },
    },
    action: {
        // default_popup: 'popup.html',
        default_icon: {
            '16': 'icons/x16.png',
            '32': 'icons/x32.png',
            '48': 'icons/x48.png',
            '128': 'icons/x128.png',
        },
    },
    // 实现options页面后使用
    // options_ui: {
    //     page: 'options.html',
    //     open_in_tab: true,
    // },
    icons: {
        '16': 'icons/x16.png',
        '32': 'icons/x32.png',
        '48': 'icons/x48.png',
        '128': 'icons/x128.png',
    },
};

export default manifest;
