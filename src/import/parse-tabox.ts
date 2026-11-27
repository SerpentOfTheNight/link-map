/**
 * Parse Tabox (https://github.com/gilgold/tabox) export files into Link Map tree nodes.
 *
 * Tabox writes exports as .txt files containing JSON. Shapes it produces/accepts:
 *   - Full export:  { type: 'full_export', collections: Collection[], folders: Folder[], version: '2.0', ... }
 *   - Folder export: { type: 'folder', folder: Folder, collections: Collection[] }
 *   - Legacy export: Collection[]
 *   - Single collection: Collection
 *
 * Mapping:
 *   - Collection  -> closed window node, alias = collection name (so it counts as named/saved
 *                    and Clear Old Tabs never removes it). Collections inside a Tabox folder get
 *                    the alias "Folder / Collection".
 *   - Tab         -> closed tab node (alias kept empty, title = page title).
 *   - Tab group   -> note node named after the group, holding that group's tabs. Reopening the
 *                    window still opens every tab, including grouped ones.
 */
import type { Tabs } from 'webextension-polyfill';

import type { TreeData, TreeNode } from '../tree/features/tab-master-tree/nodes/nodes';
import { NoteNodeOperations } from '../tree/features/tab-master-tree/nodes/note-node-operations';
import { TabNodeOperations } from '../tree/features/tab-master-tree/nodes/tab-node-operations';
import type { WindowData } from '../tree/features/tab-master-tree/nodes/window-node-operations';
import { generateWindowTitle } from '../tree/features/tab-master-tree/nodes/window-node-operations';
import { getFaviconUrl } from '../utils';

export namespace Tabox {
    export interface Tab {
        uid?: string;
        url?: string;
        pendingUrl?: string;
        title?: string;
        favIconUrl?: string;
        pinned?: boolean;
        groupId?: number;
        groupUid?: string;
    }

    export interface ChromeGroup {
        id?: number;
        uid?: string;
        title?: string;
        color?: string;
        collapsed?: boolean;
    }

    export interface Collection {
        uid?: string;
        name?: string;
        tabs: Tab[];
        chromeGroups?: ChromeGroup[];
        parentId?: string | null;
        createdOn?: number;
        lastUpdated?: number;
    }

    export interface Folder {
        uid: string;
        name?: string;
    }

    export interface FullExport {
        type: 'full_export';
        collections: Collection[];
        folders?: Folder[];
    }

    export interface FolderExport {
        type: 'folder';
        folder?: Folder;
        collections: Collection[];
    }

    export type ExportData = FullExport | FolderExport | Collection[] | Collection;
}

const isCollection = (value: any): value is Tabox.Collection =>
    !!value && typeof value === 'object' && Array.isArray(value.tabs);

/** Returns true if the parsed JSON looks like any Tabox export shape. */
export const isTaboxExport = (data: any): data is Tabox.ExportData => {
    if (Array.isArray(data)) return data.length > 0 && data.every(isCollection);
    if (!data || typeof data !== 'object') return false;
    if (data.type === 'full_export' || data.type === 'folder') {
        return Array.isArray(data.collections);
    }
    return isCollection(data);
};

/** Flattens every export shape into a list of collections with their folder name (if any). */
const getCollections = (
    data: Tabox.ExportData,
): Array<{ collection: Tabox.Collection; folderName?: string }> => {
    if (Array.isArray(data)) return data.map((collection) => ({ collection }));
    if ('type' in data && data.type === 'full_export') {
        const folderNames = new Map((data.folders ?? []).map((f) => [f.uid, f.name]));
        return data.collections.map((collection) => ({
            collection,
            folderName: collection.parentId ? folderNames.get(collection.parentId) : undefined,
        }));
    }
    if ('type' in data && data.type === 'folder') {
        return data.collections.map((collection) => ({
            collection,
            folderName: data.folder?.name,
        }));
    }
    return [{ collection: data as Tabox.Collection }];
};

let fakeId = 1;

const createTabNode = (tab: Tabox.Tab): TreeNode<TreeData> | null => {
    const url = tab.url || tab.pendingUrl;
    if (!url) return null;
    const id = fakeId++;
    const tabNode = TabNodeOperations.createData({
        id,
        windowId: -1,
        index: 0,
        url,
        title: tab.title || url,
        // data: URI favicons can be tens of KB each; let Link Map fetch the icon from the URL instead
        favIconUrl:
            tab.favIconUrl && !tab.favIconUrl.startsWith('data:')
                ? tab.favIconUrl
                : getFaviconUrl(url),
        pinned: !!tab.pinned,
        active: false,
        highlighted: false,
        incognito: false,
    } as Tabs.Tab);
    tabNode.key = `tabox-tab-${id}`;
    tabNode.children = [];
    return tabNode;
};

const groupKeyOf = (tab: Tabox.Tab): string | null => {
    if (tab.groupUid) return `uid:${tab.groupUid}`;
    if (typeof tab.groupId === 'number' && tab.groupId > -1) return `id:${tab.groupId}`;
    return null;
};

const createWindowNode = (collection: Tabox.Collection, folderName?: string) => {
    const id = fakeId++;
    const name = collection.name?.trim() || 'Tabox collection';
    const alias = folderName ? `${folderName} / ${name}` : name;
    const windowNode = {
        title: generateWindowTitle('normal'),
        key: `tabox-window-${id}`,
        expanded: false,
        icon: {
            html: `<img class="fancytree-icon" src="/icons/chrome_icon.svg" alt="">`,
        },
        data: {
            alias,
            type: 'normal',
            nodeType: 'window',
            focused: false,
            windowId: 0,
            isBackgroundPage: false,
            incognito: false,
            alwaysOnTop: false,
        },
        children: [] as TreeNode<TreeData>[],
    } as TreeNode<WindowData>;

    // Index groups by both uid and numeric id, since tabs reference one or the other
    const groups = new Map<string, Tabox.ChromeGroup>();
    (collection.chromeGroups ?? []).forEach((group) => {
        if (group.uid) groups.set(`uid:${group.uid}`, group);
        if (typeof group.id === 'number') groups.set(`id:${group.id}`, group);
    });
    const groupNodes = new Map<string, TreeNode<TreeData>>();

    collection.tabs.forEach((tab) => {
        const tabNode = createTabNode(tab);
        if (!tabNode) return;
        const groupKey = groupKeyOf(tab);
        const group = groupKey ? groups.get(groupKey) : undefined;
        if (!groupKey || !group) {
            windowNode.children!.push(tabNode);
            return;
        }
        // One note per group, placed where the group's first tab appears
        const canonicalKey = group.uid ? `uid:${group.uid}` : `id:${group.id}`;
        let groupNode = groupNodes.get(canonicalKey);
        if (!groupNode) {
            groupNode = NoteNodeOperations.createData(group.title?.trim() || 'Tab group', {
                expanded: !group.collapsed,
            });
            groupNode.key = `tabox-group-${fakeId++}`;
            groupNode.children = [];
            groupNodes.set(canonicalKey, groupNode);
            windowNode.children!.push(groupNode);
        }
        groupNode.children!.push(tabNode);
    });

    return windowNode;
};

export const parseTaboxData = (data: Tabox.ExportData): TreeNode<TreeData>[] => {
    fakeId = 1;
    return getCollections(data)
        .filter(({ collection }) => isCollection(collection))
        .map(({ collection, folderName }) => createWindowNode(collection, folderName));
};
