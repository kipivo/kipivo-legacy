export const sidebarStorageKey = "kipivo-sidebar";
export const sidebarCollapsedAttribute = "data-sidebar-collapsed";

// Restore the existing browser preference before the first workspace paint.
const sidebarScript = `(() => {
  try {
    const saved = JSON.parse(localStorage.getItem(${JSON.stringify(sidebarStorageKey)}));
    if (saved?.state?.collapsed === true) {
      document.documentElement.setAttribute(${JSON.stringify(sidebarCollapsedAttribute)}, "");
    }
  } catch {}
})();`;

export function SidebarHead({ nonce }: { nonce?: string }) {
  return <script nonce={nonce} dangerouslySetInnerHTML={{ __html: sidebarScript }} />;
}
