import { ShortcutGroup } from "@kipivo/ui/blocks/shortcut-group";
import { bindings } from "./bindings";
import { useLocale } from "./locale";
import { shortcutGroups, type SettingItem } from "./menu";

export function ShortcutList({ items }: { items: readonly SettingItem[] }) {
  const { locale } = useLocale();
  return (
    <div className="space-y-6">
      {shortcutGroups.map(({ windowLabel, actions }) => {
        const matches = actions.filter(({ id }) => items.includes(id));
        if (matches.length === 0) return null;
        const windowName = windowLabel({}, { locale });
        return (
          <ShortcutGroup
            key={windowName}
            title={windowName}
            shortcuts={matches.map(({ id, label }) => ({
              label: label({}, { locale }),
              shortcut: bindings[id],
            }))}
          />
        );
      })}
    </div>
  );
}
