// A POSIX single-quoted word, safe to paste into the quick terminal's shell.
export function shellQuote(text) {
  return `'${text.replaceAll("'", "'\\''")}'`;
}
