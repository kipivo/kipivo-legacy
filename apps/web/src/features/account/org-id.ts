export function parseOrgId(value: unknown) {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    !value.includes("\u0000")
    ? value
    : undefined;
}
