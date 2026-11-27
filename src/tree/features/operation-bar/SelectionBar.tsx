import { Button, Space, Tooltip } from 'antd';
import React, { useEffect, useState } from 'react';
import browser from 'webextension-polyfill';

import { MultiSelect } from '../tab-master-tree/plugins/multi-select';

import './selection-bar.less';

const t = (key: string, subs?: string) => browser.i18n.getMessage(key, subs) || key;
const delay = 0.6;

/** Shown above the tree while two or more nodes are selected. */
const SelectionBar: React.FC = () => {
    const [count, setCount] = useState(0);
    useEffect(() => MultiSelect.subscribe(setCount), []);
    if (count < 2) return null;

    const action = (label: string, tip: string, onClick: () => void, danger = false) => (
        <Tooltip title={tip} mouseEnterDelay={delay} placement={'bottom'}>
            <Button
                type={'text'}
                size={'small'}
                danger={danger}
                className={'selection-bar-btn'}
                onClick={onClick}
            >
                {label}
            </Button>
        </Tooltip>
    );

    return (
        <div className={'selection-bar'} role={'toolbar'} aria-live={'polite'}>
            <span className={'selection-bar-count'}>{t('multiSelectCount', `${count}`)}</span>
            <Space size={2} wrap className={'selection-bar-actions'}>
                {action(t('multiSelectNewWindow'), t('multiSelectMoveToNewWindow'), () =>
                    MultiSelect.moveToNewWindow(),
                )}
                {action(t('ctxMenuClose'), t('multiSelectCloseTip'), () => MultiSelect.close())}
                {action(
                    t('ctxMenuDelete'),
                    t('multiSelectDeleteTip'),
                    () => MultiSelect.remove(),
                    true,
                )}
                {action(t('multiSelectCopyLinks'), t('multiSelectCopyLinksTip'), () =>
                    MultiSelect.copyLinks('url'),
                )}
                {action(t('multiSelectClear'), 'Esc', () => MultiSelect.clear())}
            </Space>
        </div>
    );
};

export default SelectionBar;
