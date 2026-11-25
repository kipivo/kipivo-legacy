import { getLocale } from "@kipivo/i18n/runtime";

export function formatSize(bytes: number) {
  const unit =
    bytes >= 1024 ** 3
      ? { size: bytes / 1024 ** 3, label: "GiB" }
      : bytes >= 1024 ** 2
        ? { size: bytes / 1024 ** 2, label: "MiB" }
        : bytes >= 1024
          ? { size: bytes / 1024, label: "KiB" }
          : { size: bytes, label: "B" };
  const count = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(unit.size);
  return `${count} ${unit.label}`;
}
