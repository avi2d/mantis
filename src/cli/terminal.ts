export function terminalText(lines: readonly string[]): string {
  return lines.map(line => line.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,
    char => `\\u{${char.codePointAt(0)?.toString(16)}}`)).join("\n");
}
