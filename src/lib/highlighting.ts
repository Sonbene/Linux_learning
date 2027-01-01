import { Prism } from 'prism-react-renderer'

// Small grammars for the command subsets used in the lesson and lab files.
Prism.languages.bash = {
  comment: /(?:^|\s)#.*/m,
  string: /"[^"\n]*"|'[^'\n]*'/,
  function: /(?:^|[|]\s*)[a-zA-Z./][\w./-]*/m,
  keyword: /(?:^|\s)--?[\w-]+/m,
  operator: />>|[|><]/,
  variable: /\$[a-zA-Z_]\w*/,
  number: /\b\d+\b/,
}
Prism.languages.makefile = {
  comment: /#.*/,
  variable: /\$\([^)]+\)|\$[<@^]/,
  keyword: /^-?include\b|^[A-Za-z0-9_.-]+(?=:)/m,
  operator: /:=|\+=|=|:/,
  string: /"[^"\n]*"/,
}
Prism.languages.sh = Prism.languages.bash

// A small DTS grammar for the standalone Device Tree examples.
Prism.languages.dts = {
  comment: { pattern: /\/\*[\s\S]*?\*\/|\/\/[^\n]*/, greedy: true },
  string: { pattern: /"(?:\\.|[^"\\])*"/, greedy: true },
  directive: { pattern: /\/(?:dts-v1|include|delete-node|delete-property|plugin|bits|memreserve)\//, alias: 'keyword' },
  reference: { pattern: /&(?:[A-Za-z_]\w*|\{[^}]+\})/, alias: 'variable' },
  label: { pattern: /\b[A-Za-z_]\w*(?=\s*:)/, alias: 'symbol' },
  property: { pattern: /[#A-Za-z_][\w,.+?#-]*(?=\s*(?:=|;))/, alias: 'attr-name' },
  number: /\b(?:0[xX][\da-fA-F]+|\d+)\b/,
  punctuation: /[{}<>[\];:=,@]/,
}
