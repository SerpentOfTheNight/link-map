import browser from 'webextension-polyfill';

import { FancyTabMasterTree } from '../fancy-tab-master-tree';
import { TabNodeOperations } from '../nodes/tab-node-operations';
import { MultiSelect } from './multi-select';

import 'jquery-contextmenu/dist/jquery.contextMenu.min.js';
import 'jquery-contextmenu/dist/jquery.contextMenu.min.css';

type FancytreeNode = Fancytree.FancytreeNode;

/** The node itself is an open tab or window. */
const isOpenItself = (n: FancytreeNode) =>
    (n.data.nodeType === 'tab' || n.data.nodeType === 'window') && !n.data.closed;

const hasSubtree = (n: FancytreeNode) => !!n.children && n.children.length > 0;

// "Close node" closes a subset of what "Close subtree" closes, so equal counts mean the two
// would do exactly the same thing (e.g. a normal open window): show a single Close then.

/** Replaces `key` in `items` with `newKey`, keeping the menu order. */
const replaceKey = (items: Record<string, any>, key: string, newKey: string, value: any) => {
    const out: Record<string, any> = {};
    Object.keys(items).forEach((k) => {
        if (k === key) out[newKey] = value;
        else if (k !== newKey) out[k] = items[k];
    });
    return out;
};

/**
 * Trims the menu to what makes sense for the clicked node (or the selection, if the node is part
 * of one): no Close when everything is already closed, and plain Close/Delete instead of the
 * "this node / whole subtree" submenus when there is no subtree.
 */
const itemsFor = (node: FancytreeNode, allItems: Record<string, any>) => {
    const bulk = MultiSelect.isBulkTarget(node);
    const targets: FancytreeNode[] = bulk ? MultiSelect.getSelected() : [node];
    const anySubtree = targets.some(hasSubtree);
    const anyOpenItself = targets.some(isOpenItself);
    const items: Record<string, any> = { ...allItems };
    if (!bulk) delete items.selectionHeader;
    if (anySubtree) {
        delete items.deleteSingle;
        delete items.closeSingle;
        const closeSub = { ...items.close.items };
        // Count what each mode would actually close, using the same code the actions run
        const itemCount = targets.reduce(
            (sum, n) => sum + TabNodeOperations.getToCloseTabNodes(n, 'item').length,
            0,
        );
        const allCount = targets.reduce(
            (sum, n) => sum + TabNodeOperations.getToCloseTabNodes(n, 'all').length,
            0,
        );
        if (itemCount === 0) delete closeSub.closeNode;
        if (allCount === 0) delete closeSub.closeSubTree;
        if (Object.keys(closeSub).length === 0) {
            delete items.close;
        } else if (closeSub.closeNode && itemCount === allCount) {
            // Both would close exactly the same tabs: offer a single Close
            return replaceKey(items, 'close', 'closeSingle', allItems.closeSingle);
        } else {
            items.close = { ...items.close, items: closeSub };
        }
    } else {
        // Copying a "subtree" of a single node is the same as copying the node
        const copySub = { ...items.copy.items };
        delete copySub.copySubtreeAsText;
        delete copySub.copySubtreeAsMarkdown;
        items.copy = { ...items.copy, items: copySub };
        // Insert the plain items where the submenus were, keeping the menu order
        const ordered: Record<string, any> = {};
        Object.keys(items).forEach((key) => {
            if (key === 'delete') ordered.deleteSingle = items.deleteSingle;
            else if (key === 'close') {
                if (anyOpenItself) ordered.closeSingle = items.closeSingle;
            } else if (key !== 'deleteSingle' && key !== 'closeSingle') ordered[key] = items[key];
        });
        return ordered;
    }
    return items;
};

