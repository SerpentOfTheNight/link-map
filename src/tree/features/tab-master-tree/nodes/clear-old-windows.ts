/**
 * Clear Old Tabs: finds closed, default-named ("Window") window nodes that are
 * older than a number of days, plus closed default-named windows that are exact
 * duplicates (same set of tab URLs) of another window. Anything the user named,
 * saved, or annotated is never touched.
 */
type FancytreeNode = Fancytree.FancytreeNode;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Matches titles produced by generateWindowTitle(): "Window" or "Window(popup)" */
const DEFAULT_WINDOW_TITLE = /^Window(\([^)]*\))?$/;

export interface ClearOldWindowsResult {
    old: FancytreeNode[];
    duplicates: FancytreeNode[];
}

const isWindow = (node: FancytreeNode) => node.data?.nodeType === 'window';

const isDefaultNamedWindow = (node: FancytreeNode) =>
    isWindow(node) &&
    !node.data.alias &&
    !node.data.save &&
    DEFAULT_WINDOW_TITLE.test(node.title ?? '');

/** User-named or saved content anywhere in the subtree (including the node itself). */
const subtreeHasProtectedContent = (windowNode: FancytreeNode) => {
    let found = false;
    windowNode.visit((node) => {
        const { nodeType, alias, save, closed } = node.data ?? {};
        if (
            alias ||
            save ||
            nodeType === 'note' ||
            closed === false ||
            (node !== windowNode && nodeType === 'window')
        ) {
            found = true;
            return false;
        }
        return true;
    }, true);
    return found;
};

const hasProtectedAncestor = (windowNode: FancytreeNode) => {
    let parent = windowNode.getParent();
    while (parent && !parent.isRootNode()) {
        if (parent.data?.alias || parent.data?.save) return true;
        parent = parent.getParent();
    }
    return false;
};

/** A window the Clear button is allowed to remove (age aside). */
export const isClearableWindow = (node: FancytreeNode) =>
    isDefaultNamedWindow(node) &&
    node.data.closed === true &&
    !subtreeHasProtectedContent(node) &&
    !hasProtectedAncestor(node);

const tabUrls = (windowNode: FancytreeNode): string[] => {
    const urls: string[] = [];
    windowNode.visit((node) => {
        if (node.data?.nodeType === 'tab') urls.push(node.data.url || node.data.pendingUrl || '');
        return true;
    });
    return urls;
};

/**
 * Best-known "last used" time of a window: when it was closed, else the most
 * recent lastAccessed of its tabs (Chrome 121+). undefined when unknown.
 */
export const getWindowTime = (windowNode: FancytreeNode): number | undefined => {
    if (typeof windowNode.data.closedAt === 'number') return windowNode.data.closedAt;
    let latest: number | undefined;
    windowNode.visit((node) => {
        const t = (node.data as { lastAccessed?: number })?.lastAccessed;
        if (typeof t === 'number' && (latest === undefined || t > latest)) latest = t;
        return true;
    });
    return latest;
};

export function findClearableWindows(
    tree: Fancytree.Fancytree,
    days: number,
    now = Date.now(),
): ClearOldWindowsResult {
    const allWindows: FancytreeNode[] = [];
    tree.visit((node) => {
        if (isWindow(node)) allWindows.push(node);
        return true;
    });

    // 1. Exact duplicates: group windows by their sorted tab URLs.
    const groups = new Map<string, FancytreeNode[]>();
    allWindows.forEach((w) => {
        const urls = tabUrls(w);
        if (urls.length === 0) return;
        const signature = urls.sort().join('\n');
        groups.set(signature, [...(groups.get(signature) ?? []), w]);
    });
    const duplicates = new Set<FancytreeNode>();
    groups.forEach((group) => {
        if (group.length < 2) return;
        const clearable = group.filter(isClearableWindow);
        if (clearable.length === 0) return;
        // Keep one copy: any window we may not remove (open, named, saved...),
        // otherwise the most recently used clearable one.
        const keepsProtected = clearable.length < group.length;
        const sorted = [...clearable].sort(
            (a, b) => (getWindowTime(b) ?? 0) - (getWindowTime(a) ?? 0),
        );
        (keepsProtected ? sorted : sorted.slice(1)).forEach((w) => duplicates.add(w));
    });

    // 2. Old: closed default windows not used for `days` days.
    const cutoff = now - days * DAY_MS;
    const old: FancytreeNode[] = [];
    allWindows.forEach((w) => {
        if (duplicates.has(w) || !isClearableWindow(w)) return;
        const time = getWindowTime(w);
        if (time === undefined) {
            // Unknown age: start the clock now instead of deleting it.
            w.data.closedAt = now;
            return;
        }
        if (time < cutoff) old.push(w);
    });

    return { old, duplicates: [...duplicates] };
}

export function removeWindows(nodes: FancytreeNode[]): void {
    nodes.forEach((node) => node.remove());
}
