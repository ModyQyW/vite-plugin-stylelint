export const makeCountingStylelintSource = ({
  initLog,
  lintLog,
}: {
  initLog?: string;
  lintLog: string;
}) => {
  const lines = [
    'import { appendFileSync } from "node:fs";',
    "export default {",
  ];
  if (initLog) {
    lines.push(
      `  get formatters() { appendFileSync(new URL("./${initLog}", import.meta.url), "init\\n"); return { string: Promise.resolve(() => "") }; },`,
    );
  } else {
    lines.push('  formatters: { string: Promise.resolve(() => "") },');
  }
  lines.push(
    "  lint: async (options) => {",
    "    const files = Array.isArray(options.files) ? options.files : [options.files];",
    `    appendFileSync(new URL("./${lintLog}", import.meta.url), String(files.length) + "\\n");`,
    '    return { cwd: options.cwd ?? "", results: [], errored: false, report: "" };',
    "  },",
    "};",
  );
  return lines.join("\n");
};
