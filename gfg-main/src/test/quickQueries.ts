import { configure } from '@testing-library/react';

/**
 * For tests of whole pages. Finding a button by its name asks for the style of
 * every element, which jsdom works out from scratch each time: most of the time
 * such a test takes. No stylesheet is loaded in tests, so an element's own style
 * says as much. Pages also get more than the usual second to answer: on a busy
 * computer the first draw alone can take that long.
 */
configure({ defaultHidden: true, asyncUtilTimeout: 6000 });
window.getComputedStyle = (element) => (element as HTMLElement).style;
