/**
 * Multi-select: Ctrl/Cmd+click toggles a node, Shift+click selects a range of visible rows,
 * Esc or a plain click clears. Selected nodes can then be closed, deleted, moved to a new
 * window, copied, or dragged together.
 *
 * Selection uses Fancytree's own `selected` flag (selectMode 2, no checkboxes), so dnd5's
 * `multiSource` picks the selected nodes up when one of them is dragged. The flag is cleared
 * whenever a snapshot is loaded, so a selection never survives a reload.
 *
 * Selection is not limited to one window: every action works node by node, and Chrome can move
 * tabs from several windows in one call.
 */
import { message, Modal } from 'antd';
import browser from 'webextension-polyfill';

import { FancyTabMasterTree } from '../fancy-tab-master-tree';
import { TabNodeOperations } from '../nodes/tab-node-operations';
import { generateWindowTitle, WindowNodeOperations } from '../nodes/window-node-operations';
import { tabMoveOnDrop } from './dnd';
import type { HitMode } from './dnd';

type FancytreeNode = Fancytree.FancytreeNode;
type Mode = 'auto' | 'item' | 'all';
type Listener = (count: number) => void;

let currentTree: Fancytree.Fancytree | null = null;
let anchor: FancytreeNode | null = null;
const listeners = new Set<Listener>();

const msg = (key: string, subs?: string | string[]) => browser.i18n.getMessage(key, subs) || key;

let notifyScheduled = false;

const isInTree = (node: FancytreeNode | null): boolean => {
    if (!node || !currentTree) return false;
    let p: FancytreeNode | null = node;
    while (p && p.parent) p = p.parent;
    return p === currentTree.rootNode;
};

const effectiveMode = (node: FancytreeNode, mode: Mode): 'item' | 'all' => {
    if (mode !== 'auto') return mode;
    return node.expanded ? 'item' : 'all';
};

const hasAncestorIn = (node: FancytreeNode, set: Set<FancytreeNode>) => {
    let p = node.parent;
    while (p) {
        if (set.has(p)) return true;
        p = p.parent;
    }
    return false;
};

/** Drops nodes that already come along with a selected ancestor. Keeps document order. */
export const topLevelNodes = (nodes: FancytreeNode[]): FancytreeNode[] => {
    const set = new Set(nodes);
    return nodes.filter((n) => !hasAncestorIn(n, set));
};

const visibleRows = (): FancytreeNode[] => {
    const rows: FancytreeNode[] = [];
    currentTree?.visitRows(
        (n) => {
            rows.push(n);
            return true;
        },
        {},
    );
    return rows;
};

const collectTabs = (nodes: FancytreeNode[], wholeSubtree: (n: FancytreeNode) => boolean) => {
    const tabs: FancytreeNode[] = [];
    const seen = new Set<FancytreeNode>();
    const push = (n: FancytreeNode) => {
        if (n.data.nodeType === 'tab' && !seen.has(n)) {
            seen.add(n);
            tabs.push(n);
        }
    };
    nodes.forEach((n) => {
        if (wholeSubtree(n)) {
            n.visit((c) => push(c), true);
        } else {
            push(n);
        }
    });
    return tabs;
};

