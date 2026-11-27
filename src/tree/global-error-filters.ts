/**
 * Two kinds of noise that showed up on the browser's extension Errors page for tree.html,
 * neither carrying a message or stack:
 *
 * 1. "ResizeObserver loop completed with undelivered notifications." The browser reports this
 *    when a resize observer (antd tooltips/popovers, the selection bar appearing) changes layout
 *    inside its own callback; the remaining notifications are simply delivered next frame. It is
 *    harmless, so it is dropped here.
 *
 * 2. "Uncaught (in promise) undefined": a promise rejected with no reason. Fancytree's internal
 *    promises (expand, load, scroll into view) reject like that when there is nothing to do, and
 *    it becomes "uncaught" once such a promise is awaited. Real errors always carry an Error
 *    object, so only reason-less rejections are turned into a console warning here, with the
 *    last user action to help find where it came from. Anything with a reason still shows up.
 */
let lastAction = 'page load';

const remember = (e: Event) => {
    const target = e.target as HTMLElement | null;
    const label =
        target?.closest?.('[class]')?.className?.toString().split(' ').slice(0, 2).join('.') ?? '';
    lastAction = `${e.type}${label ? ` on .${label}` : ''}`;
};

export const installGlobalErrorFilters = () => {
    ['click', 'dblclick', 'contextmenu', 'drop', 'keydown'].forEach((type) =>
        window.addEventListener(type, remember, true),
    );

    window.addEventListener('error', (event) => {
        if (event.message?.startsWith('ResizeObserver loop')) {
            event.stopImmediatePropagation();
            event.preventDefault();
        }
    });

    window.addEventListener('unhandledrejection', (event) => {
        if (event.reason === undefined || event.reason === null) {
            event.preventDefault();
            console.warn(`[link-map] promise rejected without a reason after: ${lastAction}`);
        }
    });
};
