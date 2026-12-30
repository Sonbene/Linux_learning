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