export const MultiSelect = {
    bind(tree: Fancytree.Fancytree): void {
        currentTree = tree;
        anchor = null;
    },

    subscribe(fn: Listener): () => void {
        listeners.add(fn);
        fn(MultiSelect.count());
        return () => listeners.delete(fn);
    },

    notify(): void {
        notifyScheduled = false;
        if (listeners.size === 0) return;
        const n = MultiSelect.count();
        listeners.forEach((fn) => fn(n));
    },

    /** Coalesces many tree changes (e.g. removing 500 nodes) into one count after they finish. */
    scheduleNotify(): void {
        if (notifyScheduled) return;
        notifyScheduled = true;
        Promise.resolve().then(() => MultiSelect.notify());
    },

    getSelected(): FancytreeNode[] {
        if (!currentTree) return [];
        return (currentTree.getSelectedNodes() as FancytreeNode[]).filter((n) => isInTree(n));
    },

    count(): number {
        return MultiSelect.getSelected().length;
    },

    /** True when an action on `node` should apply to the whole selection. */
    isBulkTarget(node: FancytreeNode | null | undefined): boolean {
        return !!node && node.isSelected() && MultiSelect.count() > 1;
    },

    toggle(node: FancytreeNode): void {
        node.setSelected(!node.isSelected());
        anchor = node;
        MultiSelect.notify();
    },

    /** Selects visible rows between the anchor and `node`. `add` keeps the current selection. */
    selectRange(node: FancytreeNode, add = false): void {
        if (!isInTree(anchor)) anchor = null;
        if (!anchor || anchor === node) {
            MultiSelect.toggle(node);
            return;
        }
        const rows = visibleRows();
        let from = rows.indexOf(anchor);
        let to = rows.indexOf(node);
        if (from === -1 || to === -1) {
            MultiSelect.toggle(node);
            return;
        }
        if (from > to) [from, to] = [to, from];
        const range = new Set(rows.slice(from, to + 1));
        if (!add) {
            MultiSelect.getSelected().forEach((n) => !range.has(n) && n.setSelected(false));
        }
        range.forEach((n) => !n.isSelected() && n.setSelected(true));
        MultiSelect.notify();
    },

    clear(keepAnchor = false): void {
        const selected: FancytreeNode[] = currentTree ? currentTree.getSelectedNodes() : [];
        selected.forEach((n) => n.setSelected(false));
        if (!keepAnchor) anchor = null;
        if (selected.length > 0) MultiSelect.notify();
    },

    /** Called when a snapshot is loaded: drop stale `selected` flags without rendering. */
    resetFlags(node: FancytreeNode): void {
        (node as FancytreeNode & { selected?: boolean }).selected = false;
    },

    /**
     * Fancytree click hook. Returns false when the click was a selection gesture, so Fancytree
     * does not also activate the node.
     */
    handleClick(event: JQueryEventObject, data: Fancytree.EventData): boolean | undefined {
        const { node, targetType } = data as Fancytree.EventData & { targetType?: string };
        if (!node || targetType === 'expander') return undefined;
        const e = event as JQueryEventObject & { ctrlKey: boolean; metaKey: boolean };
        const ctrl = e.ctrlKey || e.metaKey;
        if (event.shiftKey) {
            MultiSelect.selectRange(node, ctrl);
            node.setFocus(true);
            return false;
        }
        if (ctrl) {
            // First Ctrl+click right after a plain click: include the plainly clicked node too,
            // the way file managers treat the current item.
            if (MultiSelect.count() === 0 && anchor && anchor !== node && isInTree(anchor)) {
                anchor.setSelected(true);
            }
            MultiSelect.toggle(node);
            node.setFocus(true);
            return false;
        }
        anchor = node;
        return undefined;
    },

    // ---------------------------------------------------------------- bulk actions

    close(mode: Mode = 'auto'): void {
        const nodes = MultiSelect.getSelected();
        if (nodes.length === 0) return;
        const allMode = new Set<FancytreeNode>();
        nodes.forEach((node) => {
            if (hasAncestorIn(node, allMode)) return;
            const m = effectiveMode(node, mode);
            if (m === 'all') allMode.add(node);
            FancyTabMasterTree.closeNodes(node, m);
        });
        MultiSelect.clear();
    },

    remove(mode: Mode = 'auto', confirm = true): void {
        const nodes = MultiSelect.getSelected();
        if (nodes.length === 0) return;
        const run = () => {
            // Decide modes top-down, then remove bottom-up so parents are still there
            const allMode = new Set<FancytreeNode>();
            const plan: [FancytreeNode, 'item' | 'all'][] = [];
            nodes.forEach((node) => {
                if (hasAncestorIn(node, allMode)) return;
                const m = effectiveMode(node, mode);
                if (m === 'all') allMode.add(node);
                plan.push([node, m]);
            });
            plan.reverse().forEach(([node, m]) => {
                if (isInTree(node)) FancyTabMasterTree.removeNodes(node, m);
            });
            anchor = null;
            MultiSelect.notify();
        };
        if (!confirm) {
            run();
            return;
        }
        Modal.confirm({
            title: msg('multiSelectDeleteConfirm', `${nodes.length}`),
            content: msg('multiSelectDeleteConfirmDetail'),
            okText: msg('ctxMenuDelete'),
            okButtonProps: { danger: true },
            autoFocusButton: 'ok',
            onOk: run,
        });
    },

    /** Tabs to act on: selected tabs, plus every tab inside a selected window or collapsed node. */
    selectedTabs(): FancytreeNode[] {
        return collectTabs(
            topLevelNodes(MultiSelect.getSelected()),
            (n) => n.data.nodeType === 'window' || !n.expanded,
        );
    },

    copyLinks(format: 'url' | 'md'): void {
        const tabs = MultiSelect.selectedTabs();
        const lines = tabs
            .map((t) => ({ title: t.data.title ?? t.title, url: t.data.url ?? t.data.pendingUrl }))
            .filter((t) => !!t.url)
            .map((t) => (format === 'md' ? `[${t.title}](${t.url})` : t.url));
        if (lines.length === 0) {
            message.info(msg('multiSelectNoLinks'));
            return;
        }
        navigator.clipboard.writeText(lines.join('\n')).then(() => {
            message.success(msg('multiSelectCopied', `${lines.length}`), 1);
        });
    },

    /**
     * Moves the selection (with each node's subtree) into a new window at the end of the tree.
     * A selected window contributes its children. Open tabs are moved in Chrome; closed tabs
     * just move in the tree. If nothing selected is open, a closed window node is created
     * instead of opening a browser window.
     */
    async moveToNewWindow(given?: FancytreeNode[]): Promise<void> {
        const nodes = given ?? MultiSelect.getSelected();
        const tree = currentTree;
        if (!tree || nodes.length === 0) return;
        const movers: FancytreeNode[] = [];
        topLevelNodes(nodes).forEach((n) => {
            if (n.data.nodeType === 'window') {
                (n.children ?? []).forEach((c) => movers.push(c));
            } else {
                movers.push(n);
            }
        });
        const tabs = collectTabs(movers, () => true);
        if (tabs.length === 0) {
            message.info(msg('multiSelectNoTabs'));
            return;
        }
        const openTabs = tabs.filter((t) => !t.data.closed && t.data.id);
        const oldWindowNodes = new Set<FancytreeNode>();
        movers.forEach((m) => {
            const w = TabNodeOperations.findWindowNode(m);
            if (w) oldWindowNodes.add(w);
        });

        try {
            let windowNode: FancytreeNode;
            let blankTabId: number | undefined;
            if (openTabs.length > 0) {
                const created = await FancyTabMasterTree.openWindow(tree.rootNode, 'child', []);
                windowNode = created.windowNode;
                blankTabId = created.window.tabs?.[0]?.id;
            } else {
                windowNode = tree.rootNode.addNode(
                    {
                        title: generateWindowTitle('normal'),
                        key: `lm-window-${Date.now()}`,
                        expanded: true,
                        icon: {
                            html: `<img class="fancytree-icon" src="/icons/chrome_icon.svg" alt="">`,
                        },
                        data: {
                            type: 'normal',
                            nodeType: 'window',
                            windowId: 0,
                            focused: false,
                            incognito: false,
                            alwaysOnTop: false,
                            isBackgroundPage: false,
                            closed: true,
                            closedAt: Date.now(),
                        },
                    },
                    'child',
                );
                windowNode.addClass('closed');
            }
            movers.forEach((m) => m.moveTo(windowNode, 'child'));
            const newWindowId = windowNode.data.windowId;
            tabs.forEach((t) => {
                if (t.data.closed) TabNodeOperations.updatePartial(t, { windowId: newWindowId });
            });

            if (openTabs.length > 0) {
                // Tree is already arranged (and tabs are in tree order): keep the attach
                // callbacks from moving the nodes again
                const now = Date.now();
                openTabs.forEach((t) => {
                    t.data.dndMovedTime = now;
                });
                await browser.tabs.move(
                    openTabs.map((t) => t.data.id as number),
                    { windowId: newWindowId, index: -1 },
                );
                if (blankTabId) {
                    await browser.tabs.remove(blankTabId);
                    const blankNode = tree.getNodeByKey(`${blankTabId}`);
                    if (blankNode && blankNode.data.nodeType === 'tab') blankNode.remove();
                }
            }
            WindowNodeOperations.updateWindowStatus(windowNode);
            oldWindowNodes.forEach((w) => {
                if (isInTree(w) && w !== windowNode) WindowNodeOperations.updateWindowStatus(w);
            });
            windowNode.setExpanded(true);
            windowNode.makeVisible({ scrollIntoView: true });
            MultiSelect.clear();
            message.success(msg('multiSelectMoved', `${tabs.length}`), 1);
        } catch (err) {
            console.error('[multi-select] move to new window failed', err);
            message.error(msg('multiSelectMoveFailed'));
        }
    },

    /** dnd5 drop of several selected nodes: keep their order, place them one after another. */
    async dropMany(
        sources: FancytreeNode[],
        target: FancytreeNode,
        hitMode: HitMode,
    ): Promise<void> {
        const roots = topLevelNodes(sources).filter(
            (n) => n !== target && !target.isDescendantOf(n),
        );
        if (roots.length === 0) return;
        await tabMoveOnDrop(roots[0], target, hitMode);
        let prev = roots[0];
        for (const node of roots.slice(1)) {
            // eslint-disable-next-line no-await-in-loop
            await tabMoveOnDrop(node, prev, 'after');
            prev = node;
        }
        MultiSelect.notify();
    },
};

export default MultiSelect;
