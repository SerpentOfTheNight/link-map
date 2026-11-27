/**
 * Performance helpers for big trees (thousands of windows/tabs).
 *
 * 1. TreeDirty: remembers whether the tree changed since the last save, so the snapshot is
 *    only written to IndexedDB when something actually changed (it used to be rewritten
 *    every second no matter what).
 * 2. KeyIndex: a key -> node lookup table. Fancytree's getNodeByKey walks the whole tree on
 *    every call (generateIds is off), and it is called for nearly every browser event.
 */

type FancytreeNode = Fancytree.FancytreeNode;

let dirty = true;

export const TreeDirty = {
    mark(): void {
        dirty = true;
    },
    clear(): void {
        dirty = false;
    },
    isDirty(): boolean {
        return dirty;
    },
};

let hooksInstalled = false;

/**
 * Mark the tree dirty whenever Fancytree changes structure, titles, classes or expand state.
 * Wraps prototype methods once, so it covers every caller (context menu, dnd, import, ...).
 */
export function installDirtyHooks(): void {
    if (hooksInstalled) return;
    const ft = ($.ui as any).fancytree;
    const nodeProto = ft?._FancytreeNodeClass?.prototype;
    const treeProto = ft?._FancytreeClass?.prototype;
    if (!nodeProto || !treeProto) return;
    hooksInstalled = true;
    const wrap = (proto: any, name: string) => {
        const original = proto[name];
        if (typeof original !== 'function') return;
        proto[name] = function (this: unknown, ...args: unknown[]) {
            dirty = true;
            return original.apply(this, args);
        };
    };
    [
        'addChildren',
        'addNode',
        'moveTo',
        'remove',
        'removeChild',
        'removeChildren',
        'setTitle',
        'renderTitle',
        'setExpanded',
        'toggleExpanded',
        'addClass',
        'removeClass',
        'toggleClass',
        'fromDict',
        'applyPatch',
    ].forEach((name) => wrap(nodeProto, name));
    ['reload', 'expandAll'].forEach((name) => wrap(treeProto, name));
}

const isAttached = (node: FancytreeNode, tree: Fancytree.Fancytree): boolean => {
    let p: FancytreeNode | null = node;
    while (p && p.parent) p = p.parent;
    return p === tree.rootNode;
};

export class KeyIndex {
    private index = new Map<string, FancytreeNode>();
    private readonly originalGetNodeByKey: (key: string, searchRoot?: FancytreeNode) => any;

    constructor(private readonly tree: Fancytree.Fancytree) {
        this.originalGetNodeByKey = tree.getNodeByKey.bind(tree);
        (tree as any).__keyIndex = this;
        // Same contract as Fancytree's getNodeByKey: first node in tree order wins, null if absent.
        tree.getNodeByKey = ((key: string, searchRoot?: FancytreeNode) => {
            if (searchRoot) return this.originalGetNodeByKey(key, searchRoot);
            const k = `${key}`;
            const hit = this.peek(k);
            if (hit) return hit;
            this.rebuild();
            return this.peek(k);
        }) as any;
    }

    /** Rebuild the table from the tree (one full walk). */
    rebuild(): void {
        const index = new Map<string, FancytreeNode>();
        this.tree.rootNode.visit((node) => {
            if (!index.has(node.key)) index.set(node.key, node);
        });
        this.index = index;
    }

    /** Look up without falling back to a full walk. Only trusts entries that are still valid. */
    peek(key: string): FancytreeNode | null {
        const hit = this.index.get(`${key}`);
        if (hit && hit.key === `${key}` && isAttached(hit, this.tree)) return hit;
        return null;
    }

    /** Register a node whose key was just set or that was just added. */
    note(node: FancytreeNode | null | undefined): void {
        if (!node || node.key === undefined || node.key === null) return;
        const k = `${node.key}`;
        if (this.peek(k)) return; // keep the existing (earlier) node, like the original lookup
        this.index.set(k, node);
    }

    static note(node: FancytreeNode | null | undefined): void {
        const index: KeyIndex | undefined = (node?.tree as any)?.__keyIndex;
        index?.note(node);
    }
}
