// Phones keep the last thing tapped in its :hover look until the next tap, so a ticked filter or a sorted tab would look
// different from its neighbours. This build step keeps every :hover style for devices with a pointer that can hover.
// Write :hover as usual, in a selector of its own rather than inside :is() with other states.
const WHEN = '(hover: hover) and (pointer: fine)';
const hovers = (s) => /:hover\b/.test(s);

export default {
  postcssPlugin: 'hover-only-with-a-mouse',
  Rule(rule, { AtRule }) {
    if (!hovers(rule.selector) || rule.parent?.params === WHEN) return;
    const mixed = rule.selectors.find((s) => /:(is|where|not|has)\([^)]*:hover/.test(s));
    if (mixed) throw rule.error(`Give :hover a selector of its own: ${mixed}`);
    const media = new AtRule({ name: 'media', params: WHEN, source: rule.source });
    const rest = rule.selectors.filter((s) => !hovers(s));
    const own = rule.clone({ selectors: rule.selectors.filter(hovers) });
    rule.after(media);
    media.append(own);
    if (rest.length) rule.selectors = rest;
    else rule.remove();
  },
};
