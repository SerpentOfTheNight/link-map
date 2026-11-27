/**
 * Cross-window drag payload hand-off for the import page.
 *
 * Fancytree puts the whole dragged subtree into the drag's dataTransfer as JSON. For big
 * windows (many tabs, data: URI favicons) that payload can get too large for Chrome to carry
 * between windows, and the drop target then refuses the drag. Both pages are on the extension's
 * origin and share localStorage, so the import page stores the full subtree there and only puts
 * a small token in the drag payload. The main tree swaps the token back for the stored subtree.
 */
const STORAGE_KEY = 'link-map-dnd-payload';
export const DND_TOKEN_FIELD = 'dndPayloadToken';

/** Fancytree dnd5 sourceCopyHook: called once for the dragged node (children are skipped). */
export const stashDragPayload = (dict: any, node: Fancytree.FancytreeNode) => {
    try {
        const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const full = node.toDict(true);
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ token, nodeData: full }));
        dict.data = { ...(dict.data ?? {}), [DND_TOKEN_FIELD]: token };
        return 'skip';
    } catch (e) {
        // Storage full or unavailable: fall back to Fancytree's normal full payload
        console.warn('Could not stash drag payload, using inline payload', e);
        return undefined;
    }
};

/** Returns the full node data for a dropped payload (unchanged if it carries no token). */
export const resolveDragPayload = (nodeData: any): any => {
    const token = nodeData?.data?.[DND_TOKEN_FIELD];
    if (!token) return nodeData;
    try {
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
        if (stored && stored.token === token) return stored.nodeData;
    } catch (e) {
        console.error('Could not read stashed drag payload', e);
    }
    return null;
};