export const registerContextMenu = () => {
    const menu: { items: Record<string, any>; callback: (itemKey: string, opt: any) => void } = {
        items: {
            selectionHeader: {
                name: browser.i18n.getMessage('multiSelectAppliesTo'),
                icon: () => 'iconfont icon-node-multiple context-menu-icon',
                disabled: true,
            },
            deleteSingle: {
                name: browser.i18n.getMessage('ctxMenuDelete'),
                icon: () => 'iconfont icon-trash context-menu-icon',
            },
            closeSingle: {
                name: browser.i18n.getMessage('ctxMenuClose'),
                icon: () => 'iconfont icon-roundclosefill context-menu-icon',
            },
            moveToNewWindow: {
                name: browser.i18n.getMessage('multiSelectMoveToNewWindow'),
                icon: () => 'iconfont icon-expand_all context-menu-icon',
            },
            save: {
                name: browser.i18n.getMessage('save'),
                icon: () => 'iconfont icon-lock context-menu-icon',
            },
            edit: {
                name: browser.i18n.getMessage('ctxMenuEdit'),
                icon: () => 'iconfont icon-edit context-menu-icon',
            },
            delete: {
                name: browser.i18n.getMessage('ctxMenuDelete'),
                icon: () => 'iconfont icon-trash context-menu-icon',
                items: {
                    deleteNode: {
                        name: browser.i18n.getMessage('deleteNode'),
                        icon: () => 'iconfont icon-pointer context-menu-icon',
                    },
                    deleteSubTree: {
                        name: browser.i18n.getMessage('deleteSubTree'),
                        icon: () => 'iconfont icon-node-multiple context-menu-icon',
                    },
                },
            },
            close: {
                name: browser.i18n.getMessage('ctxMenuClose'),
                icon: () => 'iconfont icon-roundclosefill context-menu-icon',
                items: {
                    closeNode: {
                        name: browser.i18n.getMessage('closeNode'),
                        icon: () => 'iconfont icon-pointer context-menu-icon',
                    },
                    closeSubTree: {
                        name: browser.i18n.getMessage('closeSubTree'),
                        icon: () => 'iconfont icon-node-multiple context-menu-icon',
                    },
                },
            },
            // focus: {
            //     name: 'Focus',
            //     items: {
            //         focusCurrentNode: { name: 'Focus this node' },
            //         resetFocus: { name: 'Focus reset' },
            //     },
            // },
            copy: {
                name: browser.i18n.getMessage('ctxMenuCopy'),
                icon: () => 'iconfont icon-copy context-menu-icon',
                items: {
                    copyLink: {
                        name: browser.i18n.getMessage('ctxMenuCopyLink'),
                        icon: () => 'iconfont icon-URLguanli context-menu-icon',
                    },
                    copyMarkdownLink: {
                        name: browser.i18n.getMessage('ctxMenuCopyMarkDownLink'),
                        icon: () => 'iconfont icon-markdown context-menu-icon',
                    },
                    copySubtreeAsText: {
                        name: browser.i18n.getMessage('copySubtreeAsText'),
                        icon: () => 'iconfont icon-URLguanli context-menu-icon',
                    },
                    copySubtreeAsMarkdown: {
                        name: browser.i18n.getMessage('copySubtreeAsMarkdown'),
                        icon: () => 'iconfont icon-markdown context-menu-icon',
                    },
                },
            },
            notes: {
                name: browser.i18n.getMessage('ctxMenuNotes'),
                icon: () => 'iconfont icon-note context-menu-icon',
                items: {
                    insertNodeAsParent: {
                        name: browser.i18n.getMessage('ctxMenuNotesCreateAsParent'),
                        icon: () => 'iconfont icon-a-Parentchild-outlined context-menu-icon',
                    },
                    insertNodeAsFirstSubNode: {
                        name: browser.i18n.getMessage('ctxMenuNotesCreateAsFirstSubNode'),
                        icon: () => 'iconfont icon-top context-menu-icon',
                    },
                    insertNodeAsLastSubNode: {
                        name: browser.i18n.getMessage('ctxMenuNotesCreateAsLastSubNode'),
                        icon: () => 'iconfont icon-bottom context-menu-icon',
                    },
                },
            },
            expandAll: {
                name: browser.i18n.getMessage('expandAll'),
                icon: () => 'iconfont icon-expand_all context-menu-icon',
            },
            collapseAll: {
                name: browser.i18n.getMessage('collapseAll'),
                icon: () => 'iconfont icon-collapse_all context-menu-icon',
            },
        },
        callback(key: string, opt) {
            const node = $.ui.fancytree.getNode(opt.$trigger);
            const singleKeys: Record<string, string> = {
                deleteSingle: 'deleteNode',
                closeSingle: 'closeNode',
            };
            const itemKey = singleKeys[key] ?? key;
            if (MultiSelect.isBulkTarget(node)) {
                // Right-click on a selected node: act on the whole selection where it makes sense
                switch (itemKey) {
                    case 'moveToNewWindow':
                        MultiSelect.moveToNewWindow();
                        return;
                    case 'deleteNode':
                        MultiSelect.remove('item');
                        return;
                    case 'deleteSubTree':
                        MultiSelect.remove('all');
                        return;
                    case 'closeNode':
                        MultiSelect.close('item');
                        return;
                    case 'closeSubTree':
                        MultiSelect.close('all');
                        return;
                    case 'copyLink':
                        MultiSelect.copyLinks('url');
                        return;
                    case 'copyMarkdownLink':
                        MultiSelect.copyLinks('md');
                        return;
                    case 'save': {
                        const nodes = MultiSelect.getSelected();
                        nodes.forEach((n: Fancytree.FancytreeNode) => FancyTabMasterTree.save(n));
                        return;
                    }
                    default:
                        break;
                }
            } else if (MultiSelect.count() > 0) {
                // Right-click outside the selection acts on that node only and drops the selection
                MultiSelect.clear();
            }
            switch (itemKey) {
                case 'moveToNewWindow':
                    MultiSelect.moveToNewWindow([node]);
                    break;
                case 'save':
                    FancyTabMasterTree.save(node);
                    break;
                case 'edit':
                    node.editStart();
                    break;
                case 'deleteNode':
                    FancyTabMasterTree.removeNodes(node, 'item');
                    break;
                case 'deleteSubTree':
                    FancyTabMasterTree.removeNodes(node, 'all');
                    break;
                case 'closeNode':
                    FancyTabMasterTree.closeNodes(node, 'item');
                    break;
                case 'closeSubTree':
                    FancyTabMasterTree.closeNodes(node, 'all');
                    break;
                case 'insertNodeAsParent': {
                    FancyTabMasterTree.insertTag(node, 'parent');
                    break;
                }
                case 'insertNodeAsFirstSubNode': {
                    FancyTabMasterTree.insertTag(node, 'firstChild');
                    break;
                }
                case 'insertNodeAsLastSubNode': {
                    FancyTabMasterTree.insertTag(node, 'child');
                    break;
                }
                case 'focusCurrentNode':
                    node.setActive();
                    node.tree.filterBranches((node) => node.isActive(), { mode: 'hide' });
                    break;
                case 'resetFocus':
                    node.tree.clearFilter();
                    break;
                case 'copyLink':
                    navigator.clipboard.writeText(node.data.url);
                    break;
                case 'copyMarkdownLink':
                    navigator.clipboard.writeText(`[${node.data.title}](${node.data.url})`);
                    break;
                case 'copySubtreeAsText':
                    FancyTabMasterTree.copySubtree(node, 'txt');
                    break;
                case 'copySubtreeAsMarkdown':
                    FancyTabMasterTree.copySubtree(node, 'md');
                    break;
                case 'expandAll':
                    node.visit((node) => node.setExpanded(true), true);
                    break;
                case 'collapseAll':
                    node.visit((node) => node.setExpanded(false), true);
                    break;
            }
        },
    };
    $.contextMenu({
        selector: '#tree span.fancytree-title',
        build: ($trigger: JQuery) => {
            const node = $.ui.fancytree.getNode($trigger);
            if (!node) return false;
            return { callback: menu.callback, items: itemsFor(node, menu.items) };
        },
    });
};
