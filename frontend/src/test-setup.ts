import "@testing-library/jest-dom";

// jsdom has no constructed stylesheets, which styleSingleton.ts uses to lock scrolling behind a drawer.
if (!("adoptedStyleSheets" in document)) Object.defineProperty(document, "adoptedStyleSheets", { value: [], writable: true, configurable: true });
CSSStyleSheet.prototype.replaceSync ??= () => {};
