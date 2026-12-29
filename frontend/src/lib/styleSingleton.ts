import { useEffect } from "react";

/**
 * Stand-in for `react-style-singleton` (aliased in vite.config.ts), which Radix's dialog uses to lock background
 * scrolling. The original injects a <style> tag, which our Content-Security-Policy blocks; a constructed
 * stylesheet is allowed. As in the original, the first user adds the style and the last one removes it.
 */
export function styleSingleton() {
  let users = 0;
  let sheet: CSSStyleSheet | null = null;
  return function Style({ styles }: { styles: string }) {
    useEffect(() => {
      if (users++ === 0) {
        sheet = new CSSStyleSheet();
        sheet.replaceSync(styles);
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      }
      return () => {
        if (--users === 0) document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
      };
      // like the original, later changes to `styles` are ignored while it is mounted
    }, []);
    return null;
  };
}
